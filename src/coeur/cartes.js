// Cartes bleues : les quatre derniers chiffres imprimés sur un ticket disent quelle carte a payé, donc quel compte. Rien n'est lu ni écrit ici.
import { normaliser, ecartJours } from './texte.js';

// La lecture d'un scan prend souvent « # » ou « * » pour un X, un K ou un H.
const MASQUE = '#*xXkKhH•·%';
const STRICT = new RegExp(`[${MASQUE}]{6,}(\\d{4})$`), COURT = new RegExp(`[${MASQUE}.]{2,}(\\d{4})(?!\\d)`);

/**
 * Derniers chiffres de la carte écrits dans ce texte : { carte, faibles }.
 * carte : lus derrière une suite de caractères masqués, ou null. faibles : autres lectures possibles et quatre chiffres en fin de ligne, qui ne valent que pour une carte déjà connue.
 * Un numéro de terminal (« ****1234 », masque court) ou un compte bancaire masqué n'est pas une carte.
 */
export function lireCarte(texte) {
  const vus = new Map(), faibles = new Set();
  for (const ligne of texte.split('\n')) {
    const n = normaliser(ligne), serre = ligne.replace(/\s/g, '');
    if (!/\d{4}/.test(serre) || /\b(IBAN|RIB|BIC|COMPTE|MANDAT|TID|HID)\b/.test(n)) continue;
    const m = serre.match(STRICT) ?? (/\b(VISA|MASTERCARD|CB|CARTE)\b/.test(n) && serre.match(COURT));
    if (m) { vus.set(m[1], (vus.get(m[1]) ?? 0) + 1); continue; }
    for (const l of [ligne.trim(), serre]) { const f = l.match(/(?:^|[^\d.,/:-])(\d{4})$/); if (f) faibles.add(f[1]); }
  }
  const [carte = null, ...autres] = [...vus].sort((a, b) => b[1] - a[1]).map(([c]) => c);
  return { carte, faibles: [...new Set([...autres, ...faibles])].filter((c) => c !== carte).slice(0, 40) };
}

/** Fichier où un numéro de carte a des chances d'être imprimé, sans être dans le texte du PDF. */
export function peutPorterCarte({ noms = [], entete = '' }) {
  const n = normaliser(noms.join(' '));
  if (/\b(ESPECES|CHEQUE)\b/.test(n)) return false;
  return /TICKET CB|\d{4}-\d{2}-\d{2} FACTURE (CB|SANS CONTACT|APPLE PAY)\b/.test(n) || [/CARTE BANCAIRE/, /SANS CONTACT/, /TICKET CLIENT/, /\bDEBIT\b/, /\bA0{5,}\d/].filter((r) => r.test(entete)).length >= 2;
}

/**
 * Cartes vues sur les tickets, avec le compte qu'elles débitent.
 * reponses : { '1234': compte, 'perso' ou 'ignorer' }, ce que vous avez dit ; cela passe avant tout.
 * Sinon le compte vient des paiements retrouvés au même montant. Rend [{ carte, a, parVous, docs, payes }] ; a : null si on ne sait pas.
 */
export function cartesVues({ docs, statuts, operations, reponses = {} }) {
  const ops = new Map(operations.map((o) => [o.id, o])), payeur = new Map();
  for (const [id, s] of statuts) for (const d of [s.doc, s.ticket]) if (d && s.statut === 'justifie' && ops.has(id)) payeur.set(d, ops.get(id));
  const lues = new Map();
  for (const d of docs) if (d.carte) lues.set(d.carte, (lues.get(d.carte) ?? 0) + 1);
  // Lue une fois nettement, puis devinée sur un autre ticket : les deux lectures se confirment.
  for (const d of docs) for (const c of faiblesDe(d)) if (c !== d.carte && lues.has(c)) lues.set(c, lues.get(c) + 1);
  // Lue une seule fois et jamais confirmée, c'est peut-être un chiffre mal lu.
  const connues = new Set([...lues].filter(([, n]) => n > 1).map(([c]) => c).concat(Object.keys(reponses).filter((c) => reponses[c])));
  const res = new Map([...new Set([...lues.keys(), ...connues])].map((carte) => [carte, { carte, a: null, parVous: false, connue: connues.has(carte), docs: [], payes: 0, comptes: {} }]));
  for (const d of docs) {
    const x = res.get(carteDe(d, connues));
    if (!x) continue;
    x.docs.push(d.id);
    const op = payeur.get(d.id);
    if (op && op.montant === -(d.total?.montant ?? 0)) { x.payes++; x.comptes[op.compte] = (x.comptes[op.compte] ?? 0) + 1; }
  }
  for (const x of res.values()) {
    const [premier] = Object.entries(x.comptes).sort((a, b) => b[1] - a[1]);
    // Une ressemblance de montant ne suffit pas : presque tous les paiements doivent désigner le même compte.
    if (reponses[x.carte]) Object.assign(x, { a: reponses[x.carte], parVous: true });
    else if (premier && x.connue && premier[1] >= x.payes * 0.9) x.a = premier[0];
    delete x.comptes;
  }
  return [...res.values()].filter((x) => x.docs.length || x.parVous).sort((a, b) => b.docs.length - a.docs.length || a.carte.localeCompare(b.carte));
}

/** « 12,34 » lu sans sa virgule ressemble à une carte 1234 : les montants de la pièce sont écartés. */
function faiblesDe(doc) {
  const montants = new Set([doc.total?.montant, ...(doc.montants ?? [])].map((m) => String(m ?? '').padStart(4, '0')));
  return (doc.cartesFaibles ?? []).filter((c) => !montants.has(c));
}

/** Carte d'une pièce, parmi celles qu'on connaît, ou telle qu'elle a été lue. */
export function carteDe(doc, connues) {
  if (doc.carte && connues.has(doc.carte)) return doc.carte;
  const f = faiblesDe(doc).filter((c) => connues.has(c));
  return f.length === 1 ? f[0] : doc.carte ?? null;
}

/**
 * Tickets scannés deux fois : restés sans paiement, alors qu'une autre pièce du même jour, du même montant et du même
 * fournisseur a déjà le sien. Si c'étaient deux achats, la banque en montrerait deux. Rend une Map id → id de l'autre pièce.
 */
export function ticketsEnDouble(aControler, docs, statuts) {
  const pris = new Set([...statuts.values()].flatMap((s) => [s.doc, s.ticket, ...(s.jointes ?? [])])), res = new Map();
  for (const d of aControler) {
    if (!d.fournisseur) continue;
    const autre = docs.find((x) => x.id !== d.id && pris.has(x.id) && x.date && ecartJours(x.date, d.date) === 0 && x.total?.montant === d.total.montant && x.fournisseur && normaliser(x.fournisseur) === normaliser(d.fournisseur));
    if (autre) res.set(d.id, autre.id);
  }
  return res;
}
