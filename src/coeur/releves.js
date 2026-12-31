// Lecture des relevés : CSV, OFX et PDF.
// Chaque lecture rend une liste de relevés :
//   { format, numero, debut, fin, soldeDebut, soldeFin, operations: [{ date, libelle, montant }], controle }
// montant : en centimes, négatif pour une dépense.
// controle : 'ok' (solde de départ + opérations = solde de fin), 'ecart', ou 'sans' (soldes absents).
import { normaliser, lireMontant, lireDate, faireDate, MOTIF_MONTANT, MOIS_CLE } from './texte.js';

export function decoder(octets) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(octets).replace(/^\uFEFF/, ''); }
  catch { return new TextDecoder('windows-1252').decode(octets); }
}

/** Garde la partie « numéro de compte » d'un IBAN, d'un RIB ou d'un numéro simple. */
export function numeroCompte(s) {
  const t = normaliser(s).replace(/[^A-Z0-9*]/g, '');
  const iban = t.match(/FR\d{2}(\d{10})([A-Z0-9]{11})\d{2}/);
  if (iban) return iban[2].replace(/^0+/, '');
  const rib = t.match(/^(\d{10})([A-Z0-9]{11})\d{2}$/);
  if (rib) return rib[2].replace(/^0+/, '');
  const c = t.replace(/[^0-9]/g, '').replace(/^0+/, '');
  return c.length >= 4 ? c.slice(-11).replace(/^0+/, '') : null;
}
/** Deux numéros désignent-ils le même compte ? (certains exports ne donnent que la fin) */
export function memeNumero(a, b) {
  if (!a || !b) return false;
  return a === b || (Math.min(a.length, b.length) >= 4 && (a.endsWith(b) || b.endsWith(a)));
}

function terminer(r) {
  r.operations = r.operations.filter((o) => o.date && o.montant !== null && o.montant !== 0);
  const dates = r.operations.map((o) => o.date).sort();
  r.finExplicite = !!r.fin;
  r.debutExplicite = !!r.debut;
  r.debut ??= dates[0] ?? null;
  r.fin ??= dates.at(-1) ?? null;
  if (r.soldeDebut != null && r.soldeFin != null) {
    r.ecart = r.soldeDebut + r.operations.reduce((s, o) => s + o.montant, 0) - r.soldeFin;
    r.controle = r.ecart === 0 ? 'ok' : 'ecart';
  } else r.controle = 'sans';
  return r;
}

// ---------- CSV ----------

function decouperCsv(texte) {
  const debut = texte.slice(0, 4000);
  const sep = [';', '\t', ','].map((c) => [c, debut.split(c).length]).sort((a, b) => b[1] - a[1])[0][0];
  const lignes = [];
  let ligne = [], champ = '', guil = false;
  for (let i = 0; i < texte.length; i++) {
    const c = texte[i];
    if (guil) {
      if (c === '"') { if (texte[i + 1] === '"') { champ += '"'; i++; } else guil = false; }
      else champ += c;
    } else if (c === '"' && champ === '') guil = true;
    else if (c === sep) { ligne.push(champ.trim()); champ = ''; }
    else if (c === '\n' || c === '\r') {
      if (champ || ligne.length) { ligne.push(champ.trim()); lignes.push(ligne); }
      ligne = []; champ = '';
    } else champ += c;
  }
  if (champ || ligne.length) { ligne.push(champ.trim()); lignes.push(ligne); }
  return lignes;
}

function colonnes(entete) {
  const n = entete.map(normaliser);
  const cherche = (...motifs) => { for (const m of motifs) { const i = n.findIndex((c) => m.test(c)); if (i >= 0) return i; } return -1; };
  const c = {
    date: cherche(/^DATE DE COMPTA/, /^DATE COMPTA/, /^DATE$/, /^DATE (D.)?OPERATION/, /^DATE/),
    achat: cherche(/^DATE (D.)?OPERATION/),
    libelle: cherche(/^LIBELLE (DE L.|D.)?OPERATION/, /^LIBELLE$/, /^LIBELLE/, /^OPERATION/, /^DESCRIPTION/),
    simple: cherche(/^LIBELLE (SIMPLIFIE|COURT)/),
    detail: cherche(/^INFORMATIONS? COMPL/, /^DETAIL/),
    debit: cherche(/^DEBIT/), credit: cherche(/^CREDIT/), montant: cherche(/^MONTANT/),
  };
  return c.date >= 0 && c.libelle >= 0 && (c.montant >= 0 || c.debit >= 0) ? c : null;
}

