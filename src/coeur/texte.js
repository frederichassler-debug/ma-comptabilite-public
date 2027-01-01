// Petits outils communs : texte, montants (toujours en centimes) et dates (toujours « AAAA-MM-JJ »).

export const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
export const MOIS_CLE = { janvier: 1, janv: 1, fevrier: 2, fevr: 2, fev: 2, mars: 3, avril: 4, avr: 4, mai: 5, juin: 6, juillet: 7, juil: 7, aout: 8, septembre: 9, sept: 9, octobre: 10, oct: 10, novembre: 11, nov: 11, decembre: 12, dec: 12 };
/** Mois anglais, reconnus à leurs trois premières lettres : les factures des services en ligne sont souvent en anglais. */
const MOIS_ANGLAIS = /^(?:JAN(?:UARY)?|FEB(?:RUARY)?|MAR(?:CH)?|APR(?:IL)?|MAY|JUNE?|JULY?|AUG(?:UST)?|SEPT?(?:EMBER)?|OCT(?:OBER)?|NOV(?:EMBER)?|DEC(?:EMBER)?)$/;
const moisAnglais = (s) => (MOIS_ANGLAIS.test(s.toUpperCase()) ? 1 + ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'].indexOf(s.slice(0, 3).toUpperCase()) : 0);

/** Majuscules, sans accents, espaces simples. */
export function normaliser(s) {
  return String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\u00a0\u202f\s]+/g, ' ').trim().toUpperCase();
}

const espace = '[ \\u00a0\\u202f]';
/** Montant à la française (1 234,56), à l'américaine (1234.56) ou BNP (1.234,56). */
export const MOTIF_MONTANT = `(?:\\d{1,3}(?:${espace}\\d{3})+|\\d{1,3}(?:\\.\\d{3})+(?=,)|\\d+)[.,]\\d{2}`;

/** « 1 234,56 € » → 123456 ; null si ce n'est pas un montant. */
export function lireMontant(s) {
  if (typeof s === 'number') return Math.round(s * 100);
  let t = String(s ?? '').replace(/[\u00a0\u202f\s]/g, '').replace(/€|EUR/gi, '').replace(/[−–]/g, '-');
  if (!t) return null;
  let signe = 1;
  if (/^-|-$|^\(.*\)$/.test(t)) signe = -1;
  t = t.replace(/^[+-]|[+-]$|[()]/g, '');
  if (!/^\d[\d.,]*$/.test(t)) return null;
  const dec = t.match(/[.,](\d{1,2})$/);
  let ent = dec ? t.slice(0, -dec[0].length) : t;
  if (!/^\d+$|^\d{1,3}([.,]\d{3})+$/.test(ent)) return null;
  ent = ent.replace(/[.,]/g, '');
  const cents = Number(ent) * 100 + (dec ? Number(dec[1].padEnd(2, '0')) : 0);
  return signe * cents;
}

export function euros(cents) {
  const a = Math.abs(cents);
  const ent = String(Math.floor(a / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f');
  return `${cents < 0 ? '−' : ''}${ent},${String(a % 100).padStart(2, '0')}\u00a0€`;
}

const p2 = (n) => String(n).padStart(2, '0');

/** Date vérifiée, ou null si elle n'existe pas. */
export function faireDate(a, m, j) {
  a = Number(a); m = Number(m); j = Number(j);
  if (a < 100) a += 2000;
  if (a < 1990 || a > 2100 || m < 1 || m > 12 || j < 1 || j > finDeMois(a, m)) return null;
  return `${a}-${p2(m)}-${p2(j)}`;
}
export function finDeMois(a, m) { return new Date(Date.UTC(a, m, 0)).getUTCDate(); }

/** Lit une date seule : 31/01/2026, 31.01.26, 2026-01-31, 20260131. */
export function lireDate(s) {
  const t = String(s ?? '').trim();
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})/) || t.match(/^(\d{4})(\d{2})(\d{2})(?:\d{6}.*)?$/);
  if (m) return faireDate(m[1], m[2], m[3]);
  m = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})$/);
  return m ? faireDate(m[3], m[2], m[1]) : null;
}

/** Toutes les dates d'un texte, avec leur position. */
export function datesDansTexte(texte) {
  const out = [];
  const ajoute = (d, i) => { if (d) out.push({ date: d, index: i }); };
  for (const m of texte.matchAll(/(?<!\d)(\d{1,2})\s?[/.-]\s?(\d{1,2})\s?[/.-]\s?(20\d{2}|\d{2})(?!\d)/g)) ajoute(faireDate(m[3], m[2], m[1]), m.index);
  for (const m of texte.matchAll(/(?<!\d)(20\d{2})[-_](\d{2})[-_](\d{2})(?!\d)/g)) ajoute(faireDate(m[1], m[2], m[3]), m.index);
  for (const m of texte.matchAll(/(?<!\d)(\d{1,2})(?:er)?\s+([A-Za-zéûôÉÛ]{3,9})\.?\s+(20\d{2})(?!\d)/g)) {
    const mois = MOIS_CLE[normaliser(m[2]).toLowerCase()] ?? moisAnglais(m[2]);
    if (mois) ajoute(faireDate(m[3], mois, m[1]), m.index);
  }
  // « March 3, 2026 », « Mar 3rd, 2026 »
  for (const m of texte.matchAll(/(?<![A-Za-z])([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,\s*(20\d{2})(?!\d)/g)) {
    const mois = moisAnglais(m[1]);
    if (mois) ajoute(faireDate(m[3], mois, m[2]), m.index);
  }
  return out.sort((a, b) => a.index - b.index);
}

export function ajouterJours(d, n) {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}
/** Nombre de jours de a vers b. */
export function ecartJours(a, b) { return Math.round((Date.parse(b) - Date.parse(a)) / 86400000); }

export function dateFr(d, avecAnnee = true) {
  const [a, m, j] = d.split('-').map(Number);
  return `${j === 1 ? '1er' : j} ${MOIS[m - 1]}${avecAnnee ? ` ${a}` : ''}`;
}
export function dateCourte(d) { return d.split('-').reverse().join('/'); }

/** Empreinte rapide (cyrb53), pour reconnaître un même fichier sous deux noms. */
export function empreinte(octets) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < octets.length; i++) {
    h1 = Math.imul(h1 ^ octets[i], 2654435761);
    h2 = Math.imul(h2 ^ octets[i], 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)}-${octets.length.toString(36)}`;
}
