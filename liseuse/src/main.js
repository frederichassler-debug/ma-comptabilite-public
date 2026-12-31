import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import { api } from './api.js';
import { shared } from './shared.js';
import { initMarks, renderMarksSide, updateMarksUI, decorateCell, drawPins, closePopovers, markTicks } from './marks.js';
import { initLoupe, updateLoupe, toggleLoupe, loupeOn } from './loupe.js';

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;
// Un seul « moteur » pdf.js partagé par tous les documents (sinon un par fichier).
let sharedWorker = null;
const worker = () => (sharedWorker ??= new pdfjsLib.PDFWorker({ name: 'liseuse' }));
const PDF_OPTS = {
  cMapUrl: '/pdfjs/cmaps/',
  cMapPacked: true,
  standardFontDataUrl: '/pdfjs/standard_fonts/',
  wasmUrl: '/pdfjs/wasm/',
  iccUrl: '/pdfjs/iccs/',
};

// ---------- Préférences mémorisées ----------
const store = {
  get(k, d) {
    try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; }
  },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* plein */ } },
};

const S = {
  roots: store.get('roots', []),
  trees: new Map(),
  expanded: new Set(store.get('expanded', [])),
  dir: null,
  recursive: store.get('recursive', false),
  sort: store.get('sort', 'date-asc'),
  mode: store.get('mode', window.innerWidth < 1500 ? 1 : 2),
  fit: store.get('fit', 'page'),
  zoom: 1,
  anim: store.get('anim', true),
  dark: store.get('dark', window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false),
  sideHidden: store.get('sideHidden', false),
  rot: store.get('rot', {}),
  basket: store.get('basket', []), // pages à imprimer : [{ path, name, dir, mtime, page }]
  autoClear: store.get('basketAutoClear', true),
  view: null, // livre « virtuel » affiché à la place d'un dossier : { kind: 'basket' | 'coll' | 'todo' | 'postit', id?, done? }
  docs: [],
  pages: [],       // [{ d: indice du document, p: numéro de page }]
  index: 0,        // première page affichée
  anchor: null,    // { path, page } : sert à garder la position quand le livre change
  active: 0,       // case sélectionnée (pour pivoter, ouvrir…)
  loadGen: 0,
};

const $ = (id) => document.getElementById(id);
const el = {
  app: $('app'), tree: $('tree'), crumbs: $('crumbs'), recursive: $('recursive'), sort: $('sort'),
  stage: $('stage'), spread: $('spread'), empty: $('empty'), slider: $('slider'), ticks: $('ticks'),
  tip: $('tip'), pos: $('pos'), sideFoot: $('side-foot'), menu: $('menu'),
  basket: $('basket'), basketList: $('basket-list'), printArea: $('print-area'), toast: $('toast'),
};

// ---------- Outils ----------
const sep = (p) => (p.includes('\\') && !p.includes('/') ? '\\' : '/');
const baseName = (p) => p.split(/[\\/]/).filter(Boolean).pop() || p;
const fmtDate = (ms) => (ms ? new Date(ms).toLocaleDateString('fr-FR') : '');
const stripPdf = (n) => n.replace(/\.pdf$/i, '');
const collator = new Intl.Collator('fr', { numeric: true, sensitivity: 'base' });

function rootOf(dir) {
  return S.roots.filter((r) => dir === r || dir.startsWith(r + sep(r)) || dir.startsWith(r.replace(/[\\/]$/, '') + sep(r)))
    .sort((a, b) => b.length - a.length)[0];
}

// ---------- Documents PDF (cache) ----------
const docCache = new Map(); // chemin → Promise<PDFDocumentProxy>
const MAX_DOCS = 16;

function loadDoc(path) {
  if (docCache.has(path)) {
    const p = docCache.get(path);
    docCache.delete(path); docCache.set(path, p); // le plus récent à la fin
    return p;
  }
  const p = api.readPdf(path).then((data) => pdfjsLib.getDocument({ data, worker: worker(), ...PDF_OPTS }).promise);
  p.catch(() => docCache.delete(path));
  docCache.set(path, p);
  while (docCache.size > MAX_DOCS) {
    const [oldPath, old] = docCache.entries().next().value;
    docCache.delete(oldPath);
    old.then((d) => setTimeout(() => d.destroy(), 5000)).catch(() => {});
  }
  return p;
}

const countKey = (d) => `pc:${d.path}|${d.mtime}|${d.size}`;

async function countPages(doc) {
  const cached = store.get(countKey(doc), null);
  if (cached) return cached;
  try {
    const pdf = await loadDoc(doc.path);
    store.set(countKey(doc), pdf.numPages);
    return pdf.numPages;
  } catch (e) {
    doc.error = String(e?.message || e);
    return 1;
  }
}

// ---------- Arborescence ----------
async function refreshTrees() {
  await Promise.all(S.roots.map(async (r) => {
    try { S.trees.set(r, await api.scanTree(r)); } catch (e) { S.trees.set(r, { name: baseName(r), path: r, missing: String(e), children: [], total_pdf_count: 0 }); }
  }));
  renderTree();
}

function renderTree() {
  el.tree.innerHTML = '';
  if (!S.roots.length) {
    el.tree.innerHTML = '<p class="hint">Ajoutez un dossier de départ, par exemple « Factures » ou « Comptes bancaires ».</p>';
    return;
  }
  const ul = document.createElement('ul');
  for (const r of S.roots) {
    const node = S.trees.get(r);
    if (node) ul.appendChild(treeItem(node, true));
  }
  el.tree.appendChild(ul);
  const cur = el.tree.querySelector('.row.current');
  cur?.scrollIntoView({ block: 'nearest' });
}

function treeItem(node, isRoot) {
  const li = document.createElement('li');
  li.setAttribute('role', 'treeitem');
  const row = document.createElement('div');
  row.className = 'row' + (node.path === S.dir ? ' current' : '') + (isRoot ? ' root' : '');
  const open = S.expanded.has(node.path) || (isRoot && !S.expanded.has('!' + node.path));
  const caret = document.createElement('button');
  caret.className = 'caret';
  caret.textContent = node.children.length ? (open ? '▾' : '▸') : '';
  caret.disabled = !node.children.length;
  caret.onclick = (e) => {
    e.stopPropagation();
    if (isRoot) { const k = '!' + node.path; open ? S.expanded.add(k) : S.expanded.delete(k); }
    else if (open) S.expanded.delete(node.path); else S.expanded.add(node.path);
    store.set('expanded', [...S.expanded]);
    renderTree();
  };
  const name = document.createElement('span');
  name.className = 'name';
  name.textContent = node.name;
  name.title = node.path;
  const count = document.createElement('span');
  count.className = 'count';
  count.textContent = node.missing ? 'introuvable' : node.total_pdf_count;
  count.title = node.missing ? node.missing : `${node.pdf_count} PDF ici, ${node.total_pdf_count} avec les sous-dossiers`;
  row.append(caret, name, count);
  if (isRoot) {
    const rm = document.createElement('button');
    rm.className = 'rm';
    rm.textContent = '×';
    rm.title = 'Retirer ce dossier de la liste (les fichiers ne sont pas touchés)';
    rm.onclick = (e) => { e.stopPropagation(); removeRoot(node.path); };
    row.appendChild(rm);
  }
  row.onclick = () => openDir(node.path);
  li.appendChild(row);
  if (open && node.children.length) {
    const ul = document.createElement('ul');
    for (const c of node.children) ul.appendChild(treeItem(c, false));
    li.appendChild(ul);
  }
  return li;
}

