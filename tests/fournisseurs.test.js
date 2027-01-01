import test from 'node:test';
import assert from 'node:assert/strict';
import { fournisseursRetenus, indices } from '../src/coeur/fournisseurs.js';

test('indices d’un magasin : SIREN avec sa clé, site, téléphone', () => {
  assert.deepEqual(indices('OUTILLAGE SIRET 732 829 320 00074 TVA FR 44 732829320 TEL 01.02.03.04.05 WWW.OUTILS-ESSAI.TEST CLIENT@GMAIL.COM TICKET 123456789'), ['siren 732829320', 'site OUTILS-ESSAI.TEST', 'tel 0102030405']);
  assert.deepEqual(indices(), []);
});

test('un nom écrit une fois est proposé pour les pièces du même magasin', () => {
  const d = (id, fournisseur, entete) => ({ id, fournisseur, entete });
  const moi = 'TEL 06 11 22 33 44', c = { a: { fournisseur: 'Le Hangar à Outils' } };
  const docs = [
    d('a', 'Le Hangar à Outils', `SIRET 73282932000074 TOTAL 12,00 ${moi}`),
    d('b', null, `SIRET 732 829 320 00074 TOTAL 45,10 ${moi}`),
    d('c', null, 'LE HANGAR A OUTILS CARTE BANCAIRE'),
    d('d', null, `BOULANGERIE TOTAL 3,00 ${moi}`),
    d('e', 'Papeterie', `PAPETERIE TOTAL 8,00 ${moi}`),
  ];
  const f = fournisseursRetenus(docs, c);
  assert.deepEqual(docs.slice(1, 4).map(f), ['Le Hangar à Outils', 'Le Hangar à Outils', '']);
  assert.equal(f(undefined), '');
  assert.equal(fournisseursRetenus(docs, {})(docs[1]), '');
  // Deux magasins possibles : rien n'est proposé.
  const deux = [...docs, d('g', 'Jardin Bleu', 'WWW.JARDIN-ESSAI.TEST'), d('h', null, 'SIRET 73282932000074 WWW.JARDIN-ESSAI.TEST')];
  assert.equal(fournisseursRetenus(deux, { ...c, g: { fournisseur: 'Jardin Bleu' } })(deux.at(-1)), '');
  // Un nom qui est aussi un mot courant chez les autres ne désigne personne.
  const total = [...docs, d('t', 'Total', 'STATION TOTAL')];
  assert.equal(fournisseursRetenus(total, { t: { fournisseur: 'Total' } })(docs[3]), '');
});
