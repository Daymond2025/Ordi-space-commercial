"use client";

import { useEffect, useState } from "react";
import { apiFetchAvecMeta, apiFetch, ApiRequestError, messageErreurApi } from "@/lib/api";
import { formaterMontant, type DonneesCommandeCreee, type LivraisonModifiable, type Localite } from "@/lib/types";

const CHAMP = "w-full rounded-xl border border-brand-line bg-white px-3.5 py-2.5 text-sm text-brand-ink outline-none placeholder:text-brand-muted";

function libelleLocalite(l: Localite): string {
  return l.type === "commune_abidjan" ? `Abidjan, ${l.nom}` : l.nom;
}

/** "AAAA-MM-JJ" et "HH:MM" locaux (inputs date/time), jamais en UTC. */
function enChampsLocaux(iso: string | null): { date: string; heure: string } {
  if (!iso) return { date: "", heure: "" };
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return { date: "", heure: "" };
  const p = (n: number) => String(n).padStart(2, "0");
  return { date: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, heure: `${p(d.getHours())}:${p(d.getMinutes())}` };
}

function aujourdhuiLocal(): string {
  return enChampsLocaux(new Date().toISOString()).date;
}

/**
 * "Modifier la commande" — le commercial corrige le nom, le numéro, le lieu
 * (localité, précision, frais) et la date de livraison d'une commande déjà
 * envoyée : PATCH /commercial/commandes/{id} (Commercial\CommandeController::
 * modifier()). Seuls les champs réellement changés partent ; un nouveau
 * numéro rattache la commande au client qui porte ce numéro (le nom saisi ne
 * sert alors que si ce client n'existe pas encore). Possible tant qu'aucun
 * livreur n'a la commande — l'écran n'affiche le bouton que dans ce cas.
 */
