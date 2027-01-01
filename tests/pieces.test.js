import test from 'node:test';
import assert from 'node:assert/strict';
import { rapprocher } from '../src/coeur/rapprochement.js';
import { proposerPieces, trouvee } from '../src/coeur/pieces.js';

const op = { id: 'a', date: '2026-05-20', libelle: 'CB REGIE DES LACS', montant: -7000, compte: 'ce-pro' };
const doc = (id, fournisseur, date, montant, plus = {}) => ({ id, fournisseur, date, total: montant && { montant, sur: true }, montants: montant ? [montant] : [], entete: '', nom: `${id}.pdf`, relatif: `Pro/2026/${id}.pdf`, ...plus });

test('pièces proposées : même montant, puis somme exacte, puis même fournisseur, avec la raison', () => {
  const docs = [doc('loin', 'Autre', '2026-05-20', 6990), doc('meme', 'Régie des Lacs', '2026-05-12', 3100), doc('p1', 'Régie des Lacs', '2026-05-15', 4500), doc('p2', 'Régie des Lacs', '2026-05-16', 2500), doc('pile', 'Inconnu', '2026-01-02', 7000)];
  const l = proposerPieces({ op, docs });
  assert.deepEqual(l.map((x) => x.doc.id), ['pile', 'p2', 'p1', 'meme', 'loin']);
  assert.match(l[0].raison, /Même montant/); assert.match(l[1].raison, /45,00.*compte est exact/); assert.match(l[3].raison, /Même fournisseur/); assert.equal(l[4].raison, '');
});

test('facture à ajouter : celle qui complète le compte d’abord, et celle prise ailleurs reste visible', () => {
  const docs = [doc('principale', 'Régie des Lacs', '2026-05-15', 6500), doc('ailleurs', 'X', '2026-05-15', 500), doc('libre', 'Y', '2026-05-18', 500), doc('ticket', null, '2026-05-20', 7000, { ticketCarte: true })];
  const l = proposerPieces({ op, docs, exclues: new Set(['principale']), prises: new Map([['ailleurs', { id: 'b' }]]), manque: 500 });
  assert.deepEqual(l.map((x) => x.doc.id), ['libre', 'ailleurs', 'ticket']);
  assert.match(l[0].raison, /Complète le compte/); assert.equal(l[1].prise.id, 'b');
});

test('recherche : mot par mot, sans accents, dans le texte du document et par montant', () => {
  const d = doc('scan_12', null, '2026-05-15', 7000, { entete: 'REGIE DES LACS SERVICE EAU & ASSAINISSEMENT', montants: [5200, 7000] });
  for (const q of ['eau et assainissement', 'assainissement régie', 'scan', '70', '70,00', '70.00', '52,00 €']) assert.ok(trouvee(d, q), q);
  assert.equal(trouvee(d, '70,00'), 2); assert.equal(trouvee(d, '52,00'), 1);
  for (const q of ['gaz', '52', '71,00', 'eau gaz']) assert.equal(trouvee(d, q), 0, q);
});

test('facture ajoutée à son ticket : elle passe devant, le ticket reste joint, plus rien à réclamer', () => {
  const ticket = doc('ticket', null, '2026-05-20', 7000, { ticketCarte: true, factureLiee: 'facture' }), facture = doc('facture', 'Autre nom', '2026-02-01', 7000);
  const s = rapprocher([op], [ticket, facture], { decisions: { a: { choix: 'piece', doc: 'facture', rejets: [] } } }).get('a');
  assert.deepEqual([s.statut, s.doc, s.ticket, !!s.ticketSeul], ['justifie', 'facture', 'ticket', false]);
});
