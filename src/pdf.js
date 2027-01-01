// Lecture des PDF : texte avec positions, dessin d'une page, et lecture des scans sur l'ordinateur.
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import urlWorker from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import { mettreEnLignes } from './coeur/releves.js';

pdfjs.GlobalWorkerOptions.workerSrc = urlWorker;
const base = new URL('./pdfjs/', document.baseURI).href;

export function ouvrirPdf(octets) {
  // Copie : pdf.js vide le tableau qu'on lui donne.
  return pdfjs.getDocument({ data: octets.slice(), cMapUrl: `${base}cmaps/`, cMapPacked: true, standardFontDataUrl: `${base}standard_fonts/`, wasmUrl: `${base}wasm/`, iccUrl: `${base}iccs/`, isEvalSupported: false }).promise;
}

/** Morceaux de texte de chaque page, y vers le bas. */
export async function pagesDeTexte(pdf, max = 40) {
  const pages = [];
  for (let n = 1; n <= Math.min(pdf.numPages, max); n++) {
    const page = await pdf.getPage(n), vue = page.getViewport({ scale: 1 }), contenu = await page.getTextContent();
    pages.push(contenu.items.filter((i) => i.str).map((i) => {
      const m = pdfjs.Util.transform(vue.transform, i.transform);
      return { str: i.str, x: m[4], y: m[5], w: i.width, h: Math.hypot(m[2], m[3]) || i.height || 9 };
    }));
    page.cleanup();
  }
  return pages;
}
export const texteDesPages = (pages) => pages.map((p) => mettreEnLignes(p).map((l) => l.texte).join('\n')).join('\n');

export async function dessiner(pdf, n, largeur, echelleMax = 4) {
  const page = await pdf.getPage(n), v1 = page.getViewport({ scale: 1 });
  const vue = page.getViewport({ scale: Math.min(largeur / v1.width, echelleMax) });
  const toile = document.createElement('canvas');
  toile.width = Math.ceil(vue.width); toile.height = Math.ceil(vue.height);
  await page.render({ canvas: toile, canvasContext: toile.getContext('2d'), viewport: vue }).promise;
  return toile;
}

/** Une page prête pour une feuille A4 en hauteur, à 200 points par pouce. Une page en largeur est tournée. */
export async function pourImprimer(pdf, n) {
  const page = await pdf.getPage(n);
  let rotation = page.rotate || 0, v = page.getViewport({ scale: 1, rotation });
  if (v.width > v.height * 1.05) { rotation = (rotation + 90) % 360; v = page.getViewport({ scale: 1, rotation }); }
  const vue = page.getViewport({ scale: 2340 / Math.max(v.width, v.height), rotation }), toile = document.createElement('canvas');
  toile.width = Math.floor(vue.width); toile.height = Math.floor(vue.height);
  await page.render({ canvas: toile, canvasContext: toile.getContext('2d'), viewport: vue, background: '#fff' }).promise;
  const blob = await new Promise((r) => toile.toBlob(r, 'image/png'));
  toile.width = 0;
  return blob;
}

let lecteur = null;
async function lecteurScan() {
  lecteur ??= (async () => {
    const { createWorker } = await import('tesseract.js');
    const dossier = new URL('./ocr/', document.baseURI).href;
    return createWorker('fra', 1, { workerPath: `${dossier}worker.min.js`, corePath: dossier.replace(/\/$/, ''), langPath: dossier.replace(/\/$/, ''), gzip: true, cacheMethod: 'none', workerBlobURL: false });
  })();
  lecteur.catch(() => { lecteur = null; });
  return lecteur;
}

/** Lit un document scanné (3 premières pages), sans rien envoyer sur Internet. */
export async function lireScan(pdf) {
  const l = await lecteurScan(), textes = [];
  for (let n = 1; n <= Math.min(pdf.numPages, 3); n++) {
    const toile = await dessiner(pdf, n, 1900);
    textes.push((await l.recognize(toile)).data.text);
    toile.width = 0;
  }
  return textes.join('\n');
}
