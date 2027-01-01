// Fabrique un dossier « exemple/Comptabilité » avec des relevés et des factures entièrement inventés.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { PDFDocument, StandardFonts } from 'pdf-lib';

fs.rmSync('exemple', { recursive: true, force: true });
const base = 'exemple/Comptabilité';
const ecrire = (p, c) => { fs.mkdirSync(path.dirname(`${base}/${p}`), { recursive: true }); fs.writeFileSync(`${base}/${p}`, c); };
const fr = (n) => n.toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

async function pdfTexte(lignes) {
  const d = await PDFDocument.create(), f = await d.embedFont(StandardFonts.Helvetica), p = d.addPage([595, 842]);
  for (const [y, t, x, droite] of lignes) p.drawText(t, { x: droite ? x - f.widthOfTextAtSize(t, 9) : x, y: 842 - y, size: 9, font: f });
  return d.save();
}
async function releve(fichier, numero, debut, fin, solde, ops, faux = 0) {
  const l = [[40, 'RELEVE DE COMPTE PROFESSIONNEL', 40], [60, `Compte N° ${numero}`, 40], [90, 'Date', 40], [90, 'Détail des opérations', 90], [90, 'Débit', 450, 1], [90, 'Crédit', 540, 1], [110, `SOLDE PRECEDENT AU ${debut}`, 90], [110, fr(solde), 540, 1]];
  let y = 130, s = Math.round(solde * 100);
  for (const [date, lib, m, suite] of ops) {
    l.push([y, date, 40], [y, lib, 90], [y, fr(Math.abs(m)), m < 0 ? 450 : 540, 1]);
    if (suite) { y += 11; l.push([y, suite, 90]); }
    y += 16; s += Math.round(m * 100);
  }
  s += Math.round(faux * 100);
  l.push([y + 10, `NOUVEAU SOLDE CREDITEUR AU ${fin}`, 90], [y + 10, fr(s / 100), 540, 1]);
  ecrire(fichier, await pdfTexte(l));
  return s / 100;
}
const dec = 'Banques/CE/Pro/2026/Relevé de compte pro Décadaire';
const n = '00123456789';
let s = await releve(`${dec}/2026_01_10_Releve.pdf`, n, '31/12/25', '10/01/26', 8000, [
  ['02/01', 'CB LIBRAIRIE MEDICALE FACT 301225', -84, 'PARIS 14'], ['05/01', 'PRLV SEPA URSSAF NORD', -734], ['06/01', 'VIR SEPA CPAM DU NORD', 1250.3], ['08/01', 'VIR SEPA VERS EPARGNE', -1000], ['09/01', 'CB STATION BLEUE FACT 070126', -61]]);
s = await releve(`${dec}/2026_01_20_Releve.pdf`, n, '10/01/26', '20/01/26', s, [
  ['12/01', 'CB PAPETERIE DU COIN FACT 100126', -124], ['15/01', 'PRLV SEPA ORANGE SA', -40, 'REF 45218870'], ['16/01', 'VIR SEPA CPAM DU NORD', 2310], ['19/01', 'CB HORLOGERIE FACT 170126', -35.5]]);
await releve(`${dec}/2026_01_31_Releve.pdf`, n, '20/01/26', '31/01/26', s, [
  ['22/01', 'PRLV SEPA NETTOYAGE MARTIN', -180], ['26/01', 'COTIS CARTE PRO', -12], ['28/01', 'CHEQUE 0000123', -250], ['30/01', 'VERSEMENT ESPECES GAB', 150]]);
// Carte à débit différé : les achats de février, détaillés sous le débit groupé du 4 mars (ajouté en fin d'essai).
fs.writeFileSync('exemple/differe.pdf', await pdfTexte([
  [70, `COMPTE COURANT N° ${n} 41 - DOCTEUR ESSAI`, 43], [90, 'DATE', 66], [90, 'DATE DE', 121], [90, 'MONTANT', 552, 1],
  [110, 'SOLDE CREDITEUR AU 28/02/2026', 45], [110, '+ 5 000,00', 550, 1],
  [130, '04/03/2026', 56], [130, '04/03/2026', 120], [130, 'ACHATS DIFFERES carte N° 1234567', 184], [130, '- 140,00', 550, 1],
  [145, '12/02/2026', 56], [145, 'LIBRAIRIE DU PORT', 184], [145, '100,00 EUR', 460, 1],
  [157, '20/02/2026', 56], [157, 'QUINCAILLERIE', 184], [157, '40,00 EUR', 460, 1],
  [180, 'SOLDE CREDITEUR AU 10/03/2026', 46], [180, '+ 4 860,00', 550, 1]]));
