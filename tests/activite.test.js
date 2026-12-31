// Chiffres inventés.
import test from 'node:test';
import assert from 'node:assert/strict';
import { rejouer } from '../src/coeur/journal.js';
import { bilanMois, calendrierMois, explication, forfaitMedecinTraitant, joursFeries, journeeMoyenne, payesAMettreAJour, prevision, primesAnnee, primesRecues, soirsASaisir, anneesConnues, tauxPaye } from '../src/coeur/activite.js';

let n = 0;
const ev = (type, x) => ({ id: `e${++n}`, t: `2027-01-05T10:00:${String(n % 60).padStart(2, '0')}.${String(n).padStart(3, '0')}Z`, type: `activite-${type}`, ...x });
const etat = (...l) => { l.forEach((x, i) => { x.t = `2027-01-05T10:00:00.${String(i).padStart(3, '0')}Z`; }); return rejouer(l).activite; };
const mois = (m, facture, paye, x = {}) => ev('mois', { mois: m, valeurs: { facture, ...(paye == null ? {} : { paye }), ...x } });
const absence = (id, debut, fin, sorte = 'vacances', moment) => ev('absence', { absence: id, sorte, debut, fin, moment });
const J = '2027-01-15';

test('jours fériés, Pâques compris', () => {
  const f = joursFeries(2027);
  assert.deepEqual([...f].sort(), ['2027-01-01', '2027-03-29', '2027-05-01', '2027-05-06', '2027-05-08', '2027-05-17', '2027-07-14', '2027-08-15', '2027-11-01', '2027-11-11', '2027-12-25']);
});

test('demi-journées travaillées : fériés et absences retirés', () => {
  const a = etat(absence('v', '2027-02-01', '2027-02-05'), absence('f', '2027-02-16', '2027-02-16', 'formation', 'matin'));
  assert.equal(calendrierMois(etat(), '2027-02').travaillees, 28);
  const c = calendrierMois(a, '2027-02');
  assert.deepEqual([c.travaillees, c.absentes, c.parSorte.vacances, c.parSorte.formation], [20, 8, 7, 1]);
  assert.equal(c.nature, 'absences');
  assert.equal(calendrierMois(etat(absence('v', '2027-02-01', '2027-02-05')), '2027-02').duree, '1 sem.');
  // Lundi 29 mars 2027, lundi de Pâques : ni travaillé, ni absent.
  assert.equal(calendrierMois(etat(absence('p', '2027-03-29', '2027-03-29')), '2027-03').absentes, 0);
});

test('mois : HelloDoc fait foi, sinon la somme des soirs', () => {
  const soir = (date, recettes, facture) => ev('journee', { date, recettes, facture });
  let a = etat(soir('2027-01-04', 30, 90000), soir('2027-01-05', 28, 85050), ev('journee', { date: '2027-01-06', sans: true }));
  let m = bilanMois(a, '2027-01', J);
  assert.deepEqual([m.facture, m.recettes, m.desSoirs, m.enCours], [175050, 58, true, true]);
  a = etat(soir('2027-01-04', 30, 90000), mois('2027-01', 1200000, 1190000, { recettes: 400 }));
  m = bilanMois(a, '2027-01', J);
  assert.deepEqual([m.facture, m.recettes, m.reste, m.sommeSoirs], [1200000, 400, 10000, 90000]);
});

test('reste à encaisser, puis impayé après trois mois', () => {
  const a = etat(mois('2026-10', 100000, 90000), mois('2026-09', 100000, 90000), mois('2026-08', 100000, 100500));
  assert.deepEqual(['2026-10', '2026-09', '2026-08'].map((m) => bilanMois(a, m, J).etat), ['encaisser', 'impaye', 'solde']);
  assert.equal(bilanMois(etat(mois('2026-09', 100000, 90000), ev('reglage', { valeurs: { delai: 6 } })), '2026-09', J).etat, 'encaisser');
});

test('une valeur se corrige et s’efface, la date du payé suit', () => {
  const a = etat(mois('2026-10', 100000, 90000, { cb: 80000 }), ev('mois', { mois: '2026-10', valeurs: { paye: 95000, cb: null }, le: '2027-01-14' }));
  assert.deepEqual(a.mois['2026-10'], { facture: 100000, paye: 95000, payeLe: '2027-01-14' });
});

test('hausse ou baisse : même mois de l’année d’avant', () => {
  const abs = [absence('a', '2025-08-04', '2025-08-08'), absence('b', '2026-02-09', '2026-02-10', 'absence')];
  const a = etat(...abs, mois('2025-02', 1240000), mois('2026-02', 1060000), mois('2025-03', 1230000), mois('2026-03', 1240000));
  assert.match(explication(a, '2026-02', J), /^En baisse : 4 demi-journées d’absence de plus$/);
  assert.equal(explication(a, '2026-03', J), 'Stable');
  assert.match(explication(a, '2025-02', J), /Pas de chiffre pour février 2024/);
  // Sans absences notées, aucune raison n'est inventée.
  assert.match(explication(etat(mois('2025-02', 1240000), mois('2026-02', 1060000)), '2026-02', J), /En baisse de 15\u00a0% ; vos absences de 2025 et 2026 ne sont pas notées/);
  assert.equal(explication(etat(mois('2026-01', 1240000), ev('journee', { date: '2027-01-04', recettes: 1, facture: 100 })), '2027-01', J), 'Mois en cours');
});

