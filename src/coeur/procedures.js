// Onglet Procédures : un dossier par litige, avec ses tâches, ses dates, ses pièces, ses montants et ses contacts. Rien n'est lu ni écrit ici.
import { ajouterJours } from './texte.js';

export const ETATS = { preparation: 'En préparation', cours: 'En cours', clos: 'Clos' };
/** Ce qu'un dossier contient. */
export const SORTES = ['tache', 'date', 'piece', 'montant', 'contact', 'etape', 'courrier'];
export const TYPES_MONTANT = { reclame: 'Je réclame', frais: 'Frais engagés', recu: 'Déjà remboursé' };

export const proceduresInitiales = () => ({ dossiers: {}, lignes: {} });

/**
 * procedure-dossier { dossier, valeurs } et procedure-ligne { dossier, ligne, sorte, valeurs } créent ou complètent.
 * Rien ne s'efface : valeurs.retire met de côté, et se défait.
 */
export function appliquerProcedure(p, ev) {
  if (ev.type === 'procedure-dossier') p.dossiers[ev.dossier] = { cree: ev.t, etat: 'preparation', ...p.dossiers[ev.dossier], ...ev.valeurs };
  if (ev.type === 'procedure-ligne') {
    const avant = p.lignes[ev.ligne];
    if (!avant && !SORTES.includes(ev.sorte)) return;
    p.lignes[ev.ligne] = { cree: ev.t, dossier: ev.dossier, sorte: ev.sorte, ...avant, ...ev.valeurs };
  }
}

const parDate = (a, b) => (a.date || '9999').localeCompare(b.date || '9999') || a.cree.localeCompare(b.cree);

/** Les dossiers, ceux qui sont clos à la fin. */
export const dossiers = (p) => Object.entries(p.dossiers).filter(([, d]) => !d.retire).map(([cle, d]) => ({ cle, ...d }))
  .sort((a, b) => (a.etat === 'clos') - (b.etat === 'clos') || a.cree.localeCompare(b.cree));

/** Les lignes d'une sorte, par date puis dans l'ordre d'arrivée. */
export const lignes = (p, dossier, sorte) => Object.entries(p.lignes).filter(([, l]) => l.dossier === dossier && l.sorte === sorte && !l.retire).map(([cle, l]) => ({ cle, ...l })).sort(parDate);

export function taches(p, dossier) {
  const l = lignes(p, dossier, 'tache');
  return { aFaire: l.filter((t) => !t.fait), faites: l.filter((t) => t.fait).sort((a, b) => b.fait.localeCompare(a.fait)) };
}

/** Ce qui reste dû : réclamé, moins ce qui est déjà remboursé. Les frais sont comptés à part. */
export function totaux(p, dossier) {
  const t = { reclame: 0, frais: 0, recu: 0 };
  for (const l of lignes(p, dossier, 'montant')) t[l.type] += l.montant;
  return { ...t, reste: t.reclame - t.recu };
}

/** Les personnes, rangées par société puis par service, dans l'ordre où ils ont été écrits ; sans service d'abord. */
export function parSociete(contacts) {
  const seules = contacts.filter((c) => !c.societe), societes = [];
  for (const c of contacts) {
    if (!c.societe) continue;
    let s = societes.find((x) => x.nom === c.societe);
    if (!s) societes.push(s = { nom: c.societe, services: [{ nom: '', gens: [] }] });
    let v = s.services.find((x) => x.nom === (c.service ?? ''));
    if (!v) s.services.push(v = { nom: c.service, gens: [] });
    v.gens.push(c);
  }
  return { seules, societes };
}
/** Les adresses d'un champ « À » ou « Copie », séparées par des virgules ; null si l'une d'elles est mal écrite. */
export function adresses(s) {
  const l = String(s ?? '').split(/[,;\s]+/).filter(Boolean);
  return l.every((x) => /^[^@<>"]+@[^@<>"]+\.[a-z]{2,}$/i.test(x)) ? l : null;
}
/** Ce qui empêche un mail de partir, ou rien. Un passage entre crochets est un blanc laissé à remplir. */
export function manqueAuMail(c) {
  if (c.envoye) return 'Ce mail est déjà parti.';
  if (!adresses(c.a)?.length) return 'L’adresse du destinataire manque ou est mal écrite.';
  if (!adresses(c.cc)) return 'L’adresse en copie est mal écrite.';
  if (!c.objet?.trim() || !c.corps?.trim()) return 'L’objet ou le texte est vide.';
  const blanc = `${c.objet}\n${c.corps}`.match(/\[[^\]]*\]/);
  return blanc ? `Il reste un passage à compléter : ${blanc[0]}` : '';
}

const ALERTE = 7;
/** Tâches en retard ou à faire dans la semaine, et dates de la semaine à venir, dossier par dossier. Un dossier clos ne rappelle rien. */
export function rappels(p, jour) {
  const fin = ajouterJours(jour, ALERTE);
  return dossiers(p).filter((d) => d.etat !== 'clos').map((d) => ({
    dossier: d,
    taches: taches(p, d.cle).aFaire.filter((t) => t.date && t.date <= fin),
    dates: lignes(p, d.cle, 'date').filter((x) => x.date >= jour && x.date <= fin),
  })).filter((r) => r.taches.length || r.dates.length);
}

/**
 * Le chemin d'une pièce, lisible par tous vos ordinateurs : un fichier d'iCloud Drive est noté depuis la racine d'iCloud,
 * c'est-à-dire le dossier qui contient « Comptabilité ». Ailleurs, il garde son chemin complet et ne s'ouvre que sur cet ordinateur.
 */
export function cheminPartage(chemin, racine) {
  const net = (s) => s.normalize('NFC').replaceAll('\\', '/'), base = racine ? net(racine).replace(/\/+$/, '').split('/').slice(0, -1).join('/') : '';
  return base && net(chemin).startsWith(`${base}/`) ? { icloud: net(chemin).slice(base.length + 1) } : { fichier: chemin };
}
export function cheminIci(piece, racine) {
  if (!piece.icloud) return piece.fichier ?? null;
  if (!racine) return null;
  const s = racine.includes('\\') ? '\\' : '/';
  return [...racine.replace(/[\\/]+$/, '').split(s).slice(0, -1), ...piece.icloud.split('/')].join(s);
}
