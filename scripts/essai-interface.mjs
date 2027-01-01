// Essai complet de l'interface dans Chromium, sur le dossier « exemple » (données inventées).
// Avant : npm run exemple, puis npm run dev dans une autre fenêtre.
import fs from 'node:fs';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright');
fs.rmSync('exemple/donnees', { recursive: true, force: true });
fs.rmSync('exemple/partage.jsonl', { force: true });
fs.rmSync('exemple/Liseuse de factures', { recursive: true, force: true });
// Repères déjà posés avec la Liseuse seule, sur un autre ordinateur.
{ const ref = 'ic:Comptabilité/Factures/Perso/2026/Magasin/perso.pdf', t = Date.now();
  fs.mkdirSync('exemple/Liseuse de factures/appareils', { recursive: true });
  fs.writeFileSync('exemple/Liseuse de factures/appareils/pc-1.json', JSON.stringify({ app: 'liseuse-factures', format: 1, device: 'pc-1', deviceName: 'PC', heartbeat: t, closed: true, entries: { 'c:gar': { v: { name: 'Garanties', color: '#3c9a5f', created: 1 }, t, d: 'pc-1' }, [`m:gar|${ref}#1`]: { v: { ref, page: 1, name: 'perso.pdf', mtime: 1, size: 1, added: 1, pos: 1 }, t, d: 'pc-1' } } })); }
fs.mkdirSync('captures', { recursive: true });
const nav = await chromium.launch(), page = await nav.newPage({ viewport: { width: 1280, height: 1000 } });
page.setDefaultTimeout(10000);
const erreurs = [];
page.on('console', (m) => { if (m.type() === 'error') erreurs.push(m.text()); });
process.on('uncaughtException', async (x) => { console.log(String(x).slice(0, 300), erreurs, await page.textContent('#message').catch(() => '')); await photo('echec').catch(() => {}); process.exit(1); });
page.on('pageerror', (x) => erreurs.push(String(x)));
page.on('request', (r) => { if (!/^(http:\/\/localhost:5174|data:|blob:)/.test(r.url())) erreurs.push(`appel extérieur : ${r.url()}`); });
const ok = (c, t) => { console.log(`${c ? 'OK   ' : 'ÉCHEC'} ${t}`); if (!c) process.exitCode = 1; };
const calme = () => page.waitForFunction(() => window.__M?.maj && !window.__M.avancement, null, { timeout: 90000 });
const photo = (n) => page.screenshot({ path: `captures/${n}.png`, fullPage: true });
const statuts = () => page.evaluate(() => Object.fromEntries(window.__M.e.operations.filter((o) => window.__M.statuts.has(o.id)).map((o) => [o.libelle.slice(0, 22).trim(), window.__M.statuts.get(o.id).statut])));
const titre = (t) => page.locator('.afaire', { hasText: t });
await page.clock.setFixedTime(new Date('2026-02-03T09:00:00'));

await page.goto('http://localhost:5174/');
await titre('Choisir votre dossier').waitFor();
ok(/^Version \d+\.\d+\.\d+$/.test(await page.textContent('#version')), 'numéro de version en haut à droite');
await photo('1-premier-lancement');
await page.click('[data-a=dossier]');
await calme();
ok(await titre(/Quel est le compte|De quel compte/).count() === 4, 'quatre comptes à reconnaître');
for (const [num, c] of [['123456789', 'ce-pro'], ['555555555', 'excedent-pro'], ['999999999', 'ignorer'], ['4321', 'bnp-pro']]) await page.click(`[data-a=associer][data-cle="${num}"][data-compte="${c}"]`);
await titre(/Quel est le compte|De quel compte/).first().waitFor({ state: 'detached' });
let s = await statuts();
const nb = await page.evaluate(() => window.__M.e.operations.length);
ok(nb === 16, `16 opérations importées, sans le compte perso (${nb})`);
const attendu = { 'CB LIBRAIRIE MEDICALE': 'justifie', 'PRLV SEPA URSSAF NORD': 'aucun', 'VIR SEPA VERS EPARGNE': 'aucun', 'CB STATION BLEUE FACT': 'justifie', 'CB PAPETERIE DU COIN F': 'verifier', 'PRLV SEPA ORANGE SA RE': 'justifie', 'CB HORLOGERIE FACT 170': 'manquant', 'PRLV SEPA NETTOYAGE MA': 'justifie', 'COTIS CARTE PRO': 'aucun', 'CHEQUE 0000123': 'manquant', 'PAIEMENT CB FACTURE CA': 'justifie', 'VERSEMENT ESPECES GAB': 'justifie' };
for (const [k, v] of Object.entries(attendu)) ok(s[k] === v, `${k} : ${s[k]}${s[k] === v ? '' : `, attendu ${v}`}`);
ok(await titre('Télécharger').count() === 0, 'aucun relevé réclamé : tout janvier est là');
await photo('2-accueil');

const mal = titre('que le programme lit mal');
ok(await mal.count() === 1, 'relevé mal lu : une seule demande');
await mal.getByRole('button', { name: 'Voir le relevé' }).click();
await page.frameLocator('#lecteur iframe').locator('.page-box canvas').first().waitFor();
await page.locator('#lecteur summary').click();
ok(/200,00/.test(await page.textContent('#lecteur .lues')) && /RESTAURANT/.test(await page.textContent('#lecteur .lues')), 'le relevé s’ouvre dans le programme, avec les lignes lues');
await page.screenshot({ path: 'captures/2b-lecteur.png' });
await page.click('[data-a=fermer-lecteur]');
await page.locator('#lecteur').waitFor({ state: 'hidden' });
await mal.getByRole('button', { name: 'Enregistrer le fichier d’aide' }).click();
await page.waitForFunction(() => /aide enregistré/.test(document.querySelector('#message').textContent));