/** Petit rappel avant la fenêtre du système : elle n'affiche que les dossiers, pas les PDF. */
function pickHint() {
  if (store.get('skipPickHint', false)) return Promise.resolve(true);
  const box = $('pick-hint');
  box.hidden = false;
  $('pick-hint-go').focus();
  return new Promise((resolve) => {
    const done = (ok) => {
      box.hidden = true;
      if (ok && $('pick-hint-skip').checked) store.set('skipPickHint', true);
      $('pick-hint-go').onclick = $('pick-hint-cancel').onclick = box.onkeydown = null;
      resolve(ok);
    };
    $('pick-hint-go').onclick = () => done(true);
    $('pick-hint-cancel').onclick = () => done(false);
    box.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Escape') done(false); };
  });
}

async function addRoots() {
  if (!(await pickHint())) return;
  const picked = await api.pickFolders();
  if (!picked.length) return;
  const fresh = picked.filter((p) => !S.roots.includes(p));
  if (!fresh.length) { toast('Ce dossier est déjà dans la liste.'); return; }
  S.roots.push(...fresh);
  store.set('roots', S.roots);
  await refreshTrees();
  // Nombre de PDF trouvés, sous-dossiers compris.
  const counts = fresh.map((r) => {
    const t = S.trees.get(r);
    if (!t || t.missing) return `« ${baseName(r)} » : illisible`;
    const n = t.total_pdf_count;
    const sub = n > t.pdf_count ? ', sous-dossiers compris' : '';
    return n ? `« ${t.name} » : ${n} PDF trouvé${n > 1 ? 's' : ''}${sub}` : `« ${t.name} » : aucun PDF trouvé, ni dans ses sous-dossiers`;
  });
  toast(`Dossier ajouté. ${counts.join(' · ')}`, 7000);
  if (!S.dir) openDir(fresh[0]);
}

function removeRoot(path) {
  S.roots = S.roots.filter((r) => r !== path);
  S.trees.delete(path);
  store.set('roots', S.roots);
  if (S.dir && rootOf(S.dir) === undefined) { S.dir = null; S.docs = []; S.pages = []; renderCrumbs(); renderSpread(); }
  renderTree();
}

function expandTo(dir) {
  const r = rootOf(dir);
  if (!r) return;
  S.expanded.delete('!' + r);
  let p = dir;
  while (p.length > r.length) {
    S.expanded.add(p);
    const i = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'));
    if (i <= 0) break;
    p = p.slice(0, i);
  }
  store.set('expanded', [...S.expanded]);
}

// ---------- Fil d'Ariane ----------
function renderCrumbs() {
  el.crumbs.innerHTML = '';
  if (S.view) { renderVirtualCrumbs(); return; }
  if (!S.dir) return;
  const r = rootOf(S.dir) || S.dir;
  const s = sep(r);
  const parts = [{ name: baseName(r), path: r }];
  const rest = S.dir.slice(r.length).split(/[\\/]/).filter(Boolean);
  let acc = r.replace(/[\\/]$/, '');
  for (const seg of rest) { acc += s + seg; parts.push({ name: seg, path: acc }); }
  parts.forEach((p, i) => {
    if (i) { const sp = document.createElement('span'); sp.className = 'sep'; sp.textContent = '›'; el.crumbs.appendChild(sp); }
    const b = document.createElement('button');
    b.className = 'crumb' + (i === parts.length - 1 ? ' last' : '');
    b.textContent = p.name;
    b.onclick = () => openDir(p.path);
    el.crumbs.appendChild(b);
  });
}

// ---------- Ouverture d'un dossier : construction du livre ----------
const posKey = () => `pos:${S.dir}|${S.recursive}`;

function sortDocs(list) {
  const [k, dir] = S.sort.split('-');
  const m = dir === 'asc' ? 1 : -1;
  return list.sort((a, b) => {
    const c = k === 'date' ? (a.mtime - b.mtime) || collator.compare(a.name, b.name) : collator.compare(a.name, b.name) || (a.mtime - b.mtime);
    return c * m;
  });
}

async function openDir(dir, { keepAnchor = false } = {}) {
  const changed = dir !== S.dir;
  dropVirtual();
  S.dir = dir;
  store.set('lastDir', dir);
  if (changed) { expandTo(dir); renderTree(); }
  else renderTree();
  renderCrumbs();
  if (!keepAnchor) S.anchor = store.get(posKey(), null);
  await loadBook();
}

async function loadBook() {
  const gen = ++S.loadGen;
  showEmpty('Chargement…');
  let list;
  try { list = await api.listPdfs(S.dir, S.recursive); } catch (e) { showEmpty(`Impossible de lire ce dossier.<br><small>${e}</small>`); return; }
  if (gen !== S.loadGen) return;
  S.docs = sortDocs(list).map((d) => ({ ...d, numPages: null }));
  S.pages = [];
  S.index = 0;
  if (!S.docs.length) {
    showEmpty(S.recursive ? 'Aucun PDF dans ce dossier ni dans ses sous-dossiers.' : 'Aucun PDF directement dans ce dossier.<br><small>Cochez « Sous-dossiers » pour voir aussi ceux des sous-dossiers.</small>');
    updateRuler();
    return;
  }
  // Compte des pages, dans l'ordre du livre, quatre fichiers à la fois.
  let next = 0, ready = 0;
  const known = new Array(S.docs.length).fill(false);
  let shown = false;
  const countWorker = async () => {
    while (next < S.docs.length && gen === S.loadGen) {
      const i = next++;
      S.docs[i].numPages = await countPages(S.docs[i]);
      known[i] = true;
      let prefix = ready;
      while (prefix < S.docs.length && known[prefix]) prefix++;
      if (prefix !== ready && gen === S.loadGen) {
        ready = prefix;
        rebuildPages(ready);
        if (!shown && (anchorReachable() || ready === S.docs.length)) { shown = true; placeAtAnchor(); }
        else if (shown) updateRuler();
      }
    }
  };
  await Promise.all([countWorker(), countWorker(), countWorker(), countWorker()]);
  if (gen === S.loadGen && !shown) placeAtAnchor();
  updateLoading(gen);
}

function updateLoading(gen) {
  if (gen !== S.loadGen) return;
  const total = S.pages.length;
  el.sideFoot.textContent = S.docs.length ? `${S.docs.length} document${S.docs.length > 1 ? 's' : ''} · ${total} page${total > 1 ? 's' : ''}` : '';
}

function rebuildPages(upto) {
  const pages = [];
  for (let d = 0; d < upto; d++) for (let p = 1; p <= S.docs[d].numPages; p++) pages.push({ d, p });
  S.pages = pages;
  el.sideFoot.textContent = upto < S.docs.length ? `Lecture des documents… ${upto} / ${S.docs.length}` : '';
}

function anchorReachable() {
  if (!S.anchor) return true;
  return S.pages.some((pg) => S.docs[pg.d].path === S.anchor.path);
}

