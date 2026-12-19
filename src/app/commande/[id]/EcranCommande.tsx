"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { apiFetch, apiFetchAvecMeta } from "@/lib/api";
import { LIBELLES_STATUT } from "@/lib/statuts";
import { partager } from "@/lib/partage";
import { ChevronLeftIcon, ChevronDownIcon, FlagIcon, MonitorIcon, ShareIcon, WhatsappIcon } from "@/components/icons";
import { DetailCommande } from "@/components/discussion/DetailCommande";
import { BulleMessage } from "@/components/discussion/BulleMessage";
import { BarreDeSaisie } from "@/components/discussion/BarreDeSaisie";
import { useDefilementBas } from "@/lib/defilement";
import { TimelineSuivi } from "@/components/commande/TimelineSuivi";
import { FeuilleChangementStatut } from "@/components/commande/FeuilleChangementStatut";
import { FeuilleModificationCommande } from "@/components/commande/FeuilleModificationCommande";
import { FeuilleSuppressionCommande } from "@/components/commande/FeuilleSuppressionCommande";
import { FeuilleWhatsappClient } from "@/components/commande/FeuilleWhatsappClient";
import type {
  ActionsCommande,
  CommandeDetail,
  DonneesCommandeCreee,
  LivraisonModifiable,
  MessageConversation,
  SuiviEntree,
} from "@/lib/types";
import { useRetour } from "@/lib/navigation";

function formaterDateCommande(iso: string): string {
  const date = new Date(iso.replace(" ", "T"));
  if (Number.isNaN(date.getTime())) return "";

  return `${date.toLocaleDateString("fr-FR", { day: "2-digit", month: "long", year: "numeric" })} · ${date.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}`;
}

/**
 * Détail commande (Information/Suivi) — même écran que chez le Coordinateur
 * (demande explicite "même Zone de gestion d'une commande") : suivi,
 * détails, changement de statut ET discussion normale sur la commande.
 * Mêmes endpoints GET /commandes/{id}, /commandes/{id}/suivi, /commandes/
 * {id}/messages, accessibles au commercial propriétaire — voir Commande::
 * estAccessiblePar()/estAccessibleConversationPar(). Seule différence réelle
 * avec le Coordinateur : FeuilleChangementStatut n'offre que 3 statuts
 * (décision PDG, voir CommandeController::changerStatut()) — pas de
 * "Envoyer à un livreur"/"Commande Terminée", qui restent sa main.
 * En plus, le commercial corrige sa commande (nom, numéro, lieu, date) tant
 * qu'aucun livreur ne l'a, et la supprime tant que son statut n'a jamais
 * changé — boutons pilotés par `meta.actions` (Commande::
 * estModifiableParCommercial()/estSupprimableParCommercial()).
 */
