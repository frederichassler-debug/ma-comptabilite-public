// Essai de Pro › Impression dans Chromium, avec des factures et un ancien outil entièrement inventés. Aucune imprimante n'est utilisée.
// Avant : npm run exemple, puis npm run dev dans une autre fenêtre.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { PDFDocument, StandardFonts } from 'pdf-lib';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright');
const PRO = 'exemple/Comptabilité/Factures/Pro/2026', ANCIEN = 'exemple/ancienne-impression.json';
for (const f of ['exemple/donnees', 'exemple/partage.jsonl', 'exemple/mails.json', ANCIEN]) fs.rmSync(f, { recursive: true, force: true });
fs.mkdirSync('captures', { recursive: true });
async function facture(dossier, nom, date, n, paysage = false) {
  const d = await PDFDocument.create(), f = await d.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < n; i++) { const p = d.addPage(paysage ? [842, 595] : [595, 842]); (i ? ['Conditions'] : [dossier, `Facture du ${date}`, 'Total TTC 12,00 €']).forEach((t, j) => p.drawText(t, { x: 40, y: 500 - j * 25, size: 12, font: f })); }
  fs.mkdirSync(`${PRO}/${dossier}`, { recursive: true }); fs.writeFileSync(`${PRO}/${dossier}/${nom}`, await d.save());
}
await facture('Zinguerie', 'z-mars.pdf', '03/03/2026', 3);
await facture('Zinguerie', 'z-fevrier.pdf', '03/02/2026', 3);
await facture('Ardoise', 'a.pdf', '05/02/2026', 2, true);

const nav = await chromium.launch(), page = await nav.newPage({ viewport: { width: 1280, height: 1000 } });
page.setDefaultTimeout(10000);
const erreurs = [];
page.on('console', (m) => { if (m.type() === 'error') erreurs.push(m.text()); });
page.on('pageerror', (x) => erreurs.push(String(x)));
const photo = (n) => page.screenshot({ path: `captures/impression-${n}.png`, fullPage: true });
process.on('uncaughtException', async (x) => { console.log(String(x).slice(0, 400), erreurs); await photo('echec').catch(() => {}); process.exit(1); });
const ok = (c, t) => { console.log(`${c ? 'OK   ' : 'ÉCHEC'} ${t}`); if (!c) process.exitCode = 1; };
const calme = async () => { await page.waitForTimeout(300); await page.waitForFunction(() => window.__M?.maj && !window.__M.avancement && !window.__M.mails.enCours, null, { timeout: 60000 }); };
const noms = () => page.locator('[data-imprimer]').evaluateAll((l) => l.map((x) => x.parentElement.querySelector('.lien').textContent));
const ouvrir = async () => { await page.click('[data-a=onglet][data-o=pro]'); await page.click('[data-r=impression]'); };
// Chaque impression est remplacée par un relevé des feuilles : « p » pour une page, « - » pour une face blanche.
await page.addInitScript(() => { window.__envois = []; window.print = () => window.__envois.push([...document.querySelectorAll('#a-imprimer > div')].map((d) => { const i = d.querySelector('img'); return i ? (i.naturalHeight > i.naturalWidth ? 'p' : 'L') : '-'; }).join('')); });
const envois = () => page.evaluate(() => window.__envois);
const sortie = () => page.locator('#sortie').waitFor();

await page.clock.setFixedTime(new Date('2026-04-02T09:00:00'));
await page.goto('http://localhost:5174/');
await page.click('[data-a=dossier]'); await calme();
ok(await page.locator('.afaire', { hasText: 'pour le classeur' }).count() === 0, 'pas de rappel tant que le point de départ est inconnu');
await ouvrir();
ok(/Point de départ/.test(await page.textContent('#vue')) && !(await noms()).length, 'sans ancien outil : le point de départ est demandé');
await photo('1-depart');

// L'ancien outil a tout imprimé, sauf les trois factures ajoutées ici.
const tous = fs.readdirSync('exemple/Comptabilité/Factures/Pro', { recursive: true }).filter((f) => /\.pdf$/i.test(f) && !/Zinguerie|Ardoise/.test(f));
fs.writeFileSync(ANCIEN, JSON.stringify({ deja: tous.map((f) => `C:\\Nuage\\Factures\\Pro\\${f.replaceAll('/', '\\')}`).join('\r\n'), pages: 'Fournisseur;Pages;RectoVerso\r\nZinguerie;1;oui\r\n', mode: 'Mensuel' }));
await page.click('[data-a=actualiser]'); await calme();
ok(JSON.stringify(await noms()) === JSON.stringify(['a.pdf', 'z-fevrier.pdf', 'z-mars.pdf']), `ancien outil repris ; tri par fournisseur puis par date (${await noms()})`);
await page.waitForFunction(() => /1 sur 3 pages/.test(document.querySelector('#vue').textContent));
ok(await page.inputValue('[data-impression=pages][data-fournisseur=Zinguerie]') === '1', 'pages par fournisseur reprises');
await photo('2-liste');
await page.click('[data-o=accueil]');
ok(await page.locator('.afaire', { hasText: 'Imprimer 3 factures pour le classeur' }).count() === 1, 'rappel du mois dans À faire');
await photo('3-accueil');
await ouvrir();

