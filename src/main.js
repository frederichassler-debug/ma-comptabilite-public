import '@fontsource/newsreader/600.css';
import '@fontsource/libre-franklin/400.css';
import '@fontsource/libre-franklin/500.css';
import '@fontsource/libre-franklin/600.css';
import { api } from './api.js';
import { M, demarrer, actualiser, noter, surChangement, aujourdhui, relevesEnAttente, relevesNonReconnus, propositions, reprendre, chargerDossiers, anneesClassables, classer, annulerClassement, effacerOriginaux, rangementSeul, placeDansFactures, deplacer, annulerDeplacement, importerReleves, ajouterReleve, aideReleve, surAvancement, geste, chercher2035, mails, telecharges, fournisseurRetenu, carteDuDoc } from './moteur.js';
import { euros, dateFr, dateCourte, ajouterJours, ecartJours, normaliser, MOIS } from './coeur/texte.js';
import { STATUTS, MODES, piecesDe, achatEnLigne, echeanceDe, ticketsSansFacture, pourboireProbable, jourOperation, cleLibelle, estVersementEspeces, modePaiement } from './coeur/rapprochement.js';
import { relevesADemander, relevesParMois, nomPeriode, trousDeSolde } from './coeur/rappels.js';
import { comptesSuivis, soldeCompte } from './coeur/journal.js';
import { ouvrirPdf, dessiner } from './pdf.js';
import { creerLiseuse } from './liseuse.js';
import { FAMILLES } from './coeur/deplacement.js';
import { creerActivite } from './activite.js';
import { creerImpots } from './impots.js';
import { creerMails } from './mails.js';
import { creerImpression } from './impression.js';
import { creerOutils } from './outils.js';
import { direDepense, proposerPieces } from './coeur/pieces.js';
import { creerSeries } from './series.js';
import { creerProcedures } from './procedures.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const pluriel = (n, un, plusieurs = `${un}s`) => `${n} ${n > 1 ? plusieurs : un}`;
const V = { onglet: 'accueil', rubrique: 'operations', mois: '', compte: '', fournisseur: '', mode: '', etat: '', statut: '', cherche: '', tout: false };
const CHIFFRES = ['', 'Une chose', 'Deux choses', 'Trois choses', 'Quatre choses', 'Cinq choses', 'Six choses'];

const btn = (texte, action, donnees = {}, fort = false) => `<button type="button" class="btn${fort ? ' fort' : ''}" data-a="${action}"${Object.entries(donnees).map(([k, v]) => ` data-${k}="${esc(v)}"`).join('')}>${esc(texte)}</button>`;
const marque = (s) => `<span class="statut s-${s}"><span aria-hidden="true">${{ justifie: '✓', verifier: '?', manquant: '!', perdu: '–', aucun: '–' }[s]}</span>${STATUTS[s]}</span>`;
const nomCompte = (id) => comptesSuivis(M.e).find((c) => c.id === id)?.court ?? id;
const suivies = () => M.e.operations.filter((o) => M.statuts.has(o.id));

// ---------- À faire ----------

function aFaire() {
  const e = M.e, liste = [];
  const ajoute = (titre, texte, boutons, rub = 'Pro') => liste.push({ titre, texte, boutons, rub });
  for (const x of activite.aFaire()) ajoute(...x, 'Activité');
  for (const x of procedures.aFaire()) ajoute(...x, 'Procédures');
  for (const x of courrier.aFaire()) ajoute(...x);
  if (!e.reglages.racine) {
    ajoute('Choisir votre dossier Comptabilité', 'C’est le dossier d’iCloud Drive qui contient « Factures » et « Banques ». Le programme n’y change rien sans votre accord.', [btn('Choisir le dossier', 'dossier', {}, true)]);
    return liste;
  }
  if (M.maj && (!M.racine?.factures || !M.racine?.banques)) {
    const manque = [!M.racine?.factures && '« Factures »', !M.racine?.banques && '« Banques »'].filter(Boolean).join(' ni ');
    ajoute('Vérifier le dossier choisi', `Il ne contient pas ${manque}. Dossier actuel : ${e.reglages.racine}`, [btn('Choisir un autre dossier', 'dossier', {}, true)]);
  }
  const att = relevesEnAttente();
  for (const c of att.comptes) {
    const s = c.dernier.soldeFin != null ? ` Solde au ${dateFr(c.dernier.fin)} : ${euros(c.dernier.soldeFin)}.` : '';
    ajoute(/^(dossier|fichier):/.test(c.cle) ? 'De quel compte vient ce relevé ?' : `Quel est le compte n° ${c.cle} ?`, `Cliquez sur son nom.${c.dernier.intitule ? ` La banque l’appelle « ${c.dernier.intitule} ».` : ''} Pour vous aider : ${pluriel(c.fichiers.length, 'relevé')}, dont « ${c.exemple.nom} ».${s}${c.cle.startsWith('fichier:') ? '' : ' Je ne vous le redemanderai pas.'}`,
      [btn('Voir le relevé', 'ouvrir', { chemin: c.exemple.chemin }, true), ...comptesSuivis(e).map((k) => btn(k.nom, 'associer', { cle: c.cle, compte: k.id })), btn('Ne pas suivre ce compte', 'associer', { cle: c.cle, compte: 'ignorer' })]);
  }
  const demandes = relevesADemander({ comptes: comptesSuivis(e), releves: [...e.releves, ...att.ecarts.map(({ r, compte }) => ({ ...r, compte }))], debutSuivi: e.reglages.debutSuivi, aujourdhui: aujourdhui(), reports: e.reports, recus: e.recus });
  if (M.maj) for (const d of demandes) {
    const n = d.periodes.length, noms = d.periodes.slice(-3).map(nomPeriode);
    ajoute(n === 1 ? `Télécharger le relevé ${d.compte.court} ${/^du/.test(noms[0]) ? noms[0] : `de ${noms[0]}`}` : `Télécharger ${n} relevés ${d.compte.court}`,
      `${n > 1 ? `${n > 3 ? 'Les plus récents : ' : ''}${noms.join(' ; ')}. ` : ''}Rangez-le dans votre dossier « Banques », puis cliquez sur Actualiser.`.replace('Rangez-le', n > 1 ? 'Rangez-les' : 'Rangez-le'),
      [btn('Ouvrir le site de la banque', 'banque', { banque: d.compte.id.startsWith('bnp') ? 'bnp' : 'ce' }, true), btn('Pas encore disponible', 'reporter', { compte: d.compte.id }), ...(n === 1 ? [btn('Aucun relevé pour cette période', 'recu', { compte: d.compte.id, fin: d.periodes[0].fin })] : [])]);
  }
  const ops = suivies(), par = (s) => ops.filter((o) => M.statuts.get(o.id).statut === s).sort((a, b) => a.montant - b.montant);
  const manquants = par('manquant'), verifier = par('verifier');
  const resume = (l) => `${l.slice(0, 3).map((o) => `${o.libelle.slice(0, 42)}, ${euros(Math.abs(o.montant))}, le ${dateFr(o.date, false)}`).join('. ')}${l.length > 3 ? `. Et ${l.length - 3} de plus.` : '.'}`;
  if (verifier.length) ajoute(`Vérifier ${pluriel(verifier.length, 'pièce')}`, resume(verifier), [btn('Vérifier une par une', 'serie', { statut: 'verifier' }, true), btn('Voir la liste', 'liste', { statut: 'verifier' })]);
  const tickets = M.maj ? aControler() : [];
  if (tickets.length) ajoute(`Contrôler ${pluriel(tickets.length, 'ticket')} de carte`, 'Aucun paiement au même montant sur vos relevés : le montant ou la date inscrits au moment du scan sont peut-être faux.', [btn('Voir la liste', 'controler', {}, true)]);
  for (const c of M.maj ? M.cartes.filter((x) => x.connue && !x.a) : []) {
    const exemples = c.docs.slice(0, 3).map((id) => M.docsParId.get(id)).map((d) => `${d.fournisseur || d.nom}${d.date ? `, le ${dateFr(d.date, false)}` : ''}`);
    ajoute(`À quel compte est la carte ${numeroCarte(c.carte)} ?`, `Elle a payé ${pluriel(c.docs.length, 'ticket')}, mais aucun paiement n’est retrouvé sur vos comptes pro. ${exemples.join('. ')}. Une seule réponse suffit pour tous ses tickets.`,
      [...comptesSuivis(e).filter((k) => k.rythme !== 'aucun').map((k) => btn(k.nom, 'carte', { carte: c.carte, compte: k.id })), btn('C’est une carte perso', 'carte', { carte: c.carte, compte: 'perso' }), btn('Ne pas suivre cette carte', 'carte', { carte: c.carte, compte: 'ignorer' })]);
  }
  const seuls = M.maj ? sansFacture() : [];
  if (seuls.length) ajoute(`Retrouver ${pluriel(seuls.length, 'facture')}`, `Vous n’avez que le ticket CB. ${seuls.slice(0, 3).map((d) => `${d.fournisseur || d.nom}${d.total ? `, ${euros(d.total.montant)}` : ''}${d.date ? `, le ${dateFr(d.date, false)}` : ''}`).join('. ')}${seuls.length > 3 ? `. Et ${seuls.length - 3} de plus.` : '.'}`, [btn('Voir la liste', 'tickets', {}, true)]);
  if (manquants.length) ajoute(`Retrouver ${pluriel(manquants.length, 'justificatif')}`, `${resume(manquants)} Total : ${euros(manquants.reduce((s, o) => s + Math.abs(o.montant), 0))}.`, [btn('Répondre en série', 'en-serie', {}, true), btn('Voir la liste', 'liste', { statut: 'manquant' })]);
  if (att.ecarts.length) {
    // Une seule demande, quel que soit le nombre de relevés : c'est le programme qui est en défaut.
    const n = att.ecarts.length, { f } = att.ecarts[0];
    ajoute(`${pluriel(n, 'relevé')} que le programme lit mal`, `Vos relevés sont bons. C’est la lecture qui se trompe : le total des lignes ne redonne pas le solde de fin, donc ${n > 1 ? 'ils ne sont pas importés' : 'il n’est pas importé'} pour éviter des chiffres faux. Pour faire corriger le programme, enregistrez le fichier d’aide et envoyez-le à Claude. Il ne contient ni nom ni montant.`,
      [btn('Enregistrer le fichier d’aide', 'aide', { chemin: f.chemin }, true), btn('Voir le relevé', 'ouvrir', { chemin: f.chemin })]);
  }
  const bac = liseuse.aTraiter();
  if (bac.length) ajoute(`Traiter ${pluriel(bac.length, 'page mise', 'pages mises')} de côté`, `${bac.slice(0, 3).map((t) => `${t.action} : ${t.nom.replace(/\.pdf$/i, '')}, page ${t.page}${t.avant ? `, ${t.retard ? 'en retard depuis le' : 'avant le'} ${dateFr(t.avant)}` : ''}`).join('. ')}${bac.length > 3 ? `. Et ${bac.length - 3} de plus.` : '.'}`, [btn('Voir les pages', 'a-traiter', {}, true)], 'Liseuse');
  for (const x of impression.aFaire()) ajoute(...x);
  const p = M.maj && propositions(anneeClassement());
  if (p?.length) {
    const doutes = p.filter((x) => !x.sur).length;
    if (!e.classements.length) ajoute(`Relire les nouveaux noms des factures ${anneeClassement()}`, `${pluriel(p.length, 'fichier')} à classer, dont ${doutes} à vérifier. Rien n’est renommé avant votre accord, et les originaux sont gardés.`, [btn('Voir la liste', 'classement', {}, true)]);
    else if (doutes) ajoute(`Vérifier ${pluriel(doutes, 'facture')} avant de les ranger`.replace(/^(Vérifier 1 facture avant de) les/, '$1 la'), 'La date, le fournisseur ou le montant n’est pas sûr.', [btn('Voir la liste', 'classement', {}, true)]);
  }
  return liste;
}