function indexOfAnchor() {
  if (!S.anchor) return 0;
  const i = S.pages.findIndex((pg) => S.docs[pg.d].path === S.anchor.path && pg.p === S.anchor.page);
  if (i >= 0) return i;
  const j = S.pages.findIndex((pg) => S.docs[pg.d].path === S.anchor.path);
  return Math.max(0, j);
}

function placeAtAnchor() {
  goTo(indexOfAnchor(), 0, false);
}

// ---------- Navigation ----------
const alignIndex = (i) => Math.max(0, Math.min(i, S.pages.length - 1));

function goTo(i, dir = 0, save = true) {
  if (!S.pages.length) { renderSpread(); updateRuler(); return; }
  S.index = alignIndex(i);
  const pg = S.pages[S.index];
  S.anchor = { path: S.docs[pg.d].path, page: pg.p };
  if (save && !S.view) store.set(posKey(), S.anchor);
  S.active = Math.min(S.active, S.mode - 1);
  renderSpread(dir);
  updateRuler();
}

const step = (n) => {
  if (!S.pages.length) return;
  const target = alignIndex(S.index + n * S.mode);
  if (target !== S.index) goTo(target, Math.sign(n));
};

function jumpDoc(n) {
  if (!S.pages.length) return;
  const cur = S.pages[S.index].d;
  const target = Math.max(0, Math.min(S.docs.length - 1, cur + n));
  const i = S.pages.findIndex((pg) => pg.d === target);
  if (i >= 0 && i !== S.index) goTo(i, Math.sign(n));
  else if (n < 0 && S.pages[S.index].p > 1) goTo(S.pages.findIndex((pg) => pg.d === cur), -1);
}

// ---------- Affichage des pages ----------
let renderGen = 0;

function showEmpty(html) {
  el.spread.innerHTML = '';
  el.empty.innerHTML = html;
  el.empty.hidden = false;
}

function renderSpread(dir = 0) {
  const gen = ++renderGen;
  if (!S.dir && !S.view) {
    showEmpty(S.roots.length
      ? 'Choisissez un dossier dans la liste à gauche.'
      : '<b>Bienvenue</b><br>Commencez par choisir le dossier où sont rangées vos factures.<br><button class="btn primary" id="first-pick">Choisir un dossier…</button>');
    $('first-pick')?.addEventListener('click', addRoots);
    return;
  }
  if (!S.pages.length) return;
  el.empty.hidden = true;
  // Endroit regardé dans chaque page : gardé si la page est redessinée, et en largeur d'une page à l'autre.
  const scrolls = [...el.spread.querySelectorAll('.page-wrap')].map((w) => {
    const b = w.querySelector('.page-box');
    return b && S.zoom > 1.01 ? { key: w.dataset.key, x: w.scrollLeft / b.offsetWidth, y: w.scrollTop / b.offsetHeight } : null;
  });
  el.spread.className = `mode-${S.mode} fit-${S.fit}`;
  el.spread.innerHTML = '';
  if (dir && S.anim) {
    el.spread.classList.add(dir > 0 ? 'turn-fwd' : 'turn-back');
  }
  for (let k = 0; k < S.mode; k++) {
    const i = S.index + k;
    const cell = document.createElement('div');
    cell.className = 'cell' + (k === S.active && S.mode > 1 ? ' active' : '');
    cell.dataset.i = i;
    cell.onclick = (e) => {
      if (S.mode > 1 && S.active !== k) { e.stopPropagation(); S.active = k; el.spread.querySelectorAll('.cell').forEach((c, j) => c.classList.toggle('active', j === k)); updateBasketButtons(); updateMarksUI(); }
    };
    el.spread.appendChild(cell);
    if (i >= S.pages.length) { cell.classList.add('blank'); continue; }
    const pg = S.pages[i];
    const doc = S.docs[pg.d];
    const head = document.createElement('div');
    head.className = 'cell-head' + (pg.p === 1 ? ' first' : '');
    head.innerHTML = `<span class="doc-name"></span><span class="marks"></span><span class="doc-meta"></span>`;
    head.querySelector('.doc-name').textContent = stripPdf(doc.name);
    head.querySelector('.doc-meta').textContent = `${fmtDate(doc.mtime)} · p. ${pg.p}/${doc.numPages}`;
    if (inBasket(doc.path, pg.p) >= 0) {
      const mark = document.createElement('span');
      mark.className = 'in-basket';
      mark.textContent = '🖨 à imprimer';
      head.querySelector('.doc-meta').appendChild(mark);
    }
    head.title = doc.path;
    const wrap = document.createElement('div');
    wrap.className = 'page-wrap';
    wrap.dataset.key = `${doc.path}#${pg.p}`;
    cell.append(head, wrap);
    decorateCell(cell, doc, pg.p);
    drawPage(wrap, doc, pg.p, gen, scrolls[k]);
  }
  updateBasketButtons();
  updateMarksUI({ cells: false });
  // Prépare les pages suivantes en arrière-plan.
  const ahead = S.pages[S.index + S.mode];
  if (ahead) loadDoc(S.docs[ahead.d].path).catch(() => {});
}

const MAX_PIXELS = 40e6; // une page très agrandie reste affichable sans saturer la mémoire

/** Dessine une page au zoom demandé et renvoie l'image. */
async function paintPage({ page, rot, fit, w, h, zoom }) {
  const ratio = Math.min(window.devicePixelRatio || 1, 3, Math.sqrt(MAX_PIXELS / (w * h * zoom * zoom)));
  const vp = page.getViewport({ scale: fit * zoom * ratio, rotation: rot });
  const canvas = document.createElement('canvas');
  canvas.width = Math.floor(vp.width);
  canvas.height = Math.floor(vp.height);
  await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
  return canvas;
}

/** Donne à la page sa taille à l'écran pour le zoom courant. */
function sizeBox(box) {
  const c = box.querySelector('canvas');
  c.style.width = `${Math.floor(box.pageInfo.w * S.zoom)}px`;
  c.style.height = `${Math.floor(box.pageInfo.h * S.zoom)}px`;
}

async function drawPage(wrap, doc, pageNum, gen, scroll) {
  const note = document.createElement('div');
  note.className = 'page-note';
  note.textContent = doc.cloud ? 'Téléchargement depuis iCloud…' : 'Chargement…';
  wrap.appendChild(note);
  try {
    const pdf = await loadDoc(doc.path);
    if (gen !== renderGen) return;
    const page = await pdf.getPage(pageNum);
    if (gen !== renderGen) return;
    const userRot = S.rot[`${doc.path}#${pageNum}`] || 0;
    const rot = ((page.rotate || 0) + userRot) % 360;
    const base = page.getViewport({ scale: 1, rotation: rot });
    const availW = Math.max(50, wrap.clientWidth - 16);
    const availH = Math.max(50, wrap.clientHeight - 16);
    const fit = S.fit === 'width' ? availW / base.width : Math.min(availW / base.width, availH / base.height);
    const info = { page, rot, fit, w: base.width * fit, h: base.height * fit, zoom: S.zoom };
    const canvas = await paintPage(info);
    if (gen !== renderGen) return;
    note.remove();
    // La page est posée dans une « boîte » qui porte aussi les notes épinglées.
    const box = document.createElement('div');
    box.className = 'page-box';
    box.dataset.urot = userRot;
    box.pageInfo = info;
    box.appendChild(canvas);
    wrap.appendChild(box);
    sizeBox(box);
    if (info.zoom !== S.zoom) sharpenSoon(); // zoom changé pendant le dessin
    if (scroll) {
      wrap.scrollLeft = scroll.x * box.offsetWidth;
      if (scroll.key === `${doc.path}#${pageNum}`) wrap.scrollTop = scroll.y * box.offsetHeight;
    }
    updateLoupe();
    drawPins(box, doc, pageNum);
  } catch (e) {
    if (gen !== renderGen) return;
    note.className = 'page-note error';
    note.textContent = `Ce PDF n'a pas pu être affiché (${e?.message || e}).`;
  }
}