export function lireCsv(texte) {
  const lignes = decouperCsv(texte);
  const r = { format: 'csv', numero: null, debut: null, fin: null, soldeDebut: null, soldeFin: null, operations: [] };
  let col = null, entete = -1;
  for (let i = 0; i < Math.min(lignes.length, 25) && !col; i++) { col = colonnes(lignes[i]); if (col) entete = i; }
  lignes.forEach((l, i) => {
    if (i === entete) return;
    const tout = normaliser(l.join(' '));
    const date = col ? lireDate(l[col.date]) : lireDate(l[0]);
    if (date && col) {
      let montant = col.montant >= 0 ? lireMontant(l[col.montant]) : null;
      if (montant === null) {
        const d = col.debit >= 0 ? lireMontant(l[col.debit]) : null, c = col.credit >= 0 ? lireMontant(l[col.credit]) : null;
        montant = d ? -Math.abs(d) : c !== null ? Math.abs(c) : null;
      }
      const morceaux = [l[col.simple], l[col.libelle], l[col.detail]].filter(Boolean);
      const libelle = morceaux.filter((m, k) => !morceaux.some((x, y) => y !== k && normaliser(x).includes(normaliser(m)) && (x.length > m.length || y < k))).join(' ');
      const op = { date, libelle, montant };
      const achat = col.achat >= 0 ? lireDate(l[col.achat]) : null;
      if (achat && achat !== date) op.dateAchat = achat;
      r.operations.push(op);
      return;
    }
    if (date && !col && l.length >= 3) {
      // Fichier sans titres de colonnes : date en premier, montant en dernier.
      const montant = lireMontant(l.filter(Boolean).at(-1));
      const libelle = l.slice(1, -1).filter((c) => c && lireMontant(c) === null && !lireDate(c)).join(' ');
      if (montant !== null && libelle) r.operations.push({ date, libelle, montant });
      return;
    }
    // Lignes d'information autour des opérations.
    if (/SOLDE/.test(tout)) {
      const m = l.map(lireMontant).filter((v) => v !== null).at(-1);
      if (m !== undefined) {
        if (/FIN/.test(tout)) r.soldeFin = m;
        else if (/DEBUT|PRECEDENT/.test(tout)) r.soldeDebut = m;
      }
    }
    const nc = l.join(' ').match(/(?:compte|iban)[^0-9*F]*((?:FR\d{2}|[\d*])[\dA-Z* ]{3,33})/i);
    if (nc && !r.numero) r.numero = numeroCompte(nc[1]);
    const dd = l.join(' ').match(/d[ée]but[^0-9]*(\d{2}\/\d{2}\/\d{4})/i), df = l.join(' ').match(/fin[^0-9]*(\d{2}\/\d{2}\/\d{4})/i);
    if (dd) r.debut = lireDate(dd[1]);
    if (df) r.fin = lireDate(df[1]);
  });
  if (!r.numero && entete > 0) {
    const c = lignes.slice(0, entete).flat().find((x) => /\*{2,}\s?\d{4}|^\d{8,}$|^FR\d{2}/.test(x.replace(/\s/g, '')));
    if (c) r.numero = numeroCompte(c);
  }
  // BNP : la ligne du compte porte la date d'arrêté de l'export.
  const arrete = lignes.slice(0, Math.max(entete, 1)).filter((l) => l.some((c) => /\*{2,}\s?\d{4}/.test(c))).flatMap((l) => l.map(lireDate)).find(Boolean);
  if (!r.fin && arrete && r.operations.every((o) => o.date <= arrete)) r.fin = arrete;
  return r.operations.length ? [terminer(r)] : [];
}

// ---------- OFX ----------

