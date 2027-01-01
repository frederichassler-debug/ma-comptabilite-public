// Impression des factures pour le classeur : ce qui reste à imprimer, combien de pages, et sur quelles feuilles. Rien n'est lu ni écrit ici.
import { normaliser, finDeMois } from './texte.js';

/** Pages imprimées, fournisseur par fournisseur. */
export const PAGES = { toutes: 'Toutes les pages', 1: 'La 1re page', '1-2': 'Les 2 premières', 0: 'Ne pas imprimer' };

// docs : pièce → date d'impression, ou null si elle n'est finalement pas sortie. debut : depuis quand on sait ce qui est déjà imprimé.
export const impressionInitiale = () => ({ docs: {}, debut: null, dernier: null, rectoVerso: true, fournisseurs: {}, rappel: 'mois', report: null });

export const cleFournisseur = (nom) => normaliser(nom);

export function appliquerImpression(p, ev) {
  switch (ev.type) {
    case 'impression-faite':
      for (const d of ev.docs) p.docs[d] = ev.t;
      // Ce que l'ancien outil avait déjà imprimé ne compte pas comme l'impression du mois.
      if (!ev.reprise) p.dernier = ev.t.slice(0, 10);
      break;
    case 'impression-a-refaire': for (const d of ev.docs) p.docs[d] = null; break;
    case 'impression-debut': p.debut ??= ev.t.slice(0, 10); break;
    case 'impression-fournisseur': p.fournisseurs[cleFournisseur(ev.fournisseur)] = { ...p.fournisseurs[cleFournisseur(ev.fournisseur)], ...ev.valeurs }; break;
    case 'impression-reglage': Object.assign(p, ev.valeurs); break;
  }
}

const morceaux = (relatif) => relatif.normalize('NFC').split(/[\\/]/);
/** Le classeur suit les dossiers : Pro / année / fournisseur. */
export function placeDansClasseur(relatif) {
  const m = morceaux(relatif);
  return { annee: Number(m[1]) || null, fournisseur: m.length > 3 ? m[2] : 'Divers' };
}
const ecartee = (relatif) => morceaux(relatif).some((x) => { const n = normaliser(x); return /RELEVE/.test(n) || /^[_ ]*A TRIER$/.test(n); });

const SPEC = /^\d+(-\d+)?(,\d+(-\d+)?)*$/;
export const pagesPropres = (s) => { const t = normaliser(s).toLowerCase().replaceAll(' ', ''); return t === '0' || SPEC.test(t) ? t : 'toutes'; };
/** « 1-2,4 » pour un document de n pages : les numéros à imprimer. Si rien ne correspond, tout le document. */
export function pagesVoulues(spec, n) {
  const toutes = Array.from({ length: n }, (_, i) => i + 1);
  if (spec === '0') return [];
  if (!spec || spec === 'toutes') return toutes;
  const l = spec.split(',').map((x) => x.split('-').map(Number)), choisies = toutes.filter((p) => l.some(([a, b = a]) => p >= a && p <= b));
  return choisies.length ? choisies : toutes;
}
export const reglageDe = (p, fournisseur) => ({ pages: 'toutes', rectoVerso: true, ...p.fournisseurs[cleFournisseur(fournisseur)] });

const comparer = (a, b) => a.fournisseur.localeCompare(b.fournisseur, 'fr', { sensitivity: 'base' }) || (a.doc.date || '9').localeCompare(b.doc.date || '9') || a.doc.nom.localeCompare(b.doc.nom, 'fr');
/** Toutes les pièces du classeur, de cette année et de la précédente, par fournisseur puis par date. */
export function classeur(docs, annee) {
  return docs.filter((d) => !ecartee(d.relatif)).map((doc) => ({ doc, ...placeDansClasseur(doc.relatif) })).filter((x) => x.annee === annee || x.annee === annee - 1).sort(comparer);
}
export const aImprimer = (docs, p, annee) => classeur(docs, annee).filter((x) => !p.docs[x.doc.id] && reglageDe(p, x.fournisseur).pages !== '0');

