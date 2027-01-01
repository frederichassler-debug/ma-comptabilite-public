// Factures reçues par mail : règles, mails déjà vus, doublons et factures à télécharger soi-même. Rien n'est lu ni écrit ici.
import { normaliser, ecartJours } from './texte.js';
import { memeFournisseur } from './rapprochement.js';

/** Ce qu'on fait des mails d'une règle. */
export const MODES_MAIL = {
  pdf: 'Ranger le PDF joint, ou celui du lien',
  mail: 'Transformer le mail en PDF',
  client: 'Me rappeler de la télécharger',
};

export const mailInitial = () => ({ regles: {}, recus: {}, ignores: {} });

const site = (s) => (/^https:\/\/[^\s/]+\.[^\s/]+/i.test(s ?? '') ? s.trim() : '');
/** Une règle propre, ou null s'il manque l'expéditeur ou le fournisseur. */
export function regleMail(r) {
  const de = String(r?.de ?? '').trim().toLowerCase(), fournisseur = String(r?.fournisseur ?? '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '').slice(0, 60);
  if (de.length < 4 || !fournisseur) return null;
  return { de, sujet: String(r.sujet ?? '').trim().toLowerCase(), fournisseur, mode: MODES_MAIL[r.mode] ? r.mode : 'pdf', lien: String(r.lien ?? '').trim().toLowerCase(), site: site(r.site) };
}
export const cleRegle = (r) => `${r.de}|${r.sujet}`;

export function appliquerMail(m, ev) {
  switch (ev.type) {
    case 'mail-regle': if (ev.regle) m.regles[ev.cle] = ev.regle; else delete m.regles[ev.cle]; break;
    // issue : 'range' (fichier écrit), 'doublon' (déjà dans le dossier), 'attente' (à télécharger vous-même), 'fait' (c'est réglé), 'autre' (pas une facture).
    // Deux ordinateurs peuvent avoir lu le même mail : une attente ne remplace jamais une facture déjà réglée.
    case 'mail-recu': if (ev.valeurs.issue !== 'attente' || !m.recus[ev.mail]) m.recus[ev.mail] = { ...m.recus[ev.mail], ...ev.valeurs }; break;
    case 'mail-ignore': if (ev.actif === false) delete m.ignores[ev.de]; else m.ignores[ev.de] = true; break;
  }
}

/** Les règles à donner au lecteur de la boîte ; les plus précises d'abord. */
export const reglesActives = (m) => Object.entries(m.regles).map(([cle, r]) => ({ cle, ...r })).sort((a, b) => b.sujet.length - a.sujet.length || b.de.length - a.de.length);

/**
 * Cette pièce est-elle déjà dans le dossier ? Même contenu, ou même fournisseur, même montant et dates à trois jours près :
 * un PDF téléchargé à la main n'est pas toujours identique à celui du mail.
 * Une pièce déjà venue d'un autre mail ne compte pas : deux achats pareils le même jour restent deux achats.
 */
export function dejaLa({ id, lu, fournisseur, docs, recus }) {
  const meme = docs.find((d) => d.id === id) ?? (Object.values(recus).some((r) => r.doc === id) ? { id } : null);
  if (meme) return meme;
  if (!lu?.total || lu.total.devine || !lu.date) return null;
  const pris = new Set(Object.values(recus).map((r) => r.doc).filter(Boolean));
  return docs.find((d) => !pris.has(d.id) && !d.ticketCarte && d.total?.montant === lu.total.montant && d.date && Math.abs(ecartJours(d.date, lu.date)) <= 3 && (normaliser(d.fournisseur) === normaliser(fournisseur) || memeFournisseur(d.fournisseur, fournisseur))) ?? null;
}

/** Ce sujet annonce-t-il une facture ? */
export const sujetDeFacture = (s) => /FACTURE|INVOICE|RECEIPT|\bRECU\b|ECHEANCE|QUITTANCE|LOYER/.test(normaliser(s));

/** Un même mail joint parfois la facture et son reçu de paiement : la facture suffit. Un reçu d'un autre montant est gardé. */
export function sansRecuEnDouble(pieces) {
  const total = (p) => p.lu?.total?.montant, factures = pieces.filter((p) => /invoice|facture/i.test(p.nom));
  return pieces.filter((p) => factures.includes(p) || !/receipt|re[cç]u/i.test(p.nom.normalize('NFC')) || !factures.some((f) => total(f) == null || total(p) == null || total(f) === total(p)));
}

const MINUTE = 60000;
/**
 * Plusieurs ordinateurs lisent les mêmes boîtes. Avant de prendre un mail, chacun laisse aux réponses des autres le temps d'arriver par iCloud.
 * Le dernier à avoir rangé (habituel) prend le premier. Les autres ne prennent vite que les mails d'hier ou d'avant : l'habituel n'était pas allumé.
 * vu : première fois où cet ordinateur a vu le mail, en millisecondes.
 */
export const peutPrendre = ({ seul, habituel, date, vu, maintenant, jour }) => !!seul || maintenant - vu >= (habituel || date < jour ? 5 : 40) * MINUTE;

/** La date de la pièce si elle est plausible pour ce mail, sinon celle du mail. */
export function dateRetenue(lue, mail) { const n = lue ? ecartJours(lue, mail) : NaN; return n >= -5 && n <= 62 ? lue : mail; }

const propre = (s, n) => s.normalize('NFC').replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '').slice(0, n).trim();
/**
 * Où ranger la pièce, depuis « Factures » : Pro/année/fournisseur/2026-01-31_Fournisseur_objet.pdf.
 * Le soulignement dit au classement que ce nom n'a pas encore été relu. dossiers et fichiers : ceux qui existent.
 */
