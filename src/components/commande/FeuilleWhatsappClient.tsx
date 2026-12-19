"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { WhatsappIcon } from "@/components/icons";
import type { ReponseRapide } from "@/lib/types";

/** Chiffres seuls pour wa.me ; 225 + 9 chiffres = 0 initial perdu (numéro ivoirien à 10 chiffres), on le rétablit. */
function numeroWaMe(telephone: string): string {
  return telephone.replace(/[^\d]/g, "").replace(/^225(\d{9})$/, "2250$1");
}

/**
 * "Écrire au client sur WhatsApp" — ouvre le WhatsApp du téléphone du
 * commercial vers son client (wa.me), avec un message prérempli qu'il peut
 * modifier : salutation, lien de l'app client (meta.lien_app_client, numéro
 * déjà prérempli) et réponses rapides de l'administration. Rien ne passe par
 * le numéro Ordi'Space : le client répond directement au commercial.
 */
export function FeuilleWhatsappClient({
  token,
  nomClient,
  telephone,
  lienAppClient,
  onFermer,
}: {
  token: string;
  nomClient: string;
  telephone: string;
  lienAppClient: string | null;
  onFermer: () => void;
}) {
  const [message, setMessage] = useState(`Bonjour ${nomClient}, `);
  const [reponses, setReponses] = useState<ReponseRapide[] | null>(null);

  useEffect(() => {
    let annule = false;
    apiFetch<ReponseRapide[]>("/reponses-rapides", { token })
      .then((data) => {
        if (!annule) setReponses(data);
      })
      .catch(() => {
        if (!annule) setReponses([]);
      });
    return () => {
      annule = true;
    };
  }, [token]);

  function ajouter(texte: string) {
    setMessage((m) => (m.trim() ? `${m.trimEnd()}\n\n${texte}` : texte));
  }

  function ajouterReponse(reponse: ReponseRapide) {
    ajouter(reponse.contenu);
    // Même compteur "Plus utilisés" que l'écran Réponses rapides.
    apiFetch(`/reponses-rapides/${reponse.id}/copie`, { method: "POST", token }).catch(() => {});
  }

  function ouvrirWhatsapp() {
    window.open(`https://wa.me/${numeroWaMe(telephone)}?text=${encodeURIComponent(message.trim())}`, "_blank", "noopener,noreferrer");
    onFermer();
  }

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/40" onClick={onFermer}>
      <div className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white pb-6 pt-3" onClick={(e) => e.stopPropagation()}>
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-brand-line" />

        <div className="space-y-4 px-5">
          <div className="text-center">
            <p className="text-base font-extrabold text-brand-ink">Écrire au client sur WhatsApp</p>
            <p className="text-xs text-brand-muted">
              {nomClient} · {telephone}
            </p>
          </div>

          <textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            rows={6}
            aria-label="Message"
            className="w-full rounded-2xl border border-brand-line px-3.5 py-3 text-sm text-brand-ink outline-none"
          />

          <div className="space-y-2">
            <p className="text-xs font-bold text-brand-muted">Ajouter au message</p>
            <div className="flex flex-wrap gap-2">
              {lienAppClient ? (
                <button
                  type="button"
                  onClick={() => ajouter(`Suivez votre commande depuis votre espace client Ordi'Space : ${lienAppClient}`)}
                  className="rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700"
                >
                  Lien de l&apos;app client
                </button>
              ) : null}
              {reponses === null ? (
                <span className="px-1 py-1.5 text-xs text-brand-muted">Chargement des réponses rapides…</span>
              ) : (
                reponses.map((reponse) => (
                  <button
                    key={reponse.id}
                    type="button"
                    onClick={() => ajouterReponse(reponse)}
                    className="max-w-full truncate rounded-full bg-[#F5F7FA] px-3 py-1.5 text-xs font-semibold text-brand-ink"
                  >
                    {reponse.titre}
                  </button>
                ))
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={ouvrirWhatsapp}
            disabled={!message.trim()}
            style={{ background: "linear-gradient(93.35deg, #36CE00 0%, #00D8A4 118.39%)" }}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-full text-sm font-bold text-white disabled:opacity-50"
          >
            <WhatsappIcon className="h-5 w-5" />
            Ouvrir WhatsApp
          </button>
        </div>
      </div>
    </div>
  );
}
