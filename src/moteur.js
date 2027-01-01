// Chef d'orchestre : parcourt les dossiers, lit ce qui est nouveau, tient le journal et recalcule les statuts.
import { api } from './api.js';
import { ouvrirPdf, pagesDeTexte, texteDesPages, lireScan, lireZonesCarte } from './pdf.js';
import { ajouterJours, empreinte, normaliser } from './coeur/texte.js';
import { decoder, lireCsv, lireOfx, lirePdf, anonymiser, carteDifferee } from './coeur/releves.js';
import { analyserFacture, estTicketDeCarte, fournisseurDe, selonNomClasse } from './coeur/factures.js';
import { ticketsAControler, fournisseursDesOperations } from './coeur/rapprochement.js';
import { cartesVues, carteDe, lireCarte, peutPorterCarte, ticketsEnDouble } from './coeur/cartes.js';
import { appliquer, calculer, compteDuNumero, idReleve, releveConnu, rejouer, trier } from './coeur/journal.js';

import { lire2035 } from './coeur/fiscal.js';
import { deplacements, familleDe } from './coeur/deplacement.js';
import { aTelecharger, cleRegle, dateRetenue, dejaLa, destination, peutPrendre, regleMail, reglesActives, sansRecuEnDouble, sujetDeFacture } from './coeur/mails.js';
import { pairesPossibles, estDepot, proposerClassement } from './coeur/classement.js';
import { reprendreAncien } from './coeur/impression.js';
import { fournisseursRetenus } from './coeur/fournisseurs.js';

const VERSION_LECTURE = 2, LECTURE_RELEVES = 2, LECTURE_FACTURES = 4; // à augmenter quand la lecture change, pour tout relire

export const M = {
  e: null, evenements: [], statuts: new Map(), cartes: [], aControler: [], doublons: new Map(), fournisseurs: new Map(), docs: [], docsParId: new Map(), racine: null,
  releves: [], // fichiers de relevés lus : { relatif, chemin, resultats, erreur }
  avancement: null, erreurs: [], maj: null,
  fichiersPro: [], dossiers: {}, // dossiers de Factures › Pro, par année
  mails: { enCours: false, le: null, erreurs: {}, inconnus: [], vus: {}, essais: {}, liens: {}, attente: 0 }, // dernière lecture des boîtes mail, sur cet ordinateur
  partage: null, // { dossier, autres, attente, desaccords, le, erreur }, ou null hors d'iCloud Drive
};
const abonnes = new Set();
export const surChangement = (f) => abonnes.add(f);
const prevenir = () => abonnes.forEach((f) => f());
const avanceurs = new Set();
export const surAvancement = (f) => avanceurs.add(f);
/** L'avancement s'affiche seul, sans redessiner l'écran. */
const avancer = (a) => { M.avancement = a; avanceurs.forEach((f) => f()); };

/** Laisse la main à l'écran. */
const respirer = () => new Promise((r) => setTimeout(r));
let dernierGeste = -1e6;
export const geste = () => { dernierGeste = performance.now(); };
/** Attend que la personne ne touche plus à rien depuis un moment, pour ne jamais la gêner. */
async function attendreCalme() { while (performance.now() - dernierGeste < 2500) await new Promise((r) => setTimeout(r, 400)); }

let cache = { version: VERSION_LECTURE, fichiers: {} };
let cacheChange = false;

const jourLocal = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const aujourdhui = () => jourLocal();

// Écrire dans le journal, le relire et le partager se font l'un après l'autre.
let file = Promise.resolve();
const aSonTour = (f) => { const p = file.then(f); file = p.catch(() => {}); return p; };

async function relireJournal() {
  const evs = [];
  for (const { ici, texte } of await api.journalLire()) {
    try {
      const ev = JSON.parse(texte);
      // Le dossier Comptabilité n'est pas au même endroit sur chaque ordinateur : ce choix ne se partage pas.
      if (!ici && ev.type === 'reglage') delete ev.valeurs?.racine;
      evs.push(ev);
    } catch { if (!M.erreurs.includes(ILLISIBLE)) M.erreurs.push(ILLISIBLE); }
  }
  M.evenements = trier(evs);
  M.e = rejouer(M.evenements);
}
const ILLISIBLE = 'Une ligne du journal est illisible ; elle est gardée telle quelle.';

/** Envoie vos réponses aux autres ordinateurs et reçoit les leurs, par iCloud Drive. */
export function synchroniser() {
  return aSonTour(async () => {
    const racine = M.e.reglages.racine;
    if (!racine) return;
    try {
      const p = await api.synchroniser(racine);
      M.partage = p && { ...p, le: new Date() };
      if (p?.recu) { await relireJournal(); recalculer(); }
    } catch (err) { M.partage = { ...M.partage, erreur: String(err?.message ?? err) }; }
  });
}
let envoi;
const envoyerBientot = () => { clearTimeout(envoi); envoi = setTimeout(async () => { await synchroniser(); prevenir(); }, 1500); };

export async function demarrer() {
  await relireJournal();
  try { const c = JSON.parse(await api.cacheLire()); if (c?.version === VERSION_LECTURE) cache = c; } catch { /* premier lancement */ }
  recalculer();
}

let compteur = 0;
/** Écrit des événements dans le journal, les applique et recalcule les statuts. */
export async function noter(...nouveaux) { await ecrire(...nouveaux); recalculer(); }
async function ecrire(...nouveaux) {
  const evs = nouveaux.map((n) => ({ id: `${Date.now().toString(36)}-${(compteur++).toString(36)}-${Math.random().toString(36).slice(2, 7)}`, t: new Date().toISOString(), ...n }));
  await aSonTour(async () => {
    await api.journalAjouter(evs.map((x) => JSON.stringify(x)));
    for (const ev of evs) { M.evenements.push(ev); appliquer(M.e, ev); }
  });
  envoyerBientot();
}

