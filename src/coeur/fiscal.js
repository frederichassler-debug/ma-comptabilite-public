// Simulation de la 2035 : règles pures. Une estimation pour voir venir, pas une déclaration à envoyer.
// Montants en centimes, sauf dans le formulaire calculé et les anciennes 2035, en euros entiers comme sur l'imprimé.
import { ecartJours, faireDate, normaliser } from './texte.js';
import { cleLibelle, estVersementEspeces } from './rapprochement.js';

/** Lignes de la 2035-A. n : numéro de ligne ; code : case ; annuelle : payée une fois, donc jamais prolongée sur l'année. */
export const RECETTES = {
  honoraires: { n: 1, code: 'AA', nom: 'Recettes encaissées' },
  retrocedes: { n: 3, code: 'AC', nom: 'Honoraires rétrocédés', moins: true },
  produits: { n: 5, code: 'AE', nom: 'Produits financiers' },
  gains: { n: 6, code: 'AF', nom: 'Gains divers', annuelle: true },
};
export const DEPENSES = {
  achats: { n: 8, code: 'BA', nom: 'Achats' },
  salaires: { n: 9, code: 'BB', nom: 'Salaires nets' },
  'charges-sal': { n: 10, code: 'BC', nom: 'Charges sociales sur salaires' },
  cfe: { n: 12, code: 'JY', nom: 'CFE', annuelle: true },
  impots: { n: 13, code: 'BS', nom: 'Autres impôts professionnels', annuelle: true },
  csg: { n: 14, code: 'BV', nom: 'CSG déductible', annuelle: true },
  loyer: { n: 15, code: 'BF', nom: 'Loyer et charges locatives' },
  location: { n: 16, code: 'BG', nom: 'Location de matériel' },
  entretien: { n: 17, groupe: 'BH', nom: 'Entretien et réparations' },
  interim: { n: 18, groupe: 'BH', nom: 'Personnel intérimaire' },
  outillage: { n: 19, groupe: 'BH', nom: 'Petit outillage' },
  energie: { n: 20, groupe: 'BH', nom: 'Chauffage, eau, gaz, électricité' },
  conseils: { n: 21, groupe: 'BH', nom: 'Honoraires versés (comptable, avocat)' },
  assurances: { n: 22, groupe: 'BH', nom: 'Primes d’assurances' },
  voiture: { n: 23, groupe: 'BJ', nom: 'Frais de véhicules' },
  voyages: { n: 24, groupe: 'BJ', nom: 'Autres déplacements, voyages' },
  cotisations: { n: 25, groupe: 'BK', nom: 'Cotisations sociales obligatoires' },
  madelin: { n: 25, groupe: 'BK', nom: 'Madelin, prévoyance, retraite facultative' },
  reception: { n: 26, groupe: 'BM', nom: 'Réception, représentation, congrès' },
  bureau: { n: 27, groupe: 'BM', nom: 'Bureau, documentation, courrier, téléphone' },
  actes: { n: 28, groupe: 'BM', nom: 'Frais d’actes et de contentieux', annuelle: true },
  syndicales: { n: 29, groupe: 'BM', code: 'BY', nom: 'Cotisations syndicales et professionnelles', annuelle: true },
  divers: { n: 30, groupe: 'BM', nom: 'Autres frais de gestion' },
  banque: { n: 31, code: 'BN', nom: 'Frais financiers' },
  pertes: { n: 32, code: 'BP', nom: 'Pertes diverses', annuelle: true },
};
export const GROUPES = { BH: 'Travaux, fournitures, services extérieurs', BJ: 'Transports et déplacements', BK: 'Charges sociales personnelles', BM: 'Frais divers de gestion' };
/** Ce qui ne va pas dans une ligne de dépense. */
export const AILLEURS = { bien: 'Matériel à amortir (plus de 500 € hors taxes)', perso: 'Personnel, hors 2035', interne: 'Virement entre mes comptes' };
export const NOMS = { ...Object.fromEntries(Object.entries({ ...RECETTES, ...DEPENSES }).map(([k, l]) => [k, l.nom])), ...AILLEURS };
/** 500 € hors taxes ; la TVA n'étant pas récupérée, 600 € payés. */
export const SEUIL_BIEN = 60000;
/** Dans 9,7 points de CSG et CRDS, 6,8 sont déductibles. */
const PART_CSG = 6.8 / 9.7;

// ---------- Vos réponses ----------

