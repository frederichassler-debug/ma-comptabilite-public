import test from 'node:test';
import assert from 'node:assert/strict';
import { carteDe, cartesVues, lireCarte, peutPorterCarte, ticketsEnDouble } from '../src/coeur/cartes.js';
import { analyserFacture, fournisseurDe } from '../src/coeur/factures.js';
import { rejouer } from '../src/coeur/journal.js';

test('derniers chiffres d’une carte sur un ticket', () => {
  for (const [t, c] of [['############4321', '4321'], ['XXKXXXXXXXXKK 4321', '4321'], ['N° carte  XXXXXXX XX X XX 0042', '0042'], ['Visa •••• 4321', '4321'], ['************4 321', '4321'],
    ['TID: ****4321', null], ['IBAN FR76 XXXX XXXX 4321', null], ['AB12CD3xxxxxE456', null], ['12345678900017', null], ['XXXXXXXXXXXX14321', null], ['07xxxxx123', null], ['TOTAL 12,00', null]]) assert.equal(lireCarte(t).carte, c, t);
  assert.deepEqual(lireCarte('############4821\n##4 321\n75014\nTOTAL 43,21\nle 2026-4321'), { carte: '4821', faibles: ['4321'] });
  assert.equal(analyserFacture({ relatif: 'Pro/2026/x.pdf', nom: 'x.pdf' }, 'TOTAL 12,00\n************4321').carte, '4321');
});

test('où chercher un numéro de carte', () => {
  assert.ok(peutPorterCarte({ noms: ['Pro/2026/Facturettes/Pro 2026-02-03 Ticket CB CB Restaurant Phare 12,00 EUR.pdf'] }));
  assert.ok(peutPorterCarte({ noms: ['Pro 2026-02-03 Facture Sans contact Restaurant Phare 12,00 EUR.pdf'] }));
  assert.ok(peutPorterCarte({ noms: ['a.pdf'], entete: 'CARTE BANCAIRE A0000000031010 DEBIT' }));
  assert.ok(!peutPorterCarte({ noms: ['Pro 2026-02-03 Ticket CB Espèces Phare 12,00 EUR.pdf'] }));
  assert.ok(!peutPorterCarte({ noms: ['Orange/facture.pdf'], entete: 'FACTURE TOTAL TTC' }));
});

const doc = (id, montant, plus = {}) => ({ id, date: '2026-02-03', fournisseur: 'Phare', total: { montant, sur: true }, montants: [montant], carte: null, cartesFaibles: [], ...plus });
const op = (id, montant, compte = 'ce-pro') => ({ id, montant: -montant, compte, date: '2026-02-03', libelle: 'CB PHARE' });
const justifie = (l) => new Map(l.map(([o, d]) => [o, { statut: 'justifie', doc: d }]));

test('le compte d’une carte vient des paiements retrouvés, sauf réponse contraire', () => {
  const docs = [doc('a', 1200, { carte: '4321' }), doc('b', 1300, { carte: '4321' }), doc('c', 1400, { cartesFaibles: ['4321', '0000'] }), doc('d', 4321, { cartesFaibles: ['4321'] }), doc('e', 900, { carte: '8765' }), doc('f', 950, { carte: '8765' }), doc('g', 800, { carte: '4327' })];
  const operations = [op('1', 1200), op('2', 1300)], statuts = justifie([['1', 'a'], ['2', 'b']]);
  const vues = (reponses) => cartesVues({ docs, statuts, operations, reponses }).map((c) => [c.carte, c.a, c.connue, c.docs.join('')]);
  // « 43,21 » n'est pas la carte 4321 ; 4327, vue une fois, reste une lecture isolée.
  assert.deepEqual(vues(), [['4321', 'ce-pro', true, 'abc'], ['8765', null, true, 'ef'], ['4327', null, false, 'g']]);
  assert.deepEqual(vues({ 8765: 'perso' })[1], ['8765', 'perso', true, 'ef']);
  assert.deepEqual(vues({ 4321: 'bnp-pro' })[0].slice(0, 2), ['4321', 'bnp-pro']);
  // Une lecture nette et une lecture devinée se confirment.
  assert.equal(cartesVues({ docs: [docs[0], docs[2]], statuts, operations })[0].connue, true);
  // Deux comptes pour une même carte : on ne tranche pas.
  assert.equal(cartesVues({ docs, statuts, operations: [op('1', 1200), op('2', 1300, 'bnp-pro')] })[0].a, null);
  assert.equal(carteDe(doc('x', 100, { carte: '4327', cartesFaibles: ['4321'] }), new Set(['4321'])), '4321');
});

test('un ticket scanné deux fois ne demande plus rien', () => {
  const docs = [doc('a', 1200), doc('b', 1200), doc('c', 1200, { fournisseur: 'Autre' }), doc('d', 1250)];
  const statuts = justifie([['1', 'a']]), d = ticketsEnDouble(docs.slice(1), docs, statuts);
  assert.deepEqual([...d], [['b', 'a']]);
  assert.equal(ticketsEnDouble(docs.slice(1), docs, new Map()).size, 0);
  for (const fin of ['', ' (2)']) { const nom = `Pro Facturettes 2026-02-03 Facture et ticket CB Sans contact Restaurant Phare 12,00 EUR${fin}.pdf`; assert.equal(fournisseurDe({ relatif: `Pro/2026/Facturettes/${nom}`, nom }), 'Phare'); }
});

test('journal : carte attribuée, ticket mis de côté, et retour en arrière', () => {
  const ev = (n, x) => ({ id: String(n), t: `2026-02-0${n}T08:00:00Z`, ...x });
  const l = [ev(1, { type: 'carte', carte: '8765', a: 'perso' }), ev(2, { type: 'cote', doc: 'a', actif: true })];
  assert.deepEqual([rejouer(l).cartes, Object.keys(rejouer(l).cote)], [{ 8765: 'perso' }, ['a']]);
  const e = rejouer([...l, ev(3, { type: 'carte', carte: '8765', a: null }), ev(4, { type: 'cote', doc: 'a', actif: false })]);
  assert.deepEqual([e.cartes, e.cote], [{}, {}]);
});