/** Vos corrections remplacent ce qui a été lu ; le fichier, lui, n'est jamais modifié. */
function corriger(d) {
  const lu = d.lu ?? d, c = M.e.corrections[lu.id];
  lu.ticketCarte = !lu.depot && estTicketDeCarte({ entete: lu.entete, noms: [lu.relatif, ...(lu.copies ?? []), anciensNoms.get(lu.id) ?? ''], nature: M.e.natures[lu.id] });
  lu.factureLiee = M.e.liens[lu.id];
  lu.ticketSuffit = M.e.natures[lu.id] === 'suffit';
  // Seul le nom vient de vous : la date et le montant restent ceux de la lecture, avec leurs doutes.
  if (c?.nom) return { ...lu, fournisseur: c.fournisseur, lu };
  return c?.montant ? { ...lu, date: c.date || lu.date, fournisseur: c.fournisseur || lu.fournisseur, total: { montant: c.montant, sur: true }, corrige: true, lu } : lu;
}

// Nom porté avant le classement : lui seul dit parfois « Ticket CB ».
let anciensNoms = new Map();
// Pièces sorties du dossier Pro depuis la dernière lecture des dossiers.
const sorties = new Set();
function recalculer() {
  anciensNoms = new Map(M.e.classements.flatMap((c) => c.actions).map((a) => [a.id, a.de]));
  M.docs = M.docs.filter((d) => !sorties.has(d.id)).map(corriger);
  M.docsParId = new Map(M.docs.map((d) => [d.id, d]));
  M.statuts = calculer(M.e, M.docs);
  retenus = null;
  M.cartes = cartesVues({ docs: M.docs, statuts: M.statuts, operations: M.e.operations, reponses: M.e.cartes });
  const seuls = ticketsAControler(M.docs, M.statuts, M.e.operations);
  M.doublons = ticketsEnDouble(seuls, M.docs, M.statuts);
  M.aControler = seuls.filter((d) => !M.doublons.has(d.id));
  M.fournisseurs = fournisseursDesOperations(M.e.operations, M.statuts, M.docs, M.e.alias);
  prevenir();
}

const annees = (relatif) => relatif.split(/[\\/]/).slice(0, -1).flatMap((d) => d.match(/(?<!\d)(?:19|20)\d{2}(?!\d)/g) || []).map(Number);
const cleCache = (f) => `${f.chemin}|${f.taille}|${f.modifie}`;

let enCours = null;
export function actualiser() { return (enCours ??= parcourir().finally(() => { enCours = null; M.avancement = null; prevenir(); })); }

async function parcourir() {
  const racine = M.e.reglages.racine;
  M.erreurs = [];
  if (!racine) return;
  avancer({ texte: 'Lecture des dossiers…' });
  // D'abord les réponses de l'autre ordinateur : un relevé qu'il a importé ne l'est pas deux fois.
  await synchroniser();
  let dossiers;
  try { dossiers = await api.sousDossiers(racine); } catch (err) { M.erreurs.push(`Le dossier choisi est introuvable : ${racine}`); return; }
  const trouver = (nom) => dossiers.find((d) => normaliser(d.nom) === nom);
  const factures = trouver('FACTURES'), banques = trouver('BANQUES');
  M.racine = { factures: factures?.chemin ?? null, banques: banques?.chemin ?? null };
  const anneeMin = Number(M.e.reglages.debutSuivi.slice(0, 4));
  if (banques) await lireReleves((await api.lister(banques.chemin)).filter((f) => { const a = annees(f.relatif); return !a.length || Math.max(...a) >= anneeMin; }));
  if (factures) {
    const pro = (await api.lister(factures.chemin)).filter((f) => /\.pdf$/i.test(f.nom) && normaliser(f.relatif.split(/[\\/]/)[0]) === 'PRO');
    M.fichiersPro = pro.map((f) => f.relatif);
    sorties.clear();
    await lireFactures(pro.filter((f) => { const a = annees(f.relatif); return !a.length || Math.max(...a) >= anneeMin - 1; }));
  }
  await reprendreImpression();
  M.maj = new Date();
  M.dossiers = {};
  if (M.racine?.factures) await chargerDossiers(aujourdhui().slice(0, 4));
  prevenir();
  await rangerSeul();
  await enregistrerCache();
}

async function enregistrerCache() { if (cacheChange) { cacheChange = false; await api.cacheEcrire(JSON.stringify(cache)); } }

// ---------- Relevés ----------

async function lireFichierReleve(f) {
  const cle = cleCache(f);
  // Les relevés se relisent quand leur lecture a progressé, sans relire les factures.
  if (cache.fichiers[cle]?.lecture === LECTURE_RELEVES) return cache.fichiers[cle];
  const octets = await api.lire(f.chemin), id = empreinte(octets);
  let resultats;
  if (/\.pdf$/i.test(f.nom)) {
    const pdf = await ouvrirPdf(octets);
    try { resultats = lirePdf(await pagesDeTexte(pdf)); } finally { pdf.destroy(); }
  } else resultats = /\.ofx$/i.test(f.nom) ? lireOfx(decoder(octets)) : lireCsv(decoder(octets));
  cacheChange = true;
  return (cache.fichiers[cle] = { id, resultats, lecture: LECTURE_RELEVES });
}

async function lireReleves(fichiers) {
  M.releves = M.releves.filter((f) => f.choisi);
  for (const [i, f] of fichiers.entries()) {
    if (i % 5 === 0) { avancer({ texte: 'Lecture des relevés', fait: i, total: fichiers.length }); await respirer(); }
    try { M.releves.push({ ...f, ...(await lireFichierReleve(f)) }); } catch (err) { M.releves.push({ ...f, resultats: [], erreur: String(err?.message ?? err) }); }
  }
  await importerReleves();
}