/**
 * Feuilles à envoyer pour une facture : numéros de page, et 0 pour une face laissée blanche.
 * En recto verso, la facture suivante ne doit jamais commencer au dos de celle-ci.
 */
export function feuilles(pages, { imprimanteRectoVerso, rectoVerso }) {
  if (!imprimanteRectoVerso) return pages;
  if (!rectoVerso) return pages.flatMap((p) => [p, 0]);
  return pages.length % 2 ? [...pages, 0] : pages;
}
/** Une dernière face blanche ne sert à rien. */
export const sansBlancFinal = (faces) => { const l = [...faces]; while (l.length && !l.at(-1)) l.pop(); return l; };

/** Faut-il rappeler l'impression du mois ? */
export const rappelDu = (p, nombre, aujourdhui) => p.rappel === 'mois' && !!p.debut && nombre > 0 && !(p.report && aujourdhui <= p.report) && !(p.dernier && p.dernier.slice(0, 7) >= aujourdhui.slice(0, 7));
export const finDuMois = (jour) => `${jour.slice(0, 7)}-${finDeMois(Number(jour.slice(0, 4)), Number(jour.slice(5, 7)))}`;
/** Mois proposé pour une réimpression : le mois passé, donc décembre en janvier. */
export const moisPasse = (jour) => { const [a, m] = jour.split('-').map(Number); return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, '0')}`; };

// ---------- Reprise de l'ancien outil du PC ----------

/** Chemin à partir de « Pro », pour comparer deux ordinateurs. */
const clePro = (chemin) => { const m = morceaux(chemin), i = m.findLastIndex((x) => normaliser(x) === 'PRO'); return i < 0 ? null : m.slice(i).join('/').toLowerCase(); };

/**
 * Ce que l'ancien outil sait et que le programme ne sait pas encore, sous forme d'événements.
 * ancien : { deja, pages, mode } ; noms(doc) : tous les noms que la pièce a portés. Vos réponses passent toujours avant les siennes.
 */
export function reprendreAncien(ancien, { docs, p, noms }) {
  const evs = [], faits = new Set(String(ancien.deja ?? '').split(/\r?\n/).map((l) => clePro(l.replace(/^\ufeff/, '').trim())).filter(Boolean));
  const ids = docs.filter((d) => p.docs[d.id] === undefined && noms(d).some((n) => faits.has(clePro(n)))).map((d) => d.id);
  if (ids.length) evs.push({ type: 'impression-faite', docs: ids, reprise: true });
  const [entete = '', ...lignes] = String(ancien.pages ?? '').replace(/^\ufeff/, '').split(/\r?\n/).filter((l) => l.trim());
  const sep = entete.includes(';') ? ';' : ',', vus = new Set();
  for (const ligne of lignes) {
    // Avec des virgules, LibreOffice met « 1,3 » entre guillemets.
    const [nom, pages, rv] = (ligne.match(sep === ';' ? /("[^"]*"|[^;]*)(;|$)/g : /("[^"]*"|[^,]*)(,|$)/g) ?? []).map((c) => c.replace(/[;,]$/, '').replace(/^"|"$/g, '').trim());
    const cle = cleFournisseur(nom);
    if (!cle || vus.has(cle) || p.fournisseurs[cle]) continue;
    vus.add(cle);
    const valeurs = { pages: pagesPropres(pages), rectoVerso: !/^(NON|N|NO|0)$/.test(normaliser(rv)) };
    if (valeurs.pages !== 'toutes' || !valeurs.rectoVerso) evs.push({ type: 'impression-fournisseur', fournisseur: nom, valeurs });
  }
  if (!p.debut && faits.size) {
    evs.push({ type: 'impression-debut' });
    if (ancien.mode) evs.push({ type: 'impression-reglage', valeurs: { rappel: ancien.mode === 'Mensuel' ? 'mois' : 'aucun' } });
  }
  return evs;
}
