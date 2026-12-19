"use client";

import { useState } from "react";
import { apiFetch, messageErreurApi } from "@/lib/api";

/**
 * Confirmation avant suppression définitive — DELETE /commercial/commandes/
 * {id} (Commercial\CommandeController::supprimer()). Possible seulement tant
 * que le statut n'a jamais changé : l'écran n'affiche le bouton que dans ce
 * cas, et le backend le revérifie (un coordinateur a pu valider entre-temps).
 */
export function FeuilleSuppressionCommande({
  commandeId,
  token,
  onFermer,
  onSupprimee,
}: {
  commandeId: number;
  token: string;
  onFermer: () => void;
  onSupprimee: () => void;
}) {
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  async function supprimer() {
    if (enCours) return;
    setErreur(null);
    setEnCours(true);
    try {
      await apiFetch(`/commercial/commandes/${commandeId}`, { method: "DELETE", token });
      onSupprimee();
    } catch (e) {
      setErreur(messageErreurApi(e));
      setEnCours(false);
    }
  }

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/40" onClick={onFermer}>
      <div className="w-full max-w-md rounded-t-3xl bg-white pb-6 pt-3" onClick={(e) => e.stopPropagation()}>
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-brand-line" />

        <div className="space-y-4 px-5">
          <p className="text-center text-base font-extrabold text-brand-ink">Supprimer la commande ?</p>
          <p className="text-center text-sm text-brand-muted">
            La commande n°{commandeId} sera définitivement supprimée et ne pourra pas être récupérée.
          </p>

          {erreur ? <p className="text-center text-xs text-rose-500">{erreur}</p> : null}

          <div className="flex gap-3">
            <button type="button" onClick={onFermer} className="h-12 flex-1 rounded-full border border-brand-line text-sm font-bold text-brand-ink">
              Annuler
            </button>
            <button
              type="button"
              disabled={enCours}
              onClick={supprimer}
              className="h-12 flex-1 rounded-full bg-rose-500 text-sm font-bold text-white disabled:opacity-50"
            >
              {enCours ? "Suppression…" : "Supprimer"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