function accueil() {
  const l = aFaire(), n = l.length, enLecture = !!M.avancement && !M.maj;
  const comptes = comptesSuivis(M.e), ops = suivies();
  const compte = (s) => ops.filter((o) => M.statuts.get(o.id).statut === s).length;
  const soldes = comptes.map((c) => ({ c, s: soldeCompte(M.e, c.id) }));
  const journal = [...M.evenements].reverse().filter((x) => ['releve', 'decision', 'regle'].includes(x.type)).slice(0, 8);
  const phrase = (x) => {
    if (x.type === 'releve') { const r = M.e.releves.find((y) => y.id === x.releve.id); return `Relevé ${nomCompte(x.compte)} importé, fin au ${dateFr(x.releve.fin)} : ${pluriel(r?.ajoutees ?? 0, 'ligne nouvelle', 'lignes nouvelles')}${x.releve.controle === 'ok' ? ', soldes contrôlés' : ''}.`; }
    if (x.type === 'regle') return x.actif === false ? `Règle « ${x.mots} » coupée.` : `Règle ajoutée : aucune facture attendue pour « ${x.mots} ».`;
    const o = M.e.operations.find((y) => y.id === x.op), quoi = o ? `${o.libelle.slice(0, 40)}, ${euros(Math.abs(o.montant))}` : 'une opération';
    return `${{ piece: 'Pièce confirmée', perdu: 'Ticket noté perdu', aucun: 'Pas de facture attendue', rejet: 'Pièce écartée', annuler: 'Réponse annulée', attendue: 'Facture de nouveau attendue' }[x.choix]} : ${quoi}.`;
  };
  return `<div class="colonnes"><div class="large"><section>
    <h2 class="manchette">${enLecture ? 'Lecture en cours' : n ? `${CHIFFRES[n] ?? `${n} choses`} à faire` : 'Rien à faire aujourd’hui'}</h2>
    ${enLecture ? '<p>Le premier passage lit tous vos documents. Les suivants ne lisent que les nouveaux.</p>' : ''}
    ${l.map((x) => `<article class="afaire"><span class="rub"><span class="carre" aria-hidden="true"></span>${x.rub}</span><h3>${esc(x.titre)}</h3><p class="libelle">${esc(x.texte)}</p><div class="boutons">${x.boutons.join('')}</div></article>`).join('')}
    ${!n && !enLecture ? '<p class="afaire">Tout est à jour.</p>' : ''}</section>
    ${journal.length ? `<section class="bloc"><h2>Journal</h2><ul class="simple">${journal.map((x) => `<li class="ligne" style="justify-content:flex-start"><span class="doux nb" style="width:92px;flex:none">${dateCourte(x.t.slice(0, 10))}</span><span class="libelle">${esc(phrase(x))}</span></li>`).join('')}</ul></section>` : ''}
  </div><div class="etroite">
    <section class="bloc"><h2>Les comptes pro</h2><div>${soldes.map(({ c, s }) => `<div class="ligne"><span>${esc(c.court)}<br><span class="doux">${s ? `au ${dateFr(s.date)}` : 'aucun solde lu'}</span></span><span class="nb fort-t">${s ? euros(s.montant) : '—'}</span></div>`).join('')}</div></section>
    <section class="bloc"><h2>Justificatifs</h2><div>${['justifie', 'verifier', 'manquant', 'perdu', 'aucun'].map((s) => `<div class="ligne"><button type="button" class="lien" data-a="liste" data-statut="${s}">${STATUTS[s]}</button><span class="nb fort-t">${compte(s)}</span></div>`).join('')}</div><p class="doux">Dépenses et recettes depuis le ${dateFr(M.e.reglages.debutSuivi)}.</p></section>
    ${M.erreurs.length ? `<section class="bloc"><h2>Fichiers non lus</h2><ul class="simple">${M.erreurs.slice(0, 8).map((x) => `<li class="ligne libelle">${esc(x)}</li>`).join('')}</ul>${M.erreurs.length > 8 ? `<p class="doux">Et ${M.erreurs.length - 8} de plus.</p>` : ''}</section>` : ''}
  </div></div>`;
}

// ---------- Pro ----------

function filtrees(sansStatut = false) {
  const q = normaliser(V.cherche);
  return suivies().filter((o) => (!V.mois || jourOperation(o).startsWith(V.mois)) && (!V.compte || o.compte === V.compte) && (!V.mode || modePaiement(o) === V.mode)
    && (!V.fournisseur || memeNom(M.fournisseurs.get(o.id), V.fournisseur))
    && (sansStatut || !V.statut || M.statuts.get(o.id).statut === V.statut)
    && (!q || normaliser(`${o.libelle} ${M.fournisseurs.get(o.id) ?? ''} ${chercheMontant(o.montant)}`).includes(q)))
    .sort((a, b) => jourOperation(b).localeCompare(jourOperation(a)) || a.montant - b.montant);
}
const nomMois = (m) => `${MOIS[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`;

function pro() {
  const rub = [['operations', 'Opérations'], ['series', 'En série'], ['factures', 'Factures'], ['releves', 'Relevés'], ['classement', 'Classement'], ['mails', 'Mails'], ['impression', 'Impression']];
  return `<div class="sous" role="group" aria-label="Rubriques">${rub.map(([k, t]) => `<button type="button" data-a="rubrique" data-r="${k}" aria-current="${V.rubrique === k}">${t}</button>`).join('')}</div>${V.rubrique === 'operations' || V.rubrique === 'factures' ? cartesBleues() : ''}${{ operations, series: series.vue, factures, releves, classement, mails: courrier.vue, impression: impression.vue }[V.rubrique]()}`;
}

// ---------- Cartes bleues ----------

const numeroCarte = (c) => `•••• ${c}`;
const aQui = (a) => ({ perso: 'perso', ignorer: 'non suivie' }[a] ?? (a ? nomCompte(a) : 'compte à trouver'));
/** Les cartes vues sur les tickets, avec le compte qu'elles débitent. Une lecture isolée n'est pas montrée : c'est peut-être un chiffre mal lu. */
function cartesBleues() {
  const l = M.cartes.filter((c) => c.connue), pros = l.filter((c) => !['perso', 'ignorer'].includes(c.a));
  if (!l.length) return '';
  const resume = pros.map((c) => `<span class="carte-bleue"><b class="nb">${numeroCarte(c.carte)}</b> ${esc(aQui(c.a))}</span>`).join('') || '<span class="carte-bleue">aucune carte pro</span>';
  return `<details class="cartes-bleues" id="cartes"${V.cartes ? ' open' : ''}><summary><span class="doux">Cartes bleues</span>${resume}</summary>
    <p class="doux">Les quatre derniers chiffres sont lus sur vos tickets, le compte vient des paiements retrouvés. Un paiement par téléphone ou montre imprime souvent un autre numéro que la carte elle-même.</p>
    ${l.map((c) => `<div class="ligne"><span><b class="nb">${numeroCarte(c.carte)}</b><br><span class="doux">${pluriel(c.docs.length, 'ticket')}, ${pluriel(c.payes, 'paiement retrouvé', 'paiements retrouvés')}${c.parVous ? ', compte choisi par vous' : ''}</span></span><label class="doux">Compte <select data-carte="${c.carte}">${option('', c.parVous ? 'Laisser le programme décider' : aQui(c.a), c.parVous ? c.a : '')}${comptesSuivis(M.e).map((k) => option(k.id, k.nom, c.parVous ? c.a : '')).join('')}${option('perso', 'Carte perso', c.parVous ? c.a : '')}${option('ignorer', 'Ne pas suivre', c.parVous ? c.a : '')}</select></label></div>`).join('')}</details>`;
}
/** Ce que la carte apprend sur un ticket sans paiement. */
function indiceCarte(d) {
  const c = carteDuDoc(d);
  if (!c?.connue) return '';
  if (c.a === 'perso') return ` Payé avec votre carte perso ${numeroCarte(c.carte)}.`;
  return c.a && c.a !== 'ignorer' ? ` Payé avec votre carte pro ${numeroCarte(c.carte)}, ${nomCompte(c.a)}.` : ` Payé avec la carte ${numeroCarte(c.carte)}.`;
}

// Les mêmes choix servent dans les trois rubriques et se gardent de l'une à l'autre.
const option = (v, t, choisi) => `<option value="${esc(v)}"${choisi === v ? ' selected' : ''}>${esc(t)}</option>`;
const memeNom = (a, b) => normaliser(a ?? '') === normaliser(b);
const chercheMontant = (m) => (Math.abs(m) / 100).toFixed(2).replace('.', ',');

function filtres(dates, { fournisseur = true, mode = false, etat = false, cherche }) {
  const mois = [...new Set(dates.filter(Boolean).map((d) => d.slice(0, 7)).concat(V.mois.length === 7 ? V.mois : []))].sort().reverse();
  const ans = [...new Set(mois.map((m) => m.slice(0, 4)).concat(V.mois.length === 4 ? V.mois : []))].sort().reverse();
  const noms = new Map();
  for (const f of [...M.docs.map((d) => d.fournisseur), V.fournisseur]) if (f && !noms.has(normaliser(f))) noms.set(normaliser(f), f);
  const actifs = V.mois || V.compte || V.cherche || (fournisseur && V.fournisseur) || (mode && V.mode) || (etat && V.etat);
  return `<div class="filtres barre">
    <label>Période<select data-f="mois"><option value="">Toutes</option>${ans.map((a) => `<optgroup label="${a}">${option(a, `Toute l’année ${a}`, V.mois)}${mois.filter((m) => m.startsWith(a)).map((m) => option(m, nomMois(m), V.mois)).join('')}</optgroup>`).join('')}</select></label>
    <label>Compte<select data-f="compte"><option value="">Tous</option>${comptesSuivis(M.e).map((c) => option(c.id, c.court, V.compte)).join('')}</select></label>
    ${fournisseur ? `<label>Fournisseur<select data-f="fournisseur"><option value="">Tous</option>${[...noms.values()].sort((a, b) => a.localeCompare(b, 'fr')).map((n) => option(n, n, noms.get(normaliser(V.fournisseur)))).join('')}</select></label>` : ''}
    ${mode ? `<label>Mode de paiement<select data-f="mode">${option('', 'Tous', V.mode)}${Object.entries(MODES).filter(([k]) => k === V.mode || suivies().some((o) => modePaiement(o) === k)).map(([k, t]) => option(k, t, V.mode)).join('')}</select></label>` : ''}
    ${etat ? `<label>Paiement<select data-f="etat">${option('', 'Toutes les pièces', V.etat)}${option('libres', 'Sans paiement retrouvé', V.etat)}${option('rattachees', 'Rattachées', V.etat)}${option('tickets', 'Tickets CB sans facture', V.etat)}${option('controler', 'Tickets à contrôler', V.etat)}${option('cote', 'Tickets mis de côté', V.etat)}${option('doubles', 'Tickets scannés deux fois', V.etat)}</select></label>` : ''}
    <label>Chercher<input type="search" data-f="cherche" placeholder="${cherche}" title="${cherche}" value="${esc(V.cherche)}"></label><span${actifs ? '' : ' style="visibility:hidden"'}>${btn('Tout effacer', 'effacer')}</span></div>`;
}
const LISTES = { operations: () => listeOperations(), factures: () => listeFactures(), releves: () => listeReleves() };
const redessinerListe = () => { vueAffichee = ''; if ($('#liste')) $('#liste').innerHTML = LISTES[V.rubrique](); };

const aVerifier = () => filtrees(true).filter((o) => M.statuts.get(o.id).statut === 'verifier');
function operations() { return `${filtres(suivies().map(jourOperation), { mode: true, cherche: 'Libellé ou montant' })}<div id="liste">${listeOperations()}</div>`; }
function listeOperations() {
  const sans = filtrees(true), l = filtrees();
  const vues = V.tout ? l : l.slice(0, 200);
  return `<div class="bilan">${['justifie', 'verifier', 'manquant', 'perdu', 'aucun'].map((s) => { const x = sans.filter((o) => M.statuts.get(o.id).statut === s); return `<button type="button" data-a="statut" data-statut="${s}" aria-pressed="${V.statut === s}"><b>${x.length}</b>${STATUTS[s]}${s === 'aucun' ? '' : `<br><span class="doux nb">${euros(x.reduce((t, o) => t + Math.abs(o.montant), 0))}</span>`}</button>`; }).join('')}</div>
    ${aVerifier().length ? `<div class="boutons" style="margin-bottom:16px">${btn(`Vérifier ces ${aVerifier().length} pièces une par une`.replace('ces 1 pièces', 'cette pièce').replace(' une par une', aVerifier().length > 1 ? ' une par une' : ''), 'serie-liste', {}, true)}</div>` : ''}
    ${l.length ? `<div class="tableau"><table><thead><tr><th>Date</th><th>Compte</th><th>Libellé</th><th>Statut</th><th>Pièce</th><th class="nb">Montant</th></tr></thead><tbody>${vues.map((o) => {
    const s = M.statuts.get(o.id), d = M.docsParId.get(s.doc);
    return `<tr class="clic" tabindex="0" data-a="fiche" data-op="${esc(o.id)}"><td class="nb" style="text-align:left">${jourOperation(o) === o.date ? dateCourte(o.date) : `<span class="bulle" data-bulle="Débité le ${dateFr(o.date)}" aria-label="${dateCourte(jourOperation(o))}, débité le ${dateFr(o.date)}">${dateCourte(jourOperation(o))}</span>`}</td><td>${esc(nomCompte(o.compte))}</td><td class="libelle">${esc(o.libelle)}</td><td>${marque(s.statut)}${s.ticketSeul ? '<br><span class="doux">Ticket seul</span>' : ''}</td><td class="libelle">${esc(d ? d.fournisseur || d.nom : s.introuvable ? 'Pièce introuvable dans le dossier' : s.raison || '')}${s.jointes ? `<br><span class="doux">et ${pluriel(s.jointes.length, 'facture jointe', 'factures jointes')}</span>` : ''}</td><td class="nb">${euros(o.montant)}</td></tr>`;
  }).join('')}</tbody></table></div>${l.length > vues.length ? `<div class="boutons">${btn(`Afficher les ${l.length} lignes`, 'tout')}</div>` : ''}` : '<p>Aucune opération ne correspond.</p>'}`;
}

