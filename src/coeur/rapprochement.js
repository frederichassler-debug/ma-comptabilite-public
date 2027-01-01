// Rapprochement : une ligne bancaire, une pièce, un seul statut.
import { normaliser, ecartJours, faireDate, euros, dateFr } from './texte.js';

export const STATUTS = {
  justifie: 'Justifié', verifier: 'À vérifier', manquant: 'Sans justificatif',
  perdu: 'Ticket perdu', aucun: 'Pas de facture attendue',
};

/** Règles de départ : ce qui n'a jamais de facture. Modifiables dans le programme. */
export const REGLES_DEPART = [
  { mots: 'URSSAF', raison: 'Cotisation' },
  { mots: 'CARMF', raison: 'Cotisation' },
  { mots: 'DGFIP', raison: 'Impôt' },
  { mots: 'DIRECTION GENERALE DES FINANCES', raison: 'Impôt' },
  // Le même nom, coupé par la banque.
  { mots: 'DIRECTION GENERALE DES FINA', raison: 'Impôt' },
  { mots: 'TRESOR PUBLIC', raison: 'Impôt' },
  { mots: 'IMPOT', raison: 'Impôt' },
  { mots: 'COTIS CARTE', raison: 'Frais bancaires' },
  { mots: 'COTISATION CARTE', raison: 'Frais bancaires' },
  { mots: 'FRAIS BANCAIRES', raison: 'Frais bancaires' },
  { mots: 'FRAIS TENUE', raison: 'Frais bancaires' },
  { mots: 'TENUE DE COMPTE', raison: 'Frais bancaires' },
  { mots: 'COMMISSIONS', raison: 'Frais bancaires' },
  { mots: 'COMMISSION', raison: 'Frais bancaires' },
  { mots: 'INTERETS DEBITEURS', raison: 'Frais bancaires' },
  { mots: 'FRAIS RMP', raison: 'Frais bancaires' },
  { mots: 'COTISATION FORFAIT', raison: 'Frais bancaires' },
  { mots: 'COMM INTERVENTION', raison: 'Frais bancaires' },
  { mots: 'FRAIS MAJ DOSSIER', raison: 'Frais bancaires' },
  { mots: 'DROIT DE GARDE', raison: 'Frais bancaires' },
  { mots: 'RETRAIT DAB', raison: 'Retrait' },
  { mots: 'VIR SEPA SCI', raison: 'Loyer versé à la SCI' },
  { mots: 'SPIRICA', raison: 'Placement' },
];

const VIDES = new Set('PRLV PRELEVEMENT PRELEVEMENTS SEPA CB CARTE CARTES FACT FACTURE FACTURES VIR VIREMENT INST INSTANTANE PAIEMENT PAIEMENTS PAR ACHAT ACHATS EUR EURO EUROS FR FRA FRANCE DU DE DES LE LA LES EN ET AU AUX CHEQUE CHQ REF MDT ECH EMIS RECU RECURRENT FAVEUR MOTIF NUM ID SAS SARL SA SASU EURL STE SOCIETE CIE AVENUE RUE WWW COM HTTP HTTPS NET SERVICE SERVICES CLIENT CLIENTS PRO DOCTEUR DR MONSIEUR MADAME PARIS CEDEX SANS CONTACT INTERNET VOTRE NOTRE DONNEUR ORDRE'.split(' '));

export function motsUtiles(s) {
  return normaliser(s).replace(/[^A-Z0-9 ]/g, ' ').split(' ').filter((m) => m.length >= 3 && !VIDES.has(m) && !/^X+\d*$/.test(m) && !/\d{3,}|^\d+$/.test(m));
}
/** Clé stable d'un libellé (« PRLV SEPA ORANGE SA 4521 » → « ORANGE »), pour retenir vos réponses. */
export function cleLibelle(libelle) {
  const mots = [...new Set(motsUtiles(libelle))].slice(0, 2);
  // Un nom fait de lettres seules (« CB I A M ») sert de clé tel quel.
  return (mots.length ? mots : normaliser(libelle).split(' ').filter((m) => /^[A-Z]+$/.test(m) && !VIDES.has(m))).join(' ');
}

/** Texte prêt pour chercher des mots entiers. */
const enMots = (texte) => ` ${normaliser(texte).replace(/[^A-Z0-9 ]/g, ' ').replace(/ +/g, ' ')} `;
const contientMots = (texte, mots) => enMots(texte).includes(` ${normaliser(mots)} `);

