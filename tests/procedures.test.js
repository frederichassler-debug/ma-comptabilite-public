// Onglet Procédures : tout est inventé.
import test from 'node:test';
import assert from 'node:assert/strict';
import { rejouer } from '../src/coeur/journal.js';
import { cheminIci, cheminPartage, dossiers, lignes, manqueAuMail, parSociete, rappels, taches, totaux } from '../src/coeur/procedures.js';

let n = 0;
const ev = (type, x) => ({ id: `p${String(++n).padStart(3, '0')}`, t: new Date(Date.UTC(2030, 0, 1, 8, 0, n)).toISOString(), type: `procedure-${type}`, ...x });
const ligne = (cle, sorte, valeurs, dossier = 'a') => ev('ligne', { dossier, ligne: cle, sorte, valeurs });
const etat = (...l) => rejouer([ev('dossier', { dossier: 'a', valeurs: { titre: 'Essai' } }), ...l]).procedures;

test('une tâche se coche, se décoche et se retire sans rien perdre', () => {
  const l = [ligne('t1', 'tache', { texte: 'Écrire' }), ligne('t2', 'tache', { texte: 'Appeler', date: '2030-01-09' }), ligne('t1', 'tache', { fait: '2030-01-02' })];
  let p = etat(...l);
  assert.deepEqual([taches(p, 'a').aFaire.map((t) => t.cle), taches(p, 'a').faites.map((t) => t.texte)], [['t2'], ['Écrire']]);
  p = etat(...l, ligne('t1', 'tache', { fait: null }), ligne('t2', 'tache', { retire: true }));
  assert.deepEqual(taches(p, 'a').aFaire.map((t) => t.cle), ['t1']);
  p = etat(...l, ligne('t2', 'tache', { retire: true }), ligne('t2', 'tache', { retire: false }));
  assert.equal(taches(p, 'a').aFaire[0].texte, 'Appeler');
});

test('reste à obtenir : réclamé moins remboursé, frais à part', () => {
  const p = etat(ligne('m1', 'montant', { type: 'reclame', montant: 50000 }), ligne('m2', 'montant', { type: 'recu', montant: 12000 }), ligne('m3', 'montant', { type: 'frais', montant: 700 }));
  assert.deepEqual(totaux(p, 'a'), { reclame: 50000, frais: 700, recu: 12000, reste: 38000 });
});

test('rappels : retard et semaine à venir, rien pour un dossier clos', () => {
  const l = [ligne('t1', 'tache', { texte: 'En retard', date: '2030-02-01' }), ligne('t2', 'tache', { texte: 'Plus tard', date: '2030-03-30' }), ligne('t3', 'tache', { texte: 'Sans date' }), ligne('t4', 'tache', { texte: 'Faite', date: '2030-02-09', fait: '2030-02-02' }), ligne('d1', 'date', { texte: 'Audience', date: '2030-02-17' }), ligne('d2', 'date', { texte: 'Passée', date: '2030-02-09' })];
  const [r] = rappels(etat(...l), '2030-02-10');
  assert.deepEqual([r.taches.map((t) => t.cle), r.dates.map((d) => d.cle)], [['t1'], ['d1']]);
  assert.deepEqual(rappels(etat(...l, ev('dossier', { dossier: 'a', valeurs: { etat: 'clos' } })), '2030-02-10'), []);
});

test('les dossiers clos passent après, les lignes restent dans leur dossier, une sorte inconnue est ignorée', () => {
  const p = etat(ev('dossier', { dossier: 'b', valeurs: { titre: 'Autre' } }), ev('dossier', { dossier: 'a', valeurs: { etat: 'clos' } }), ligne('x', 'contact', { texte: 'Une personne' }, 'b'), ligne('y', 'mystere', { texte: '?' }));
  assert.deepEqual(dossiers(p).map((d) => d.cle), ['b', 'a']);
  assert.deepEqual([lignes(p, 'a', 'contact').length, lignes(p, 'b', 'contact').length, p.lignes.y], [0, 1, undefined]);
});

test('une pièce d’iCloud choisie sur Mac s’ouvre sur PC, même avec des accents décomposés', () => {
  const mac = '/Users/x/CloudDocs/Comptabilité', pc = 'C:\\Users\\y\\iCloudDrive\\Comptabilité';
  const piece = cheminPartage('/Users/x/CloudDocs/Essai/reçu.pdf'.normalize('NFD'), mac);
  assert.deepEqual(piece, { icloud: 'Essai/reçu.pdf' });
  assert.equal(cheminIci(piece, pc), 'C:\\Users\\y\\iCloudDrive\\Essai\\reçu.pdf');
  assert.deepEqual(cheminPartage('C:\\Autre\\a.pdf', pc), { fichier: 'C:\\Autre\\a.pdf' });
  assert.equal(cheminIci(piece, null), null);
});

test('un mail ne part que complet, et une seule fois', () => {
  const c = { a: 'a@exemple.fr, b@exemple.fr', objet: 'Essai', corps: 'Bonjour' };
  assert.equal(manqueAuMail(c), '');
  assert.match(manqueAuMail({ ...c, corps: 'Rendu le [date]' }), /\[date\]/);
  for (const x of [{ a: '' }, { a: 'a@exemple' }, { cc: 'rien' }, { objet: ' ' }, { corps: undefined }, { envoye: '2030-01-01' }]) assert.notEqual(manqueAuMail({ ...c, ...x }), '');
});

test('personnes rangées par société, puis par service', () => {
  const c = (texte, societe, service) => ({ texte, societe, service });
  const r = parSociete([c('a', 'Duval', 'Pose'), c('b'), c('c', 'Duval', ''), c('d', 'Duval', 'Pose'), c('e', 'Duval', 'Direction')]);
  assert.deepEqual(r.seules.map((x) => x.texte), ['b']);
  assert.deepEqual(r.societes.map((s) => [s.nom, s.services.map((v) => [v.nom, v.gens.map((x) => x.texte).join('')])]), [['Duval', [['', 'c'], ['Pose', 'ad'], ['Direction', 'e']]]]);
});