/** Numéro du compte, ou à défaut le dossier du fichier. Un fichier choisi à la main ne vaut que pour lui-même. */
export const cleDuReleve = (f, r) => r.numero || (f.choisi && `fichier:${f.id}`) || `dossier:${f.relatif.split(/[\\/]/).slice(0, -1).join('/')}`;

/** Importe tout ce qui est lisible, contrôlé, et dont le compte est connu. */
export async function importerReleves() {
  const aImporter = M.releves.flatMap((f) => f.resultats.map((r, i) => ({ f, r, id: `${f.id}-${i}` })))
    .filter(({ r }) => r.fin && r.fin >= M.e.reglages.debutSuivi && r.controle !== 'ecart')
    .sort((a, b) => a.r.fin.localeCompare(b.r.fin));
  const avant = M.e.releves.length;
  for (const { f, r, id } of aImporter) {
    const compte = compteDuNumero(M.e, cleDuReleve(f, r));
    if (!compte || compte === 'ignorer' || releveConnu(M.e, compte, r)) continue;
    const libre = idReleve(M.e, id, compte, r);
    if (!libre) continue;
    await ecrire({ type: 'releve', compte, releve: { ...r, id: libre, fichier: f.relatif, recuLe: jourLocal(new Date(f.modifie)) } });
  }
  const details = await detaillerCartes(aImporter);
  if (M.e.releves.length > avant || details) recalculer();
}

/** Relevés déjà importés dont le débit de carte n'avait pas pu être détaillé, alors qu'il se lit maintenant. */
async function detaillerCartes(lus) {
  const entiers = M.e.operations.filter((o) => o.debitCarte == null && o.format === 'pdf' && carteDifferee(o.libelle) && !M.e.decisions[o.id]?.choix);
  let n = 0;
  for (const o of entiers) {
    // Le rang d'un compte dans le fichier a pu changer avec la lecture : on retrouve le relevé par son compte et sa date.
    const rel = M.e.releves.find((x) => x.id === o.releve), r = lus.find((x) => rel?.id.startsWith(`${x.f.id}-`) && x.r.fin === rel.fin && compteDuNumero(M.e, cleDuReleve(x.f, x.r)) === rel.compte)?.r, achats = r?.operations.filter((x) => x.debitCarte === o.montant && x.date === o.date) ?? [];
    if (achats.length < 2 || achats.reduce((s, a) => s + a.montant, 0) !== o.montant) continue;
    await ecrire({ type: 'detail-carte', op: o.id, achats }); n++;
  }
  return n;
}

/** Relevés qui attendent quelque chose de vous. */
export function relevesEnAttente() {
  const comptes = new Map(), ecarts = [];
  for (const f of M.releves) for (const r of f.resultats) {
    if (!r.fin || r.fin < M.e.reglages.debutSuivi) continue;
    const cle = cleDuReleve(f, r), compte = compteDuNumero(M.e, cle);
    if (!compte) { const c = comptes.get(cle) ?? { cle, fichiers: [], exemple: f, dernier: r }; c.fichiers.push(f); comptes.set(cle, c); }
    else if (compte !== 'ignorer' && r.controle === 'ecart') ecarts.push({ f, r, compte });
  }
  return { comptes: [...comptes.values()], ecarts };
}
export const relevesNonReconnus = () => M.releves.filter((f) => !f.resultats.length);

export async function ajouterReleve(chemin) {
  const nom = chemin.split(/[\\/]/).pop();
  const f = { nom, chemin, relatif: nom, choisi: true, taille: 0, modifie: Date.now() };
  const lu = { ...f, ...(await lireFichierReleve(f)) };
  M.releves = M.releves.filter((x) => x.id !== lu.id).concat(lu);
  const avant = M.e.releves.length;
  await importerReleves();
  prevenir();
  return { lu, importes: M.e.releves.length - avant };
}

export async function aideReleve(f) {
  const octets = await api.lire(f.chemin);
  if (/\.pdf$/i.test(f.nom)) { const pdf = await ouvrirPdf(octets); try { return anonymiser(await pagesDeTexte(pdf)); } finally { pdf.destroy(); } }
  return anonymiser([decoder(octets).split(/\r?\n/).map((str, i) => ({ str, x: 0, y: i * 12, w: 100, h: 9 }))]);
}

// ---------- Factures ----------

// Lue par une version qui comprenait moins bien les échéanciers. Les scans, longs à lire, ne sont pas repris.
const aRelire = (lu) => !lu.scan && lu.lecture !== LECTURE_FACTURES;