await page.setViewportSize({ width: 1280, height: 500 });
for (const o of ['pro', 'reglages', 'accueil']) {
  await page.click(`[data-o=${o}]`);
  ok(await page.evaluate(() => scrollY === 0 && document.querySelector('h1').getBoundingClientRect().top >= 0), `onglet ${o} : le titre reste visible`);
}
await page.setViewportSize({ width: 1280, height: 1000 });

await page.click('[data-a=serie]');
await page.locator('#apercu canvas').waitFor();
await photo('3-verifier');
await page.getByRole('button', { name: 'C’est la bonne' }).click();
await page.locator('#fiche').waitFor({ state: 'hidden' });
ok((await statuts())['CB PAPETERIE DU COIN F'] === 'justifie', 'pièce confirmée en un clic');

await titre(/Retrouver \d+ justificatif/).getByRole('button', { name: 'Voir la liste' }).click();
ok(await page.locator('tbody tr').count() === 2, 'liste des deux justificatifs manquants');
await page.locator('tbody tr', { hasText: 'HORLOGERIE' }).click();
await page.click('[data-choix=perdu]');
await page.locator('#fiche [data-choix=annuler]').waitFor();
await page.click('[data-a=fermer]');
await page.click('[data-statut=""], [data-a=statut][data-statut=manquant]');
await photo('4-operations');
await page.fill('[data-f=cherche]', '59,90');
ok(await page.locator('tbody tr').count() === 1, 'recherche par montant');
await page.click('[data-r=factures]');
ok(await page.inputValue('[data-f=cherche]') === '59,90', 'les choix se gardent d’une rubrique à l’autre');
await page.click('[data-a=effacer]');
const lignes = () => page.locator('#liste tbody tr').count(), toutes = await lignes();
await page.selectOption('[data-f=fournisseur]', { index: 1 });
const nom = await page.inputValue('[data-f=fournisseur]');
ok(await lignes() < toutes && (await page.locator('#liste tbody tr td:nth-child(2)').allTextContents()).every((t) => t === nom), `factures d’un seul fournisseur : ${nom}`);
await page.click('[data-a=effacer]');
await page.selectOption('[data-f=etat]', 'libres'); const libres = await lignes();
await page.selectOption('[data-f=etat]', 'rattachees'); ok(libres + await lignes() === toutes, 'pièces rattachées ou sans paiement');
await page.click('[data-a=effacer]');
await page.selectOption('[data-f=mois]', '2026-01'); await photo('5b-factures-janvier');
ok(await lignes() > 0 && (await page.locator('#liste tbody tr td:first-child').allTextContents()).every((t) => /(01|janv)/.test(t)), 'factures de janvier 2026');
await page.click('[data-r=operations]'); await page.click('[data-a=effacer]');
await page.selectOption('[data-f=fournisseur]', 'Orange'); await photo('4b-operations-orange');
ok((await page.locator('#liste tbody tr td:nth-child(3)').allTextContents()).every((t) => /ORANGE/.test(t)) && await lignes() > 0, 'paiements d’un fournisseur');
await page.click('[data-a=effacer]');
await page.selectOption('[data-f=mois]', '2026-01'); await page.selectOption('[data-f=compte]', 'ce-pro'); await page.selectOption('[data-f=mode]', 'carte'); await photo('4c-operations-carte');
ok(await lignes() === 4 && (await page.locator('#liste tbody tr td:nth-child(3)').allTextContents()).every((t) => /^CB /.test(t)), 'achats par carte de janvier, Caisse d’Épargne');
for (const l of [1280, 1000]) { await page.setViewportSize({ width: l, height: 1000 }); ok(await page.evaluate(() => new Set([...document.querySelectorAll('.barre select, .barre input, .barre button')].map((x) => Math.round(x.getBoundingClientRect().bottom))).size === 1), `filtres sur une seule ligne à ${l} points`); await photo(`4d-filtres-${l}`); }
await page.setViewportSize({ width: 1280, height: 1000 });
await page.click('[data-a=effacer]');
await page.click('[data-r=releves]'); 
await page.selectOption('[data-f=mois]', '2026-01'); ok(await page.locator('.mois').count() > 0 && (await page.locator('.mois h3').allTextContents()).every((t) => t === 'janvier 2026'), 'relevés de janvier');
await page.selectOption('[data-f=compte]', 'ce-pro'); ok(await page.locator('#liste section').count() === 1, 'relevés d’un seul compte');
ok(await page.locator('.mois button.releve:not(.manque)').count() === 3, 'trois relevés de la Caisse d’Épargne en janvier');
const lis = page.frameLocator('#lecteur iframe'), titreLu = () => page.textContent('#lecteur-titre'), dessinees = (n) => page.waitForFunction((x) => document.querySelector('#lecteur iframe')?.contentDocument.querySelectorAll('.page-box canvas').length === x, n);
const page1 = (t) => page.waitForFunction((x) => document.querySelector('#lecteur iframe')?.contentDocument.querySelector('#pos')?.textContent.includes(x), t), entete = (un) => page.waitForFunction((x) => !['Ouverture…', x].includes(document.querySelector('#lecteur-titre').textContent), un);
await page.locator('.mois button.releve:not(.manque)').first().click(); await dessinees(1); await page1('doc. 2/4'); await entete(); const un = await titreLu();
await page.keyboard.press('ArrowRight'); await page1('doc. 3/4'); await entete(un); ok(true, 'liseuse : la flèche passe au relevé suivant, l’en-tête suit');
await photo('6c-liseuse');
// Taille de la page une fois stable : la capture et le zoom la font redessiner.
const boite = async () => { for (let avant = '', fois = 0; ;) { const b = await lis.locator('.page-box canvas').first().boundingBox().catch(() => null), t = JSON.stringify(b); fois = b && t === avant ? fois + 1 : 0; if (fois === 4) return b; avant = t; await page.waitForTimeout(100); } };
{ const b = await boite(), x = b.x + b.width / 2, y = b.y + 120, loupe = lis.locator('#loupe');
  await lis.locator('#loupe-btn').click(); await page.mouse.move(x, y); await loupe.waitFor(); ok(true, 'loupe : grossit l’endroit sous la souris');
  await page.keyboard.press('Escape'); await loupe.waitFor({ state: 'hidden' }); ok(await page.locator('#lecteur').isVisible(), 'loupe : Échap la range sans fermer le document');
  await page.mouse.dblclick(x, y); const g = await boite(); ok(g.width / b.width > 2.4, `zoom : le double-clic agrandit (${Math.round(b.width)} → ${Math.round(g.width)})`);
  await page.mouse.dblclick(x, y); const r = await boite(); ok(Math.abs(r.width - b.width) < 2, `zoom : un second double-clic revient à la page entière (${Math.round(r.width)})`); }