export const fiscalInitial = () => ({ lignes: {}, durees: {}, regles: {}, ajouts: {}, biens: {}, annees: {}, references: {} });

export function appliquerFiscal(f, ev) {
  const poser = (o, k, v) => { if (v == null) delete o[k]; else o[k] = v; };
  switch (ev.type) {
    case 'fiscal-ligne': poser(f.lignes, ev.op, ev.ligne); if (ev.duree) f.durees[ev.op] = ev.duree; break;
    case 'fiscal-regle': poser(f.regles, ev.cle, ev.ligne); break;
    case 'fiscal-ajout': poser(f.ajouts, ev.ajout, ev.annule ? null : { annee: ev.annee, ligne: ev.ligne, libelle: ev.libelle, montant: ev.montant }); break;
    case 'fiscal-bien': poser(f.biens, ev.bien, ev.annule ? null : { libelle: ev.libelle, date: ev.date, montant: ev.montant, duree: ev.duree }); break;
    case 'fiscal-annee': f.annees[ev.annee] = { ...f.annees[ev.annee], ...ev.valeurs }; break;
    case 'fiscal-reference': poser(f.references, ev.annee, ev.annule ? null : ev.reference); break;
  }
}

// ---------- Ranger une opération ----------

const mots = (...l) => new RegExp(`\\b(${l.join('|')})\\b`);
const HABITUDES = [
  ['cotisations', mots('URSSAF', 'CARMF')],
  ['madelin', mots('MADELIN', 'PREVOYANCE')],
  ['cfe', mots('CFE', 'COTISATION FONCIERE')],
  ['syndicales', mots('ORDRE DES MEDECINS', 'CDOM', 'SYNDICAT\\w*', 'CSMF', 'MG FRANCE')],
  ['voiture', mots('CARBURANT\\w*', 'STATION', 'ESSO', 'SHELL', 'TOTALENERGIES', 'AVIA', 'PEAGE\\w*', 'AUTOROUTES?', 'ASF', 'ESCOTA', 'PARKING\\w*', 'INDIGO', 'KIA', 'DIAC', 'NORAUTO', 'FEU VERT', 'CONTROLE TECHNIQUE', 'IONITY')],
  ['voyages', mots('SNCF', 'AIR FRANCE', 'EASYJET', 'HOTEL\\w*', 'BOOKING', 'TAXI', 'UBER')],
  ['energie', mots('EDF', 'ENGIE', 'ENEDIS', 'EAU', 'VEOLIA')],
  ['bureau', mots('ORANGE', 'SFR', 'BOUYGUES TELECOM', 'FREE', 'LA POSTE', 'PAPETERIE\\w*', 'LIBRAIRIE\\w*', 'BUREAU VALLEE')],
  ['entretien', mots('NETTOYAGE', 'MAINTENANCE', 'HELLODOC', 'IMAGINE EDITIONS')],
  ['conseils', mots('EXPERT COMPTABLE', 'EXPERTISE COMPTABLE', 'FIDUCIAIRE', 'AVOCATS?')],
  ['assurances', mots('MACSF', 'ASSURANCES?')],
];
const PAYEURS = mots('CPAM', 'CPCAM', 'CAISSE PRIMAIRE', 'ASSURANCE MALADIE', 'REM(ISES?)?\\.? (DE )?(CB|CARTES?|CHEQUES?|CHQ)', 'REMCB', 'MSA', 'MGEN', 'CNMSS', 'ENIM', 'MUTUELLES?', 'VIAMEDIS', 'ALMERYS');
const INTERNES = new Set(['Virement interne', 'Virement de vos comptes', 'Virement vers vos comptes']);

export const cleFiscale = (op) => { const c = cleLibelle(op.libelle); return c ? `${op.montant > 0 ? '+' : '-'} ${c}` : null; };

/** Ligne habituelle d'une opération, ou null si le programme ne sait pas. */
export function ligneHabituelle(op, { statut, fournisseur } = {}) {
  const n = normaliser(op.libelle), raison = statut?.raison;
  if (INTERNES.has(raison)) return 'interne';
  if (/\bSCI\b/.test(n) && op.montant < 0) return 'loyer';
  if (op.montant > 0) {
    if (estVersementEspeces(op) || PAYEURS.test(n)) return 'honoraires';
    if (/\bINTERETS?\b/.test(n)) return 'produits';
    return mots('URSSAF', 'CARMF').test(n) ? 'cotisations' : null;
  }
  if (raison === 'Frais bancaires') return 'banque';
  if (raison === 'Retrait') return 'perso';
  const t = `${n} ${normaliser(fournisseur ?? '')}`;
  return HABITUDES.find(([, r]) => r.test(t))?.[0] ?? null;
}

