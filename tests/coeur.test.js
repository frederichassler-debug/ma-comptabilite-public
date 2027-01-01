// Toutes les données de ces essais sont inventées.
import test from 'node:test';
import assert from 'node:assert/strict';
import { lireMontant, lireDate, datesDansTexte, euros } from '../src/coeur/texte.js';
import { lireCsv, lireOfx, lirePdf, numeroCompte, memeNumero, anonymiser } from '../src/coeur/releves.js';
import { pairesPossibles, proposerClassement, bienNomme, nomDeFichier } from '../src/coeur/classement.js';
import { analyserFacture, estTicketDeCarte, fournisseurDe } from '../src/coeur/factures.js';
import { chiffreMalLu, echeanceDe, ticketsAControler, ticketsSansFacture, modePaiement, jourOperation, rapprocher, dateAchat, cleLibelle, fournisseursDesOperations } from '../src/coeur/rapprochement.js';
import { deplacements, familleDe } from '../src/coeur/deplacement.js';
import { periodes, relevesADemander, trousDeSolde, nomPeriode, relevesParMois } from '../src/coeur/rappels.js';
import { idReleve, rejouer, trier } from '../src/coeur/journal.js';

test('montants', () => {
  for (const [s, v] of [['1 234,56 €', 123456], ['1.234,56', 123456], ['-12,3', -1230], ['12,00-', -1200], ['1234.56', 123456], ['1\u202f234,56', 123456], ['+45,10', 4510], ['abc', null], ['', null], ['12/01', null], ['1,234.56', 123456]]) assert.equal(lireMontant(s), v, s);
  assert.equal(euros(-123456), '−1\u202f234,56\u00a0€');
});

test('dates', () => {
  assert.equal(lireDate('31/01/2026'), '2026-01-31');
  assert.equal(lireDate('31.01.26'), '2026-01-31');
  assert.equal(lireDate('20260131120000'), '2026-01-31');
  assert.equal(lireDate('31/02/2026'), null);
  assert.deepEqual(datesDansTexte('Fait le 1er février 2026, dû le 15/03/26').map((d) => d.date), ['2026-02-01', '2026-03-15']);
  assert.deepEqual(datesDansTexte('March 3, 2026 ; Apr. 4th, 2026 ; 5 May 2026 ; June 31, 2026 ; Lot 12, 2026 ; 3 mars 2026').map((d) => d.date), ['2026-03-03', '2026-04-04', '2026-05-05', '2026-03-03']);
});

test('numéros de compte', () => {
  assert.equal(numeroCompte('FR76 1111 1222 2200 1234 5678 933'), '12345678 9'.replace(' ', ''));
  assert.ok(memeNumero('123456789', '6789'));
  assert.ok(!memeNumero('123456789', '6788'));
});

test('CSV Caisse d’Épargne, titres de colonnes et débit négatif', () => {
  const [r] = lireCsv(`Date de comptabilisation;Libelle simplifie;Libelle operation;Reference;Informations complementaires;Type operation;Categorie;Sous categorie;Debit;Credit;Date operation;Date de valeur;Pointage operation
12/01/2026;LIBRAIRIE;CB LIBRAIRIE FACT 100126;A1;;Carte bancaire;;;-84,00;;10/01/2026;12/01/2026;0
13/01/2026;CPAM;VIR SEPA CPAM;A2;;Virement;;;;+1 250,30;13/01/2026;13/01/2026;0`);
  assert.deepEqual(r.operations.map((o) => [o.date, o.montant, o.dateAchat]), [['2026-01-12', -8400, '2026-01-10'], ['2026-01-13', 125030, undefined]]);
  assert.equal(r.operations[0].libelle, 'CB LIBRAIRIE FACT 100126');
});

test('CSV ancien format avec soldes : contrôle', () => {
  const f = (fin) => `Code de la banque : 11111;Code de l'agence : 22222;Date de début de téléchargement : 01/01/2026;Date de fin de téléchargement : 31/01/2026;
Numéro de compte : 00123456789;Nom du compte : ESSAI;Devise : EUR;
Solde en fin de période;;;;${fin}
Date;Numéro d'opération;Libellé;Débit;Crédit;Détail;
05/01/2026;1;PRLV ORANGE;-40,00;;;
06/01/2026;2;REMISE;;100,00;;
Solde en début de période;;;;500,00`;
  const [r] = lireCsv(f('560,00'));
  assert.equal(r.controle, 'ok'); assert.equal(r.numero, '123456789'); assert.equal(r.fin, '2026-01-31');
  assert.equal(lireCsv(f('561,00'))[0].controle, 'ecart');
});

test('CSV BNP sans titres de colonnes', () => {
  const [r] = lireCsv(`Compte de cheques;Compte de cheques;****1234;31/01/2026;;1 234,56
08/01/2026;;;FACTURE CARTE DU 060126 STATION;-61,00
09/01/2026;;;VIR SEPA RECU;200,00`);
  assert.deepEqual(r.operations.map((o) => o.montant), [-6100, 20000]);
  assert.equal(r.fin, '2026-01-31');
});

test('OFX', () => {
  const [r] = lireOfx('<OFX><STMTRS><BANKACCTFROM><ACCTID>00123456789</BANKACCTFROM><BANKTRANLIST><DTSTART>20260101<DTEND>20260131<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20260105<TRNAMT>-40.00<FITID>1<NAME>PRLV ORANGE</STMTTRN></BANKTRANLIST></STMTRS></OFX>');
  assert.equal(r.operations[0].montant, -4000); assert.equal(r.numero, '123456789'); assert.equal(r.fin, '2026-01-31');
});

// Petite fabrique de pages PDF : chaque texte avec sa position.
const page = (...lignes) => lignes.flatMap(([y, ...segs]) => segs.map(([str, x, droite]) => ({ str, x: droite ? x - str.length * 4.5 : x, y, w: str.length * 4.5, h: 9 })));

test('PDF : colonnes, suites de libellé, année, contrôle', () => {
  const pages = [page(
    [50, ['Relevé de compte N° 00123456789', 40]],
    [80, ['Date', 40], ['Détail des opérations', 90], ['Débit', 450, 1], ['Crédit', 540, 1]],
    [100, ['SOLDE PRECEDENT AU 31/12/25', 90], ['1 000,00', 540, 1]],
    [115, ['02/01', 40], ['CB LIBRAIRIE FACT 301225', 90], ['84,00', 450, 1]],
    [125, ['PARIS 14', 90]],
    [140, ['05/01', 40], ['VIR SEPA CPAM', 90], ['1 250,30', 540, 1]],
    [160, ['NOUVEAU SOLDE CREDITEUR AU 10/01/26', 90], ['2 166,30', 540, 1]],
    [180, ['05/01', 40], ['Publicité', 90], ['9,99', 450, 1]],
  )];
  const [r] = lirePdf(pages);
  assert.equal(r.controle, 'ok'); assert.equal(r.fin, '2026-01-10'); assert.equal(r.numero, '123456789');
  assert.deepEqual(r.operations, [{ date: '2026-01-02', libelle: 'CB LIBRAIRIE FACT 301225 PARIS 14', montant: -8400 }, { date: '2026-01-05', libelle: 'VIR SEPA CPAM', montant: 125030 }]);
  const a = anonymiser(pages);
  assert.ok(!/LIBRAIRIE|1 250|CPAM/.test(a)); assert.match(a, /SOLDE PRECEDENT/);
});

test('PDF : une ligne perdue ne passe pas inaperçue', () => {
  const [r] = lirePdf([page(
    [80, ['Date', 40], ['Opérations', 90], ['Débit', 450, 1], ['Crédit', 540, 1]],
    [100, ['SOLDE CREDITEUR AU 30.11.2026', 90], ['1 000,00', 540, 1]],
    [115, ['02.12', 40], ['FACTURE CARTE', 90], ['84,00', 450, 1]],
    [160, ['SOLDE CREDITEUR AU 31.12.2026', 90], ['900,00', 540, 1]],
  )]);
  assert.equal(r.controle, 'ecart'); assert.equal(r.ecart, 1600);
});

test('PDF : deux comptes dans un même fichier, solde débiteur', () => {
  const rs = lirePdf([page(
    [80, ['Débit', 450, 1], ['Crédit', 540, 1]],
    [90, ['Compte N° 111111111', 40]],
    [100, ['SOLDE PRECEDENT AU 31/12/25', 90], ['50,00', 450, 1]],
    [110, ['02/01', 40], ['VIR RECU', 90], ['70,00', 540, 1]],
    [120, ['NOUVEAU SOLDE AU 31/01/26', 90], ['20,00', 540, 1]],
    [130, ['Compte N° 222222222', 40]],
    [140, ['SOLDE PRECEDENT AU 31/12/25', 90], ['10,00', 540, 1]],
    [150, ['NOUVEAU SOLDE AU 31/01/26', 90], ['10,00', 540, 1]],
  )]);
  assert.deepEqual(rs.map((r) => [r.numero, r.controle, r.soldeDebut]), [['111111111', 'ok', -5000], ['222222222', 'ok', 1000]]);
});

test('facture : total TTC, date, fournisseur du dossier', () => {
  const f = analyserFacture({ relatif: 'Pro/2026/Orange/facture (11).pdf', nom: 'facture (11).pdf' }, 'Orange SA\nFacture n° 123 du 05/01/2026\nTotal HT 33,33 €\nTVA 20,00 % 6,67 €\nTotal TTC 40,00 €\nPrélèvement le 20/01/2026');
  assert.deepEqual([f.total.montant, f.date, f.fournisseur], [4000, '2026-01-05', 'Orange']);
  assert.ok(!f.montants.includes(2000));
});