export function regleApplicable(op, regles) { return regles.find((r) => r.actif !== false && contientMots(op.libelle, r.mots)) ?? null; }

/** Un dépôt d'espèces sur votre compte : on attend son bordereau. */
export function estVersementEspeces(op) {
  const n = normaliser(op.libelle);
  return op.montant > 0 && !/\bVIR/.test(n) && /\bESPECES?\b|\bBILLETS?\b|\bVERS(EMENT|T)? (GAB|DAB|AUTOMATE|ESP)\b/.test(n);
}

export function estCarte(libelle) { return /\b(CB|CARTE)\b/.test(normaliser(libelle)) && !/COTIS/.test(normaliser(libelle)); }

/** Achat par carte : écrit dans le libellé, ou ligne dépliée d'un débit de carte différé, dont le libellé ne dit rien. */
const parCarte = (op) => op.debitCarte != null || estCarte(op.libelle);

/** Jour à montrer : celui de l'achat pour une carte à débit différé, comme sur le ticket, et non celui du débit groupé. */
export const jourOperation = (op) => (op.debitCarte != null && op.dateAchat ? op.dateAchat : op.date);

export const MODES = { carte: 'Carte bleue', prelevement: 'Prélèvement', virement: 'Virement', cheque: 'Chèque', especes: 'Espèces', encaissement: 'Encaissement par carte', frais: 'Frais bancaires', autre: 'Autre' };
/** Mode de paiement d'une opération, d'après le libellé de la banque. */
export function modePaiement(op) {
  const n = normaliser(op.libelle);
  if (op.montant > 0 && /\bREM(ISES?|\.)? (DE )?(CB|CARTES?)\b/.test(n)) return 'encaissement';
  if (op.debitCarte != null) return 'carte';
  if (/\b(COTIS\w*|FRAIS|COMMISSIONS?|AGIOS?|INTERETS)\b/.test(n) && !/\b(PRLV|PRELEVEMENT|VIR|VIREMENT|FACT)\b/.test(n)) return 'frais';
  if (/\b(RETRAITS?|ESPECES?|BILLETS?|GAB|DAB)\b/.test(n)) return 'especes';
  if (estCarte(op.libelle)) return 'carte';
  if (/\b(PRLV|PRELEVEMENTS?|PRELVT)\b/.test(n)) return 'prelevement';
  if (/\b(VIR|VIRT|VIREMENTS?)\b/.test(n)) return 'virement';
  if (/\b(CHEQUES?|CHQ)\b/.test(n)) return 'cheque';
  return 'autre';
}

/** Jour réel de l'achat, souvent écrit dans le libellé (« FACT 281226 », « DU 281226 »). */
export function dateAchat(op) {
  const m = normaliser(op.libelle).match(/(?:FACT|DU|LE)\s?(\d{2})\/?(\d{2})\/?(\d{2})(?!\d)/);
  const d = m ? faireDate(m[3], m[2], m[1]) : null;
  if (d && ecartJours(d, op.date) >= 0 && ecartJours(d, op.date) <= 45) return d;
  return op.dateAchat ?? op.date;
}

/** Virements entre vos comptes suivis : même montant, sens contraire, à 5 jours près. */
export function virementsInternes(operations) {
  const vus = new Map();
  const vir = operations.filter((o) => /\bVIR(EMENT)?S?\b/.test(normaliser(o.libelle)));
  for (const s of vir.filter((o) => o.montant < 0)) {
    const e = vir.filter((o) => o.montant === -s.montant && o.compte !== s.compte && !vus.has(o.id) && Math.abs(ecartJours(s.date, o.date)) <= 5)
      .sort((a, b) => Math.abs(ecartJours(s.date, a.date)) - Math.abs(ecartJours(s.date, b.date)))[0];
    if (e) { vus.set(s.id, e.id); vus.set(e.id, s.id); }
  }
  return vus;
}

// « M », « MR », « M OU MME », « DOCTEUR »… puis le prénom et le nom, que la banque coupe parfois (« DUP » pour « DUPONT »).
const RE_PERSONNE = / (?:M|MR|MME|MONSIEUR|MADAME|DR|DOCTEUR)(?: OU (?:M|MR|MME))? ([A-Z]{2,}) ([A-Z]{3,})(?= )/;
function personne(libelle) {
  const m = /\bVIR(EMENT)?S?\b/.test(normaliser(libelle)) && enMots(libelle).match(RE_PERSONNE);
  return m ? { prenom: m[1], nom: m[2] } : null;
}
const memePersonne = (a, b) => a.prenom === b.prenom && (a.nom.startsWith(b.nom) || b.nom.startsWith(a.nom));