await page.keyboard.press('ArrowLeft'); await page1('doc. 2/4'); await page.waitForFunction((t) => document.querySelector('#lecteur-titre').textContent === t, un); ok(true, 'liseuse : retour au précédent');
await lis.locator('[data-mode="2"]').click(); await dessinees(2); ok(true, 'liseuse : deux pages côte à côte'); await lis.locator('[data-mode="1"]').click(); await dessinees(1);
ok(/Décadaire/.test(await lis.locator('.crumb.last').textContent()) && await lis.locator('#add-root').isHidden(), 'liseuse : ouverte sur le dossier du relevé, sans dossier à choisir');
await lis.locator('#marks .row', { hasText: 'Garanties' }).click(); await page.waitForFunction(() => document.querySelector('#lecteur-titre').textContent === 'perso.pdf'); await dessinees(1); ok(true, 'repères de la Liseuse seule : retrouvés ici');
await lis.locator('#crumbs button', { hasText: 'Retour au dossier' }).click(); await page.waitForFunction((t) => document.querySelector('#lecteur-titre').textContent === t, un); await dessinees(1);
await page.evaluate(() => { window.print = () => { window.__imprime = [...document.querySelectorAll('#a-imprimer img')].filter((i) => i.naturalWidth > 0).length; }; });
await page.click('[data-l=imprimer]'); await page.waitForFunction(() => window.__imprime === 1); ok(true, 'liseuse : impression préparée');
await page.evaluate(() => { window.__imprime = 0; }); await lis.locator('#pick-pages').click(); await lis.locator('#picker-print').click(); await page.waitForFunction(() => window.__imprime === 1); ok(true, 'liseuse : impression de pages choisies');
await lis.locator('#stage').focus(); await page.keyboard.press('t'); await lis.locator('#todo-actions button', { hasText: 'Payer' }).click(); await lis.locator('#todo-due').fill('2026-01-15'); await lis.locator('#todo-due').dispatchEvent('change'); await photo('6d-a-traiter'); await lis.locator('#todo-ok').click();
await page.keyboard.press('Escape'); await page.locator('#lecteur').waitFor({ state: 'hidden' }); ok(true, 'liseuse : Échap ferme la fenêtre');
await page.click('[data-o=accueil]'); await titre('Traiter 1 page mise de côté').waitFor(); ok(/Payer : .*page 1, en retard depuis le/.test(await titre('Traiter 1 page').textContent()), '« À traiter » arrive dans « À faire »'); await photo('6e-a-faire');
await page.click('[data-a=a-traiter]'); await dessinees(1); ok(await titreLu() === un || (await entete(), await titreLu() === un), 'le bac « À traiter » s’ouvre sur la bonne page');
await lis.locator('.mk.todo').click(); await lis.locator('#todo-remove').click(); await page.click('[data-a=fermer-lecteur]'); await titre('Traiter 1 page').waitFor({ state: 'detached' }); ok(true, 'page retirée du bac : « À faire » se vide');
await page.click('[data-o=pro]'); await page.click('[data-r=releves]');
await photo('6b-releves-janvier');
await page.click('[data-a=effacer]');
await page.click('[data-r=factures]'); await photo('5-factures');
ok(/exemplaires/.test(await page.textContent('#vue')), 'copie d’une facture comptée une seule fois');
await page.click('[data-r=releves]');
await page.click('[data-a=importer]');
await page.waitForFunction(() => document.querySelector('#message').textContent);
await photo('6-releves');
await page.click('[data-o=accueil]');
await page.locator('[data-cle^="fichier:"][data-compte=ce-pro]').click();
await page.waitForFunction(() => window.__M.e.operations.some((o) => /EAU DU NORD/.test(o.libelle)));
ok(await page.evaluate(() => window.__M.e.operations.filter((o) => /0000123/.test(o.libelle)).length) === 1, 'export qui recouvre un relevé : pas de doublon');
await page.click('[data-o=pro]'); await page.click('[data-r=classement]'); await page.locator('.correction').first().waitFor(); await photo('7b-classement');
const surDisque = () => fs.readdirSync('exemple/Comptabilité', { recursive: true }).map((p) => p.normalize('NFC')).filter((p) => /\.pdf$/.test(p)).sort().join('\n'), avantClassement = surDisque();
const correction = page.locator('.correction').first();
await correction.locator('[name=date]').fill('2026-01-11'); await correction.locator('[name=fournisseur]').fill('Papeterie Essai'); await correction.locator('[name=montant]').fill('126,50');
await page.evaluate(() => window.dispatchEvent(new Event('focus')));
ok(await correction.locator('[name=montant]').inputValue() === '126,50', 'classement : la saisie n’est pas perdue');
await correction.getByRole('button', { name: 'C’est bon' }).click();
await page.locator('td b', { hasText: '2026-01-11 Papeterie Essai 126,50 EUR.pdf' }).waitFor();
{ const n = await page.locator('.correction').count(); await page.click('[data-a=recorriger]'); await page.waitForFunction((n) => document.querySelectorAll('.correction').length === n + 1, n); await calme();
  const f = page.locator('.correction').filter({ has: page.getByText('x1.pdf') }); ok(await f.count() === 1 && await page.locator('[data-a=recorriger]').count() === 0, 'classement : une réponse se reprend');
  await f.locator('[name=date]').fill('2026-01-11'); await f.locator('[name=fournisseur]').fill('Papeterie Essai'); await f.locator('[name=montant]').fill('126,50'); await f.getByRole('button', { name: 'C’est un ticket CB' }).click(); await page.locator('[data-a=recorriger]').waitFor();
  ok(await page.evaluate(() => Object.values(window.__M.e.natures).includes('ticket')) && /facture vous sera réclamée/.test(await page.textContent('#message')), 'classement : « C’est un ticket CB » est retenu'); await photo('7b2-ticket-cb');
  await page.click('[data-a=recorriger]'); await f.waitFor(); await calme();
  await f.locator('[name=date]').fill('2026-01-11'); await f.locator('[name=fournisseur]').fill('Papeterie Essai'); await f.locator('[name=montant]').fill('126,50'); await f.getByRole('button', { name: 'C’est bon' }).click(); await page.locator('[data-a=recorriger]').waitFor(); await calme(); }
