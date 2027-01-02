// Essai de l'onglet Procédures dans Chromium, avec un litige entièrement inventé.
// Avant : npm run exemple, puis npm run dev dans une autre fenêtre.
import fs from 'node:fs';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright');
fs.mkdirSync('captures', { recursive: true });

let n = 0;
const ev = (type, x) => JSON.stringify({ id: `essai-${String(++n).padStart(4, '0')}`, t: new Date(Date.UTC(2030, 2, 1, 8, 0, n)).toISOString(), type, ...x });
const ligne = (sorte, valeurs) => ev('procedure-ligne', { dossier: 'cuisine', ligne: `l${n}`, sorte, valeurs });
const depart = [
  ev('reglage', { valeurs: { racine: 'exemple/Comptabilité' } }),
  ev('procedure-dossier', { dossier: 'cuisine', valeurs: { titre: 'Cuisine jamais terminée', contre: 'Cuisines Duval (société inventée)', reference: 'Devis 0000', etat: 'cours', resume: 'Exemple inventé. Cuisine payée en entier, mais le plan de travail n’a jamais été posé.' } }),
  ligne('tache', { texte: 'Envoyer la lettre recommandée', date: '2030-03-08' }), ligne('tache', { texte: 'Demander un devis à un autre artisan', date: '2030-03-15' }), ligne('tache', { texte: 'Saisir le conciliateur si rien ne bouge' }), ligne('tache', { texte: 'Retrouver le bon de commande signé', fait: '2030-03-02' }),
  ligne('date', { date: '2029-11-05', texte: 'Commande signée' }), ligne('date', { date: '2030-01-14', texte: 'Livraison incomplète' }), ligne('date', { date: '2030-02-11', texte: 'Courrier de relance envoyé' }), ligne('date', { date: '2030-03-25', texte: 'Fin du délai laissé par la lettre' }),
  ligne('montant', { type: 'reclame', texte: 'Plan de travail non posé', montant: 90000 }), ligne('montant', { type: 'recu', texte: 'Geste commercial', montant: 15000, date: '2030-02-20' }), ligne('montant', { type: 'frais', texte: 'Lettre recommandée', montant: 800 }),
  ligne('piece', { texte: 'Bon de commande', date: '2029-11-05', icloud: 'Comptabilité/Factures/Pro/2026/Orange/copie.pdf' }), ligne('piece', { texte: 'Mail de relance', date: '2030-01-28', lien: 'https://exemple.fr/mail' }),
  ligne('etape', { texte: 'Écrire au vendeur', detail: 'Par lettre recommandée, en gardant une copie.' }), ligne('etape', { texte: 'Saisir le conciliateur' }),
  ligne('courrier', { texte: 'Demande de pose', a: 'contact@exemple.fr', objet: 'Plan de travail', corps: 'Bonjour,\n\nMerci de poser le plan de travail avant la fin du mois.\n\nCordialement' }), ligne('courrier', { texte: 'Mise en demeure', a: 'contact@exemple.fr', objet: 'Mise en demeure', corps: 'Commande du [date à compléter].' }),
  ligne('contact', { texte: 'Camille Exemple', role: 'Chef de chantier', tel: '00 00 00 00 00' }),
  ligne('contact', { texte: 'Accueil Duval', societe: 'Cuisines Duval', tel: '00 00 00 00 01' }), ligne('contact', { texte: 'Dominique Essai', societe: 'Cuisines Duval', service: 'Service pose', role: 'Responsable' }),
];