// ---------- Réglette ----------
function updateRuler() {
  const n = S.pages.length;
  el.slider.max = Math.max(0, n - 1);
  el.slider.value = S.index;
  el.slider.disabled = n === 0;
  if (!n) { el.pos.textContent = ''; el.ticks.innerHTML = ''; return; }
  const last = Math.min(n, S.index + S.mode);
  const pg = S.pages[S.index];
  el.pos.textContent = `${S.index + 1}${last > S.index + 1 ? '–' + last : ''} / ${n} · doc. ${pg.d + 1}/${S.docs.length}`;
  // Repères de début de document.
  if (S.docs.length <= 400 && n > 1) {
    let html = '';
    S.pages.forEach((p, i) => { if (p.p === 1 && i > 0) html += `<i style="left:${(i / (n - 1)) * 100}%"></i>`; });
    el.ticks.innerHTML = html;
  } else el.ticks.innerHTML = '';
  markTicks();
}

function showTip(i) {
  const pg = S.pages[i];
  if (!pg) return;
  const doc = S.docs[pg.d];
  el.tip.hidden = false;
  el.tip.textContent = `${stripPdf(doc.name)} — p. ${pg.p}/${doc.numPages}`;
  const n = Math.max(1, S.pages.length - 1);
  el.tip.style.left = `${(i / n) * 100}%`;
}

// ---------- Réglages et thème ----------
function applyTheme() {
  document.documentElement.dataset.theme = S.dark ? 'dark' : 'light';
  $('opt-dark').checked = S.dark;
}

function applySide() {
  el.app.classList.toggle('side-hidden', S.sideHidden);
}

function setMode(m, { remember = true, redraw = true } = {}) {
  if (S.mode === m) return;
  S.mode = m;
  if (remember) { store.set('mode', m); if (S.saved) S.saved.autoMode = false; }
  S.active = 0;
  document.querySelectorAll('[data-mode]').forEach((b) => b.classList.toggle('on', +b.dataset.mode === m));
  if (redraw) goTo(S.index, 0, false);
}

/** Change le zoom en gardant en place le point `at` (souris), ou le milieu de la page. */
function setZoom(z, at = null) {
  z = Math.max(0.4, Math.min(4, z));
  if (z === S.zoom) return;
  S.zoom = z;
  // La page change de taille tout de suite, puis elle est redessinée nette.
  for (const box of el.spread.querySelectorAll('.page-box')) {
    const wrap = box.parentElement;
    const w = wrap.getBoundingClientRect();
    const inside = at && at.x >= w.left && at.x <= w.right && at.y >= w.top && at.y <= w.bottom;
    const x = inside ? at.x : w.left + w.width / 2, y = inside ? at.y : w.top + w.height / 2;
    const r = box.getBoundingClientRect();
    const fx = (x - r.left) / r.width, fy = (y - r.top) / r.height;
    sizeBox(box);
    const n = box.getBoundingClientRect();
    wrap.scrollLeft += n.left + fx * n.width - x;
    wrap.scrollTop += n.top + fy * n.height - y;
  }
  updateLoupe();
  sharpenSoon();
}

let sharpenT;
function sharpenSoon() { clearTimeout(sharpenT); sharpenT = setTimeout(sharpen, 160); }

/** Redessine nettement les pages affichées après un changement de zoom. */
function sharpen() {
  for (const box of el.spread.querySelectorAll('.page-box')) {
    if (box.pageInfo.zoom === S.zoom) continue;
    const info = { ...box.pageInfo, zoom: S.zoom };
    paintPage(info).then((canvas) => {
      if (!box.isConnected || info.zoom !== S.zoom) return;
      box.querySelector('canvas').replaceWith(canvas);
      box.pageInfo = info;
      sizeBox(box);
      updateLoupe();
    }).catch(() => { /* l'image précédente reste affichée */ });
  }
}

function activePage() {
  const pg = S.pages[S.index + S.active] || S.pages[S.index];
  return pg ? { doc: S.docs[pg.d], page: pg.p } : null;
}

// ---------- Impression ----------
const inBasket = (path, page) => S.basket.findIndex((b) => b.path === path && b.page === page);
let toastT;
function toast(msg, ms = 2600, action = null) {
  el.toast.textContent = msg;
  if (action) {
    const b = document.createElement('button');
    b.className = 'btn small';
    b.textContent = action.label;
    b.onclick = () => { el.toast.hidden = true; action.fn(); };
    el.toast.append(' ', b);
  }
  el.toast.hidden = false;
  clearTimeout(toastT);
  if (ms) toastT = setTimeout(() => { el.toast.hidden = true; }, ms);
}

function saveBasket() {
  store.set('basket', S.basket);
  renderBasket();
  if (S.view?.kind === 'basket') { buildVirtualBook(); return; }
  renderSpread();
}

function toggleBasket() {
  const a = activePage();
  if (!a) return;
  const i = inBasket(a.doc.path, a.page);
  if (i >= 0) {
    S.basket.splice(i, 1);
    toast(`Page retirée de la liste à imprimer (${S.basket.length})`);
  } else {
    S.basket.push({ path: a.doc.path, name: a.doc.name, dir: a.doc.dir, mtime: a.doc.mtime, page: a.page });
    toast(`Page ajoutée à la liste à imprimer (${S.basket.length})`);
  }
  saveBasket();
}

function updateBasketButtons() {
  const a = activePage();
  const on = !!a && inBasket(a.doc.path, a.page) >= 0;
  const b = $('basket-add');
  b.classList.toggle('on', on);
  b.textContent = on ? '✓' : '＋';
  b.title = on ? 'Retirer cette page de la liste à imprimer (A)' : 'Ajouter cette page à la liste à imprimer (A)';
  b.disabled = !a;
  $('print-page').disabled = !a;
  $('pick-pages').disabled = !a;
  const c = $('basket-count');
  c.textContent = S.basket.length;
  c.classList.toggle('full', S.basket.length > 0);
}

