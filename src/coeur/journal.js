// Le journal : une suite d'événements, jamais modifiée ni effacée. L'état affiché se recalcule à partir d'elle.
// Chaque ordinateur écrit son propre journal ; ils pourront donc être réunis plus tard sans s'écraser.
import { normaliser, ecartJours, ajouterJours } from './texte.js';
import { REGLES_DEPART, cleLibelle, rapprocher } from './rapprochement.js';
import { memeNumero } from './releves.js';
import { activiteInitiale, appliquerActivite } from './activite.js';
import { fiscalInitial, appliquerFiscal } from './fiscal.js';
import { mailInitial, appliquerMail } from './mails.js';
import { impressionInitiale, appliquerImpression } from './impression.js';
import { proceduresInitiales, appliquerProcedure } from './procedures.js';

export const COMPTES = [
  { id: 'ce-pro', nom: 'Caisse d’Épargne Pro', court: 'Caisse d’Épargne', role: 'compte principal', rythme: 'decade' },
  { id: 'bnp-pro', nom: 'BNP Pro', court: 'BNP', role: 'paiements par carte', rythme: 'mois' },
  { id: 'excedent-pro', nom: 'Compte excédent professionnel', court: 'Compte excédent', role: 'réserve', rythme: 'aucun' },
];

export function etatInitial() {
  return {
    reglages: { racine: null, debutSuivi: '2026-01-01', rythmes: {} },
    numeros: {}, releves: [], operations: [], decisions: {}, regles: REGLES_DEPART.map((r) => ({ ...r })),
    reports: {}, recus: {}, alias: {}, classements: [], deplacements: [], laissees: {}, corrections: {}, natures: {}, liens: {}, refus: {}, jointes: {}, cartes: {}, cote: {},
    activite: activiteInitiale(), fiscal: fiscalInitial(), mail: mailInitial(), impression: impressionInitiale(), procedures: proceduresInitiales(),
  };
}

/** Remet les événements dans l'ordre et sans doublon, d'où qu'ils viennent. */
export function trier(evenements) {
  const vus = new Set();
  return evenements.filter((e) => e?.id && !vus.has(e.id) && vus.add(e.id)).sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : a.id < b.id ? -1 : 1));
}