ok(surDisque() === avantClassement, 'classement : rien n’a bougé avant le clic');
await page.click('[data-a=classer]'); await page.locator('h2', { hasText: 'Classements déjà faits' }).waitFor(); await calme();
let d = surDisque(); await photo('7c-classe'); console.log(d);
ok(/2026-01-11 Papeterie Essai 126,50 EUR\.pdf/.test(d) && /A Mensuelles\/1 Janvier\/2026-01-07 .*61,00 EUR ticket CB\.pdf/.test(d) && /Facturettes\/Pro Facturettes/.test(d) && /Espèces\/2026-01-29 Dépôt espèces/.test(d) && /Originaux à vérifier\/Pro/.test(d), 'classement : noms, copie des facturettes, dépôt et originaux');
s = await statuts(); ok(Object.entries(attendu).filter(([k]) => !/PAPETERIE|HORLOGERIE/.test(k)).every(([k, v]) => s[k] === v), 'classement : le rapprochement ne change pas');
ok(await page.locator('[data-coche]').count() === 0, 'classement : plus rien à renommer');
await page.locator('details summary').last().click(); await page.click('[data-a=annuler-lot]'); await page.waitForFunction(() => /anciens noms sont remis/.test(document.querySelector('#message').textContent)); await calme();
ok(surDisque() === avantClassement, 'classement : retour en arrière complet');
await page.locator('[data-coche]').first().waitFor(); await page.click('[data-a=classer]'); await page.waitForFunction(() => window.__M.e.classements.length === 2 && !window.__M.avancement); await calme();
await page.locator('details summary').first().click(); await page.locator('details[open] [data-a=confirmer]').click(); await page.locator('details[open] [data-a=effacer-originaux], details [data-a=effacer-originaux]').first().waitFor({ state: 'attached' }); await photo('7d-effacer');
ok(/Originaux à vérifier/.test(surDisque()), 'classement : effacer demande une confirmation');
if (!await page.locator('details[open]').count()) await page.locator('details summary').first().click();
await page.click('[data-a=effacer-originaux]'); await page.waitForFunction(() => /originaux sont effacés/.test(document.querySelector('#message').textContent)); await calme();
ok(!/Originaux à vérifier/.test(surDisque()) && /126,50 EUR/.test(surDisque()), 'classement : originaux effacés, factures gardées');
await page.click('[data-o=reglages]'); await photo('7-reglages');