await page.click('[data-a=impression-lancer]'); await sortie();
ok((await envois()).join() === 'ppp-p', `une page de la zinguerie, paysage tournée, chaque facture sur sa feuille (${await envois()})`);
ok((await PDFDocument.load(await page.pdf({ preferCSSPageSize: true }))).getPageCount() === 5, 'la face blanche prend bien une page');
ok(await page.evaluate(() => !window.__M.evenements.some((e) => e.type === 'impression-faite' && !e.reprise)), 'rien n’est noté avant la réponse');
await page.click('[data-sortie] >> nth=0');
await photo('4-sortie');
await page.click('[data-a=impression-sortie]');
await page.waitForFunction(() => document.querySelectorAll('[data-imprimer]').length === 1);
ok((await noms())[0] === 'a.pdf', 'une facture pas sortie reste à imprimer');
await page.click('[data-o=accueil]');
ok(await page.locator('.afaire', { hasText: 'pour le classeur' }).count() === 0, 'mois fait : plus de rappel');
await ouvrir();

await page.selectOption('[data-impression=mois]', '2026-02');
await page.evaluate(() => { window.__envois = []; });
await page.click('[data-a=impression-mois]'); await sortie();
ok(/z-fevrier/.test(await page.textContent('#sortie')) && !/z-mars/.test(await page.textContent('#sortie')), 'réimpression d’un mois, même déjà fait');
await page.click('[data-a=impression-rien]');
ok((await noms()).length === 1, '« Rien n’est sorti » ne change rien');
await page.locator('#deja-imprimees summary').click();
await page.locator('#deja-imprimees .ligne', { hasText: 'z-mars' }).locator('[data-a=impression-refaire]').click();
await page.waitForFunction(() => document.querySelectorAll('[data-imprimer]').length === 2);
await page.click('[data-a=actualiser]'); await calme();
ok((await noms()).includes('z-mars.pdf'), 'facture à réimprimer, même après une nouvelle lecture');
await page.selectOption('[data-impression=pages][data-fournisseur=Zinguerie]', '0');
await page.waitForFunction(() => document.querySelectorAll('[data-imprimer]').length === 1);
ok(true, '« Ne pas imprimer » retire le fournisseur');
await page.selectOption('[data-impression=pages][data-fournisseur=Zinguerie]', 'toutes');
await page.click('[data-impression=rectoVerso]');
await page.evaluate(() => { window.__envois = []; });
await page.waitForFunction(() => document.querySelectorAll('[data-imprimer]').length === 2);
await page.click('[data-a=impression-lancer]'); await sortie();
ok((await envois()).join() === 'ppppp', `recto seul : aucune face blanche (${await envois()})`);
// Ce qui sort vraiment : autant de pages que de feuilles préparées.
const pdf = await PDFDocument.load(await page.pdf({ preferCSSPageSize: true }));
ok(pdf.getPageCount() === 5, `mise en page : ${pdf.getPageCount()} pages A4 pour 5`);
await page.click('[data-a=impression-sortie]');

// Gros lot : deux envois, sans couper une facture ; un fichier illisible n'arrête rien.
for (const [i, n] of [25, 20].entries()) await facture('Gros', `g${i}.pdf`, `0${i + 1}/03/2026`, n);
fs.writeFileSync(`${PRO}/Gros/abime.pdf`, 'pas un pdf');
await page.click('[data-a=actualiser]'); await calme();
await page.evaluate(() => { window.__envois = []; });
await page.click('[data-a=impression-lancer]'); await page.locator('#sortie').waitFor({ timeout: 40000 });
ok((await envois())[0].length === 25 && /Il en reste 1/.test(await page.textContent('#sortie')), 'gros lot : premier envoi de 25 pages');
await page.click('[data-a=impression-sortie]');
await page.waitForFunction(() => window.__envois.length === 2, null, { timeout: 40000 }); await sortie();
ok((await envois())[1].length === 20, 'second envoi après la réponse');
await page.click('[data-a=impression-sortie]');
await page.waitForFunction(() => !document.querySelector('#sortie') && !document.querySelectorAll('[data-imprimer]').length);
ok(await page.evaluate(() => !document.querySelector('#a-imprimer').children.length), 'mémoire libérée');
ok(!erreurs.filter((x) => !/Invalid PDF/.test(x)).length, `aucune erreur ${erreurs.join(' | ')}`);
await nav.close();