/** Votre réponse pour cette opération, sinon pour ce nom, sinon l'habitude. */
export function ligneDe(op, fiscal, contexte) {
  const cle = cleFiscale(op);
  if (fiscal.lignes[op.id]) return { ligne: fiscal.lignes[op.id], par: 'vous' };
  // Dit personnel pour cette dépense précise : cela passe avant la réponse donnée pour le nom.
  if (contexte?.statut?.raison === 'Dépense personnelle') return { ligne: 'perso', par: 'vous' };
  if (cle && fiscal.regles[cle]) return { ligne: fiscal.regles[cle], par: 'nom' };
  return { ligne: ligneHabituelle(op, contexte), par: 'habitude' };
}

// ---------- Amortissements ----------

/** Dotation d'une année : linéaire, au prorata des jours la première année, comme chez le comptable. */
export function dotation({ date, montant, duree }, annee) {
  const debut = Number(date.slice(0, 4));
  if (annee < debut || !(duree > 0)) return 0;
  const jours = ecartJours(`${debut}-01-01`, `${debut + 1}-01-01`), premiere = (montant / duree) * ((ecartJours(date, `${debut}-12-31`) + 1) / jours);
  const cumul = (a) => Math.min(montant, a < debut ? 0 : premiere + (a - debut) * (montant / duree));
  return Math.round(cumul(annee) - cumul(annee - 1));
}

/** Suite d'un bien lu dans une ancienne 2035 : ce qui reste à amortir, année après année. */
export const suiteBien = (b, annee, reference) => { const n = annee - reference; return n < 1 ? 0 : Math.max(0, Math.min(b.annuite, b.reste - (n - 1) * b.annuite)); };

/** La plus récente 2035 reprise, antérieure à l'année simulée. */
export const referenceDe = (fiscal, annee) => { const l = Object.keys(fiscal.references).map(Number).filter((y) => y < annee); return l.length ? { annee: Math.max(...l), ...fiscal.references[Math.max(...l)] } : null; };

function amortissements(fiscal, annee, operations, ligne) {
  const ref = referenceDe(fiscal, annee), l = [];
  for (const b of ref?.biens ?? []) l.push({ libelle: b.libelle, date: b.date, montant: b.base * 100, dotation: Math.round(suiteBien(b, annee, ref.annee) * 100), origine: `2035 de ${ref.annee}` });
  for (const [id, b] of Object.entries(fiscal.biens)) l.push({ id, ...b, dotation: dotation(b, annee), origine: 'ajouté' });
  // Un achat déjà inscrit dans l'ancienne 2035 n'est pas amorti deux fois.
  for (const o of operations) if (ligne(o) === 'bien' && !(ref && Number(o.date.slice(0, 4)) <= ref.annee)) { const b = { op: o.id, libelle: o.libelle, date: o.date, montant: -o.montant, duree: fiscal.durees[o.id] ?? 5 }; l.push({ ...b, dotation: dotation(b, annee), origine: 'relevé' }); }
  return l.filter((b) => b.dotation > 0 || Number(b.date.slice(0, 4)) === annee);
}

// ---------- Médecin conventionné de secteur 1 ----------

/** Abattement du groupe III, omnipraticiens (BOI-BAREME-000025), en euros. */
const GROUPE_III = [[9100, 770], [12150, 920], [15200, 1220], [18250, 1530], [21300, 1830], [24350, 2140], [27400, 2440], [30450, 2750], [Infinity, 3050]];
export const groupeIII = (recettes) => (recettes > 0 ? GROUPE_III.find(([max]) => recettes <= max)[1] : 0);

// ---------- Année entière ----------

/** Jours couverts par les relevés, compte par compte, et facteur pour prolonger jusqu'au 31 décembre. */
export function couverture({ operations, releves, debutSuivi }, annee) {
  const debut = [`${annee}-01-01`, debutSuivi].sort().at(-1), fin = `${annee}-12-31`, total = ecartJours(debut, fin) + 1, comptes = {};
  for (const id of new Set(operations.filter((o) => o.date.startsWith(`${annee}`)).map((o) => o.compte))) {
    const dernier = releves.filter((r) => r.compte === id && r.fin && r.fin >= debut).map((r) => r.fin).sort().at(-1);
    const au = !dernier || dernier > fin ? fin : dernier, jours = ecartJours(debut, au) + 1;
    // Le compte de réserve n'a de relevé que s'il bouge : son dernier relevé ne dit pas où l'on en est.
    comptes[id] = id === 'excedent-pro' ? { facteur: 1 } : { au, jours, facteur: total / jours };
  }
  const suivis = Object.values(comptes).filter((c) => c.au);
  return { comptes, incomplete: suivis.some((c) => c.facteur > 1), possible: suivis.length > 0 && suivis.every((c) => c.jours >= 90) };
}