async function lireFactures(fichiers) {
  const docs = new Map(), scans = [], cartes = [];
  // Un fichier renommé, déplacé ou copié garde son contenu : inutile de le relire.
  const dejaLus = new Map(Object.values(cache.fichiers).filter((x) => x.id && !x.resultats && !(x.scan && !x.scanLu) && !aRelire(x)).map((x) => [x.id, x]));
  const garder = (f, lu) => {
    const d = docs.get(lu.id);
    // Le nom donné par le classement l'emporte sur celui des autres exemplaires.
    if (d) { d.copies.push(f.relatif); Object.assign(d, selonNomClasse(f.nom)); } else docs.set(lu.id, { ...lu, fournisseur: fournisseurDe(f), depot: estDepot(f), nom: f.nom, relatif: f.relatif, chemin: f.chemin, copies: [] });
  };
  // Les statuts se recalculent au plus toutes les 15 secondes pendant la lecture.
  let publieLe = performance.now(), souffle = performance.now();
  const publier = (force = true) => { if (!force && performance.now() - publieLe < 15000) return; M.docs = [...docs.values()]; recalculer(); publieLe = performance.now(); };
  for (const [i, f] of fichiers.entries()) {
    if (performance.now() - souffle > 40) { avancer({ texte: 'Lecture des factures', fait: i, total: fichiers.length }); if (M.docs.length < docs.size) publier(false); await respirer(); souffle = performance.now(); }
    const cle = cleCache(f);
    let lu = cache.fichiers[cle];
    if (!lu || aRelire(lu)) {
      try {
        const octets = await api.lire(f.chemin), id = empreinte(octets);
        if (dejaLus.has(id)) lu = { ...dejaLus.get(id), ...selonNomClasse(f.nom) };
        else {
          const pdf = await ouvrirPdf(octets);
          try { lu = { id, ...analyserFacture(f, texteDesPages(await pagesDeTexte(pdf, 6))), lecture: LECTURE_FACTURES }; } finally { pdf.destroy(); }
          lu.scan = lu.vide;
        }
        cache.fichiers[cle] = lu; cacheChange = true;
      } catch (err) { M.erreurs.push(`Pièce illisible : ${f.relatif}`); continue; }
    }
    garder(f, lu);
    if (lu.scan && !lu.scanLu) scans.push([f, cle]);
    if (!lu.carte && !lu.carteCherchee && peutPorterCarte({ noms: [f.relatif], entete: lu.entete })) cartes.push([f, cle]);
  }
  publier();
  await enregistrerCache();
  // Les scans demandent quelques secondes chacun : ils passent en dernier, le reste est déjà utilisable.
  for (const [i, [f, cle]] of scans.entries()) {
    avancer({ texte: 'Lecture des factures scannées', fait: i, total: scans.length });
    await attendreCalme();
    try {
      const ancien = cache.fichiers[cle], pdf = await ouvrirPdf(await api.lire(f.chemin));
      try {
        const lu = { ...analyserFacture(f, await lireScan(pdf)), id: ancien.id, scan: true, scanLu: true };
        cache.fichiers[cle] = lu; cacheChange = true;
        Object.assign(docs.get(lu.id), lu);
      } finally { pdf.destroy(); }
    } catch (err) { M.erreurs.push(`Scan illisible : ${f.relatif}`); console.error(err); }
    publier(i === scans.length - 1);
    if (i % 10 === 9) await enregistrerCache();
  }
  // Numéros de carte des tickets scannés, un seul passage par fichier. Le reste de leur lecture ne change pas.
  for (const [i, [f, cle]] of cartes.entries()) {
    const lu = cache.fichiers[cle];
    if (!lu || lu.carte || lu.carteCherchee) continue;
    avancer({ texte: 'Lecture des numéros de carte', fait: i, total: cartes.length });
    await attendreCalme();
    try {
      const pdf = await ouvrirPdf(await api.lire(f.chemin));
      try {
        const { carte, faibles } = lireCarte(await lireZonesCarte(pdf));
        Object.assign(lu, { carte, cartesFaibles: faibles, carteCherchee: true }); cacheChange = true;
        // Le même contenu, sous un autre nom, n'est pas relu.
        const d = docs.get(lu.id);
        if (d) Object.assign(d, { carte, cartesFaibles: faibles });
      } finally { pdf.destroy(); }
    } catch (err) { lu.carteCherchee = true; console.error(err); }
    publier(i === cartes.length - 1);
    if (i % 10 === 9) await enregistrerCache();
  }
}

// ---------- Classement ----------

/** Années qui ont un dossier dans Factures › Pro. */
export const anneesClassables = () => [...new Set(M.fichiersPro.map((r) => r.split(/[\\/]/)[1]).filter((a) => /^(19|20)\d{2}$/.test(a)))].sort().reverse();

/** Dossiers de l'année tels qu'ils sont sur le disque, y compris les vides. Rien n'est créé. */
export async function chargerDossiers(annee) {
  const lire = async (chemin, relatif) => (await api.sousDossiers(chemin).catch(() => [])).map((d) => ({ chemin: d.chemin, relatif: relatif ? `${relatif}/${d.nom}` : d.nom }));
  const haut = await lire(M.racine.factures, ''), pro = haut.find((d) => normaliser(d.relatif) === 'PRO');
  const an = pro && (await lire(pro.chemin, pro.relatif)).find((d) => d.relatif.endsWith(`/${annee}`));
  const fournisseurs = an ? await lire(an.chemin, an.relatif) : [], out = [...haut, ...(an ? [an] : []), ...fournisseurs];
  for (const d of fournisseurs) if (/MENSUEL/.test(normaliser(d.relatif))) out.push(...await lire(d.chemin, d.relatif));
  M.dossiers[annee] = out.map((d) => d.relatif);
}

/** Carte qui a payé cette pièce : { carte, a, parVous }, ou null. */
export function carteDuDoc(doc) {
  const carte = doc && carteDe(doc, new Set(M.cartes.filter((x) => x.connue).map((x) => x.carte)));
  return (carte && M.cartes.find((x) => x.carte === carte)) || null;
}

let retenus = null;
/** Nom de fournisseur que vous avez déjà écrit pour le même magasin, ou ''. Calculé seulement quand un écran le demande. */
export const fournisseurRetenu = (doc) => (retenus ??= fournisseursRetenus(M.docs, M.e.corrections))(doc);

export function propositions(annee) {
  if (!M.dossiers[annee]) return null;
  const montant = new Map(M.e.operations.map((o) => [o.id, Math.abs(o.montant)]));
  const confirmes = new Set([...M.statuts].filter(([op, s]) => s.statut === 'justifie' && M.docsParId.get(s.doc)?.total?.montant === montant.get(op)).flatMap(([, s]) => (s.ticket ? [s.doc, s.ticket] : [s.doc])));
  // Un scan pas encore lu attend son tour.
  // Classée sur un autre ordinateur, mais iCloud n'a pas encore apporté le nouveau nom ici : on attend.
  const faites = new Set(M.e.classements.flatMap((c) => c.actions).filter((a) => a.etat !== 'annule').map((a) => a.id));
  // Un ticket scanné deux fois n'est rangé qu'une fois : le second exemplaire reste où il est.
  const docs = M.docs.filter((d) => !faites.has(d.id) && !M.doublons.has(d.id) && !M.e.laissees[d.id] && !(d.scan && !d.scanLu));
  const liste = proposerClassement({ docs, annee, confirmes, dossiers: M.dossiers[annee], fichiers: M.fichiersPro, corrections: M.e.corrections, sansPaiement: new Set(M.aControler.map((d) => d.id)), malLus: new Map([...M.statuts].filter(([, s]) => s.malLu).map(([op, s]) => [s.doc, montant.get(op)])) });
  // Tant que vous n'avez pas dit si un ticket et une facture vont ensemble, ni l'un ni l'autre ne bouge.
  const paires = pairesPossibles({ docs: M.docs, statuts: M.statuts, propositions: liste, refus: M.e.refus });
  for (const p of paires) for (const d of [p.ticket, p.facture]) { const x = liste.find((y) => y.id === d.id); if (x) Object.assign(x, { sur: false, doute: 'À relier ou à séparer' }); }
  return Object.assign(liste, { paires });
}

