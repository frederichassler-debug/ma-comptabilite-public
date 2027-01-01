// Essai de Pro › Mails dans Chromium, avec une boîte, des expéditeurs et des factures entièrement inventés.
// Avant : npm run exemple, puis npm run dev dans une autre fenêtre.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { PDFDocument, StandardFonts } from 'pdf-lib';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright');
const PRO = 'exemple/Comptabilité/Factures/Pro/2026';
fs.rmSync('exemple/donnees', { recursive: true, force: true });
fs.rmSync('exemple/partage.jsonl', { force: true });
fs.mkdirSync('captures', { recursive: true });

async function facture(nom, num, date, ttc) {
  const d = await PDFDocument.create(), f = await d.embedFont(StandardFonts.Helvetica), p = d.addPage([595, 842]);
  [nom, `Facture n° ${num} du ${date}`, 'Prestation du mois', `Total TTC ${ttc} €`].forEach((t, i) => p.drawText(t, { x: 40, y: 780 - i * 25, size: 10, font: f }));
  return Buffer.from(await d.save()).toString('base64');
}
const piece = (nom, contenu) => ({ nom, contenu });
const gaz = await facture('Gaz du Port', 5, '12/01/2026', '64,10');
const fevrier = await facture('Gaz du Port', 6, '01/02/2026', '58,30');
const ancienne = await facture('Gaz du Port', 4, '04/01/2026', '61,20');
const mails = [
  { cle: 'm1', de: 'factures@gazduport.test', sujet: 'Votre facture de janvier', date: '2026-01-13', pieces: [piece('3f2a1b4c-0000-4000-8000-123456789abc.pdf', gaz)] },
  { cle: 'm2', de: 'factures@gazduport.test', sujet: 'Rappel : votre facture de janvier', date: '2026-01-20', pieces: [piece('facture.pdf', gaz)] },
  // Déjà téléchargée à la main dans le dossier : autre fichier, même fournisseur, même montant.
  { cle: 'm3', de: 'service@papeterie.test', sujet: 'Facture 12', date: '2026-01-11', pieces: [piece('Facture 12.pdf', await facture('Papeterie du Coin', 12, '10/01/2026', '126,00'))] },
  { cle: 'm4', de: 'recus@musique.test', sujet: 'Votre reçu', date: '2026-01-22', texte: 'Merci de votre achat.\n\nAbonnement\u00a0: 7,30 €\nTotal : 7,30 €\n🎵' },
  { cle: 'm5', de: 'client@telephone.test', sujet: 'Votre facture est disponible', date: '2026-01-25' },
  { cle: 'm6', de: 'compta@jardin.test', sujet: 'Facture entretien', date: '2026-01-28', pieces: [piece('Receipt-3.pdf', await facture('Jardin Vert paiement', 3, '28/01/2026', '75,00')), piece('Invoice-3.pdf', await facture('Jardin Vert', 3, '28/01/2026', '75,00'))] },
  { cle: 'm10', de: 'factures@gazduport.test', sujet: 'Votre facture de décembre', date: '2026-01-05', rate: 'site en maintenance' },
  { cle: 'm9', de: 'factures@papeterie.test', sujet: 'Bienvenue chez nous', date: '2026-01-27' },
  { cle: 'm7', de: 'pub@boutique.test', sujet: 'Facture offerte !', date: '2026-01-29' },
  { cle: 'm8', de: 'factures@gazduport.test', sujet: 'Votre facture de février', date: '2026-02-02', rate: 'lien en panne' },
];
fs.writeFileSync('exemple/mails.json', JSON.stringify(mails));
fs.writeFileSync('exemple/regles-mail.json', JSON.stringify([
  { de: 'gazduport.test', sujet: 'facture', fournisseur: 'Gaz du Port', mode: 'pdf', lien: 'gazduport.test' },
  { de: 'papeterie.test', sujet: '', fournisseur: 'Papeterie', mode: 'pdf' },
  { de: 'musique.test', sujet: 'reçu', fournisseur: 'Musique', mode: 'mail' },
  { de: 'telephone.test', sujet: 'facture', fournisseur: 'Téléphone', mode: 'client', site: 'https://telephone.test/factures' },
]));