export function appliquer(e, ev) {
  if (ev.type?.startsWith('activite-')) { appliquerActivite(e.activite, ev); return e; }
  if (ev.type?.startsWith('fiscal-')) { appliquerFiscal(e.fiscal, ev); return e; }
  if (ev.type?.startsWith('mail-')) { appliquerMail(e.mail, ev); return e; }
  if (ev.type?.startsWith('impression-')) { appliquerImpression(e.impression, ev); return e; }
  if (ev.type?.startsWith('procedure-')) { appliquerProcedure(e.procedures, ev); return e; }
  switch (ev.type) {
    case 'reglage': Object.assign(e.reglages, ev.valeurs); break;
    case 'rythme': e.reglages.rythmes = { ...e.reglages.rythmes, [ev.compte]: ev.rythme }; break;
    case 'numero': e.numeros[ev.numero] = ev.compte; break;
    case 'releve': {
      if (e.releves.some((r) => r.id === ev.releve.id)) break;
      const nouvelles = operationsNouvelles(e, ev.compte, ev.releve);
      const { operations, ...fiche } = ev.releve;
      e.releves.push({ ...fiche, compte: ev.compte, lues: operations.length, ajoutees: nouvelles.length });
      const rang = {};
      for (const o of e.operations) if (o.compte === ev.compte) { const k = `${o.date}|${o.montant}`; rang[k] = (rang[k] || 0) + 1; }
      for (const o of nouvelles) {
        const k = `${o.date}|${o.montant}`; rang[k] = (rang[k] || 0) + 1;
        e.operations.push({ ...o, id: `${ev.compte}|${k}|${rang[k]}`, compte: ev.compte, releve: ev.releve.id, format: ev.releve.format });
      }
      break;
    }
    // Détail d'un débit de carte, lu après coup par une version plus récente : la ligne laisse la place à ses achats.
    case 'detail-carte': {
      const i = e.operations.findIndex((o) => o.id === ev.op && o.debitCarte == null);
      if (i < 0 || e.decisions[ev.op]?.choix || ev.achats.reduce((s, a) => s + a.montant, 0) !== e.operations[i].montant) break;
      const o = e.operations[i], nouvelles = [];
      for (const a of ev.achats) {
        const k = `${a.date}|${a.montant}`, rang = [...e.operations, ...nouvelles].filter((x) => x.compte === o.compte && `${x.date}|${x.montant}` === k).length + 1;
        nouvelles.push({ ...a, id: `${o.compte}|${k}|${rang}`, compte: o.compte, releve: o.releve, format: o.format });
      }
      e.operations.splice(i, 1, ...nouvelles);
      break;
    }
    case 'decision': {
      const d = { rejets: e.decisions[ev.op]?.rejets ?? [] };
      if (ev.choix === 'rejet') d.rejets = [...new Set([...d.rejets, ev.doc])];
      else if (ev.choix !== 'annuler') Object.assign(d, { choix: ev.choix, doc: ev.doc, raison: ev.raison, ...(ev.pourboire ? { pourboire: ev.pourboire } : {}), ...(ev.serie ? { serie: ev.serie } : {}) });
      e.decisions[ev.op] = d;
      if (ev.choix === 'piece' && ev.fournisseur && ev.libelle && cleLibelle(ev.libelle)) (e.alias[cleLibelle(ev.libelle)] ??= new Set()).add(normaliser(ev.fournisseur));
      break;
    }
    case 'regle': {
      const r = e.regles.find((x) => normaliser(x.mots) === normaliser(ev.mots));
      if (r) Object.assign(r, { actif: ev.actif !== false, raison: ev.raison ?? r.raison, serie: ev.serie });
      else e.regles.push({ mots: ev.mots, raison: ev.raison || 'Votre règle', actif: ev.actif !== false, serie: ev.serie });
      break;
    }
    case 'classement': {
      let c = e.classements.find((x) => x.lot === ev.lot);
      if (!c) e.classements.push(c = { lot: ev.lot, le: ev.t, annee: ev.annee, auto: !!ev.auto, actions: [] });
      c.actions.push(...ev.actions.map((a) => ({ ...a })));
      break;
    }
    // Suites d'un classement : 'annule' (tout est revenu comme avant) ou 'efface' (l'original vérifié n'est plus là).
    case 'classement-suite': {
      const faits = new Set(ev.vers);
      for (const a of e.classements.find((x) => x.lot === ev.lot)?.actions ?? []) if (faits.has(a.vers)) a.etat = ev.etat;
      break;
    }
    // Facture passée d'un dossier à l'autre (Pro, Perso, SCI), et son retour.
    case 'deplacement': e.deplacements.push({ lot: ev.lot, le: ev.t, vers: ev.vers, ops: ev.ops ?? [], actions: ev.actions }); break;
    case 'deplacement-annule': { const d = e.deplacements.find((x) => x.lot === ev.lot); if (d) d.annule = true; break; }
    case 'correction':
      if (ev.annule) delete e.corrections[ev.doc];
      else e.corrections[ev.doc] = { date: ev.date, fournisseur: ev.fournisseur, montant: ev.montant, ...(ev.nom ? { nom: true } : {}), ...(ev.op ? { op: ev.op } : {}) };
      break;
    // Ce que vous dites d'une pièce : 'ticket' (de carte), 'facture', ou 'suffit' (un ticket dont vous n'attendez pas la facture).
    case 'nature': if (ev.nature) e.natures[ev.doc] = ev.nature; else delete e.natures[ev.doc]; break;
    // Un ticket de carte et sa facture, reliés par vous : reponse true (ensemble), false (non), ou rien pour revenir en arrière.
    case 'lien':
      delete e.refus[`${ev.ticket}|${ev.facture}`];
      if (e.liens[ev.ticket] === ev.facture) delete e.liens[ev.ticket];
      if (ev.reponse) e.liens[ev.ticket] = ev.facture;
      else if (ev.reponse === false) e.refus[`${ev.ticket}|${ev.facture}`] = true;
      break;
    // Une facture de plus pour un paiement qui a déjà sa pièce : elle l'accompagne, sans compter dans le montant.
    case 'joindre':
      if (ev.actif !== false) e.jointes[ev.doc] = ev.op;
      else if (e.jointes[ev.doc] === ev.op) delete e.jointes[ev.doc];
      break;
    // À qui est cette carte bleue : un compte suivi, 'perso' ou 'ignorer'. Rien : le programme décide d'après les paiements.
    case 'carte': if (ev.a) e.cartes[ev.carte] = ev.a; else delete e.cartes[ev.carte]; break;
    // Ticket dont vous ne vous souvenez pas : il attend à part, sans rappel.
    case 'cote': if (ev.actif === false) delete e.cote[ev.doc]; else e.cote[ev.doc] = ev.t; break;
    case 'laisser': e.laissees[ev.doc] = ev.actif !== false; break;
    case 'report': e.reports[ev.compte] = ev.jusquau; break;
    case 'recu': e.recus[`${ev.compte}|${ev.fin}`] = true; break;
  }
  return e;
}