/** Efface vos réponses sur une pièce, et sur celle qui lui est reliée. */
export function reprendre(doc) {
  const lien = Object.entries(M.e.liens).find((l) => l.includes(doc)), evs = lien ? [{ type: 'lien', ticket: lien[0], facture: lien[1] }] : [];
  for (const id of lien ?? [doc]) evs.push({ type: 'correction', doc: id, annule: true }, { type: 'nature', doc: id });
  return noter(...evs);
}

const parLots = (l, n) => Array.from({ length: Math.ceil(l.length / n) }, (_, i) => l.slice(i * n, i * n + n));
let occupe = false;
/** Fait passer des actions par petits groupes, note au fur et à mesure ce qui a réussi, et rend les échecs. */
async function passer(texte, actions, appeler, consigner) {
  if (occupe) throw new Error('un classement est déjà en cours');
  occupe = true;
  const echecs = [];
  try {
    let fait = 0;
    for (const lot of parLots(actions, 10)) {
      avancer({ texte, fait, total: actions.length });
      const r = await appeler(M.e.reglages.racine, lot), bons = [];
      lot.forEach((a, i) => (r[i].ok ? bons.push({ ...a, original: r[i].original ?? a.original }) : echecs.push({ ...a, erreur: r[i].erreur })));
      if (bons.length) await consigner(bons);
      fait += lot.length;
    }
  } finally { occupe = false; avancer(null); }
  return echecs;
}

export async function classer(annee, liste, auto = false) {
  // Un autre ordinateur a peut-être classé entre-temps : ses changements arrivent d'abord.
  await synchroniser();
  const encore = new Map((propositions(annee) ?? []).map((p) => [p.id, p]));
  liste = liste.filter((p) => encore.get(p.id)?.vers === p.vers);
  const lot = `${annee}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`, actions = liste.map(({ de, vers, garder, id }) => ({ de, vers, garder, id }));
  return passer('Classement des factures', actions, api.classer, (bons) => ecrire({ type: 'classement', lot, annee, auto, actions: bons }));
}
const enCoursDansLot = (lot, test) => (M.e.classements.find((c) => c.lot === lot)?.actions ?? []).filter((a) => !a.etat && test(a));
export const annulerClassement = (lot) => passer('Retour aux anciens noms', enCoursDansLot(lot, () => true), api.annulerClassement, (bons) => ecrire({ type: 'classement-suite', lot, etat: 'annule', vers: bons.map((a) => a.vers) }));
export const effacerOriginaux = (lot) => passer('Effacement des originaux', enCoursDansLot(lot, (a) => a.original), api.effacerOriginaux, (bons) => ecrire({ type: 'classement-suite', lot, etat: 'efface', vers: bons.map((a) => a.vers) }));

// ---------- Pièce rangée au mauvais endroit ----------

const memeChemin = (a) => a.normalize('NFC').replaceAll('\\', '/');
/** Où se trouve ce fichier dans Factures : { relatif, famille }, ou null s'il n'est ni dans Pro, ni dans Perso, ni dans SCI. */
export function placeDansFactures(chemin) {
  const base = M.racine?.factures && `${memeChemin(M.racine.factures).replace(/\/$/, '')}/`, c = memeChemin(chemin);
  if (!base || !c.startsWith(base)) return null;
  const relatif = c.slice(base.length), famille = familleDe(relatif);
  return famille && { relatif, famille };
}

/** Relit les dossiers une fois la lecture en cours terminée. */
async function relireDossiers() { if (enCours) await enCours.catch(() => {}); await actualiser(); }

/** Passe une pièce dans Factures › Pro, Perso ou SCI. L'original est mis de côté, et tout peut revenir. Rend le nouveau chemin relatif. */
export async function deplacer(chemin, famille) {
  const factures = M.racine.factures, tous = await api.lister(factures), f = tous.find((x) => memeChemin(x.chemin) === memeChemin(chemin));
  if (!f || familleDe(f.relatif) === famille) throw new Error('cette pièce a déjà changé de place');
  const doc = M.docs.find((d) => d.chemin === chemin), id = doc?.id ?? empreinte(await api.lire(chemin));
  const relatifs = [f.relatif, ...(doc?.copies ?? []).filter((r) => tous.some((x) => x.relatif === r))];
  const plan = deplacements({ relatifs, famille, dossiers: (await api.sousDossiers(factures)).map((d) => d.nom), fichiers: tous.map((x) => x.relatif), date: doc?.date });
  // Une dépense que vous aviez justifiée avec cette pièce ne l'est plus : elle redevient à justifier.
  const ops = familleDe(f.relatif) === 'Pro' ? Object.entries(M.e.decisions).filter(([, d]) => d.choix === 'piece' && d.doc === id).map(([op]) => op) : [];
  const echecs = await passer('Déplacement de la facture', plan.map((a) => ({ ...a, garder: false, id })), api.classer, async (bons) => {
    const lot = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    await ecrire({ type: 'deplacement', lot, vers: famille, ops, actions: bons.map(({ id, de, vers, original }) => ({ id, de, vers, original })) }, ...ops.map((op) => ({ type: 'decision', op, choix: 'annuler' })));
  });
  if (echecs.length === plan.length) throw new Error(echecs[0].erreur);
  if (famille === 'Pro') sorties.delete(id); else if (!echecs.length) sorties.add(id);
  recalculer();
  relireDossiers();
  return plan[0].vers;
}