export function lireOfx(texte) {
  const val = (bloc, nom) => bloc.match(new RegExp(`<${nom}>([^<\\r\\n]*)`, 'i'))?.[1].trim() ?? null;
  const sections = texte.split(/<(?:STMTRS|CCSTMTRS)>/i).slice(1);
  return sections.map((s) => {
    const r = { format: 'ofx', numero: numeroCompte(val(s, 'ACCTID') || ''), debut: lireDate((val(s, 'DTSTART') || '').slice(0, 8)), fin: lireDate((val(s, 'DTEND') || '').slice(0, 8)), soldeDebut: null, soldeFin: null, operations: [] };
    for (const b of s.split(/<STMTTRN>/i).slice(1)) {
      const nom = val(b, 'NAME') || '', memo = val(b, 'MEMO') || '';
      const libelle = (normaliser(memo).startsWith(normaliser(nom)) ? memo : `${nom} ${memo}`).replace(/&amp;/g, '&').trim();
      const op = { date: lireDate((val(b, 'DTPOSTED') || '').slice(0, 8)), libelle, montant: lireMontant(val(b, 'TRNAMT')) };
      const achat = lireDate((val(b, 'DTUSER') || '').slice(0, 8));
      if (achat && achat !== op.date) op.dateAchat = achat;
      r.operations.push(op);
    }
    return terminer(r);
  }).filter((r) => r.operations.length || r.fin);
}

// ---------- PDF ----------

const RE_MONTANT = new RegExp(`^([+-]?\\s?${MOTIF_MONTANT})\\s?([+-]?)\\s?(?:€|EUR(?:OS?)?)?$`);
const RE_MONTANT_FIN = new RegExp(`\\s([+-]?\\s?${MOTIF_MONTANT})\\s?(?:€|EUR)?$`);
const RE_DATE_LIGNE = /^(\d{2})\s?[/.]\s?(\d{2})(?:\s?[/.]\s?(\d{4}|\d{2}))?(?=\s|$)/;
const RE_SOLDE = /\bSOLDE\b/;
// Page de garde de la Caisse d'Épargne : « N° banque guichet compte clé Solde au … », un résumé et non un relevé.
const RE_RESUME = /\bN[°ºO]? ?\d{5} \d{5} \d{11} \d{2} SOLDE AU\b/;
// Titre d'un compte Caisse d'Épargne : numéro sur 11 chiffres, puis la clé, puis parfois son nom.
const RE_COMPTE_CLE = /\bCOMPTE\b.*?\bN[°ºO]? ?(\d{11}) (\d{2})\b(?: ?- ?(.+))?/;
// BNP : la période est écrite en toutes lettres, puis un cadre donne les deux soldes, chacun sous son titre
// (« Solde au 31 janvier : … Solde au 28 février : », et dessous « + 999,99 … + 9 999,99 »).
const RE_PERIODE = /\bDU (\d{1,2})(?:ER)? ([A-Z]+) (\d{4}) AU (\d{1,2})(?:ER)? ([A-Z]+) (\d{4})\b/;
const RE_CADRE_SOLDES = /^SOLDE AU \d{1,2}(?:ER)? [A-Z]+ ?:.*\bSOLDE AU \d{1,2}(?:ER)? [A-Z]+/;
const RE_DEUX_SOLDES = new RegExp(`^([+\\-−–]?) ?(${MOTIF_MONTANT}) DEBIT ?:.* ([+\\-−–]?) ?${MOTIF_MONTANT}$`);
const ECART_COLONNE = 40;

/**
 * Regroupe les morceaux de texte d'une page en lignes puis en segments
 * (un segment = un bloc de texte séparé du suivant par un vrai blanc).
 * morceaux : [{ str, x, y, w, h }], y croissant vers le bas.
 */
export function mettreEnLignes(morceaux) {
  const lignes = [];
  for (const m of morceaux.filter((q) => q.str.trim()).sort((a, b) => a.y - b.y || a.x - b.x)) {
    const h = m.h || 9;
    const l = lignes.findLast((x) => Math.abs(x.y - m.y) < h * 0.45);
    if (l) l.m.push(m); else lignes.push({ y: m.y, m: [m] });
  }
  return lignes.map((l) => {
    const segs = [];
    for (const m of l.m.sort((a, b) => a.x - b.x)) {
      const h = m.h || 9, s = segs.at(-1), trou = s ? m.x - s.x2 : Infinity;
      if (s && trou < h * 0.75) { s.str += (trou > h * 0.12 && !s.str.endsWith(' ') ? ' ' : '') + m.str; s.x2 = m.x + m.w; }
      else segs.push({ str: m.str, x: m.x, x2: m.x + m.w });
    }
    for (const s of segs) s.str = s.str.replace(/[\u00a0\u202f\s]+/g, ' ').trim();
    return { y: l.y, segs, texte: segs.map((s) => s.str).join(' ') };
  });
}