test('prévision : demi-journées × recette par demi-journée, ou moyenne simple', () => {
  const base = [mois('2025-02', 1400000, 1400000), mois('2026-02', 1400000, 1400000)];
  // Sans absences notées : moyenne des deux mois.
  let p = prevision(etat(mois('2025-02', 1000000, 1000000), mois('2026-02', 1200000, 1200000)), 2027, J).mois[1];
  assert.deepEqual([p.paye, p.source], [1100000, 'moyenne']);
  // Une semaine de vacances en février 2027 : 21 demi-journées sur 28.
  const notees = [absence('a', '2025-08-04', '2025-08-08'), absence('b', '2026-08-03', '2026-08-07')];
  p = prevision(etat(...base, ...notees, absence('c', '2027-02-01', '2027-02-05')), 2027, J).mois[1];
  assert.deepEqual([p.paye, p.source, p.parDemi], [1050000, 'demis', 50000]);
  // Le même essai, sans rien écrire.
  const a = etat(...base, ...notees);
  assert.equal(prevision(a, 2027, J, [{ sorte: 'vacances', debut: '2027-02-01', fin: '2027-02-05', moment: 'jour' }]).mois[1].paye, 1050000);
  assert.equal(prevision(a, 2027, J).mois[1].paye, 1400000);
  assert.equal(prevision(a, 2027, J).manquants, 11);
});

test('prévision : un mois récent pas encore encaissé ne fausse pas la moyenne', () => {
  const a = etat(mois('2026-01', 1000000, 990000), mois('2025-12', 1000000, 990000), mois('2026-12', 1000000, 500000));
  assert.equal(tauxPaye(a, J), 0.99);
  assert.equal(prevision(a, 2027, J).mois[11].paye, 990000);
  assert.equal(prevision(a, 2026, J).mois[11].paye, 990000);
});

test('forfait médecin traitant : barème 2026 et majorations', () => {
  const p = { aSans: 10, bSans: 400, cSans: 20, dSans: 10, bAld: 100, dAld: 20, nonVus: 10, c2s: 10, zone: false };
  // 150 + 2 000 + 300 + 550 + 5 500 + 2 000 + 50 = 10 550 €, plus 100 € de complémentaire santé solidaire.
  assert.equal(forfaitMedecinTraitant(p), 1065000);
  assert.equal(forfaitMedecinTraitant({ ...p, zone: true }), 1170500);
  assert.equal(forfaitMedecinTraitant({ ...p, zone: true, ans67: true }), 1276000);
  assert.equal(forfaitMedecinTraitant({}), null);
});

test('primes : calendrier, parts égales, reçu à la place de l’estimé', () => {
  const a = etat(ev('patientele', { annee: 2027, valeurs: { bSans: 1001, zone: false, prevention: 180, donum: 150000 } }), ev('prime', { prime: '2027-fmt-1', valeurs: { recu: 130000 } }), ev('prime', { prime: 'x1', valeurs: { nom: 'Rosp', mois: '2027-04', recu: 1000 } }));
  const l = primesAnnee(a, 2027), fmt = l.filter((x) => /fmt/.test(x.id));
  assert.deepEqual(fmt.map((x) => x.mois.slice(5)), ['04', '06', '09', '11']);
  assert.equal(fmt.reduce((s, x) => s + x.estime, 0), 500500);
  assert.equal(l.find((x) => x.id === '2027-prevention').estime, 90000);
  assert.equal(primesRecues(a, 2027), 131000);
  assert.equal(prevision(a, 2027, J).sommePrimes, 130000 + 3 * 125125 + 90000 + 150000 + 1000);
  assert.deepEqual(primesAnnee(a, 2026).map((x) => x.mois.slice(5)), ['06', '06', '09', '11']);
  assert.equal(primesAnnee(a, 2024).length, 0);
});

test('rappels : jamais avant la première saisie, jamais un jour sans consultation', () => {
  assert.deepEqual(soirsASaisir(etat(), J, 20), []);
  const s = (date) => ev('journee', { date, recettes: 10, facture: 30000 });
  const a = etat(s('2027-01-04'), s('2027-01-05'), absence('a', '2027-01-12', '2027-01-12', 'formation'));
  assert.deepEqual(soirsASaisir(a, '2027-01-14', 10), ['2027-01-06', '2027-01-07', '2027-01-11', '2027-01-13']);
  assert.equal(soirsASaisir(a, '2027-01-14', 18).at(-1), '2027-01-14');
  assert.ok(!soirsASaisir(a, '2027-01-18', 10).includes('2027-01-15'), 'vendredi');
});

test('payé à mettre à jour : une fois par mois, trois mois au plus', () => {
  const a = etat(mois('2026-12', 100000), mois('2026-11', 100000, 99000), mois('2026-10', 100000, 100000), mois('2026-09', 100000, 90000));
  assert.deepEqual(payesAMettreAJour(a, '2027-02-02').map((m) => m.mois), ['2026-12', '2026-11']);
  assert.deepEqual(payesAMettreAJour(a, J).map((m) => m.mois), ['2026-12']); // novembre saisi le 5 janvier
});

test('journée moyenne et années connues', () => {
  const s = (date, r, f) => ev('journee', { date, recettes: r, facture: f });
  const a = etat(s('2027-01-04', 30, 90000), s('2027-01-11', 32, 100000), s('2027-01-05', 20, 50000), mois('2018-01', 1));
  assert.deepEqual(journeeMoyenne(a, J).map((x) => [x.nom, x.facture, x.jours]), [['Lundi', 95000, 2], ['Mardi', 50000, 1]]);
  assert.deepEqual(anneesConnues(a, J), [2018, 2027]);
});
