// Répondre en série : les dépenses sans justificatif, réunies par nom, pour donner une seule réponse à toutes.
import { normaliser } from './texte.js';
import { cleLibelle, estVersementEspeces, jourOperation, regleApplicable } from './rapprochement.js';

export const PERSO = 'Dépense personnelle';
/** Nom court et raison d'une réponse proposée, quand le libellé parle de lui-même. Une proposition seulement. */
const INDICES = [
  [/\b(FCP|SICAV|OPCVM|SIF)\b/, 'Placement', 'Le libellé parle d’un placement : il n’y a pas de facture.'],
  [/\bDSN|\b(RETRAITE|PREVOYANCE)\b/, 'Cotisation', 'Le libellé parle d’une cotisation sociale : il n’y a pas de facture.'],
  [/\bASSUR\w*|\bCONTRAT\b/, null, 'Un avis d’échéance suffit souvent pour toute l’année : rangez-le dans Factures › Pro, et le programme le rattache à chaque prélèvement.'],
];

const cleDuGroupe = (o, fournisseur) => (estVersementEspeces(o) ? 'DEPOT' : fournisseur ? `F ${normaliser(fournisseur)}` : `L ${cleLibelle(o.libelle) || normaliser(o.libelle)}`);

/**
 * Dépenses sans justificatif réunies par fournisseur, sinon par nom à la banque ; les plus nombreuses d'abord.
 * Ce qui n'est arrivé qu'une fois va dans un dernier groupe, « seules ».
 * Rend [{ cle, nom, ops, total, raison, conseil, seules }].
 */
export function groupesSansJustificatif(operations, statuts, fournisseurs = new Map()) {
  const par = new Map();
  for (const o of operations) {
    if (statuts.get(o.id)?.statut !== 'manquant') continue;
    const f = fournisseurs.get(o.id), cle = cleDuGroupe(o, f);
    if (!par.has(cle)) par.set(cle, { cle, nom: cle === 'DEPOT' ? 'Dépôts d’espèces' : f || cleLibelle(o.libelle) || o.libelle, ops: [] });
    par.get(cle).ops.push(o);
  }
  const groupes = [], seules = [];
  for (const g of par.values()) (g.ops.length > 1 || g.cle === 'DEPOT' ? groupes : seules).push(g);
  if (seules.length) groupes.push({ cle: 'SEULES', nom: 'Dépenses arrivées une seule fois', ops: seules.flatMap((g) => g.ops), seules: true });
  return groupes.map((g) => {
    const ops = g.ops.sort((a, b) => jourOperation(a).localeCompare(jourOperation(b)));
    const [, raison = null, conseil = ''] = g.cle === 'DEPOT' ? [0, 'Dépôt d’espèces, le relevé suffit', 'Le dépôt est écrit sur le relevé. Si vous gardez les bordereaux, scannez-les plutôt.']
      : g.seules ? [] : INDICES.find(([r]) => ops.every((o) => r.test(normaliser(o.libelle)))) ?? [];
    return { ...g, ops, raison, conseil, total: ops.reduce((t, o) => t + Math.abs(o.montant), 0) };
  }).sort((a, b) => !!a.seules - !!b.seules || b.ops.length - a.ops.length || b.total - a.total);
}

/**
 * Mots d'une règle qui vaudrait pour tout ce groupe, à l'avenir aussi, ou null.
 * Jamais de règle qui toucherait une dépense déjà justifiée ou en attente d'une autre réponse.
 */
export function regleDuGroupe({ cle, ops, seules }, operations, statuts) {
  if (seules || cle === 'DEPOT' || !ops.length) return null;
  const mots = cleLibelle(ops[0].libelle), regles = [{ mots }], dedans = new Set(ops.map((o) => o.id));
  if (!mots || !ops.every((o) => regleApplicable(o, regles))) return null;
  return operations.some((o) => o.montant < 0 && !dedans.has(o.id) && statuts.get(o.id)?.statut !== 'aucun' && regleApplicable(o, regles)) ? null : mots;
}

/** Événements d'une réponse en série. reponse : 'aucun', 'perso' ou 'perdu'. */
export function repondreEnSerie({ serie, ops, reponse, raison, regle }) {
  if (regle && reponse === 'aucun') return [{ type: 'regle', mots: regle, raison: raison || 'Votre règle', serie }];
  const choix = reponse === 'perdu' ? { choix: 'perdu' } : { choix: 'aucun', raison: reponse === 'perso' ? PERSO : raison || 'Votre choix' };
  return ops.map((op) => ({ type: 'decision', op, ...choix, serie }));
}

/** Réponses en série encore valables, la plus récente d'abord : [{ serie, le, ops, regle, choix, raison }]. */
export function seriesDonnees(evenements, e) {
  const l = new Map();
  for (const ev of evenements) {
    if (!ev.serie) continue;
    const s = l.get(ev.serie) ?? { serie: ev.serie, le: ev.t, ops: [], regle: null, choix: ev.choix ?? 'aucun', raison: ev.raison };
    l.set(ev.serie, s);
    if (ev.type === 'decision' && e.decisions[ev.op]?.serie === ev.serie) s.ops.push(ev.op);
    if (ev.type === 'regle' && ev.actif !== false && e.regles.find((r) => normaliser(r.mots) === normaliser(ev.mots))?.serie === ev.serie) s.regle = ev.mots;
  }
  return [...l.values()].filter((s) => s.ops.length || s.regle).reverse();
}
export const annulerSerie = ({ ops, regle }) => [...ops.map((op) => ({ type: 'decision', op, choix: 'annuler' })), ...(regle ? [{ type: 'regle', mots: regle, actif: false }] : [])];
