// Mails et fournisseurs inventés.
import test from 'node:test';
import assert from 'node:assert/strict';
import { rejouer } from '../src/coeur/journal.js';
import { analyserFacture } from '../src/coeur/factures.js';
import { aTelecharger, cleRegle, dateRetenue, dejaLa, destination, expediteursInconnus, peutPrendre, regleMail, reglesActives, sansRecuEnDouble, sujetDeFacture } from '../src/coeur/mails.js';

const etat = (...l) => rejouer(l.map((x, i) => ({ id: `e${i}`, t: `2026-03-01T10:00:00.${String(i).padStart(3, '0')}Z`, ...x }))).mail;
const doc = (id, fournisseur, date, montant, x = {}) => ({ id, fournisseur, date, total: { montant, sur: true }, ...x });
const lu = (date, montant, x = {}) => ({ date, total: { montant, sur: false, ...x } });

test('règle : nettoyée, ou refusée si elle attraperait tout', () => {
  assert.equal(regleMail({ de: ' a ', fournisseur: 'Eau' }), null);
  assert.equal(regleMail({ de: 'eau.test', fournisseur: ' ../ ' }), null);
  const r = regleMail({ de: ' Facture@EAU.test', sujet: 'Votre Facture', fournisseur: 'Eau/Nord', mode: 'bizarre', site: 'javascript:alert(1)' });
  assert.deepEqual(r, { de: 'facture@eau.test', sujet: 'votre facture', fournisseur: 'Eau Nord', mode: 'pdf', lien: '', site: '' });
});

test('règles : ajout, modification, suppression ; la plus précise passe d’abord', () => {
  const r = (de, sujet, fournisseur) => ({ de, sujet, fournisseur, mode: 'pdf', lien: '', site: '' }), ev = (x) => ({ type: 'mail-regle', cle: cleRegle(x), regle: x });
  const a = r('eau.test', '', 'Eau'), b = r('eau.test', 'facture', 'Eau du Nord'), c = r('gaz.test', '', 'Gaz');
  const m = etat(ev(a), ev(b), ev(c), { type: 'mail-regle', cle: cleRegle(c) });
  assert.deepEqual(reglesActives(m).map((x) => x.fournisseur), ['Eau du Nord', 'Eau']);
});

test('doublon : même fichier, ou même facture téléchargée à la main', () => {
  const docs = [doc('x', 'Eau du Nord', '2026-02-10', 4820)], f = (o) => dejaLa({ id: 'neuf', lu: lu('2026-02-11', 4820), fournisseur: 'Eau du Nord', docs, recus: {}, ...o })?.id;
  assert.equal(f({}), 'x');
  assert.equal(f({ id: 'x', lu: null }), 'x');
  assert.equal(f({ lu: lu('2026-03-10', 4820) }), undefined);
  assert.equal(f({ lu: lu('2026-02-11', 4821) }), undefined);
  assert.equal(f({ lu: lu('2026-02-11', 4820, { devine: true }) }), undefined);
  assert.equal(f({ fournisseur: 'Garage Bleu' }), undefined);
  assert.equal(f({ docs: [{ ...docs[0], ticketCarte: true }] }), undefined);
  // Deux achats pareils le même jour, venus de deux mails : ce sont deux pièces.
  assert.equal(f({ recus: { autre: { doc: 'x' } } }), undefined);
  // Le même PDF reçu deux fois, avant que le dossier soit relu.
  assert.equal(f({ docs: [], recus: { autre: { doc: 'neuf' } } }), 'neuf');
});

test('rangement : dossier existant, année de la facture, jamais un nom déjà pris', () => {
  const x = { date: '2025-12-31', dateMail: '2026-01-02', fournisseur: 'EAU du nord', objet: 'F 12/a.pdf', dossiers: ['Pro', 'Pro/2025', 'Pro/2025/Eau du Nord'] };
  assert.equal(destination(x), 'Pro/2025/Eau du Nord/2026-01-02_EAU du nord_F 12 a.pdf');
  assert.equal(destination({ ...x, fichiers: ['Pro\\2025\\Eau du Nord\\2026-01-02_EAU du nord_F 12 a.pdf'] }), 'Pro/2025/Eau du Nord/2026-01-02_EAU du nord_F 12 a (2).pdf');
  assert.equal(destination({ ...x, date: '2026-01-02', objet: '??' }), 'Pro/2026/EAU du nord/2026-01-02_EAU du nord_facture.pdf');
  // Ce nom n'impose ni date ni montant : le document garde le dernier mot.
  const a = analyserFacture({ relatif: destination(x), nom: '2026-01-02_EAU du nord_F 12 a.pdf' }, 'Facture n° 12 du 31/12/2025\nTotal TTC 48,20 €');
  assert.deepEqual([a.date, a.total], ['2025-12-31', { montant: 4820, sur: false }]);
  assert.deepEqual([dateRetenue('2025-12-31', '2026-01-02'), dateRetenue('2024-12-31', '2026-01-02'), dateRetenue('2026-02-02', '2026-01-02'), dateRetenue(null, '2026-01-02')], ['2025-12-31', '2026-01-02', '2026-01-02', '2026-01-02']);
});

