// Essai de l'onglet Impôts dans Chromium, avec des chiffres entièrement inventés.
// Avant : npm run exemple, puis npm run dev dans une autre fenêtre.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { PDFDocument, StandardFonts } from 'pdf-lib';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright');
fs.mkdirSync('captures', { recursive: true });

// Une 2035 inventée, dessinée avec ses cases.
const doc = await PDFDocument.create(), police = await doc.embedFont(StandardFonts.Helvetica);
const feuille = (l) => { const p = doc.addPage([595, 842]); for (const [y, x, t] of l) p.drawText(t, { x, y: 842 - y, size: 8, font: police }); };
const cases = (o) => Object.entries(o).flatMap(([c, v], i) => [[100 + i * 22, 445, c], ...(v ? [[100 + i * 22, 540, v]] : [])]);
feuille([[50, 30, 'I - IMMOBILISATIONS ET AMORTISSEMENTS (B)'], [60, 531, "de l'année"], [80, 29, 'BUREAU'], [80, 175, '01/01/24'], [80, 266, '2000'], [80, 380, '2000'], [80, 411, 'L'], [80, 438, '10.0000'], [80, 505, '200'], [80, 553, '200']]);
feuille([[30, 40, 'REVENUS 2025'], ...cases({ AA: '118 000', AD: '118 000', AE: '', AG: '118 000', JY: '610', BF: '9 600', BN: '700', BH: '6 300', BJ: '4 200', BK: '27 000', BM: '3 100', BR: '51 510' }),
  ...[[17, '3 000'], [18, ''], [19, '900'], [20, '1 400'], [21, ''], [22, '1 000'], [23, '4 200'], [24, ''], [26, '900'], [27, '2 200'], [28, ''], [29, ''], [30, '']].flatMap(([n, v], i) => [[480 + i * 20, 52, String(n)], ...(v ? [[480 + i * 20, 332, v]] : [])])]);
feuille(cases({ CA: '66 490', CC: '800', CE: '67 290', CF: '', CH: '200', CL: '6 590', CN: '6 790', CP: '60 500', CR: '', DG: '3 540', DH: '3 050' }));
fs.mkdirSync('exemple/Comptabilité/Impots', { recursive: true });
fs.writeFileSync('exemple/Comptabilité/Impots/Essai 2035 2025.pdf', await doc.save());

let n = 0;
const ev = (type, x) => JSON.stringify({ id: `essai-${String(++n).padStart(4, '0')}`, t: new Date(Date.UTC(2026, 11, 30, 8, 0, n)).toISOString(), type, ...x });
const ops = [];
const mois = (i) => String(i + 1).padStart(2, '0');
for (let i = 0; i < 12; i++) {
  const m = `2026-${mois(i)}`, op = (j, libelle, e) => { if (`${m}-${j}` <= '2026-12-19') ops.push({ date: `${m}-${j}`, libelle, montant: Math.round(e * 100) }); };
  op('04', 'VIR SEPA CPAM DU NORD', 7100 + i * 40); op('12', 'REMISE CB', 2450 + i * 15); op('05', 'PRLV SEPA URSSAF NORD', -900); op('06', 'PRLV SEPA CARMF', -1150); op('07', 'VIR SEPA SCI ESSAI', -800);
  op('08', 'PRLV SEPA ORANGE SA', -62); op('10', 'CB STATION BLEUE', -140); op('11', 'PRLV SEPA EDF', -118); op('14', 'COTIS CARTE PRO', -14); op('15', 'PRLV SEPA NETTOYAGE MARTIN', -180); op('16', 'PRLV SEPA GROUPE MUTUALISTE DUVAL', -210); op('02', 'PRLV DIRECTION GENERALE DES FINANCES', -640);
}
ops.push({ date: '2026-09-09', libelle: 'CB INFORMATIQUE DUPORT', montant: -118000 }, { date: '2026-10-22', libelle: 'VIR RECU BROCANTE', montant: 15000 });
const lignes = [ev('reglage', { valeurs: { racine: 'exemple/Comptabilité' } }), ev('releve', { compte: 'ce-pro', releve: { id: 'essai-r', fichier: 'essai.pdf', format: 'pdf', fin: '2026-12-19', soldeDebut: 0, soldeFin: 500000, controle: 'ok', operations: ops } })];

