import test from 'node:test';
import assert from 'node:assert/strict';
import { analyserFacture } from '../src/coeur/factures.js';
import { rapprocher } from '../src/coeur/rapprochement.js';
import { appliquer, etatInitial } from '../src/coeur/journal.js';
import { ligneDe } from '../src/coeur/fiscal.js';
import { PERSO, annulerSerie, groupesSansJustificatif, regleDuGroupe, repondreEnSerie, seriesDonnees } from '../src/coeur/series.js';

const op = (id, date, libelle, montant) => ({ id, date, libelle, montant, compte: 'ce-pro' });
const doc = (id, fournisseur, date, montant, plus = {}) => ({ id, fournisseur, date, total: { montant, sur: false }, montants: [montant], entete: '', nom: `${id}.pdf`, relatif: `Pro/2026/${fournisseur}/${id}.pdf`, copies: [], ...plus });

test('impôt dont la banque coupe le nom : aucune facture réclamée', () => {
  assert.equal(rapprocher([op('a', '2026-03-10', 'PRLV DIRECTION GENERALE DES FINA 123ABC ACOMPTE', -4000)], []).get('a').raison, 'Impôt');
});

test('avis d’échéance : le tableau est lu même si une phrase donne une autre date et le même montant', () => {
  const t = 'Assurance Essai\nA effet du 20 mars 2026, votre cotisation mensuelle est de 31,40 euros\nVotre calendrier des prélèvements\nBanque : ESSAI 08/03/2026 31,40 €\nGuichet : 1 08/04/2026 31,40 €\n08/05/2026 31,40 €\n08/06/2026 31,40 €';
  const d = analyserFacture({ relatif: 'Pro/2026/Assurance Essai/a.pdf', nom: 'a.pdf' }, t);
  assert.deepEqual(d.echeances.map((x) => x.date), ['2026-03-08', '2026-04-08', '2026-05-08', '2026-06-08']);
});

test('échéance prélevée avec trois semaines de retard : proposée, pas validée seule', () => {
  const d = doc('e', 'Assurance Essai', '2026-01-02', 3140, { echeances: ['01', '02', '03'].map((m) => ({ date: `2026-${m}-08`, montant: 3140 })) });
  const s = rapprocher([op('j', '2026-01-30', 'PRLV ASSURANCE ESSAI', -3140), op('f', '2026-02-08', 'PRLV ASSURANCE ESSAI', -3140), op('x', '2026-02-02', 'PRLV AUTRE NOM', -3140)], [d]);
  assert.deepEqual(['j', 'f', 'x'].map((i) => s.get(i).statut), ['verifier', 'justifie', 'manquant']);
  assert.match(s.get('j').raison, /22 jours plus tard/);
});

test('deux factures payées en une fois : proposées ensemble, sauf s’il y a plusieurs possibilités', () => {
  const o = [op('p', '2026-04-20', 'PRLV FONTAINE ESSAI', -5300)], a = doc('a', 'Fontaine Essai', '2026-03-31', 3100), b = doc('b', 'Fontaine Essai', '2026-03-31', 2200);
  const s = rapprocher(o, [b, a]).get('p');
  assert.deepEqual([s.statut, s.doc], ['verifier', 'a']);
  assert.equal(rapprocher(o, [a, b, doc('c', 'Fontaine Essai', '2026-04-02', 2200)]).get('p').statut, 'manquant');
  assert.equal(rapprocher(o, [a, doc('d', 'Autre Maison', '2026-03-31', 2200)]).get('p').statut, 'manquant');
  assert.equal(rapprocher(o, [a, b], { decisions: { p: { rejets: ['a'] } } }).get('p').statut, 'manquant');
});