export async function annulerDeplacement(lot) {
  const d = M.e.deplacements.find((x) => x.lot === lot && !x.annule);
  if (!d) return;
  const r = await api.annulerClassement(M.e.reglages.racine, d.actions), rate = r.find((x) => !x.ok);
  if (rate && r.length === 1) throw new Error(rate.erreur);
  const id = d.actions[0].id;
  // Vos réponses reviennent avec la pièce, sauf si vous avez répondu autre chose entre-temps.
  await ecrire({ type: 'deplacement-annule', lot }, ...d.ops.filter((op) => !M.e.decisions[op]?.choix).map((op) => ({ type: 'decision', op, choix: 'piece', doc: id })));
  sorties.delete(id);
  recalculer();
  await relireDossiers();
  if (rate) throw new Error(`une copie n’est pas revenue : ${rate.erreur}`);
}

// Un seul ordinateur range les factures tout seul, quel que soit leur nombre : le dernier où la case a été cochée.
const cetOrdinateur = () => { let id = localStorage.getItem('ordinateur'); if (!id) localStorage.setItem('ordinateur', id = Math.random().toString(36).slice(2, 12)); return id; };
export const rangementSeul = {
  lire: () => M.e.reglages.rangeur === cetOrdinateur(),
  ailleurs: () => !!M.e.reglages.rangeur && !rangementSeul.lire(),
  regler: (v) => noter({ type: 'reglage', valeurs: { rangeur: v ? cetOrdinateur() : null } }),
};
async function rangerSeul() {
  // Choix fait avec la version 0.1.8, qui ne le partageait pas.
  if (localStorage.getItem('rangement-seul') === 'oui' && M.e.reglages.rangeur === undefined) await rangementSeul.regler(true);
  localStorage.removeItem('rangement-seul');
  if (!rangementSeul.lire() || !M.racine?.factures) return;
  const annee = aujourdhui().slice(0, 4);
  try {
    const sures = (propositions(annee) ?? []).filter((p) => p.sur);
    if (!sures.length) return;
    const echecs = await classer(annee, sures, true);
    for (const x of echecs) M.erreurs.push(`Pas rangée : ${x.de} (${x.erreur})`);
    enCours = null; // les nouveaux noms se lisent au passage suivant
    setTimeout(actualiser, 500);
  } catch (err) { M.erreurs.push(`Le rangement automatique n’a pas marché : ${err?.message ?? err}`); }
}

// ---------- Factures reçues par mail ----------

const MINUTE = 60000, EN_CLAIR = 'La boîte refuse ce mot de passe.';
const octetsDe = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
const enBase64 = (o) => { let s = ''; for (let i = 0; i < o.length; i += 8192) s += String.fromCharCode(...o.subarray(i, i + 8192)); return btoa(s); };
const lireBoites = () => { try { return JSON.parse(localStorage.getItem('boites-mail')) ?? []; } catch { return []; } };
const garderBoites = (l) => localStorage.setItem('boites-mail', JSON.stringify(l));
/** Retient depuis quand une boîte ne répond plus sur cet ordinateur, même après une fermeture du programme. */
const noterPanne = (boite, panne) => garderBoites(lireBoites().map((b) => (b.boite === boite ? { ...b, panne: panne ? b.panne ?? Date.now() : undefined } : b)));

/** Chaque ordinateur où une boîte est connectée la relève. « releveur » : le dernier à avoir rangé une facture, qui passe en premier. Seules les adresses sont gardées ici ; les mots de passe sont dans le trousseau. */
export const mails = {
  boites: lireBoites,
  releveIci: () => M.e.reglages.releveur === cetOrdinateur(),
  async prendre() { if (!mails.releveIci()) await noter({ type: 'reglage', valeurs: { releveur: cetOrdinateur() } }); },
  expliquer: (err) => { const t = String(err?.message ?? err); return t === 'REFUS' ? EN_CLAIR : t; },
  async connecter(boite, adresse, mot) {
    await api.mailConnecter(boite, adresse, mot);
    const avant = lireBoites().find((b) => b.boite === boite);
    if (avant && avant.adresse !== adresse) await api.mailOublier(boite, avant.adresse).catch(console.error);
    garderBoites([...lireBoites().filter((b) => b.boite !== boite), { boite, adresse }]);
    delete M.mails.erreurs[boite];
  },
  async retirer(boite) {
    const b = lireBoites().find((x) => x.boite === boite);
    if (b) await api.mailOublier(boite, b.adresse);
    garderBoites(lireBoites().filter((x) => x.boite !== boite));
    delete M.mails.erreurs[boite];
    if (!lireBoites().length && mails.releveIci()) await noter({ type: 'reglage', valeurs: { releveur: null } });
  },
  relever,
};

/** Règles préparées dans le dossier de partage : reprises une seule fois, quand il n'y en a encore aucune. */
async function reprendreRegles() {
  if (M.evenements.some((ev) => ev.type === 'mail-regle')) return;
  let lues;
  try { lues = JSON.parse(await api.mailRegles(M.e.reglages.racine)); } catch (err) { console.error(err); return; }
  const bonnes = (Array.isArray(lues) ? lues : []).map(regleMail).filter(Boolean);
  if (bonnes.length) await noter(...bonnes.map((regle) => ({ type: 'mail-regle', cle: cleRegle(regle), regle })));
}

