// Essai de l'onglet Activité dans Chromium, avec des chiffres entièrement inventés.
// Avant : npm run exemple, puis npm run dev dans une autre fenêtre.
import fs from 'node:fs';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright');
const F = {
  2024: [11800, 11850, 12500, 10900, 10800, 12150, 11450, 5750, 12650, 12100, 12250, 13100],
  2025: [12500, 12400, 12300, 11400, 11200, 12100, 11500, 5900, 12600, 12300, 12300, 12800],
  2026: [12900, 11800, 12700, 11900, 11300, 12400, 11600, 6200, 12900, 13100, 12650, 13400],
}, impayes = [60, 45, 80, 30, 70, 55, 40, 20, 110, 220, 340, 620];
let n = 0;
const ev = (type, x) => JSON.stringify({ id: `essai-${String(++n).padStart(4, '0')}`, t: new Date(Date.UTC(2027, 0, 4, 8, 0, n)).toISOString(), type: `activite-${type}`, ...x });
const l = [];
for (const [y, f] of Object.entries(F)) f.forEach((v, i) => { const x = v * 100, p = x - impayes[i] * 100, paye = { paye: p }; l.push(ev('mois', { mois: `${y}-${String(i + 1).padStart(2, '0')}`, le: '2027-01-04', valeurs: { facture: x, ...paye, ...(y === '2026' ? { recettes: Math.round(v / 30.8), cb: Math.round(p * 0.72), vir: Math.round(p * 0.19), esp: Math.round(p * 0.06), aut: p - Math.round(p * 0.72) - Math.round(p * 0.19) - Math.round(p * 0.06), con: Math.round(x * 0.96), vis: Math.round(x * 0.02), tec: Math.round(x * 0.01), div: x - Math.round(x * 0.96) - Math.round(x * 0.02) - Math.round(x * 0.01) } : {}) } })); });
[['vacances', '2025-04-22', '2025-04-24'], ['vacances', '2025-08-04', '2025-08-14'], ['absence', '2026-02-09', '2026-02-10'], ['vacances', '2026-08-03', '2026-08-14'], ['formation', '2026-11-12', '2026-11-12'], ['vacances', '2027-02-01', '2027-02-05']].forEach(([sorte, debut, fin], i) => l.push(ev('absence', { absence: `a${i}`, sorte, debut, fin, moment: 'jour' })));
for (const [y, m] of [[2024, 138000], [2025, 140000], [2026, 142000]]) l.push(ev('objectif', { annee: y, montant: m * 100 }));
l.push(ev('prime', { prime: 'r1', valeurs: { nom: 'Rosp', mois: '2025-04', recu: 640000 } }), ev('prime', { prime: '2026-fmt-4', valeurs: { recu: 241500 } }));
[['2027-01-04', 32, 98500], ['2027-01-05', 30, 92500], ['2027-01-06', 15, 46500], ['2027-01-07', 29, 90000], ['2027-01-11', 32, 98500], ['2027-01-12', 30, 92500], ['2027-01-13', 15, 46500]].forEach(([date, recettes, facture]) => l.push(ev('journee', { date, recettes, facture })));

