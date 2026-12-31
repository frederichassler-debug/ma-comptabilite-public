import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { suivre } from '../src/coeur/reperes.js';

const F = '/ic/Comptabilité/Factures', O = '/ic/Comptabilité/Originaux à vérifier';
const va = (marque, lots, fichiers) => suivre({ marques: [{ id: 'x', path: marque }], lots, factures: F, originaux: O, fichiers })[0]?.path;
const lot = (actions, annule) => ({ actions, annule });

test('un repère suit une facture renommée, et jamais la copie mise de côté', () => {
  const l = [lot([{ de: 'Pro/a.pdf', vers: 'Pro/b.pdf', original: 'Pro/a.pdf' }])];
  assert.equal(va(`${F}/Pro/a.pdf`, l, [`${F}/Pro/b.pdf`, `${O}/Pro/a.pdf`]), `${F}/Pro/b.pdf`);
  assert.equal(va(`${O}/Pro/a.pdf`, l, [`${F}/Pro/b.pdf`, `${O}/Pro/a.pdf`]), `${F}/Pro/b.pdf`);
});
test('deux changements de suite, puis un retour en arrière', () => {
  const un = { de: 'Pro/a.pdf', vers: 'Pro/b.pdf', original: 'Pro/a.pdf' }, deux = { de: 'Pro/b.pdf', vers: 'SCI/b.pdf', original: 'Pro/b.pdf' };
  assert.equal(va(`${F}/Pro/a.pdf`, [lot([un]), lot([deux])], [`${F}/SCI/b.pdf`]), `${F}/SCI/b.pdf`);
  assert.equal(va(`${F}/SCI/b.pdf`, [lot([un]), lot([deux], true)], [`${F}/Pro/b.pdf`]), `${F}/Pro/b.pdf`);
  assert.equal(va(`${F}/Pro/b.pdf`, [lot([{ ...un, etat: 'annule' }])], [`${F}/Pro/a.pdf`]), `${F}/Pro/a.pdf`);
});
test('rien ne bouge si le document est encore là, si c’était une copie, ou si la suite est inconnue', () => {
  const l = [lot([{ de: 'Pro/a.pdf', vers: 'Pro/b.pdf', original: 'Pro/a.pdf' }])];
  assert.equal(va(`${F}/Pro/a.pdf`, l, [`${F}/Pro/a.pdf`, `${F}/Pro/b.pdf`]), undefined);
  assert.equal(va(`${F}/Pro/a.pdf`, [lot([{ de: 'Pro/a.pdf', vers: 'Pro/b.pdf', garder: true }])], [`${F}/Pro/b.pdf`]), undefined);
  assert.equal(va(`${F}/Pro/a.pdf`, l, []), undefined);
});
test('chemins Windows et accents codés autrement', () => {
  const [r] = suivre({ marques: [{ id: 1, path: 'C:\\ic\\F\\Pro\\é.pdf'.normalize('NFD') }], lots: [lot([{ de: 'Pro/é.pdf', vers: 'Pro/b.pdf' }])], factures: 'C:\\ic\\F', originaux: 'C:\\ic/O', fichiers: ['C:\\ic\\F\\Pro\\b.pdf'] });
  assert.deepEqual(r, { id: 1, path: 'C:\\ic\\F\\Pro\\b.pdf', name: 'b.pdf' });
});

// Garde-fous pour les prochaines versions de la Liseuse : tout ce qu'elle demande au système doit avoir une réponse ici.
test('la Liseuse reprise ne demande rien que le programme ne sache faire', () => {
  const lire = (f) => fs.readFileSync(f, 'utf8'), sources = fs.readdirSync('liseuse/src').filter((f) => f.endsWith('.js')).map((f) => lire(`liseuse/src/${f}`)).join('\n');
  const reponses = lire('src/api.js') + lire('src/liseuse.js') + lire('pont/api.js');
  for (const nom of new Set([...sources.matchAll(/\bapi\.(\w+)/g)].map((m) => m[1]).filter((n) => n !== 'js'))) assert.match(reponses, new RegExp(`\\b${nom}(:|\\()`), `api.${nom} manque dans src/api.js`);
  const main = lire('liseuse/src/main.js');
  for (const nom of lire('vite.config.js').match(/COMMANDES = \[(.*?)\]/)[1].match(/\w+/g)) assert.match(main, new RegExp(`(function|const) ${nom}\\b|import .*\\b${nom}\\b`), `${nom} n’existe plus dans la Liseuse`);
  const rust = lire('src-tauri/src/lib.rs'), rustLiseuse = lire('src-tauri/src/liseuse.rs');
  for (const [, nom] of lire('src/api.js').split('liseuse: {')[1].split('ouvrirBanque')[0].matchAll(/appel\('(\w+)'/g)) { assert.ok(rust.includes(`liseuse::${nom}`), nom); assert.match(rustLiseuse, new RegExp(`pub (async )?fn ${nom}\\b`)); }
  // Une commande système nouvelle doit être branchée, ou rangée ici parce que le programme a déjà la sienne.
  const autrement = ['read_pdf', 'startup_folder', 'open_file', 'reveal_file', 'print_window'];
  for (const [, nom] of rustLiseuse.matchAll(/#\[tauri::command\]\s*\npub (?:async )?fn (\w+)/g)) assert.ok(autrement.includes(nom) || rust.includes(`liseuse::${nom}`), `commande ${nom} à brancher`);
});