const avant = await page.evaluate(() => [window.__M.evenements.length, window.__M.e.operations.length]);
await page.reload(); await calme();
ok(JSON.stringify(await page.evaluate(() => [window.__M.evenements.length, window.__M.e.operations.length])) === JSON.stringify(avant), 'tout est retrouvé après relance, rien n’est réimporté');
s = await statuts();
ok(s['CB HORLOGERIE FACT 170'] === 'perdu' && s['CB PAPETERIE DU COIN F'] === 'justifie', 'vos réponses sont gardées');
await page.clock.setFixedTime(new Date('2026-02-16T09:00:00')); await page.reload(); await calme();
ok(await titre('Télécharger le relevé Caisse d’Épargne du 1er au 10 février').count() === 1, 'rappel du relevé 5 jours après la décade');
await page.click('[data-a=reporter]'); await titre('Télécharger').waitFor({ state: 'detached' });
await page.setViewportSize({ width: 720, height: 900 }); await photo('8-fenetre-etroite');
ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'aucun débordement en fenêtre étroite');
// Une réponse donnée sur l'autre ordinateur, avec son propre dossier Comptabilité.
const cible = await page.evaluate(() => window.__M.e.operations.find((o) => /0000123/.test(o.libelle)).id);
const ligne = (id, x) => `${JSON.stringify({ id, t: '2026-02-16T09:30:00.000Z', ...x })}\n`;
fs.writeFileSync('exemple/partage.jsonl', ligne('mac-1', { type: 'reglage', valeurs: { racine: '/Users/mac/Comptabilité' } }) + ligne('mac-3', { type: 'reglage', valeurs: { rangeur: 'mac' } }) + ligne('mac-2', { type: 'decision', op: cible, choix: 'perdu' }));
await page.click('[data-a=actualiser]'); await page.waitForFunction((id) => window.__M.statuts.get(id)?.statut === 'perdu', cible);
ok(await page.evaluate(() => !/mac/.test(window.__M.e.reglages.racine)), 'réponse reçue de l’autre ordinateur, sans prendre son dossier');
await page.click('[data-o=pro]'); await page.click('[data-r=classement]');
ok(/Un autre de vos ordinateurs/.test(await page.textContent('#vue')) && !await page.locator('[data-k=seul]').isChecked(), 'rangement automatique : un seul ordinateur à la fois');
await page.click('[data-k=seul]'); await page.waitForFunction(() => !/Un autre de vos/.test(document.querySelector('#vue').textContent)); ok(await page.locator('[data-k=seul]').isChecked(), 'rangement automatique repris ici');
await page.waitForFunction(() => !window.__M.avancement);
await page.click('[data-o=reglages]');
ok(/partagées avec 1 autre ordinateur/.test(await page.textContent('#vue')), 'le partage est affiché dans Réglages');
await page.screenshot({ path: 'captures/9-partage.png' });
fs.copyFileSync('exemple/differe.pdf', 'exemple/Comptabilité/Banques/CE/Pro/2026/Relevé de compte pro Décadaire/2026_03_10_Releve.pdf');
await page.clock.setFixedTime(new Date('2026-03-12T09:00:00'));
await page.click('[data-a=actualiser]'); await page.waitForFunction(() => window.__M.e.operations.some((o) => /QUINCAILLERIE/.test(o.libelle)));
await page.click('[data-o=pro]'); await page.click('[data-r=operations]'); await page.selectOption('[data-f=mois]', '2026-02');
ok(await page.locator('.bulle').count() === 2, 'achats à débit différé montrés au jour de l’achat');
await page.locator('.bulle').first().hover(); await page.screenshot({ path: 'captures/9b-bulle-debit.png' });
ok(await page.locator('.bulle').first().evaluate((b) => { const a = getComputedStyle(b, '::after'); return a.visibility === 'visible' && a.content.includes('Débité le 4 mars 2026'); }), 'bulle « Débité le » au passage de la souris');
// Tickets au montant douteux : un chiffre faux, un pourboire, et un ticket sans aucun paiement.
const ticket = (jour, commerce, montant) => fs.copyFileSync(`exemple/ticket-${montant}.pdf`, `exemple/Comptabilité/Factures/Pro/2026/Facturettes/Pro Facturettes ${jour} Ticket CB CB Autre ${commerce} ${montant} EUR.pdf`);
ticket('2026-02-12', 'Librairie du Port', '700,00'); ticket('2026-02-20', 'Quincaillerie', '38,00'); ticket('2026-02-05', 'Phare', '33,00');
await page.setViewportSize({ width: 1280, height: 1000 });
await page.click('[data-a=actualiser]'); await page.waitForFunction(() => { const s = window.__M; return s.e.operations.filter((o) => /QUINCAILLERIE|LIBRAIRIE DU PORT/.test(o.libelle)).every((o) => s.statuts.get(o.id).statut === 'verifier'); }); await calme();
await page.locator('tbody tr', { hasText: 'QUINCAILLERIE' }).click(); await page.locator('.deux-montants').waitFor();
ok(/Pourboire probable de 2,00/.test(await page.textContent('#fiche')) && /38,00.*40,00/.test(await page.textContent('.deux-montants')), 'pourboire probable, les deux montants côte à côte');
await page.locator('#fiche canvas').first().waitFor(); await page.screenshot({ path: 'captures/9c-pourboire.png' });
await page.click('#fiche [data-pourboire]'); await page.waitForFunction(() => window.__M.docs.some((d) => d.corrige && d.total.montant === 4000));
ok(/Dont pourboire de 2,00/.test(await page.textContent('#fiche')) && await page.evaluate(() => window.__M.evenements.some((e) => e.pourboire === 200)), 'pourboire confirmé et gardé au journal');
await page.click('#fiche [data-a=fermer]');
await page.click('[data-o=accueil]'); await titre(/Contrôler 1 ticket de carte/).locator('[data-a=controler]').click(); await page.screenshot({ path: 'captures/9d-tickets-a-controler.png' });
ok(await page.locator('[data-form=correction]').count() === 1 && /Phare/.test(await page.textContent('#liste')), 'ticket sans paiement signalé');
await page.fill('[data-form=correction] [name=montant]', '35,00'); await page.click('[data-form=correction] .fort'); await page.waitForFunction(() => /Aucun ticket à contrôler/.test(document.querySelector('#liste').textContent));
ok(true, 'ticket corrigé et validé');
// Un ticket CB justifie la dépense, mais la facture reste réclamée jusqu'à ce qu'elle arrive.
await page.click('[data-o=accueil]'); await photo('9e-facture-a-retrouver');
await titre(/Retrouver \d factures?/).locator('[data-a=tickets]').click();
{ const ligne = page.locator('#liste .ligne', { hasText: 'Quincaillerie' }); await ligne.waitFor(); await photo('9f-tickets-sans-facture');
  await page.click('[data-r=operations]'); await page.locator('tbody tr', { hasText: 'QUINCAILLERIE' }).click(); await page.locator('#fiche .bloc', { hasText: 'Ticket seul' }).waitFor(); await photo('9g-ticket-seul'); await page.click('#fiche [data-a=fermer]');
  fs.mkdirSync('exemple/Comptabilité/Factures/Pro/2026/Quincaillerie', { recursive: true }); fs.copyFileSync('exemple/facture-40.pdf', 'exemple/Comptabilité/Factures/Pro/2026/Quincaillerie/vraie facture.pdf');
  await page.click('[data-a=actualiser]'); await page.waitForFunction(() => [...window.__M.statuts.values()].some((s) => s.ticket) && window.__M.docs.some((d) => /^2026-02-20 Quincaillerie 40,00/.test(d.nom))); await calme();
  await page.locator('tbody tr', { hasText: 'QUINCAILLERIE' }).click(); await page.getByText('Ticket de carte joint').waitFor(); await photo('9h-facture-et-ticket');
  ok(/pourboire de 2,00/.test(await page.textContent('#fiche')) && !/Ticket seul/.test(await page.textContent('#fiche')), 'la facture rejoint la dépense, le ticket CB reste joint'); await page.click('#fiche [data-a=fermer]');
  await page.click('[data-o=accueil]'); await titre(/Retrouver \d factures?/).locator('[data-a=tickets]').click(); ok(await ligne.count() === 0, 'la facture arrivée n’est plus réclamée');
  const n = await page.locator('#liste .ligne').count(); await page.locator('#liste [data-nature=suffit]').first().click(); await page.waitForFunction((n) => document.querySelectorAll('#liste .ligne').length === n - 1, n); ok(true, '« Le ticket suffit » arrête la demande'); }