test('facture : nom écrit par Tickets CB', () => {
  const f = analyserFacture({ relatif: 'Pro/2026/Facturettes/x.pdf', nom: 'Pro Facturettes 2026-01-10 Ticket CB CB Carburant Station Bleue 61,00 EUR.pdf' }, '');
  assert.deepEqual([f.total, f.date, f.fournisseur], [{ montant: 6100, sur: true }, '2026-01-10', 'Station Bleue']);
});

test('facture : la date du scan ne remplace pas celle de la facture', () => {
  const lire = (t) => analyserFacture({ relatif: 'Pro/2026/X/2026-01-31_Scan.pdf', nom: '2026-01-31_Scan.pdf' }, t).date;
  assert.equal(lire('Facture n° 4 du 20/01/2026\nTotal TTC 10,00'), '2026-01-20');
  assert.equal(lire('Total TTC 10,00'), '2026-01-31');
});

const op = (id, date, libelle, montant, compte = 'ce-pro') => ({ id, date, libelle, montant, compte });
const doc = (id, fournisseur, date, montant, plus = {}) => ({ id, fournisseur, date, total: { montant, sur: false }, montants: [montant], entete: '', ...plus });

test('rapprochement : les quatre cas', () => {
  const ops = [
    op('a', '2026-01-20', 'PRLV SEPA ORANGE SA', -4000), op('b', '2026-01-12', 'CB PAPETERIE FACT 100126', -12400),
    op('c', '2026-01-12', 'CB STATION FACT 110126', -6100), op('d', '2026-01-20', 'PRLV SEPA URSSAF NORD', -73400), op('e', '2026-01-21', 'VIR CPAM', 5000),
  ];
  const r = rapprocher(ops, [doc('1', 'Orange', '2026-01-05', 4000), doc('2', 'Papeterie', '2026-01-10', 12600)]);
  assert.deepEqual(ops.map((o) => r.get(o.id).statut), ['justifie', 'verifier', 'manquant', 'aucun', 'aucun']);
  assert.match(r.get('b').raison, /^La pièce dit 126,00.€, la banque /);
});

test('rapprochement : abonnement au même prix, un mois manquant', () => {
  const ops = ['01', '02', '03'].map((m) => op(m, `2026-${m}-15`, 'PRLV SEPA ORANGE', -4000));
  const r = rapprocher(ops, [doc('j', 'Orange', '2026-01-05', 4000), doc('m', 'Orange', '2026-03-05', 4000)]);
  assert.equal(r.get('01').doc, 'j'); assert.equal(r.get('03').doc, 'm'); assert.equal(r.get('02').statut, 'manquant');
});

test('rapprochement : une pièce ne sert qu’une fois', () => {
  const r = rapprocher([op('a', '2026-01-10', 'CB CAFE', -300), op('b', '2026-01-10', 'CB CAFE', -300)], [doc('1', 'Cafe', '2026-01-10', 300)]);
  assert.deepEqual([...r.values()].map((x) => x.statut).sort(), ['justifie', 'manquant']);
});

test('rapprochement : même montant chez un inconnu reste à vérifier', () => {
  const r = rapprocher([op('a', '2026-01-10', 'CB MACHIN', -5000)], [doc('1', 'Truc', '2026-01-09', 5000)]);
  assert.equal(r.get('a').statut, 'verifier');
});

test('virements internes et réponse mémorisée', () => {
  const ops = [op('a', '2026-01-10', 'VIR SEPA DUPON', -100000, 'bnp-pro'), op('b', '2026-01-12', 'VIR SEPA RECU', 100000, 'ce-pro')];
  const r = rapprocher(ops, []);
  assert.equal(r.get('a').raison, 'Virement interne'); assert.equal(r.get('b').raison, 'Virement interne');
  assert.equal(cleLibelle('PRLV SEPA ORANGE SA 4521887'), 'ORANGE');
  assert.equal(dateAchat({ libelle: 'CB X FACT 301225', date: '2026-01-02' }), '2025-12-30');
});

test('rappels : décades, délai de 5 jours, report', () => {
  assert.deepEqual(periodes('decade', '2026-02-01', '2026-03-01').map((p) => p.fin), ['2026-02-10', '2026-02-20', '2026-02-28']);
  const ce = { id: 'ce-pro', rythme: 'decade' };
  const q = (jour, plus = {}) => relevesADemander({ comptes: [ce], releves: [], debutSuivi: '2026-01-01', aujourdhui: jour, ...plus });
  assert.equal(q('2026-01-14').length, 0);
  assert.equal(q('2026-01-15')[0].periodes.length, 1);
  assert.equal(q('2026-01-15', { reports: { 'ce-pro': '2026-01-17' } }).length, 0);
  assert.equal(q('2026-01-17', { reports: { 'ce-pro': '2026-01-17' } }).length, 1);
  assert.equal(q('2026-01-15', { releves: [{ compte: 'ce-pro', format: 'pdf', fin: '2026-01-09' }] }).length, 0);
  assert.equal(nomPeriode({ debut: '2026-01-01', fin: '2026-01-10' }), 'du 1er au 10 janvier 2026');
  assert.equal(nomPeriode({ debut: '2026-01-01', fin: '2026-01-31' }), 'janvier 2026');
});

test('continuité des soldes', () => {
  const r = (fin, soldeDebut, soldeFin) => ({ format: 'pdf', fin, soldeDebut, soldeFin });
  assert.equal(trousDeSolde([r('2026-01-20', 200, 300), r('2026-01-10', 100, 200)]).length, 0);
  assert.equal(trousDeSolde([r('2026-01-10', 100, 200), r('2026-01-31', 300, 400)])[0].ecart, 100);
});

const releve = (id, format, operations, plus = {}) => ({ id, t: id, type: 'releve', compte: 'ce-pro', releve: { id, format, operations, ...plus } });
const L = (date, libelle, montant) => ({ date, libelle, montant });

test('journal : recouvrements sans doublon ni perte', () => {
  const e = rejouer([
    releve('1', 'csv', [L('2026-01-05', 'CB CAFE', -300), L('2026-01-05', 'CB CAFE', -300)]),
    releve('2', 'csv', [L('2026-01-05', 'CB CAFE', -300), L('2026-01-05', 'CB CAFE', -300), L('2026-01-05', 'CB CAFE', -300), L('2026-01-06', 'X', -1)]),
  ]);
  assert.equal(e.operations.length, 4);
  // Deux relevés PDF successifs : deux lignes identiques sont bien deux dépenses.
  const p = rejouer([releve('1', 'pdf', [L('2026-01-10', 'CB CAFE', -300)]), releve('2', 'pdf', [L('2026-01-10', 'CB CAFE', -300)])]);
  assert.equal(p.operations.length, 2);
  // Le même mois en CSV puis en PDF, avec un jour de décalage.
  const m = rejouer([releve('1', 'csv', [L('2026-01-05', 'ORANGE', -4000)]), releve('2', 'pdf', [L('2026-01-06', 'PRLV ORANGE', -4000)])]);
  assert.equal(m.operations.length, 1);
});

test('journal : ordre et doublons d’événements, décisions, annulation', () => {
  const evs = [releve('1', 'csv', [L('2026-01-05', 'CB CAFE', -300)]), { id: '3', t: '3', type: 'decision', op: 'ce-pro|2026-01-05|-300|1', choix: 'perdu' }];
  assert.equal(trier([...evs, ...evs]).length, 2);
  assert.equal(rejouer(evs.reverse()).decisions['ce-pro|2026-01-05|-300|1'].choix, 'perdu');
  assert.equal(rejouer([...evs, { id: '4', t: '4', type: 'decision', op: 'ce-pro|2026-01-05|-300|1', choix: 'annuler' }]).decisions['ce-pro|2026-01-05|-300|1'].choix, undefined);
});

