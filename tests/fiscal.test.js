// Chiffres inventés.
import test from 'node:test';
import assert from 'node:assert/strict';
import { rejouer, calculer } from '../src/coeur/journal.js';
import { DEPENSES, dotation, groupeIII, groupes, lire2035, reserves, simuler, suiteBien } from '../src/coeur/fiscal.js';

let n = 0;
const ev = (type, x) => ({ id: `f${++n}`, t: `2027-01-05T10:00:00.${String(n).padStart(3, '0')}Z`, type, ...x });
const releve = (compte, fin, operations) => ev('releve', { compte, releve: { id: `r${n}`, format: 'pdf', fin, soldeDebut: 0, soldeFin: 0, operations: operations.map(([date, libelle, euros]) => ({ date, libelle, montant: Math.round(euros * 100) })) } });
function sim(evs, annee = 2026, options) {
  const e = rejouer(evs), statuts = calculer(e, []);
  return simuler({ operations: e.operations, releves: e.releves, statuts, fournisseurs: new Map(), fiscal: e.fiscal, debutSuivi: e.reglages.debutSuivi }, annee, options);
}
const BASE = [
  ['2026-02-03', 'VIR SEPA CPAM DU NORD', 60000], ['2026-03-03', 'REMISE CB', 40000], ['2026-02-05', 'PRLV SEPA URSSAF NORD', -9700], ['2026-02-06', 'PRLV SEPA CARMF', -5000],
  ['2026-02-07', 'VIR SEPA SCI DU PORT', -12000], ['2026-02-08', 'PRLV SEPA ORANGE SA', -400], ['2026-02-09', 'CB STATION BLEUE FACT 070226', -1000], ['2026-02-10', 'PRLV DIRECTION GENERALE DES FINANCES', -900], ['2026-02-11', 'VIR RECU BROCANTE', 200],
];

test('les habitudes rangent ce qui est sûr, le reste est demandé', () => {
  const s = sim([releve('ce-pro', '2026-12-31', BASE)]);
  assert.deepEqual([s.lignes.honoraires, s.lignes.cotisations, s.lignes.loyer, s.lignes.bureau, s.lignes.voiture], [100000, 14700, 12000, 400, 1000]);
  assert.deepEqual([s.restant.depenses, s.restant.montantDepenses, s.restant.recettes, s.restant.montantRecettes], [1, 90000, 1, 20000]);
  assert.equal(s.codes.CA, 100000 - 28100);
  assert.deepEqual([s.codes.DG, s.codes.DH], [3000, 3050]);
  assert.equal(s.resultat, 71900 - 6050);
});

test('une réponse vaut pour le même nom, une réponse à la ligne passe devant', () => {
  const l = [...BASE, ['2026-10-10', 'PRLV DIRECTION GENERALE DES FINANCES', -650]], r = releve('ce-pro', '2026-12-31', l), [g] = groupes(sim([r]).aRanger);
  assert.equal(g.ops.length, 2);
  const regle = ev('fiscal-regle', { cle: g.cle, ligne: 'perso' }), s = sim([r, regle, ev('fiscal-ligne', { op: 'ce-pro|2026-10-10|-65000|1', ligne: 'cfe' })]);
  assert.equal(s.lignes.cfe, 650); assert.equal(s.restant.depenses, 0);
  assert.equal(sim([r, regle, ev('fiscal-regle', { cle: g.cle, ligne: null })]).restant.depenses, 2);
});

test('remboursement : la dépense baisse ; virements entre comptes : rien', () => {
  const s = sim([releve('ce-pro', '2026-12-31', [...BASE, ['2026-06-01', 'VIR SEPA URSSAF REMBOURSEMENT', 700], ['2026-06-02', 'VIR SEPA VERS BNP', -5000]]), releve('bnp-pro', '2026-12-31', [['2026-06-03', 'VIR SEPA RECU', 5000]])]);
  assert.equal(s.lignes.cotisations, 14000); assert.equal(s.lignes.honoraires, 100000); assert.equal(s.restant.depenses, 1);
});

test('CSG et CRDS : la part déductible passe ligne 14, le reste disparaît', () => {
  const s = sim([releve('ce-pro', '2026-12-31', BASE), ev('fiscal-annee', { annee: 2026, valeurs: { csg: 485000 } })]);
  assert.equal(s.lignes.cotisations, 14700 - 4850); assert.equal(s.lignes.csg, 3400);
  assert.ok(!reserves(s, { debutSuivi: '2026-01-01' }).some((t) => /CSG/.test(t)));
});