/**
 * Votre nom, tel que la banque l'écrit ; il n'est ainsi écrit nulle part dans le programme.
 * C'est le nom que portent les deux côtés d'un virement entre vos comptes suivis, ou celui
 * qui revient le plus, au moins trois fois dans chaque sens : vous seul vous versez et vous reprenez de l'argent.
 */
export function titulaires(operations, internes = virementsInternes(operations)) {
  const parId = new Map(operations.map((o) => [o.id, o])), noms = [];
  for (const [id, autre] of internes) {
    const a = personne(parId.get(id).libelle), b = personne(parId.get(autre).libelle);
    if (a && b && memePersonne(a, b) && !noms.some((n) => n.prenom === a.prenom && n.nom === a.nom)) noms.push(a);
  }
  const vus = [];
  for (const o of operations) {
    const p = personne(o.libelle);
    if (!p) continue;
    const v = vus.find((x) => memePersonne(x, p)) ?? (vus.push({ ...p, recus: 0, emis: 0 }), vus.at(-1));
    if (o.montant > 0) v.recus++; else v.emis++;
  }
  const [premier] = vus.filter((v) => v.recus >= 3 && v.emis >= 3).sort((a, b) => b.recus + b.emis - a.recus - a.emis);
  if (premier && !noms.some((n) => memePersonne(n, premier))) noms.push({ prenom: premier.prenom, nom: premier.nom });
  return noms;
}

const numeroJour = (d) => Math.round(Date.parse(d) / 86400000);
// Ce qui sert à comparer est préparé une seule fois par dépense et par pièce : il y a des centaines de milliers de couples.
function preparerOperation(op, alias) {
  const carte = parCarte(op), mots = [...new Set(motsUtiles(op.libelle))];
  return { op, du: -op.montant, carte, jour: numeroJour(carte ? dateAchat(op) : op.date), mots: new Set(mots), longs: mots.filter((m) => m.length >= 5), appris: alias[cleLibelle(op.libelle)] };
}
function preparerPiece(doc) {
  let entete = null;
  return { doc, jour: doc.date ? numeroJour(doc.date) : null, dossier: doc.fournisseur ? motsUtiles(doc.fournisseur) : [], fournisseur: doc.fournisseur && normaliser(doc.fournisseur), entete: () => (entete ??= enMots(doc.entete)) };
}

/** Compare une dépense et une pièce. Rend null si rien ne les relie. */
export function comparer(op, doc, alias = {}) { return comparerPrets(preparerOperation(op, alias), preparerPiece(doc)); }

export function memeFournisseur(a, b) { return !!a && !!b && fournisseurReconnu(preparerOperation({ libelle: a, montant: 0, date: '2000-01-01' }, {}), preparerPiece({ fournisseur: b, entete: '' })); }
function fournisseurReconnu({ mots, longs, appris }, { dossier, fournisseur, entete }) {
  return (fournisseur && appris?.has(fournisseur))
    || dossier.some((m) => mots.has(m) || (m.length >= 5 && longs.some((l) => l.startsWith(m) || m.startsWith(l))))
    || longs.some((m) => entete().includes(` ${m} `));
}
/** Au restaurant, la carte est souvent débitée un peu plus que l'addition : jusqu'à 20 % de plus. */
export const pourboireProbable = (total, du) => du > total && du - total <= total * 0.2;
/** Achat en ligne : personne n'y laisse de pourboire. Le libellé de la banque le dit, ou la facture parle de livraison et de commande. */
export const achatEnLigne = (op, doc) => /\bPAYMENTS?\b|PAYPAL|MARKETPLACE|\bINTERNET\b|\bWEB\b|\bWWW\b|\b(COM|FR)$/.test(normaliser(op.libelle))
  || /ADRESSE DE (LIVRAISON|FACTURATION)|(NUMERO|DATE) DE (LA )?COMMANDE|FRAIS (DE PORT|DE LIVRAISON|D.?EXPEDITION)|EXPEDIE/.test(normaliser(doc.entete ?? ''));