function renderBasket() {
  const n = S.basket.length;
  el.basketList.innerHTML = '';
  S.basket.forEach((b, i) => {
    const li = document.createElement('li');
    const row = document.createElement('div');
    row.className = 'item';
    const go = document.createElement('button');
    go.className = 'go';
    go.title = `${b.path}\nCliquer pour afficher cette page`;
    go.textContent = stripPdf(b.name) + ' ';
    const sm = document.createElement('small');
    sm.textContent = `p. ${b.page}`;
    go.appendChild(sm);
    go.onclick = () => showBasketPage(b);
    const up = document.createElement('button');
    up.className = 'mv'; up.textContent = '↑'; up.title = 'Monter'; up.disabled = i === 0;
    up.onclick = (e) => { e.stopPropagation(); [S.basket[i - 1], S.basket[i]] = [S.basket[i], S.basket[i - 1]]; saveBasket(); };
    const rm = document.createElement('button');
    rm.className = 'rm'; rm.textContent = '×'; rm.title = 'Retirer de la liste';
    rm.onclick = (e) => { e.stopPropagation(); S.basket.splice(i, 1); saveBasket(); };
    row.append(go, up, rm);
    li.appendChild(row);
    el.basketList.appendChild(li);
  });
  $('basket-empty').hidden = n > 0;
  $('basket-sum').textContent = n ? `${n} page${n > 1 ? 's' : ''}` : '';
  $('basket-print').textContent = n ? `Imprimer ${n} page${n > 1 ? 's' : ''}` : 'Imprimer';
  $('basket-print').disabled = !n;
  $('basket-view').disabled = !n;
  $('basket-clear').disabled = !n;
  updateBasketButtons();
}

async function showBasketPage(b) {
  const here = S.pages.findIndex((pg) => S.docs[pg.d].path === b.path && pg.p === b.page);
  if (here >= 0) { S.active = 0; goTo(here); return; }
  if (!b.dir) return;
  if (!rootOf(b.dir)) { toast('Ce document est dans un dossier qui n\u2019est plus dans la liste.'); return; }
  S.anchor = { path: b.path, page: b.page };
  S.active = 0;
  await openDir(b.dir, { keepAnchor: true });
}

// ---------- Livres « virtuels » ----------
// Au lieu d'un dossier, la liseuse peut feuilleter une liste de pages venues
// de partout : la liste à imprimer, une collection, le bac « À traiter » ou
// les post-it. Chaque page garde son document d'origine.

function virtualItems() {
  const v = S.view;
  if (!v) return [];
  if (v.kind === 'basket') return S.basket;
  if (v.kind === 'coll') return shared.collectionItems(v.id);
  if (v.kind === 'postit') return shared.postitItems();
  if (v.kind === 'todo') return shared.todoItems({ done: !!v.done });
  return [];
}

function virtualEmpty() {
  const v = S.view;
  if (v.kind === 'coll') return 'Cette collection est vide.<br><small>Sur une page, cliquez sur ♡ (touche H) pour l\u2019y ranger.</small>';
  if (v.kind === 'postit') return 'Aucun post-it.<br><small>Sur une page, cliquez sur 🟨 (touche J) pour la mettre de côté.</small>';
  if (v.kind === 'todo') return v.done ? 'Aucune page traitée pour l\u2019instant.' : 'Rien à traiter 🎉<br><small>Sur une page, cliquez sur 📥 (touche T) pour la mettre dans le bac.</small>';
  return '';
}

let virtualGen = 0;
let virtualSig = null;

/** (Re)construit le livre virtuel ; garde la page affichée si elle y est encore. */
function buildVirtualBook({ force = false } = {}) {
  if (!S.view) return;
  const items = virtualItems();
  const sig = items.map((it) => `${it.path}#${it.page}`).join('\n');
  if (!force && sig === virtualSig) { renderCrumbs(); updateMarksUI(); return; }
  virtualSig = sig;
  if (!items.length && S.view.kind === 'basket') { exitVirtual(); return; }
  const cur = S.pages[S.index] && S.docs[S.pages[S.index].d] ? { path: S.docs[S.pages[S.index].d].path, page: S.pages[S.index].p } : null;
  S.docs = items.map((b) => ({ path: b.path, name: b.name, dir: b.dir, mtime: b.mtime, size: b.size, numPages: '…' }));
  S.pages = items.map((b, i) => ({ d: i, p: b.page }));
  const n = S.pages.length;
  el.sideFoot.textContent = n ? `${n} page${n > 1 ? 's' : ''}` : '';
  renderCrumbs();
  if (!n) { S.index = 0; showEmpty(virtualEmpty()); updateRuler(); updateBasketButtons(); updateMarksUI(); return; }
  let idx = cur ? S.pages.findIndex((pg) => S.docs[pg.d].path === cur.path && pg.p === cur.page) : -1;
  if (idx < 0) idx = Math.min(S.index, n - 1);
  el.empty.hidden = true;
  goTo(idx, 0, false);
  // Nombre de pages de chaque document, pour l'en-tête « p. 2/5 ».
  const gen = ++virtualGen;
  Promise.all(S.docs.map(async (d) => { try { d.numPages = (await loadDoc(d.path)).numPages; } catch { d.numPages = '?'; } }))
    .then(() => { if (gen === virtualGen && S.view) renderSpread(); });
}

function enterVirtual(view) {
  closePopovers();
  el.basket.hidden = true;
  el.menu.hidden = true;
  if (!S.view) { S.saved = { anchor: S.anchor, mode: S.mode }; S.index = 0; }
  else if (S.view.kind !== view.kind || S.view.id !== view.id) S.index = 0;
  S.view = view;
  virtualSig = null;
  S.loadGen++; // abandonne un chargement de dossier en cours
  S.active = 0;
  el.empty.hidden = true;
  // Les post-it s'ouvrent directement à plusieurs pages, pour comparer.
  if (view.kind === 'postit' && S.mode === 1) { S.saved.autoMode = true; setMode(2, { remember: false }); }
  renderTree();
  renderMarksSide();
  buildVirtualBook({ force: true });
  el.stage.focus();
}

/** Quitte le livre virtuel (sans rouvrir de dossier). */
function dropVirtual() {
  if (!S.view) return;
  S.view = null;
  virtualSig = null;
  ++virtualGen;
  if (S.saved?.autoMode) { S.saved.autoMode = false; setMode(S.saved.mode, { redraw: false }); }
  renderMarksSide();
}

async function exitVirtual() {
  if (!S.view) return;
  const saved = S.saved;
  dropVirtual();
  if (S.dir) { S.anchor = saved?.anchor || null; await openDir(S.dir, { keepAnchor: true }); }
  else { S.docs = []; S.pages = []; renderCrumbs(); renderSpread(); updateRuler(); el.sideFoot.textContent = ''; }
}

/** Retour à la source : ouvre le dossier d'origine de la page affichée, à cette page. */
async function openSource() {
  const a = activePage();
  if (!a) return;
  S.anchor = { path: a.doc.path, page: a.page };
  S.active = 0;
  dropVirtual();
  if (S.recursive && S.dir && a.doc.dir.startsWith(S.dir)) { await openDir(S.dir, { keepAnchor: true }); return; }
  await openDir(a.doc.dir, { keepAnchor: true });
}

function confirmClick(b, label, fn) {
  b.onclick = () => {
    if (b.dataset.armed) { fn(); return; }
    const old = b.textContent;
    b.dataset.armed = '1';
    b.textContent = label;
    setTimeout(() => { b.textContent = old; delete b.dataset.armed; }, 3000);
  };
}

