"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useAuth } from "@/context/AuthContext";
import { ApiRequestError, BASE_URL, apiFetch } from "@/lib/api";
import { SERVEURS_ICE, type AppelInfo, type ContactAppel, type SignalAppel } from "@/lib/appels";

/**
 * Appels internes (audio dans l'app, WebRTC) — module identique dans les apps
 * Coordinateur, Commercial et Fournisseur, monté une fois dans le layout racine.
 *
 * Le backend n'a pas de temps réel : on interroge /appels/entrant pour savoir
 * si ça sonne, puis /appels/{id}/signaux pendant l'appel (état + signaux
 * WebRTC de l'autre participant). L'audio passe en direct entre les deux
 * téléphones (serveurs STUN publics, pas de relais TURN pour l'instant).
 */

type Phase = "sortant" | "entrant" | "connexion" | "en_cours" | "fin";

type EtatAppel = {
  appel: AppelInfo;
  phase: Phase;
  /** Message de fin (refusé, manqué, connexion impossible…). */
  message?: string;
  /** Horodatage (ms) du début de la conversation, pour le chronomètre. */
  debut?: number;
};

type ContexteAppels = {
  /** Lance un appel interne vers ce contact depuis la discussion de ce produit. */
  appelerEnInterne: (produitId: number, contact: ContactAppel) => Promise<void>;
  occupe: boolean;
};

const Contexte = createContext<ContexteAppels | null>(null);

export function useAppels(): ContexteAppels {
  const ctx = useContext(Contexte);
  if (!ctx) throw new Error("useAppels doit être utilisé sous <AppelsProvider>.");
  return ctx;
}

const MESSAGES_FIN: Record<string, string> = {
  termine: "Appel terminé",
  refuse: "Appel refusé",
  manque: "Pas de réponse",
  annule: "Appel annulé",
};

const INTERVALLE_ENTRANT_MS = 4000;
const INTERVALLE_SIGNAUX_RAPIDE_MS = 1000;
const INTERVALLE_SIGNAUX_LENT_MS = 3000;
const DELAI_CONNEXION_MS = 25000;