/** Cherche les factures dans les boîtes. Rend le nombre de fichiers rangés, ou null si rien n'a été lu. */
async function relever({ force = false, tout = false } = {}) {
  if (!M.racine?.factures || !M.maj) return null;
  await reprendreRegles();
  const boites = lireBoites();
  if (!boites.length || M.mails.enCours || (!force && M.mails.le && Date.now() - M.mails.le < (M.mails.attente ? 5 : 15) * MINUTE)) return null;
  M.mails.enCours = true; prevenir();
  const inconnus = [];
  let ranges = 0, attente = 0;
  try {
    // Le dossier et les réponses des autres ordinateurs doivent être à jour : ce sont eux qui disent ce qui est déjà là.
    if (force) await relireDossiers(); else if (enCours) await enCours.catch(() => {});
    const seul = force || !M.partage?.autres, habituel = mails.releveIci(), vus = M.mails.vus;
    const jours = tout ? M.e.reglages.debutSuivi : ajouterJours(aujourdhui(), -60);
    const depuis = jours < M.e.reglages.debutSuivi ? M.e.reglages.debutSuivi : jours, connus = new Set(Object.keys(M.e.mail.recus));
    // Un lien qui ne répondait pas est réessayé toutes les six heures, tant que la facture manque.
    const patiente = (cle) => !force && Date.now() - (M.mails.essais[cle] ?? 0) < 360 * MINUTE;
    const liens = new Set(aTelecharger(M.e.mail, M.docs).filter((r) => M.e.mail.regles[r.regle]?.lien && !patiente(r.cle)).map((r) => r.cle));
    for (const cle of liens) connus.delete(cle);
    for (const cle of Object.keys(M.mails.liens)) if (M.e.mail.recus[cle]) delete M.mails.liens[cle]; else if (patiente(cle)) connus.add(cle);
    for (const { boite, adresse } of boites) {
      try {
        let rates = 0;
        for (let reste = true; reste;) {
          const r = await api.mailRelever({ boite, adresse, depuis, regles: reglesActives(M.e.mail), connus: [...connus] });
          // Un lot vide arrête la boucle, quoi que dise la boîte.
          reste = r.reste && r.courriers.length > 0;
          inconnus.push(...r.inconnus);
          // Un mail qui pose problème n'arrête pas les autres : il sera repris à la prochaine lecture.
          for (const c of r.courriers) {
            connus.add(c.cle);
            if (M.e.mail.recus[c.cle] && !liens.has(c.cle)) continue;
            vus[c.cle] ??= Date.now();
            if (!peutPrendre({ seul, habituel, date: c.date, vu: vus[c.cle], maintenant: Date.now(), jour: aujourdhui() })) { attente++; continue; }
            M.mails.essais[c.cle] = Date.now();
            try { ranges += await recevoir(c); } catch (err) { rates++; console.error(err); }
          }
        }
        noterPanne(boite, false);
        if (rates) M.mails.erreurs[boite] = `${rates} mail${rates > 1 ? 's n’ont' : ' n’a'} pas pu être rangé${rates > 1 ? 's' : ''}. Le programme réessaiera.`; else delete M.mails.erreurs[boite];
      } catch (err) { M.mails.erreurs[boite] = mails.expliquer(err); noterPanne(boite, true); console.error(err); }
    }
    const cles = new Set();
    M.mails.inconnus = inconnus.filter((x) => { const k = `${x.de}|${x.date}|${x.sujet}`; return !cles.has(k) && cles.add(k); });
    M.mails.attente = attente;
    if (ranges) await mails.prendre();
  } finally { M.mails.enCours = false; M.mails.le = new Date(); prevenir(); }
  if (ranges) await actualiser();
  return ranges;
}

/** Traite un mail reconnu. Le fichier d'abord, le journal ensuite : une coupure entre les deux ne fait rien perdre. */
async function recevoir(c) {
  const regle = M.e.mail.regles[c.regle], base = { regle: c.regle, fournisseur: regle.fournisseur, date: c.date || aujourdhui(), sujet: c.sujet.slice(0, 120) };
  delete M.mails.liens[c.cle];
  const consigner = (valeurs) => noter({ type: 'mail-recu', mail: c.cle, valeurs: { ...base, ...valeurs } });
  let pieces = regle.mode === 'client' ? [] : c.pieces.map((p) => ({ nom: p.nom, octets: octetsDe(p.contenu) }));
  if (!pieces.length && regle.mode === 'mail' && c.texte.trim()) pieces = [{ nom: c.sujet || 'recu', octets: await (await import('./mail-pdf.js')).mailEnPdf({ ...c, date: base.date }) }];
  if (!pieces.length) {
    if (M.e.mail.recus[c.cle]) return 0;
    // Un lien en panne est réessayé pendant une semaine, puis la facture vous est demandée.
    if (c.rate && base.date > ajouterJours(aujourdhui(), -7)) { M.mails.liens[c.cle] = base; return 0; }
    // Un fournisseur écrit aussi pour autre chose : sans PDF, seul un sujet de facture vaut un rappel.
    await consigner({ issue: regle.mode === 'client' || c.rate || sujetDeFacture(c.sujet) ? 'attente' : 'autre' });
    return 0;
  }
  let ranges = 0, dernier = null;
  for (const p of pieces) {
    // pdf.js garde pour lui le tableau qu'on lui donne : il reçoit une copie.
    try { const pdf = await ouvrirPdf(p.octets.slice()); try { p.lu = analyserFacture({ relatif: p.nom, nom: p.nom }, texteDesPages(await pagesDeTexte(pdf, 6))); } finally { pdf.destroy(); } } catch (err) { console.error(err); }
  }
  for (const { nom, octets, lu } of sansRecuEnDouble(pieces)) {
    const id = empreinte(octets);
    const la = dejaLa({ id, lu: lu?.vide ? null : lu, fournisseur: regle.fournisseur, docs: M.docs, recus: M.e.mail.recus });
    if (la) { dernier ??= { issue: 'doublon', doc: la.id }; continue; }
    const date = dateRetenue(lu?.date, base.date), annee = date.slice(0, 4);
    await chargerDossiers(annee);
    // Un nom tel que « 3f2a…-….pdf » ne dit rien : le sujet du mail parle mieux.
    const objet = /^[0-9a-f-]{20,}\.pdf$|^facture\.pdf$/i.test(nom) ? c.sujet : nom;
    const vers = destination({ date, dateMail: base.date, fournisseur: regle.fournisseur, objet, dossiers: M.dossiers[annee], fichiers: M.fichiersPro });
    await api.mailRanger(M.e.reglages.racine, vers, enBase64(octets));
    M.fichiersPro.push(vers);
    ranges++;
    dernier = { issue: 'range', doc: id, vers };
  }
  await consigner(dernier);
  return ranges;
}

