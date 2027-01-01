// Un nom de fournisseur écrit une fois sert ensuite : il est proposé d'avance pour les pièces du même magasin. Une proposition seulement, jamais une réponse.
import { normaliser } from './texte.js';

const COURRIELS = /^(GMAIL|ORANGE|WANADOO|FREE|SFR|LAPOSTE|HOTMAIL|OUTLOOK|YAHOO|ICLOUD)\./;
/** Un vrai numéro SIREN a une clé : elle écarte les suites de chiffres prises au hasard. */
function sirenValide(n) {
  let s = 0;
  for (let i = 0; i < 9; i++) { let c = Number(n[i]); if (i % 2) { c *= 2; if (c > 9) c -= 9; } s += c; }
  return s > 0 && s % 10 === 0;
}
/** Ce qui désigne un magasin dans l'en-tête d'une pièce : numéro SIREN, site ou adresse mail, téléphone. */
export function indices(entete = '') {
  const t = normaliser(entete), l = new Set();
  for (const [x] of t.matchAll(/(?<!\d)\d{3}[ .]?\d{3}[ .]?\d{3}(?:[ .]?\d{5})?(?!\d)/g)) { const n = x.replace(/\D/g, '').slice(0, 9); if (sirenValide(n)) l.add(`siren ${n}`); }
  for (const [, n] of t.matchAll(/\bFR ?\d{2} ?(\d{3} ?\d{3} ?\d{3})(?!\d)/g)) { const s = n.replace(/\D/g, ''); if (sirenValide(s)) l.add(`siren ${s}`); }
  for (const [, d] of t.matchAll(/(?:\bWWW\.|@)([A-Z0-9-]+\.[A-Z]{2,6})\b/g)) if (!COURRIELS.test(d)) l.add(`site ${d}`);
  for (const [x] of t.matchAll(/(?<!\d)0[1-9](?:[ .-]?\d{2}){4}(?!\d)/g)) l.add(`tel ${x.replace(/\D/g, '')}`);
  return [...l];
}

const mots = (s) => ` ${normaliser(s).replace(/[^A-Z0-9]+/g, ' ').trim()} `;
/**
 * docs : pièces lues ; corrections : vos réponses, par pièce. Rend (pièce) → nom déjà écrit pour le même magasin, ou ''.
 * Un indice présent chez deux fournisseurs (votre propre téléphone, le mot « total ») ne désigne personne.
 */
export function fournisseursRetenus(docs, corrections) {
  const ecrits = new Map();
  for (const d of docs) { const f = corrections[d.id]?.fournisseur; if (f) ecrits.set(normaliser(f), f); }
  if (!ecrits.size) return () => '';
  const noms = [...ecrits].map(([cle, nom]) => ({ cle, nom, dit: mots(nom) })).filter((x) => x.dit.length >= 7);
  const chez = new Map(), lus = new Map();
  const lire = (d) => {
    if (!lus.has(d.id)) { const t = mots(d.entete ?? ''); lus.set(d.id, [...indices(d.entete), ...noms.filter((x) => t.includes(x.dit)).map((x) => `nom ${x.cle}`)]); }
    return lus.get(d.id);
  };
  for (const d of docs) {
    const f = normaliser(d.fournisseur ?? '');
    if (f) for (const i of lire(d)) chez.set(i, (chez.get(i) ?? new Set()).add(f));
  }
  return (d) => {
    if (!d?.entete) return '';
    const trouves = new Set();
    for (const i of lire(d)) {
      const l = chez.get(i);
      // Le nom écrit en toutes lettres suffit, même si la pièce d'origine était illisible.
      if (i.startsWith('nom ') && (!l || (l.size === 1 && l.has(i.slice(4))))) trouves.add(i.slice(4));
      else if (l?.size === 1 && ecrits.has([...l][0])) trouves.add([...l][0]);
    }
    return trouves.size === 1 ? ecrits.get([...trouves][0]) : '';
  };
}