const nav = await chromium.launch(), page = await nav.newPage({ viewport: { width: 1280, height: 1000 } });
page.setDefaultTimeout(8000);
const erreurs = [];
page.on('console', (m) => { if (m.type() === 'error') erreurs.push(m.text()); }); page.on('pageerror', (x) => erreurs.push(String(x)));
page.on('request', (r) => { if (!/^(http:\/\/localhost:5174|data:|blob:)/.test(r.url())) erreurs.push(`appel extérieur : ${r.url()}`); });
process.on('uncaughtException', async (x) => { console.log(String(x).slice(0, 400), erreurs); await photo('echec').catch(() => {}); process.exit(1); });
const ok = (c, t) => { console.log(`${c ? 'OK   ' : 'ÉCHEC'} ${t}`); if (!c) process.exitCode = 1; };
const photo = (k) => page.screenshot({ path: `captures/activite-${k}.png`, fullPage: true });
const vue = (v) => page.click(`.sous [data-v=${v}]`), texte = async (s) => (await page.textContent(s)).replace(/[\u00a0\u202f]/g, ' '), activite = () => page.evaluate(() => window.__M.e.activite);
const attendre = (f, x) => page.waitForFunction(f, x);
fs.mkdirSync('captures', { recursive: true });
const ouvrir = async (lignes) => { fs.rmSync('exemple/donnees', { recursive: true, force: true }); fs.rmSync('exemple/partage.jsonl', { force: true }); fs.mkdirSync('exemple/donnees', { recursive: true }); fs.writeFileSync('exemple/donnees/journal.jsonl', lignes.map((x) => `${x}\n`).join('')); await page.goto('http://localhost:5174/'); await page.locator('[data-o=activite]').waitFor(); await attendre(() => !!window.__M); };
await page.clock.setFixedTime(new Date('2027-01-14T18:30:00'));

// Premier usage : rien de saisi, aucun rappel.
await ouvrir([]);
ok(await page.locator('.afaire', { hasText: 'Activité' }).count() === 0, 'aucun rappel avant la première saisie');
await page.click('[data-o=activite]');
for (const v of ['annee', 'mois', 'toutes', 'prevision', 'saisie', 'primes']) { await vue(v); const t = await texte('#vue'); ok(!/undefined|NaN|null|Infinity/.test(t), `vide, ${v} : aucun texte cassé`); await photo(`vide-${v}`); }
await vue('saisie');
await page.fill('[data-form=act-journee] [name=recettes]', '28'); await page.fill('[data-form=act-journee] [name=facture]', 'abc'); await page.click('[data-form=act-journee] .fort');
ok(/pas lisible/.test(await texte('#message')) && await page.inputValue('[data-form=act-journee] [name=recettes]') === '28', 'montant illisible : refusé, saisie gardée');
await page.fill('[data-form=act-journee] [name=facture]', '862,50'); await page.keyboard.press('Enter');
await attendre(() => window.__M.e.activite.journees['2027-01-14']);
ok((await activite()).journees['2027-01-14'].facture === 86250, 'première journée enregistrée avec la touche Entrée');

// Années remplies.
await ouvrir(l);
const rappel = page.locator('.afaire', { hasText: 'Saisir la journée de jeudi 14 janvier' });
ok(await rappel.count() === 1 && /Activité/.test(await rappel.textContent()), 'rappel du soir sur l’accueil');
ok(await page.locator('.afaire', { hasText: 'Mettre à jour le payé' }).count() === 0, 'payé déjà mis à jour ce mois-ci : pas de rappel');
await photo('accueil');
await rappel.getByRole('button').click();
ok(await page.inputValue('[data-form=act-journee] [name=date]') === '2027-01-14', 'le rappel ouvre la bonne journée');
await photo('saisie');
await page.fill('[data-form=act-journee] [name=recettes]', '30'); await page.fill('[data-form=act-journee] [name=facture]', '920'); await page.click('[data-form=act-journee] .fort');
await attendre(() => window.__M.e.activite.journees['2027-01-14']);
await page.click('[data-a=act-jour][data-v="2027-01-12"]');
ok(await page.inputValue('[data-form=act-journee] [name=facture]') === '925', 'corriger une journée : ses chiffres sont là');
await page.fill('[data-form=act-journee] [name=date]', '2027-01-11'); ok(await page.inputValue('[data-form=act-journee] [name=facture]') === '985', 'changer de date montre ce jour-là');
await page.fill('[name="paye-2026-12"]', '13 100,50'); await page.click('[data-form=act-payes] .fort');
await attendre(() => window.__M.e.activite.mois['2026-12'].paye === 1310050);
ok((await activite()).mois['2026-12'].payeLe === '2027-01-14', 'payé corrigé, date de mise à jour');
await page.click('[data-a=act-anciens]'); const vieux = await page.locator('[data-form=act-payes] [name^="paye-2026-"]').count(); ok(vieux === 12, `mois plus anciens non soldés (${vieux})`); 
await page.fill('[data-form=act-absence] [name=debut]', '2027-03-08'); await page.fill('[data-form=act-absence] [name=fin]', '2027-03-12'); await page.click('[data-form=act-absence] .btn');
await attendre(() => Object.keys(window.__M.e.activite.absences).length === 7); ok(true, 'absence ajoutée');
await page.click('#act-reprise summary'); await page.click('[data-a=act-grille][data-v="2020"]');
await page.fill('[name="facture-2020-01"]', '10800'); await page.fill('[name="paye-2020-01"]', '10740,5'); await photo('reprise'); await page.click('[data-form=act-annee] .fort');
await attendre(() => window.__M.e.activite.mois['2020-01']?.paye === 1074050); ok(await page.locator('#act-reprise details[open]').count() === 1, 'année ancienne reprise, tableau toujours ouvert');