const montantsDifferents = (total, du, op, doc) => `La pièce dit ${euros(total)}, la banque ${euros(du)}.${op && pourboireProbable(total, du) && !achatEnLigne(op, doc) ? ` Pourboire probable de ${euros(du - total)}.` : ''}`;

/** Un seul chiffre faux, oublié, ajouté, ou deux voisins inversés : 12,50 lu 72,50, 125,00 ou 21,50. */
export function chiffreMalLu(a, b) {
  let [x, y] = [String(a), String(b)];
  if (x === y || Math.min(x.length, y.length) < 3) return false;
  if (x.length > y.length) [x, y] = [y, x];
  if (y.length - x.length > 1) return false;
  if (y.length > x.length) return [...y].some((_, i) => y.slice(0, i) + y.slice(i + 1) === x);
  const faux = [...x].map((c, i) => (c === y[i] ? -1 : i)).filter((i) => i >= 0);
  return faux.length === 1 || (faux.length === 2 && faux[1] === faux[0] + 1 && x[faux[0]] === y[faux[1]] && x[faux[1]] === y[faux[0]]);
}

/**
 * Tickets restés seuls dont le montant inscrit est sans doute faux : un achat par carte du même jour, à un jour près,
 * chez le même commerçant ou à un chiffre près. Rien n'est proposé s'il y a deux possibilités.
 */
function montantsMalLus(depenses, pieces, rejete) {
  const liens = [], parJour = new Map();
  for (const d of depenses) if (d.carte) parJour.set(d.jour, [...(parJour.get(d.jour) ?? []), d]);
  for (const p of pieces) {
    const { doc } = p;
    if (!doc.total?.sur || doc.corrige || !doc.date) continue;
    const proches = [-1, 0, 1].flatMap((n) => parJour.get(p.jour + n) ?? []).filter((d) => !rejete(d.op, doc));
    const memes = proches.filter((d) => fournisseurReconnu(d, p));
    for (const d of memes.length ? memes : proches.filter((x) => chiffreMalLu(doc.total.montant, x.du))) liens.push({ d, doc });
  }
  const nb = new Map();
  for (const l of liens) for (const x of [l.d, l.doc]) nb.set(x, (nb.get(x) ?? 0) + 1);
  return liens.filter((l) => nb.get(l.d) === 1 && nb.get(l.doc) === 1);
}

/** L'échéance d'un échéancier que cette dépense a payée : même montant, le jour prévu ou après. Les premières de l'année passent parfois avec trois semaines de retard. */
export function echeanceDe(op, doc) {
  const proches = (doc?.echeances ?? []).filter((x) => x.montant === -op.montant && ecartJours(x.date, op.date) >= -3 && ecartJours(x.date, op.date) <= 25);
  return proches.sort((a, b) => Math.abs(ecartJours(a.date, op.date)) - Math.abs(ecartJours(b.date, op.date)))[0] ?? null;
}

