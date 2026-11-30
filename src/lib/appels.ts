/**
 * Appels depuis une discussion produit — API backend (AppelController).
 * Module identique dans les apps Coordinateur, Commercial et Fournisseur.
 */

export type ContactAppel = {
  /** "coordination" ou l'id de l'utilisateur (texte). */
  cle: string;
  user_id: number | null;
  nom: string;
  role: string;
  /** Libellé du rôle : "Coordinateur", "Fournisseur", "Commercial". */
  libelle: string;
  telephone: string | null;
  whatsapp_url: string | null;
  interne: boolean;
};

export type StatutAppel = "sonne" | "en_cours" | "termine" | "refuse" | "manque" | "annule";

export type PersonneAppel = { id: number | null; nom: string; role: string };

export type AppelInfo = {
  id: number;
  statut: StatutAppel;
  vers_coordination: boolean;
  est_appelant: boolean;
  appelant: PersonneAppel | null;
  appele: PersonneAppel | null;
  produit: { id: number; nom: string } | null;
  debut_at: string | null;
  fin_at: string | null;
};

export type SignalAppel = { id: number; type: "offre" | "reponse" | "ice"; contenu: string };

/** Serveurs STUN publics (pas de relais TURN pour l'instant — voir AppelController). */
export const SERVEURS_ICE: RTCIceServer[] = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }];

/** "+2250700000000" → "07 00 00 00 00" (affichage). */
export function formaterNumeroAppel(numero: string): string {
  const local = numero.replace(/\D/g, "").replace(/^225(?=\d{10}$)/, "");
  return local.length === 10 ? local.replace(/(\d{2})(?=\d)/g, "$1 ") : numero;
}