export function FeuilleModificationCommande({
  commandeId,
  produitId,
  token,
  apercu,
  livraison,
  onFermer,
  onApplique,
}: {
  commandeId: number;
  produitId: number | null;
  token: string;
  apercu: DonneesCommandeCreee;
  livraison: LivraisonModifiable | null;
  onFermer: () => void;
  onApplique: (apercu: DonneesCommandeCreee) => void;
}) {
  const dateInitiale = enChampsLocaux(livraison?.date_livraison_prevue ?? null);
  const fraisInitiaux = String(Math.round(livraison?.frais_livraison ?? 0));

  const [localites, setLocalites] = useState<Localite[] | null>(null);
  const [nom, setNom] = useState(apercu.nom_client);
  const [telephone, setTelephone] = useState(apercu.telephone ?? "");
  const [localiteId, setLocaliteId] = useState<number | null>(livraison?.localite_id ?? null);
  const [precision, setPrecision] = useState(livraison?.precision ?? "");
  const [frais, setFrais] = useState(fraisInitiaux);
  const [noteFrais, setNoteFrais] = useState<string | null>(null);
  const [mode, setMode] = useState<"immediate" | "programmee">(dateInitiale.date ? "programmee" : "immediate");
  const [date, setDate] = useState(dateInitiale.date);
  const [heure, setHeure] = useState(dateInitiale.heure);
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    let annule = false;
    apiFetch<Localite[]>("/localites", { token })
      .then((data) => {
        if (!annule) setLocalites(data);
      })
      .catch(() => {});
    return () => {
      annule = true;
    };
  }, [token]);

  /** Nouvelle localité : on propose le tarif du barème, que le commercial garde libre de corriger. */
  async function changerLocalite(id: number | null) {
    setLocaliteId(id);
    setNoteFrais(null);
    if (id === null || produitId === null) return;
    try {
      const r = await apiFetch<{ frais_livraison: number }>(`/produits/${produitId}/frais-livraison?localite_id=${id}`, { token });
      setFrais(String(Math.round(r.frais_livraison)));
      setNoteFrais(`Tarif prévu : ${formaterMontant(r.frais_livraison)}. Tu peux le modifier.`);
    } catch (e) {
      if (e instanceof ApiRequestError && e.status === 422) {
        setNoteFrais("Aucun tarif prévu pour cette localité — vérifie les frais de livraison.");
      }
    }
  }

  async function enregistrer() {
    if (enCours) return;
    setErreur(null);

    const corps: Record<string, unknown> = {};

    if (!nom.trim()) return setErreur("Le nom du client est obligatoire.");
    if (!telephone.trim()) return setErreur("Le numéro du client est obligatoire.");
    if (nom.trim() !== apercu.nom_client.trim()) corps.nom = nom.trim();
    if (telephone.trim() !== (apercu.telephone ?? "").trim()) corps.telephone = telephone.trim();

    if (livraison) {
      if (!localiteId) return setErreur("Choisis la localité de livraison.");
      if (localiteId !== livraison.localite_id) corps.localite_id = localiteId;
      if (precision.trim() !== (livraison.precision ?? "").trim()) corps.precision = precision.trim() || null;

      const montant = Number(frais);
      if (frais.trim() === "" || !Number.isFinite(montant) || montant < 0) return setErreur("Saisis des frais de livraison valides.");
      if (frais.trim() !== fraisInitiaux) corps.frais_livraison = Math.round(montant);

      let nouvelleDate: Date | null = null;
      if (mode === "programmee") {
        nouvelleDate = date && heure ? new Date(`${date}T${heure}`) : null;
        if (!nouvelleDate || Number.isNaN(nouvelleDate.getTime()) || nouvelleDate.getTime() <= Date.now()) {
          return setErreur("Choisis une date et une heure de livraison à venir.");
        }
      }
      const ancienne = livraison.date_livraison_prevue ? new Date(livraison.date_livraison_prevue).getTime() : null;
      // Comparaison à la minute : les champs date/heure n'ont pas de secondes.
      const nouvelle = nouvelleDate ? nouvelleDate.getTime() : null;
      const memeDate = ancienne === null || nouvelle === null ? ancienne === nouvelle : Math.abs(ancienne - nouvelle) < 60_000;
      if (!memeDate) corps.date_livraison_prevue = nouvelleDate ? nouvelleDate.toISOString() : null;
    }

    if (Object.keys(corps).length === 0) {
      onFermer();
      return;
    }

    setEnCours(true);
    try {
      const { meta } = await apiFetchAvecMeta(`/commercial/commandes/${commandeId}`, { method: "PATCH", token, body: corps });
      onApplique(meta.apercu as DonneesCommandeCreee);
    } catch (e) {
      setErreur(messageErreurApi(e));
    } finally {
      setEnCours(false);
    }
  }

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/40" onClick={onFermer}>
      <div className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white pb-6 pt-3" onClick={(e) => e.stopPropagation()}>
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-brand-line" />

        <div className="space-y-4 px-5">
          <p className="text-center text-base font-extrabold text-brand-ink">Modifier la commande</p>

          <div className="space-y-2">
            <p className="text-xs font-bold text-brand-muted">Client</p>
            <input value={nom} onChange={(e) => setNom(e.target.value)} placeholder="Nom du client" maxLength={100} aria-label="Nom du client" className={CHAMP} />
            <input
              value={telephone}
              onChange={(e) => setTelephone(e.target.value)}
              placeholder="Numéro de téléphone"
              inputMode="tel"
              maxLength={30}
              aria-label="Numéro de téléphone"
              className={CHAMP}
            />
            <p className="text-[11px] text-brand-muted">Un nouveau numéro rattache la commande au client qui porte ce numéro.</p>
          </div>

          {livraison ? (
            <>
              <div className="space-y-2">
                <p className="text-xs font-bold text-brand-muted">Lieu de livraison</p>
                <select
                  value={localiteId ?? ""}
                  onChange={(e) => changerLocalite(e.target.value ? Number(e.target.value) : null)}
                  aria-label="Localité de livraison"
                  className={CHAMP}
                >
                  <option value="">{localites ? "Choisir la localité de livraison" : "Chargement…"}</option>
                  {localites?.map((l) => (
                    <option key={l.id} value={l.id}>
                      {libelleLocalite(l)}
                    </option>
                  ))}
                </select>
                <input
                  value={precision}
                  onChange={(e) => setPrecision(e.target.value)}
                  placeholder="Précision du lieu (quartier, repère…)"
                  maxLength={255}
                  aria-label="Précision du lieu"
                  className={CHAMP}
                />
                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-brand-muted">Frais de livraison (CFA)</span>
                  <input type="number" inputMode="numeric" min={0} value={frais} onChange={(e) => setFrais(e.target.value)} className={CHAMP} />
                </label>
                {noteFrais ? <p className="text-[11px] text-brand-muted">{noteFrais}</p> : null}
              </div>

              <div className="space-y-2">
                <p className="text-xs font-bold text-brand-muted">Date de livraison</p>
                <div className="flex h-11 rounded-full bg-[#EEF1F6] p-1">
                  {(
                    [
                      ["immediate", "Immédiate"],
                      ["programmee", "Choisir une date"],
                    ] as const
                  ).map(([valeur, libelle]) => (
                    <button
                      key={valeur}
                      type="button"
                      onClick={() => setMode(valeur)}
                      aria-pressed={mode === valeur}
                      className={`flex-1 rounded-full text-sm font-semibold transition-colors ${mode === valeur ? "bg-gradient-espace text-white" : "text-brand-muted"}`}
                    >
                      {libelle}
                    </button>
                  ))}
                </div>
                {mode === "programmee" ? (
                  <div className="grid grid-cols-2 gap-2">
                    <input type="date" value={date} min={aujourdhuiLocal()} onChange={(e) => setDate(e.target.value)} aria-label="Date de livraison" className={CHAMP} />
                    <input type="time" value={heure} onChange={(e) => setHeure(e.target.value)} aria-label="Heure de livraison" className={CHAMP} />
                  </div>
                ) : null}
              </div>
            </>
          ) : null}

          {erreur ? <p className="text-center text-xs text-rose-500">{erreur}</p> : null}

          <div className="flex gap-3">
            <button type="button" onClick={onFermer} className="h-12 flex-1 rounded-full border border-brand-line text-sm font-bold text-brand-ink">
              Annuler
            </button>
            <button
              type="button"
              disabled={enCours}
              onClick={enregistrer}
              className="bg-gradient-espace h-12 flex-[2] rounded-full text-sm font-bold text-white disabled:opacity-50"
            >
              {enCours ? "Enregistrement…" : "Enregistrer"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