function renderVirtualCrumbs() {
  const v = S.view;
  const n = S.pages.length;
  const btn = (label, fn, cls = 'btn small', tip = '') => {
    const b = document.createElement('button');
    b.className = cls; b.textContent = label;
    if (tip) b.title = tip;
    if (fn) b.onclick = fn;
    return b;
  };
  const title = document.createElement('span');
  title.className = 'crumb last';
  el.crumbs.appendChild(title);
  if (v.kind === 'basket') {
    title.textContent = '🖨 Vérification des pages à imprimer';
    el.crumbs.appendChild(btn(`Imprimer ${n} page${n > 1 ? 's' : ''}`, printBasket, 'btn on small'));
  } else if (v.kind === 'coll') {
    const c = shared.collection(v.id);
    if (!c) { exitVirtual(); return; }
    title.textContent = `♥ ${c.name}`;
    title.style.color = c.color;
    const sel = document.createElement('select');
    sel.title = 'Ordre des pages de la collection';
    for (const [val, lab] of [['added', 'Ordre d\u2019ajout'], ['doc', 'Date du document'], ['manual', 'Ordre manuel']]) {
      const o = document.createElement('option'); o.value = val; o.textContent = lab; sel.appendChild(o);
    }
    sel.value = c.order || 'added';
    sel.onchange = () => shared.updateCollection(c.id, { order: sel.value });
    el.crumbs.appendChild(sel);
    if ((c.order || 'added') === 'manual' && n > 1) {
      const move = (delta) => () => {
        const it = virtualItems()[S.index + S.active];
        if (it && shared.moveMember(c.id, it.key, delta)) setTimeout(() => goTo(Math.max(0, S.index + delta)), 0);
      };
      el.crumbs.append(btn('◀', move(-1), 'btn small', 'Avancer cette page dans la collection'), btn('▶', move(1), 'btn small', 'Reculer cette page dans la collection'));
    }
  } else if (v.kind === 'postit') {
    title.textContent = '🟨 Mes post-it';
    if (n) {
      el.crumbs.append(
        btn('→ ♥', () => app.convertPostit('heart'), 'btn small', 'Ranger cette page dans une collection et retirer son post-it'),
        btn('→ 📥', () => app.convertPostit('todo'), 'btn small', 'Mettre cette page dans le bac « À traiter » et retirer son post-it'),
      );
      const all = btn('Tout décoller', null, 'btn small', 'Retirer tous les post-it');
      confirmClick(all, 'Confirmer : tout décoller', () => { shared.clearPostits(); toast('Tous les post-it ont été décollés'); });
      el.crumbs.appendChild(all);
    }
  } else if (v.kind === 'todo') {
    title.textContent = v.done ? '📥 Pages traitées' : '📥 À traiter';
    el.crumbs.appendChild(btn(v.done ? 'Voir le bac' : 'Historique', () => enterVirtual({ kind: 'todo', done: !v.done }), 'btn small',
      v.done ? 'Revenir aux pages à traiter' : 'Pages déjà traitées'));
  }
  if (v.kind !== 'basket' && n) el.crumbs.appendChild(btn('↩ Ouvrir dans son dossier', openSource, 'btn small', 'Ouvrir le dossier d\u2019origine de cette page, à cette page'));
  el.crumbs.appendChild(btn(S.dir ? '← Retour au dossier' : '← Fermer', () => exitVirtual()));
}

// Choix des pages d'un document de plusieurs pages.
const picker = { doc: null, sel: new Set(), gen: 0 };

function parseRange(txt, max) {
  const out = new Set();
  for (const part of txt.split(/[,;\s]+/).filter(Boolean)) {
    const m = part.match(/^(\d+)(?:[-–à](\d+))?$/);
    if (!m) return null;
    let a = +m[1], b = m[2] ? +m[2] : a;
    if (a > b) [a, b] = [b, a];
    if (a < 1 || b > max) return null;
    for (let i = a; i <= b; i++) out.add(i);
  }
  return out;
}

function formatRange(set) {
  const n = [...set].sort((a, b) => a - b);
  const parts = [];
  for (let i = 0; i < n.length; i++) {
    let j = i;
    while (j + 1 < n.length && n[j + 1] === n[j] + 1) j++;
    parts.push(j > i ? `${n[i]}-${n[j]}` : `${n[i]}`);
    i = j;
  }
  return parts.join(', ');
}

function syncPicker(fromInput = false) {
  const n = picker.sel.size;
  $('picker-grid').querySelectorAll('.thumb').forEach((t) => {
    const on = picker.sel.has(+t.dataset.p);
    t.classList.toggle('on', on);
    t.querySelector('.tick').textContent = on ? '✓' : '';
  });
  if (!fromInput) { $('picker-range').value = formatRange(picker.sel); $('picker-range').classList.remove('bad'); }
  $('picker-sum').textContent = `${n} page${n > 1 ? 's' : ''} sur ${picker.doc.numPages}`;
  $('picker-print').textContent = n ? `Imprimer ${n} page${n > 1 ? 's' : ''} maintenant` : 'Imprimer maintenant';
  $('picker-print').disabled = !n;
}

async function openPicker() {
  const a = activePage();
  if (!a) return;
  el.menu.hidden = true; el.basket.hidden = true;
  let pdf;
  try { pdf = await loadDoc(a.doc.path); } catch { toast('Ce PDF n\u2019a pas pu être lu.'); return; }
  const doc = { ...a.doc, numPages: pdf.numPages };
  picker.doc = doc;
  picker.sel = new Set(S.basket.filter((b) => b.path === doc.path).map((b) => b.page));
  if (!picker.sel.size) picker.sel.add(a.page);
  $('picker-doc').textContent = `— ${stripPdf(doc.name)}`;
  const grid = $('picker-grid');
  grid.innerHTML = '';
  for (let p = 1; p <= doc.numPages; p++) {
    const t = document.createElement('button');
    t.className = 'thumb';
    t.dataset.p = p;
    t.title = `Page ${p}`;
    t.innerHTML = '<div class="ph"></div><span class="num"></span><span class="tick"></span>';
    t.querySelector('.num').textContent = `p. ${p}`;
    t.onclick = () => { picker.sel.has(p) ? picker.sel.delete(p) : picker.sel.add(p); syncPicker(); };
    grid.appendChild(t);
  }
  $('picker').hidden = false;
  syncPicker();
  $('picker-add').focus();
  // Vignettes, une à une.
  const gen = ++picker.gen;
  for (let p = 1; p <= doc.numPages; p++) {
    if (gen !== picker.gen) return;
    try {
      const page = await pdf.getPage(p);
      const rot = ((page.rotate || 0) + (S.rot[`${doc.path}#${p}`] || 0)) % 360;
      const base = page.getViewport({ scale: 1, rotation: rot });
      const vp = page.getViewport({ scale: 260 / base.width, rotation: rot });
      const c = document.createElement('canvas');
      c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
      await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
      if (gen !== picker.gen) return;
      grid.children[p - 1]?.querySelector('.ph')?.replaceWith(c);
    } catch { /* vignette manquante : la case reste grise */ }
  }
}

function closePicker() { picker.gen++; $('picker').hidden = true; el.stage.focus(); }