const nav = await chromium.launch(), page = await nav.newPage({ viewport: { width: 1280, height: 900 } });
page.setDefaultTimeout(30000);
const erreurs = [];
page.on('console', (m) => { if (m.type() === 'error') erreurs.push(m.text()); }); page.on('pageerror', (x) => erreurs.push(String(x)));
const ok = (c, t) => { console.log(`${c ? 'OK   ' : 'ÉCHEC'} ${t}`); if (!c) process.exitCode = 1; };
const photo = (k) => page.screenshot({ path: `captures/procedures-${k}.png`, fullPage: true }), texte = async (s) => (await page.textContent(s)).replace(/[\u00a0\u202f]/g, ' ');
const attendre = (f, x) => page.waitForFunction(f, x), propre = (t) => !/undefined|NaN|null|Infinity|\[object/.test(t);
process.on('uncaughtException', async (x) => { console.log(String(x).slice(0, 500), erreurs); await photo('echec').catch(() => {}); process.exit(1); });
const ouvrir = async (l) => { fs.rmSync('exemple/donnees', { recursive: true, force: true }); fs.rmSync('exemple/partage.jsonl', { force: true }); fs.mkdirSync('exemple/donnees', { recursive: true }); fs.writeFileSync('exemple/donnees/journal.jsonl', l.map((x) => `${x}\n`).join('')); await page.goto('http://localhost:5174/'); await attendre(() => !!window.__M); };
await page.clock.setFixedTime(new Date('2030-03-06T14:00:00'));

await ouvrir([]);
await page.click('[data-o=procedures]'); ok(propre(await texte('#vue')), 'vide : aucun texte cassé');
await page.click('[data-sorte=dossier]'); await page.fill('[name=titre]', 'Essai <b>'); await page.fill('[name=resume]', 'Une ligne\nDeux lignes'); await page.click('.proc-saisie .fort');
await page.locator('h2.manchette', { hasText: 'Essai <b>' }).waitFor(); ok(/Une ligne\nDeux lignes/.test(await texte('.proc-resume')), 'dossier créé, texte affiché tel quel');
for (const t of ['Première', 'Seconde']) { await page.fill('[data-form=proc-rapide] [name=texte]', t); await page.keyboard.press('Enter'); await page.locator('.proc-tache', { hasText: t }).waitFor(); }
ok(await page.inputValue('[data-form=proc-rapide] [name=texte]') === '' && await page.evaluate(() => document.activeElement?.name === 'texte'), 'deux tâches ajoutées à la suite, au clavier');

await ouvrir(depart);
await page.waitForFunction(() => window.__M.maj, null, { timeout: 45000 });
ok(/Cuisine jamais terminée : 1 tâche à faire/.test(await texte('#vue')), 'la tâche de la semaine est dans « À faire »');
await page.screenshot({ path: 'captures/procedures-accueil.png' });
await page.evaluate(() => localStorage.setItem('boites-mail', JSON.stringify([{ boite: 'orange', adresse: 'moi@exemple.fr' }])));
await page.click('[data-a=proc-voir]'); await photo('dossier');
let t = await texte('#vue'); ok(propre(t) && /Reste à obtenir ?750,00 €/.test(t) && /1 faite sur 4/.test(t), 'dossier affiché, totaux justes');
await page.click('.proc-tache:has-text("lettre recommandée") input'); await attendre(() => /2 faites sur 4/.test(document.querySelector('#vue').textContent)); ok(true, 'tâche cochée');
await page.click('#proc-faites summary'); await page.click('#proc-faites .proc-tache:has-text("lettre recommandée") input'); await attendre(() => /1 faite sur 4/.test(document.querySelector('#vue').textContent)); ok(await page.evaluate(() => document.querySelector('#proc-faites').open), 'tâche décochée, liste des faites restée ouverte');
await page.click('[data-sorte=montant]:not([data-cle])'); await page.fill('.proc-saisie [name=texte]', 'Retard'); await page.fill('.proc-saisie [name=montant]', 'abc'); await page.click('.proc-saisie .fort');
ok(/pas lisible/.test(await texte('#message')) && await page.inputValue('.proc-saisie [name=texte]') === 'Retard', 'montant illisible : refusé, saisie gardée');
await page.fill('.proc-saisie [name=montant]', '1 250,50'); await page.click('.proc-saisie .fort'); await attendre(() => /2\s?000,50/.test(document.querySelector('.proc-total').textContent)); ok(true, 'montant ajouté au total');
await page.click('[data-a=proc-fichiers]'); await attendre(() => document.querySelectorAll('[data-a=proc-ouvrir]').length === 4); ok(true, 'deux fichiers ajoutés');
await page.click('[data-a=proc-ouvrir]'); await page.locator('#lecteur[open]').waitFor(); ok(true, 'un PDF de Comptabilité s’ouvre dans la Liseuse'); // La Liseuse prend le curseur quand elle a fini de s'ouvrir : on la laisse finir avant de fermer.
await attendre(() => document.activeElement?.tagName === 'IFRAME'); await page.click('[data-a=fermer-lecteur]');
const envoyes = () => (fs.existsSync('exemple/envoyes.jsonl') ? fs.readFileSync('exemple/envoyes.jsonl', 'utf8').trim().split('\n').map((x) => JSON.parse(x)) : []);
fs.rmSync('exemple/envoyes.jsonl', { force: true });
await page.click('[aria-label="Lire Mise en demeure"]'); ok(await page.locator('.proc-mail [data-a=proc-confirmer]').count() === 0 && /date à compléter/.test(await texte('#vue')), 'mail avec un blanc : pas d’envoi possible');
await page.click('[aria-label="Modifier Demande de pose"]'); await page.check('[name=joindre] >> nth=0'); await page.click('.proc-saisie .fort'); await page.click('[aria-label="Lire Demande de pose"]'); await photo('mail');
await page.click('.proc-mail [data-a=proc-confirmer]'); ok(!envoyes().length && /depuis moi@exemple.fr \?/.test(await texte('.proc-mail')), 'le premier clic demande confirmation, rien n’est parti');
fs.writeFileSync('exemple/boite-en-panne', ''); await page.click('[data-a=proc-envoyer]'); await attendre(() => /ne répond pas/.test(document.querySelector('#message').textContent)); fs.rmSync('exemple/boite-en-panne'); erreurs.splice(0, erreurs.length, ...erreurs.filter((x) => !/status of 500/.test(x))); ok(await page.locator('.proc-mail [data-a=proc-confirmer]').count() === 1, 'panne : signalée, mail gardé');
await page.click('.proc-mail [data-a=proc-confirmer]'); await page.click('[data-a=proc-envoyer]'); await attendre(() => /Envoyé le 6 mars 2030 depuis moi@exemple.fr/.test(document.querySelector('#vue').textContent)); ok(envoyes().length === 1 && envoyes()[0].jointes.length === 1 && envoyes()[0].a[0] === 'contact@exemple.fr', 'confirmé : parti une fois, avec sa pièce');
await page.click('[aria-label="Fermer Demande de pose"]'); await page.click('[aria-label="Lire Mise en demeure"]'); await page.click('[data-a=proc-parti]'); await page.click('[data-a=proc-a-envoyer]'); await attendre(() => !document.querySelector('[data-a=proc-a-envoyer]')); ok(envoyes().length === 1, 'noté envoyé à la main, puis remis à envoyer');
const deroule = page.locator('details[data-societe="Cuisines Duval"]');
ok(!await page.locator('b', { hasText: 'Dominique Essai' }).isVisible(), 'société repliée : ses noms sont cachés');
await deroule.locator('summary').click(); await page.click('[aria-label="Modifier Dominique Essai"]'); await page.fill('[name=role]', 'Cheffe de pose'); await page.click('.proc-saisie .fort'); await deroule.getByText('Cheffe de pose').waitFor(); ok(await deroule.locator('h3').textContent() === 'Service pose' && await deroule.getByText('Accueil Duval').isVisible(), 'société dépliée, rangée par service, ouverte après une modification'); await photo('personnes');
await page.click('[aria-label="Modifier Camille Exemple"]'); await page.click('[data-a=proc-retirer]'); await page.click('[data-a=proc-remettre]'); await page.locator('b', { hasText: 'Camille Exemple' }).waitFor(); ok(true, 'personne retirée, puis remise');
await page.click('[data-a=proc-saisir][data-sorte=dossier][data-cle]'); await page.locator('.proc-saisie [name=resume]').pressSequentially('abc'); await page.evaluate(() => dispatchEvent(new Event('focus'))); ok(await page.evaluate(() => document.activeElement.name === 'resume'), 'le curseur reste dans le texte');
await page.selectOption('[name=etat]', 'clos'); await page.click('.proc-saisie .fort'); await page.click('[data-o=accueil]'); ok(!/Cuisine jamais/.test(await texte('#vue')), 'dossier clos : plus de rappel');
await page.reload(); await attendre(() => !!window.__M); await page.click('[data-o=procedures]'); t = await texte('#vue'); ok(/Clos, contre/.test(t) && /Retard/.test(t), 'tout est gardé après redémarrage');
await page.setViewportSize({ width: 700, height: 900 }); ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'fenêtre étroite : rien ne dépasse'); await photo('etroit');
ok(!erreurs.length, `aucune erreur (${erreurs.slice(0, 3).join(' | ')})`);
await nav.close();