const docsUtilises = () => new Map([...M.statuts].flatMap(([op, s]) => piecesDe(s).map((d) => [d, { op, statut: s.statut }])));

const suivisParReleve = { has: (id) => comptesSuivis(M.e).some((c) => c.id === id && c.rythme !== 'aucun') };
const sansFacture = () => ticketsSansFacture(M.docs, M.statuts, M.e.natures);
const aControler = () => M.aControler.filter((d) => !M.e.cote[d.id]);
const misDeCote = () => M.aControler.filter((d) => M.e.cote[d.id]);
function factures() { return `${filtres(M.docs.map((d) => d.date), { etat: true, cherche: 'Fichier ou montant' })}<div id="liste">${listeFactures()}</div>${piecesDeplacees()}`; }
function listeFactures() {
  const u = docsUtilises(), q = normaliser(V.cherche), compteDe = V.compte && new Map(M.e.operations.map((o) => [o.id, o.compte]));
  const controler = V.etat === 'controler' && new Set(aControler().map((d) => d.id));
  const tickets = V.etat === 'tickets' && new Set(sansFacture().map((d) => d.id)), cote = V.etat === 'cote' && new Set(misDeCote().map((d) => d.id)), doubles = V.etat === 'doubles' && M.doublons, parmi = controler || tickets || cote || doubles;
  const voulues = M.docs.filter((d) => (!V.fournisseur || memeNom(d.fournisseur, V.fournisseur)) && (parmi ? parmi.has(d.id) : !V.etat || (V.etat === 'libres') !== u.has(d.id))
    && (!V.compte || compteDe.get(u.get(d.id)?.op) === V.compte) && (!q || normaliser(`${d.fournisseur || ''} ${d.nom} ${d.total ? chercheMontant(d.total.montant) : ''}`).includes(q)));
  const sansDate = V.mois ? voulues.filter((d) => !d.date).length : 0;
  const l = voulues.filter((d) => !V.mois || d.date?.startsWith(V.mois)).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  if (controler) return l.length ? `<p style="margin-bottom:14px">${pluriel(l.length, 'ticket')} sans paiement au même montant sur vos relevés. Ouvrez le ticket et comparez : corrigez le montant ou la date si besoin, puis validez. Si tout est juste, le paiement est peut-être sur un relevé pas encore importé. Le fichier n’est pas modifié.</p>
  <div>${l.map((d) => formulaireCorrection({ ...d, montant: d.total.montant }, `<button type="button" class="lien" data-a="ouvrir" data-chemin="${esc(d.chemin)}">${esc(d.nom)}</button>`, `Aucun paiement à ce montant.${indiceCarte(d)}`, `${carteDuDoc(d)?.a === 'perso' ? btn('C’est une facture perso', 'deplacer', { chemin: d.chemin, famille: 'Perso' }) : ''}${btn('Mettre de côté', 'cote', { doc: d.id })}`)).join('')}</div>` : `<p>Aucun ticket à contrôler.${misDeCote().length ? ` ${pluriel(misDeCote().length, 'ticket mis', 'tickets mis')} de côté.` : ''}</p>`;
  const lignes = (bouton, note) => `<div>${l.map((d) => `<div class="ligne"><div><p class="fort-t">${esc(d.fournisseur || 'Fournisseur inconnu')}, ${euros(d.total.montant)}, le ${dateFr(d.date)}</p><button type="button" class="lien libelle" data-a="ouvrir" data-chemin="${esc(d.chemin)}">${esc(d.nom)}</button><p class="doux">${note(d)}</p></div><div class="boutons">${bouton(d)}</div></div>`).join('')}</div>`;
  if (cote) return l.length ? `<p style="margin-bottom:14px">Vous ne vous en souvenez pas encore : ces tickets restent ici, sans rappel. Si le paiement arrive sur un relevé, le programme les rattache tout seul.</p>${lignes((d) => btn('Reprendre', 'cote', { doc: d.id, actif: 'non' }), (d) => esc(indiceCarte(d).trim()))}` : '<p>Aucun ticket mis de côté.</p>';
  if (doubles) return l.length ? `<p style="margin-bottom:14px">Même jour, même magasin et même montant qu’un ticket déjà rattaché, et un seul paiement à la banque : c’est le même ticket, scanné deux fois. Il n’est ni compté, ni classé, ni imprimé, et rien n’est effacé.</p>${lignes((d) => btn('Voir l’autre scan', 'ouvrir', { chemin: M.docsParId.get(M.doublons.get(d.id))?.chemin }), () => '')}` : '<p>Aucun ticket scanné deux fois.</p>';
  if (tickets) return l.length ? `<p style="margin-bottom:14px">Le ticket CB prouve le paiement, mais il manque la facture. Scannez-la ou rangez-la dans votre dossier Factures : elle rejoindra la dépense toute seule, et le ticket restera joint.</p>
  <div>${l.map((d) => `<div class="ligne"><div><p class="fort-t">${esc(d.fournisseur || 'Fournisseur inconnu')}, ${d.total ? euros(d.total.montant) : 'montant illisible'}${d.date ? `, le ${dateFr(d.date)}` : ''}</p><button type="button" class="lien libelle" data-a="ouvrir" data-chemin="${esc(d.chemin)}">${esc(d.nom)}</button></div><div class="boutons">${btn('Le ticket suffit', 'nature', { doc: d.id, nature: 'suffit' })}${btn('C’est la facture', 'nature', { doc: d.id, nature: 'facture' })}</div></div>`).join('')}</div>` : '<p>Aucune facture à retrouver.</p>';
  // Prélevée après la fin des relevés importés : il n'y a rien à chercher pour l'instant.
  const fin = M.e.releves.filter((r) => r.fin && suivisParReleve.has(r.compte)).map((r) => r.fin).sort().at(-1), attend = (d) => d.prelevement && (!fin || d.prelevement > fin);
  const libres = l.filter((d) => !u.has(d.id)), copies = l.filter((d) => d.copies.length).length;
  return `<p style="margin-bottom:14px">${pluriel(l.length, 'pièce')} ${l.length === M.docs.length ? 'dans Factures › Pro' : `sur ${M.docs.length}`}. ${pluriel(l.length - libres.length, 'rattachée')} à un paiement, ${libres.length} sans paiement retrouvé.${copies ? ` ${pluriel(copies, 'pièce')} en plusieurs exemplaires, ${copies > 1 ? 'comptées' : 'comptée'} une seule fois.` : ''}${sansDate ? ` ${pluriel(sansDate, 'autre pièce', 'autres pièces')} sans date lisible : choisissez « Toutes » les périodes pour les voir.` : ''}${V.compte ? ' Le compte n’est connu que pour les pièces rattachées.' : ''}</p>
  ${l.length ? `<div class="tableau"><table><thead><tr><th>Date lue</th><th>Fournisseur</th><th>Fichier</th><th>Paiement</th><th class="nb">Total lu</th></tr></thead><tbody>${l.slice(0, V.tout ? undefined : 200).map((d) => {
    const x = u.get(d.id);
    return `<tr><td>${d.date ? dateCourte(d.date) : '—'}</td><td>${esc(d.fournisseur || '—')}</td><td class="libelle"><button type="button" class="lien" data-a="ouvrir" data-chemin="${esc(d.chemin)}">${esc(d.nom)}</button>${d.scan ? ` <span class="doux">scan${d.scanLu ? '' : ', à lire'}</span>` : ''}</td><td>${x ? marque(x.statut) : `<span class="doux">${attend(d) ? `Attend le relevé : à prélever le ${dateFr(d.prelevement)}` : 'Aucun'}</span>`}</td><td class="nb">${d.total ? euros(d.total.montant) : '—'}</td></tr>`;
  }).join('')}</tbody></table></div>` : '<p>Aucune pièce ne correspond.</p>'}${l.length > 200 && !V.tout ? `<div class="boutons">${btn('Tout afficher', 'tout')}</div>` : ''}`;
}

const fichierDuReleve = (r) => M.releves.find((f) => f.id && r.id?.startsWith(`${f.id}-`));
const jourMois = (d) => (d.endsWith('-01') ? '1er' : String(Number(d.slice(8))));
function releves() { return `<div class="boutons" style="margin-bottom:16px">${btn('Importer un relevé d’un autre dossier', 'importer')}</div>${filtres(M.e.releves.map((r) => r.fin), { fournisseur: false, cherche: 'Nom du fichier' })}<div id="liste">${listeReleves()}</div>`; }
function listeReleves() {
  const q = normaliser(V.cherche), inconnus = relevesNonReconnus().filter((f) => !q || normaliser(f.relatif).includes(q));
  const mal = relevesEnAttente().ecarts.map(({ f, r, compte }) => ({ ...r, compte, malLu: true, fichier: f.relatif, f }));
  const voulu = (r) => !q || normaliser(r.fichier ?? '').includes(q);
  const lu = (r) => {
    const f = r.f ?? fichierDuReleve(r), texte = `${r.malLu ? '<b>? Mal lu</b>' : `<b>✓ au ${dateFr(r.fin, false)}</b>`}<span class="doux nb">${r.malLu ? 'non importé' : `${pluriel(r.lues, 'ligne')}${r.soldeFin != null ? ` · ${euros(r.soldeFin)}` : ''}${r.controle === 'ok' ? '' : ' · solde non contrôlé'}`}</span>`;
    return f ? `<button type="button" class="releve${r.malLu ? ' manque' : ''}" data-a="ouvrir" data-chemin="${esc(f.chemin)}" title="${esc(r.fichier)}">${texte}</button>` : `<div class="releve" title="${esc(r.fichier)}">${texte}<span class="doux">fichier introuvable</span></div>`;
  };
  const place = (c) => {
    const p = c.periode && `${/^du/.test(nomPeriode(c.periode)) ? `du ${jourMois(c.periode.debut)} au ${jourMois(c.periode.fin)}` : 'mois entier'}`, l = c.releves.filter(voulu);
    if (c.releves.length) return l.map(lu).join('');
    if (q) return '';
    if (c.etat === 'recu') return `<div class="releve"><b>✓ ${p}</b><span class="doux">compris dans un autre relevé</span></div>`;
    return `<div class="releve${c.etat === 'manquant' ? ' manque' : ''}"><b>${c.etat === 'manquant' ? '! Manquant' : c.etat === 'aucun' ? 'Pas de relevé' : 'Pas encore disponible'}</b><span class="doux">${p}</span></div>`;
  };
  const html = comptesSuivis(M.e).filter((c) => !V.compte || c.id === V.compte).map((c) => {
    const tous = M.e.releves.filter((r) => r.compte === c.id), dansPeriode = (r) => !V.mois || r.fin.startsWith(V.mois);
    const calendrier = relevesParMois({ compte: c, releves: [...tous, ...mal], debutSuivi: M.e.reglages.debutSuivi, aujourdhui: aujourdhui(), recus: M.e.recus }).filter((m) => m.mois.startsWith(V.mois));
    const manquants = calendrier.flatMap((m) => m.cases).filter((x) => x.etat === 'manquant').length, trous = trousDeSolde(tous).filter((t) => dansPeriode(t.avant) || dansPeriode(t.apres));
    const lignes = calendrier.map((m) => ({ m, cases: m.cases.map(place).join('') })).filter((x) => x.cases);
    return `<section class="bloc" style="margin-bottom:28px"><h2>${esc(c.nom)}</h2>
    ${manquants && M.maj ? `<div class="ligne"><span class="fort-t" style="color:var(--regler)">${pluriel(manquants, 'relevé manquant', 'relevés manquants')}</span>${btn('Ouvrir le site de la banque', 'banque', { banque: c.id.startsWith('bnp') ? 'bnp' : 'ce' })}</div>` : ''}
    ${trous.map((t) => `<p class="alerte">${t.apres.debut > t.avant.fin ? `Il manque sans doute le relevé du ${dateFr(t.apres.debut)}` : `Un relevé manque sans doute entre le ${dateFr(t.avant.fin)} et le ${dateFr(t.apres.fin)}`} : le solde a changé de ${euros(t.ecart)} sans explication.</p>`).join('')}${c.rythme === 'aucun' ? '<p class="doux">La banque ne fait un relevé de ce compte que s’il y a eu une opération : un mois absent n’est pas forcément un oubli.</p>' : ''}
    ${lignes.length ? `<div>${lignes.map(({ m, cases }) => `<div class="mois"><h3>${nomMois(m.mois)}</h3><div class="releves">${cases}</div></div>`).join('')}</div>` : `<p class="doux">${tous.length ? 'Aucun relevé ne correspond.' : 'Aucun relevé importé.'}</p>`}</section>`;
  }).join('');
  return `${html}${inconnus.length ? `<details class="bloc"${inconnus.length <= 12 ? ' open' : ''}><summary><h2>À classer : ${pluriel(inconnus.length, 'fichier')}</h2></summary><p class="doux">Documents du dossier Banques que le programme ne reconnaît pas comme des relevés : souvent des scans ou des courriers. Si un vrai relevé figure ici, créez son fichier d’aide.</p><ul class="simple">${inconnus.map((f) => `<li class="ligne"><button type="button" class="lien libelle" data-a="ouvrir" data-chemin="${esc(f.chemin)}">${esc(f.relatif)}</button><button type="button" class="lien" style="flex:none" data-a="aide" data-chemin="${esc(f.chemin)}">Fichier d’aide</button></li>`).join('')}</ul></details>` : ''}`;
}