function pickerToBasket() {
  const d = picker.doc;
  const had = S.basket.filter((b) => b.path === d.path).length;
  S.basket = S.basket.filter((b) => b.path !== d.path || picker.sel.has(b.page));
  const have = new Set(S.basket.filter((b) => b.path === d.path).map((b) => b.page));
  for (const p of [...picker.sel].sort((a, b) => a - b)) {
    if (!have.has(p)) S.basket.push({ path: d.path, name: d.name, dir: d.dir, mtime: d.mtime, page: p });
  }
  closePicker();
  saveBasket();
  const n = picker.sel.size;
  toast(n ? `${n} page${n > 1 ? 's' : ''} de ce document dans la liste (${S.basket.length} en tout)` : had ? `Pages de ce document retirées de la liste (${S.basket.length})` : 'Aucune page choisie');
}

function pickerPrint() {
  const d = picker.doc;
  const items = [...picker.sel].sort((a, b) => a - b).map((p) => ({ path: d.path, name: d.name, page: p }));
  closePicker();
  printPages(items);
}

let printing = false;
let printUrls = [];

/** Dessine les pages en images nettes (≈ 200 points par pouce) puis ouvre la fenêtre d'impression. */
async function printPages(items) {
  if (printing || !items.length) return false;
  printing = true;
  toast(items.length > 1 ? `Préparation de ${items.length} pages…` : 'Préparation de l\u2019impression…', 0);
  try {
    printUrls.forEach((u) => URL.revokeObjectURL(u));
    printUrls = [];
    el.printArea.innerHTML = '';
    const failed = [];
    for (const it of items) {
      try {
        const pdf = await loadDoc(it.path);
        const page = await pdf.getPage(it.page);
        let rot = ((page.rotate || 0) + (S.rot[`${it.path}#${it.page}`] || 0)) % 360;
        let base = page.getViewport({ scale: 1, rotation: rot });
        // Une page en largeur est tournée pour remplir la feuille.
        if (base.width > base.height * 1.05) { rot = (rot + 90) % 360; base = page.getViewport({ scale: 1, rotation: rot }); }
        const scale = 2400 / Math.max(base.width, base.height);
        const vp = page.getViewport({ scale, rotation: rot });
        const canvas = document.createElement('canvas');
        canvas.width = Math.floor(vp.width);
        canvas.height = Math.floor(vp.height);
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, viewport: vp }).promise;
        const blob = await new Promise((res) => canvas.toBlob(res, 'image/png'));
        const url = URL.createObjectURL(blob);
        printUrls.push(url);
        const sheet = document.createElement('div');
        sheet.className = 'sheet';
        const img = new Image();
        img.src = url;
        img.alt = `${it.name} p. ${it.page}`;
        sheet.appendChild(img);
        el.printArea.appendChild(sheet);
        await img.decode().catch(() => {});
      } catch {
        failed.push(`${stripPdf(it.name)} p. ${it.page}`);
      }
    }
    if (!el.printArea.children.length) { toast('Ces pages n\u2019ont pas pu être préparées pour l\u2019impression.', 5000); return false; }
    el.toast.hidden = true;
    if (failed.length) toast(`Non imprimées (illisibles) : ${failed.join(', ')}`, 6000);
    await api.print();
    return true;
  } catch (e) {
    toast(`Impression impossible : ${e?.message || e}`, 6000);
    return false;
  } finally {
    printing = false;
  }
}

function printActive() {
  const a = activePage();
  if (a) printPages([{ path: a.doc.path, name: a.doc.name, page: a.page }]);
}

async function printBasket() {
  if (!S.basket.length) return;
  el.basket.hidden = true;
  const ok = await printPages([...S.basket]);
  if (ok && S.autoClear) { S.basket = []; saveBasket(); }
}