const nav = await chromium.launch(), page = await nav.newPage({ viewport: { width: 1280, height: 1000 } });
page.setDefaultTimeout(10000);
const erreurs = [];
page.on('console', (m) => { if (m.type() === 'error') erreurs.push(m.text()); });
page.on('pageerror', (x) => erreurs.push(String(x)));
page.on('request', (r) => { if (!/^(http:\/\/localhost:5174|data:|blob:)/.test(r.url())) erreurs.push(`appel extérieur : ${r.url()}`); });
const photo = (n) => page.screenshot({ path: `captures/mails-${n}.png`, fullPage: true });
process.on('uncaughtException', async (x) => { console.log(String(x).slice(0, 400), erreurs); await photo('echec').catch(() => {}); process.exit(1); });
const ok = (c, t) => { console.log(`${c ? 'OK   ' : 'ÉCHEC'} ${t}`); if (!c) process.exitCode = 1; };
const calme = () => page.waitForFunction(() => window.__M?.maj && !window.__M.avancement && !window.__M.mails.enCours, null, { timeout: 90000 });
const recus = () => page.evaluate(() => window.__M.e.mail.recus);
const chercher = async () => { await page.click('[data-a=mail-relever]:not([data-tout])'); await page.waitForTimeout(300); await calme(); };
const pdfs = (d) => (fs.existsSync(`${PRO}/${d}`) ? fs.readdirSync(`${PRO}/${d}`) : []);
const ligne = (t) => page.locator('#vue .ligne', { hasText: t });

await page.clock.setFixedTime(new Date('2026-02-03T09:00:00'));
await page.goto('http://localhost:5174/');
await page.click('[data-a=dossier]');
await calme();
await page.click('[data-o=pro], [data-onglet=pro]');
await page.click('[data-r=mails]');
ok(await ligne('gazduport.test').count() === 1 && await ligne('telephone.test').count() === 1, 'règles préparées reprises seules');
ok(!Object.keys(await recus()).length, 'rien n’est lu sans boîte');
await photo('1-vide');

await page.click('[data-a=mail-ajouter][data-boite=gmail]');
await page.fill('[name=adresse]', 'essai@exemple.test');
await page.fill('[name=mot]', 'faux');
await photo('2-connexion');
await page.click('[data-form=mail-boite] .fort');
await page.waitForFunction(() => /refuse ce mot de passe/.test(document.querySelector('#message').textContent));
ok(await page.evaluate(() => !localStorage.getItem('boites-mail')), 'mauvais mot de passe : dit clairement, rien n’est gardé');
ok(await page.inputValue('[name=adresse]') === 'essai@exemple.test', 'l’adresse reste écrite');
erreurs.length = 0; // le refus est attendu
await page.fill('[name=mot]', 'motsecretinvente');
await page.click('[data-form=mail-boite] .fort');
await page.waitForFunction(() => window.__M.mails.le);
await calme();

let r = await recus();
ok(r.m1?.issue === 'range' && r.m1.vers.endsWith('2026-01-13_Gaz du Port_Votre facture de janvier.pdf') && pdfs('Gaz du Port').length === 1, `PDF joint rangé, au nom du sujet (${r.m1?.vers})`);
ok(r.m2?.issue === 'doublon', 'même PDF reçu deux fois : un seul fichier');
ok(r.m3?.issue === 'doublon' && pdfs('Papeterie').length === 1, 'facture déjà dans le dossier : pas de copie');
ok(r.m4?.issue === 'range' && pdfs('Musique').length === 1, 'mail transformé en PDF');
ok(r.m5?.issue === 'attente', 'facture à télécharger soi-même');
ok(r.m9?.issue === 'autre', 'mail d’un fournisseur connu, sans facture : aucun rappel');
ok(r.m10?.issue === 'attente' && await ligne('réessaie tout seul').count() === 1, 'vieux lien en panne : rappel, et nouvel essai annoncé');
ok(!r.m8 && await page.locator('#vue .bloc', { hasText: 'Site du fournisseur en panne' }).locator('.ligne').count() === 1, 'lien en panne : dit à l’écran, sera réessayé');
const docs = await page.evaluate(() => window.__M.docs.filter((d) => /Gaz du Port|Musique/.test(d.chemin)).map((d) => [d.fournisseur, d.date, d.total?.montant]));
ok(docs.some((d) => d[2] === 6410) && docs.some((d) => d[2] === 730), `pièces lues comme les autres factures ${JSON.stringify(docs)}`);
ok(await ligne('compta@jardin.test').count() === 1 && await ligne('pub@boutique.test').count() === 1, 'expéditeurs inconnus proposés');
await photo('3-recuperees');

await page.click('[data-a=mail-ignorer][data-de="pub@boutique.test"]');
await ligne('pub@boutique.test').waitFor({ state: 'detached' });
await page.click('[data-a=mail-regle][data-de="compta@jardin.test"]');
await page.fill('[name=fournisseur]', 'Jardin Vert');
await photo('4-regle');
await page.click('[data-form=mail-regle] .fort');
await page.locator('[data-form=mail-regle]').waitFor({ state: 'detached' });
fs.writeFileSync('exemple/mails.json', JSON.stringify(mails.map((m) => (m.cle === 'm8' ? { ...m, rate: null, pieces: [piece('facture.pdf', fevrier)] } : m))));
await chercher();
r = await recus();
ok(r.m6?.issue === 'range' && pdfs('Jardin Vert').length === 1, 'nouvelle règle : sa facture est prise à la lecture suivante');
ok(r.m8?.issue === 'range' && pdfs('Gaz du Port').length === 2, 'lien revenu : facture rangée');
const avant = await page.evaluate(() => window.__M.evenements.length);
await chercher();
ok(await page.evaluate(() => window.__M.evenements.length) === avant && pdfs('Gaz du Port').length === 2, 'une lecture de plus ne change rien');