// ---------- Classement ----------

// saisies : ce que vous tapez avant de valider ; decochees : lignes à ne pas classer cette fois ; confirme : lot dont l'effacement attend une réponse.
const K = { annee: '', saisies: {}, decochees: new Set(), ouverts: new Set(), confirme: '', echecs: [], tout: false };
const anneeClassement = () => { const l = anneesClassables(), a = aujourdhui().slice(0, 4); return K.annee || (l.includes(a) ? a : l[0] ?? a); };
const dossierEtNom = (relatif, annee) => { const p = relatif.split(/[\\/]/), nom = p.pop(); return [p.join(' › ').replace(`Pro › ${annee} › `, ''), nom]; };
const montantSaisi = (t) => { const n = Number(String(t).replace(/[\s€]/g, '').replace(',', '.')); return n > 0 ? Math.round(n * 100) : null; };

function formulaireCorrection({ id, date, fournisseur, montant }, fichier, doute, boutons = '') {
  const s = K.saisies[id] ?? {}, repris = fournisseur ? '' : fournisseurRetenu(M.docsParId.get(id));
  if (repris && doute === 'Fournisseur inconnu') doute = 'Fournisseur à confirmer';
  return `<form class="correction" data-form="correction" data-doc="${id}"><div class="libelle">${fichier}<br><span class="fort-t" style="color:var(--regler)">${esc(doute)}</span></div>
    <label>Date<input type="date" name="date" required value="${esc(s.date ?? date ?? '')}"></label><label>Fournisseur<input name="fournisseur" required maxlength="60" value="${esc(s.fournisseur ?? (fournisseur || repris))}"></label><label>Montant<input name="montant" required inputmode="decimal" value="${esc(s.montant ?? (montant ? chercheMontant(montant) : ''))}"></label>
    <div class="boutons"><button class="btn fort">C’est bon</button>${boutons}</div></form>`;
}

const reliee = (id) => { const l = Object.entries(M.e.liens).find((x) => x.includes(id)); return l && M.docsParId.get(l[0] === id ? l[1] : l[0]); };
function formulairePaire({ ticket, facture, fournisseur }) {
  const ligne = (t, d) => `<div><b>${t}</b> : <button type="button" class="lien" data-a="ouvrir" data-chemin="${esc(d.chemin)}">${esc(d.nom)}</button> <span class="doux">${d.date ? dateFr(d.date) : 'date illisible'}</span></div>`;
  return `<form class="correction" data-form="paire" data-doc="${ticket.id}" data-facture="${facture.id}"><div class="libelle"><p class="fort-t nb" style="text-align:left">${euros(ticket.total.montant)}</p>${ligne('Ticket CB', ticket)}${ligne('Facture', facture)}</div>
    <label>Fournisseur<input name="fournisseur" required maxlength="60" value="${esc(K.saisies[ticket.id]?.fournisseur ?? (fournisseur || fournisseurRetenu(ticket) || fournisseurRetenu(facture)))}"></label>
    <div class="boutons"><button class="btn fort">Oui, ensemble</button>${btn('Non, deux achats différents', 'pas-ensemble', { ticket: ticket.id, facture: facture.id })}</div></form>`;
}

function classement() {
  const annee = anneeClassement(), l = propositions(annee);
  if (!l) { if (M.maj && M.racine?.factures) chargerDossiers(annee).then(rafraichir); return '<p>Lecture des dossiers…</p>'; }
  const { paires } = l, enPaire = new Set(paires.flatMap((p) => [p.ticket.id, p.facture.id]));
  const pretes = l.filter((p) => p.sur && !enPaire.has(p.id)), doutes = l.filter((p) => !p.sur && !enPaire.has(p.id)), cochees = pretes.filter((p) => !K.decochees.has(p.id));
  const scans = M.docs.filter((d) => d.scan && !d.scanLu).length, laissees = M.docs.filter((d) => M.e.laissees[d.id]).length;
  const fichier = (p, relatif) => { const [d, n] = dossierEtNom(relatif, annee); return `<button type="button" class="lien" data-a="ouvrir" data-chemin="${esc(p.chemin)}">${esc(n)}</button><br><span class="doux">${esc(d)}</span>`; };
  const nouveau = (p) => { const [d, n] = dossierEtNom(p.vers, annee); return `<b>${esc(n)}</b><br><span class="doux">${esc(d)}${p.garder ? ' · copie, l’original reste dans Facturettes' : ''}</span>`; };
  return `<div class="filtres"><label>Année<select data-k="annee">${[...new Set([annee, ...anneesClassables()])].map((a) => option(a, a, annee)).join('')}</select></label></div>
  <p style="margin-bottom:22px">Rien ne change avant votre clic. Chaque original est mis de côté dans « Originaux à vérifier », et vous pouvez revenir en arrière.${scans ? ` ${pluriel(scans, 'scan')} encore en lecture.` : ''}</p>
  ${K.echecs.length ? `<div class="alerte" style="margin-bottom:22px"><p class="fort-t">${pluriel(K.echecs.length, 'fichier')} laissé tel quel</p>${K.echecs.map((x) => `<p class="libelle">${esc(x.de)} : ${esc(x.erreur)}</p>`).join('')}</div>`.replace(/(\d+ fichiers) laissé tel quel/, '$1 laissés tels quels') : ''}
  ${paires.length ? `<section class="bloc" style="margin-bottom:32px"><h2>Ces deux pièces vont ensemble ? ${paires.length}</h2><p class="doux">Un ticket CB et une facture du même montant, à des dates proches. « Oui » garde les deux pour la même dépense, dans le même dossier, sous le fournisseur écrit ici.</p><div>${paires.map(formulairePaire).join('')}</div></section>` : ''}
  <section class="bloc" style="margin-bottom:32px"><h2>À vérifier : ${doutes.length}</h2>${doutes.length ? `<p class="doux">Ouvrez la pièce, corrigez si besoin, puis cliquez sur « C’est bon » pour une facture, ou sur « C’est un ticket CB » : la facture vous sera alors réclamée. Le fichier ne change pas encore : la pièce attend dans « Prêts à classer ». Vous ne savez pas ? Ne cliquez sur rien, elle reste ici.</p><div>${doutes.slice(0, K.tout ? undefined : 40).map((p) => {
    return formulaireCorrection(p, fichier(p, p.de), p.doute, `<button class="btn" name="nature" value="ticket">C’est un ticket CB</button>${btn('Ne pas renommer ce fichier', 'laisser', { doc: p.id })}`);
  }).join('')}</div>${doutes.length > 40 && !K.tout ? `<div class="boutons">${btn(`Afficher les ${doutes.length}`, 'tout-verifier')}</div>` : ''}` : '<p class="doux">Rien à vérifier.</p>'}${laissees ? `<div class="boutons">${btn(`Revoir ${laissees > 1 ? `les ${laissees} fichiers à ne pas renommer` : 'le fichier à ne pas renommer'}`, 'relaisser')}</div>` : ''}${Object.keys(M.e.refus).length ? `<div class="boutons">${btn('Revoir les pièces que j’ai séparées', 'reunir')}</div>` : ''}</section>
  <section class="bloc" style="margin-bottom:32px"><h2>Prêts à classer : ${pretes.length}</h2>${pretes.length ? `<p class="doux">Rien n’est encore renommé. Les fichiers ne changent qu’avec le bouton ci-dessous.</p><div class="boutons">${btn(M.avancement ? 'Lecture en cours, un instant' : `Classer ${pluriel(cochees.length, 'fichier')}`, 'classer', {}, true).replace('>', M.avancement || !cochees.length ? ' disabled>' : '>')}${btn(cochees.length ? 'Tout décocher' : 'Tout cocher', 'cocher')}</div>
  <div class="tableau"><table><thead><tr><th></th><th>Nom actuel</th><th>Nouveau nom</th></tr></thead><tbody>${pretes.map((p) => `<tr><td><label class="case"><input type="checkbox" data-coche="${p.id}" aria-label="Classer ${esc(p.de)}"${K.decochees.has(p.id) ? '' : ' checked'}></label></td><td class="libelle">${fichier(p, p.de)}</td><td class="libelle">${nouveau(p)}${M.e.corrections[p.id] ? `<br><button type="button" class="lien" data-a="recorriger" data-doc="${p.id}">Revoir ma réponse</button>${reliee(p.id) ? `<br><span class="doux">Avec ${esc(reliee(p.id).nom)}</span>` : M.docsParId.get(p.id)?.ticketCarte ? '<br><span class="doux">Ticket CB</span>' : `<br><button type="button" class="lien" data-a="nature" data-doc="${p.id}" data-nature="ticket">C’est un ticket CB</button>`}` : ''}</td></tr>`).join('')}</tbody></table></div>` : '<p class="doux">Aucun nouveau nom à proposer.</p>'}</section>
  ${historique()}${outils.sauvegarde()}`;
}

