// Copie dans public/ ce que l'application embarque pour fonctionner sans Internet :
// polices et tables de pdf.js, moteur de lecture des scans (Tesseract) et langue française.
import fs from 'node:fs';
for (const d of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
  if (fs.existsSync(`node_modules/pdfjs-dist/${d}`)) fs.cpSync(`node_modules/pdfjs-dist/${d}`, `public/pdfjs/${d}`, { recursive: true });
}
fs.mkdirSync('public/ocr', { recursive: true });
fs.copyFileSync('node_modules/tesseract.js/dist/worker.min.js', 'public/ocr/worker.min.js');
for (const f of fs.readdirSync('node_modules/tesseract.js-core')) if (/-lstm\.wasm\.js$/.test(f)) fs.copyFileSync(`node_modules/tesseract.js-core/${f}`, `public/ocr/${f}`);
fs.copyFileSync('node_modules/@tesseract.js-data/fra/4.0.0_best_int/fra.traineddata.gz', 'public/ocr/fra.traineddata.gz');
console.log('Ressources copiées dans public/');