const nav = await chromium.launch(), page = await nav.newPage({ viewport: { width: 1280, height: 1000 } });
page.setDefaultTimeout(60000);
const erreurs = [];
page.on('console', (m) => { if (m.type() === 'error') erreurs.push(m.text()); }); page.on('pageerror', (x) => erreurs.push(String(x)));
const ok = (c, t) => { console.log(`${c ? 'OK   ' : 'ÉCHEC'} ${t}`); if (!c) process.exitCode = 1; };
const photo = (k) => page.screenshot({ path: `captures/impots-${k}.png`, fullPage: true }), texte = async (s) => (await page.textContent(s)).replace(/[\u00a0\u202f]/g, ' ');
const vue = (v) => page.click(`.sous [data-v=${v}]`), attendre = (f, x) => page.waitForFunction(f, x), benefice = async () => Number((await texte('.cartes b')).replace(/\D/g, '')), propre = (t) => !/undefined|NaN|null|Infinity|\[object/.test(t);
process.on('uncaughtException', async (x) => { console.log(String(x).slice(0, 500), erreurs); await photo('echec').catch(() => {}); process.exit(1); });
const ouvrir = async (l) => { fs.rmSync('exemple/donnees', { recursive: true, force: true }); fs.rmSync('exemple/partage.jsonl', { force: true }); fs.mkdirSync('exemple/donnees', { recursive: true }); fs.writeFileSync('exemple/donnees/journal.jsonl', l.map((x) => `${x}\n`).join('')); await page.goto('http://localhost:5174/'); await attendre(() => !!window.__M); await page.click('[data-o=impots]'); };
await page.clock.setFixedTime(new Date('2026-12-30T14:00:00'));

await ouvrir([]);
for (const v of ['ranger', 'reglages', 'resultat']) { await vue(v); ok(propre(await texte('#vue')), `vide, ${v} : aucun texte cassé`); }

await ouvrir(lignes);
await page.waitForFunction(() => window.__M.maj, null, { timeout: 45000 }); // le premier passage lit aussi les scans
ok(propre(await texte('#vue')) && /à ranger/.test(await texte('.alerte')), 'simulation affichée, le reste à ranger est signalé');
const entiere = await benefice(); await photo('depart');
await page.click('[data-a=imp-entiere][data-v="0"]'); ok(await benefice() < entiere, 'relevés seulement : moins que l’année entière'); await page.click('[data-a=imp-entiere][data-v="1"]');

await vue('ranger'); await photo('ranger');
const avant = await page.locator('[data-imp-regle]').count();
await page.selectOption('[data-imp-regle="- GROUPE MUTUALISTE"]', 'madelin'); await attendre((k) => document.querySelectorAll('[data-imp-regle]').length < k, avant);
ok(true, 'une réponse range les douze prélèvements du même nom');
await page.selectOption('[data-imp-regle^="- DIRECTION"]', 'perso'); await page.selectOption('[data-imp-regle^="- INFORMATIQUE"]', 'bien'); await page.selectOption('[data-imp-regle^="+ RECU"], [data-imp-regle^="+ BROCANTE"]', 'perso');
await page.locator('text=Tout est rangé.').waitFor(); ok(true, 'tout est rangé');

await vue('reglages'); await page.click('[data-a=imp-chercher]'); await attendre(() => window.__M.e.fiscal.references[2025]);
ok(await page.evaluate(() => window.__M.e.fiscal.references[2025].resultat) === 60500 && await page.evaluate(() => window.__M.e.fiscal.references[2025].biens.length) === 1, 'ancienne 2035 trouvée et lue, avec son matériel à amortir');
await page.fill('[name=csg]', '3 880'); await page.fill('[name=reintegrerVoiture]', '300'); await page.click('[data-form=imp-annee] .fort'); await attendre(() => window.__M.e.fiscal.annees[2026]?.csg === 388000);
await page.fill('[data-form=imp-ajout] [name=libelle]', 'Congrès payé en perso'); await page.fill('[data-form=imp-ajout] [name=montant]', 'abc'); await page.selectOption('[data-form=imp-ajout] [name=ligne]', 'reception'); await page.click('[data-form=imp-ajout] .btn');
ok(/pas lisible/.test(await texte('#message')) && await page.inputValue('[data-form=imp-ajout] [name=libelle]') === 'Congrès payé en perso', 'montant illisible : refusé, saisie gardée');
await page.fill('[data-form=imp-ajout] [name=montant]', '420'); await page.click('[data-form=imp-ajout] .btn'); await attendre(() => Object.keys(window.__M.e.fiscal.ajouts).length === 1);
await page.selectOption('[data-imp-duree]', '3'); await attendre(() => Object.values(window.__M.e.fiscal.durees)[0] === 3); ok(propre(await texte('#vue')), 'compléter : aucun texte cassé'); await photo('completer');
await vue('resultat'); await page.evaluate(() => scrollTo(0, 0)); await page.click('[data-a=imp-detail][data-v=voiture]'); await photo('resultat');
const t = await texte('#vue'); ok(propre(t) && /60 500 € en 2025/.test(t) && !/à ranger/.test(t), 'comparaison avec 2025');
await page.selectOption('table.interieur select', 'perso'); await attendre(() => Object.keys(window.__M.e.fiscal.lignes).length >= 1); ok(true, 'une opération se déplace depuis le détail');
await page.reload(); await attendre(() => window.__M?.e.fiscal.references[2025]); ok(true, 'réponses gardées après redémarrage');
await page.setViewportSize({ width: 700, height: 900 }); await page.click('[data-o=impots]'); ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'fenêtre étroite : rien ne dépasse');
ok(!erreurs.length, `aucune erreur (${erreurs.slice(0, 3).join(' | ')})`);
await nav.close();