export function destination({ date, dateMail, fournisseur, objet, dossiers = [], fichiers = [] }) {
  const annee = date.slice(0, 4), cle = (r) => normaliser(r.replaceAll('\\', '/'));
  const pro = dossiers.find((d) => cle(d) === 'PRO') ?? 'Pro', base = `${pro}/${annee}`;
  const dossier = dossiers.find((d) => cle(d) === cle(`${base}/${fournisseur}`)) ?? `${base}/${propre(fournisseur, 60)}`;
  const nom = `${dateMail}_${propre(fournisseur, 60)}_${propre(objet.replace(/\.pdf$/i, ''), 70) || 'facture'}`, pris = new Set(fichiers.map(cle));
  let vers = `${dossier}/${nom}.pdf`;
  for (let n = 2; pris.has(cle(vers)); n++) vers = `${dossier}/${nom} (${n}).pdf`;
  return vers;
}

/** Factures annoncées par un mail et pas encore dans le dossier. Une pièce ne répond qu'à un mail. */
export function aTelecharger(m, docs) {
  const libres = docs.filter((d) => d.date && d.fournisseur && !d.ticketCarte);
  return Object.entries(m.recus).map(([cle, r]) => ({ cle, ...r })).filter((r) => r.issue === 'attente').sort((a, b) => a.date.localeCompare(b.date)).filter((r) => {
    const i = libres.findIndex((d) => { const n = ecartJours(d.date, r.date); return n >= -5 && n <= 12 && (normaliser(d.fournisseur) === normaliser(r.fournisseur) || memeFournisseur(d.fournisseur, r.fournisseur)); });
    if (i >= 0) libres.splice(i, 1);
    return i < 0;
  });
}

/** Expéditeurs inconnus qui semblent envoyer des factures, un par ligne. */
export function expediteursInconnus(inconnus, m) {
  const par = new Map(), regles = reglesActives(m);
  for (const x of [...inconnus].sort((a, b) => b.date.localeCompare(a.date))) {
    if (!x.de || m.ignores[x.de] || regles.some((r) => x.de.includes(r.de) && x.sujet.toLowerCase().includes(r.sujet))) continue;
    const g = par.get(x.de);
    if (g) g.n++; else par.set(x.de, { ...x, n: 1 });
  }
  return [...par.values()];
}