// Un ticket CB et sa facture aux noms différents : une seule question, et rien ne bouge avant la réponse.
fs.mkdirSync('exemple/Comptabilité/Factures/Pro/2026/Divers', { recursive: true });
fs.copyFileSync('exemple/appli-cb.pdf', 'exemple/Comptabilité/Factures/Pro/2026/Divers/CB AppliCrypt.pdf'); fs.copyFileSync('exemple/appli-facture.pdf', 'exemple/Comptabilité/Factures/Pro/2026/Divers/Fact 77.pdf');
await page.click('[data-a=actualiser]'); await page.waitForFunction(() => window.__M.docs.some((d) => d.nom === 'CB AppliCrypt.pdf')); await calme();
await page.click('[data-r=classement]'); await page.locator('[data-form=paire]').waitFor(); await photo('9i-paire');
ok(await page.locator('[data-form=paire]').count() === 1 && await page.locator('[data-form=paire] [name=fournisseur]').inputValue() === 'AppliCrypt' && /Divers\/CB AppliCrypt/.test(surDisque()), 'ticket CB et facture montrés ensemble, une seule question');
await page.click('[data-form=paire] [data-a=pas-ensemble]'); await page.locator('[data-form=paire]').waitFor({ state: 'detached' });
ok(await page.evaluate(() => Object.keys(window.__M.e.refus).length === 1 && !Object.keys(window.__M.e.liens).length), 'deux achats différents : retenu');
await page.locator('.correction', { hasText: 'CB AppliCrypt.pdf' }).waitFor();
ok(true, 'séparées, elles reviennent une par une dans « À vérifier »');
await page.waitForFunction(() => !window.__M.avancement); await page.click('[data-a=reunir]'); await page.locator('[data-form=paire]').waitFor(); await page.click('[data-form=paire] .fort'); await page.locator('td b', { hasText: 'AppliCrypt 84,00 EUR ticket CB.pdf' }).waitFor(); await photo('9j-paire-reliee');
ok(await page.locator('td b', { hasText: '2026-02-24 AppliCrypt 84,00 EUR.pdf' }).count() === 1 && /Divers\/Fact 77/.test(surDisque()), '« Oui, ensemble » : même fournisseur, même dossier, rien de renommé');
await page.waitForFunction(() => !window.__M.avancement); await page.locator('tr', { hasText: 'Fact 77.pdf' }).locator('[data-a=recorriger]').first().click(); await page.locator('[data-form=paire]').waitFor(); ok(await page.evaluate(() => !Object.keys(window.__M.e.liens).length), 'pièces reliées : la réponse se reprend');
// Un échéancier à deux montants justifie chacun de ses prélèvements.
for (const m of ['03', '04']) fs.copyFileSync(`exemple/dune-${m}.pdf`, `exemple/Comptabilité/Banques/CE/Pro/2026/Relevé de compte pro Décadaire/2026_${m}_20_Releve.pdf`);
fs.copyFileSync('exemple/echeancier.pdf', 'exemple/Comptabilité/Factures/Pro/2026/Divers/5f3a.pdf');
await page.clock.setFixedTime(new Date('2026-04-22T09:00:00'));
await page.click('[data-a=actualiser]'); await page.waitForFunction(() => { const s = window.__M, l = s.e.operations.filter((o) => /DUNE/.test(o.libelle)); return l.length === 2 && l.every((o) => s.statuts.get(o.id).statut === 'justifie'); }); await calme();
await page.click('[data-r=operations]'); await page.selectOption('[data-f=mois]', '2026-04'); await page.locator('tbody tr', { hasText: 'DUNE' }).click(); await page.locator('#fiche canvas').first().waitFor(); await photo('9k-echeancier');
ok(/55,20 €, prévue le 12 avril 2026/.test((await page.textContent('#fiche')).replace(/\u00a0|\u202f/g, ' ')) && await page.locator('.deux-montants').count() === 0, 'échéancier à deux montants : chaque mois justifié, sans question'); await page.click('#fiche [data-a=fermer]');
// Une facture perso rangée dans Pro en sort, puis revient ; pareil pour la SCI.
{ const ouvrirRecu = async (nom) => { await page.click('[data-r=factures]'); if (await page.locator('[data-a=effacer]').isVisible()) await page.click('[data-a=effacer]'); await page.fill('[data-f=cherche]', nom); await page.locator('#liste [data-a=ouvrir]', { hasText: nom }).first().click(); await page.locator('#lecteur .place').waitFor(); };
  const relu = async () => { await page.waitForFunction(() => !window.__M.avancement); await calme(); };
  await relu(); const op = await page.evaluate(() => window.__M.e.operations.find((o) => /DUNE/.test(o.libelle) && o.date > '2026-04').id);
  await ouvrirRecu('5f3a'); await dessinees(1); await lis.locator('#stage').focus(); await page.keyboard.press('h'); await lis.locator('.mk.heart').waitFor(); await page.waitForFunction(() => { const s = document.querySelector('#lecteur iframe').contentWindow.__liseuse.shared; return !s.dirty; }); const coeur = () => page.evaluate(() => { const s = document.querySelector('#lecteur iframe').contentWindow.__liseuse.shared; return s.collectionItems(s.collections()[0].id).at(-1)?.path.split('/Comptabilité/')[1]; }); const coeurEn = async (r) => { for (let i = 0; i < 50 && await coeur() !== r; i++) await page.waitForTimeout(100); return await coeur() === r; };
  ok(await coeurEn('Factures/Pro/2026/Divers/5f3a.pdf'), 'cœur posé sur une facture'); await photo('9l-changer-de-dossier'); await page.click('#lecteur [data-famille=Perso]'); await page.locator('#deplacees .ligne').waitFor(); await relu();
  ok(/Factures\/Perso\/2026\/5f3a\.pdf/.test(surDisque()) && !/Factures\/Pro\/2026\/Divers\/5f3a/.test(surDisque()) && await page.evaluate(() => !window.__M.docs.some((d) => /5f3a/.test(d.nom))), 'facture perso : sortie du dossier Pro et des pièces Pro');
  ok(await page.evaluate((id) => window.__M.statuts.get(id).statut === 'manquant', op), 'elle ne justifie plus une dépense pro'); ok(await coeurEn('Factures/Perso/2026/5f3a.pdf'), 'son cœur l’a suivie, pas la copie mise de côté'); await photo('9m-factures-deplacees');
  await page.click('[data-a=annuler-deplacement]'); await page.locator('#deplacees').waitFor({ state: 'detached' }); await relu();
  await page.waitForFunction((id) => window.__M.statuts.get(id).statut === 'justifie', op); ok(/Factures\/Pro\/2026\/Divers\/5f3a\.pdf/.test(surDisque()) && !/Perso\/2026\/5f3a/.test(surDisque()), '« Annuler » la remet à sa place, la dépense est de nouveau justifiée'); ok(await coeurEn('Factures/Pro/2026/Divers/5f3a.pdf'), 'son cœur revient avec elle');
  await ouvrirRecu('5f3a'); await page.click('#lecteur [data-famille=SCI]'); await page.locator('#deplacees .ligne').waitFor(); await relu();
  ok(/Factures\/SCI\/2026\/5f3a\.pdf/.test(surDisque()), 'facture de la SCI : rangée dans son dossier'); }