// ---------- Le formulaire ----------

const euro = (c) => Math.round(c / 100);

/**
 * donnees : { operations, releves, statuts, fournisseurs, fiscal, debutSuivi }. entiere : prolonge jusqu'au 31 décembre.
 * Rend { lignes, codes, resultat, aRanger, biens, detail, ... } ; lignes et codes en euros entiers.
 */
export function simuler(donnees, annee, { entiere = false } = {}) {
  const { fiscal, statuts, fournisseurs } = donnees, reglages = fiscal.annees[annee] ?? {};
  const contexte = (o) => ({ statut: statuts.get(o.id), fournisseur: fournisseurs.get(o.id) });
  const toutes = donnees.operations.filter((o) => o.date >= donnees.debutSuivi), rang = new Map(toutes.map((o) => [o.id, ligneDe(o, fiscal, contexte(o))]));
  const ops = toutes.filter((o) => o.date.startsWith(`${annee}`)), couv = couverture(donnees, annee), prolonger = entiere && couv.possible;
  const cumul = {}, detail = {}, aRanger = [];
  const ajouter = (ligne, montant) => { cumul[ligne] = (cumul[ligne] ?? 0) + montant; };
  for (const o of ops) {
    const { ligne } = rang.get(o.id), def = RECETTES[ligne] ?? DEPENSES[ligne];
    if (!ligne) { aRanger.push(o); continue; }
    (detail[ligne] ??= []).push(o);
    if (!def) continue;
    const positif = RECETTES[ligne] && !def.moins ? o.montant : -o.montant;
    ajouter(ligne, positif * (prolonger && !def.annuelle ? couv.comptes[o.compte].facteur : 1));
  }
  const ajouts = Object.entries(fiscal.ajouts).filter(([, a]) => a.annee === annee).map(([id, a]) => ({ id, ...a }));
  for (const a of ajouts) ajouter(a.ligne, a.montant);
  // Au forfait kilométrique, les dépenses de voiture ne comptent pas : l'indemnité les remplace.
  const voitureReelle = cumul.voiture ?? 0;
  if (reglages.voiture === 'forfait') cumul.voiture = reglages.forfait ?? 0;
  // L'URSSAF prélève la CSG et la CRDS avec les cotisations ; seule une part se déduit, sur sa propre ligne.
  if (reglages.csg) { ajouter('cotisations', -reglages.csg); ajouter('csg', reglages.csg * PART_CSG); }

  const lignes = Object.fromEntries(Object.keys({ ...RECETTES, ...DEPENSES }).map((k) => [k, euro(cumul[k] ?? 0)])), c = {};
  c.AD = lignes.honoraires - lignes.retrocedes;
  c.AG = c.AD + lignes.produits + lignes.gains;
  for (const g of Object.keys(GROUPES)) c[g] = Object.entries(DEPENSES).filter(([, d]) => d.groupe === g).reduce((s, [k]) => s + lignes[k], 0);
  c.BR = Object.keys(DEPENSES).reduce((s, k) => s + lignes[k], 0);
  const solde = c.AG - c.BR;
  c.CA = Math.max(0, solde); c.CF = Math.max(0, -solde);
  c.CC = euro((reglages.reintegrerVoiture ?? 0) + (reglages.reintegrerAutres ?? 0));
  c.CE = c.CA + c.CC;
  const biens = amortissements(fiscal, annee, toutes, (o) => rang.get(o.id).ligne);
  c.CH = biens.reduce((s, b) => s + euro(b.dotation), 0);
  const secteur1 = reglages.secteur1 !== false;
  c.DG = secteur1 ? Math.round(Math.max(0, c.AD) * 0.03) : 0;
  c.DH = secteur1 ? groupeIII(c.AD) : 0;
  c.CL = c.DG + c.DH;
  c.CN = c.CF + c.CH + c.CL;
  const resultat = c.CE - c.CN;
  c.CP = Math.max(0, resultat); c.CR = Math.max(0, -resultat);

  const sommeR = (l, signe) => l.filter((o) => Math.sign(o.montant) === signe).reduce((s, o) => s + Math.abs(o.montant), 0);
  const restant = { depenses: aRanger.filter((o) => o.montant < 0).length, montantDepenses: sommeR(aRanger, -1), recettes: aRanger.filter((o) => o.montant > 0).length, montantRecettes: sommeR(aRanger, 1) };
  return { annee, lignes, codes: c, resultat, reglages, aRanger, restant, ajouts, biens, detail, rang, couverture: couv, prolongee: prolonger, voitureReelle, deuxPourCent: Math.round(lignes.honoraires * 0.02) };
}