export function AppelsProvider({ children }: { children: ReactNode }) {
  const { token } = useAuth();
  const [etat, setEtat] = useState<EtatAppel | null>(null);
  const [muet, setMuet] = useState(false);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const fluxRef = useRef<MediaStream | null>(null);
  const audioDistantRef = useRef<HTMLAudioElement | null>(null);
  const sonRef = useRef<HTMLAudioElement | null>(null);
  const dernierSignalRef = useRef(0);
  const iceEnAttenteRef = useRef<RTCIceCandidateInit[]>([]);
  const offreEnvoyeeRef = useRef(false);
  const fileEnvoiRef = useRef<Promise<unknown>>(Promise.resolve());
  const boucleRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const delaiConnexionRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const appelIdRef = useRef<number | null>(null);
  const ignoresRef = useRef<Set<number>>(new Set());
  const etatRef = useRef<EtatAppel | null>(null);
  const echecRef = useRef<() => void>(() => {});
  const relanceRef = useRef<() => void>(() => {});

  const majEtat = useCallback((suivant: EtatAppel | null) => {
    etatRef.current = suivant;
    setEtat(suivant);
  }, []);

  // ——— Sons ———
  const jouer = useCallback((fichier: string | null) => {
    sonRef.current?.pause();
    sonRef.current = null;
    if (!fichier) return;
    const son = new Audio(fichier);
    son.loop = true;
    sonRef.current = son;
    son.play().catch(() => {
      // Lecture bloquée tant que l'utilisateur n'a pas touché la page : la vibration et l'écran suffisent.
    });
  }, []);

  // ——— Nettoyage ———
  const nettoyer = useCallback(() => {
    if (boucleRef.current) clearTimeout(boucleRef.current);
    if (delaiConnexionRef.current) clearTimeout(delaiConnexionRef.current);
    boucleRef.current = null;
    delaiConnexionRef.current = null;
    pcRef.current?.close();
    pcRef.current = null;
    fluxRef.current?.getTracks().forEach((t) => t.stop());
    fluxRef.current = null;
    if (audioDistantRef.current) audioDistantRef.current.srcObject = null;
    iceEnAttenteRef.current = [];
    offreEnvoyeeRef.current = false;
    dernierSignalRef.current = 0;
    fileEnvoiRef.current = Promise.resolve();
    appelIdRef.current = null;
    jouer(null);
    setMuet(false);
  }, [jouer]);

  const finir = useCallback(
    (appel: AppelInfo, message: string) => {
      nettoyer();
      majEtat({ appel, phase: "fin", message });
      setTimeout(() => {
        if (etatRef.current?.phase === "fin" && etatRef.current.appel.id === appel.id) majEtat(null);
      }, 2500);
    },
    [nettoyer, majEtat]
  );

  // ——— Envoi des signaux, dans l'ordre ———
  const envoyerSignal = useCallback(
    (type: SignalAppel["type"], contenu: unknown) => {
      const id = appelIdRef.current;
      if (!id || !token) return;
      fileEnvoiRef.current = fileEnvoiRef.current
        .then(() => apiFetch(`/appels/${id}/signaux`, { method: "POST", token, body: { type, contenu: JSON.stringify(contenu) } }))
        .catch(() => {});
    },
    [token]
  );

  const raccrocher = useCallback(async () => {
    const courant = etatRef.current;
    if (!courant || !token) return;
    try {
      const appel = await apiFetch<AppelInfo>(`/appels/${courant.appel.id}/raccrocher`, { method: "POST", token });
      finir(appel, MESSAGES_FIN[appel.statut] ?? "Appel terminé");
    } catch {
      finir(courant.appel, "Appel terminé");
    }
  }, [token, finir]);

  // ——— WebRTC ———
  const creerConnexion = useCallback(() => {
    const pc = new RTCPeerConnection({ iceServers: SERVEURS_ICE });
    fluxRef.current?.getTracks().forEach((piste) => pc.addTrack(piste, fluxRef.current as MediaStream));
    pc.ontrack = (e) => {
      if (audioDistantRef.current) {
        audioDistantRef.current.srcObject = e.streams[0];
        audioDistantRef.current.play().catch(() => {});
      }
    };
    pc.onicecandidate = (e) => {
      if (e.candidate) envoyerSignal("ice", e.candidate.toJSON());
    };
    pc.onconnectionstatechange = () => {
      const courant = etatRef.current;
      if (!courant) return;
      if (pc.connectionState === "connected" && courant.phase !== "en_cours") {
        if (delaiConnexionRef.current) clearTimeout(delaiConnexionRef.current);
        jouer(null);
        majEtat({ ...courant, phase: "en_cours", debut: Date.now() });
      } else if (pc.connectionState === "failed") {
        echecRef.current();
      }
    };
    pcRef.current = pc;

    if (delaiConnexionRef.current) clearTimeout(delaiConnexionRef.current);
    delaiConnexionRef.current = setTimeout(() => {
      if (etatRef.current && etatRef.current.phase !== "en_cours" && etatRef.current.phase !== "fin") echecRef.current();
    }, DELAI_CONNEXION_MS);

    return pc;
  }, [envoyerSignal, jouer, majEtat]);

  const echecConnexion = useCallback(async () => {
    const courant = etatRef.current;
    if (!courant || !token) return;
    try {
      await apiFetch(`/appels/${courant.appel.id}/raccrocher`, { method: "POST", token });
    } catch {
      // Déjà clos côté serveur.
    }
    finir(courant.appel, "Connexion audio impossible sur ce réseau. Essaie l'appel téléphonique ou WhatsApp.");
  }, [token, finir]);

  useEffect(() => {
    echecRef.current = () => void echecConnexion();
  }, [echecConnexion]);

  const traiterSignal = useCallback(
    async (signal: SignalAppel) => {
      const pc = pcRef.current;
      if (!pc) return;
      const contenu = JSON.parse(signal.contenu);
      if (signal.type === "offre") {
        await pc.setRemoteDescription(contenu);
        for (const ice of iceEnAttenteRef.current.splice(0)) await pc.addIceCandidate(ice).catch(() => {});
        const reponse = await pc.createAnswer();
        await pc.setLocalDescription(reponse);
        envoyerSignal("reponse", pc.localDescription?.toJSON());
      } else if (signal.type === "reponse") {
        await pc.setRemoteDescription(contenu);
        for (const ice of iceEnAttenteRef.current.splice(0)) await pc.addIceCandidate(ice).catch(() => {});
      } else if (signal.type === "ice") {
        if (pc.remoteDescription) await pc.addIceCandidate(contenu).catch(() => {});
        else iceEnAttenteRef.current.push(contenu);
      }
    },
    [envoyerSignal]
  );

  /** Interrogation de l'état de l'appel et des signaux de l'autre participant. */
  const boucleSignaux = useCallback(async () => {
    const id = appelIdRef.current;
    if (!id || !token) return;
    try {
      const { appel, signaux } = await apiFetch<{ appel: AppelInfo; signaux: SignalAppel[] }>(
        `/appels/${id}/signaux?apres_id=${dernierSignalRef.current}`,
        { token }
      );
      if (appelIdRef.current !== id) return;

      if (["termine", "refuse", "manque", "annule"].includes(appel.statut)) {
        finir(appel, MESSAGES_FIN[appel.statut] ?? "Appel terminé");
        return;
      }

      const courant = etatRef.current;
      // L'appelé a décroché : l'appelant crée l'offre WebRTC.
      if (appel.est_appelant && appel.statut === "en_cours" && !offreEnvoyeeRef.current) {
        offreEnvoyeeRef.current = true;
        jouer(null);
        if (courant) majEtat({ ...courant, appel, phase: "connexion" });
        const pc = creerConnexion();
        const offre = await pc.createOffer();
        await pc.setLocalDescription(offre);
        envoyerSignal("offre", pc.localDescription?.toJSON());
      }

      for (const signal of signaux) {
        dernierSignalRef.current = Math.max(dernierSignalRef.current, signal.id);
        await traiterSignal(signal);
      }
    } catch (e) {
      if (e instanceof ApiRequestError && (e.status === 403 || e.status === 404)) {
        const courant = etatRef.current;
        if (courant) finir(courant.appel, "Appel terminé");
        return;
      }
    }
    if (appelIdRef.current === id) {
      const rapide = etatRef.current?.phase !== "en_cours";
      boucleRef.current = setTimeout(() => relanceRef.current(), rapide ? INTERVALLE_SIGNAUX_RAPIDE_MS : INTERVALLE_SIGNAUX_LENT_MS);
    }
  }, [token, finir, jouer, majEtat, creerConnexion, envoyerSignal, traiterSignal]);

  useEffect(() => {
    relanceRef.current = () => void boucleSignaux();
  }, [boucleSignaux]);

  const demanderMicro = useCallback(async (): Promise<boolean> => {
    try {
      fluxRef.current = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      return true;
    } catch {
      return false;
    }
  }, []);

  // ——— Appel sortant ———
  const appelerEnInterne = useCallback(
    async (produitId: number, contact: ContactAppel) => {
      if (!token || etatRef.current) return;
      if (!(await demanderMicro())) {
        alert("Autorise l'accès au micro pour passer un appel dans l'app.");
        return;
      }
      try {
        const appel = await apiFetch<AppelInfo>("/appels", { method: "POST", token, body: { produit_id: produitId, destinataire: contact.cle } });
        appelIdRef.current = appel.id;
        majEtat({ appel, phase: "sortant" });
        jouer("/sons/tonalite-appel.wav");
        void boucleSignaux();
      } catch (e) {
        nettoyer();
        alert(e instanceof ApiRequestError ? e.message : "Impossible de lancer l'appel. Vérifie ta connexion.");
      }
    },
    [token, demanderMicro, majEtat, jouer, boucleSignaux, nettoyer]
  );

  // ——— Appel entrant ———
  const decrocher = useCallback(async () => {
    const courant = etatRef.current;
    if (!courant || !token) return;
    jouer(null);
    if (!(await demanderMicro())) {
      alert("Autorise l'accès au micro pour répondre dans l'app.");
      return;
    }
    try {
      const appel = await apiFetch<AppelInfo>(`/appels/${courant.appel.id}/accepter`, { method: "POST", token });
      appelIdRef.current = appel.id;
      majEtat({ appel, phase: "connexion" });
      creerConnexion();
      void boucleSignaux();
    } catch (e) {
      finir(courant.appel, e instanceof ApiRequestError ? e.message : "L'appel n'est plus disponible.");
    }
  }, [token, jouer, demanderMicro, majEtat, creerConnexion, boucleSignaux, finir]);

  const refuser = useCallback(async () => {
    const courant = etatRef.current;
    if (!courant || !token) return;
    ignoresRef.current.add(courant.appel.id);
    jouer(null);
    majEtat(null);
    await apiFetch(`/appels/${courant.appel.id}/refuser`, { method: "POST", token }).catch(() => {});
  }, [token, jouer, majEtat]);

  // Surveillance des appels entrants (plus espacée quand l'app est en arrière-plan).
  useEffect(() => {
    if (!token) return;
    let arrete = false;
    let minuterie: ReturnType<typeof setTimeout>;

    const verifier = async () => {
      const courant = etatRef.current;
      try {
        if (!courant || courant.phase === "entrant") {
          const appel = await apiFetch<AppelInfo | null>("/appels/entrant", { token });
          if (arrete) return;
          const actuel = etatRef.current;
          if (appel && !ignoresRef.current.has(appel.id) && (!actuel || (actuel.phase === "entrant" && actuel.appel.id !== appel.id))) {
            majEtat({ appel, phase: "entrant" });
            jouer("/sons/sonnerie-appel.wav");
            navigator.vibrate?.([400, 200, 400]);
          } else if (!appel && actuel?.phase === "entrant") {
            // L'appelant a raccroché (ou un autre coordinateur a décroché).
            jouer(null);
            majEtat(null);
          }
        }
      } catch {
        // Réseau momentanément indisponible : on réessaie au prochain tour.
      }
      if (!arrete) {
        const visible = typeof document === "undefined" || document.visibilityState === "visible";
        minuterie = setTimeout(() => void verifier(), visible ? INTERVALLE_ENTRANT_MS : INTERVALLE_ENTRANT_MS * 3);
      }
    };

    // Ouverte depuis la notification d'appel (?appel=) : écran de sonnerie tout de suite.
    const depuisNotificationAppel = typeof window !== "undefined" && new URLSearchParams(window.location.search).has("appel");
    minuterie = setTimeout(() => void verifier(), depuisNotificationAppel ? 200 : 1500);

    // App ouverte : un push d'appel arrive (service worker) → on vérifie sans attendre le prochain tour.
    const surMessage = (e: MessageEvent) => {
      if (e.data?.type === "notification-push" && e.data?.donnees?.type === "appel_entrant") {
        clearTimeout(minuterie);
        void verifier();
      }
    };
    navigator.serviceWorker?.addEventListener("message", surMessage);

    return () => {
      arrete = true;
      clearTimeout(minuterie);
      navigator.serviceWorker?.removeEventListener("message", surMessage);
    };
  }, [token, majEtat, jouer]);

  // Raccrocher proprement si la page est fermée en plein appel.
  useEffect(() => {
    const surFermeture = () => {
      const courant = etatRef.current;
      if (courant && courant.phase !== "fin" && token) {
        fetch(`${BASE_URL}/appels/${courant.appel.id}/raccrocher`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
          keepalive: true,
        }).catch(() => {});
      }
    };
    window.addEventListener("pagehide", surFermeture);
    return () => window.removeEventListener("pagehide", surFermeture);
  }, [token]);

  const basculerMuet = useCallback(() => {
    const flux = fluxRef.current;
    if (!flux) return;
    const suivant = !muet;
    flux.getAudioTracks().forEach((piste) => (piste.enabled = !suivant));
    setMuet(suivant);
  }, [muet]);

  return (
    <Contexte.Provider value={{ appelerEnInterne, occupe: etat !== null }}>
      {children}
      {/* Audio de l'interlocuteur : toujours présent dans la page, la source est branchée par WebRTC. */}
      <audio ref={audioDistantRef} autoPlay playsInline className="hidden" />
      {etat ? (
        <EcranAppel etat={etat} muet={muet} onDecrocher={decrocher} onRefuser={refuser} onRaccrocher={raccrocher} onMuet={basculerMuet} />
      ) : null}
    </Contexte.Provider>
  );
}