function comparerPrets(depense, piece) {
  const { du, carte } = depense, { doc } = piece;
  if (doc.echeances?.length) {
    const e = echeanceDe(depense.op, doc);
    if (e) {
      const reconnu = fournisseurReconnu(depense, piece), retard = ecartJours(e.date, depense.op.date), prevu = `Échéancier, prélèvement prévu le ${dateFr(e.date)}.`;
      if (retard > 10) return reconnu ? { statut: 'verifier', raison: `${prevu} Il est passé ${retard} jours plus tard.`, score: 200 - retard, exact: true, echeance: e.date } : null;
      // La facture du mois, si elle existe, passe devant l'échéancier.
      return { statut: reconnu ? 'justifie' : 'verifier', raison: reconnu ? prevu : `${prevu} Le fournisseur n’est pas reconnu.`, score: (reconnu ? 1300 : 200) - Math.abs(ecartJours(e.date, depense.op.date)), exact: true, echeance: e.date };
    }
    // Hors des dates prévues, seul le total d'une facture payée en une fois peut encore correspondre.
    if (doc.total?.montant !== du || doc.echeances.some((x) => x.montant === du)) return null;
  }
  // Le montant d'abord : sans montant égal ou proche, rien ne peut relier les deux.
  const total = doc.total?.montant;
  const exact = total === du, present = exact || doc.montants.includes(du);
  const ecart = total != null ? Math.abs(total - du) : Infinity;
  const voisin = ecart > 0 && ecart <= Math.max(200, du * 0.03), pourboire = carte && total != null && pourboireProbable(total, du);
  if (!present && !voisin && !pourboire) return null;
  // La facture dit quel jour elle sera prélevée : c'est ce prélèvement-là, et pas celui d'un autre mois.
  const prevu = !carte && doc.prelevement ? ecartJours(doc.prelevement, depense.op.date) : null;
  if (prevu !== null && Math.abs(prevu) > 10) return null;
  const jours = piece.jour !== null ? depense.jour - piece.jour : null; // positif : la pièce précède le paiement
  const proche = voisin || (pourboire && jours !== null && Math.abs(jours) <= 1);
  if (!present && !proche) return null;

  const bonne = prevu !== null || jours !== null && (carte ? Math.abs(jours) <= 4 : jours >= -5 && jours <= 31);
  const memeFournisseur = fournisseurReconnu(depense, piece);
  // Une facture prélevée n'est pas payée par carte chez un autre commerçant.
  if (carte && doc.prelevement && !memeFournisseur) return null;
  // Une facture (eau, amende, cantine…) se règle parfois en ligne, par carte, plusieurs semaines après sa date.
  const regleePlusTard = carte && exact && memeFournisseur && !doc.ticketCarte && jours > 12 && jours <= 62;
  // En ligne, la facture est parfois datée de l'envoi, plusieurs semaines après la commande payée.
  const factureePlusTard = carte && exact && memeFournisseur && !doc.ticketCarte && jours < -12 && jours >= -31 && /DATE DE (LA )?COMMANDE/.test(normaliser(doc.entete ?? ''));
  const possible = prevu !== null || jours === null || regleePlusTard || factureePlusTard || (carte ? Math.abs(jours) <= 12 : jours >= -12 && jours <= 62);
  if (!possible) return null;

  const gap = prevu !== null ? Math.abs(prevu) : jours === null ? 40 : Math.abs(jours);

  let statut = null, raison = null;
  if (present && memeFournisseur && bonne && (exact ? !doc.total.devine : false)) statut = 'justifie';
  else if (exact && doc.total.sur && carte && bonne) statut = 'justifie';
  else if (present && memeFournisseur) { statut = 'verifier'; raison = !doc.date ? 'La date de la pièce est illisible.' : !bonne ? 'Les dates sont éloignées.' : 'Le total de la pièce est incertain.'; }
  else if (present && bonne && (exact || du >= 1000)) { statut = 'verifier'; raison = 'Le nom écrit à la banque n’est pas celui de la pièce.'; }
  else if (memeFournisseur && bonne && proche) { statut = 'verifier'; raison = montantsDifferents(total, du, carte && depense.op, doc); }
  if (!statut) return null;
  const score = (statut === 'justifie' ? 1000 : 0) + (exact ? 300 : present ? 200 : 0) + (memeFournisseur ? 150 : 0) + (bonne ? 100 : 0) - gap;
  return { statut, raison, score, exact };
}

/**
 * Deux factures du même fournisseur payées ensemble : aucune ne fait le montant, leur somme si.
 * Rien n'est proposé s'il y a deux possibilités, ou si une des factures pourrait aller avec deux paiements.
 */
function facturesReunies(depenses, pieces, rejete) {
  const liens = [];
  for (const d of depenses) {
    const proches = pieces.filter((p) => {
      const jours = p.jour === null ? null : d.jour - p.jour, { doc } = p;
      return jours !== null && (d.carte ? Math.abs(jours) <= 12 : jours >= -5 && jours <= 45) && doc.total && !doc.total.devine && doc.total.montant < d.du && !doc.ticketCarte && !doc.echeances?.length && !rejete(d.op, doc) && fournisseurReconnu(d, p);
    });
    const paires = proches.flatMap((a, i) => proches.slice(i + 1).filter((b) => a.doc.total.montant + b.doc.total.montant === d.du && Math.abs(a.jour - b.jour) <= 15).map((b) => [a.doc, b.doc]));
    if (paires.length === 1) liens.push({ d, docs: paires[0].sort((a, b) => b.total.montant - a.total.montant) });
  }
  const nb = new Map();
  for (const l of liens) for (const x of l.docs) nb.set(x, (nb.get(x) ?? 0) + 1);
  return liens.filter((l) => l.docs.every((x) => nb.get(x) === 1));
}

