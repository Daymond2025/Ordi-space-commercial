"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { ApiRequestError, apiFetch } from "@/lib/api";
import { formaterNumeroAppel, type ContactAppel } from "@/lib/appels";
import { useAppels } from "./Appels";

/**
 * Icône téléphone des discussions produit : ouvre une feuille avec les
 * personnes joignables (Coordination, Fournisseur, Commerciaux selon le rôle)
 * et, pour chacune, trois moyens — appel dans l'app, appel téléphonique
 * (opérateur) ou WhatsApp. Module identique Coordinateur / Commercial / Fournisseur.
 */
export function BoutonAppel({ produitId, className }: { produitId: number; className?: string }) {
  const [ouvert, setOuvert] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOuvert(true)}
        aria-label="Appeler"
        className={className ?? "flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-brand-line"}
      >
        <Image src="/images/telephone.png" alt="" width={18} height={18} className="h-[18px] w-[18px] object-contain" />
      </button>
      {ouvert ? <FeuilleAppel produitId={produitId} onFermer={() => setOuvert(false)} /> : null}
    </>
  );
}

function FeuilleAppel({ produitId, onFermer }: { produitId: number; onFermer: () => void }) {
  const { token } = useAuth();
  const { appelerEnInterne, occupe } = useAppels();
  const [contacts, setContacts] = useState<ContactAppel[] | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    let annule = false;
    apiFetch<ContactAppel[]>(`/produits/${produitId}/contacts-appel`, { token })
      .then((liste) => {
        if (!annule) setContacts(liste);
      })
      .catch((e) => {
        if (!annule) setErreur(e instanceof ApiRequestError ? e.message : "Impossible de charger les contacts. Vérifie ta connexion.");
      });
    return () => {
      annule = true;
    };
  }, [token, produitId]);

  return (
    <div className="fixed inset-0 z-[95] flex items-end justify-center bg-black/45 md:items-center" onClick={onFermer}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="max-h-[85dvh] w-full max-w-xl overflow-y-auto rounded-t-[28px] bg-white px-5 pb-[max(2rem,env(safe-area-inset-bottom))] pt-4 md:rounded-[28px]"
        role="dialog"
        aria-modal="true"
        aria-label="Appeler"
      >
        <div className="mx-auto mb-4 h-1.5 w-12 rounded-full bg-slate-200 md:hidden" />
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-black text-slate-900">Appeler</h2>
          <button type="button" onClick={onFermer} aria-label="Fermer" className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 text-slate-500">
            ×
          </button>
        </div>

        {erreur ? (
          <p className="mt-4 rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-600">{erreur}</p>
        ) : contacts === null ? (
          <p className="py-8 text-center text-sm text-slate-500">Chargement…</p>
        ) : contacts.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-500">Personne à appeler pour ce produit.</p>
        ) : (
          <div className="mt-4 flex flex-col gap-3">
            {contacts.map((contact) => (
              <CarteContact
                key={contact.cle}
                contact={contact}
                occupe={occupe}
                onInterne={() => {
                  onFermer();
                  void appelerEnInterne(produitId, contact);
                }}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function CarteContact({ contact, occupe, onInterne }: { contact: ContactAppel; occupe: boolean; onInterne: () => void }) {
  return (
    <div className="rounded-2xl border border-slate-200 p-3.5">
      <div className="flex items-center gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-blue-50 text-sm font-black text-[color:var(--brand-blue-end)]">
          {contact.nom
            .split(/\s+/)
            .slice(0, 2)
            .map((m) => m[0]?.toUpperCase() ?? "")
            .join("")}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-extrabold text-slate-900">{contact.nom}</p>
          <p className="text-xs text-slate-500">
            {contact.libelle}
            {contact.telephone ? ` · ${formaterNumeroAppel(contact.telephone)}` : ""}
          </p>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2">
        <Option
          label="Dans l'app"
          aide="Gratuit, par internet"
          fond="linear-gradient(135deg, #0077FF 0%, #00BFFF 100%)"
          desactive={occupe || !contact.interne}
          onClick={onInterne}
          icone={
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
              <rect x="9" y="3" width="6" height="11" rx="3" />
              <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
            </svg>
          }
        />
        <Option
          label="Téléphone"
          aide={contact.telephone ? "Appel opérateur" : "Numéro absent"}
          fond="linear-gradient(135deg, #334155 0%, #64748b 100%)"
          href={contact.telephone ? `tel:${contact.telephone}` : undefined}
          icone={
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden>
              <path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1z" />
            </svg>
          }
        />
        <Option
          label="WhatsApp"
          aide={contact.whatsapp_url ? "Ouvre WhatsApp" : "Numéro absent"}
          fond="linear-gradient(135deg, #25D366 0%, #128C7E 100%)"
          href={contact.whatsapp_url ?? undefined}
          externe
          icone={
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden>
              <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6a2.7 2.7 0 0 0 1.8-1.3 2.2 2.2 0 0 0 .2-1.3c-.1-.1-.3-.2-.5-.3z" />
            </svg>
          }
        />
      </div>
    </div>
  );
}

function Option({
  label,
  aide,
  fond,
  icone,
  href,
  externe,
  onClick,
  desactive,
}: {
  label: string;
  aide: string;
  fond: string;
  icone: React.ReactNode;
  href?: string;
  externe?: boolean;
  onClick?: () => void;
  desactive?: boolean;
}) {
  const contenu = (
    <>
      <span className="flex h-10 w-10 items-center justify-center rounded-full text-white" style={{ background: fond }}>
        {icone}
      </span>
      <span className="mt-1.5 text-xs font-extrabold text-slate-900">{label}</span>
      <span className="text-[10px] leading-tight text-slate-500">{aide}</span>
    </>
  );
  const classe = "flex flex-col items-center rounded-xl bg-slate-50 px-1 py-2.5 text-center transition-transform active:scale-95";

  if (onClick) {
    return (
      <button type="button" onClick={onClick} disabled={desactive} className={`${classe} disabled:opacity-40`}>
        {contenu}
      </button>
    );
  }
  if (!href) {
    return <span className={`${classe} opacity-40`}>{contenu}</span>;
  }
  return (
    <a href={href} target={externe ? "_blank" : undefined} rel={externe ? "noopener noreferrer" : undefined} className={classe}>
      {contenu}
    </a>
  );
}