/** Opérations à ranger, réunies par nom : une seule réponse pour toutes. */
export function groupes(ops) {
  const m = new Map();
  for (const o of ops) { const cle = cleFiscale(o) ?? `op ${o.id}`; if (!m.has(cle)) m.set(cle, { cle, seule: cle.startsWith('op '), ops: [], total: 0 }); const g = m.get(cle); g.ops.push(o); g.total += o.montant; }
  return [...m.values()].sort((a, b) => Math.abs(b.total) - Math.abs(a.total));
}

/** Ce qui rend le chiffre moins sûr. ops : opérations de l'année ; activite : payé et primes connus, en centimes. */
export function reserves(s, { debutSuivi, activite = null } = {}) {
  const l = [];
  if (debutSuivi > `${s.annee}-01-01`) l.push('Le suivi commence en cours d’année : le début de l’année manque.');
  if (s.lignes.cotisations > 0 && !s.reglages.csg) l.push('Une part de la CSG et de la CRDS prélevées par l’URSSAF n’est pas déductible. Tant que leur total n’est pas inscrit, le bénéfice affiché est trop bas.');
  if (s.lignes.voiture > 0 && s.reglages.voiture !== 'forfait' && s.reglages.reintegrerVoiture == null) l.push('Voiture : la part personnelle, et une partie des loyers d’une voiture en location, ne se déduisent pas. Rien n’est encore inscrit.');
  const gros = ['outillage', 'bureau', 'entretien'].flatMap((k) => s.detail[k] ?? []).filter((o) => -o.montant > SEUIL_BIEN);
  if (gros.length) l.push(`${gros.length > 1 ? `${gros.length} achats dépassent` : 'Un achat dépasse'} 600 € : du matériel de ce prix s’amortit sur plusieurs années (${gros.slice(0, 3).map((o) => o.libelle.slice(0, 40)).join(', ')}).`);
  if (activite != null && !s.prolongee && Math.abs(euro(activite) - s.lignes.honoraires) > Math.max(300, s.lignes.honoraires * 0.02)) l.push(`HelloDoc et les primes donnent ${euro(activite).toLocaleString('fr-FR')} € de recettes, vos relevés ${s.lignes.honoraires.toLocaleString('fr-FR')} €. Des espèces non déposées ou une recette mal rangée peuvent l’expliquer.`);
  return l;
}

// ---------- Reprendre une ancienne 2035 ----------

const nombre = (t) => (/^\d{1,3}(?:[ \u00a0\u202f]?\d{3})*$/.test(t.trim()) ? Number(t.replace(/[ \u00a0\u202f]/g, '')) : null);