/**
 * operations : lignes bancaires ; docs : pièces analysées ; decisions : vos réponses, par opération.
 * refus : { 'ticket|facture': true }, les pièces que vous avez séparées parce que ce sont deux achats différents.
 * jointes : { pièce: opération }, les factures que vous avez ajoutées à un paiement en plus de sa pièce.
 * Rend une Map id → { statut, doc, raison, parVous, ticket, ticketSeul, jointes }.
 * Une dépense peut avoir deux pièces : la facture (doc) et le ticket de carte du même achat (ticket).
 * ticketSeul : elle n'a que son ticket de carte, sans la facture.
 */
export function rapprocher(operations, docs, { decisions = {}, regles = REGLES_DEPART, alias = {}, refus = {}, jointes = {} } = {}) {
  // Un échéancier sert à plusieurs dépenses : ce sont ses échéances qui sont prises, une par une.
  const res = new Map(), pris = new Set(), echeancesPrises = new Set(), parId = new Map(docs.map((d) => [d.id, d]));
  const internes = virementsInternes(operations), vous = titulaires(operations, internes);
  const versVous = (op) => { const p = personne(op.libelle); return !!p && vous.some((v) => memePersonne(v, p)); };
  const reste = [], depots = [], choisies = [];
  // Une facture jointe ne justifie rien d'autre. Choisie ailleurs comme pièce, elle n'est plus jointe.
  const connues = new Set(operations.map((o) => o.id)), principales = new Set(Object.values(decisions).filter((d) => d?.choix === 'piece').map((d) => d.doc)), ajoutees = new Map();
  for (const [doc, op] of Object.entries(jointes)) {
    if (!parId.has(doc) || !connues.has(op) || principales.has(doc)) continue;
    ajoutees.set(op, [...(ajoutees.get(op) ?? []), doc]);
    pris.add(doc);
  }
  for (const op of operations) {
    const dec = decisions[op.id];
    if (dec?.choix === 'piece') {
      const echeance = echeanceDe(op, parId.get(dec.doc));
      if (echeance) echeancesPrises.add(`${dec.doc}|${echeance.date}`);
      else if (!parId.get(dec.doc)?.echeances?.length) pris.add(dec.doc);
      res.set(op.id, { statut: 'justifie', doc: dec.doc, parVous: true, introuvable: !parId.has(dec.doc), ...(dec.pourboire ? { raison: `Dont pourboire de ${euros(dec.pourboire)}, confirmé par vous.` } : {}) });
      if (op.montant < 0 && parId.has(dec.doc)) choisies.push(op);
    } else if (dec?.choix === 'perdu') res.set(op.id, { statut: 'perdu', parVous: true });
    else if (dec?.choix === 'aucun') res.set(op.id, { statut: 'aucun', raison: dec.raison || 'Votre choix', parVous: true });
    else if (estVersementEspeces(op)) depots.push(op);
    else if (op.montant > 0) res.set(op.id, { statut: 'aucun', raison: internes.has(op.id) ? 'Virement interne' : versVous(op) ? 'Virement de vos comptes' : 'Recette' });
    else if (dec?.choix !== 'attendue' && internes.has(op.id)) res.set(op.id, { statut: 'aucun', raison: 'Virement interne' });
    else if (dec?.choix !== 'attendue' && versVous(op)) res.set(op.id, { statut: 'aucun', raison: 'Virement vers vos comptes' });
    else {
      const regle = dec?.choix === 'attendue' ? null : regleApplicable(op, regles);
      if (regle) res.set(op.id, { statut: 'aucun', raison: regle.raison, regle: regle.mots });
      else reste.push(op);
    }
  }
  // Un ticket de carte et une facture du même montant vont ensemble ; la facture passe devant.
  const completer = (s, { op, doc, statut, raison, exact }) => {
    const enPlace = parId.get(s.doc), pourboire = decisions[op.id]?.pourboire;
    // Pourboire déjà confirmé : la facture porte l'addition, le ticket ce qui a été payé.
    const addition = !!pourboire && !doc.ticketCarte && doc.total?.montant === -op.montant - pourboire;
    const lies = enPlace && (enPlace.factureLiee === doc.id || doc.factureLiee === enPlace.id);
    if (s.ticket || !(exact || addition || lies) || !enPlace || !!enPlace.ticketCarte === !!doc.ticketCarte) return false;
    if (refus[doc.ticketCarte ? `${doc.id}|${s.doc}` : `${s.doc}|${doc.id}`]) return false;
    if (doc.ticketCarte) { s.ticket = doc.id; return true; }
    // Une facture dont le programme n'est pas sûr ne défait pas votre réponse.
    if (s.parVous && statut !== 'justifie' && !addition && !lies) return false;
    Object.assign(s, { statut: s.parVous || (lies && s.statut === 'justifie') ? 'justifie' : statut, doc: doc.id, ticket: s.doc, raison: s.parVous || lies ? s.raison : raison && `${raison} Est-ce la facture de ce paiement ?` });
    return true;
  };
  const paires = [];
  // Un bordereau de dépôt ne justifie qu'un versement d'espèces : même montant, crédité dans les jours qui suivent.
  const bordereaux = docs.filter((d) => d.depot && !pris.has(d.id) && d.total);
  for (const op of depots) {
    const proches = bordereaux.filter((d) => d.total.montant === op.montant && !pris.has(d.id) && !(decisions[op.id]?.rejets ?? []).includes(d.id))
      .map((d) => ({ d, jours: d.date ? ecartJours(d.date, op.date) : null })).filter((x) => x.jours === null || (x.jours >= -2 && x.jours <= 15)).sort((a, b) => (a.jours ?? 99) - (b.jours ?? 99));
    if (!proches.length) { res.set(op.id, { statut: 'manquant', raison: 'Bordereau de dépôt attendu' }); continue; }
    const { d, jours } = proches[0];
    pris.add(d.id);
    res.set(op.id, jours === null ? { statut: 'verifier', doc: d.id, raison: 'La date du bordereau est illisible.' } : { statut: 'justifie', doc: d.id });
  }
  const pieces = docs.filter((d) => !pris.has(d.id) && !d.depot).map(preparerPiece);
  for (const op of [...reste, ...choisies]) {
    const depense = preparerOperation(op, alias), rejets = decisions[op.id]?.rejets ?? [];
    for (const piece of pieces) {
      const c = comparerPrets(depense, piece);
      if (c && !rejets.includes(piece.doc.id)) paires.push({ op, doc: piece.doc, ...c });
    }
  }
  paires.sort((a, b) => b.score - a.score || a.op.date.localeCompare(b.op.date) || (a.op.id < b.op.id ? -1 : 1));
  for (const p of paires) {
    const cle = p.echeance && `${p.doc.id}|${p.echeance}`;
    if (cle ? echeancesPrises.has(cle) : pris.has(p.doc.id)) continue;
    const s = res.get(p.op.id);
    if (!s) res.set(p.op.id, { statut: p.statut, doc: p.doc.id, raison: p.raison });
    else if (!completer(s, p)) continue;
    if (cle) echeancesPrises.add(cle); else pris.add(p.doc.id);
  }
  // La facture que vous avez reliée suit son ticket, même quand sa date ou son montant ne disent rien.
  for (const s of res.values()) {
    const f = parId.get(s.doc)?.factureLiee;
    if (f && !s.ticket && parId.has(f) && !pris.has(f)) { pris.add(f); Object.assign(s, { doc: f, ticket: s.doc }); }
  }
  for (const s of res.values()) if (s.doc && parId.get(s.doc)?.ticketCarte && !parId.get(s.doc).ticketSuffit) s.ticketSeul = true;
  const seules = reste.filter((op) => !res.has(op.id)).map((op) => preparerOperation(op, alias));
  for (const { d, doc } of montantsMalLus(seules, pieces.filter((p) => !pris.has(p.doc.id)), (op, doc) => (decisions[op.id]?.rejets ?? []).includes(doc.id))) {
    res.set(d.op.id, { statut: 'verifier', doc: doc.id, raison: montantsDifferents(doc.total.montant, d.du, d.op, doc), malLu: true });
  }
  const proposees = new Set([...res.values()].map((s) => s.doc)), refusee = (op, doc) => (decisions[op.id]?.rejets ?? []).includes(doc.id);
  for (const { d, docs: [a, b] } of facturesReunies(seules.filter((d) => !res.has(d.op.id)), pieces.filter((p) => !pris.has(p.doc.id) && !proposees.has(p.doc.id)), refusee)) {
    res.set(d.op.id, { statut: 'verifier', doc: a.id, raison: `Deux factures payées ensemble : ${euros(a.total.montant)} et ${euros(b.total.montant)}.` });
  }
  for (const op of reste) if (!res.has(op.id)) res.set(op.id, { statut: 'manquant' });
  for (const [op, docs] of ajoutees) res.get(op).jointes = docs;
  return res;
}