// ---------- Impression ----------

/** Sur le PC qui a encore l'ancien outil d'impression : ce qu'il a déjà imprimé, et ses réglages par fournisseur. Il est seulement lu. */
async function reprendreImpression() {
  try {
    const ancien = await api.ancienneImpression();
    if (!ancien || !M.docs.length) return;
    const passes = new Map();
    for (const a of [...M.e.classements, ...M.e.deplacements].flatMap((c) => c.actions)) passes.set(a.id, [...(passes.get(a.id) ?? []), a.de, a.vers]);
    const evs = reprendreAncien(ancien, { docs: M.docs, p: M.e.impression, noms: (d) => [d.relatif, ...(d.copies ?? []), ...(passes.get(d.id) ?? [])] });
    if (evs.length) await noter(...evs);
  } catch (err) { console.error(err); }
}

// ---------- PDF téléchargés à la main ----------

/** Une facture choisie par vous, hors des dossiers : le programme propose un fournisseur et une date, puis la copie à sa place. */
export const telecharges = {
  /** Dossiers de fournisseurs déjà connus, toutes années. */
  fournisseurs: () => [...new Map(M.fichiersPro.map((r) => r.split(/[\\/]/)).filter((p) => p.length > 3 && !/^(FACTURETTES?|ESPECES|(A )?MENSUELLES?|RELEVES SECU)$/.test(normaliser(p[2]))).map((p) => [normaliser(p[2]), p[2]])).values()].sort((a, b) => a.localeCompare(b, 'fr')),
  async lire(chemin) {
    const x = { chemin, nom: chemin.split(/[\\/]/).at(-1), fournisseur: '', date: '' };
    try {
      const octets = await api.lire(chemin);
      x.id = empreinte(octets);
      const la = M.docsParId.get(x.id);
      if (la) return { ...x, deja: true, vers: la.relatif };
      const pdf = await ouvrirPdf(octets);
      let texte;
      try { texte = texteDesPages(await pagesDeTexte(pdf, 6)); } finally { pdf.destroy(); }
      x.lu = analyserFacture({ relatif: x.nom, nom: x.nom }, texte);
      // Le nom de dossier le plus cité dans le document, sinon ce que dit l'analyse.
      const t = ` ${normaliser(`${x.nom} ${texte}`).replace(/[^A-Z0-9]+/g, ' ')} `, cite = (f) => t.split(` ${normaliser(f).replace(/[^A-Z0-9]+/g, ' ')} `).length - 1;
      const connu = telecharges.fournisseurs().map((f) => [cite(f), f]).filter(([n]) => n).sort((a, b) => b[0] - a[0] || b[1].length - a[1].length)[0];
      return { ...x, fournisseur: connu?.[1] ?? x.lu.fournisseur ?? '', date: x.lu.date ?? '' };
    } catch (err) { console.error(err); return { ...x, erreur: String(err?.message ?? err) }; }
  },
  async ranger({ chemin, nom, id, lu }, { fournisseur, date, force }) {
    fournisseur = fournisseur.trim();
    if (!fournisseur || !/^20\d{2}-\d{2}-\d{2}$/.test(date)) throw new Error('il manque le fournisseur ou la date');
    await relireDossiers();
    const la = M.docsParId.get(id);
    if (la) return { deja: true, vers: la.relatif };
    const semblable = !force && dejaLa({ id, lu: lu ? { ...lu, date } : null, fournisseur, docs: M.docs, recus: {} });
    if (semblable) return { fournisseur, date, semblable: semblable.relatif };
    const annee = date.slice(0, 4), octets = await api.lire(chemin);
    await chargerDossiers(annee);
    const connu = telecharges.fournisseurs().find((f) => normaliser(f) === normaliser(fournisseur)) ?? fournisseur;
    const vers = destination({ date, dateMail: date, fournisseur: connu, objet: nom, dossiers: M.dossiers[annee], fichiers: M.fichiersPro });
    await api.mailRanger(M.e.reglages.racine, vers, enBase64(octets));
    M.fichiersPro.push(vers);
    actualiser();
    return { vers, semblable: null };
  },
};

// ---------- Anciennes 2035 ----------

/** Lit les 2035 en PDF du dossier Comptabilité, sans rien y changer. Une par année ; un scan n'est pas lu. */
export async function chercher2035() {
  const trouvees = new Map();
  const fichiers = (await api.lister(M.e.reglages.racine)).filter((f) => /\.pdf$/i.test(f.nom) && /\b2035\b|NON COMMERCIAUX|LIASSE|\bBILAN\b/.test(normaliser(f.relatif).replace(/[_-]/g, ' ')));
  for (const f of fichiers) {
    try {
      const pdf = await ouvrirPdf(await api.lire(f.chemin));
      try { const r = lire2035(await pagesDeTexte(pdf)); if (r && !(trouvees.get(r.annee)?.biens.length > r.biens.length)) trouvees.set(r.annee, r); } finally { pdf.destroy(); }
    } catch (err) { console.error(err); }
  }
  return [...trouvees.values()];
}