// Le site du lien remarche, trois heures puis sept heures plus tard, sans aucun clic sur la ligne.
const nb = await page.evaluate(() => window.__M.evenements.length), retabli = [...JSON.parse(fs.readFileSync('exemple/mails.json', 'utf8'))].map((m) => (m.cle === 'm10' ? { ...m, rate: null, pieces: [piece('facture.pdf', ancienne)] } : m));
fs.writeFileSync('exemple/mails.json', JSON.stringify(retabli));
mails[mails.findIndex((m) => m.cle === 'm10')] = retabli.find((m) => m.cle === 'm10');
await page.clock.setFixedTime(new Date('2026-02-03T12:00:00')); await page.click('[data-a=actualiser]'); await page.waitForTimeout(500); await calme();
ok(await page.evaluate(() => window.__M.evenements.length) === nb, 'lien en panne : pas réessayé sans cesse');
await page.clock.setFixedTime(new Date('2026-02-03T16:00:00')); await page.click('[data-a=actualiser]'); await page.waitForTimeout(500); await calme();
ok((await recus()).m10.issue === 'range' && pdfs('Gaz du Port').length === 3, 'lien rétabli : facture rangée toute seule');

// PDF téléchargés à la main : un nouveau, un déjà rangé, et la même facture sous une autre forme.
fs.mkdirSync('exemple/telechargements', { recursive: true });
const telecharge = async (nom, b64) => fs.writeFileSync(`exemple/telechargements/${nom}`, Buffer.from(b64, 'base64'));
await telecharge('mars.pdf', await facture('Gaz du Port', 9, '01/02/2026', '47,60'));
await telecharge('janvier.pdf', gaz);
await telecharge('janvier bis.pdf', await facture('Gaz du Port', '5 bis', '12/01/2026', '64,10'));
fs.writeFileSync('exemple/telecharges.json', JSON.stringify(['mars.pdf', 'janvier.pdf', 'janvier bis.pdf']));
const avantTel = pdfs('Gaz du Port').length, formTel = (n) => page.locator(`[data-form=tel-ranger][data-n="${n}"]`);
await page.click('[data-a=tel-choisir]');
await formTel(2).waitFor();
ok(await formTel(0).locator('[name=fournisseur]').inputValue() === 'Gaz du Port' && await formTel(0).locator('[name=date]').inputValue() === '2026-02-01', 'PDF téléchargé : fournisseur et date proposés');
ok(await ligne('janvier.pdf').filter({ hasText: 'Déjà dans votre dossier' }).count() === 1, 'PDF téléchargé déjà rangé : reconnu');
await photo('4-telecharges');
await formTel(0).locator('.fort').click();
await ligne('mars.pdf').filter({ hasText: 'Rangé dans' }).waitFor(); await calme();
ok(pdfs('Gaz du Port').length === avantTel + 1 && fs.existsSync('exemple/telechargements/mars.pdf'), 'PDF téléchargé : copié dans le dossier, original laissé');
await formTel(2).locator('.fort').click();
await page.getByText('Ranger quand même').waitFor(); await calme();
ok(pdfs('Gaz du Port').length === avantTel + 1, 'même facture sous une autre forme : le programme demande avant');
fs.rmSync(`${PRO}/Gaz du Port/${pdfs('Gaz du Port').find((f) => f.includes('mars'))}`);
await page.click('[data-r=classement]');
await page.click('[data-a=sauvegarder]');
await page.getByText('Sauvegarde terminée').waitFor();
ok(fs.existsSync('exemple/disque/Sauvegarde Factures/Pro') && await page.getByText('Dernière sauvegarde complète').count() === 1, 'sauvegarde sur un disque');
await photo('4-sauvegarde');

await page.click('[data-o=accueil], [data-onglet=accueil]');
ok(await page.locator('.afaire', { hasText: 'Télécharger 1 facture' }).count() === 1, 'rappel dans À faire');
await photo('5-accueil');
await page.locator('.afaire', { hasText: 'Télécharger 1 facture' }).locator('[data-a=mails]').click();
await page.click('[data-a=mail-fait]');
await page.waitForFunction(() => window.__M.e.mail.recus.m5.issue === 'fait');
ok(await page.locator('#vue h2', { hasText: 'À télécharger' }).count() === 0, '« C’est fait » enlève le rappel');