function historique() {
  const lots = [...M.e.classements].reverse(), faits = lots.filter((c) => c.actions.some((a) => a.etat !== 'annule'));
  if (!lots.length) return '';
  return `<section class="bloc"><h2>Classements déjà faits</h2>
  ${faits.length ? `<label class="case"><input type="checkbox" data-k="seul"${rangementSeul.lire() ? ' checked' : ''}> Ranger seul les nouvelles factures de l’année depuis cet ordinateur, et me demander seulement en cas de doute</label>${rangementSeul.ailleurs() ? '<p class="doux">Un autre de vos ordinateurs s’en charge déjà. Cochez pour le faire depuis celui-ci à sa place.</p>' : ''}` : ''}
  ${lots.map((c) => {
    const actifs = c.actions.filter((a) => !a.etat), originaux = actifs.filter((a) => a.original), effaces = c.actions.filter((a) => a.etat === 'efface').length;
    return `<details class="ligne" style="display:block" data-lot="${c.lot}"${K.ouverts.has(c.lot) ? " open" : ""}><summary><span><b>${dateFr(c.le.slice(0, 10))}</b> : ${pluriel(c.actions.filter((a) => a.etat !== 'annule').length, 'fichier classé', 'fichiers classés')} pour ${esc(c.annee)}${c.auto ? ', rangement automatique' : ''}${originaux.length ? `. ${pluriel(originaux.length, 'original gardé', 'originaux gardés')}` : ''}${effaces ? `. ${pluriel(effaces, 'original effacé', 'originaux effacés')}` : ''}${actifs.length || effaces ? '' : '. Tout est revenu comme avant'}</span></summary>
    <div class="tableau"><table><thead><tr><th>Ancien nom</th><th>Nom actuel</th></tr></thead><tbody>${c.actions.map((a) => { const d = M.docsParId.get(a.id), n = dossierEtNom(a.vers, c.annee); return `<tr><td class="libelle">${esc(dossierEtNom(a.de, c.annee).join(' › '))}</td><td class="libelle">${a.etat === 'annule' ? '<span class="doux">Ancien nom remis</span>' : `${d ? `<button type="button" class="lien" data-a="ouvrir" data-chemin="${esc(d.chemin)}">${esc(n[1])}</button>` : esc(n[1])}<br><span class="doux">${esc(n[0])}</span>`}</td></tr>`; }).join('')}</tbody></table></div>
    ${K.confirme === c.lot ? `<div class="alerte"><p>Effacer définitivement ${originaux.length > 1 ? `les ${originaux.length} originaux` : 'l’original'} ? Les factures classées restent. Vous ne pourrez plus revenir aux anciens noms.</p><div class="boutons">${btn('Oui, effacer', 'effacer-originaux', { lot: c.lot }, true)}${btn('Non, les garder', 'confirmer', { lot: '' })}</div></div>`
    : `<div class="boutons">${originaux.length ? `${btn('Voir les originaux', 'voir-originaux', { original: originaux[0].original })}${btn('J’ai vérifié, effacer les originaux', 'confirmer', { lot: c.lot })}` : ''}${actifs.length ? btn('Remettre les anciens noms', 'annuler-lot', { lot: c.lot }) : ''}</div>`}</details>`;
  }).join('')}</section>`;
}

// ---------- Réglages ----------

function partage() {
  const p = M.partage;
  if (!M.e.reglages.racine) return '<p>Choisissez d’abord votre dossier Comptabilité.</p>';
  if (p?.erreur) return `<p class="alerte">Le partage n’a pas marché : ${esc(p.erreur)}. Vos réponses sont gardées sur cet ordinateur.</p>`;
  if (!p) return '<p>Le partage passe par iCloud Drive, et votre dossier Comptabilité n’y est pas. Vos réponses restent sur cet ordinateur.</p>';
  const heure = `${p.le.getHours()} h ${String(p.le.getMinutes()).padStart(2, '0')}`;
  return `<p>${p.autres ? `Vos réponses sont partagées avec ${pluriel(p.autres, 'autre ordinateur', 'autres ordinateurs')}.` : 'Vos réponses sont prêtes à être partagées. Aucun autre ordinateur ne s’est encore présenté.'} Dernier passage à ${heure}.</p>
  ${p.attente ? '<p class="doux">iCloud n’a pas fini de télécharger les réponses de l’autre ordinateur.</p>' : ''}
  ${p.desaccords.length ? `<p class="alerte">Deux versions d’un même journal se contredisent (${esc(p.desaccords.join(', '))}). Rien n’a été remplacé.</p>` : ''}
  <p class="doux libelle">Dossier : ${esc(p.dossier)}. Ne le supprimez pas et ne le renommez pas.</p>`;
}

function reglages() {
  const e = M.e;
  return `<div class="colonnes"><div class="large">
  <section class="bloc"><h2>Dossier Comptabilité</h2><p class="libelle">${esc(e.reglages.racine || 'Pas encore choisi')}</p>${M.racine ? `<p class="doux">Factures : ${M.racine.factures ? 'trouvé' : 'introuvable'}. Banques : ${M.racine.banques ? 'trouvé' : 'introuvable'}. Rien n’y change sans votre accord.</p>` : ''}<div class="boutons">${btn('Choisir le dossier', 'dossier')}</div></section>
  <section class="bloc"><h2>Aucune facture attendue</h2><p>Une dépense dont le libellé contient ces mots n’est jamais réclamée.</p><div>${e.regles.map((r) => `<label class="case ligne" style="justify-content:flex-start"><input type="checkbox" data-regle="${esc(r.mots)}"${r.actif !== false ? ' checked' : ''}><span class="fort-t">${esc(r.mots)}</span><span class="doux">${esc(r.raison)}</span></label>`).join('')}</div>
  <form class="filtres" data-form="regle"><label style="flex:1 1 200px">Ajouter des mots du libellé<input name="mots" required minlength="3"></label><button class="btn">Ajouter</button></form></section>
  </div><div class="etroite">
  <section class="bloc"><h2>Début du suivi</h2><label class="champ">Rien n’est demandé avant cette date<input type="date" data-r="debutSuivi" value="${e.reglages.debutSuivi}" min="2002-01-01" max="${aujourdhui()}"></label></section>
  <section class="bloc"><h2>Partage entre PC et Mac</h2>${partage()}</section>
  <section class="bloc"><h2>Rythme des relevés</h2>${comptesSuivis(e).map((c) => `<label class="champ">${esc(c.nom)}<select data-rythme="${c.id}">${[['decade', 'Tous les dix jours'], ['mois', 'Chaque mois'], ['aucun', 'Pas de rappel']].map(([k, t]) => `<option value="${k}"${c.rythme === k ? ' selected' : ''}>${t}</option>`).join('')}</select></label>`).join('')}</section>
  <section class="bloc"><h2>Numéros reconnus</h2>${Object.keys(e.numeros).length ? Object.entries(e.numeros).filter(([n]) => !n.startsWith('fichier:')).map(([n, id]) => `<label class="champ">${esc(n.replace(/^dossier:/, 'Dossier '))}<select data-numero="${esc(n)}">${comptesSuivis(e).map((c) => `<option value="${c.id}"${id === c.id ? ' selected' : ''}>${esc(c.court)}</option>`).join('')}<option value="ignorer"${id === 'ignorer' ? ' selected' : ''}>Ne pas suivre</option></select></label>`).join('') : '<p class="doux">Aucun pour l’instant.</p>'}</section>
  </div></div>`;
}

// ---------- Fiche d'une opération ----------

const F = { op: null, doc: null, choisir: false, joindre: false, cherche: '', serie: null, vues: [], jeton: 0 };
function ouvrirFiche(id, serie = null) { F.serie = serie; F.vues = []; allerFiche(id); if (!$('#fiche').open) $('#fiche').showModal(); }
function allerFiche(id) { F.op = id; F.doc = M.statuts.get(id)?.doc ?? null; F.choisir = F.joindre = false; F.nommer = null; F.cherche = ''; fiche(); }

/** Ce que les factures déjà rattachées n'expliquent pas dans le montant payé. */
const resteAPayer = (o) => Math.abs(o.montant) - piecesDe({ ...M.statuts.get(o.id), ticket: null }).reduce((t, id) => t + (M.docsParId.get(id)?.total?.montant ?? 0), 0);
/** Une facture et le ticket CB du même achat, au même montant. */
const ensemble = (a, b) => !!a?.total && a.total.montant === b?.total?.montant && !!a.ticketCarte !== !!b.ticketCarte && !a.depot && !b.depot;
/** La facture libre qui fait tout juste le compte avec la pièce proposée : assurance, livraison, deuxième colis. */
function complement(o, d) {
  const reste = Math.abs(o.montant) - d.total.montant, u = docsUtilises(), l = reste <= 0 ? [] : M.docs.filter((x) => x.id !== d.id && !u.has(x.id) && !x.depot && !x.ticketCarte && x.total?.montant === reste && x.date && Math.abs(ecartJours(x.date, d.date ?? jourOperation(o))) <= 15);
  return l.length === 1 ? l[0] : null;
}

function listePieces(o) {
  const parId = new Map(M.e.operations.map((x) => [x.id, x])), prises = new Map();
  for (const [id, u] of docsUtilises()) if (u.op !== o.id && parId.has(u.op)) prises.set(id, parId.get(u.op));
  const l = proposerPieces({ op: o, docs: M.docs, exclues: new Set(F.joindre ? piecesDe(M.statuts.get(o.id)) : []), prises, cherche: F.cherche, manque: F.joindre ? resteAPayer(o) : 0 });
  return l.map(({ doc: d, raison, prise }) => `<button type="button" data-a="voir-piece" data-doc="${d.id}"><span class="libelle">${esc(d.fournisseur || d.nom)}<br><span class="doux">${d.date ? dateFr(d.date) : 'date illisible'}, ${esc(d.nom.slice(0, 50))}${d.ticketCarte ? ', ticket CB' : ''}${d.echeances?.length ? ', échéancier' : ''}</span>${raison ? `<br><b class="raison">${esc(raison)}</b>` : ''}${prise && !d.echeances?.length ? `<br><span class="doux">Déjà avec ${esc(direDepense(prise))}</span>` : ''}</span><span class="nb">${d.total ? euros(d.total.montant) : '—'}</span></button>`).join('')
    || `<p style="padding:12px">Aucune pièce trouvée dans Factures › Pro.${F.cherche ? ' Essayez un seul mot, ou le montant.' : ''}</p>`;
}
/** La dépense qui a déjà cette pièce, ou rien. Un échéancier sert à plusieurs. */
function dejaAvec(d, o) {
  const u = d && !d.echeances?.length && docsUtilises().get(d.id);
  return u && u.op !== o.id ? M.e.operations.find((x) => x.id === u.op) : null;
}
/** Une pièce que vous aviez choisie pour une autre dépense la quitte : sans cela, elle servirait deux fois. */
const liberer = (d, o) => (d.echeances?.length ? [] : Object.entries(M.e.decisions).filter(([op, x]) => op !== o.id && x.choix === 'piece' && x.doc === d.id).map(([op]) => ({ type: 'decision', op, choix: 'annuler' })));

/** Nom proposé pour une pièce sans fournisseur : celui déjà écrit pour le même magasin, sinon celui que la banque écrit. */
function nomPropose(d, o) {
  return d.fournisseur || fournisseurRetenu(d) || M.fournisseurs.get(o.id) || cleLibelle(o.libelle).toLowerCase().replace(/(^| )\p{L}/gu, (x) => x.toUpperCase());
}
/** Écrire ou corriger le fournisseur d'une pièce, sans quitter la dépense. */
function nommer(d, o, ouvert) {
  if (!ouvert && F.nommer !== d.id) return `<button type="button" class="lien" data-a="nommer" data-doc="${d.id}">${d.fournisseur ? 'Corriger le nom' : 'Écrire le fournisseur'}</button>`;
  return `<form class="bloc" data-form="fournisseur" data-doc="${d.id}"><label class="champ">Fournisseur${d.fournisseur ? '' : ' non reconnu, à écrire ou à confirmer'}<input name="fournisseur" required maxlength="60" value="${esc(nomPropose(d, o))}"></label><div class="boutons"><button type="submit">Retenir ce nom</button></div></form>`;
}