function initiales(nom: string): string {
  return nom
    .replace(/\(.*?\)/g, "")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((m) => m[0]?.toUpperCase() ?? "")
    .join("");
}

function Chronometre({ debut }: { debut: number }) {
  const [maintenant, setMaintenant] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setMaintenant(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const s = Math.max(0, Math.floor((maintenant - debut) / 1000));
  return <>{`${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`}</>;
}

function EcranAppel({
  etat,
  muet,
  onDecrocher,
  onRefuser,
  onRaccrocher,
  onMuet,
}: {
  etat: EtatAppel;
  muet: boolean;
  onDecrocher: () => void;
  onRefuser: () => void;
  onRaccrocher: () => void;
  onMuet: () => void;
}) {
  const { appel, phase } = etat;
  const interlocuteur = appel.est_appelant ? appel.appele : appel.appelant;
  const nom = interlocuteur?.nom ?? "Interlocuteur";

  const statut =
    phase === "entrant"
      ? "Appel entrant dans l'app…"
      : phase === "sortant"
        ? appel.vers_coordination
          ? "Ça sonne chez les coordinateurs…"
          : "Ça sonne…"
        : phase === "connexion"
          ? "Connexion…"
          : phase === "fin"
            ? (etat.message ?? "Appel terminé")
            : null;

  return (
    <div
      className="fixed inset-0 z-[120] flex flex-col items-center justify-between px-6 pb-[max(2.5rem,env(safe-area-inset-bottom))] pt-16 text-white"
      style={{ background: "linear-gradient(165deg, #0b1f4d 0%, #0d3b8c 55%, #0077ff 100%)" }}
      role="dialog"
      aria-modal="true"
      aria-label={`Appel avec ${nom}`}
    >
      <div className="flex flex-col items-center text-center">
        <span className="text-xs font-semibold uppercase tracking-[0.2em] text-white/60">Appel Ordi&apos;Space</span>
        <div className="relative mt-10">
          {phase === "entrant" || phase === "sortant" ? (
            <>
              <span className="absolute inset-0 animate-ping rounded-full bg-white/20" />
              <span className="absolute -inset-4 animate-pulse rounded-full bg-white/10" />
            </>
          ) : null}
          <span className="relative flex h-28 w-28 items-center justify-center rounded-full bg-white/15 text-4xl font-black ring-4 ring-white/25">
            {initiales(nom) || "?"}
          </span>
        </div>
        <p className="mt-8 text-2xl font-extrabold">{nom}</p>
        {appel.produit ? <p className="mt-1 max-w-xs truncate text-sm text-white/70">{appel.produit.nom}</p> : null}
        <p className={`mt-4 text-base font-semibold ${phase === "fin" ? "max-w-xs text-amber-200" : "text-white/85"}`} aria-live="polite">
          {phase === "en_cours" && etat.debut ? <Chronometre debut={etat.debut} /> : statut}
        </p>
      </div>

      {phase === "entrant" ? (
        <div className="flex w-full max-w-xs items-center justify-between">
          <BoutonRond label="Refuser" couleur="bg-rose-500" onClick={onRefuser}>
            <IconeRaccrocher />
          </BoutonRond>
          <BoutonRond label="Décrocher" couleur="bg-emerald-500 animate-bounce" onClick={onDecrocher}>
            <IconeCombine />
          </BoutonRond>
        </div>
      ) : phase === "fin" ? (
        <div className="h-[88px]" />
      ) : (
        <div className="flex w-full max-w-xs items-center justify-around">
          <BoutonRond label={muet ? "Réactiver le micro" : "Couper le micro"} couleur={muet ? "bg-white text-slate-900" : "bg-white/15"} onClick={onMuet}>
            <IconeMicro barre={muet} />
          </BoutonRond>
          <BoutonRond label="Raccrocher" couleur="bg-rose-500" onClick={onRaccrocher}>
            <IconeRaccrocher />
          </BoutonRond>
        </div>
      )}
    </div>
  );
}

function BoutonRond({ label, couleur, onClick, children }: { label: string; couleur: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} className="flex flex-col items-center gap-2">
      <span className={`flex h-[68px] w-[68px] items-center justify-center rounded-full shadow-lg transition-transform active:scale-90 ${couleur}`}>
        {children}
      </span>
      <span className="text-xs font-semibold text-white/80">{label}</span>
    </button>
  );
}

function IconeCombine() {
  return (
    <svg viewBox="0 0 24 24" className="h-8 w-8" fill="currentColor" aria-hidden>
      <path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1z" />
    </svg>
  );
}

function IconeRaccrocher() {
  return (
    <svg viewBox="0 0 24 24" className="h-8 w-8 rotate-[135deg]" fill="currentColor" aria-hidden>
      <path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1z" />
    </svg>
  );
}

function IconeMicro({ barre }: { barre: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
      {barre ? <path d="M4 4l16 16" /> : null}
    </svg>
  );
}