const tout = fs.readdirSync('exemple/donnees', { recursive: true }).map((f) => `exemple/donnees/${f}`).filter((f) => fs.statSync(f).isFile()).map((f) => fs.readFileSync(f, 'utf8')).join('') + await page.evaluate(() => JSON.stringify({ ...localStorage }));
ok(!tout.includes('motsecretinvente'), 'le mot de passe n’est écrit dans aucun fichier');

// Deux ordinateurs sur la même boîte. L'autre est joué par « exemple/partage.jsonl ».
const autre = (n, x) => JSON.stringify({ id: `autre-${n}`, t: `2026-02-03T17:0${n}:00.000Z`, ...x }) + '\n';
const pris = (n, mail, date) => autre(n, { type: 'mail-recu', mail, valeurs: { regle: 'gazduport.test|facture', fournisseur: 'Gaz du Port', date, sujet: 'Votre facture', issue: 'range', doc: `doc-${mail}`, vers: `Pro/2026/Gaz du Port/${mail}.pdf` } });
const heure = (h) => page.clock.setFixedTime(new Date(`2026-02-03T${h}:00`));
const passer = async () => { await page.click('[data-a=actualiser]'); await page.waitForTimeout(500); await calme(); };
const arrives = async (...l) => fs.writeFileSync('exemple/mails.json', JSON.stringify([...mails, ...await Promise.all(l.map(async ([cle, date, prix]) => ({ cle, de: 'factures@gazduport.test', sujet: `Votre facture ${cle}`, date, pieces: [piece(`${cle}.pdf`, await facture('Gaz du Port', cle, date.split('-').reverse().join('/'), prix))] })))]));
fs.writeFileSync('exemple/partage.jsonl', autre(1, { type: 'reglage', valeurs: { releveur: 'autre-ordinateur' } }));
await arrives(['hier', '2026-02-02', '11,10'], ['jour', '2026-02-03', '12,20'], ['double', '2026-02-02', '13,30']);
await heure('17:00'); await passer();
r = await recus();
ok(!r.hier && !r.jour && !r.double && /3 nouveaux mails/.test(await page.textContent('#vue')), 'nouveaux mails : d’abord laisser répondre l’autre ordinateur');
await photo('6-attente');
fs.appendFileSync('exemple/partage.jsonl', pris(2, 'double', '2026-02-02'));
await heure('17:06'); await passer();
r = await recus();
ok(r.hier?.issue === 'range' && !r.jour, 'autre ordinateur éteint : la facture d’hier est prise au bout de cinq minutes');
ok(r.double?.doc === 'doc-double' && !pdfs('Gaz du Port').some((f) => f.includes('double')), 'facture déjà prise par l’autre : pas reprise');
ok(await page.evaluate(() => window.__M.e.reglages.releveur === localStorage.getItem('ordinateur')), 'cet ordinateur passe maintenant en premier');
await heure('17:12'); await passer();
ok((await recus()).jour?.issue === 'range' && pdfs('Gaz du Port').length === 5, 'facture du jour prise à la lecture suivante');
await arrives(['clic', '2026-02-03', '14,40']);
await chercher();
ok((await recus()).clic?.issue === 'range', '« Chercher maintenant » n’attend pas');

// Boîte muette : rien le premier jour, une alerte au bout de trois jours, effacée dès que la boîte répond.
const alerte = async () => { await page.click('[data-o=accueil], [data-onglet=accueil]'); const n = await page.locator('.afaire', { hasText: 'Vérifier Gmail' }).count(); await page.click('[data-o=pro], [data-onglet=pro]'); await page.click('[data-r=mails]'); return n; };
fs.writeFileSync('exemple/boite-en-panne', '');
await chercher();
ok(await alerte() === 0, 'boîte muette : pas d’alerte tout de suite');
await page.clock.setFixedTime(new Date('2026-02-06T18:00:00')); await chercher();
ok(await alerte() === 1, 'boîte muette depuis trois jours : alerte dans À faire');
fs.unlinkSync('exemple/boite-en-panne');
await chercher();
ok(await alerte() === 0, 'boîte revenue : l’alerte disparaît');
for (let i = erreurs.length; i--;) if (/ne répond pas|500/.test(erreurs[i])) erreurs.splice(i, 1); // panne voulue
await page.click('[data-a=mail-retirer]');
await page.waitForFunction(() => localStorage.getItem('boites-mail') === '[]');
ok(pdfs('Gaz du Port').length === 6, 'boîte retirée : les factures restent');
ok(!erreurs.length, `aucune erreur ni appel extérieur ${erreurs.join(' | ')}`);
await nav.close();