test('forfait kilométrique : il remplace les dépenses de voiture', () => {
  const s = sim([releve('ce-pro', '2026-12-31', BASE), ev('fiscal-annee', { annee: 2026, valeurs: { voiture: 'forfait', forfait: 350000 } })]);
  assert.equal(s.lignes.voiture, 3500); assert.equal(s.voitureReelle, 100000);
});

test('amortissement : prorata la première année, et jamais plus que le prix', () => {
  const b = { date: '2025-04-28', montant: 365000, duree: 10 };
  assert.equal(dotation(b, 2024), 0); assert.equal(Math.round(dotation(b, 2025) / 100), 248); assert.equal(dotation(b, 2026), 36500);
  assert.equal([...Array(15)].reduce((s, _, i) => s + dotation(b, 2025 + i), 0), 365000);
  assert.deepEqual([1, 2, 3].map((i) => suiteBien({ annuite: 200, reste: 250 }, 2025 + i, 2025)), [200, 50, 0]);
});

test('achat à amortir : hors des dépenses, dans les amortissements', () => {
  const s = sim([releve('ce-pro', '2026-12-31', [...BASE, ['2026-07-01', 'CB ORDINATEUR DUPORT', -1825]]), ev('fiscal-ligne', { op: 'ce-pro|2026-07-01|-182500|1', ligne: 'bien', duree: 5 })]);
  assert.equal(s.codes.CH, 184); assert.equal(s.codes.BR, 28100);
});

test('année entière : le courant se prolonge, pas ce qui se paie une fois', () => {
  const r = releve('ce-pro', '2026-06-30', [['2026-02-03', 'VIR SEPA CPAM DU NORD', 18100], ['2026-02-10', 'PRLV CFE', -500]]);
  const s = sim([r], 2026, { entiere: true });
  assert.equal(s.lignes.honoraires, 36500); assert.equal(s.lignes.cfe, 500); assert.ok(s.prolongee);
  assert.equal(sim([r]).lignes.honoraires, 18100);
  assert.equal(sim([releve('ce-pro', '2026-02-28', BASE)], 2026, { entiere: true }).prolongee, false);
});

test('groupe III', () => assert.deepEqual([0, 9100, 9101, 30450, 100000].map(groupeIII), [0, 770, 920, 2750, 3050]));

test('ancienne 2035 : lue par ses cases, refusée si elle ne tombe pas juste', () => {
  const page = (l) => l.map(([y, x, str]) => ({ str, x, y, w: str.length * 5 }));
  const imprime = (benefice) => {
    const codes = { AA: 90000, AD: 90000, AE: null, AG: 90000, BF: 6000, BH: 1500, BJ: null, BK: 20000, BM: 800, BR: 28300 };
    const A = [[10, 40, 'REVENUS 2025'], ...Object.entries(codes).flatMap(([c, v], i) => [[100 + i * 20, 445, c], ...(v ? [[100 + i * 20, 540, String(v).replace(/(\d)(\d{3})$/, '$1 $2')]] : [])])];
    for (const [k, d] of Object.entries(DEPENSES)) if (d.groupe && d.n !== 25) A.push([500 + d.n * 10, 52, String(d.n)], ...({ entretien: [[500 + d.n * 10, 332, '1 500']], bureau: [[500 + d.n * 10, 332, '800']] }[k] ?? []));
    const B = Object.entries({ CA: 61700, CC: 300, CE: 62000, CF: null, CH: 200, CL: 5750, CN: 5950, CP: benefice, CR: null }).flatMap(([c, v], i) => [[100 + i * 20, 447, c], ...(v ? [[100 + i * 20, 540, String(v)]] : [])]);
    const I = [[50, 30, 'I - IMMOBILISATIONS ET AMORTISSEMENTS (B)'], [60, 531, 'de l’année'], [80, 29, 'BUREAU'], [80, 175, '01/01/24'], [80, 266, '2000'], [80, 380, '2000'], [80, 411, 'L'], [80, 438, '10.0000'], [80, 505, '200'], [80, 553, '200']];
    return [page(I), page(A), page(B)];
  };
  const r = lire2035(imprime(56050));
  assert.deepEqual([r.annee, r.resultat, r.lignes.honoraires, r.lignes.entretien, r.lignes.bureau, r.lignes.loyer], [2025, 56050, 90000, 1500, 800, 6000]);
  assert.deepEqual(r.biens, [{ libelle: 'BUREAU', date: '2024-01-01', base: 2000, annuite: 200, reste: 1600 }]);
  assert.equal(lire2035(imprime(50000)), null);
  const s = sim([releve('ce-pro', '2026-12-31', BASE), ev('fiscal-reference', { annee: 2025, reference: r })]);
  assert.equal(s.codes.CH, 200);
});
