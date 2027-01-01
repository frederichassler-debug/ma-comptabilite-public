// Lecture d'une facture : montants, date et fournisseur, à partir du texte, du nom et du dossier.
import { normaliser, lireMontant, datesDansTexte, ecartJours, MOTIF_MONTANT } from './texte.js';
import { lireCarte } from './cartes.js';

const GENERIQUES = /^(FACTURES?|PRO|PERSO|SCI|\d{4}|FACTURETTES?|NUMERISATIONS? ?(DE )?FACTURES?|TICKETS?( CB)?|SCANS?|DIVERS|AUTRES?|(A )?MENSUELLES?|ESPECES|JANVIER|FEVRIER|MARS|AVRIL|MAI|JUIN|JUILLET|AOUT|SEPTEMBRE|OCTOBRE|NOVEMBRE|DECEMBRE|\d{1,2}([ ._-].*)?)$/;

const TOTAUX = [
  /NET A PAYER/, /TOTAL A (PAYER|REGLER)/, /MONTANT A (PAYER|REGLER)/, /TOTAL T\.? ?T\.? ?C/, /MONTANT T\.? ?T\.? ?C/, /T\.? ?T\.? ?C\.?\b.*TOTAL/,
  /MONTANT (TOTAL|PRELEVE|REGLE|PAYE|DEBITE)/, /(TOTAL|SOMME|SERA) (PRELEVEE?|PAYEE?|REGLEE?)/, /^TOTAL\b(?! H\.? ?T)/, /^MONTANT( REEL)?\b(?! H\.? ?T)/, /A PAYER/,
  // Reçu payé par carte : « Visa •••• 1234 8,40 € ».
  /\b(VISA|MASTERCARD|AMEX|CB|CARTE)\b\W*([•*·.]{2,}|X{3,}) ?\d{4}\b/,
];
const DATES_CLES = /(DATE (DE |D.)?(LA )?(FACTURE|FACTURATION|EMISSION|ACHAT)|FACTURE (N\S* )?.{0,45}\bDU|DATE\b|EMISE? LE|FAIT LE|\bLE\b)/;
const DATES_NON = /(ECHEANCE|LIMITE|PRELEV|NAISSANCE|PERIODE|VALIDITE|VALABLE|PROCHAIN|AVANT LE|JUSQU|RENOUV|RECONDU|EXPIR|\bDATE DUE\b|\bDUE (DATE|ON|[A-Z]{3,9} \d))/;

const RE_CAPITAL = new RegExp(`capital[^\\d]{0,40}${MOTIF_MONTANT}`, 'gi');
/** Au-delà d'un million d'euros, c'est un numéro ou un capital, pas une facture du cabinet. */
const MONTANT_MAX = 100000000;

/** Certains PDF affichent bien leur texte mais le codent de travers (« 䈀䌀䄀 » pour « BCA ») : ils se lisent alors comme un scan. */
function illisible(texte) { const t = texte.replace(/\s/g, ''); return (t.match(/[A-Za-z0-9]/g) ?? []).length < t.length * 0.3; }

/** Dernier dossier porteur d'un nom de fournisseur. */
export function fournisseurDuChemin(relatif) {
  const dossiers = relatif.split(/[\\/]/).slice(0, -1);
  for (const d of dossiers.reverse()) if (!GENERIQUES.test(normaliser(d))) return d;
  return null;
}

