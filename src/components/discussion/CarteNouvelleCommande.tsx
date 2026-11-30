"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ChevronDownIcon, ChevronRightIcon } from "@/components/icons";
import { DetailCommande } from "@/components/discussion/DetailCommande";
import { DEGRADE_STATUT, LIBELLES_STATUT } from "@/lib/statuts";
import { formaterTempsRelatif } from "@/lib/temps";
import type { CommandeCarte, DonneesCommandeCreee } from "@/lib/types";

/** Événement écouté par la discussion produit : une commande a changé, on recharge le fil. */
export const EVENEMENT_COMMANDE_MODIFIEE = "ordispace:commande-modifiee";

/**
 * Carte « Nouvelle commande » de la discussion produit — UNE seule carte par
 * commande : le détail de la commande à sa création (DetailCommande) et, en
 * direct, son statut, ses activités non lues et sa dernière action (le
 * backend ne renvoie plus de carte de statut séparée quand celle-ci est dans
 * le fil). Toucher la carte ouvre le détail complet de la commande.
 */
export function CarteNouvelleCommande({
  donnees,
  commandeId,
  suivi,
}: {
  donnees: DonneesCommandeCreee;
  commandeId: number | null;
  suivi?: CommandeCarte | null;
}) {
  const router = useRouter();
  const [ouvert, setOuvert] = useState(true);
  const statut = suivi?.statut ?? null;
  const destination = commandeId ? `/commande/${commandeId}` : null;

  return (
    <div className="mx-4 overflow-hidden rounded-[9px] bg-white">
      <button type="button" onClick={() => setOuvert((v) => !v)} className="relative flex w-full items-center justify-center bg-black px-3.5 py-2.5">
        {suivi && suivi.nouvelles_activites > 0 ? (
          <span className="absolute left-3 flex items-center gap-1.5">
            <span className="relative flex h-5 w-5 items-center justify-center">
              <Image src="/images/discuter.png" alt="" width={20} height={20} className="h-5 w-5 object-contain" />
              <span className="absolute -right-1.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white">
                {suivi.nouvelles_activites}
              </span>
            </span>
          </span>
        ) : null}
        <span className="text-xs font-extrabold uppercase tracking-wide text-white">Nouvelle commande</span>

        <span className="absolute right-3 flex h-[22px] w-[23px] shrink-0 items-center justify-center rounded-full bg-white">
          <ChevronDownIcon className={`h-3.5 w-3.5 text-black transition-transform duration-200 ${ouvert ? "rotate-180" : ""}`} />
        </span>
      </button>

      {statut ? (
        <div className="flex flex-wrap items-center gap-2 px-3.5 pt-3">
          <span
            className="whitespace-nowrap rounded-full px-3 py-1 text-[11px] font-extrabold uppercase tracking-wide text-white"
            style={{ background: DEGRADE_STATUT[statut] ?? DEGRADE_STATUT.en_attente }}
          >
            {LIBELLES_STATUT[statut] ?? statut}
          </span>
          {commandeId ? <span className="whitespace-nowrap text-[11px] font-semibold text-brand-muted">Commande n°{commandeId}</span> : null}
        </div>
      ) : null}

      {ouvert ? (
        <>
          <div
            role={destination ? "button" : undefined}
            tabIndex={destination ? 0 : undefined}
            onClick={() => destination && router.push(destination)}
            onKeyDown={(e) => e.key === "Enter" && destination && router.push(destination)}
            className={`px-3.5 pb-3 pt-3 ${destination ? "cursor-pointer" : ""}`}
            aria-label={destination ? `Voir le détail de la commande n°${commandeId}` : undefined}
          >
            <DetailCommande donnees={donnees} />
          </div>

          {suivi?.dernier_suivi ? (
            <div className="mx-3.5 mb-3 flex items-start gap-2 rounded-xl bg-[#F5F7FA] px-3 py-2">
              <div className="min-w-0 flex-1">
                {suivi.dernier_suivi.acteur ? <p className="text-xs font-bold text-brand-ink">{suivi.dernier_suivi.acteur}</p> : null}
                <p className="text-xs text-brand-muted">{suivi.dernier_suivi.texte}</p>
              </div>
              <span className="shrink-0 text-[11px] text-brand-muted">{formaterTempsRelatif(suivi.dernier_suivi.date)}</span>
            </div>
          ) : null}

          {destination ? (
            <button
              type="button"
              onClick={() => router.push(destination)}
              className="flex w-full items-center justify-center gap-1 bg-black py-2 text-xs font-bold text-white"
            >
              Voir la commande <ChevronRightIcon className="h-3.5 w-3.5" />
            </button>
          ) : (
            <div className="h-4 w-full bg-black" />
          )}
        </>
      ) : null}
    </div>
  );
}