for (const v of ['annee', 'mois', 'toutes', 'prevision', 'primes']) { await vue(v); const t = await texte('#vue'); ok(!/undefined|NaN|null|Infinity/.test(t), `rempli, ${v} : aucun texte cassé`); await photo(v); }
await vue('annee'); await page.click('[data-a=act-annee][data-v="2026"]'); await photo('annee-2026');
ok(/142 850 €/.test(await texte('.cartes')) && /3 550 € de plus qu’en 2025/.test(await texte('.cartes')), 'année 2026 : total et écart avec 2025');
ok(/En baisse : 4 demi-journées d’absence de plus/.test(await texte('table[aria-label="Explication mois par mois"]')), 'février : la baisse est expliquée');
await page.click('.graphique [data-v="2026-08"]'); await photo('mois-aout'); ok(/Août 2026/.test(await texte('h2.manchette')), 'un clic sur la barre ouvre le mois');
await vue('prevision');
ok(/Aucune absence n’est notée en août 2027/.test(await texte('#vue')), 'vacances d’août pas encore notées : c’est dit');
const total = () => texte('.cartes'), avant = await total();
await page.fill('[data-form=act-essai] [name=jour]', '2027-05-26'); await page.click('[data-form=act-essai] .btn'); await page.locator('[data-a=act-oter-essai]').waitFor(); await photo('prevision-essai');
ok(await total() !== avant && /du 24 mai au 28 mai/.test(await texte('[data-a=act-oter-essai]')), 'une semaine d’essai change le total');
await page.click('[data-a=act-oter-essai]'); ok(await total() === avant && Object.keys((await activite()).absences).length === 7, 'essai retiré, rien de noté');
await vue('primes');
await page.fill('[name=bSans]', '600'); await page.fill('[name=bAld]', '100'); await page.fill('[name=dSans]', '40'); await page.fill('[name=prevention]', '180'); await page.click('[data-form=act-patientele] .fort');
await attendre(() => window.__M.e.activite.patienteles[2027]); await photo('primes-estimees');
// (3 000 + 5 500 + 2 200) × 1,1 = 11 770 €
ok(/11 770 €/.test(await texte('.cartes')), 'forfait estimé avec la majoration de zone');
await page.fill('[name="recu-2027-fmt-1"]', '2950'); await page.click('[data-form=act-recues] .fort'); await page.locator('.statut', { hasText: 'Reçu' }).waitFor(); ok(true, 'le reçu remplace l’estimé');
await page.reload(); await page.locator('[data-o=activite]').click(); await vue('primes'); ok(/2 950 €/.test(await texte('.cartes')), 'tout est retrouvé après réouverture');
await page.setViewportSize({ width: 720, height: 900 });
for (const v of ['annee', 'mois', 'toutes', 'prevision', 'saisie', 'primes']) { await vue(v); ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `fenêtre étroite, ${v} : rien ne déborde`); await photo(`etroit-${v}`); }
ok(!erreurs.length, `aucune erreur ni appel extérieur${erreurs.length ? ` : ${erreurs.join(' | ')}` : ''}`);
await nav.close();
