import test from 'node:test';
import assert from 'node:assert/strict';
import { aImprimer, appliquerImpression, classeur, feuilles, finDuMois, impressionInitiale, moisPasse, pagesPropres, pagesVoulues, rappelDu, reglageDe, reprendreAncien, sansBlancFinal } from '../src/coeur/impression.js';

const doc = (relatif, date, id = relatif) => ({ id, relatif, date, nom: relatif.split('/').pop(), copies: [] });
const docs = [
  doc('Pro/2026/Zinc/b.pdf', '2026-03-02'), doc('Pro/2026/Zinc/a.pdf', '2026-01-05'), doc('Pro/2026/Électricité/e.pdf', null), doc('Pro/2025/Zinc/v.pdf', '2025-12-30'),
  doc('Pro/2024/Zinc/vieux.pdf', '2024-12-30'), doc('Pro/2026/_À trier/x.pdf', '2026-01-01'), doc('Pro/2026/Banque/Relevé mars.pdf', '2026-03-31'), doc('Pro/2026/seul.pdf', '2026-02-01'),
];
const faire = (...evs) => evs.reduce((p, ev) => { appliquerImpression(p, { t: '2026-04-02T08:00:00.000Z', ...ev }); return p; }, impressionInitiale());

test('classeur : deux années, par fournisseur puis par date, sans relevé ni dossier à trier', () => {
  assert.deepEqual(classeur(docs, 2026).map((x) => x.doc.relatif), ['Pro/2026/seul.pdf', 'Pro/2026/Électricité/e.pdf', 'Pro/2025/Zinc/v.pdf', 'Pro/2026/Zinc/a.pdf', 'Pro/2026/Zinc/b.pdf']);
});

test('une facture imprimée ne revient pas, sauf si elle n’est pas sortie', () => {
  const p = faire({ type: 'impression-faite', docs: ['Pro/2026/Zinc/a.pdf', 'Pro/2026/Zinc/b.pdf'] }, { type: 'impression-a-refaire', docs: ['Pro/2026/Zinc/b.pdf'] }, { type: 'impression-fournisseur', fournisseur: 'electricite', valeurs: { pages: '0' } });
  assert.deepEqual(aImprimer(docs, p, 2026).map((x) => x.doc.nom), ['seul.pdf', 'v.pdf', 'b.pdf']);
});

test('pages demandées', () => {
  assert.deepEqual(pagesVoulues('toutes', 3), [1, 2, 3]);
  assert.deepEqual(pagesVoulues('1', 3), [1]);
  assert.deepEqual(pagesVoulues('1-2,4', 5), [1, 2, 4]);
  assert.deepEqual(pagesVoulues('3', 2), [1, 2]);
  assert.deepEqual(pagesVoulues('0', 2), []);
  assert.deepEqual(['Toutes', '', '1 - 2', 'abc', '0'].map(pagesPropres), ['toutes', 'toutes', '1-2', 'toutes', '0']);
});

test('recto verso : une facture ne commence jamais au dos d’une autre', () => {
  const rv = { imprimanteRectoVerso: true, rectoVerso: true };
  assert.deepEqual(feuilles([1, 2, 3], rv), [1, 2, 3, 0]);
  assert.deepEqual(feuilles([1, 2], rv), [1, 2]);
  assert.deepEqual(feuilles([1, 2], { ...rv, rectoVerso: false }), [1, 0, 2, 0]);
  assert.deepEqual(feuilles([1, 2, 3], { imprimanteRectoVerso: false, rectoVerso: true }), [1, 2, 3]);
  assert.deepEqual(sansBlancFinal(['a', null, 'b', null]), ['a', null, 'b']);
});

test('rappel une fois par mois, reportable', () => {
  const p = faire({ type: 'impression-debut' });
  assert.equal(rappelDu(impressionInitiale(), 3, '2026-04-02'), false);
  assert.equal(rappelDu(p, 3, '2026-04-02'), true);
  assert.equal(rappelDu(p, 0, '2026-04-02'), false);
  assert.equal(rappelDu({ ...p, report: '2026-04-04' }, 3, '2026-04-04'), false);
  assert.equal(rappelDu({ ...p, report: '2026-04-04' }, 3, '2026-04-05'), true);
  const q = faire({ type: 'impression-debut' }, { type: 'impression-faite', docs: ['x'] });
  assert.equal(rappelDu(q, 3, '2026-04-30'), false);
  assert.equal(rappelDu(q, 3, '2026-05-01'), true);
  assert.equal(finDuMois('2028-02-03'), '2028-02-29');
  assert.equal(moisPasse('2027-01-15'), '2026-12');
});

test('reprise de l’ancien outil : sa liste, ses pages, sans contredire une réponse', () => {
  const ancien = { deja: '\ufeffC:\\Nuage\\Factures\\Pro\\2026\\Zinc\\A.pdf\r\nC:\\Nuage\\Factures\\Pro\\2026\\ancien nom.pdf\r\n', pages: '\ufeffFournisseur;Pages;RectoVerso\r\nZinc;1;non\r\nBanque;toutes;oui\r\n', mode: 'Mensuel' };
  const noms = (d) => [d.relatif, ...(d.nom === 'seul.pdf' ? ['Pro/2026/ancien nom.pdf'] : [])];
  const p = impressionInitiale(), evs = reprendreAncien(ancien, { docs, p, noms });
  for (const ev of evs) appliquerImpression(p, { t: '2026-04-02T08:00:00.000Z', ...ev });
  assert.deepEqual(Object.keys(p.docs).sort(), ['Pro/2026/Zinc/a.pdf', 'Pro/2026/seul.pdf']);
  assert.deepEqual(reglageDe(p, 'ZINC'), { pages: '1', rectoVerso: false });
  assert.equal(p.rappel, 'mois'); assert.ok(p.debut); assert.equal(p.dernier, null);
  assert.deepEqual(reprendreAncien(ancien, { docs, p, noms }), []);
  // Notée « à réimprimer » ici : l'ancien outil ne la cache pas de nouveau.
  appliquerImpression(p, { t: 'x', type: 'impression-a-refaire', docs: ['Pro/2026/seul.pdf'] });
  assert.deepEqual(reprendreAncien(ancien, { docs, p, noms }), []);
  // Tableau réenregistré avec des virgules.
  const q = impressionInitiale();
  for (const ev of reprendreAncien({ deja: '', pages: 'Fournisseur,Pages,RectoVerso\nZinc,"1,3",oui\n' }, { docs, p: q, noms })) appliquerImpression(q, ev);
  assert.equal(reglageDe(q, 'Zinc').pages, '1,3'); assert.equal(q.debut, null);
});