for (const [jour, m] of [['12/02/2026', '700,00'], ['20/02/2026', '38,00'], ['05/02/2026', '33,00']]) fs.writeFileSync(`exemple/ticket-${m}.pdf`, await pdfTexte([[20, `${jour}  CB`, 14], [20, `${m} EUR`, 280, 1]]));
// Un relevé dont les lignes ne redonnent pas le solde de fin : il ne doit pas être importé.
await releve(`${dec}/2026_01_10_Mal lu.pdf`, n, '31/12/25', '10/01/26', 8000, [['03/01', 'CB RESTAURANT', -20], ['04/01', 'VIR SEPA RECU', 100]], -200);
await releve('Banques/CE/Pro/2026/Excedent/2026_01_31_Excedent.pdf', '00555555555', '31/12/25', '31/01/26', 3000, [['08/01', 'VIR SEPA RECU DU COMPTE', 1000]]);
await releve('Banques/CE/Perso/2026/2026_01_31_Perso.pdf', '00999999999', '31/12/25', '31/01/26', 900, [['08/01', 'CB SUPERMARCHE', -45]]);
ecrire('Banques/BNP/Pro/2026/export.csv', Buffer.from(`Compte de cheques;Compte professionnel;****4321;31/01/2026;;2 350,00\nDate operation;Libelle court;Type operation;Libelle operation;Montant operation en euro\n14/01/2026;REMISE CB;REMISE CB;REMISE CARTES;420,00\n21/01/2026;PAIEMENT CB;PAIEMENT CB;FACTURE CARTE DU 190126 FOURNITURES CABINET CARTE 4974XXXX;-59,90\n`, 'latin1'));
fs.writeFileSync('exemple/a-importer.csv', 'Date;Libellé;Débit;Crédit\n28/01/2026;CHEQUE 0000123;-250,00;\n30/01/2026;PRLV SEPA EAU DU NORD;-48,20;\n');

const facture = (nom, num, date, ttc, plus = []) => pdfTexte([[50, nom, 40], [80, `Facture n° ${num} du ${date}`, 40], [120, 'Prestation du mois', 40], [140, 'Total HT', 40], [140, `${fr(ttc / 1.2)} €`, 540, 1], [155, 'TVA 20,00 %', 40], [155, `${fr(ttc - ttc / 1.2)} €`, 540, 1], [170, 'Total TTC', 40], [170, `${fr(ttc)} €`, 540, 1], ...plus]);
fs.writeFileSync('exemple/appli-cb.pdf', await pdfTexte([[20, 'APPLICRYPT', 14], [40, 'CARTE BANCAIRE', 14], [60, 'LE 25/02/2026', 14], [80, 'MONTANT 84,00 EUR', 14], [100, 'DEBIT', 14], [120, 'TICKET CLIENT A CONSERVER', 14]]));
fs.writeFileSync('exemple/appli-facture.pdf', await facture('AppliSem', '77', '24/02/2026', 84));
for (const [n, d, t] of [[1, '03/03/2026', 31], [2, '12/03/2026', 52]]) fs.writeFileSync(`exemple/hangar-${n}.pdf`, await facture('SIRET 732 829 320 00074', n, d, t));
fs.writeFileSync('exemple/reparateur.pdf', await facture('Atelier du Réparateur', '5', '18/01/2026', 52));
fs.writeFileSync('exemple/eau.pdf', await facture('Eau du Nord', '6', '28/01/2026', 46.9));
fs.writeFileSync('exemple/eau-assurance.pdf', await facture('Garantie Fuite', '7', '29/01/2026', 1.3));
fs.writeFileSync('exemple/facture-40.pdf', await facture('Quincaillerie', '31', '20/02/2026', 40));
ecrire('Factures/Pro/2026/Orange/facture (11).pdf', await facture('Orange SA', '88', '05/01/2026', 40));
ecrire('Factures/Pro/2026/Orange/copie.pdf', fs.readFileSync(`${base}/Factures/Pro/2026/Orange/facture (11).pdf`));
ecrire('Factures/Pro/2026/Papeterie/x1.pdf', await facture('Papeterie du Coin', '12', '10/01/2026', 126));
ecrire('Factures/Pro/2026/Facturettes/Pro Facturettes 2026-01-07 Ticket CB CB Carburant Station Bleue 61,00 EUR.pdf', await pdfTexte([[20, '07/01/2026  CB', 14], [20, '61,00 EUR', 280, 1]]));
ecrire('Factures/Pro/2026/Facturettes/Espèces Pro 2026-01-29 Dépôt Caisse dEpargne 150,00 EUR.pdf', await pdfTexte([[20, '29/01/2026  Dépôt', 14], [20, '150,00 EUR', 280, 1]]));
fs.mkdirSync(`${base}/Factures/Pro/2026/A Mensuelles/1 Janvier`, { recursive: true });
ecrire('Factures/Pro/2026/Fournitures/f9.pdf', await facture('Fournitures Cabinet', '9', '19/01/2026', 59.9));
ecrire('Factures/Perso/2026/Magasin/perso.pdf', await facture('Magasin', '1', '08/01/2026', 45));