export function rejouer(evenements) { return trier(evenements).reduce(appliquer, etatInitial()); }

/**
 * Lignes d'un relevé qui ne sont pas encore connues.
 * Deux relevés PDF du même compte ne se recouvrent jamais : leurs lignes sont toutes nouvelles.
 * Un export (CSV, OFX) peut recouvrir ce qui existe : chaque ligne connue n'en absorbe qu'une.
 */
export function operationsNouvelles(e, compte, releve) {
  const libres = e.operations.filter((o) => o.compte === compte && !(o.format === 'pdf' && releve.format === 'pdf'));
  // Un export donne le débit de la carte en une ligne ; le relevé PDF l'a déjà donné achat par achat.
  const debitDeplie = (o) => releve.format !== 'pdf' && e.operations.some((x) => x.compte === compte && x.debitCarte === o.montant && Math.abs(ecartJours(x.date, o.date)) <= 3);
  const reste = [];
  const prendre = (test) => (o) => {
    const i = libres.findIndex((x) => x.montant === o.montant && test(x, o));
    if (i < 0) return true;
    libres.splice(i, 1);
    return false;
  };
  let l = releve.operations.filter((o) => !debitDeplie(o)).filter(prendre((x, o) => x.date === o.date && normaliser(x.libelle) === normaliser(o.libelle)));
  l = l.filter(prendre((x, o) => x.date === o.date));
  l = l.filter(prendre((x, o) => x.format !== releve.format && Math.abs(ecartJours(x.date, o.date)) <= 3));
  reste.push(...l);
  return reste;
}

/** Même relevé déjà importé sous un autre nom ? */
export function releveConnu(e, compte, r) {
  return e.releves.some((x) => x.compte === compte && x.format === 'pdf' && r.format === 'pdf' && x.fin === r.fin && x.soldeDebut === r.soldeDebut && x.soldeFin === r.soldeFin);
}

/**
 * Identifiant d'un relevé à importer, ou null s'il l'est déjà. Un fichier contient parfois deux comptes, et une ancienne
 * lecture a pu leur donner un autre rang : un rang déjà pris par un autre compte ne cache plus celui-ci.
 */
export function idReleve(e, id, compte, r) {
  const pareil = (x) => x.compte === compte && x.fin === r.fin, pris = e.releves.find((x) => x.id === id);
  if (!pris) return id;
  if (pareil(pris)) return null;
  const autre = `${id}-${compte}`;
  return e.releves.some((x) => x.id === autre) ? null : autre;
}

export function compteDuNumero(e, numero) {
  if (!numero) return null;
  if (e.numeros[numero]) return e.numeros[numero];
  const c = [...new Set(Object.entries(e.numeros).filter(([n]) => memeNumero(n, numero)).map(([, id]) => id))];
  return c.length === 1 ? c[0] : null;
}

export function comptesSuivis(e) { return COMPTES.map((c) => ({ ...c, rythme: e.reglages.rythmes[c.id] ?? c.rythme })); }

/** Dernier solde connu d'un compte. */
export function soldeCompte(e, id) {
  const r = e.releves.filter((x) => x.compte === id && x.soldeFin != null && x.fin).sort((a, b) => a.fin.localeCompare(b.fin)).at(-1);
  return r ? { montant: r.soldeFin, date: r.fin } : null;
}

export function calculer(e, docs) { return rapprocher(e.operations.filter((o) => o.date >= e.reglages.debutSuivi), docs, { decisions: e.decisions, regles: e.regles, alias: e.alias, refus: e.refus, jointes: e.jointes }); }

export { ajouterJours };