// ---------- Événements ----------
function bind() {
  $('add-root').onclick = addRoots;
  $('toggle-side').onclick = () => { S.sideHidden = !S.sideHidden; store.set('sideHidden', S.sideHidden); applySide(); setTimeout(() => renderSpread(), 220); };
  el.recursive.checked = S.recursive;
  el.recursive.onchange = () => { S.recursive = el.recursive.checked; store.set('recursive', S.recursive); if (S.dir) openDir(S.dir); };
  el.sort.value = S.sort;
  el.sort.onchange = () => { S.sort = el.sort.value; store.set('sort', S.sort); if (S.dir) openDir(S.dir, { keepAnchor: true }); };
  document.querySelectorAll('[data-mode]').forEach((b) => {
    b.classList.toggle('on', +b.dataset.mode === S.mode);
    b.onclick = () => setMode(+b.dataset.mode);
  });
  $('zoom-in').onclick = () => setZoom(S.zoom * 1.2);
  $('zoom-out').onclick = () => setZoom(S.zoom / 1.2);
  $('fit').onclick = () => { S.fit = S.fit === 'page' ? 'width' : 'page'; S.zoom = 1; store.set('fit', S.fit); renderSpread(); };
  $('rotate').onclick = rotateActive;
  $('open-orig').onclick = () => { const a = activePage(); if (a) api.openFile(a.doc.path); };
  $('reveal').onclick = () => { const a = activePage(); if (a) api.revealFile(a.doc.path); };
  $('prev').onclick = () => step(-1);
  $('next').onclick = () => step(1);
  $('prev-doc').onclick = () => jumpDoc(-1);
  $('next-doc').onclick = () => jumpDoc(1);
  $('edge-left').onclick = () => step(-1);
  $('edge-right').onclick = () => step(1);
  el.slider.oninput = () => showTip(+el.slider.value);
  el.slider.onchange = () => { el.tip.hidden = true; goTo(+el.slider.value); };
  el.slider.onpointerleave = () => { el.tip.hidden = true; };

  $('menu-btn').onclick = (e) => { e.stopPropagation(); el.basket.hidden = true; el.menu.hidden = !el.menu.hidden; };
  document.addEventListener('click', (e) => { if (!el.menu.hidden && !el.menu.contains(e.target)) el.menu.hidden = true; });
  $('opt-anim').checked = S.anim;
  $('opt-anim').onchange = (e) => { S.anim = e.target.checked; store.set('anim', S.anim); };
  $('opt-dark').onchange = (e) => { S.dark = e.target.checked; store.set('dark', S.dark); applyTheme(); };
  $('opt-full').onclick = () => api.toggleFullscreen();

  $('print-page').onclick = printActive;
  $('basket-add').onclick = toggleBasket;
  $('basket-btn').onclick = (e) => { e.stopPropagation(); el.menu.hidden = true; renderBasket(); el.basket.hidden = !el.basket.hidden; };
  document.addEventListener('click', (e) => { if (!el.basket.hidden && !e.composedPath().includes(el.basket) && e.target !== $('basket-add')) el.basket.hidden = true; });
  $('basket-print').onclick = printBasket;
  $('basket-view').onclick = () => enterVirtual({ kind: 'basket' });
  $('pick-pages').onclick = openPicker;
  $('picker-close').onclick = closePicker;
  $('picker-cancel').onclick = closePicker;
  $('picker').addEventListener('click', (e) => { if (e.target === $('picker')) closePicker(); });
  $('picker-all').onclick = () => { for (let p = 1; p <= picker.doc.numPages; p++) picker.sel.add(p); syncPicker(); };
  $('picker-none').onclick = () => { picker.sel.clear(); syncPicker(); };
  $('picker-range').oninput = (e) => {
    const r = parseRange(e.target.value, picker.doc.numPages);
    e.target.classList.toggle('bad', !r);
    if (r) { picker.sel = r; syncPicker(true); }
  };
  $('picker-range').onkeydown = (e) => { if (e.key === 'Enter') pickerToBasket(); };
  $('picker-add').onclick = pickerToBasket;
  $('picker-print').onclick = pickerPrint;
  $('basket-clear').onclick = () => { S.basket = []; saveBasket(); };
  $('basket-autoclear').checked = S.autoClear;
  $('basket-autoclear').onchange = (e) => { S.autoClear = e.target.checked; store.set('basketAutoClear', S.autoClear); };
  renderBasket();

  el.spread.addEventListener('animationend', () => el.spread.classList.remove('turn-fwd', 'turn-back'));

  // Molette et pavé tactile : tourner les pages (en mode « page entière »).
  let acc = 0, lastTurn = 0;
  el.stage.addEventListener('wheel', (e) => {
    // Ctrl ou Cmd + molette ; un pincement sur le pavé tactile d'un PC arrive aussi ici, par petits pas.
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      setZoom(S.zoom * Math.exp(-Math.max(-10, Math.min(10, e.deltaY)) / 100), { x: e.clientX, y: e.clientY });
      return;
    }
    // Une page plus large que la fenêtre défile aussi de gauche à droite, sans tourner.
    const wrap = e.target.closest?.('.page-wrap');
    if (wrap && S.zoom > 1.01 && wrap.scrollWidth > wrap.clientWidth + 1) return;
    if (S.fit === 'width' || S.zoom > 1.01) {
      // On fait défiler la page ; on tourne seulement d'un geste horizontal.
      if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
    }
    e.preventDefault();
    const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    acc += d;
    const now = Date.now();
    if (Math.abs(acc) > 60 && now - lastTurn > 280) { step(acc > 0 ? 1 : -1); acc = 0; lastTurn = now; }
  }, { passive: false });

  // Pincement à deux doigts sur le pavé tactile du Mac.
  let pinchFrom = 1;
  el.stage.addEventListener('gesturestart', (e) => { e.preventDefault(); pinchFrom = S.zoom; });
  el.stage.addEventListener('gesturechange', (e) => { e.preventDefault(); setZoom(pinchFrom * e.scale, { x: e.clientX, y: e.clientY }); });
  el.stage.addEventListener('gestureend', (e) => e.preventDefault());

  // Double-clic : agrandit l'endroit visé, puis revient à la taille normale.
  el.stage.addEventListener('dblclick', (e) => {
    if (!e.target.matches('.page-box canvas') || el.stage.classList.contains('pinning')) return;
    e.preventDefault();
    setZoom(Math.abs(S.zoom - 1) > 0.01 ? 1 : 2.5, { x: e.clientX, y: e.clientY });
  });
  initLoupe($('loupe-btn'));
  el.stage.addEventListener('scroll', () => updateLoupe(), true);

  document.addEventListener('keydown', (e) => {
    // Cmd+P / Ctrl+P : imprime la page affichée (et non la fenêtre entière).
    if (!$('picker').hidden) { if (e.key === 'Escape') closePicker(); return; }
    if ((e.metaKey || e.ctrlKey) && (e.key === 'p' || e.key === 'P')) { e.preventDefault(); printActive(); return; }
    if (e.target.matches('input, textarea, select')) { if (e.key === 'Escape') e.target.blur(); return; }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.target === el.slider && ['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    const k = e.key;
    if (['ArrowRight', 'PageDown', ' ', 'ArrowDown'].includes(k)) { if (k === 'ArrowDown' && S.fit === 'width') return; e.preventDefault(); step(e.shiftKey && k === ' ' ? -1 : 1); }
    else if (['ArrowLeft', 'PageUp', 'ArrowUp'].includes(k)) { if (k === 'ArrowUp' && S.fit === 'width') return; e.preventDefault(); step(-1); }
    else if (k === 'Home') goTo(0, -1);
    else if (k === 'End') goTo(S.pages.length - 1, 1);
    else if (k === '[') jumpDoc(-1);
    else if (k === ']') jumpDoc(1);
    else if (k === '1' || k === '2' || k === '4') setMode(+k);
    else if (k === '+' || k === '=') setZoom(S.zoom * 1.2);
    else if (k === '-') setZoom(S.zoom / 1.2);
    else if (k === '0') setZoom(1);
    else if (k === 'l' || k === 'L') toggleLoupe();
    else if (k === 'r' || k === 'R') rotateActive();
    else if (k === 'b' || k === 'B') $('toggle-side').click();
    else if (k === 'f' || k === 'F') api.toggleFullscreen();
    else if (k === 'p' || k === 'P') printActive();
    else if (k === 'a' || k === 'A') toggleBasket();
    else if (k === 's' || k === 'S') openPicker();
    else if (k === 'h' || k === 'H') $('heart-btn').click();
    else if (k === 'j' || k === 'J') $('postit-btn').click();
    else if (k === 't' || k === 'T') $('todo-btn').click();
    else if (k === 'n' || k === 'N') $('note-btn').click();
    else if (k === 'Escape') {
      const open = !el.menu.hidden || !el.basket.hidden || closePopovers();
      if (!open && loupeOn()) toggleLoupe(false);
      else if (!open && S.view) exitVirtual();
      el.menu.hidden = true; el.basket.hidden = true;
    }
  });

  let resizeT;
  window.addEventListener('resize', () => { clearTimeout(resizeT); resizeT = setTimeout(() => renderSpread(), 150); });

  // Au retour dans l'application, on regarde si des fichiers ont été ajoutés.
  window.addEventListener('focus', () => refreshOnFocus());
}

function rotateActive() {
  const a = activePage();
  if (!a) return;
  const key = `${a.doc.path}#${a.page}`;
  S.rot[key] = ((S.rot[key] || 0) + 90) % 360;
  if (!S.rot[key]) delete S.rot[key];
  store.set('rot', S.rot);
  renderSpread();
}

let lastFocusCheck = 0;
async function refreshOnFocus() {
  if (!S.dir || S.view || Date.now() - lastFocusCheck < 3000) return;
  lastFocusCheck = Date.now();
  refreshTrees();
  try {
    const list = await api.listPdfs(S.dir, S.recursive);
    const sig = (l) => l.map((d) => `${d.path}|${d.mtime}|${d.size}`).sort().join('\n');
    if (sig(list) !== sig(S.docs)) openDir(S.dir, { keepAnchor: true });
  } catch { /* dossier momentanément indisponible */ }
}

// Ce dont le module des repères (marks.js) a besoin.
const app = {
  S, el, $, toast, activePage, goTo, renderSpread, enterVirtual, exitVirtual, buildVirtualBook, openSource,
  convertPostit: () => {},
};

// ---------- Démarrage ----------
async function start() {
  applyTheme();
  applySide();
  bind();
  initMarks(app);
  shared.init();
  if (!S.roots.length) {
    const f = await api.startupFolder().catch(() => null);
    if (f) { S.roots.push(f); store.set('roots', S.roots); }
  }
  await refreshTrees();
  const last = store.get('lastDir', null);
  if (last && rootOf(last)) openDir(last);
  else if (S.roots.length) openDir(S.roots[0]);
  else renderSpread();
  el.stage.focus();
}

start();