test('facture en anglais : date lue, et reconnue quand elle était déjà dans le dossier', () => {
  const lire = (relatif) => analyserFacture({ relatif, nom: 'Invoice-X1.pdf' }, 'Invoice\nDate due April 2, 2026\nDate of issue March 3, 2026\n€12.00 due April 2, 2026\nSubtotal €10.00\nTotal €12.00\nAmount due €12.00');
  const ancien = { id: 'a', ...lire('Pro/2026/Service Essai/Invoice-X1.pdf') };
  assert.deepEqual([ancien.date, ancien.total.montant], ['2026-03-03', 1200]);
  assert.equal(dejaLa({ id: 'b', lu: lire('Invoice-X1.pdf'), fournisseur: 'Service Essai', docs: [ancien], recus: {} })?.id, 'a');
});

test('à télécharger : la ligne part quand la facture arrive, une facture par mail', () => {
  const recu = (mail, date, issue = 'attente') => ({ type: 'mail-recu', mail, valeurs: { regle: 'r', fournisseur: 'Mobile Plus', date, sujet: 's', issue } });
  const m = etat(recu('a', '2026-01-15'), recu('b', '2026-02-15'), recu('c', '2026-02-15', 'range'), recu('d', '2026-02-16'), { type: 'mail-recu', mail: 'd', valeurs: { issue: 'fait' } });
  assert.deepEqual(aTelecharger(m, []).map((x) => x.cle), ['a', 'b']);
  assert.deepEqual(aTelecharger(m, [doc('1', 'Mobile Plus', '2026-01-13', 1730)]).map((x) => x.cle), ['b']);
  assert.deepEqual(aTelecharger(m, [doc('1', 'Mobile Plus', '2026-02-13', 1730), doc('2', 'Autre', '2026-01-13', 1730)]).map((x) => x.cle), ['a']);
});

test('expéditeurs inconnus : groupés, sans ceux ignorés ou déjà réglés', () => {
  const x = (de, date, sujet = 'Votre facture') => ({ de, date, sujet }), r = regleMail({ de: 'eau.test', sujet: 'facture', fournisseur: 'Eau' });
  const m = etat({ type: 'mail-regle', cle: cleRegle(r), regle: r }, { type: 'mail-ignore', de: 'pub@p.test' });
  assert.deepEqual(expediteursInconnus([x('a@a.test', '2026-01-01'), x('a@a.test', '2026-02-01'), x('pub@p.test', '2026-01-01'), x('f@eau.test', '2026-01-01')], m), [{ ...x('a@a.test', '2026-02-01'), n: 2 }]);
});

test('un événement inconnu reste sans effet, comme sur une version plus ancienne', () => {
  const base = rejouer([]), avec = rejouer([{ id: 'z', t: '2026-01-01', type: 'futur-truc', x: 1 }]);
  assert.deepEqual(avec, base);
});

test('plusieurs ordinateurs : chacun peut prendre un mail, sans se précipiter', () => {
  const p = (min, x) => peutPrendre({ seul: false, habituel: false, date: '2026-03-02', jour: '2026-03-02', vu: 0, maintenant: min * 60000, ...x });
  assert.deepEqual([p(0, { seul: true }), p(4, { habituel: true }), p(5, { habituel: true })], [true, false, true]);
  assert.deepEqual([p(20), p(40), p(4, { date: '2026-03-01' }), p(5, { date: '2026-03-01' })], [false, true, false, true]);
  const recu = (issue) => ({ type: 'mail-recu', mail: 'a', valeurs: { issue } });
  assert.equal(etat(recu('attente'), recu('fait'), recu('attente')).recus.a.issue, 'fait');
});

test('facture et reçu du même achat dans un mail : la facture seule', () => {
  const p = (nom, montant) => ({ nom, lu: montant && { total: { montant } } }), noms = (...l) => sansRecuEnDouble(l).map((x) => x.nom);
  assert.deepEqual(noms(p('Invoice-1.pdf', 2400), p('Receipt-9.pdf', 2400)), ['Invoice-1.pdf']);
  assert.deepEqual(noms(p('Reçu.pdf'), p('Facture.pdf', 2400)), ['Facture.pdf']);
  assert.deepEqual(noms(p('Invoice-1.pdf', 2400), p('Receipt-9.pdf', 700)), ['Invoice-1.pdf', 'Receipt-9.pdf']);
  assert.deepEqual(noms(p('Receipt-9.pdf', 2400), p('Conditions.pdf')), ['Receipt-9.pdf', 'Conditions.pdf']);
});

test('un mail sans PDF n’est un rappel que si son sujet parle de facture', () => {
  assert.deepEqual(['Votre reçu', 'Subscription receipt', 'Facture de mars', 'Mettez à jour votre compte', 'Bienvenue'].map(sujetDeFacture), [true, true, true, false, false]);
});