function fiche() {
  const o = M.e.operations.find((x) => x.id === F.op), s = M.statuts.get(F.op);
  if (!o || !s) return $('#fiche').close();
  const d = M.docsParId.get(F.doc), dep = o.montant < 0 || estVersementEspeces(o), cle = cleLibelle(o.libelle), propose = d && s.doc === d.id && s.statut === 'verifier', autre = d && s.doc !== d.id;
  const echeance = d && echeanceDe(o, d), ecart = !(autre && F.joindre) && (propose || autre) && dep && !echeance && d.total && d.total.montant !== Math.abs(o.montant) && [d.total.montant, Math.abs(o.montant)];
  const pourboire = ecart && modePaiement(o) === 'carte' && pourboireProbable(...ecart) && !achatEnLigne(o, d) ? ecart[1] - ecart[0] : 0;
  const aussi = ecart && propose && !autre && o.montant < 0 && complement(o, d);
  const joint = d && s.doc === d.id && M.docsParId.get(s.ticket), seul = d && s.doc === d.id && s.ticketSeul;
  const ailleurs = autre && dejaAvec(d, o);
  const ajout = autre && F.joindre, jointes = (s.jointes ?? []).map((id) => M.docsParId.get(id)), principale = M.docsParId.get(s.doc);
  const suite = F.serie ? F.serie.filter((id) => id !== o.id && M.statuts.get(id)?.statut === 'verifier').length : 0;
  $('#fiche').innerHTML = `<div class="fiche"><div class="gauche">
    <div style="display:flex;justify-content:space-between;gap:12px;align-items:flex-start"><h2 id="fiche-titre" class="nb">${euros(o.montant)}</h2>${btn('Fermer', 'fermer')}</div>
    <div>${marque(s.statut)} <span class="doux">${esc(s.raison || '')}</span></div>
    <dl><dt>Banque</dt><dd>${esc(o.libelle)}</dd><dt>Date à la banque</dt><dd>${dateFr(o.date)}</dd>${o.dateAchat && o.dateAchat !== o.date ? `<dt>Achat</dt><dd>${dateFr(o.dateAchat)}</dd>` : ''}<dt>Compte</dt><dd>${esc(nomCompte(o.compte))}</dd>
    ${d ? `<dt>Fournisseur</dt><dd>${d.fournisseur ? `<b>${esc(d.fournisseur)}</b> ${F.nommer === d.id ? '' : nommer(d, o)}` : 'non reconnu'}</dd><dt>Fichier</dt><dd class="doux libelle">${esc(d.nom)}</dd><dt>Date lue</dt><dd>${d.date ? dateFr(d.date) : 'illisible'}</dd>${d.prelevement ? `<dt>À prélever</dt><dd>au plus tard le ${dateFr(d.prelevement)}</dd>` : ''}${echeance ? `<dt>Échéance</dt><dd class="fort-t">${euros(echeance.montant)}, prévue le ${dateFr(echeance.date)}</dd>` : `<dt>Total lu</dt><dd class="fort-t">${d.total ? euros(d.total.montant) : 'illisible'}</dd>`}${carteDuDoc(d)?.connue ? `<dt>Carte</dt><dd class="nb" style="text-align:left">${numeroCarte(carteDuDoc(d).carte)}</dd>` : ''}` : ''}</dl>
    ${d && !d.depot && dep && !F.choisir && (!d.fournisseur || F.nommer === d.id) ? nommer(d, o, true) : ''}
    ${joint ? `<p>Ticket de carte joint : <button type="button" class="lien" data-a="ouvrir" data-chemin="${esc(joint.chemin)}">${esc(joint.nom)}</button></p><div>${btn('Séparer : deux achats différents', 'pas-ensemble', { ticket: joint.id, facture: d.id })}</div>` : ''}
    ${jointes.length ? `<div class="bloc" id="jointes"><p class="fort-t">${jointes.length > 1 ? 'Factures jointes' : 'Facture jointe'} à ce paiement</p>${jointes.map((j) => `<div class="ligne"><div class="libelle"><b>${esc(j.fournisseur || 'Fournisseur non reconnu')}</b>, ${j.total ? euros(j.total.montant) : 'montant illisible'}<br><button type="button" class="lien" data-a="ouvrir" data-chemin="${esc(j.chemin)}">${esc(j.nom)}</button><br>${nommer(j, o)}</div>${btn('Détacher', 'detacher', { doc: j.id })}</div>`).join('')}<p class="doux">${resteAPayer(o) === 0 ? 'Ensemble, elles font le montant payé.' : 'Le montant compté reste celui de la banque.'}</p></div>` : ''}
    ${seul ? `<div class="bloc"><p class="fort-t">Ticket seul</p><p class="doux">C’est un ticket CB, pas la facture. Elle vous est réclamée dans « À faire ». Une fois scannée, elle viendra ici et le ticket restera joint.</p><div class="boutons">${btn('Le ticket suffit', 'nature', { doc: d.id, nature: 'suffit' })}${btn('C’est la facture', 'nature', { doc: d.id, nature: 'facture' })}</div></div>`
      : d && dep && !d.depot && s.doc === d.id && o.montant < 0 ? `<div>${btn(d.ticketSuffit ? 'Attendre quand même la facture' : 'C’est un ticket CB', 'nature', { doc: d.id, nature: 'ticket' })}</div>` : ''}
    ${ecart ? `<div class="deux-montants"><div>Lu sur la pièce<b class="nb">${euros(ecart[0])}</b></div><div>Payé à la banque<b class="nb">${euros(ecart[1])}</b></div></div><p class="doux">${aussi ? `Avec ${esc(aussi.fournisseur || aussi.nom)}, ${euros(aussi.total.montant)}, le ${dateFr(aussi.date)}, le compte est exact.` : pourboire ? 'Un pourboire ou une erreur au moment du scan peut l’expliquer. Le fichier n’est pas modifié.' : 'Une autre facture (assurance, livraison) ou une erreur de lecture peut l’expliquer. Le fichier n’est pas modifié.'}</p>` : ''}
    ${ailleurs ? `<p class="bloc">Cette pièce est déjà avec une autre dépense : ${esc(direDepense(ailleurs))}. Si vous la prenez ici, l’autre sera de nouveau à justifier.</p>` : ''}
    ${ajout ? `<p class="doux">${ensemble(d, principale) ? 'Même montant : la facture et son ticket CB, gardés ensemble pour ce paiement.' : d.total && d.total.montant === resteAPayer(o) ? `Avec celle de ${esc(principale?.fournisseur || principale?.nom || 'la dépense')}, ${euros(principale?.total?.montant ?? 0)}, le compte est exact : ${euros(Math.abs(o.montant))}.` : `Cette facture accompagnera celle de ${esc(principale?.fournisseur || principale?.nom || 'la dépense')}, sans s’ajouter au montant payé.`}</p><div class="boutons">${btn(ailleurs ? 'La déplacer vers ce paiement' : 'Ajouter à ce paiement', 'joindre', {}, !ailleurs)}${btn('Retour', 'retour')}</div>` : dep ? `<div class="boutons">
      ${aussi ? btn(`Voir l’autre facture, ${euros(aussi.total.montant)}`, 'voir-aussi', { doc: aussi.id }, true) : ''}
      ${pourboire ? btn(`C’est un pourboire de ${euros(pourboire)}`, 'decider', { choix: 'piece', corriger: 1, pourboire }, !aussi) : ''}
      ${ecart ? btn(`Montant mal lu, retenir ${euros(ecart[1])}`, 'decider', { choix: 'piece', corriger: 1 }, !pourboire && !aussi && ecart[0] > ecart[1]) : ''}
      ${propose || autre ? btn(ecart ? 'C’est la bonne, garder les deux montants' : 'C’est la bonne', 'decider', { choix: 'piece' }, !ecart) : ''}
      ${autre && principale && !principale.depot && !principale.ticketCarte && !principale.echeances?.length && o.montant < 0 ? btn('C’est la bonne, et joindre l’autre', 'decider', { choix: 'piece', joindre: s.doc }) : ''}
      ${d && !autre && s.statut !== 'aucun' ? btn('Ce n’est pas elle', 'decider', { choix: 'rejet' }) : ''}
      ${btn(d ? 'Choisir une autre pièce' : 'Choisir une pièce', 'choisir', {}, !d && s.statut === 'manquant')}
      ${d && !autre && !d.depot && o.montant < 0 ? btn('Ajouter une autre facture', 'choisir', { joindre: 1 }) : ''}
      ${['manquant', 'verifier'].includes(s.statut) ? btn('Ticket perdu', 'decider', { choix: 'perdu' }) : ''}
      ${s.statut === 'aucun' && !s.parVous ? btn('Attendre une facture', 'decider', { choix: 'attendue' }) : ''}
      ${s.parVous || M.e.decisions[o.id]?.choix ? btn('Annuler ma réponse', 'decider', { choix: 'annuler' }) : ''}</div>
    ${F.choisir ? `<label class="champ">${F.joindre ? 'Chercher la facture à ajouter' : 'Chercher une pièce'}<input type="search" id="cherche-piece" value="${esc(F.cherche)}" placeholder="Fournisseur, montant ou mot de la facture"></label><div class="choix-piece" id="pieces">${listePieces(o)}</div>` : ''}
    ${['manquant', 'verifier'].includes(s.statut) && !F.choisir ? `<div class="bloc"><p class="fort-t">Cette dépense n’a jamais de facture ?</p>${cle ? `<label class="case"><input type="checkbox" id="toujours"> Retenir pour tous les libellés avec « ${esc(cle)} »</label>` : ''}<div>${btn('Pas de facture attendue', 'decider', { choix: 'aucun' })}</div></div>` : ''}` : ''}
    ${F.serie ? `<div class="boutons">${F.vues.length ? btn('Revenir à la précédente', 'precedente') : ''}${btn(suite ? `Passer à la suivante (${suite})` : 'Terminer', 'suivante')}</div>` : ''}
  </div><div class="apercu" id="apercu">${d ? '<p class="doux">Ouverture de la pièce…</p>' : `<p class="doux">${dep ? 'Aucune pièce rattachée.' : 'Aucune pièce attendue pour une recette.'}</p>`}</div></div>`;
  if (d) apercu(d);
}

async function apercu(d) {
  const jeton = ++F.jeton, zone = $('#apercu');
  try {
    const pdf = await ouvrirPdf(await api.lire(d.chemin));
    try {
      if (jeton !== F.jeton) return;
      zone.innerHTML = `<div class="boutons" style="padding-bottom:12px">${btn('Lire en grand', 'ouvrir', { chemin: d.chemin })}${btn('Voir dans le dossier', 'montrer', { chemin: d.chemin })}</div>`;
      for (let n = 1; n <= Math.min(pdf.numPages, 5); n++) { const t = await dessiner(pdf, n, 1100); if (jeton !== F.jeton) return; zone.append(t); }
    } finally { pdf.destroy(); }
  } catch (err) { if (jeton === F.jeton) zone.innerHTML = `<p>Cette pièce ne s’ouvre pas : ${esc(err?.message ?? err)}</p>`; }
}

// ---------- Liseuse, dans le programme ----------

const liseuse = creerLiseuse({
  dialogue: $('#lecteur'), racine: () => M.e.reglages.racine, notes: (chemin) => lignesLues(chemin) + changerDePlace(chemin), dire: (t) => dire(t), geste,
  mouvements: () => M.racine?.factures && { lots: [...M.e.classements, ...M.e.deplacements].sort((a, b) => a.le.localeCompare(b.le)), factures: M.racine.factures, originaux: `${M.e.reglages.racine}/Originaux à vérifier` },
  surReperes: () => rafraichir(),
  infos: (chemin) => {
    const d = M.docs.find((x) => x.chemin === chemin), r = !d && M.releves.find((f) => f.chemin === chemin)?.resultats.find((x) => x.fin);
    if (d) return { date: d.date ?? undefined, detail: [d.fournisseur, d.date && dateFr(d.date), d.total && euros(d.total.montant)].filter(Boolean).join(', ') };
    return r ? { date: r.fin, detail: `relevé au ${dateFr(r.fin)}` } : {};
  },
});

// Les repères suivent les factures que le programme renomme ou déplace, ici ou sur un autre ordinateur.
let mouvementsVus = null;
async function suivreReperes() {
  if (!M.maj || !M.racine?.factures) return;
  const vus = JSON.stringify([M.e.classements.map((c) => c.actions.map((a) => a.etat ?? 0)), M.e.deplacements.map((d) => !!d.annule)]);
  if (vus === mouvementsVus) return;
  mouvementsVus = vus;
  try { await liseuse.rattacher(); } catch (err) { mouvementsVus = null; console.error(err); }
}

/** Une facture ouverte peut passer dans Pro, Perso ou SCI. */
function changerDePlace(chemin) {
  const p = placeDansFactures(chemin);
  return p ? `<div class="place"><span class="doux">Rangée dans ${p.famille}. Ce n’est pas la bonne place ?</span>${Object.keys(FAMILLES).filter((f) => f !== p.famille).map((f) => btn({ Pro: 'C’est une facture pro', Perso: 'C’est une facture perso', SCI: 'C’est une facture de la SCI' }[f], 'deplacer', { chemin, famille: f })).join('')}</div>` : '';
}
function piecesDeplacees() {
  const l = M.e.deplacements.filter((d) => !d.annule).reverse();
  return l.length ? `<details class="bloc" id="deplacees"${V.deplacees ? ' open' : ''}><summary><h2>Factures changées de dossier : ${l.length}</h2></summary><p class="doux">« Annuler » remet le fichier à sa place d’avant.</p>${l.map((d) => { const a = d.actions[0]; return `<div class="ligne"><div class="libelle"><b>${esc(a.vers.split('/').at(-1))}</b><br><span class="doux">${esc(a.de.split('/').slice(0, -1).join(' › '))}, passée dans ${esc(a.vers.split('/').slice(0, -1).join(' › '))} le ${dateFr(d.le.slice(0, 10))}</span></div>${btn('Annuler', 'annuler-deplacement', { lot: d.lot })}</div>`; }).join('')}</details>` : '';
}