// Deux vrais « scans » : des images, sans aucun texte dans le PDF.
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright');
const nav = await chromium.launch(), pg = await nav.newPage({ viewport: { width: 1000, height: 1300 } });
for (const [p, nom, date, total] of [['Factures/Pro/2025/Librairie Médicale/scan1.pdf', 'LIBRAIRIE MEDICALE', '30/12/2025', '84,00'], ['Factures/Pro/2026/Nettoyage Martin/2026-01-31_Scan.pdf', 'NETTOYAGE MARTIN', '20/01/2026', '180,00']]) {
  await pg.setContent(`<body style="font:28px Arial;padding:60px;background:#f6f5f0;transform:rotate(.4deg)"><h1>${nom}</h1><p>12 rue des Essais, 59000 Lille</p><p>Facture n° 451 du ${date}</p><p>Désignation : article de démonstration</p><p style="display:flex;justify-content:space-between"><b>Total TTC</b><b>${total} €</b></p><p>Merci de votre visite</p>`);
  const d = await PDFDocument.create(), img = await d.embedJpg(await pg.screenshot({ type: 'jpeg', quality: 70 })), q = d.addPage([595, 773]);
  q.drawImage(img, { x: 0, y: 0, width: 595, height: 773 });
  ecrire(p, await d.save());
}
await nav.close();
console.log('Dossier exemple prêt.');
// Un échéancier dont le montant change : une seule page pour plusieurs prélèvements (ajouté en fin d'essai).
fs.writeFileSync('exemple/echeancier.pdf', await pdfTexte([[40, 'ASSURANCE DUNE Vie', 40], [60, 'Calendrier des prélèvements', 40], [80, 'Paris, le 08 mars 2026', 40], [110, 'Date de prélèvement', 40], [110, 'Montant prélevé TTC', 300],
  ...[['12/03/2026', '60,10'], ['12/04/2026', '55,20'], ['12/05/2026', '55,20'], ['12/06/2026', '55,20']].flatMap(([d, m], i) => [[130 + i * 15, d, 40], [130 + i * 15, `${m} €`, 300]])]));
for (const [mois, debut, fin, jour, m] of [['03', '10/03/26', '20/03/26', '12/03', -60.1], ['04', '10/04/26', '20/04/26', '13/04', -55.2]]) { const f = `Provisoire/${mois}.pdf`; await releve(f, n, debut, fin, 4860, [[jour, 'PRLV SEPA ASSURANCE DUNE', m]]); fs.renameSync(`${base}/${f}`, `exemple/dune-${mois}.pdf`); }
fs.rmdirSync(`${base}/Provisoire`);