// Un nom de fournisseur écrit une fois est proposé pour la pièce suivante du même magasin.
{ for (const n of [1, 2]) fs.copyFileSync(`exemple/hangar-${n}.pdf`, `exemple/Comptabilité/Factures/Pro/2026/Divers/scan_000${n}.pdf`);
  await page.click('[data-a=actualiser]'); await page.waitForFunction(() => window.__M.docs.some((d) => d.nom === 'scan_0002.pdf')); await calme(); await page.click('[data-r=classement]');
  const f = (n) => page.locator('.correction', { hasText: `scan_000${n}.pdf` }); await f(1).waitFor();
  ok(await f(1).locator('[name=fournisseur]').inputValue() === '' && await f(2).locator('[name=fournisseur]').inputValue() === '', 'magasin inconnu : le nom est demandé');
  await f(1).locator('[name=fournisseur]').fill('Le Hangar à Outils'); await f(1).locator('.fort').click(); await f(1).waitFor({ state: 'detached' });
  ok(await f(2).locator('[name=fournisseur]').inputValue() === 'Le Hangar à Outils' && /Fournisseur à confirmer/.test(await f(2).textContent()), 'nom écrit une fois : proposé pour la pièce suivante, à confirmer'); await photo('9n-fournisseur-retenu'); }
// Plusieurs factures pour un seul paiement.
{ fs.copyFileSync('exemple/reparateur.pdf', 'exemple/Comptabilité/Factures/Pro/2026/Divers/reparateur.pdf');
  await page.click('[data-a=actualiser]'); await page.waitForFunction(() => window.__M.docs.some((d) => d.nom === 'reparateur.pdf')); await calme();
  const etat = () => page.evaluate(() => { const o = window.__M.e.operations.find((x) => /FOURNITURES CABINET/.test(x.libelle)), s = window.__M.statuts.get(o.id), nom = (id) => window.__M.docsParId.get(id)?.total.montant; return [s.statut, nom(s.doc), (s.jointes ?? []).map(nom)].join(); });
  const avant = await etat(), fiche = page.locator('#fiche'), attendre = async (v) => { for (let i = 0; i < 50 && await etat() !== v; i++) await page.waitForTimeout(100); return await etat() === v; };
  await page.click('[data-r=operations]'); await page.click('[data-a=effacer]'); await page.locator('tbody tr', { hasText: 'FOURNITURES CABINET' }).click();
  const prendre = async () => { await page.fill('#cherche-piece', 'reparateur'); await page.locator('#pieces button', { hasText: 'reparateur' }).click(); };
  await page.click('#fiche [data-a=choisir][data-joindre]'); await prendre(); await page.click('#fiche [data-a=joindre]'); await page.locator('#jointes').waitFor();
  ok(avant === 'justifie,5990,' && await attendre('justifie,5990,5200') && /reparateur/.test(await page.textContent('#jointes')), 'deuxième facture jointe au même paiement, la principale ne change pas'); await photo('9o-factures-jointes');
  await page.click('#jointes [data-a=detacher]'); ok(await attendre('justifie,5990,'), 'facture détachée');
  await page.locator('#fiche [data-a=choisir]:not([data-joindre])').click(); await prendre(); await page.click('#fiche [data-a=decider][data-joindre]');
  ok(await attendre('justifie,5200,5990'), 'autre pièce choisie, et l’ancienne jointe en un clic');
  await page.click('#jointes [data-a=detacher]'); ok(await attendre('justifie,5200,'), 'ancienne pièce détachée');
  await page.click('#fiche [data-a=choisir][data-joindre]'); await page.fill('#cherche-piece', '59,90'); await page.locator('#pieces button').first().click(); await page.click('#fiche [data-a=joindre]');
  ok(await attendre('justifie,5990,5200'), 'la facture au montant payé passe devant');
  await page.locator('#fiche [data-a=decider][data-choix=annuler]').click(); ok(await attendre('justifie,5990,'), '« Annuler ma réponse » détache aussi'); await page.click('#fiche [data-a=fermer]'); await fiche.waitFor({ state: 'hidden' }); }