/** Pour un relevé mal lu : ce que le programme a compris, à comparer avec la page. */
function lignesLues(chemin) {
  const mal = (fichierDe(chemin)?.resultats ?? []).filter((r) => r.controle === 'ecart');
  return mal.map((r) => `<details class="lues"><summary>Ce que le programme a lu, compte n° ${esc(r.numero ?? 'inconnu')} : écart de ${euros(Math.abs(r.ecart))}</summary><div class="tableau"><table><tbody><tr><td></td><td>Solde de départ</td><td class="nb">${euros(r.soldeDebut)}</td></tr>${r.operations.map((o) => `<tr><td>${dateCourte(o.date)}</td><td class="libelle">${esc(o.libelle)}</td><td class="nb">${euros(o.montant)}</td></tr>`).join('')}<tr><td></td><td>Solde de fin</td><td class="nb">${euros(r.soldeFin)}</td></tr></tbody></table></div></details>`).join('');
}

// ---------- Activité ----------

const activite = creerActivite({ M, noter, rendre: () => rendre(), dire: (t) => dire(t), aller: () => actions.onglet({ o: 'activite' }), esc, btn, option: (v, t, choisi) => option(v, t, choisi), pluriel, aujourdhui });

// ---------- Impôts ----------

const impots = creerImpots({ M, nomCompte, noter, rendre: () => rendre(), dire: (t) => dire(t), chercher2035, esc, btn, option: (v, t, choisi) => option(v, t, choisi), pluriel, aujourdhui });

// ---------- Procédures ----------

const procedures = creerProcedures({
  M, mails, api, noter, rendre: () => rendre(), dire: (t) => dire(t), aller: () => actions.onglet({ o: 'procedures' }), esc, btn, option: (v, t, choisi) => option(v, t, choisi), pluriel, aujourdhui,
  // Une pièce rangée hors de Comptabilité s'ouvre dans le programme habituel de l'ordinateur.
  ouvrir: (chemin) => actions[/^[\\/]/.test(chemin.split(M.e.reglages.racine)[1] ?? '') ? 'ouvrir' : 'dehors']({ chemin }),
});

// ---------- Mails ----------

const outils = creerOutils({
  M, telecharges, api, noter, rendre: () => rendre(), dire: (t) => dire(t), esc, btn, pluriel,
  chemin: (relatif) => { const s = M.racine.factures.includes('\\') ? '\\' : '/'; return [M.racine.factures, ...relatif.split('/')].join(s); },
});
const courrier = creerMails({ aujourdhui, ranger: () => outils.ranger(),
  M, mails, api, noter, rendre: () => rendre(), dire: (t) => dire(t), esc, btn, option: (v, t, choisi) => option(v, t, choisi), pluriel,
  aller: () => { V.onglet = 'pro'; V.rubrique = 'mails'; rendre(); scrollTo(0, 0); },
  chemin: (relatif) => { const s = M.racine.factures.includes('\\') ? '\\' : '/'; return [M.racine.factures, ...relatif.split('/')].join(s); },
});

// ---------- Impression ----------

const impression = creerImpression({ aujourdhui,
  M, mails, api, noter, rendre: () => rendre(), dire: (t) => dire(t), esc, btn, option: (v, t, choisi) => option(v, t, choisi), pluriel,
  aller: () => { V.onglet = 'pro'; V.rubrique = 'impression'; rendre(); scrollTo(0, 0); },
});

// ---------- Réponses en série ----------

const series = creerSeries({ M, operations: suivies, noter, rendre: () => rendre(), dire: (t) => dire(t), esc, btn, pluriel });

// ---------- Actions ----------

let minuterie;
function dire(t) { $('#message').textContent = t; clearTimeout(minuterie); minuterie = setTimeout(() => { $('#message').textContent = ''; }, 6000); }
const fichierDe = (chemin) => M.releves.find((f) => f.chemin === chemin);

const actions = {
  onglet: ({ o }) => { V.onglet = o; V.tout = false; rendre(); $('#vue').focus({ preventScroll: true }); scrollTo(0, 0); },
  rubrique: ({ r }) => { V.rubrique = r; V.tout = false; rendre(); },
  liste: ({ statut }) => { Object.assign(V, { onglet: 'pro', rubrique: 'operations', statut, mois: '', compte: '', fournisseur: '', mode: '', cherche: '', tout: false }); rendre(); scrollTo(0, 0); },
  'en-serie': () => { V.onglet = 'pro'; V.rubrique = 'series'; rendre(); scrollTo(0, 0); },
  tickets: () => { Object.assign(V, { onglet: 'pro', rubrique: 'factures', mois: '', compte: '', fournisseur: '', etat: 'tickets', cherche: '', tout: false }); rendre(); scrollTo(0, 0); },
  async nature({ doc, nature }) {
    await noter({ type: 'nature', doc, nature });
    if ($('#fiche').open) allerFiche(F.op);
    else dire({ ticket: 'C’est noté : la facture vous sera réclamée.', suffit: 'C’est noté : la facture ne sera pas réclamée.', facture: 'C’est noté : cette pièce est la facture.' }[nature]);
  },
  statut: ({ statut }) => { V.statut = V.statut === statut ? '' : statut; rendre(); },
  async carte({ carte, compte }) { await noter({ type: 'carte', carte, a: compte || null }); dire(compte ? `C’est noté pour la carte ${numeroCarte(carte)}.` : 'Le programme décide d’après les paiements.'); },
  async cote({ doc, actif }) { await noter({ type: 'cote', doc, actif: actif !== 'non' }); dire(actif === 'non' ? 'Le ticket est de nouveau à contrôler.' : 'Mis de côté. Vous le retrouverez dans Pro › Factures, « Tickets mis de côté ».'); },
  controler: () => { actions.effacer(); V.etat = 'controler'; V.rubrique = 'factures'; actions.onglet({ o: 'pro' }); },
  effacer: () => { Object.assign(V, { mois: '', compte: '', fournisseur: '', mode: '', etat: '', cherche: '', tout: false }); rendre(); },
  'serie-liste': () => { const l = aVerifier().map((o) => o.id); if (l.length) ouvrirFiche(l[0], l); },
  tout: () => { V.tout = true; rendre(); },
  actualiser: () => passage(),
  async dossier() { const d = await api.choisirDossier(); if (d) { await noter({ type: 'reglage', valeurs: { racine: d } }); await passage(); } },
  async associer({ cle, compte }) { await noter({ type: 'numero', numero: cle, compte }); await importerReleves(); rendre(); },
  classement: () => { V.onglet = 'pro'; V.rubrique = 'classement'; rendre(); scrollTo(0, 0); },
  laisser: ({ doc }) => noter({ type: 'laisser', doc }),
  // La pièce reprend ce que le programme avait lu et revient dans « À vérifier ».
  recorriger: ({ doc }) => reprendre(doc),
  reunir: () => noter(...Object.keys(M.e.refus).map((k) => { const [ticket, facture] = k.split('|'); return { type: 'lien', ticket, facture }; })),
  async 'pas-ensemble'({ ticket, facture }) {
    await noter({ type: 'lien', ticket, facture, reponse: false });
    dire('C’est noté : ce sont deux achats différents.');
    if ($('#fiche').open) allerFiche(F.op);
  },
  relaisser: () => noter(...Object.keys(M.e.laissees).filter((id) => M.e.laissees[id]).map((doc) => ({ type: 'laisser', doc, actif: false }))),
  'tout-verifier': () => { K.tout = true; rendre(); },
  cocher: () => { const l = propositions(anneeClassement()).filter((p) => p.sur); K.decochees = new Set(l.every((p) => K.decochees.has(p.id)) ? [] : l.some((p) => !K.decochees.has(p.id)) ? l.map((p) => p.id) : []); rendre(); },
  async classer() {
    const annee = anneeClassement(), l = propositions(annee).filter((p) => p.sur && !K.decochees.has(p.id));
    await suivreLot(classer(annee, l), (n) => `${pluriel(l.length - n, 'fichier classé', 'fichiers classés')}.`);
  },
  confirmer: ({ lot }) => { K.confirme = lot; rendre(); },
  'annuler-lot': ({ lot }) => suivreLot(annulerClassement(lot), (n) => (n ? 'Une partie seulement a retrouvé son ancien nom.' : 'Les anciens noms sont remis.')),
  'effacer-originaux': ({ lot }) => { K.confirme = ''; return suivreLot(effacerOriginaux(lot), (n) => (n ? 'Une partie des originaux est gardée.' : 'Les originaux sont effacés.')); },
  'voir-originaux': ({ original }) => { const s = M.e.reglages.racine.includes('\\') ? '\\' : '/'; return api.montrer([M.e.reglages.racine, 'Originaux à vérifier', ...original.split(/[\\/]/)].join(s)); },
  banque: ({ banque }) => api.ouvrirBanque(banque),
  async reporter({ compte }) { await noter({ type: 'report', compte, jusquau: ajouterJours(aujourdhui(), 2) }); dire('Rappel repoussé de 2 jours.'); },
  recu: ({ compte, fin }) => noter({ type: 'recu', compte, fin }),
  ouvrir: ({ chemin }) => (/\.pdf$/i.test(chemin) ? liseuse.ouvrir(chemin) : actions.dehors({ chemin })),
  'a-traiter': () => liseuse.ouvrirATraiter(),
  async dehors({ chemin }) { await api.ouvrir(chemin); dire('Ouverture demandée. Si rien n’apparaît, utilisez « Voir dans le dossier ».'); },
  async deplacer({ chemin, famille }) {
    const vers = await deplacer(chemin, famille);
    $('#lecteur').close();
    V.deplacees = true;
    if ($('#fiche').open) allerFiche(F.op);
    dire(`Rangée dans Factures › ${vers.split('/').slice(0, -1).join(' › ')}. Pour annuler : Pro › Factures, en bas de la page.`);
  },
  async 'annuler-deplacement'({ lot }) { await annulerDeplacement(lot); dire('La facture est revenue à sa place.'); },
  'fermer-lecteur': () => $('#lecteur').close(),
  montrer: ({ chemin }) => api.montrer(chemin),
  async aide({ chemin }) { const c = await api.enregistrerAide(await aideReleve(fichierDe(chemin))); if (c) dire('Fichier d’aide enregistré. Les noms y sont remplacés par des x et les chiffres par des 9.'); },
  async importer() {
    const c = await api.choisirReleve(); if (!c) return;
    const { lu, importes } = await ajouterReleve(c);
    dire(!lu.resultats.length ? 'Aucun relevé reconnu dans ce fichier.' : importes ? 'Relevé importé.' : relevesEnAttente().comptes.length || relevesEnAttente().ecarts.length ? 'Ce relevé attend une réponse dans « À faire ».' : 'Ce relevé était déjà importé, ou il finit avant le début du suivi.');
  },
  fiche: ({ op }) => ouvrirFiche(op),
  serie: ({ statut }) => { const l = suivies().filter((o) => M.statuts.get(o.id).statut === statut).sort((a, b) => a.montant - b.montant).map((o) => o.id); if (l.length) ouvrirFiche(l[0], l); },
  suivante: () => { const n = F.serie?.find((id) => id !== F.op && M.statuts.get(id)?.statut === 'verifier'); if (n) { F.vues.push(F.op); F.serie = F.serie.filter((id) => id !== F.op); allerFiche(n); } else $('#fiche').close(); },
  // La pièce quittée reste la prochaine de la série ; la précédente se rouvre même si elle a déjà sa réponse.
  precedente: () => { const id = F.vues.pop(); if (!id) return; F.serie = [F.op, ...F.serie.filter((x) => x !== F.op)]; allerFiche(id); },
  fermer: () => $('#fiche').close(),
  choisir: ({ joindre }) => { F.choisir = true; F.joindre = !!joindre; fiche(); $('#cherche-piece')?.focus(); },
  'voir-piece': ({ doc }) => { F.doc = doc; F.choisir = false; fiche(); },
  nommer: ({ doc }) => { F.nommer = doc; fiche(); $(`#fiche [data-form=fournisseur][data-doc="${doc}"] input`)?.focus(); },
  // La facture proposée s'ouvre d'abord : on ne joint rien sans l'avoir vue.
  'voir-aussi': ({ doc }) => { F.doc = doc; F.joindre = true; F.choisir = false; fiche(); $('#fiche').querySelector('.gauche').scrollTo?.(0, 0); },
  retour: () => allerFiche(F.op),
  async joindre({ doc }) {
    const o = M.e.operations.find((x) => x.id === F.op), d = M.docsParId.get(doc ?? F.doc), s = M.statuts.get(o.id), p = M.docsParId.get(s.doc), paye = -o.montant;
    const piece = (x) => ({ type: 'decision', op: o.id, choix: 'piece', doc: x.id, libelle: o.libelle, fournisseur: x.fournisseur });
    const total = [d, ...piecesDe({ ...s, ticket: null }).map((id) => M.docsParId.get(id))].reduce((t, x) => t + (x?.total?.montant ?? NaN), 0);
    if (ensemble(d, p)) {
      const [ticket, facture] = d.ticketCarte ? [d, p] : [p, d];
      await noter(...liberer(d, o), { type: 'lien', ticket: ticket.id, facture: facture.id, reponse: true }, piece(facture));
      allerFiche(o.id);
      return dire('C’est noté : la facture et son ticket sont ensemble.');
    }
    const libre = liberer(d, o);
    // La facture au montant payé passe devant, dans quelque ordre que vous les ajoutiez.
    if (p && !p.echeances?.length && d.total?.montant === paye && p.total?.montant !== paye && !M.e.decisions[o.id]?.pourboire) await noter(...libre, piece(d), { type: 'joindre', op: o.id, doc: p.id });
    else await noter(...libre, { type: 'joindre', op: o.id, doc: d.id }, ...(p && s.statut === 'verifier' && total === paye ? [piece(p)] : []));
    allerFiche(o.id);
    dire(total === paye ? 'C’est noté : ensemble, les factures font le montant payé.' : 'C’est noté : les factures sont ensemble pour ce paiement.');
  },
  async detacher({ doc }) { await noter({ type: 'joindre', op: F.op, doc, actif: false }); allerFiche(F.op); },
  async decider({ choix, corriger, pourboire, joindre }) {
    const o = M.e.operations.find((x) => x.id === F.op), d = M.docsParId.get(F.doc), evs = [];
    if (choix === 'aucun' && $('#toujours')?.checked) evs.push({ type: 'regle', mots: cleLibelle(o.libelle), raison: 'Votre règle' });
    else evs.push({ type: 'decision', op: o.id, choix, ...(['piece', 'rejet'].includes(choix) ? { doc: d.id } : {}), ...(choix === 'piece' ? { libelle: o.libelle, fournisseur: d.fournisseur, ...(pourboire ? { pourboire: Number(pourboire) } : {}) } : {}) });
    if (choix === 'piece') evs.unshift(...liberer(d, o));
    if (choix === 'piece' && M.e.jointes[d.id]) evs.push({ type: 'joindre', op: M.e.jointes[d.id], doc: d.id, actif: false });
    if (joindre) evs.push({ type: 'joindre', op: o.id, doc: joindre });
    if (choix === 'annuler') for (const doc of M.statuts.get(o.id).jointes ?? []) evs.push({ type: 'joindre', op: o.id, doc, actif: false });
    if (corriger) evs.push({ type: 'correction', doc: d.id, op: o.id, date: d.date, fournisseur: d.fournisseur, montant: Math.abs(o.montant) });
    if (choix === 'annuler') for (const [doc, c] of Object.entries(M.e.corrections)) if (c.op === o.id) evs.push({ type: 'correction', doc, annule: true });
    await noter(...evs);
    if (F.serie && ['piece', 'perdu', 'aucun'].includes(choix)) return actions.suivante();
    allerFiche(o.id);
  },
};

