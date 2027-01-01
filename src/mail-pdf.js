// Un mail sans pièce jointe, mis en page dans un PDF qui garde son texte.
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

const MARGE = 50, LARGEUR = 595 - 2 * MARGE;

/** mail : { de, sujet, date (AAAA-MM-JJ), texte }. Le même mail donne toujours le même fichier. */
export async function mailEnPdf({ de, sujet, date, texte }) {
  const pdf = await PDFDocument.create({ updateMetadata: false }), fine = await pdf.embedFont(StandardFonts.Helvetica), grasse = await pdf.embedFont(StandardFonts.HelveticaBold);
  const jour = new Date(`${date}T12:00:00Z`);
  pdf.setCreationDate(jour); pdf.setModificationDate(jour); pdf.setTitle(sujet || 'Mail');
  const connus = new Set(fine.getCharacterSet());
  // Une police simple ne connaît pas tous les signes : les espaces spéciaux et tirets sont remplacés, le reste (dessins) est retiré.
  const ecrivable = (s) => [...s.normalize('NFC').replace(/[\u00a0\u2000-\u200a\u202f\t]/g, ' ').replace(/[\u2010\u2011]/g, '-')].filter((c) => connus.has(c.codePointAt(0))).join('');
  let page, y = 0;
  const ecrire = (ligne, police, taille) => {
    const haut = taille * 1.4;
    const poser = (t) => { if (!page || y - haut < MARGE) { page = pdf.addPage([595, 842]); y = 842 - MARGE; } y -= haut; page.drawText(t, { x: MARGE, y, size: taille, font: police, color: rgb(0.09, 0.13, 0.17) }); };
    let reste = '';
    for (let mot of ecrivable(ligne).split(' ')) {
      const large = (t) => police.widthOfTextAtSize(t, taille) > LARGEUR;
      if (reste && large(`${reste} ${mot}`)) { poser(reste); reste = ''; }
      while (large(mot)) { let n = mot.length - 1; while (large(mot.slice(0, n))) n--; poser(mot.slice(0, n)); mot = mot.slice(n); }
      reste = reste ? `${reste} ${mot}` : mot;
    }
    poser(reste);
  };
  ecrire(sujet || 'Mail sans objet', grasse, 14);
  ecrire(`Mail de ${de}, reçu le ${date.split('-').reverse().join('/')}`, fine, 9);
  ecrire('', fine, 9);
  for (const l of texte.replace(/\r/g, '').replace(/\n\s*\n\s*\n+/g, '\n\n').trim().split('\n')) ecrire(l.trim(), fine, 10);
  return pdf.save();
}