test('commande en ligne facturée à l’envoi, trois semaines après le paiement', () => {
  const o = [op('c', '2026-05-04', 'CB BOUTIQUE ESSAI', -4710)];
  assert.equal(rapprocher(o, [doc('f', 'Boutique Essai', '2026-05-25', 4710, { entete: 'DATE DE LA COMMANDE 04 MAI 2026' })]).get('c').statut, 'verifier');
  assert.equal(rapprocher(o, [doc('f', 'Boutique Essai', '2026-05-25', 4710)]).get('c').statut, 'manquant');
});

const ops = [op('a', '2026-01-05', 'CB MUSIQUE ESSAI', -900), op('b', '2026-02-05', 'CB MUSIQUE ESSAI', -900), op('c', '2026-03-05', 'CB MUSIQUE ESSAI', -900),
  op('d', '2026-03-12', 'DEPOT ESPECE GAB 1', 21300), op('s', '2026-03-15', 'CB LIBRAIRIE SEULE', -1500), op('t', '2026-03-16', 'CB GARAGE SEUL', -2500)];
const jouer = (evs, e = { ...etatInitial(), operations: ops }) => evs.reduce((x, ev, i) => appliquer(x, { id: String(i), t: '2026-04-01', ...ev }), e);
const statuts = (e) => rapprocher(ops, [], e);

test('groupes : mêmes noms ensemble, dépôts à part, dépenses uniques en dernier', () => {
  const g = groupesSansJustificatif(ops, rapprocher(ops, []));
  assert.deepEqual(g.map((x) => [x.cle, x.ops.length]), [['L MUSIQUE ESSAI', 3], ['DEPOT', 1], ['SEULES', 2]]);
  assert.equal(g[0].total, 2700);
});

test('réponse en série : toutes les lignes, puis retour en arrière', () => {
  const evs = repondreEnSerie({ serie: 'z', ops: ['a', 'b', 's'], reponse: 'perso' }), e = jouer(evs);
  assert.deepEqual(['a', 'b', 'c', 's'].map((i) => statuts(e).get(i).statut), ['aucun', 'aucun', 'manquant', 'aucun']);
  assert.equal(statuts(e).get('a').raison, PERSO);
  assert.equal(ligneDe(ops[0], e.fiscal, { statut: statuts(e).get('a') }).ligne, 'perso');
  const [s] = seriesDonnees(evs, e);
  assert.deepEqual(s.ops, ['a', 'b', 's']);
  jouer(annulerSerie(s), e);
  assert.equal(statuts(e).get('a').statut, 'manquant');
  assert.deepEqual(seriesDonnees(evs, e), []);
});

test('réponse corrigée depuis : « Annuler » la série n’y touche plus', () => {
  const evs = repondreEnSerie({ serie: 'z', ops: ['a', 'b'], reponse: 'perdu' }), e = jouer([...evs, { type: 'decision', op: 'a', choix: 'aucun' }]);
  assert.deepEqual(seriesDonnees(evs, e)[0].ops, ['b']);
});

test('règle retenue pour la suite : jamais si elle touche une dépense justifiée', () => {
  const s = rapprocher(ops, []), g = groupesSansJustificatif(ops, s)[0];
  assert.equal(regleDuGroupe(g, ops, s), 'MUSIQUE ESSAI');
  const avec = [...ops, op('j', '2026-04-05', 'CB MUSIQUE ESSAI', -950)], s2 = rapprocher(avec, [doc('m', 'Musique Essai', '2026-04-05', 950)]);
  assert.equal(s2.get('j').statut, 'justifie');
  assert.equal(regleDuGroupe(groupesSansJustificatif(avec, s2)[0], avec, s2), null);
  const evs = repondreEnSerie({ serie: 'r', ops: ['a', 'b', 'c'], reponse: 'aucun', regle: 'MUSIQUE ESSAI' }), e = jouer(evs);
  assert.equal(statuts(e).get('c').statut, 'aucun');
  jouer(annulerSerie(seriesDonnees(evs, e)[0]), e);
  assert.equal(statuts(e).get('c').statut, 'manquant');
});