/** Nom porté par le fichier, quand son dossier ne dit rien : « Pneu Express 14 02 26.pdf » → « Pneu Express ». */
function fournisseurDuNom(nom) {
  const base = nom.normalize('NFC').replace(/\.pdf$/i, '');
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(base)) return null;
  const mots = base.replace(/\(\d+\)|\d{2,4}[-_. ]\d{2}[-_. ]\d{2,4}/g, ' ').split(/[\s_]+/)
    .filter((m) => /^[\p{L}][\p{L}&'’.-]*$/u.test(m) && !/^(FACTURES?|FACT|TICKETS?|TICKETCB|CB|PRO|SCAN|IMG|DOC|DOCUMENT|INVOICE|RECU|COPIE|CONFIRMATION|JUSTIFICATIFS?|(D.)?ACHATS?|VOTRE|PURCHASE|RECEIPT|[A-Z])$/.test(normaliser(m)));
  const reste = mots.join(' ');
  return reste.length >= 3 && reste.length <= 40 ? reste : null;
}

/** « 2026-01-10 EDF 150,00 EUR.pdf » : un nom donné par le classement dit tout, et vous l'avez relu. */
export function selonNomClasse(nom) {
  const m = nom.normalize('NFC').match(/^(\d{4}-\d{2}-\d{2}) (\S.*?) (\d+,\d{2}) EUR(?: ticket CB)?(?: \(\d+\))?\.pdf$/i);
  // Les noms donnés par Tickets CB (« … Facture et ticket CB … ») ne sont pas les nôtres.
  return m && !/^(Facture|Ticket CB|Dépôt (?!espèces))/i.test(m[2]) && { date: m[1], fournisseur: m[2], total: { montant: lireMontant(m[3]), sur: true } };
}

// Ce qu'imprime le terminal de paiement, et ce qu'on ne lit que sur une facture ou un ticket de caisse détaillé.
const SIGNES_CARTE = [/CARTE BANCAIRE/, /TICKET (CLIENT|COMMERCANT)|\bA CONSERVER\b/, /SANS CONTACT|CONTACTLESS/, /\bAUTO(RISATION)?\b/, /\bA0{5,}\d/, /\b(VISA|MASTERCARD)\b|\bCB\b/, /\bDEBIT\b/];
const SIGNES_FACTURE = /\bT\.? ?V\.? ?A\b|\bFACTURE\b|\bINVOICE\b|\bH\.? ?T\b|\bQTE\b|\bQUANTITE\b|\bARTICLES?\b/;

/** Reçu téléchargé après un paiement en ligne (PayFiP, Tipi…) : comme un ticket de carte, il ne dit pas ce qui était dû. */
export const estPaiementEnLigne = (entete = '') => /DETAILS? DU PAIEMENT|TRANSACTION DE PAIEMENT|IDENTIFIANT DE (LA )?TRANSACTION/.test(entete) && /N\S* TRANSACTION|D.AUTORISATION|NUMERO DE CARTE/.test(entete) && !/\bT\.? ?V\.? ?A\b|A REGLER|TOTAL DE (LA|VOTRE) FACTURE|FACTURE (REELLE )?N/.test(entete);

/**
 * Simple ticket de carte : il prouve le paiement, pas ce qui a été acheté.
 * noms : tous les noms qu'a portés le fichier. nature : votre réponse, qui l'emporte toujours ('facture', 'ticket' ou 'suffit').
 */
export function estTicketDeCarte({ entete = '', noms = [], nature }) {
  if (nature) return nature !== 'facture';
  if (estPaiementEnLigne(entete)) return true;
  // Un nom donné à la main : « CB Fournisseur.pdf », « Fact Fournisseur.pdf ».
  const bases = noms.map((x) => normaliser(x.split(/[\\/]/).at(-1)));
  if (bases.some((b) => /^(TICKET ?)?CB(?![A-Z0-9])/.test(b) || / EUR TICKET CB\b/.test(b))) return true;
  if (bases.some((b) => /^FACT(URES?)?(?![A-Z])/.test(b))) return false;
  if (SIGNES_FACTURE.test(entete)) return false;
  const n = normaliser(noms.join(' '));
  if (/FACTURE ET TICKET CB|\d{4}-\d{2}-\d{2} FACTURE\b/.test(n)) return false;
  if (/TICKET CB/.test(n)) return !/TICKET CB (ESPECES|CHEQUE)/.test(n);
  return entete.length < 900 && SIGNES_CARTE.filter((r) => r.test(entete)).length >= 3;
}

/** Fournisseur d'après le dossier, sinon d'après le nom écrit par Tickets CB, sinon d'après le nom du fichier. */
export function fournisseurDe({ relatif, nom }) {
  const dossier = fournisseurDuChemin(relatif);
  if (dossier) return dossier;
  const classe = selonNomClasse(nom);
  if (classe) return classe.fournisseur;
  // « Pro Facturettes 2026-12-08 Ticket CB CB Carburant Station Azur 50,00 EUR.pdf »
  const n = nom.normalize('NFC');
  if (!/\d{4}-\d{2}-\d{2} (Facture|Ticket CB|Dépôt)/.test(n)) return fournisseurDuNom(nom);
  return n.match(/\d{4}-\d{2}-\d{2} (?:Facture et ticket CB|Facture|Ticket CB) (?:CB|Sans contact|Apple Pay|Espèces|Chèque) (?:Courses|Carburant|Restaurant|Santé|Maison|Autre)?\s*(.*?)\s*(?:\d[\d ]*[.,]\d{2} EUR)?(?: ?\(\d+\))?\.pdf$/i)?.[1] || null;
}

const RE_LIGNE_ECHEANCE = new RegExp(`\\d{1,2}[/.-]\\d{1,2}[/.-]\\d{2,4}\\s+${MOTIF_MONTANT}\\s*(€|EUR)?$`, 'i');
/**
 * Échéancier : une date et un montant par ligne, au moins trois, espacées d'au moins trois semaines.
 * Une même page justifie alors plusieurs paiements, parfois de montants différents. Rend [] pour une facture ordinaire.
 */
function echeancesLues(lignes, lire) {
  if (!/ECHEANCIER|CALENDRIER|(DATES?|TABLEAU) D(E |ES |.)?(PRELEVEMENT|ECHEANCE)|PROCHAIN(E?S) (PRELEVEMENT|ECHEANCE)/.test(normaliser(lignes.join(' ')))) return [];
  const lues = (retenues) => {
    const parDate = new Map();
    for (const l of retenues) {
      const dates = datesDansTexte(l), m = lire(l);
      // Hors taxes, taxes puis TTC : le prélèvement est le plus grand.
      if (dates.length === 1 && m.length && !parDate.has(dates[0].date)) parDate.set(dates[0].date, Math.max(...m));
    }
    const out = [...parDate].map(([date, montant]) => ({ date, montant })).sort((a, b) => a.date.localeCompare(b.date));
    return out.length >= 3 && out.every((x, i) => !i || ecartJours(out[i - 1].date, x.date) >= 21) ? out : [];
  };
  const toutes = lues(lignes);
  // Une phrase (« À effet du 12 mars, votre cotisation est de… ») se mêle parfois au tableau : on ne garde que les lignes finies par une date et un montant.
  return toutes.length ? toutes : lues(lignes.filter((l) => RE_LIGNE_ECHEANCE.test(l)));
}

/** Jour de prélèvement écrit sur la facture : « sera prélevé sur votre compte au plus tard le 19/04/2025 ». Un seul jour, peu après la facture, sinon null. */
function prelevementLu(lignes, date) {
  const jours = new Set();
  lignes.forEach((l, i) => {
    const n = normaliser(l);
    if (!/\bSER(A|ONT) (\w+ )?PRELEVEE?S?\b|\b(DATE DE|DATE DU) PRELEVEMENT\b|\bPRELEVEE?S? (AU PLUS TARD )?LE\b|\bPRELEVEMENT (AUTOMATIQUE )?(PREVU )?(AU PLUS TARD )?LE\b/.test(n) || /MANDAT|SIGNE|DERNIER|PRECEDENT/.test(n)) return;
    // La phrase passe parfois à la ligne avant sa date.
    const debut = l.search(/pr[ée]l[èeé]v/i), apres = (t, de) => datesDansTexte(t).filter((d) => d.index > de);
    const [d] = [...apres(l, debut), ...(datesDansTexte(l).length || !lignes[i + 1] ? [] : datesDansTexte(lignes[i + 1]))];
    if (d) jours.add(d.date);
  });
  const [jour] = jours;
  return jours.size === 1 && (!date || (ecartJours(date, jour) >= -3 && ecartJours(date, jour) <= 62)) ? jour : null;
}

/**
 * doc : { relatif, nom }, texte : texte des pages (ou de l'OCR).
 * total : { montant, sur } ; montants : tous les montants lus ; echeances : [{ date, montant }] d'un échéancier ;
 * prelevement : jour de prélèvement écrit sur la facture, ou null.
 */
export function analyserFacture({ relatif, nom }, texte) {
  // Accents abîmés par certains logiciels de facturation : « Montant ‡ rÈgler : 12,00 Ä ».
  if (/‡|∞/.test(texte) && /È/.test(texte)) texte = texte.replace(/[‡ÈËÍÓÙ˚Á∞Ä]/g, (c) => ({ '‡': 'à', È: 'é', Ë: 'è', Í: 'ê', Ó: 'î', Ù: 'ô', '˚': 'û', Á: 'ç', '∞': '°', Ä: '€' })[c]);
  // Le capital social, imprimé en bas des factures, n'est jamais un montant à payer.
  const lignes = texte.replace(RE_CAPITAL, 'capital').split('\n').map((l) => l.trim()).filter(Boolean);
  const reMontant = new RegExp(`(?<![\\d.,/-])${MOTIF_MONTANT}(?![\\d%]|[.,/]\\d| ?%)`, 'g');
  const lire = (l) => (l.match(reMontant) || []).map(lireMontant).filter((m) => m > 0 && m <= MONTANT_MAX);
  const montants = [...new Set(lignes.flatMap(lire))];

  let total = null;
  // 1. Nom écrit par Tickets CB : « … 50,00 EUR.pdf »
  const dansNom = nom.normalize('NFC').match(new RegExp(`(${MOTIF_MONTANT}) ?(?:EUR|€)`, 'i'));
  if (dansNom) total = { montant: lireMontant(dansNom[1]), sur: true };
  // 1 bis. Bandeau que Tickets CB imprime en haut de ses PDF : « 10/01/2026 CB 50,00 EUR »
  const bandeau = lignes.slice(0, 2).map((l) => l.match(new RegExp(`^\\d{2}/\\d{2}/\\d{4} .*?(${MOTIF_MONTANT}) EUR$`))).find(Boolean);
  if (!total && bandeau) total = { montant: lireMontant(bandeau[1]), sur: true };
  // 2. Mots-clés du document, du plus parlant au moins parlant ; le montant peut être sur l'une des 2 lignes suivantes.
  for (const cle of TOTAUX) {
    if (total) break;
    const trouves = [];
    lignes.forEach((l, i) => {
      const n = normaliser(l);
      if (!cle.test(n)) return;
      let m = lire(l);
      for (let k = 1; !m.length && k <= 2 && i + k < lignes.length; k++) m = lire(lignes[i + k]);
      if (m.length) trouves.push(Math.max(...m));
    });
    if (trouves.length) total = { montant: Math.max(...trouves), sur: false };
  }
  if (!total && montants.length) total = { montant: Math.max(...montants), sur: false, devine: true };

  // Dans « 2026-01-31_Scan.pdf », la date est celle du scan : une date de facture écrite dans le document passe avant.
  const dateNom = datesDansTexte(nom.replace(/_/g, '-'))[0]?.date ?? null;
  const nomTickets = /\d{4}-\d{2}-\d{2} (Facture|Ticket CB|Dépôt)/.test(nom.normalize('NFC'));
  const candidates = [];
  lignes.forEach((l, i) => {
    const n = normaliser(l), avant = i ? normaliser(lignes[i - 1]) : '';
    for (const d of datesDansTexte(l)) {
      let p = 1;
      if (DATES_CLES.test(n)) p = 3; else if (DATES_CLES.test(avant) && !DATES_NON.test(avant)) p = 2;
      if (/FACTURE/.test(n) && p === 3) p = 4;
      if (DATES_NON.test(n)) p = 0;
      candidates.push({ d: d.date, p, i });
    }
  });
  candidates.sort((x, y) => y.p - x.p || x.i - y.i);
  const lue = candidates[0];
  let date = nomTickets && dateNom ? dateNom : lue?.p >= 3 ? lue.d : dateNom ?? lue?.d ?? null;

  const fournisseur = fournisseurDe({ relatif, nom });
  if (selonNomClasse(nom)) ({ date, total } = selonNomClasse(nom));
  const { carte, faibles: cartesFaibles } = lireCarte(texte);
  const echeances = echeancesLues(lignes, lire);
  return { carte, cartesFaibles, total, montants, echeances, prelevement: echeances.length ? null : prelevementLu(lignes, date), date, fournisseur, entete: normaliser(lignes.slice(0, 40).join(' ')).slice(0, 2500), vide: normaliser(texte).length < 25 || illisible(texte) || (!montants.length && texte.length < 400) };
}