Object.assign(actions, activite.actions, impots.actions, courrier.actions, outils.actions, impression.actions, series.actions, procedures.actions);
/** Lit les dossiers, puis les boîtes mail si c'est l'heure. */
const passage = async () => { await actualiser(); await mails.relever(); };

async function suivreLot(promesse, phrase) { K.echecs = []; K.echecs = await promesse; dire(phrase(K.echecs.length)); await actualiser(); rendre(); }

async function lancer(nom, donnees) { try { await actions[nom](donnees); } catch (err) { console.error(err); dire(`Cela n’a pas marché : ${err?.message ?? err}`); } }
document.addEventListener('click', (ev) => { const b = ev.target.closest('[data-a]'); if (b) lancer(b.dataset.a, b.dataset); });
document.addEventListener('keydown', (ev) => { if ((ev.key === 'Enter' || ev.key === ' ') && ev.target.matches('tr[data-a]')) { ev.preventDefault(); lancer('fiche', ev.target.dataset); } });
document.addEventListener('input', (ev) => {
  if (ev.target.dataset.carte) return lancer('carte', { carte: ev.target.dataset.carte, compte: ev.target.value });
  if (ev.target.dataset.f) { V[ev.target.dataset.f] = ev.target.value; V.tout = false; if (ev.target.type === 'search') redessinerListe(); else rendre(); }
  const corr = ev.target.closest('[data-form=correction], [data-form=paire]');
  if (corr) K.saisies[corr.dataset.doc] = Object.fromEntries(new FormData(corr));
  if (ev.target.id === 'cherche-piece') { F.cherche = ev.target.value; $('#pieces').innerHTML = listePieces(M.e.operations.find((o) => o.id === F.op)); $('#pieces').scrollTop = 0; }
});
document.addEventListener('change', async (ev) => {
  const t = ev.target, d = t.dataset;
  if (series.cocher(t)) return;
  if (d.k === 'annee') { K.annee = t.value; rendre(); }
  else if (d.k === 'seul') { await rangementSeul.regler(t.checked); dire(t.checked ? 'Les prochaines factures se rangeront seules.' : 'Rangement automatique coupé.'); if (t.checked) actualiser(); }
  else if (d.coche) { K.decochees[t.checked ? 'delete' : 'add'](d.coche); rendre(); }
  else if (d.regle) await noter({ type: 'regle', mots: d.regle, actif: t.checked });
  else if (d.rythme) await noter({ type: 'rythme', compte: d.rythme, rythme: t.value });
  else if (d.numero) { await noter({ type: 'numero', numero: d.numero, compte: t.value }); dire('Ce choix vaut pour les prochains relevés. Ceux déjà importés restent où ils sont.'); }
  else if (d.r === 'debutSuivi' && t.value) { await noter({ type: 'reglage', valeurs: { debutSuivi: t.value } }); actualiser(); }
});
document.addEventListener('toggle', (ev) => { if (ev.target.id === 'cartes') V.cartes = ev.target.open; series.ouvrir(ev.target); const l = ev.target.dataset?.lot; if (l) K.ouverts[ev.target.open ? 'add' : 'delete'](l); }, true);
document.addEventListener('submit', async (ev) => { ev.preventDefault();
  if (ev.target.dataset.form === 'correction') {
    const { date, fournisseur, montant } = ev.target, m = montantSaisi(montant.value);
    if (!m) { dire('Le montant n’est pas lisible. Exemple : 78,50'); return montant.focus(); }
    document.activeElement?.blur();
    delete K.saisies[ev.target.dataset.doc];
    const doc = ev.target.dataset.doc, classe = V.onglet === 'pro' && V.rubrique === 'classement', ticket = ev.submitter?.value === 'ticket';
    await noter({ type: 'correction', doc, date: date.value, fournisseur: fournisseur.value.trim(), montant: m }, ...(classe ? [{ type: 'nature', doc, nature: ticket ? 'ticket' : 'facture' }] : []));
    if (classe) dire(`Réponse gardée. ${ticket ? 'La facture vous sera réclamée. ' : ''}Le fichier n’a pas encore changé de nom.`);
  }
  if (ev.target.dataset.form === 'fournisseur') {
    const d = M.docsParId.get(ev.target.dataset.doc), c = M.e.corrections[d.id], fournisseur = ev.target.fournisseur.value.trim();
    if (!fournisseur) return;
    document.activeElement?.blur();
    // Une réponse plus complète, déjà donnée, garde sa date et son montant.
    await noter(c && !c.nom ? { type: 'correction', doc: d.id, ...c, fournisseur } : { type: 'correction', doc: d.id, date: d.date, montant: d.total?.montant, fournisseur, nom: true });
    F.nommer = null; fiche(); dire(`Nom retenu : ${fournisseur}. Il sera proposé pour les prochaines pièces du même magasin. Le fichier n’a pas changé.`);
  }
  if (ev.target.dataset.form === 'paire') {
    const { doc, facture } = ev.target.dataset, t = M.docsParId.get(doc), f = M.docsParId.get(facture), fournisseur = ev.target.fournisseur.value.trim();
    document.activeElement?.blur();
    delete K.saisies[doc];
    const piece = (d, nature) => [{ type: 'nature', doc: d.id, nature }, { type: 'correction', doc: d.id, date: d.date ?? t.date ?? f.date, fournisseur, montant: d.total.montant }];
    await noter({ type: 'lien', ticket: doc, facture, reponse: true }, ...piece(t, 'ticket'), ...piece(f, 'facture'));
    dire('C’est noté : les deux pièces vont ensemble. Les fichiers n’ont pas encore changé de nom.');
  }
  if (ev.target.dataset.form === 'regle') await noter({ type: 'regle', mots: normaliser(ev.target.mots.value), raison: 'Votre règle' }); });

// ---------- Affichage ----------

function afficherAvancement() {
  const a = M.avancement;
  $('#maj').textContent = a ? `${a.texte}${a.total ? ` ${a.fait} sur ${a.total}` : ''}` : M.maj ? `Mis à jour à ${M.maj.getHours()} h ${String(M.maj.getMinutes()).padStart(2, '0')}` : '';
}

// Un redessin entre l'appui et le relâchement ferait perdre le clic : il attend la fin du geste.
let appui = false, enAttente = false, vueAffichee = '';
const finGeste = () => setTimeout(() => { appui = false; if (enAttente) rendre(); });
addEventListener('pointerdown', () => { appui = true; geste(); }, true);
addEventListener('pointerup', finGeste, true); addEventListener('pointercancel', finGeste, true); addEventListener('blur', finGeste);
for (const t of ['keydown', 'wheel', 'input']) addEventListener(t, geste, { capture: true, passive: true });

/** Redessine quand les données changent, sauf pendant un clic. */
function rafraichir() { if (appui) enAttente = true; else rendre(); }

function rendre() {
  enAttente = false;
  const j = aujourdhui(), t = new Date().toLocaleDateString('fr-FR', { weekday: 'long' });
  $('#jour').textContent = `${t[0].toUpperCase()}${t.slice(1)} ${dateFr(j)}`;
  afficherAvancement();
  $('#etat-gauche').innerHTML = `<span class="doux">Médecine libérale</span><span>Comptabilité professionnelle</span>`;
  $('#onglets').innerHTML = [['accueil', 'Accueil'], ['pro', '<span class="carre" aria-hidden="true"></span>Pro'], ['activite', 'Activité'], ['impots', 'Impôts'], ['procedures', 'Procédures'], ['reglages', 'Réglages']].map(([k, n]) => `<button type="button" data-a="onglet" data-o="${k}"${V.onglet === k ? ' aria-current="page"' : ''}>${n}</button>`).join('');
  // Pendant une saisie, seule la liste est redessinée pour ne pas perdre le curseur.
  if (document.activeElement?.matches('#vue input:not([type=checkbox]), #vue textarea') && $('#vue').dataset.vue === V.onglet) { redessinerListe(); return; }
  $('#vue').dataset.vue = V.onglet;
  const html = { accueil, pro, activite: activite.vue, impots: impots.vue, procedures: procedures.vue, reglages }[V.onglet]().replaceAll('« ', '«\u00a0').replaceAll(' »', '\u00a0»');
  if (html !== vueAffichee) { $('#vue').innerHTML = html; vueAffichee = html; }
}

$('#version').textContent = `Version ${__VERSION__}`;
surChangement(rafraichir);
surChangement(suivreReperes);
surAvancement(afficherAvancement);
try { await demarrer(); rendre(); await passage(); } catch (err) { console.error(err); $('#vue').innerHTML = `<p class="alerte">Le programme n’a pas pu démarrer : ${esc(err?.message ?? err)}</p>`; }
if (!api.enTauri) window.__M = M;
// Au retour dans la fenêtre, on regarde s'il y a du nouveau (au plus une fois par minute).
addEventListener('focus', () => { if (M.maj && Date.now() - M.maj > 60000) passage(); });
// Fenêtre ouverte : les nouveaux tickets et les réponses des autres ordinateurs arrivent seuls, toutes les deux minutes.
setInterval(() => { if (M.maj && !M.avancement && !document.querySelector('dialog[open]')) passage(); }, 120000);