test('fichier d’aide : dit où chercher, sans rien révéler', () => {
  const a = anonymiser([page(
    [80, ['Date', 40], ['Opérations', 90], ['Débit', 450, 1], ['Crédit', 540, 1]],
    [100, ['SOLDE PRECEDENT AU 31/12/25', 90], ['1 000,00', 540, 1]],
    [115, ['02/01', 40], ['CB DUPONT', 90], ['84,37', 540, 1]],
    [130, ['NOUVEAU SOLDE CREDITEUR AU 10/01/26', 90], ['915,63', 540, 1]])]);
  assert.match(a, /Relevé 1 : 1 opérations/); assert.match(a, /double de l'opération 1/); assert.match(a, /^opération /m);
  assert.ok(!/DUPONT|84|915|1 000/.test(a.replace(/\[\d+-\d+\]/g, '')));
});

// Mise en page de la Caisse d'Épargne Pro, d'après un fichier d'aide ; tout le contenu est inventé.
const pageCe = (faux = 0) => [page(
  [100, ['COMPTE COURANT PROFESSIONNEL', 44], ['N° 11111 22222 08123456789 41 Solde au 10/01/2026', 242], ['- 1 040,00', 553, 1]],
  [110, ['IBAN : FR76 1111 1222 2208 1234 5678 941', 58]],
  [120, ['COMPTE EXCEDENT PROFESSIONNEL', 44], ['N° 11111 22222 08987654321 77 Solde au 10/01/2026', 242], ['+ 2 000,00', 553, 1]],
  [130, ['IBAN : FR76 1111 1222 2208 9876 5432 177', 58]],
  [150, ['TOTAL DES OPERATIONS EN DEBIT', 43], ['- 1 540,00', 552, 1]],
  [180, ['COMPTE COURANT N° 08123456789 41 - DOCTEUR ESSAI', 43]],
  [190, ['DATE', 66], ['DATE DE', 121], ['MONTANT', 552, 1]],
  [210, ['SOLDE DEBITEUR AU 31/12/2025', 45], ['- 1 000,00', 550, 1]],
  [225, ['02/01/2026', 56], ['02/01/2026', 120], ['VIR SEPA CPAM', 184], ['+ 1 500,00', 550, 1]]),
page(
  [80, ['DATE', 66], ['DATE DE', 121], ['MONTANT', 552, 1]],
  [90, ["D'OPERATION", 49], ['VALEUR', 122], ['DETAIL DES OPERATIONS COMPTE COURANT N° 08123456789 41', 184], ['EN EUR', 552, 1]],
  [110, ['05/01/2026', 56], ['05/01/2026', 120], ['ACHATS DIFFERES carte N° 1234567', 184], ['- 140,00', 550, 1]],
  [120, ['AU 31/12/25', 184]],
  [135, ['12/12/2025', 56], ['CB LIBRAIRIE', 184], ['100,00 EUR', 460, 1]],
  [147, ['20/12/2025', 56], ['CB PAPETERIE', 184], [`${40 + faux},00 EUR`, 460, 1]],
  [165, ['06/01/2026', 56], ['06/01/2026', 120], ['PRLV LOYER', 184], ['- 1 400,00', 550, 1]]),
page(
  [80, ['DATE', 66], ['DATE DE', 121], ['MONTANT', 552, 1]],
  [90, ["D'OPERATION", 49], ['VALEUR', 122], ['DETAIL DES OPERATIONS COMPTE COURANT N° 08123456789 41', 184], ['EN EUR', 552, 1]],
  [100, ['-Réf. du mandat: XX99', 184]],
  [120, ['SOLDE DEBITEUR AU 10/01/2026', 46], ['- 1 040,00', 550, 1]],
  [140, ['Autorisation de découvert au 10/01/2026 : 1 500,00 EUR.', 43]],
  [180, ['COMPTE COURANT N° 08987654321 77 - COMPTE EXCEDENT PROFESSIONNEL', 43]],
  [190, ['DATE', 66], ['DATE DE', 121], ['MONTANT', 552, 1]],
  [210, ['SOLDE CREDITEUR AU 31/12/2025', 45], ['+ 3 000,00', 550, 1]],
  [225, ['07/01/2026', 56], ['07/01/2026', 120], ['VIR SEPA VERS COMPTE', 184], ['- 1 000,00', 550, 1]],
  [245, ['SOLDE CREDITEUR AU 10/01/2026', 46], ['+ 2 000,00', 550, 1]])];

test('PDF Caisse d’Épargne : deux comptes dans un fichier, achats de la carte dépliés', () => {
  const l = lirePdf(pageCe());
  assert.deepEqual(l.map((r) => [r.numero, r.debut, r.fin, r.controle]), [['8123456789', '2025-12-31', '2026-01-10', 'ok'], ['8987654321', '2025-12-31', '2026-01-10', 'ok']]);
  assert.equal(l[1].intitule, 'COMPTE EXCEDENT PROFESSIONNEL');
  assert.deepEqual(l[0].operations.map((o) => [o.date, o.dateAchat, o.libelle, o.montant]), [
    ['2026-01-02', undefined, 'VIR SEPA CPAM', 150000], ['2026-01-05', '2025-12-12', 'CB LIBRAIRIE', -10000], ['2026-01-05', '2025-12-20', 'CB PAPETERIE', -4000], ['2026-01-06', undefined, 'PRLV LOYER', -140000]]);
});

test('PDF Caisse d’Épargne : le total de la carte est gardé quand son détail est incomplet', () => {
  const [r] = lirePdf(pageCe(1));
  assert.equal(r.controle, 'ok');
  assert.deepEqual(r.operations.map((o) => o.montant), [150000, -10000, -4100, 100, -140000]);
  assert.match(r.operations[3].libelle, /reste sans détail/);
  // Détail beaucoup trop loin du débit : il n'est pas retenu.
  assert.deepEqual(lirePdf(pageCe(300))[0].operations.map((o) => o.montant), [150000, -14000, -140000]);
  // Remboursement de 30,00 écrit sans signe : 100 + 70 - 30 = 140.
  const avoir = pageCe(30).map((p) => p.flatMap((s) => (s.str === '70,00 EUR' ? [s, { ...s, str: '30,00 EUR', y: s.y + 9 }, { ...s, str: '21/12/2025', x: 56, y: s.y + 9, w: 45 }, { ...s, str: 'CB AVOIR', x: 184, y: s.y + 9, w: 36 }] : [s])));
  assert.deepEqual(lirePdf(avoir)[0].operations.map((o) => o.montant), [150000, -10000, -7000, 3000, -140000]);
});

test('un export ne recompte pas un débit de carte déjà déplié', () => {
  const [pdf] = lirePdf(pageCe()), [csv] = lireCsv('Date;Libellé;Débit;Crédit\n05/01/2026;ACHATS DIFFERES CARTE;-140,00;\n09/01/2026;PRLV EAU;-12,00;\n');
  const e = rejouer([{ id: '1', t: '1', type: 'releve', compte: 'ce-pro', releve: { ...pdf, id: 'a' } }, { id: '2', t: '2', type: 'releve', compte: 'ce-pro', releve: { ...csv, id: 'b' } }]);
  assert.equal(e.operations.length, 5); assert.equal(e.operations.at(-1).libelle, 'PRLV EAU');
});

test('virements vers soi-même : jamais réclamés, le nom est reconnu tout seul', () => {
  const soi = [1, 2, 3].flatMap((i) => [op(`r${i}`, `2026-0${i}-05`, 'VIR INST M CAMILLE DUPONT', 1000 + i), op(`e${i}`, `2026-0${i}-20`, 'VIR SEPA DOCTEUR CAMILLE DUP RESERVE', -5000 - i)]);
  const autres = [op('joint', '2026-02-01', 'VIR SEPA M OU MME CAMILLE DUPON', -2000), op('tiers', '2026-02-02', 'VIR SEPA MME ALIX MARTIN', -99550), op('frere', '2026-02-03', 'VIR SEPA M PAUL DUPONT', -300), op('cb', '2026-02-04', 'CB CAMILLE DUPONT COIFFURE', -30)];
  const s = rapprocher([...soi, ...autres], []);
  assert.deepEqual(['r1', 'e1', 'joint'].map((i) => s.get(i).statut), ['aucun', 'aucun', 'aucun']);
  assert.deepEqual(['tiers', 'frere', 'cb'].map((i) => s.get(i).statut), ['manquant', 'manquant', 'manquant']);
  // Une demande explicite de votre part l'emporte.
  assert.equal(rapprocher([...soi, ...autres], [], { decisions: { e1: { choix: 'attendue' } } }).get('e1').statut, 'manquant');
  // Pas assez de virements pour être sûr : la question reste posée.
  assert.equal(rapprocher(soi.slice(0, 4), []).get('e1').statut, 'manquant');
  // Un virement vu des deux côtés, entre deux comptes suivis, suffit.
  const paire = [op('a', '2026-01-05', 'VIR SEPA M CAMILLE DUPONT', -700), op('b', '2026-01-06', 'VIR SEPA M CAMILLE DUPONT', 700, 'bnp-pro')];
  assert.equal(rapprocher([...paire, soi[1]], []).get('e1').statut, 'aucun');
});

test('frais, loyer de la SCI et placement : pas de facture attendue', () => {
  const s = rapprocher(['FRAIS RMP PRO DECADAIRE', 'COTISATION FORFAIT PRO', 'VIR SEPA SCI LES PINS', 'PRLV SPIRICA', 'PRLV GIE PREVOYANCE ESSAI'].map((l, i) => op(`o${i}`, '2026-01-05', l, -1000 - i)), []);
  assert.deepEqual([...s.values()].map((x) => x.statut), ['aucun', 'aucun', 'aucun', 'aucun', 'manquant']);
});

test('fournisseur : du dossier, sinon du nom du fichier, jamais « A Mensuelles »', () => {
  const f = (relatif) => fournisseurDe({ relatif, nom: relatif.split('/').pop() });
  assert.equal(f('Pro/2026/EDF/7 eDF_Facture.pdf'), 'EDF');
  assert.equal(f('Pro/2026/A Mensuelles/03 Mars/Pneu Express 14 02 26.pdf'), 'Pneu Express');
  assert.equal(f('Pro/2026/A Mensuelles/03 Mars/CB Apicrypt.pdf'), 'Apicrypt');
  assert.equal(f('Pro/2026/A Mensuelles/11 Novembre/TicketCb_ 2.pdf'), null);
  assert.equal(f('Pro/2026/A Mensuelles/03 Mars/Justificatif achat.pdf'), null);
  assert.equal(f('Pro/2026/A Mensuelles/11 Novembre/0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d.pdf'), null);
  assert.equal(f('Pro/2026/Facturettes/Pro Facturettes 2026-12-08 Ticket CB CB Carburant Station Azur 50,00 EUR.pdf'), 'Station Azur');
});

test('fournisseur d’une opération, même quand la banque écrit un autre nom', () => {
  const ops = [op('a', '2026-01-27', 'PRLV Imagine Editions SAS', -20000), op('b', '2026-02-27', 'PRLV Imagine Editions SAS', -20000), op('c', '2026-02-28', 'PRLV ORANGE SA-ORANGE', -4500), op('d', '2026-02-28', 'VIR SEPA CPAM', 4500), op('e', '2026-02-28', 'CB INCONNU', -100)];
  const docs = [{ id: 'h', fournisseur: 'HelloDoc' }, { id: 'o', fournisseur: 'Orange' }];
  const r = fournisseursDesOperations(ops, new Map([['a', { statut: 'justifie', doc: 'h' }], ['b', { statut: 'manquant' }]]), docs);
  assert.deepEqual([...r], [['a', 'HelloDoc'], ['b', 'HelloDoc'], ['c', 'Orange']]);
});

test('relevés mois par mois : reçu, manquant, trop tôt, ou aucun', () => {
  const ce = { id: 'ce-pro', rythme: 'decade' }, r = (fin) => ({ compte: 'ce-pro', format: 'pdf', fin });
  const m = relevesParMois({ compte: ce, releves: [r('2026-01-10'), r('2026-01-31'), r('2025-12-31'), { ...r('2026-01-20'), compte: 'bnp-pro' }], debutSuivi: '2026-01-01', aujourdhui: '2026-02-12', recus: {} });
  assert.deepEqual(m.map((x) => [x.mois, x.cases.map((c) => c.etat)]), [['2026-02', ['attendu']], ['2026-01', ['recu', 'manquant', 'recu']], ['2025-12', ['recu']]]);
  assert.equal(relevesParMois({ compte: ce, releves: [], debutSuivi: '2026-01-01', aujourdhui: '2026-01-31', recus: { 'ce-pro|2026-01-10': true } })[0].cases[0].etat, 'aucun');
  assert.deepEqual(relevesParMois({ compte: { id: 'x', rythme: 'aucun' }, releves: [], debutSuivi: '2026-01-01', aujourdhui: '2026-02-12' }), []);
});

test('classement : nouveaux noms, doutes, facturettes et dépôts', () => {
  const d = (id, relatif, date, fournisseur, montant, plus = {}) => ({ id, relatif, date, fournisseur, total: montant && { montant, sur: false }, copies: [], ...plus });
  const docs = [
    d('edf', 'Pro/2026/EDF/1 eDF_Facture.pdf', '2026-01-10', 'EDF', 15000),
    d('edf2', 'Pro/2026/EDF/copie autre.pdf', '2026-01-10', 'EDF', 15000),
    d('doute', 'Pro\\2026\\Free\\facture (1).pdf', '2026-01-02', 'Free', 1999),
    d('sansdate', 'Pro/2026/Free/facture (2).pdf', null, 'Free', 1999),
    d('bon', 'Pro/2026/Orange/2026-01-13 Orange 45,00 EUR.pdf', '2026-01-13', 'Orange', 4500),
    d('cafe', 'Pro/2026/Facturettes/Pro 2026-08-13 Facture et ticket CB Sans contact Restaurant Café du Marché 48,60 EUR.pdf', '2026-08-13', 'Café du Marché', 4860, { total: { montant: 4860, sur: true } }),
    d('bv', 'Pro/2026/Facturettes/Pro 2026-03-13 Facture CB Autre Bureau Vallée Centre 12,00 EUR.pdf', '2026-03-13', 'Bureau Vallée Centre', 1200, { total: { montant: 1200, sur: true } }),
    d('deja', 'Pro/2026/Facturettes/y.pdf', '2026-03-13', 'X', 1200, { copies: ['Pro/2026/A Mensuelles/3 Mars/2026-03-13 X 12,00 EUR.pdf'] }),
    d('depot', 'Pro/2026/Facturettes/Espèces Pro 2026-11-18 Dépôt Caisse dEpargne 430,00 EUR.pdf', '2026-11-18', null, 43000, { total: { montant: 43000, sur: true } }),
    d('depot2', 'Pro/2026/Espèces/Espèces Pro 2026-10-15 Dépôt Caisse dEpargne 60,00 EUR.pdf', '2026-10-15', 'Caisse dEpargne', 6000),
    d('secu', 'Pro/2026/Relevés Sécu/x.pdf', '2026-01-10', null, 100),
    d('avant', 'Pro/2025/EDF/x.pdf', '2025-01-10', 'EDF', 100),
  ];
  const dossiers = ['Pro', 'Pro/2026', 'Pro/2026/EDF', 'Pro/2026/Free', 'Pro/2026/Espèces', 'Pro/2026/Bureau Vallée', 'Pro/2026/Facturettes', 'Pro/2026/A Mensuelles', 'Pro/2026/A Mensuelles/8 Aout'];
  const l = proposerClassement({ docs, annee: 2026, dossiers, confirmes: new Set(['edf', 'edf2']) }), p = Object.fromEntries(l.map((x) => [x.id, x]));
  assert.deepEqual(Object.keys(p).sort(), ['bv', 'cafe', 'depot', 'doute', 'edf', 'edf2', 'sansdate']);
  assert.equal(p.edf.vers, 'Pro/2026/EDF/2026-01-10 EDF 150,00 EUR.pdf'); assert.equal(p.edf.sur, true); assert.equal(p.edf.garder, false);
  assert.equal(p.edf2.vers, 'Pro/2026/EDF/2026-01-10 EDF 150,00 EUR (2).pdf');
  assert.equal(p.doute.sur, false); assert.equal(p.doute.doute, 'Montant à confirmer'); assert.equal(p.doute.de, 'Pro/2026/Free/facture (1).pdf');
  assert.equal(p.sansdate.vers, null); assert.equal(p.sansdate.doute, 'Date illisible');
  assert.equal(p.cafe.vers, 'Pro/2026/A Mensuelles/8 Aout/2026-08-13 Café du Marché 48,60 EUR.pdf'); assert.equal(p.cafe.garder, true);
  assert.equal(p.bv.vers, 'Pro/2026/Bureau Vallée/2026-03-13 Bureau Vallée Centre 12,00 EUR.pdf');
  assert.equal(p.depot.vers, 'Pro/2026/Espèces/2026-11-18 Dépôt espèces Caisse dEpargne 430,00 EUR.pdf');
  const c = proposerClassement({ docs, annee: 2026, dossiers, corrections: { sansdate: { date: '2026-02-02', fournisseur: 'Free', montant: 1999 } } }).find((x) => x.id === 'sansdate');
  assert.equal(c.sur, true); assert.equal(c.vers, 'Pro/2026/Free/2026-02-02 Free 19,99 EUR.pdf');
  assert.ok(bienNomme(nomDeFichier({ date: '2026-01-10', fournisseur: 'A/B : C?', montant: 123456 })));
});

test('une facture classée se relit d’après son nom', () => {
  const nom = '2026-01-10 Café du Marché 48,60 EUR (2).pdf', f = analyserFacture({ relatif: `Pro/2026/A Mensuelles/1 Janvier/${nom}`, nom }, 'scan du 12/03/2020 TOTAL 99,00');
  assert.deepEqual([f.date, f.fournisseur, f.total], ['2026-01-10', 'Café du Marché', { montant: 4860, sur: true }]);
});

test('mode de paiement d’après le libellé, y compris les achats de carte dépliés', () => {
  const m = (libelle, montant = -1000, plus = {}) => modePaiement({ libelle, montant, ...plus });
  assert.deepEqual([m('CB LIBRAIRIE FACT 301225'), m('BOULANGERIE DU PORT', -500, { debitCarte: -9000 }), m('PRLV SEPA ORANGE SA'), m('VIR SEPA CPAM DU NORD', 100), m('CHEQUE 0000123'), m('RETRAIT CB GAB LILLE'), m('REMISE CB', 42000), m('COTIS CARTE PRO'), m('PRLV SEPA COTISATION CARMF'), m('VERSEMENT ESPECES GAB', 100), m('DIVERS')],
    ['carte', 'carte', 'prelevement', 'virement', 'cheque', 'especes', 'encaissement', 'frais', 'prelevement', 'especes', 'autre']);
});

test('ticket d’un achat à débit différé : rapproché au jour de l’achat, même sans nom reconnu', () => {
  const o = { id: 'a', compte: 'ce-pro', libelle: 'SNACK DU PORT', date: '2026-04-05', dateAchat: '2026-03-13', montant: -1250, debitCarte: -90000 };
  const d = { id: 't', fournisseur: 'Restaurant Mario', date: '2026-03-13', total: { montant: 1250, sur: true }, montants: [1250], copies: [], entete: '' };
  assert.equal(rapprocher([o], [d]).get('a').statut, 'justifie');
  assert.equal(jourOperation(o), '2026-03-13'); assert.equal(jourOperation({ ...o, debitCarte: undefined }), '2026-04-05');
});

test('dépôt d’espèces : rapproché de son bordereau, réclamé sinon', () => {
  const b = { id: 'b', depot: true, date: '2026-11-18', total: { montant: 43000, sur: true }, montants: [43000], copies: [], entete: '' };
  const ops = [op('v', '2026-11-24', 'VERSEMENT ESPECES GAB', 43000), op('w', '2026-12-24', 'VERSEMENT ESPECES GAB', 10000), op('a', '2026-11-22', 'CB ACHAT', -43000), op('r', '2026-11-22', 'VIR SEPA CPAM', 43000)];
  const s = rapprocher(ops, [b]);
  assert.deepEqual(['v', 'w', 'a', 'r'].map((i) => s.get(i).statut), ['justifie', 'manquant', 'manquant', 'aucun']);
});

test('journal : un classement, son annulation et l’effacement des originaux', () => {
  const a = [{ de: 'a', vers: 'A', original: 'a' }, { de: 'b', vers: 'B', original: 'b' }];
  const e = rejouer([{ id: '1', t: '1', type: 'classement', lot: 'x', annee: '2026', actions: a.slice(0, 1) }, { id: '2', t: '2', type: 'classement', lot: 'x', annee: '2026', actions: a.slice(1) }, { id: '3', t: '3', type: 'classement-suite', lot: 'x', etat: 'efface', vers: ['B'] }]);
  assert.equal(e.classements.length, 1); assert.deepEqual(e.classements[0].actions.map((x) => x.etat), [undefined, 'efface']);
});

test('rapprochement d’une année entière en moins d’une seconde', () => {
  const ops = Array.from({ length: 900 }, (_, i) => ({ id: `o${i}`, compte: 'ce-pro', date: `2026-${String(1 + (i % 12)).padStart(2, '0')}-10`, libelle: `CB MAGASIN${i % 90} FOURNITURES ${i}`, montant: -(1000 + ((i * 37) % 30000)) }));
  const docs = Array.from({ length: 1400 }, (_, i) => ({ id: `d${i}`, nom: `${i}.pdf`, fournisseur: `Magasin${i % 90}`, entete: 'FACTURE '.repeat(200), date: `2026-${String(1 + (i % 12)).padStart(2, '0')}-09`, total: { montant: 1000 + ((i * 41) % 30000), sur: true }, montants: [], copies: [] }));
  const t = performance.now(); rapprocher(ops, docs);
  assert.ok(performance.now() - t < 1000, `${Math.round(performance.now() - t)} ms`);
});

test('ticket dont le montant inscrit est faux : la bonne ligne est proposée, jamais validée seule', () => {
  const sur = (id, f, date, m, plus = {}) => doc(id, f, date, m, { total: { montant: m, sur: true }, ...plus });
  // Un chiffre faux, commerce inconnu ; puis montant tout autre, même commerce.
  const r = rapprocher([op('a', '2026-03-12', 'CB LE PHARE', -1250), op('b', '2026-03-14', 'CB GARAGE DUPUIS', -9000)], [sur('1', 'Ticket', '2026-03-12', 7250), sur('2', 'Garage Dupuis', '2026-03-14', 4000)]);
  assert.deepEqual([r.get('a').statut, r.get('a').doc, r.get('b').statut, r.get('b').doc], ['verifier', '1', 'verifier', '2']);
  assert.match(r.get('a').raison, /72,50.*12,50/);
  // Deux possibilités : rien n'est proposé. Refusé par vous : non plus.
  assert.equal(rapprocher([op('a', '2026-03-12', 'CB LE PHARE', -1250), op('b', '2026-03-12', 'CB LE QUAI', -7950)], [sur('1', 'Ticket', '2026-03-12', 7250)]).get('a').statut, 'manquant');
  assert.equal(rapprocher([op('a', '2026-03-12', 'CB LE PHARE', -1250)], [sur('1', 'Ticket', '2026-03-12', 7250)], { decisions: { a: { rejets: ['1'] } } }).get('a').statut, 'manquant');
  for (const [x, y, v] of [[1250, 7250, true], [1250, 12500, true], [1250, 2150, true], [1250, 1520, true], [1250, 7350, false], [1250, 1250, false]]) assert.equal(chiffreMalLu(x, y), v, `${x} ${y}`);
});

test('pourboire : l’addition est rattachée au paiement, avec les deux montants', () => {
  const r = rapprocher([op('a', '2026-03-12', 'CB AUBERGE DU LAC', -3700)], [doc('1', 'Auberge du Lac', '2026-03-12', 3500)]);
  assert.equal(r.get('a').statut, 'verifier'); assert.match(r.get('a').raison, /35,00.*37,00.*Pourboire probable de 2,00/);
  // Le ticket de carte au montant payé, lui, est justifié tout seul.
  assert.equal(rapprocher([op('a', '2026-03-12', 'CB AUBERGE DU LAC', -3700)], [doc('1', 'Auberge du Lac', '2026-03-12', 3700, { total: { montant: 3700, sur: true } })]).get('a').statut, 'justifie');
});

test('pourboire confirmé : gardé au journal, annulé avec la réponse', () => {
  const e = rejouer([{ id: '1', t: '1', type: 'decision', op: 'a', choix: 'piece', doc: '1', pourboire: 200 }, { id: '2', t: '1', type: 'correction', doc: '1', op: 'a', date: '2026-03-12', fournisseur: 'Auberge', montant: 3700 }]);
  assert.equal(e.corrections['1'].montant, 3700);
  assert.match(rapprocher([op('a', '2026-03-12', 'CB AUBERGE', -3700)], [doc('1', 'Auberge', '2026-03-12', 3700)], { decisions: e.decisions }).get('a').raison, /pourboire de 2,00/);
  const f = rejouer([{ id: '3', t: '2', type: 'correction', doc: '1', op: 'a', montant: 3700 }, { id: '4', t: '3', type: 'correction', doc: '1', annule: true }]);
  assert.equal(f.corrections['1'], undefined);
});

test('tickets à contrôler : seulement si des achats plus récents sont déjà sur les relevés', () => {
  const t = (id, date, relatif) => ({ ...doc(id, 'Truc', date, 5000), total: { montant: 5000, sur: true }, relatif, copies: [] });
  const ops = [op('a', '2026-03-20', 'CB MACHIN', -100)], docs = [t('1', '2026-03-02', 'Pro/2026/Facturettes/Pro 2026-03-02 Ticket CB CB x.pdf'), t('2', '2026-03-19', 'Pro/2026/Facturettes/Pro 2026-03-19 Ticket CB CB x.pdf'), t('3', '2026-03-02', 'Pro/2026/Facturettes/Pro 2026-03-02 Ticket CB Espèces x.pdf')];
  assert.deepEqual(ticketsAControler(docs, rapprocher(ops, docs), ops).map((d) => d.id), ['1']);
});

test('classement : un montant démenti par la banque passe à vérifier', () => {
  const d = { id: '1', relatif: 'Pro/2026/Facturettes/x.pdf', copies: [], fournisseur: 'Phare', date: '2026-03-12', total: { montant: 7250, sur: true } };
  const [p] = proposerClassement({ docs: [d], annee: '2026', malLus: new Map([['1', 1250]]) });
  assert.equal(p.sur, false); assert.match(p.doute, /12,50/);
  assert.equal(proposerClassement({ docs: [d], annee: '2026', sansPaiement: new Set(['1']) })[0].sur, false);
  // Écrire seulement le nom du fournisseur ne lève pas le doute sur le montant.
  assert.equal(proposerClassement({ docs: [d], annee: '2026', malLus: new Map([['1', 1250]]), corrections: { 1: { date: d.date, fournisseur: 'Essai', montant: 999, nom: true } } })[0].sur, false);
  assert.equal(proposerClassement({ docs: [d], annee: '2026' })[0].sur, true);
});

test('détail de carte lu après coup : la ligne groupée laisse la place à ses achats, une seule fois', () => {
  const rel = { id: 'r-0', format: 'pdf', fin: '2026-05-09', operations: [{ date: '2026-05-04', libelle: 'PAIEMENTS DIFFERES CARTE', montant: -5000 }] };
  const achats = [{ date: '2026-05-04', dateAchat: '2026-04-08', libelle: 'AUBERGE', montant: -3700, debitCarte: -5000 }, { date: '2026-05-04', dateAchat: '2026-04-12', libelle: 'CAFE', montant: -1300, debitCarte: -5000 }];
  const evs = [{ id: '1', t: '1', type: 'releve', compte: 'ce-pro', releve: rel }, { id: '2', t: '2', type: 'detail-carte', op: 'ce-pro|2026-05-04|-5000|1', achats }, { id: '3', t: '3', type: 'detail-carte', op: 'ce-pro|2026-05-04|-5000|1', achats }];
  const e = rejouer(evs);
  assert.deepEqual(e.operations.map((o) => [o.montant, jourOperation(o)]), [[-3700, '2026-04-08'], [-1300, '2026-04-12']]);
  assert.equal(new Set(e.operations.map((o) => o.id)).size, 2);
});

/** Un relevé BNP inventé, avec la mise en page des vrais : [x gauche, x droite, texte] par ligne. */
function pageBnp({ depart = ['+', '500,00'], fin = '1 377,50', credits = '1 200,00', debits = '322,50' } = {}) {
  const L = (y, ...m) => m.map(([x, x2, str]) => ({ str, x, x2, y, w: x2 - x, h: 8 }));
  const entete = (y) => [...L(y, [49, 73, 'IBAN'], [78, 252, ': FR76 3000 4000 0100 0123 4567 890']), ...L(y + 45, [52, 302, 'période DU 31 JANVIER 2026 AU 28 FÉVRIER 2026'])];
  return [[
    ...L(20, [212, 469, 'RELEVE DE VOTRE COMPTE COURANT EN EURO'], [522, 540, 'P. 1/2']), ...entete(248),
    ...L(406, [51, 159, 'Solde au 31 JANVIER :'], [233, 268, 'Crédit :'], [300, 339, credits], [391, 500, 'Solde au 28 FÉVRIER :']),
    ...L(417, [103, 109, depart[0]], [115, 146, depart[1]], [233, 268, 'Débit :'], [300, 339, debits], [439, 445, '+'], [448, 487, fin]),
    ...L(441, [69, 97, 'DATE'], [166, 301, 'NATURE DES OPERATIONS'], [354, 399, 'DATE DE'], [421, 452, 'DEBIT'], [484, 522, 'CREDIT']),
    ...L(454, [51, 115, 'COMPTABLE'], [356, 397, 'VALEUR']), ...L(469, [119, 207, 'REMISES DE CARTES']),
    ...L(481, [67, 99, '03.02.26'], [120, 314, 'REM. CARTE OU SIMILI DU 0202 A.12345 DE'], [360, 393, '03.02.26'], [492, 531, '1 200,00']),
    ...L(494, [120, 170, '12TERMINAL'], [191, 267, 'R.123.4567890123']),
    ...L(515, [119, 163, 'Sous total...'], [313, 345, '1 200,00']),
  ], [
    ...L(20, [216, 473, 'RELEVE DE VOTRE COMPTE COURANT EN EURO'], [522, 540, 'P. 2/2']), ...entete(176),
    ...L(248, [69, 97, 'DATE'], [354, 399, 'DATE DE']), ...L(254, [166, 301, 'NATURE DES OPERATIONS'], [421, 452, 'DEBIT'], [484, 522, 'CREDIT']), ...L(260, [51, 115, 'COMPTABLE'], [356, 397, 'VALEUR']),
    ...L(275, [67, 99, '10.02.26'], [120, 273, 'VIR SCT INST EMIS /MOTIF VIREMENT'], [360, 393, '10.02.26'], [441, 466, '300,00']),
    ...L(288, [120, 298, 'INTERNE /BEN CAMILLE DUPONT /REFDO']),
    ...L(346, [67, 99, '12.02.26'], [120, 264, '*COMMISSIONS FACTURE CARTES'], [360, 393, '12.02.26'], [445, 466, '22,50']),
    ...L(405, [241, 345, 'TOTAL DES OPERATIONS'], [441, 466, debits], [492, 530, credits]),
    ...L(425, [119, 234, 'Solde créditeur au 28.02.2026'], [492, 530, fin]), ...L(444, [49, 255, '* Opération exonérée de la commission de compte']),
  ]];
}
test('Relevé BNP : période en toutes lettres, soldes dans un cadre, débit et crédit par colonne', () => {
  const rs = lirePdf(pageBnp());
  assert.equal(rs.length, 1);
  const [r] = rs;
  assert.equal(r.controle, 'ok');
  assert.deepEqual([r.debut, r.fin, r.soldeDebut, r.soldeFin], ['2026-01-31', '2026-02-28', 50000, 137750]);
  assert.equal(r.numero, '12345678');
  assert.deepEqual(r.operations.map((o) => [o.date, o.montant]), [['2026-02-03', 120000], ['2026-02-10', -30000], ['2026-02-12', -2250]]);
  assert.match(r.operations[1].libelle, /^VIR SCT INST EMIS \/MOTIF VIREMENT INTERNE \/BEN CAMILLE DUPONT/);
  assert.equal(modePaiement(r.operations[0]), 'encaissement');
  assert.equal(modePaiement(r.operations[2]), 'frais');
});
test('Relevé BNP : départ à découvert, et départ sans signe', () => {
  assert.equal(lirePdf(pageBnp({ depart: ['-', '100,00'], fin: '777,50' }))[0].controle, 'ok');
  assert.equal(lirePdf(pageBnp({ depart: ['', '500,00'] }))[0].controle, 'ok');
  assert.equal(lirePdf(pageBnp({ fin: '1 377,40' }))[0].controle, 'ecart');
});

test('ticket de carte : reconnu à son texte ou à son nom, votre réponse l’emporte', () => {
  const slip = 'CARTE BANCAIRE A0000000421010 CB DOMAINE 59 LE 12/03/26 MONTANT 84,00 EUR DEBIT TICKET CLIENT A CONSERVER';
  assert.equal(estTicketDeCarte({ entete: slip }), true);
  assert.equal(estTicketDeCarte({ entete: `FACTURE N 12 TVA 20 ${slip}` }), false);
  assert.equal(estTicketDeCarte({ entete: 'NOTE 84,00 PAYE PAR CARTE BANCAIRE' }), false);
  assert.equal(estTicketDeCarte({ noms: ['Pro 2026-03-12 Ticket CB CB Autre x.pdf'] }), true);
  assert.equal(estTicketDeCarte({ noms: ['Pro 2026-03-12 Facture et ticket CB CB x.pdf'], entete: slip }), false);
  assert.equal(estTicketDeCarte({ noms: ['Pro 2026-03-12 Ticket CB Espèces x.pdf'] }), false);
  assert.equal(estTicketDeCarte({ entete: slip, nature: 'facture' }), false);
  assert.equal(estTicketDeCarte({ nature: 'ticket' }), true);
});

test('ticket de carte et facture : ils se rejoignent, la facture passe devant', () => {
  const a = op('a', '2026-03-13', 'CB DOMAINE', -8400), t = { ...doc('t', 'Domaine', '2026-03-13', 8400), total: { montant: 8400, sur: true }, ticketCarte: true }, f = doc('f', 'Domaine', '2026-03-11', 8400);
  let s = rapprocher([a], [t]).get('a');
  assert.deepEqual([s.statut, s.doc, s.ticketSeul], ['justifie', 't', true]);
  for (const docs of [[t, f], [f, t]]) {
    s = rapprocher([a], docs).get('a');
    assert.deepEqual([s.statut, s.doc, s.ticket, s.ticketSeul], ['justifie', 'f', 't', undefined]);
  }
  // Ticket confirmé par vous : la facture sûre passe devant, une facture douteuse non.
  const decisions = { a: { choix: 'piece', doc: 't', rejets: [] } };
  s = rapprocher([a], [t, f], { decisions }).get('a');
  assert.deepEqual([s.doc, s.ticket, s.parVous], ['f', 't', true]);
  assert.equal(rapprocher([a], [t, doc('x', 'Inconnu', '2026-03-11', 8400)], { decisions }).get('a').doc, 't');
  assert.equal(rapprocher([a], [t, f], { decisions: { a: { ...decisions.a, rejets: ['f'] } } }).get('a').doc, 't');
  assert.equal(rapprocher([a], [{ ...t, ticketSuffit: true }]).get('a').ticketSeul, undefined);
  // Pourboire confirmé : la facture dit l'addition, le ticket ce qui a été payé.
  s = rapprocher([a], [t, doc('n', 'Domaine', '2026-03-13', 8200)], { decisions: { a: { ...decisions.a, pourboire: 200 } } }).get('a');
  assert.deepEqual([s.statut, s.doc, s.ticket], ['justifie', 'n', 't']); assert.match(s.raison, /pourboire de 2,00/);
  // Deux pièces de même nature ne se rejoignent pas, et deux achats égaux gardent chacun les leurs.
  assert.equal(rapprocher([a], [f, doc('g', 'Domaine', '2026-03-12', 8400)]).get('a').ticket, undefined);
  const b = op('b', '2026-03-16', 'CB DOMAINE', -8400), r = rapprocher([a, b], [t, f, { ...t, id: 'u', date: '2026-03-16' }]);
  assert.deepEqual([r.get('a').doc, r.get('a').ticket, r.get('b').doc, r.get('b').ticketSeul], ['f', 't', 'u', true]);
});

test('facture réclamée tant qu’on n’a que le ticket de carte, même avant le relevé', () => {
  const a = op('a', '2026-03-13', 'CB DOMAINE', -8400), t = { ...doc('t', 'Domaine', '2026-03-13', 8400), total: { montant: 8400, sur: true }, ticketCarte: true }, f = doc('f', 'Domaine', '2026-03-11', 8400);
  const ids = (ops, docs, natures) => ticketsSansFacture(docs, rapprocher(ops, docs), natures).map((d) => d.id);
  assert.deepEqual(ids([a], [t]), ['t']);
  assert.deepEqual(ids([a], [t, f]), []);
  assert.deepEqual(ids([], [t]), []);
  assert.deepEqual(ids([], [t], { t: 'ticket' }), ['t']);
  assert.deepEqual(ids([], [t, f], { t: 'ticket' }), []);
});

test('ticket CB et facture aux noms différents : proposés ensemble, reliés, puis séparés', () => {
  const t = { ...doc('t', 'AppliCrypt', '2026-03-13', 8400), relatif: 'Pro/2026/Divers/CB AppliCrypt.pdf', copies: [], ticketCarte: true }, f = { ...doc('f', null, '2026-03-11', 8400), relatif: 'Pro/2026/Divers/Fact AppliSem.pdf', copies: [] };
  const liste = (docs, corrections) => proposerClassement({ docs, annee: '2026', corrections });
  const paires = (docs, refus) => pairesPossibles({ docs, propositions: liste(docs), refus }).map((p) => [p.ticket.id, p.facture.id, p.fournisseur]);
  assert.deepEqual(paires([t, f]), [['t', 'f', 'AppliCrypt']]);
  assert.deepEqual(paires([t, f], { 't|f': true }), []);
  assert.deepEqual(paires([t, { ...f, date: '2026-05-11' }]), []);
  assert.deepEqual(paires([t, { ...f, total: { montant: 8300 } }]), []);
  assert.deepEqual(paires([{ ...t, factureLiee: 'f' }, f]), []);
  // Reliées : même dossier, noms distincts, et la facture passe devant sur la dépense, même avec une date lointaine.
  const l = { ...t, factureLiee: 'f', relatif: 'Pro/2026/AppliCrypt/CB AppliCrypt.pdf' }, c = (date) => ({ date, fournisseur: 'AppliCrypt', montant: 8400 });
  assert.deepEqual(liste([l, f], { t: c('2026-03-13'), f: c('2026-03-11') }).map((p) => p.vers).sort(), ['Pro/2026/AppliCrypt/2026-03-11 AppliCrypt 84,00 EUR.pdf', 'Pro/2026/AppliCrypt/2026-03-13 AppliCrypt 84,00 EUR ticket CB.pdf']);
  assert.ok(bienNomme('2026-03-13 AppliCrypt 84,00 EUR ticket CB.pdf'));
  const a = op('a', '2026-03-13', 'CB APPLICRYPT', -8400);
  let s = rapprocher([a], [l, { ...f, date: '2026-01-02' }]).get('a');
  assert.deepEqual([s.doc, s.ticket], ['f', 't']);
  assert.equal(s.ticketSeul, undefined);
  // Réunies par le programme, puis séparées par vous.
  const g = { ...f, fournisseur: 'AppliCrypt' };
  assert.equal(rapprocher([a], [t, g]).get('a').ticket, 't');
  assert.equal(rapprocher([a], [t, g], { refus: { 't|f': true } }).get('a').ticket, undefined);
  const e = rejouer([{ id: '1', t: '1', type: 'lien', ticket: 't', facture: 'f', reponse: true }, { id: '2', t: '2', type: 'lien', ticket: 't', facture: 'f', reponse: false }]);
  assert.deepEqual([e.liens, e.refus], [{}, { 't|f': true }]);
});

test('ticket de carte : les noms donnés à la main comptent', () => {
  assert.equal(estTicketDeCarte({ noms: ['Pro/2026/Divers/CB AppliCrypt.pdf'], entete: 'TVA 20' }), true);
  assert.equal(estTicketDeCarte({ noms: ['Pro/2026/Divers/Fact AppliSem.pdf'], entete: 'CARTE BANCAIRE DEBIT VISA' }), false);
  assert.equal(estTicketDeCarte({ noms: ['Pro/2026/Divers/CBD Shop.pdf'] }), false);
  assert.equal(estTicketDeCarte({ noms: ['2026-03-13 AppliCrypt 84,00 EUR ticket CB.pdf'] }), true);
});

test('deux comptes dans un fichier : le rang pris par un autre compte ne cache pas un relevé', () => {
  const e = { releves: [{ id: 'f-1', compte: 'ce-pro', fin: '2026-03-31' }] };
  assert.equal(idReleve(e, 'f-1', 'ce-pro', { fin: '2026-03-31' }), null);
  assert.equal(idReleve(e, 'f-1', 'excedent-pro', { fin: '2026-03-31' }), 'f-1-excedent-pro');
  e.releves.push({ id: 'f-1-excedent-pro', compte: 'excedent-pro', fin: '2026-03-31' });
  assert.equal(idReleve(e, 'f-1', 'excedent-pro', { fin: '2026-03-31' }), null);
  assert.equal(idReleve(e, 'g-0', 'ce-pro', { fin: '2026-04-10' }), 'g-0');
});

const texteEcheancier = `ASSURANCE ESSAI Vie
Calendrier des prélèvements
Paris, le 08 novembre 2026
Date de prélèvement Montant prélevé TTC
05/11/2026 60,10 €
05/12/2026 55,20 €
05/01/2027 55,20 €
05/02/2027 55,20 €`;
const lireEcheancier = () => ({ id: 'e', ...analyserFacture({ relatif: 'Pro/2026/Assurance Essai/a.pdf', nom: 'a.pdf' }, texteEcheancier) });

test('échéancier : chaque prélèvement de la page est lu et justifié, à son montant', () => {
  const d = lireEcheancier();
  assert.deepEqual(d.echeances.map((x) => [x.date, x.montant]), [['2026-11-05', 6010], ['2026-12-05', 5520], ['2027-01-05', 5520], ['2027-02-05', 5520]]);
  const ops = [op('n', '2026-11-05', 'PRLV SEPA ASSURANCE ESSAI', -6010), op('d', '2026-12-07', 'PRLV SEPA ASSURANCE ESSAI', -5520), op('o', '2026-10-05', 'PRLV SEPA ASSURANCE ESSAI', -6010),
    op('x', '2026-12-07', 'PRLV SEPA ASSURANCE ESSAI', -5520), op('a', '2026-12-07', 'PRLV SEPA ASSURANCE ESSAI', -7000)];
  const s = rapprocher(ops, [d]);
  assert.deepEqual(ops.map((o) => s.get(o.id).statut), ['justifie', 'justifie', 'manquant', 'manquant', 'manquant']);
  assert.match(s.get('d').raison, /5 décembre 2026/);
  assert.equal(echeanceDe(ops[1], d).montant, 5520);
});

test('échéancier : une réponse déjà donnée sur un mois laisse la page aux autres, et un refus est respecté', () => {
  const d = lireEcheancier(), ops = [op('n', '2026-11-05', 'PRLV SEPA ASSURANCE ESSAI', -6010), op('d', '2026-12-07', 'PRLV SEPA ASSURANCE ESSAI', -5520), op('x', '2026-12-07', 'PRLV SEPA ASSURANCE ESSAI', -5520)];
  const s = rapprocher(ops, [d], { decisions: { d: { choix: 'piece', doc: 'e' } } });
  assert.deepEqual(['n', 'd', 'x'].map((i) => s.get(i).statut), ['justifie', 'justifie', 'manquant']);
  assert.equal(rapprocher(ops.slice(0, 1), [d], { decisions: { n: { rejets: ['e'] } } }).get('n').statut, 'manquant');
});

test('échéancier : la facture du mois passe devant, et une facture ordinaire n’en est pas un', () => {
  const d = lireEcheancier(), f = doc('f', 'Assurance Essai', '2026-12-01', 5520);
  assert.equal(rapprocher([op('d', '2026-12-07', 'PRLV SEPA ASSURANCE ESSAI', -5520)], [d, f]).get('d').doc, 'f');
  const t = 'Facture du 05/01/2026\nDate de prélèvement\n02/01/2026 Achat 10,00\n03/01/2026 Achat 12,00\n04/01/2026 Achat 14,00\nTotal TTC 36,00';
  assert.deepEqual(analyserFacture({ relatif: 'Pro/2026/X/a.pdf', nom: 'a.pdf' }, t).echeances, []);
});

test('abonnement : la date de renouvellement n’est pas celle du reçu, et le paiement par carte donne le total', () => {
  const texte = 'Reçu\n22 octobre 2026\nMusique en ligne 8,40 €\nRenouv. le 22 novembre 2026\nM. Essai Sous-total 9,16 €\nTVA 20 % 1,83 €\nFrance Visa •••• 1234 8,40 €';
  for (const nom of ['2026-10-22_Pomme_Votre reçu.pdf', 'recu.pdf']) {
    const d = { id: 'r', ...analyserFacture({ relatif: `Pro/2026/Pomme/${nom}`, nom }, texte) };
    assert.equal(d.date, '2026-10-22'); assert.equal(d.total.montant, 840); assert.ok(!d.total.devine);
    const o = { ...op('a', '2026-11-04', 'CB POMME.COM/BILL', -840), dateAchat: '2026-10-22', debitCarte: -5000 };
    assert.equal(rapprocher([o], [d]).get('a').statut, 'justifie');
  }
});

test('facture : ni le capital social ni un montant invraisemblable ne sont pris pour le total', () => {
  const lire = (t) => analyserFacture({ relatif: 'Pro/2026/Telephone/a.pdf', nom: 'a.pdf' }, t);
  const pied = 'TELEPHONE - Société Anonyme au capital de 123 456 780,48 € - R.C.S 111 222 333';
  const d = lire(`Facture du 22/10/2026\nMontant prélevé le 9 novembre 2026\n${pied}\nForfait 24,90`);
  assert.equal(d.total.montant, 2490); assert.deepEqual(d.montants, [2490]);
  assert.equal(lire('Facture du 22/10/2026\nSARL au capital de 7 622,45 €\nForfait 24,90').total.montant, 2490);
  assert.equal(lire('Facture\nRéférence 123 456 789,12\nForfait 24,90').total.montant, 2490);
  assert.equal(lire('SARL au capital de 1000 €\nTotal TTC 24,90').total.montant, 2490);
});

test('une réponse sur un nom de banque différent vaut pour tous les mois, même si le libellé varie', () => {
  const libelles = ['PRLV LOUTOU 1234A5678 9012', 'PRLV LOUTOU 1234A5678 9012 -Réf. donneur d’ordre: 77', 'PRLV LOUTOU SAS-LOUTOU 1234A5678 9012 -Réf. donneur d\'ordre:'];
  assert.deepEqual(libelles.map(cleLibelle), ['LOUTOU', 'LOUTOU', 'LOUTOU']);
  const e = rejouer([{ id: 'a', t: '1', type: 'decision', op: 'x', choix: 'piece', doc: 'z', libelle: libelles[2], fournisseur: 'Auto Lease' }]);
  const ops = libelles.map((l, i) => op(`o${i}`, `2026-0${i + 1}-05`, l, -40000)), docs = ops.map((o, i) => doc(`d${i}`, 'Auto Lease', `2026-0${i + 1}-01`, 40000));
  assert.ok(ops.every((o) => rapprocher(ops, docs, { alias: e.alias }).get(o.id).statut === 'justifie'));
  assert.ok(ops.every((o) => rapprocher(ops, docs).get(o.id).statut === 'verifier'));
});

test('facture : un texte codé de travers se lit comme un scan', () => {
  const lire = (t) => analyserFacture({ relatif: 'Pro/2026/Cabinet/a.pdf', nom: 'a.pdf' }, t).vide;
  const code = [...'Facture du 31/01/2026 Total TTC 180,00 euros pour honoraires'].map((c) => `\0${String.fromCharCode(c.charCodeAt(0) << 8)}`).join('');
  assert.equal(lire(code), true); assert.equal(lire('Facture du 31/01/2026\nTotal TTC 180,00 €\n--------- ---------'), false);
});

test('un libellé sans aucun mot n’apprend rien, un nom en lettres seules se retient', () => {
  assert.equal(cleLibelle('CB I A M'), 'I A M'); assert.equal(cleLibelle('CB 1234'), '');
  const e = rejouer([{ id: 'a', t: '1', type: 'decision', op: 'x', choix: 'piece', doc: 'z', libelle: 'CB 1234', fournisseur: 'Garage' }]);
  assert.deepEqual(Object.keys(e.alias), []);
});

test('paiement en ligne : reconnu comme un ticket CB, et proposé avec sa facture plus ancienne', () => {
  const recu = 'Détails du paiement\nCollectivité EAU REGIE\nIdentifiant de la transaction PAYFIP0000\nDate 15 juin 2026\nMontant 64,50 €\nNuméro d’autorisation 0000\nType TRANSACTION DE PAIEMENT\nType de carte VISA';
  const t = { id: 't', relatif: 'Pro/2026/A Mensuelles/6 Juin/ticket-PAYFIP0000 (1).pdf', nom: 'ticket-PAYFIP0000 (1).pdf', copies: [] };
  Object.assign(t, analyserFacture(t, recu)); t.ticketCarte = estTicketDeCarte({ entete: t.entete, noms: [t.relatif] });
  assert.equal(t.ticketCarte, true); assert.equal(t.total.montant, 6450); assert.equal(t.date, '2026-06-15');
  const s = rapprocher([{ ...op('a', '2026-07-04', 'CB EAU REGIE', -6450), dateAchat: '2026-06-15', debitCarte: -9000 }], [t]);
  assert.ok(s.get('a').ticketSeul);
  const f = doc('f', 'Eau', '2026-05-12', 6450, { relatif: 'Pro/2026/Eau/f.pdf', nom: 'f.pdf', copies: [] }), autre = { ...f, id: 'g', date: '2026-07-05' };
  assert.deepEqual(pairesPossibles({ docs: [t, f, autre], propositions: [{ id: 't', sur: false }] }).map((p) => p.facture.id), ['f']);
});

test('facture aux accents abîmés : le total à payer est retrouvé', () => {
  const d = analyserFacture({ relatif: 'Pro/2026/Eau/a.pdf', nom: 'a.pdf' }, 'Facture rÈelle n∞ 2026-LS2 / 123456789 du 14/09/2026\nConsommation du 02/02/2026 au 05/08/2026\nDistribution Montant HT T.V.A. Montant TTC\nEau 200,00 11,00 211,00\nMontant total ‡ payer 300,00 16,50 316,50');
  assert.equal(d.total.montant, 31650); assert.equal(d.date, '2026-09-14');
});

test('facture réglée en ligne plusieurs semaines après : proposée, et jointe à son reçu de paiement', () => {
  const o = { ...op('a', '2026-12-04', 'CB REGIE EAU VILLE', -4730), dateAchat: '2026-11-20', debitCarte: -9000 };
  const f = doc('f', 'Eau et Assainissement', '2026-10-28', 4730), t = doc('t', null, '2026-11-20', 4730, { ticketCarte: true, total: { montant: 4730, sur: true } });
  const seule = rapprocher([o], [f]).get('a');
  assert.deepEqual([seule.statut, seule.doc], ['verifier', 'f']); assert.match(seule.raison, /éloignées/);
  const deux = rapprocher([o], [t, f]).get('a');
  assert.deepEqual([deux.doc, deux.ticket], ['f', 't']);
  assert.equal(rapprocher([o], [doc('g', 'Eau et Assainissement', '2026-12-20', 4730)]).get('a').statut, 'manquant');
  const vraie = 'Facture réelle n° 1 du 28/10/2026\nVotre signature vaut autorisation\nPayer sur payfip.gouv.fr\nTotal de la facture 47,30';
  assert.equal(estTicketDeCarte({ entete: analyserFacture({ relatif: 'a.pdf', nom: 'a.pdf' }, vraie).entete, noms: ['a.pdf'] }), false);
});

test('facture perso ou de la SCI : nouvelle place, sans jamais prendre un nom existant', () => {
  assert.equal(familleDe('Pro/2026/EDF/x.pdf'), 'Pro'); assert.equal(familleDe('sci\\2025\\x.pdf'), 'SCI'); assert.equal(familleDe('Autre/2026/x.pdf'), null); assert.equal(familleDe('x.pdf'), null);
  const p = (plus) => deplacements({ relatifs: ['Pro/2026/A Mensuelles/10 Octobre/Eau.pdf'], famille: 'Perso', dossiers: ['Perso', 'Pro', 'SCI'], fichiers: [], ...plus });
  assert.deepEqual(p(), [{ de: 'Pro/2026/A Mensuelles/10 Octobre/Eau.pdf', vers: 'Perso/2026/Eau.pdf' }]);
  assert.equal(p({ fichiers: ['perso/2026/EAU.pdf'] })[0].vers, 'Perso/2026/Eau (2).pdf');
  assert.equal(p({ famille: 'SCI', dossiers: ['Sci'] })[0].vers, 'Sci/2026/Eau.pdf');
  assert.deepEqual(p({ relatifs: ['Pro\\2026\\a\\t.pdf', 'Pro\\2026\\b\\t.pdf'] }).map((x) => x.vers), ['Perso/2026/t.pdf', 'Perso/2026/t (2).pdf']);
  assert.equal(p({ relatifs: ['Pro/t.pdf'], date: '2025-03-01' })[0].vers, 'Perso/2025/t.pdf');
  const e = rejouer([{ id: 'a', t: '1', type: 'deplacement', lot: 'l', vers: 'Perso', ops: ['o'], actions: [{ id: 'd', de: 'x', vers: 'y' }] }, { id: 'b', t: '2', type: 'deplacement-annule', lot: 'l' }]);
  assert.equal(e.deplacements[0].annule, true);
});

test('plusieurs factures pour un même paiement : jointes, jamais comptées ni réclamées ailleurs', () => {
  const a = op('a', '2026-03-13', 'CB DOMAINE', -8400), b = op('b', '2026-03-14', 'CB ATELIER', -5000);
  const f = doc('f', 'Domaine', '2026-03-13', 8400), g = doc('g', 'Atelier', '2026-03-14', 5000);
  const r = rapprocher([a, b], [f, g], { jointes: { g: 'a' } });
  assert.deepEqual([r.get('a').statut, r.get('a').doc, r.get('a').jointes, r.get('b').statut], ['justifie', 'f', ['g'], 'manquant']);
  // Choisie comme pièce ailleurs, absente, ou jointe à une opération inconnue : elle n'est pas jointe.
  const c = rapprocher([a, b], [f, g], { jointes: { g: 'a', z: 'a' }, decisions: { b: { choix: 'piece', doc: 'g' } } });
  assert.deepEqual([c.get('a').jointes, c.get('b').doc], [undefined, 'g']);
  assert.equal(rapprocher([a, b], [f, g], { jointes: { g: 'x' } }).get('b').doc, 'g');
  // Un ticket de carte joint n'attend plus sa facture.
  const t = { ...doc('t', 'Atelier', '2026-03-14', 5000), ticketCarte: true };
  assert.deepEqual(ticketsSansFacture([f, t], rapprocher([a], [f, t], { jointes: { t: 'a' } }), { t: 'ticket' }), []);
  const ev = (id, op, actif) => ({ id, t: id, type: 'joindre', doc: 'g', op, ...(actif === false ? { actif } : {}) });
  assert.deepEqual(rejouer([ev('1', 'a')]).jointes, { g: 'a' });
  assert.deepEqual(rejouer([ev('1', 'a'), ev('2', 'b', false)]).jointes, { g: 'a' });
  assert.deepEqual(rejouer([ev('1', 'a'), ev('2', 'a', false)]).jointes, {});
});

test('jour de prélèvement écrit sur la facture : chaque mois retrouve le sien', () => {
  const page = (date, prelevement) => `Logiciel du Nord\nFacture : N° 12 du ${date}\nPériode calculée : 01/03/2025 - 31/03/2025\nTotal TTC 90,00 €\nCe montant sera prélevé sur votre compte au plus tard ${prelevement}`;
  const lue = (...x) => analyserFacture({ relatif: 'Pro/2025/Logiciel/x.pdf', nom: 'x.pdf' }, page(...x)).prelevement;
  assert.equal(lue('31/03/2025', 'le 19/04/2025.'), '2025-04-19');
  assert.equal(lue('31/03/2025', 'le\n19 avril 2025'), '2025-04-19');
  assert.equal(lue('31/03/2025', 'le 19/04/2026.'), null);
  assert.equal(analyserFacture({ relatif: 'Pro/2025/x.pdf', nom: 'x.pdf' }, 'Facture du 31/03/2025\nMandat de prélèvement signé le 02/04/2025\nTotal TTC 90,00 €').prelevement, null);
  // Facture datée de la fin du mois et prélevée le mois suivant : sans ce jour, elle irait au prélèvement d'à côté.
  const d = (id, date, prelevement) => ({ ...doc(id, 'Logiciel', date, 9000), prelevement }), ops = [op('a', '2025-04-28', 'PRLV LOGICIEL DU NORD', -9000), op('b', '2025-05-26', 'PRLV LOGICIEL DU NORD', -9000)];
  const r = rapprocher(ops, [d('mars', '2025-03-31', '2025-04-25'), d('avril', '2025-04-30', '2025-05-25')]);
  assert.deepEqual(['a', 'b'].map((x) => [r.get(x).statut, r.get(x).doc]), [['justifie', 'mars'], ['justifie', 'avril']]);
  assert.equal(rapprocher([ops[1]], [d('mars', '2025-03-31', '2025-04-25')]).get('b').statut, 'manquant');
});

test('achat en ligne : jamais de pourboire proposé, l’écart reste à vérifier', () => {
  const a = op('a', '2025-05-12', 'CB BOUTIQUE PAYMENTS', -10300), d = doc('d', 'Boutique', '2025-05-12', 10000);
  const s = rapprocher([a], [d]).get('a');
  assert.equal(s.statut, 'verifier'); assert.doesNotMatch(s.raison, /ourboire/);
  const b = op('b', '2025-05-12', 'CB BOUTIQUE', -10300);
  assert.match(rapprocher([b], [d]).get('b').raison, /Pourboire probable/);
  assert.doesNotMatch(rapprocher([b], [{ ...d, entete: 'ADRESSE DE LIVRAISON' }]).get('b').raison, /ourboire/);
});

test('frais bancaires et facture pas encore prélevée : rien n’est proposé à tort', () => {
  const page = 'Péages du Nord\nFacture de mars 2025\nMontant prélevé le 30 avril 2025 27,40 €\nConsommations 15,00\nNET A PAYER TTC 27,40 €';
  const lu = { ...analyserFacture({ relatif: 'Pro/2025/Péages/2025-03-16.pdf', nom: '2025-03-16.pdf' }, page), id: 'p' };
  assert.deepEqual([lu.prelevement, lu.total.montant], ['2025-04-30', 2740]);
  assert.equal(rapprocher([op('a', '2025-03-20', '*COMM INTERVENTION PRELEVEMENT', -1500)], [lu]).get('a').raison, 'Frais bancaires');
  // Une facture prélevée n'est pas proposée pour un achat par carte chez un autre commerçant.
  assert.equal(rapprocher([op('b', '2025-03-20', 'CB LAVAGE', -1500)], [lu]).get('b').statut, 'manquant');
  assert.equal(rapprocher([op('c', '2025-04-30', 'PRLV PEAGES DU NORD', -2740)], [lu]).get('c').statut, 'justifie');
});
