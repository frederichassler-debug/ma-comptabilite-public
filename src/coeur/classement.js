// Classement des factures : quel nom et quel dossier pour chaque pièce. Rien n'est touché ici, ce ne sont que des propositions.
import { normaliser, euros, ecartJours, MOIS } from './texte.js';
import { estPaiementEnLigne, fournisseurDuChemin, selonNomClasse } from './factures.js';
import { memeFournisseur } from './rapprochement.js';

export const bienNomme = (nom) => !!selonNomClasse(nom);

const parties = (relatif) => relatif.split(/[\\/]/);
const nomDossierMois = (date) => { const m = MOIS[Number(date.slice(5, 7)) - 1]; return `${Number(date.slice(5, 7))} ${m[0].toUpperCase()}${m.slice(1)}`; };
const estFacturette = (relatif) => parties(relatif).slice(0, -1).some((d) => /^FACTURETTES?$/.test(normaliser(d)));
export const estDepot = ({ relatif, nom }) => /\bDEPOTS?\b/.test(normaliser(nom)) && !/\bCAUTION\b/.test(normaliser(nom)) || parties(relatif).slice(0, -1).some((d) => normaliser(d) === 'ESPECES');

/** Un nom permis par Windows, Mac et iCloud. */
export function nomDeFichier({ date, fournisseur, montant, ticket }) {
  const f = fournisseur.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '').slice(0, 60).trim();
  return `${date} ${f} ${(montant / 100).toFixed(2).replace('.', ',')} EUR${ticket ? ' ticket CB' : ''}.pdf`;
}
const saisieComplete = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s.date ?? '') && !!s.fournisseur?.trim() && Number.isInteger(s.montant) && s.montant > 0;

/**
 * docs : pièces lues ; chaque pièce a relatif (depuis Factures) et copies (autres exemplaires identiques).
 * confirmes : pièces dont une ligne de banque confirme date, fournisseur et montant (Set d'id).
 * dossiers : dossiers existants, en chemins depuis Factures. corrections : { id: { date, fournisseur, montant } } saisies par vous.
 * malLus : montant dit par la banque, pour les pièces dont le montant inscrit est sans doute faux (Map par id).
 * sansPaiement : tickets de carte à contrôler, sans paiement à ce montant (Set d'id).
 * Rend [{ id, de, vers, garder, sur, doute, date, fournisseur, montant }] ; garder : l'original reste, on en fait une copie.
 */
export function proposerClassement({ docs, annee, confirmes = new Set(), dossiers = [], fichiers = [], corrections = {}, malLus = new Map(), sansPaiement = new Set() }) {
  const prefixe = ['Pro', String(annee)], pareil = (a, b) => normaliser(a) === normaliser(b);
  const dansAnnee = (r) => { const p = parties(r); return p.length > 2 && pareil(p[0], 'Pro') && p[1] === String(annee); };
  const pris = new Set(fichiers.map((f) => normaliser(f.replaceAll('\\', '/')))), out = [];
  const enfants = (base) => dossiers.map(parties).filter((p) => p.length === base.length + 1 && base.every((x, i) => pareil(x, p[i]))).map((p) => p.at(-1));
  // Les dossiers gardent l'orthographe qu'ils ont déjà sur le disque.
  const existant = (base, nom) => enfants(base).find((d) => pareil(d, nom)) ?? nom;
  const racine = [existant([], 'Pro'), String(annee)];
  const fournisseurs = enfants(prefixe).filter((d) => !/^(FACTURETTES?|ESPECES|(A )?MENSUELLES?|RELEVES SECU)$/.test(normaliser(d)));
  const dossierFournisseur = (f) => fournisseurs.find((d) => pareil(d, f)) ?? fournisseurs.find((d) => normaliser(d).length >= 3 && ` ${normaliser(f)} `.includes(` ${normaliser(d)} `));
  const mensuel = enfants(prefixe).find((d) => /MENSUEL/.test(normaliser(d))) ?? 'A Mensuelles';

  // Un ticket et la facture que vous lui avez reliée vont dans le même dossier : celui qui porte un nom de fournisseur, sinon celui de la facture.
  const parId = new Map(docs.map((d) => [d.id, d])), ensemble = new Map();
  for (const t of docs) {
    const f = parId.get(t.factureLiee);
    if (!f) continue;
    const place = (d) => [d.relatif, ...(d.copies ?? [])].find((r) => dansAnnee(r) && !estFacturette(r))?.replaceAll('\\', '/');
    const [pf, pt] = [place(f), place(t)], choisie = pf && fournisseurDuChemin(pf) ? pf : pt && fournisseurDuChemin(pt) ? pt : pf ?? pt;
    if (choisie) for (const d of [t, f]) ensemble.set(d.id, parties(choisie).slice(0, -1));
  }

  for (const doc of docs) {
    const lieux = [doc.relatif, ...(doc.copies ?? [])], ici = lieux.filter((r) => dansAnnee(r) && !parties(r).some((d) => normaliser(d) === 'RELEVES SECU'));
    if (!ici.length) continue;
    const scan = ici.find(estFacturette), rangee = ici.filter((r) => !estFacturette(r));
    // Une facturette déjà copiée à sa place, ou une pièce déjà bien nommée, ne bouge plus.
    if (rangee.some((r) => bienNomme(parties(r).at(-1))) || (rangee.length && rangee.every((r) => estDepot({ relatif: r, nom: '' })))) continue;
    const de = (rangee[0] ?? scan).replaceAll('\\', '/'), garder = !rangee.length;
    const nomActuel = parties(de).at(-1), depot = estDepot({ relatif: de, nom: nomActuel });
    const banque = depot && (nomActuel.normalize('NFC').match(/Dépôt (.+?) \d+,\d{2} EUR/i)?.[1] ?? 'banque');
    // Un nom écrit seul ne confirme ni la date ni le montant : il est déjà dans la pièce.
    const reponse = corrections[doc.id]?.nom ? null : corrections[doc.id];
    const s = reponse ?? { date: doc.date, fournisseur: doc.fournisseur || banque || null, montant: doc.total?.montant ?? null };
    const complet = saisieComplete(s), autreAnnee = !reponse && complet && s.date.slice(0, 4) !== String(annee);
    const banqueDit = !reponse && malLus.get(doc.id);
    const seul = !reponse && sansPaiement.has(doc.id);
    const sur = complet && !autreAnnee && !banqueDit && !seul && (!!reponse || confirmes.has(doc.id) || !!doc.total?.sur);
    const doute = !s.date ? 'Date illisible' : !s.fournisseur ? 'Fournisseur inconnu' : !s.montant ? 'Montant illisible' : autreAnnee ? 'Date d’une autre année' : banqueDit ? `La banque dit ${euros(banqueDit)}` : seul ? 'Aucun paiement à ce montant' : sur ? null : 'Montant à confirmer';
    const p = { id: doc.id, de, garder, sur, doute, chemin: doc.chemin, date: s.date, fournisseur: s.fournisseur, montant: s.montant, vers: null };
    if (complet) {
      const base = parties(de).slice(0, -1);
      const cible = ensemble.has(doc.id) ? ensemble.get(doc.id)
        : !garder ? base
        : depot ? [...racine, existant(racine, 'Espèces')]
        : dossierFournisseur(s.fournisseur) ? [...racine, dossierFournisseur(s.fournisseur)]
        : [...racine, mensuel, existant([...racine, mensuel], nomDossierMois(s.date))];
      const nom = nomDeFichier(depot ? { ...s, fournisseur: `Dépôt espèces ${s.fournisseur}` } : { ...s, ticket: doc.ticketCarte });
      let vers = [...cible, nom].join('/');
      for (let n = 2; pris.has(normaliser(vers)); n++) vers = [...cible, nom.replace(/\.pdf$/, ` (${n}).pdf`)].join('/');
      pris.add(normaliser(vers));
      p.vers = vers;
    }
    out.push(p);
  }
  return out.sort((a, b) => a.sur - b.sur || a.de.localeCompare(b.de, 'fr', { numeric: true }));
}