/** Toutes les pièces d'une dépense : la principale, son ticket de carte et les factures jointes. */
export const piecesDe = (s) => [s.doc, s.ticket, ...(s.jointes ?? [])].filter(Boolean);

/**
 * Tickets de carte sans aucun paiement, alors que des achats par carte plus récents sont déjà sur vos relevés :
 * le montant ou la date inscrits sont peut-être faux.
 */
export function ticketsAControler(docs, statuts, operations) {
  const pris = new Set([...statuts.values()].flatMap(piecesDe));
  const dernier = operations.filter((o) => o.montant < 0 && parCarte(o)).map(dateAchat).sort().at(-1);
  const deCarte = (d) => { const noms = normaliser([d.relatif, ...(d.copies ?? [])].join(' ')); return /TICKET CB/.test(noms) && !/TICKET CB (ESPECES|CHEQUE)/.test(noms); };
  return docs.filter((d) => dernier && !pris.has(d.id) && !d.depot && !d.corrige && d.date && d.total?.sur && deCarte(d) && ecartJours(d.date, dernier) >= 5);
}

/**
 * Tickets de carte dont la facture reste à retrouver : ceux qui justifient seuls une dépense, et ceux que
 * vous avez déclarés vous-même avant l'arrivée du relevé.
 */
export function ticketsSansFacture(docs, statuts, natures = {}) {
  const seuls = new Set(), pris = new Set();
  for (const s of statuts.values()) { if (s.ticketSeul) seuls.add(s.doc); for (const id of piecesDe(s)) pris.add(id); }
  const factures = docs.filter((d) => !d.ticketCarte && !d.depot && !pris.has(d.id) && d.total && d.date);
  const arrivee = (t) => t.total && t.date && factures.some((f) => f.total.montant === t.total.montant && Math.abs(ecartJours(f.date, t.date)) <= 31 && fournisseurReconnu(preparerOperation({ libelle: t.fournisseur ?? '', montant: 0, date: t.date }, {}), preparerPiece(f)));
  return docs.filter((d) => seuls.has(d.id) || (natures[d.id] === 'ticket' && !pris.has(d.id) && !docs.some((f) => f.id === d.factureLiee) && !arrivee(d)));
}