/** Lit une 2035 en PDF (texte, pas scan). pages : morceaux { str, x, y, w }. Rend null si le compte n'y est pas ou ne tombe pas juste. */
export function lire2035(pages) {
  const lire = (page, code, xMax = 600) => {
    const c = page.find((i) => i.str.trim() === code);
    const v = c && page.filter((i) => Math.abs(i.y - c.y) <= 4 && i.x > c.x + 5 && i.x < xMax && nombre(i.str) != null).sort((a, b) => a.x - b.x)[0];
    return v ? nombre(v.str) : 0;
  };
  const a = (p, ...codes) => codes.every((k) => p.some((i) => i.str.trim() === k));
  const debut = pages.findIndex((p) => a(p, 'AA', 'AG', 'BK')), A = pages[debut], B = pages.find((p) => a(p, 'CA', 'CE', 'CN', 'CP'));
  if (!A || !B) return null;
  // Le bas du compte est parfois rejeté sur la page suivante.
  const lireA = (code) => lire(a(A, code) ? A : pages[debut + 1] ?? A, code);
  const annee = Number(A.map((i) => i.str).join(' ').match(/REVENUS\s+(20\d\d)/)?.[1]);
  if (!annee) return null;
  const lignes = {}, codes = {};
  for (const [k, d] of Object.entries({ ...RECETTES, ...DEPENSES })) if (d.code && d.code !== 'BY') lignes[k] = lireA(d.code);
  // Les lignes 17 à 30 n'ont pas de code : on suit leur numéro, à gauche.
  const numero = (i) => i.str.trim().match(/^(\d\d)(?=$|\s*\D)/)?.[1], gauche = Math.min(...A.filter((i) => numero(i) === '17').map((i) => i.x));
  for (const [k, d] of Object.entries(DEPENSES)) if (d.groupe && d.n !== 25) {
    const num = A.find((i) => numero(i) === String(d.n) && Math.abs(i.x - gauche) < 6), bord = A.find((i) => i.str.trim() === d.groupe).x;
    const v = num && A.filter((i) => Math.abs(i.y - num.y) <= 4 && i.x > num.x + 150 && i.x < bord && nombre(i.str) != null).sort((x, y) => y.x - x.x)[0];
    lignes[k] = v ? nombre(v.str) : 0;
  }
  for (const k of ['AD', 'AG', 'BH', 'BJ', 'BK', 'BM', 'BR']) codes[k] = lireA(k);
  for (const k of ['CA', 'CC', 'CE', 'CF', 'CH', 'CL', 'CN', 'CP', 'CR', 'DF', 'DG', 'DH']) codes[k] = lire(B, k, k === 'DF' ? (B.find((i) => i.str.trim() === 'DG')?.x ?? 370) : 600);
  // Un détail qui ne redonne pas son total est laissé de côté ; le total, lui, est gardé.
  for (const g of ['BH', 'BJ', 'BM']) { const l = Object.keys(DEPENSES).filter((k) => DEPENSES[k].groupe === g); if (Math.abs(l.reduce((x, k) => x + lignes[k], 0) - codes[g]) > 3) for (const k of l) delete lignes[k]; }
  const resultat = codes.CP - codes.CR;
  if (!codes.AG || codes.AG - codes.BR !== codes.CA - codes.CF || codes.CE - codes.CN !== resultat) return null;
  return { annee, lignes, codes, resultat, biens: lireBiens(pages, annee, codes.CH) };
}

/** Biens encore à amortir après cette année-là. Rend [] si leur total ne redonne pas la dotation déclarée. */
function lireBiens(pages, annee, attendu) {
  const p = pages.find((q) => /IMMOBILISATIONS ET AMORTISSEMENTS/.test(q.map((i) => i.str).join(' ')));
  if (!p) return [];
  const biens = [];
  let total = 0;
  for (const d of p) {
    const j = d.str.trim().match(/^(\d\d)\/(\d\d)\/(\d\d|\d{4})$/), date = j && faireDate(j[3], j[2], j[1]);
    if (!date) continue;
    const rangee = p.filter((i) => i.str.trim() && Math.abs(i.y - d.y) <= 4).sort((x, y) => x.x - y.x), mode = rangee.find((i) => /^[LD]$/.test(i.str.trim()));
    const taux = mode && Number(rangee.find((i) => i.x > mode.x && /^\d+[.,]\d+$/.test(i.str.trim()))?.str.replace(',', '.'));
    if (!taux) continue;
    const base = rangee.filter((i) => i.x > d.x && i.x < mode.x && nombre(i.str) != null).map((i) => nombre(i.str)).at(-1), fins = rangee.filter((i) => i.x > mode.x + 60 && nombre(i.str) != null);
    // Deux colonnes : années d'avant, puis l'année. La seconde commence sous « de l'année ».
    const seuil = (p.find((i) => /de l.ann[ée]e/i.test(i.str) && i.x > mode.x)?.x ?? 531) - 2, somme = (l) => l.reduce((s, i) => s + nombre(i.str), 0);
    const avant = somme(fins.filter((i) => i.x + i.w <= seuil)), cette = somme(fins.filter((i) => i.x + i.w > seuil));
    total += cette;
    const reste = base - avant - cette;
    if (reste > 0) biens.push({ libelle: rangee.filter((i) => i.x < d.x).map((i) => i.str.trim()).join(' '), date, base, annuite: (base * taux) / 100, reste });
  }
  return Math.abs(total - attendu) <= 3 ? biens : []; // chaque ligne est arrondie à l'euro
}