/**
 * Un ticket de carte et une facture du même montant, à des dates proches, que rien ne relie encore.
 * Rend [{ ticket, facture, fournisseur }] : chaque pièce n'y est qu'une fois, la date la plus proche d'abord.
 */
export function pairesPossibles({ docs, statuts = new Map(), propositions = [], refus = {} }) {
  const proposees = new Map(propositions.map((p) => [p.id, p])), reunis = new Set(), lies = new Set(docs.flatMap((d) => (d.factureLiee ? [d.id, d.factureLiee] : [])));
  for (const s of statuts.values()) { if (s.ticket) { reunis.add(s.ticket); reunis.add(s.doc); } for (const id of s.jointes ?? []) reunis.add(id); }
  const libre = (d) => d.total && !d.depot && !lies.has(d.id) && !reunis.has(d.id);
  const factures = docs.filter((d) => !d.ticketCarte && libre(d)), out = [];
  for (const ticket of docs.filter((d) => d.ticketCarte && !d.ticketSuffit && libre(d))) for (const facture of factures) {
    if (facture.total.montant !== ticket.total.montant || refus[`${ticket.id}|${facture.id}`] || !(ticket.date || facture.date)) continue;
    const [pt, pf] = [proposees.get(ticket.id), proposees.get(facture.id)];
    if (!pt && !pf) continue;
    const pareil = memeFournisseur(ticket.fournisseur, facture.fournisseur), jours = ticket.date && facture.date ? Math.abs(ecartJours(facture.date, ticket.date)) : 10;
    // Même fournisseur et rien de douteux : elles se rejoindront toutes seules.
    // Une facture réglée en ligne l'est souvent plusieurs semaines après sa date.
    const enLigne = estPaiementEnLigne(ticket.entete) && ticket.date && facture.date && facture.date <= ticket.date;
    if (jours > (enLigne ? 62 : pareil ? 31 : 10) || (pareil && !(enLigne && jours > 12) && pt?.sur !== false && pf?.sur !== false)) continue;
    const range = (d) => d.relatif && fournisseurDuChemin(d.relatif);
    out.push({ ticket, facture, jours: pareil ? jours - 100 : jours, fournisseur: range(facture) || range(ticket) || ticket.fournisseur || facture.fournisseur || '' });
  }
  const vus = new Set();
  return out.sort((a, b) => a.jours - b.jours).filter((p) => !vus.has(p.ticket.id) && !vus.has(p.facture.id) && vus.add(p.ticket.id) && vus.add(p.facture.id));
}
