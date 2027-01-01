// Choisir une pièce pour une dépense : les plus probables d'abord, avec la raison, et une recherche jusque dans le texte lu.
import { dateFr, ecartJours, euros, normaliser } from './texte.js';
import { jourOperation, memeFournisseur } from './rapprochement.js';

const enMots = (s) => normaliser(s).replace(/[^A-Z0-9]+/g, ' ').trim();
const montantEcrit = (c) => (c / 100).toFixed(2).replace('.', ',');

/**
 * Ce qui a été tapé se trouve-t-il dans la pièce ? 0 : non. 1 : dans le texte du document. 2 : dans son nom, son fournisseur ou son total.
 * Chaque mot compte, dans n'importe quel ordre, sans accents ; un montant se tape avec une virgule ou un point.
 */
export function trouvee(doc, cherche) {
  const q = normaliser(cherche).trim();
  if (!q) return 2;
  const m = q.replace(/\s|€|\bEUR\b/g, '').replace('.', ',');
  if (/^\d+(,\d{0,2})?$/.test(m)) {
    if (doc.total && montantEcrit(doc.total.montant).startsWith(m)) return 2;
    if (m.includes(',') && (doc.montants ?? []).some((x) => montantEcrit(x.montant ?? x).startsWith(m))) return 1;
  }
  const ecrits = enMots(q).split(' ').filter(Boolean), utiles = ecrits.filter((x) => !/^(ET|DE|DU|DES|LA|LE|LES|L|D|EN|AU|AUX)$/.test(x)), mots = utiles.length ? utiles : ecrits, nom = ` ${enMots(`${doc.fournisseur || ''} ${doc.nom}`)}`, tout = `${nom} ${enMots(doc.entete ?? '')}`;
  if (!mots.length) return 0;
  return mots.every((x) => nom.includes(` ${x}`)) ? 2 : mots.every((x) => tout.includes(` ${x}`)) ? 1 : 0;
}

/**
 * op : la dépense ; docs : pièces lues ; exclues : celles déjà avec cette dépense ; prises : Map pièce → autre dépense ;
 * manque : ce qui reste à expliquer quand on ajoute une facture, sinon 0.
 * Rend [{ doc, raison, prise }], les plus probables d'abord.
 */
export function proposerPieces({ op, docs, exclues = new Set(), prises = new Map(), cherche = '', manque = 0, max = 40 }) {
  const paye = Math.abs(op.montant), vise = manque > 0 ? manque : paye, jour = jourOperation(op);
  const loin = (d) => (d.date ? Math.abs(ecartJours(d.date, jour)) : 60);
  const candidates = docs.filter((d) => !exclues.has(d.id));
  // Deux pièces libres qui font ensemble le compte : proches de la dépense, et l'une de l'autre.
  const proches = candidates.filter((d) => d.total && d.total.montant > 0 && d.total.montant < vise && !prises.has(d.id) && !d.depot && !d.ticketCarte && d.date && loin(d) <= 45), paire = new Map();
  for (const [i, a] of proches.entries()) for (const b of proches.slice(i + 1)) {
    if (a.total.montant + b.total.montant !== vise || Math.abs(ecartJours(a.date, b.date)) > 15 || !(memeFournisseur(op.libelle, a.fournisseur) || memeFournisseur(a.fournisseur, b.fournisseur))) continue;
    if (!paire.has(a.id)) paire.set(a.id, b);
    if (!paire.has(b.id)) paire.set(b.id, a);
  }
  const ranger = (d) => {
    const t = d.total?.montant, b = paire.get(d.id);
    if (manque > 0 && t === manque) return [0, `Complète le compte : il manquait ${euros(manque)}`];
    if (t === paye) return [1, 'Même montant que le paiement'];
    if (b) return [2, `Avec ${b.fournisseur || b.nom}, ${euros(b.total.montant)}, le compte est exact`];
    if (loin(d) <= 45 && memeFournisseur(op.libelle, d.fournisseur)) return [3, 'Même fournisseur, date proche'];
    return [4, ''];
  };
  return candidates.map((doc) => ({ doc, vu: trouvee(doc, cherche) })).filter((x) => x.vu)
    .map(({ doc, vu }) => {
      const [rang, raison] = ranger(doc), prise = prises.get(doc.id) ?? null, ecart = doc.total ? Math.min(100, (Math.abs(doc.total.montant - vise) / vise) * 100) : 100;
      return { doc, prise, raison: raison || (cherche && vu === 1 ? 'Trouvé dans le texte du document' : ''), k: [rang, prise ? 1 : 0, cherche ? 2 - vu : 0, ecart * (rang === 4 ? 1 : 0) + Math.min(60, loin(doc))] };
    })
    .sort((a, b) => { const i = a.k.findIndex((x, n) => x !== b.k[n]); return i < 0 ? 0 : a.k[i] - b.k[i]; })
    .slice(0, max).map(({ doc, raison, prise }) => ({ doc, raison, prise }));
}
/** « CB MAGASIN, 10,00 €, le 1er mars 2026 ». */
export const direDepense = (o) => `${o.libelle.slice(0, 40)}, ${euros(Math.abs(o.montant))}, le ${dateFr(jourOperation(o))}`;