export function EcranCommande({ commandeId }: { commandeId: number }) {
  const { token, user } = useAuth();
  const retour = useRetour("/");

  const [commande, setCommande] = useState<CommandeDetail | null>(null);
  const [apercu, setApercu] = useState<DonneesCommandeCreee | null>(null);
  const [onglet, setOnglet] = useState<"information" | "suivi">("information");
  const [suivi, setSuivi] = useState<SuiviEntree[] | null>(null);
  const [messages, setMessages] = useState<MessageConversation[]>([]);
  const [feuilleStatutOuverte, setFeuilleStatutOuverte] = useState(false);
  const [actions, setActions] = useState<ActionsCommande | null>(null);
  const [livraison, setLivraison] = useState<LivraisonModifiable | null>(null);
  const [feuilleModificationOuverte, setFeuilleModificationOuverte] = useState(false);
  const [feuilleSuppressionOuverte, setFeuilleSuppressionOuverte] = useState(false);
  const [feuilleWhatsappOuverte, setFeuilleWhatsappOuverte] = useState(false);
  const [lienAppClient, setLienAppClient] = useState<string | null>(null);
  // Après suppression : page précédente de l'app, sinon la discussion du produit.
  const produitId = commande?.lignes?.[0]?.produit_id ?? null;
  const retourApresSuppression = useRetour(produitId ? `/produit/${produitId}` : "/");
  // Fil façon WhatsApp : l'API renvoie le plus récent en premier, on
  // l'affiche du plus ancien (haut) au plus récent (bas, près de la saisie).
  const messagesChrono = [...messages].reverse();
  const { ref: filRef, onScroll, enBas, allerEnBas } = useDefilementBas(
    `${onglet}-${suivi ? suivi.length : -1}-${messages.length}-${messages[0]?.id ?? 0}`
  );

  async function chargerCommande() {
    if (!token) return;
    const { data, meta } = await apiFetchAvecMeta<CommandeDetail>(`/commandes/${commandeId}`, { token });
    setCommande(data);
    setApercu((meta.apercu as DonneesCommandeCreee) ?? null);
    setActions((meta.actions as ActionsCommande) ?? null);
    setLivraison((meta.livraison as LivraisonModifiable) ?? null);
    setLienAppClient((meta.lien_app_client as string | null) ?? null);
  }

  async function chargerMessages() {
    if (!token) return;
    const pagination = await apiFetch<{ data: MessageConversation[] }>(`/commandes/${commandeId}/messages`, { token });
    // "commande_creee" est déjà couvert par l'onglet Information (aperçu
    // vivant) et par le premier événement de la timeline — pas la peine de
    // le répéter dans la discussion (même filtre que Cordinateur_App_Web/
    // Ordi'Space_Fournisseur_App).
    setMessages(pagination.data.filter((m) => m.type !== "commande_creee"));
  }

  useEffect(() => {
    if (!token) return;
    let annule = false;

    apiFetchAvecMeta<CommandeDetail>(`/commandes/${commandeId}`, { token })
      .then(({ data, meta }) => {
        if (annule) return;
        setCommande(data);
        setApercu((meta.apercu as DonneesCommandeCreee) ?? null);
        setActions((meta.actions as ActionsCommande) ?? null);
        setLivraison((meta.livraison as LivraisonModifiable) ?? null);
        setLienAppClient((meta.lien_app_client as string | null) ?? null);
      })
      .catch(() => {});

    return () => {
      annule = true;
    };
  }, [token, commandeId]);

  useEffect(() => {
    if (!token || onglet !== "suivi") return;
    let annule = false;

    apiFetch<SuiviEntree[]>(`/commandes/${commandeId}/suivi`, { token })
      .then((data) => {
        if (!annule) setSuivi(data);
      })
      .catch(() => {});

    apiFetch<{ data: MessageConversation[] }>(`/commandes/${commandeId}/messages`, { token })
      .then((pagination) => {
        if (!annule) setMessages(pagination.data.filter((m) => m.type !== "commande_creee"));
      })
      .catch(() => {});

    return () => {
      annule = true;
    };
  }, [onglet, token, commandeId]);

  async function envoyerMessage(texte: string) {
    if (!token) return;
    await apiFetch(`/commandes/${commandeId}/messages`, { method: "POST", token, body: { contenu: texte } });
    allerEnBas();
    await chargerMessages();
  }

  async function envoyerAudio(blob: Blob) {
    if (!token) return;
    const formData = new FormData();
    formData.append("fichier", blob, "message-vocal.webm");
    formData.append("type", "note_vocale");
    await apiFetch(`/commandes/${commandeId}/messages`, { method: "POST", token, body: formData });
    allerEnBas();
    await chargerMessages();
  }

  const titre = commande ? (LIBELLES_STATUT[commande.statut_commande] ?? commande.statut_commande) : "Commande";

  function partagerCommande() {
    if (!apercu) return;
    const lignes = [
      `Commande #${commandeId} — ${titre}`,
      `Produit : ${apercu.nom_produit}`,
      `Client : ${apercu.nom_client}${apercu.telephone ? ` (${apercu.telephone})` : ""}`,
      apercu.zone_livraison ? `Zone de livraison : ${apercu.zone_livraison}` : null,
      `Total : ${apercu.total.toLocaleString("fr-FR")} FCFA`,
    ].filter((ligne): ligne is string => ligne !== null);

    partager(lignes.join("\n"), `Commande #${commandeId}`);
  }

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-brand-line bg-white px-4 py-3">
        <div className="flex items-center gap-3">
          <button type="button" onClick={retour} aria-label="Retour" className="flex h-8 w-8 shrink-0 items-center justify-center text-brand-ink">
            <ChevronLeftIcon className="h-5 w-5" />
          </button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-extrabold text-[color:var(--brand-blue-end)]">{titre}</p>
            {commande ? <p className="text-xs text-brand-muted">{formaterDateCommande(commande.date_commande)}</p> : null}
          </div>
          <button
            type="button"
            onClick={partagerCommande}
            disabled={!apercu}
            aria-label="Partager"
            className="flex h-8 w-8 shrink-0 items-center justify-center text-brand-ink disabled:opacity-40"
          >
            <ShareIcon className="h-5 w-5" />
          </button>
        </div>

        {apercu ? (
          <div className="mt-3 flex gap-2.5 rounded-[9px] bg-white p-2.5" style={{ boxShadow: "1px 1px 2px 0px rgba(0, 0, 0, 0.25)" }}>
            <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-[9px] bg-[#F6F8FE]">
              {apercu.photo ? (
                <Image src={apercu.photo} alt={apercu.nom_produit} fill className="object-cover" sizes="56px" />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-brand-muted">
                  <MonitorIcon className="h-6 w-6" />
                </div>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold text-brand-ink">{apercu.nom_produit}</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                <span className="rounded-full bg-[#F5F7FA] px-2.5 py-1 text-xs font-semibold text-brand-ink">{apercu.nom_client}</span>
                {apercu.zone_livraison ? (
                  <span className="rounded-full bg-[#F5F7FA] px-2.5 py-1 text-xs font-semibold text-brand-muted">{apercu.zone_livraison}</span>
                ) : null}
              </div>
              {apercu.telephone ? (
                <div className="mt-1.5 flex items-center gap-2">
                  <a href={`tel:${apercu.telephone}`} className="text-sm font-semibold text-[color:var(--brand-blue-end)]">
                    {apercu.telephone}
                  </a>
                  <button
                    type="button"
                    onClick={() => setFeuilleWhatsappOuverte(true)}
                    aria-label="Écrire au client sur WhatsApp"
                    style={{ background: "linear-gradient(93.35deg, #36CE00 0%, #00D8A4 118.39%)" }}
                    className="flex h-7 items-center gap-1 rounded-full px-2.5 text-[11px] font-bold text-white"
                  >
                    <WhatsappIcon className="h-3.5 w-3.5" />
                    WhatsApp
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        ) : null}

        <div className="mt-3 flex rounded-full bg-[#EEF1F6] p-1">
          <button
            type="button"
            onClick={() => setOnglet("suivi")}
            className={`flex-1 rounded-full py-2 text-sm font-bold transition-colors ${onglet === "suivi" ? "bg-gradient-espace text-white" : "text-brand-muted"}`}
          >
            Suivie
          </button>
          <button
            type="button"
            onClick={() => setOnglet("information")}
            className={`flex-1 rounded-full py-2 text-sm font-bold transition-colors ${onglet === "information" ? "bg-gradient-espace text-white" : "text-brand-muted"}`}
          >
            Information
          </button>
        </div>
      </div>

      {onglet === "information" ? (
        <div className="flex flex-1 flex-col overflow-hidden">
          <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
            {apercu ? (
              <div className="overflow-hidden rounded-[9px] bg-white">
                <div className="px-3.5 pb-3.5 pt-3">
                  <DetailCommande donnees={apercu} />
                </div>
                <div className="h-4 w-full bg-black" />
              </div>
            ) : (
              <p className="py-10 text-center text-sm text-brand-muted">Chargement…</p>
            )}

            {apercu && (actions?.modifiable || actions?.supprimable) ? (
              <div className="flex gap-3">
                {actions.modifiable ? (
                  <button
                    type="button"
                    onClick={() => setFeuilleModificationOuverte(true)}
                    className="bg-gradient-espace h-11 flex-1 rounded-full text-sm font-bold text-white"
                  >
                    Modifier la commande
                  </button>
                ) : null}
                {actions.supprimable ? (
                  <button
                    type="button"
                    onClick={() => setFeuilleSuppressionOuverte(true)}
                    className="h-11 flex-1 rounded-full border border-rose-300 bg-white text-sm font-bold text-rose-500"
                  >
                    Supprimer
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>

          <BarreDeSaisie
            onEnvoyer={envoyerMessage}
            onEnvoyerAudio={envoyerAudio}
            iconeExtra={<FlagIcon className="h-5 w-5" />}
            onIconeExtra={() => setFeuilleStatutOuverte(true)}
          />
        </div>
      ) : (
        <div className="relative flex flex-1 flex-col overflow-hidden">
          <div ref={filRef} onScroll={onScroll} className="flex-1 space-y-4 overflow-y-auto bg-[#f6f2ed] px-4 py-4">
            <div className="rounded-[26px] bg-white p-4 shadow-sm shadow-slate-900/5">
              {suivi ? <TimelineSuivi entrees={suivi} /> : <p className="py-6 text-center text-sm text-brand-muted">Chargement…</p>}
            </div>

            {messagesChrono.map((message) => (
              <BulleMessage key={message.id} message={message} estMoi={message.auteur_id === user?.id} />
            ))}
          </div>

          {enBas ? null : (
          <button
            type="button"
            aria-label="Revenir en bas"
            onClick={() => allerEnBas(true)}
            className="absolute bottom-20 right-4 flex h-10 w-10 items-center justify-center rounded-full bg-orange-500 text-white shadow-lg"
          >
            <ChevronDownIcon className="h-5 w-5" />
          </button>
          )}

          <BarreDeSaisie onEnvoyer={envoyerMessage} onEnvoyerAudio={envoyerAudio} />
        </div>
      )}

      {feuilleStatutOuverte && token ? (
        <FeuilleChangementStatut
          commandeId={commandeId}
          token={token}
          onFermer={() => setFeuilleStatutOuverte(false)}
          onApplique={() => {
            setFeuilleStatutOuverte(false);
            chargerCommande();
            if (onglet === "suivi") {
              apiFetch<SuiviEntree[]>(`/commandes/${commandeId}/suivi`, { token }).then(setSuivi);
            }
          }}
        />
      ) : null}

      {feuilleModificationOuverte && token && apercu ? (
        <FeuilleModificationCommande
          commandeId={commandeId}
          produitId={produitId}
          token={token}
          apercu={apercu}
          livraison={livraison}
          onFermer={() => setFeuilleModificationOuverte(false)}
          onApplique={(nouvelApercu) => {
            setFeuilleModificationOuverte(false);
            setApercu(nouvelApercu);
            chargerCommande().catch(() => {});
          }}
        />
      ) : null}

      {feuilleWhatsappOuverte && token && apercu?.telephone ? (
        <FeuilleWhatsappClient
          token={token}
          nomClient={apercu.nom_client}
          telephone={apercu.telephone}
          lienAppClient={lienAppClient}
          onFermer={() => setFeuilleWhatsappOuverte(false)}
        />
      ) : null}

      {feuilleSuppressionOuverte && token ? (
        <FeuilleSuppressionCommande
          commandeId={commandeId}
          token={token}
          onFermer={() => setFeuilleSuppressionOuverte(false)}
          onSupprimee={() => {
            setFeuilleSuppressionOuverte(false);
            retourApresSuppression();
          }}
        />
      ) : null}
    </div>
  );
}