/** Sépare un montant collé à la fin d'un texte. */
function segmentsAvecMontants(ligne) {
  const out = [];
  for (const s of ligne.segs) {
    const m = s.str.match(RE_MONTANT_FIN);
    if (m && !RE_MONTANT.test(s.str) && s === ligne.segs.at(-1)) {
      out.push({ ...s, str: s.str.slice(0, m.index) }, { str: m[1], x: s.x2 - 1, x2: s.x2 });
    } else out.push(s);
  }
  return out.map((s) => { const m = s.str.match(RE_MONTANT); return m ? { ...s, montant: lireMontant((m[2] || '') + m[1].replace(/\s/g, '')), signe: /[+-]/.test(m[0]) } : s; });
}

/**
 * pages : [[morceaux]]
 * trace : si donné, reçoit le rôle retenu pour chaque ligne (sert au fichier d'aide).
 */
export function lirePdf(pages, trace = null) {
  const lignes = [];
  pages.forEach((p, i) => mettreEnLignes(p).forEach((l) => lignes.push({ ...l, page: i })));
  const releves = [];
  let r = null, col = null, numero = null, intitule = null, dernier = null, carte = null, periode = null, cadre = false;
  const fermer = () => { if (r && (r.brut.length || r.soldeFin !== null)) releves.push(r); r = null; dernier = null; carte = null; };

  for (const [rang, l] of lignes.entries()) {
    const role = (nom) => { if (trace) trace[rang] = nom; };
    role('ignorée');
    const n = normaliser(l.texte);
    const iban = l.texte.match(/FR\d{2}(?:\s?[\dA-Z]{4}){5}\s?[\dA-Z]{3}/);
    const nc = n.match(/COMPTE\b[^0-9]{0,40}?((?:\d[\d ]{6,30})\d)(?!\d*[,/.])/);
    if (RE_RESUME.test(n)) { role('résumé'); continue; }
    const cle = n.match(RE_COMPTE_CLE);
    if (cle) { const v = numeroCompte(cle[1]); if (v !== numero) intitule = null; numero = v; intitule = cle[3] ?? intitule; }
    else if (iban) numero = numeroCompte(iban[0]);
    else if (nc && !/SOLDE|VIR|PRLV/.test(n)) numero = numeroCompte(nc[1]);
    if (r && !r.numero) r.numero = numero;

    const p = n.match(RE_PERIODE);
    if (p) { periode = { debut: faireDate(p[3], MOIS_CLE[p[2].toLowerCase()], p[1]), fin: faireDate(p[6], MOIS_CLE[p[5].toLowerCase()], p[4]) }; role('période'); continue; }
    if (periode?.debut && RE_CADRE_SOLDES.test(n)) { cadre = true; role('titres des soldes'); continue; }
    if (cadre) {
      cadre = false;
      const s = n.match(RE_DEUX_SOLDES);
      if (s) {
        fermer();
        // Le solde de fin est relu au bas du relevé, avec sa date.
        r = { format: 'pdf', numero, intitule, debut: periode.debut, fin: null, soldeDebut: lireMontant(s[2]) * (/[-−–]/.test(s[1]) ? -1 : 1), soldeFin: null, brut: [] };
        role('solde de départ');
        continue;
      }
    }

    const debit = l.segs.find((s) => /^DEBITS?\b/.test(normaliser(s.str))), credit = l.segs.find((s) => /^CREDITS?\b/.test(normaliser(s.str)));
    if (debit && credit) { col = { debit: debit.x2, credit: credit.x2 }; role('colonnes'); continue; }
    const colMontant = l.segs.find((s) => normaliser(s.str) === 'MONTANT');
    if (colMontant && l.segs.some((s) => /^DATE\b/.test(normaliser(s.str)))) { col = { montant: colMontant.x2 }; role('colonnes'); continue; }

    const segs = segmentsAvecMontants(l), montants = segs.filter((s) => s.montant !== undefined && s.montant !== null);
    if (RE_SOLDE.test(n) && montants.length && /\d{2}[/. ]\d{2}/.test(n)) {
      const d = n.match(/(\d{2})\s?[/.]\s?(\d{2})\s?[/.]\s?(\d{4}|\d{2})/);
      const date = d ? faireDate(d[3], d[2], d[1]) : null;
      const m = montants.at(-1);
      let solde = m.montant;
      if (!m.signe && (/DEBITEUR/.test(n) || (!/CREDITEUR/.test(n) && col?.debit && Math.abs(m.x2 - col.debit) < Math.abs(m.x2 - col.credit)))) solde = -solde;
      const precedent = /PRECEDENT|ANCIEN|INITIAL|DEBUT/.test(n), nouveau = /NOUVEAU|FINAL|FIN\b/.test(n);
      if (precedent || (!nouveau && (!r || r.soldeFin !== null))) {
        fermer();
        r = { format: 'pdf', numero, intitule, debut: date, fin: null, soldeDebut: solde, soldeFin: null, brut: [] };
        role('solde de départ');
      } else if (r && date) { r.fin = date; r.soldeFin = solde; dernier = null; role('solde de fin'); }
      continue;
    }
    if (!r || r.soldeFin !== null) continue;

    const d = l.texte.match(RE_DATE_LIGNE);
    if (d && montants.length) {
      const m = montants.at(-1), detail = col?.montant && m.x2 < col.montant - ECART_COLONNE;
      const libelle = segs.filter((s) => s.montant === undefined).map((s, i) => (i === 0 ? s.str.replace(RE_DATE_LIGNE, '') : s.str)
        .replace(/^\s*\d{2}\s?[/.]\s?\d{2}(\s?[/.]\s?\d{2,4})?\s*$/, '').trim()).filter(Boolean).join(' ');
      if (detail) {
        // Achat détaillé sous un débit de carte : son montant est dans une colonne à part, déjà compté dans le débit.
        if (carte) { carte.achats.push({ jour: d[1], mois: d[2], an: d[3], libelle, montant: m.signe ? m.montant : -m.montant }); role('achat carte'); }
        dernier = null;
        continue;
      }
      dernier = { jour: d[1], mois: d[2], an: d[3], libelle, montant: Math.abs(m.montant), signe: m.signe ? Math.sign(m.montant) : 0, x2: m.x2, col, x: segs[0].x, y: l.y, page: l.page, suites: 0, achats: [] };
      carte = dernier;
      r.brut.push(dernier);
      role('opération');
    } else if (dernier && !d && !montants.length && l.page === dernier.page && l.y - dernier.y < 14 && l.segs[0].x >= dernier.x && dernier.suites < 3 && !/^(TOTAL|PAGE)\b/.test(n)) {
      dernier.libelle += ` ${l.texte}`; dernier.y = l.y; dernier.suites++; role('suite');
    } else dernier = null;
  }
  fermer();
  return releves.map(resoudreSignes);
}