/**
 * Fournisseur de chaque opération, sous le nom de vos dossiers : « PRLV Imagine Editions » → « HelloDoc ».
 * Il vient de la pièce rattachée, sinon de vos réponses et des paiements semblables déjà justifiés, sinon du libellé.
 */
export function fournisseursDesOperations(operations, statuts, docs, alias = {}) {
  const parId = new Map(docs.map((d) => [d.id, d])), noms = new Map();
  for (const d of docs) if (d.fournisseur && !noms.has(normaliser(d.fournisseur))) noms.set(normaliser(d.fournisseur), d.fournisseur);
  const appris = new Map(), res = new Map();
  const cles = new Map(operations.map((o) => [o.id, cleLibelle(o.libelle)]));
  for (const [cle, set] of Object.entries(alias)) { const n = [...set].at(-1); if (noms.has(n)) appris.set(cle, noms.get(n)); }
  for (const o of operations) {
    const s = statuts.get(o.id), f = s?.statut === 'justifie' && parId.get(s.doc)?.fournisseur;
    if (!f) continue;
    const nom = noms.get(normaliser(f));
    res.set(o.id, nom);
    if (cles.get(o.id) && !appris.has(cles.get(o.id))) appris.set(cles.get(o.id), nom);
  }
  // Tous les mots du nom doivent être dans le libellé ; le nom le plus long l'emporte.
  const connus = [...noms.values()].map((nom) => ({ nom, mots: motsUtiles(nom) })).filter((x) => x.mots.length).sort((a, b) => b.mots.length - a.mots.length || b.nom.length - a.nom.length);
  for (const o of operations) {
    if (res.has(o.id) || o.montant > 0) continue;
    const mots = new Set(motsUtiles(o.libelle)), nom = appris.get(cles.get(o.id)) ?? connus.find((x) => x.mots.every((m) => mots.has(m)))?.nom;
    if (nom) res.set(o.id, nom);
  }
  return res;
}
