// Reprend la dernière version de la Liseuse de factures dans « liseuse/ », sans en changer une ligne.
//   node scripts/reprendre-liseuse.mjs <clone du dépôt Liseuse> [référence git]
// Sans référence : la branche « main » de la Liseuse, sa version de référence.
// Lancé tout seul par .github/workflows/reprendre-liseuse.yml.
// Ce qui est propre à Ma Comptabilité est dans « pont/ » et « src/liseuse.js ». Ne jamais modifier « liseuse/ » ni « src-tauri/src/liseuse.rs » à la main.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const [depot, refDonnee] = process.argv.slice(2);
if (!depot) { console.error('Usage : node scripts/reprendre-liseuse.mjs <clone du dépôt Liseuse> [référence]'); process.exit(1); }
const git = (...a) => execFileSync('git', ['-C', depot, ...a], { encoding: 'utf8', maxBuffer: 1e8 });
const ref = refDonnee ?? 'refs/remotes/origin/main';
const lire = (f) => git('show', `${ref}:${f}`);

const ici = path.resolve(import.meta.dirname, '..');
const { version } = JSON.parse(lire('package.json')), commit = git('rev-parse', ref).trim();
const marque = path.join(ici, 'liseuse/origine.json');
const avant = fs.existsSync(marque) ? JSON.parse(fs.readFileSync(marque, 'utf8')) : null;
// L'ancien dépôt de la Liseuse s'est arrêté : y revenir par erreur ferait perdre des fonctions.
if (!refDonnee && avant && version.localeCompare(avant.version, 'fr', { numeric: true }) < 0) { console.error(`Refusé : Liseuse ${version}, plus ancienne que la ${avant.version} déjà reprise. Est-ce le bon dépôt (liseuse-de-factures) ?`); process.exit(1); }

// Interface : copie exacte.
fs.rmSync(path.join(ici, 'liseuse'), { recursive: true, force: true });
for (const f of git('ls-tree', '-r', '--name-only', ref, 'src').split('\n').filter(Boolean)) {
  if (f === 'src/api.js') continue; // remplacé par pont/api.js
  fs.mkdirSync(path.dirname(path.join(ici, 'liseuse', f)), { recursive: true });
  fs.writeFileSync(path.join(ici, 'liseuse', f), execFileSync('git', ['-C', depot, 'show', `${ref}:${f}`], { maxBuffer: 1e8 }));
}
const page = lire('index.html').replaceAll('"/src/', '"/liseuse/src/').replace('</head>', '  <link rel="stylesheet" href="/pont/style.css" />\n  </head>');
if (!page.includes('/liseuse/src/main.js') || !page.includes('/pont/style.css')) throw new Error('La page de la Liseuse a changé de forme : revoir ce script');
fs.writeFileSync(path.join(ici, 'liseuse.html'), page);

// Système : les mêmes commandes, sans le lancement de l'application ni ses essais.
const rust = lire('src-tauri/src/lib.rs'), fin = rust.indexOf('#[cfg_attr(mobile, tauri::mobile_entry_point)]');
if (fin < 0) throw new Error('Le code système de la Liseuse a changé de forme : revoir ce script');
fs.writeFileSync(path.join(ici, 'src-tauri/src/liseuse.rs'), `// Repris de la Liseuse ${version} par scripts/reprendre-liseuse.mjs. Ne pas modifier ici.\n${rust.slice(0, fin).replace(/(#\[tauri::command\]\s*\n)(async )?fn /g, '$1pub $2fn ').trimEnd()}\n`);

fs.writeFileSync(marque, `${JSON.stringify({ version, commit }, null, 2)}\n`);
console.log(avant?.commit === commit ? `Déjà à jour : Liseuse ${version}.` : `Liseuse ${avant?.version ?? 'absente'} → ${version} (${commit.slice(0, 7)}). Lancer « npm test » puis « npm run test:interface ».`);