/** Décide débit ou crédit, puis vérifie avec les soldes. */
function resoudreSignes(r) {
  const { brut, ...base } = r;
  const xs = brut.map((o) => o.x2), milieu = xs.length ? (Math.min(...xs) + Math.max(...xs)) / 2 : 0;
  const essais = [
    (o) => (o.signe ? o.signe : o.col?.debit ? (Math.abs(o.x2 - o.col.debit) <= Math.abs(o.x2 - o.col.credit) ? -1 : 1) : -1),
    (o) => (o.x2 < milieu ? -1 : 1),
    (o) => o.signe || 1,
  ];
  let premier = null;
  for (const signe of essais) {
    const essai = terminer({ ...base, operations: brut.flatMap((o) => deplier(o, signe(o) * o.montant, r.fin || r.debut)) });
    premier ??= essai;
    if (essai.controle === 'ok') return essai;
  }
  return premier;
}

/**
 * Remplace un débit de carte par ses achats. Le total reste toujours celui du débit :
 * un remboursement écrit sans signe est remis dans le bon sens, et ce que le détail n'explique pas reste sur une ligne à part.
 */
function deplier(o, montant, repere) {
  const date = dateAvecAnnee(o, repere), entier = [{ date, libelle: o.libelle, montant }];
  if (!o.achats.length || (montant > 0 && !o.achats.some((a) => a.montant > 0))) return entier;
  let achats = o.achats, reste = montant - achats.reduce((s, a) => s + a.montant, 0);
  const avoirs = reste > 0 ? achats.filter((a) => -2 * a.montant === reste) : [];
  if (avoirs.length === 1) { achats = achats.map((a) => (a === avoirs[0] ? { ...a, montant: -a.montant } : a)); reste = 0; }
  const lignes = achats.map((a) => ({ date, dateAchat: dateAvecAnnee(a, repere), libelle: a.libelle, montant: a.montant, debitCarte: montant }));
  if (!reste) return lignes;
  // Un écart plus grand que la moitié du débit : le détail est trop mal lu pour s'y fier.
  if (!carteDifferee(o.libelle) || Math.abs(reste) * 2 > Math.abs(montant)) return entier;
  return [...lignes, { date, libelle: `${o.libelle} : reste sans détail lisible`, montant: reste, debitCarte: montant, resteCarte: true }];
}
export const carteDifferee = (libelle) => /\b(ACHATS?|PAIEMENTS?|DEBITS?|FACTURES?)\b.*\bDIFFERES?\b/.test(normaliser(libelle));