// Deux factures qui s'additionnent : la seconde est proposée, et la dépense est justifiée en un clic.
{ for (const n of ['eau', 'eau-assurance']) fs.copyFileSync(`exemple/${n}.pdf`, `exemple/Comptabilité/Factures/Pro/2026/Divers/${n}.pdf`);
  // Une lecture déjà lancée juste avant la copie ne voit pas les fichiers : on redemande.
  for (let i = 0; i < 20 && !await page.evaluate(() => window.__M.docs.some((d) => d.nom === 'eau-assurance.pdf')); i++) { await page.click('[data-a=actualiser]'); await page.waitForTimeout(500); } await calme();
  const etat = () => page.evaluate(() => { const o = window.__M.e.operations.find((x) => /EAU DU NORD/.test(x.libelle)), s = window.__M.statuts.get(o.id), nom = (id) => window.__M.docsParId.get(id)?.total.montant; return [s.statut, nom(s.doc), (s.jointes ?? []).map(nom)].join(); });
  // Vérifier une par une : on avance, on répond, et on peut revenir sur la précédente.
  const fiche = page.locator('#fiche'), titreFiche = () => page.textContent('#fiche-titre'), bouton = (a) => page.locator(`#fiche [data-a=${a}]`), passer = async (geste, avant) => { await geste(); await page.waitForFunction((t) => document.querySelector('#fiche-titre')?.textContent !== t, avant); return titreFiche(); };
  await page.click('[data-a=serie-liste]'); await fiche.waitFor(); const un = await titreFiche();
  ok(await bouton('precedente').count() === 0 && await bouton('suivante').count() === 1, 'première pièce : pas de retour possible');
  const deux = await passer(() => bouton('suivante').click(), un);
  ok(await passer(() => bouton('precedente').click(), deux) === un, '« Revenir à la précédente » rouvre la pièce passée');
  await passer(() => page.locator('#fiche [data-choix=perdu]').click(), un); await photo('9q-precedente'); await passer(() => bouton('precedente').click(), deux);
  ok(/Ticket perdu/.test(await fiche.textContent()) && await page.locator('#fiche [data-choix=annuler]').count() === 1, 'même déjà répondue, elle se rouvre et se corrige');
  await page.click('#fiche [data-choix=annuler]'); await page.locator('#fiche [data-choix=perdu]').waitFor(); ok(await passer(() => bouton('suivante').click(), un) === deux, 'puis on reprend où on en était');
  await page.click('#fiche [data-a=fermer]');
  const avant = await etat(); await page.locator('tbody tr', { hasText: 'EAU DU NORD' }).click();
  ok(avant === 'verifier,4690,' && /le compte est exact/.test(await page.textContent('#fiche')) && !/ourboire/.test(await page.textContent('#fiche')), 'la facture qui complète le montant est proposée'); await photo('9p-complement');
  const vue = () => page.locator('#fiche dd', { hasText: 'eau-assurance.pdf' }).count();
  await page.click('#fiche [data-a=voir-aussi]'); ok(await vue() === 1 && await etat() === 'verifier,4690,' && /le compte est exact/.test(await page.textContent('#fiche')), 'elle s’ouvre d’abord, rien n’est encore joint');
  await page.click('#fiche [data-a=retour]'); ok(await vue() === 0 && await etat() === 'verifier,4690,', '« Retour » ne change rien'); await page.click('#fiche [data-a=voir-aussi]'); await photo('9p-voir-aussi');
  await page.click('#fiche [data-a=joindre]'); await page.locator('#jointes').waitFor();
  ok(await etat() === 'justifie,4690,130' && /font le montant payé/.test(await page.textContent('#jointes')), 'les deux ensemble font le compte : dépense justifiée');
  await page.locator('#jointes [data-a=nommer]').click(); await page.fill('#jointes [name=fournisseur]', 'Assurance des Fuites'); await page.click('#jointes [data-form=fournisseur] button'); await page.locator('#jointes b', { hasText: 'Assurance des Fuites' }).waitFor();
  ok(await etat() === 'justifie,4690,130' && /eau-assurance\.pdf/.test(await page.textContent('#jointes')) && await page.evaluate(() => { const d = window.__M.docs.find((x) => x.nom === 'eau-assurance.pdf'); return d.fournisseur === 'Assurance des Fuites' && !d.corrige && d.date === d.lu.date; }), 'fournisseur écrit dans la fiche, fichier dessous, montant et date inchangés'); await photo('9r-nom-fournisseur'); await page.click('#fiche [data-a=fermer]');
  // Une pièce déjà prise ailleurs se voit, le programme dit où, et elle change de dépense si on le veut.
  const martin = () => page.evaluate(() => { const o = window.__M.e.operations.find((x) => /NETTOYAGE MARTIN/.test(x.libelle)); return (window.__M.statuts.get(o.id).jointes ?? []).map((id) => window.__M.docsParId.get(id).nom).join(); });
  await page.locator('tbody tr', { hasText: 'NETTOYAGE MARTIN' }).first().click(); await page.click('#fiche [data-a=choisir][data-joindre]'); await page.fill('#cherche-piece', 'assurance fuites'); await photo('9s-deja-prise');
  ok(/Déjà avec PRLV SEPA EAU DU NORD/.test(await page.textContent('#pieces')), 'pièce prise ailleurs : montrée, avec sa dépense');
  await page.locator('#pieces button', { hasText: 'Assurance des Fuites' }).click(); ok(/déjà avec une autre dépense/.test(await page.textContent('#fiche')) && await martin() === '', 'rien ne bouge avant la réponse');
  await page.click('#fiche [data-a=joindre]'); await page.locator('#jointes').waitFor(); ok(await martin() === 'eau-assurance.pdf' && await etat() !== 'justifie,4690,130', 'déplacée vers ce paiement, l’autre la perd');
  await page.click('#jointes [data-a=detacher]'); await page.waitForFunction(() => !document.querySelector('#jointes')); await page.click('#fiche [data-a=fermer]'); }
ok(!erreurs.length, `aucune erreur ni appel extérieur${erreurs.length ? ` : ${erreurs.join(' | ')}` : ''}`);
await nav.close();