function dateAvecAnnee(o, repere) {
  if (o.an) return faireDate(o.an, o.mois, o.jour);
  if (!repere) return null;
  const a = Number(repere.slice(0, 4));
  return faireDate(Number(o.mois) > Number(repere.slice(5, 7)) ? a - 1 : a, o.mois, o.jour);
}

/**
 * Copie d'une mise en page sans son contenu : les lettres deviennent « x » et les chiffres « 9 »,
 * sauf les mots de structure. Sert à corriger la lecture d'un relevé sans en montrer le contenu.
 */
export function anonymiser(pages) {
  const garder = /^(SOLDE|SOLDES|PRECEDENT|ANCIEN|NOUVEAU|INITIAL|FINAL|CREDITEUR|DEBITEUR|DEBIT|DEBITS|CREDITS|CREDIT|COURANT|EXCEDENT|PROFESSIONNEL|OPERATIONS?|RESUME|CLE|DATE|DATES|VALEUR|OPERATION|OPERATIONS|LIBELLE|DETAIL|MONTANT|MONTANTS|TOTAL|TOTAUX|COMPTE|NATURE|EUROS|EUR|AU|DU|DE|DES|EN|VOS|VOTRE|CB|CARTE|CARTES|PRLV|SEPA|VIR|VIREMENT|FACT|RELEVE|IBAN|PAGE|FRANCS)$/;
  const masque = (s) => s.replace(/[\p{L}]+|\d/gu, (m) => (/\d/.test(m) ? '9' : garder.test(normaliser(m)) ? m : 'x'.repeat(m.length)));
  const trace = [], releves = lirePdf(pages, trace);
  let rang = 0;
  const corps = pages.map((p, i) => `--- page ${i + 1}\n` + mettreEnLignes(p).map((l) => `${(trace[rang++] ?? '').padEnd(16)}${l.segs.map((s) => `[${Math.round(s.x)}-${Math.round(s.x2)}] ${masque(s.str)}`).join('  ')}`).join('\n')).join('\n');
  const cartes = releves.flatMap((r) => r.operations.filter((o) => carteDifferee(o.libelle)).map((o) => (o.resteCarte ? `Débit de carte : ${r.operations.filter((x) => x.debitCarte === o.debitCarte && !x.resteCarte).length} achats lus, il en reste une partie sans détail.` : 'Débit de carte sans détail lu.')));
  return `${releves.map(bilanSansMontant).join('\n') || 'Aucun relevé reconnu.'}\n${cartes.length ? `${cartes.join('\n')}\n` : ''}${corps}`;
}

/** Ce que la lecture a compris d'un relevé, sans aucun montant : où chercher l'erreur quand les soldes ne tombent pas juste. */
function bilanSansMontant(r, i) {
  const ops = r.operations, lignes = [`Relevé ${i + 1} : ${ops.length} opérations, dont ${ops.filter((o) => o.montant < 0).length} débits. Contrôle : ${r.controle}.`];
  if (r.controle === 'ecart') {
    ops.forEach((o, k) => {
      if (o.montant === r.ecart) lignes.push(`  L'écart est égal à l'opération ${k + 1} (${o.montant < 0 ? 'débit' : 'crédit'}) : comptée en trop ?`);
      if (2 * o.montant === r.ecart) lignes.push(`  L'écart est le double de l'opération ${k + 1} (${o.montant < 0 ? 'débit' : 'crédit'}) : mauvais sens ?`);
    });
    if (r.ecart === 2 * r.soldeDebut || r.ecart === -2 * r.soldeFin) lignes.push('  Un des soldes a sans doute le mauvais signe.');
    lignes.push(`  ${r.ecart > 0 ? 'Il manque des débits, ou des crédits sont en trop.' : 'Il manque des crédits, ou des débits sont en trop.'}`);
  }
  return lignes.join('\n');
}
