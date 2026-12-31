// Repères posés sur les pages : cœurs et collections, post-it, notes en
// marge (avec notes épinglées sur la page) et bac « À traiter ».
// Les données elles-mêmes sont dans shared.js (synchronisées par iCloud).

import { shared, COLORS, TODO_ACTIONS, TODO_STATUS } from './shared.js';

let A = null; // l'application (main.js)
const $ = (id) => document.getElementById(id);
const stripPdf = (n) => n.replace(/\.pdf$/i, '');
const plural = (n, w) => `${n} ${w}${n > 1 ? 's' : ''}`;
const fmtDue = (d) => (d ? new Date(d + 'T00:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) : '');

function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') e.className = v;
    else if (k === 'style') e.style.cssText = v;
    else if (k.startsWith('on')) e[k] = v;
    else if (v !== undefined && v !== null && v !== false) e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false) e.append(c);
  return e;
}

// ---------- Fenêtres surgissantes ----------
const pops = () => ['heart-menu', 'todo-menu', 'coll-menu'].map($);

/** Ferme les petites fenêtres ouvertes ; renvoie vrai s'il y en avait une. */
export function closePopovers() {
  let was = false;
  for (const p of pops()) if (p && !p.hidden) { p.hidden = true; was = true; }
  if (pinMode) { setPinMode(false); was = true; }
  return was;
}

function placeUnder(pop, anchor) {
  const r = anchor.getBoundingClientRect();
  pop.hidden = false;
  const w = pop.offsetWidth;
  pop.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2))}px`;
  pop.style.top = `${r.bottom + 6}px`;
  pop.style.right = 'auto';
}

// ---------- Panneau latéral : À traiter, Post-it, Collections ----------
export function renderMarksSide() {
  const box = $('marks');
  if (!box) return;
  const v = A.S.view;
  box.innerHTML = '';
  const row = (icon, label, count, view, extra = {}) => {
    const cur = v && v.kind === view.kind && (view.id === undefined || v.id === view.id);
    const r = h('div', { class: 'row special' + (cur ? ' current' : ''), title: extra.title || '' },
      h('span', { class: 'ico', style: extra.color ? `color:${extra.color}` : '' }, icon),
      h('span', { class: 'name' }, label),
      h('span', { class: 'count' + (extra.alert ? ' alert' : ''), title: extra.countTitle || '' }, String(count)));
    r.onclick = () => A.enterVirtual(view);
    if (extra.menu) {
      const m = h('button', { class: 'rm more', title: 'Renommer, changer la couleur ou supprimer' }, '⋯');
      m.onclick = (e) => { e.stopPropagation(); openCollMenu(extra.menu, m); };
      r.appendChild(m);
    }
    return r;
  };
  const todos = shared.todos().length;
  const late = shared.overdueCount();
  box.append(
    row('📥', 'À traiter', todos, { kind: 'todo' }, { alert: late > 0, countTitle: late ? `${late} en retard` : '', title: 'Pages qui demandent une action' }),
    row('🟨', 'Post-it', shared.postits().length, { kind: 'postit' }, { title: 'Pages mises de côté le temps d\u2019une consultation' }),
  );
  const add = h('button', { class: 'btn small', title: 'Créer une collection' }, '+');
  add.onclick = (e) => { e.stopPropagation(); openCollMenu(null, add); };
  box.append(h('div', { class: 'side-sub' }, h('span', {}, 'Collections'), add));
  const colls = shared.collections();
  if (!colls.length) box.append(h('p', { class: 'hint small-text' }, 'Aucune collection. Le cœur ♡ (touche H) range une page dans une collection.'));
  for (const c of colls) box.append(row('♥', c.name, shared.memberCount(c.id), { kind: 'coll', id: c.id }, { color: c.color, menu: c.id }));
}

// Création, renommage, couleur et suppression d'une collection.
let collEdit = null; // identifiant de la collection modifiée, ou null pour une nouvelle

function openCollMenu(id, anchor) {
  const pop = $('coll-menu');
  collEdit = id;
  const c = id ? shared.collection(id) : null;
  $('coll-title').textContent = c ? 'Collection' : 'Nouvelle collection';
  $('coll-name').value = c ? c.name : '';
  let color = c ? c.color : COLORS[shared.collections().length % COLORS.length];
  const sw = $('coll-colors');
  sw.innerHTML = '';
  for (const col of COLORS) {
    const b = h('button', { type: 'button', class: 'swatch' + (col === color ? ' on' : ''), style: `background:${col}`, title: 'Couleur' });
    b.onclick = () => { color = col; sw.querySelectorAll('.swatch').forEach((x) => x.classList.toggle('on', x === b)); };
    sw.appendChild(b);
  }
  pop.dataset.color = color;
  $('coll-ok').onclick = () => {
    const name = $('coll-name').value.trim();
    if (!name) { $('coll-name').focus(); return; }
    if (collEdit) shared.updateCollection(collEdit, { name, color });
    else {
      const nid = shared.addCollection(name, color);
      if (pop.dataset.forPage) { const a = A.activePage(); if (a) shared.setMember(nid, a.doc, a.page, true); }
    }
    pop.hidden = true;
  };
  const del = $('coll-del');
  del.hidden = !c;
  del.textContent = 'Supprimer';
  delete del.dataset.armed;
  del.onclick = () => {
    if (!del.dataset.armed) {
      del.dataset.armed = '1';
      del.textContent = `Confirmer (${plural(shared.memberCount(id), 'page')} retirée${shared.memberCount(id) > 1 ? 's' : ''})`;
      return;
    }
    shared.deleteCollection(id);
    pop.hidden = true;
    if (A.S.view?.kind === 'coll' && A.S.view.id === id) A.exitVirtual();
    A.toast('Collection supprimée (les PDF ne sont pas touchés)');
  };
  delete pop.dataset.forPage;
  for (const p of pops()) if (p !== pop) p.hidden = true;
  placeUnder(pop, anchor);
  if (anchor.closest('#sidebar')) { pop.style.left = `${anchor.getBoundingClientRect().right + 8}px`; pop.style.top = `${Math.min(window.innerHeight - pop.offsetHeight - 8, anchor.getBoundingClientRect().top - 10)}px`; }
  $('coll-name').focus();
  $('coll-name').select();
}

// ---------- Cœur : ranger la page dans des collections ----------
/** Rend active la case (en mode 2 ou 4 pages) qui contient cet élément. */
function activateCellOf(elem) {
  const cell = elem.closest('.cell[data-i]');
  if (!cell) return;
  const k = +cell.dataset.i - A.S.index;
  if (k !== A.S.active) {
    A.S.active = k;
    A.el.spread.querySelectorAll('.cell').forEach((c, j) => c.classList.toggle('active', j === k));
    updateMarksUI({ cells: false });
  }
}

const pageLabel = (a) => `${stripPdf(a.doc.name)} · p. ${a.page}`;

function heartClick(anchor = $('heart-btn')) {
  const a = A.activePage();
  if (!a) return;
  const pop = $('heart-menu');
  if (!pop.hidden && anchor === $('heart-btn')) { pop.hidden = true; return; }
  if (!shared.collections().length) shared.addCollection('Favoris');
  // Un premier clic range la page dans la dernière collection utilisée.
  if (!shared.collectionsOf(a.doc.path, a.page).length) {
    const id = shared.lastCollection();
    shared.setMember(id, a.doc, a.page, true);
    A.toast(`Page rangée dans « ${shared.collection(id).name} »`);
  }
  for (const p of pops()) if (p !== pop) p.hidden = true;
  renderHeartMenu();
  placeUnder(pop, anchor);
}

function renderHeartMenu() {
  const a = A.activePage();
  const list = $('heart-list');
  list.innerHTML = '';
  if (!a) { $('heart-menu').hidden = true; return; }
  $('heart-page').textContent = pageLabel(a);
  $('heart-none').onclick = () => {
    for (const id of shared.collectionsOf(a.doc.path, a.page)) shared.setMember(id, a.doc, a.page, false);
    $('heart-menu').hidden = true;
    A.toast('Page retirée de toutes les collections');
  };
  $('heart-none').disabled = !shared.collectionsOf(a.doc.path, a.page).length;
  for (const c of shared.collections()) {
    const on = shared.inCollection(c.id, a.doc.path, a.page);
    const cb = h('input', { type: 'checkbox' });
    cb.checked = on;
    cb.onchange = () => shared.setMember(c.id, a.doc, a.page, cb.checked);
    list.append(h('label', { class: 'check coll-check' }, cb, h('span', { class: 'dot', style: `background:${c.color}` }), c.name));
  }
}

// ---------- Post-it ----------
function postitClick() {
  const a = A.activePage();
  if (!a) return;
  const on = shared.togglePostit(a.doc, a.page);
  const n = shared.postits().length;
  A.toast(on ? `Post-it collé (${n})` : `Post-it décollé (${n})`, 2600, on && n > 1 && A.S.view?.kind !== 'postit' ? { label: 'Voir mes post-it', fn: () => A.enterVirtual({ kind: 'postit' }) } : null);
}

function convertPostit(kind) {
  const a = A.activePage();
  if (!a) return;
  if (kind === 'heart') {
    if (!shared.collections().length) shared.addCollection('Favoris');
    const id = shared.lastCollection();
    shared.setMember(id, a.doc, a.page, true);
    shared.removePostit(a.doc.path, a.page);
    A.toast(`Page rangée dans « ${shared.collection(id).name} », post-it retiré`);
  } else {
    if (!shared.todo(a.doc.path, a.page)) shared.setTodo(a.doc, a.page, {});
    shared.removePostit(a.doc.path, a.page);
    A.toast('Page mise dans le bac « À traiter », post-it retiré');
  }
}

let remindedFor = '';
function remindPostits() {
  const exp = shared.expiringPostits();
  const sig = exp.map((p) => p.key).join('|');
  if (!exp.length || sig === remindedFor) return;
  remindedFor = sig;
  A.toast(`${exp.length > 1 ? `${exp.length} post-it expirent` : '1 post-it expire'} dans moins de 24 heures`, 9000,
    { label: 'Voir', fn: () => A.enterVirtual({ kind: 'postit' }) });
}

// ---------- Bac « À traiter » ----------
function todoClick(anchor = $('todo-btn')) {
  const a = A.activePage();
  if (!a) return;
  const pop = $('todo-menu');
  if (!pop.hidden && anchor === $('todo-btn')) { pop.hidden = true; return; }
  if (!shared.todo(a.doc.path, a.page)) {
    shared.setTodo(a.doc, a.page, {});
    A.toast('Page mise dans le bac « À traiter »');
  }
  for (const p of pops()) if (p !== pop) p.hidden = true;
  renderTodoMenu();
  placeUnder(pop, anchor);
}

function renderTodoMenu() {
  const a = A.activePage();
  const t = a && shared.todo(a.doc.path, a.page);
  const pop = $('todo-menu');
  if (!t) { pop.hidden = true; return; }
  $('todo-page').textContent = pageLabel(a);
  const acts = $('todo-actions');
  acts.innerHTML = '';
  for (const act of TODO_ACTIONS) {
    const b = h('button', { type: 'button', class: 'btn small' + (t.action === act ? ' on' : '') }, act);
    b.onclick = () => { shared.setTodo(a.doc, a.page, { action: act }); $('todo-custom').value = ''; };
    acts.appendChild(b);
  }
  const custom = $('todo-custom');
  if (document.activeElement !== custom) custom.value = TODO_ACTIONS.includes(t.action) ? '' : t.action;
  custom.onchange = () => { const v = custom.value.trim(); if (v) shared.setTodo(a.doc, a.page, { action: v }); };
  const due = $('todo-due');
  due.value = t.due || '';
  due.onchange = () => shared.setTodo(a.doc, a.page, { due: due.value || null });
  $('todo-due-clear').onclick = () => shared.setTodo(a.doc, a.page, { due: null });
  const st = $('todo-status');
  st.innerHTML = '';
  for (const [k, lab] of Object.entries(TODO_STATUS)) {
    const b = h('button', { type: 'button', class: 'btn small' + (t.status === k ? ' on' : '') }, lab);
    b.onclick = () => {
      shared.setTodo(a.doc, a.page, { status: k });
      if (k === 'done') { pop.hidden = true; A.toast('Page traitée : elle quitte le bac (retrouvable dans l\u2019historique)'); }
    };
    st.appendChild(b);
  }
  $('todo-remove').onclick = () => { shared.setTodo(a.doc, a.page, null); pop.hidden = true; A.toast('Page retirée du bac'); };
  $('todo-ok').onclick = () => { pop.hidden = true; };
}

// ---------- Notes en marge et notes épinglées ----------
let notesOpen = false;
let notesFor = null; // { path, page } de la page dont la note est affichée
let noteT = null;
let pinMode = false;

function noteClick() {
  notesOpen = !notesOpen;
  applyNotesPane();
  if (notesOpen) setTimeout(() => $('np-text').focus(), 50);
}

function applyNotesPane() {
  $('notes-pane').hidden = !notesOpen;
  A.el.stage.classList.toggle('notes-open', notesOpen);
  if (!notesOpen) setPinMode(false);
  syncNotesPane(true);
  setTimeout(() => A.renderSpread(), 30);
}

function flushNote() {
  if (noteT) { clearTimeout(noteT.t); noteT.fn(); noteT = null; }
}

function syncNotesPane(force = false) {
  if (!notesOpen) return;
  const a = A.activePage();
  const same = a && notesFor && notesFor.path === a.doc.path && notesFor.page === a.page;
  if (!same) flushNote();
  const ta = $('np-text');
  if (!a) { notesFor = null; ta.value = ''; ta.disabled = true; $('np-page').textContent = ''; $('np-pins').innerHTML = ''; return; }
  ta.disabled = false;
  notesFor = { path: a.doc.path, page: a.page, doc: a.doc };
  const n = shared.note(a.doc.path, a.page) || { text: '', pins: [] };
  $('np-page').textContent = `${stripPdf(a.doc.name)} · p. ${a.page}`;
  if (force || !same || document.activeElement !== ta) ta.value = n.text || '';
  const list = $('np-pins');
  if (!force && same && list.contains(document.activeElement)) return;
  list.innerHTML = '';
  (n.pins || []).forEach((p, i) => {
    const inp = h('input', { type: 'text', placeholder: 'Texte de la note épinglée', spellcheck: 'true' });
    inp.value = p.text || '';
    inp.dataset.pin = p.id;
    inp.oninput = () => editPin(p.id, inp.value);
    const rm = h('button', { class: 'rm', title: 'Supprimer cette note épinglée' }, '×');
    rm.onclick = () => removePin(p.id);
    list.append(h('li', {}, h('span', { class: 'pin-num' }, String(i + 1)), inp, rm));
  });
  $('np-pins-empty').hidden = !!(n.pins || []).length;
  $('np-clear').hidden = !shared.note(a.doc.path, a.page);
}

function noteInput() {
  if (!notesFor) return;
  const target = { ...notesFor };
  const text = $('np-text').value;
  clearTimeout(noteT?.t);
  const fn = () => { const cur = shared.note(target.path, target.page) || {}; shared.setNote(target.doc, target.page, { text, pins: cur.pins || [] }); };
  noteT = { fn, t: setTimeout(() => { noteT = null; fn(); }, 600) };
}

function editPin(id, text) {
  if (!notesFor) return;
  const target = { ...notesFor };
  clearTimeout(noteT?.t);
  const fn = () => {
    const cur = shared.note(target.path, target.page) || { text: '', pins: [] };
    shared.setNote(target.doc, target.page, { pins: (cur.pins || []).map((p) => (p.id === id ? { ...p, text } : p)) });
  };
  noteT = { fn, t: setTimeout(() => { noteT = null; fn(); }, 600) };
}

function removePin(id) {
  flushNote();
  if (!notesFor) return;
  const cur = shared.note(notesFor.path, notesFor.page) || { text: '', pins: [] };
  shared.setNote(notesFor.doc, notesFor.page, { pins: (cur.pins || []).filter((p) => p.id !== id) });
  syncNotesPane(true);
}

function setPinMode(on) {
  pinMode = on;
  A.el.stage.classList.toggle('pinning', on);
  $('np-pin').classList.toggle('on', on);
  if (on) A.toast('Cliquez sur la page, à l\u2019endroit où poser la note (Échap pour annuler)', 5000);
}

// Rotation à l'écran : passage des coordonnées de la page affichée à celles
// de la page d'origine, et inversement (fractions de 0 à 1).
function toNative(x, y, r) {
  if (r === 90) return [y, 1 - x];
  if (r === 180) return [1 - x, 1 - y];
  if (r === 270) return [1 - y, x];
  return [x, y];
}
function toDisplay(x, y, r) {
  if (r === 90) return [1 - y, x];
  if (r === 180) return [1 - x, 1 - y];
  if (r === 270) return [y, 1 - x];
  return [x, y];
}

function placePin(e) {
  const box = e.target.closest('.page-box');
  const cell = e.target.closest('.cell');
  if (!box || !cell) return;
  e.stopPropagation();
  e.preventDefault();
  const i = +cell.dataset.i;
  const pg = A.S.pages[i];
  if (!pg) return;
  const doc = A.S.docs[pg.d];
  const canvas = box.querySelector('canvas');
  const r = canvas.getBoundingClientRect();
  const dx = (e.clientX - r.left) / r.width, dy = (e.clientY - r.top) / r.height;
  if (dx < 0 || dx > 1 || dy < 0 || dy > 1) return;
  const [x, y] = toNative(dx, dy, +box.dataset.urot || 0);
  flushNote();
  const cur = shared.note(doc.path, pg.p) || { text: '', pins: [] };
  const id = Math.random().toString(36).slice(2, 9);
  // La note est créée avec un texte provisoire pour ne pas disparaître tout de suite.
  shared.setNote(doc, pg.p, { pins: [...(cur.pins || []), { id, x, y, text: '' }], text: cur.text || '' });
  setPinMode(false);
  A.toast('Note épinglée : écrivez son texte dans le volet de droite', 2500);
  const k = i - A.S.index;
  if (k !== A.S.active) { A.S.active = k; A.el.spread.querySelectorAll('.cell').forEach((c, j) => c.classList.toggle('active', j === k)); }
  syncNotesPane(true);
  setTimeout(() => $('np-pins').querySelector(`input[data-pin="${id}"]`)?.focus(), 30);
}

/** Pastilles des notes épinglées, posées sur la page dessinée. */
export function drawPins(box, doc, page) {
  box.querySelectorAll('.pin').forEach((p) => p.remove());
  const n = shared.note(doc.path, page);
  const r = +box.dataset.urot || 0;
  (n?.pins || []).forEach((p, i) => {
    const [x, y] = toDisplay(p.x, p.y, r);
    const dot = h('button', { class: 'pin', style: `left:${x * 100}%;top:${y * 100}%`, title: p.text || 'Note épinglée (vide)' }, String(i + 1));
    dot.onclick = (e) => {
      e.stopPropagation();
      const cell = box.closest('.cell');
      const k = +cell.dataset.i - A.S.index;
      if (k !== A.S.active) { A.S.active = k; A.el.spread.querySelectorAll('.cell').forEach((c, j) => c.classList.toggle('active', j === k)); }
      if (!notesOpen) { notesOpen = true; applyNotesPane(); }
      syncNotesPane(true);
      setTimeout(() => $('np-pins').querySelector(`input[data-pin="${p.id}"]`)?.focus(), 60);
    };
    box.appendChild(dot);
  });
}

// ---------- Indicateurs sur les pages et la réglette ----------

/** Pastilles d'en-tête (collections, post-it, à traiter, note) et post-it jaune. */
export function decorateCell(cell, doc, page) {
  const marks = cell.querySelector('.marks');
  if (!marks) return;
  marks.innerHTML = '';
  for (const id of shared.collectionsOf(doc.path, page)) {
    const c = shared.collection(id);
    marks.append(h('button', { class: 'mk heart', style: `color:${c.color}`, title: `Collection « ${c.name} » (cliquer pour modifier ou retirer)`,
      onclick: (e) => { e.stopPropagation(); activateCellOf(e.target); heartClick(e.target); } }, '♥'));
  }
  const t = shared.todo(doc.path, page);
  if (t && t.status !== 'done') {
    const late = shared.isOverdue(t);
    marks.append(h('button', { class: 'mk todo' + (late ? ' late' : ''), title: `À traiter : ${t.action}${t.due ? ` avant le ${fmtDue(t.due)}` : ''} (${TODO_STATUS[t.status]}) — cliquer pour modifier ou retirer`,
      onclick: (e) => { e.stopPropagation(); activateCellOf(e.target); todoClick(e.target); } },
      `📥 ${t.action}${t.due ? ' · ' + fmtDue(t.due) : ''}${t.status === 'doing' ? ' · en cours' : ''}`));
  } else if (t) marks.append(h('span', { class: 'mk done', title: 'Traitée' }, '✓ traitée'));
  const n = shared.note(doc.path, page);
  if (n) marks.append(h('button', { class: 'mk', title: `${n.text || 'Notes épinglées'}\n(cliquer pour ouvrir la note)`,
    onclick: (e) => { e.stopPropagation(); activateCellOf(e.target); if (!notesOpen) { notesOpen = true; applyNotesPane(); } syncNotesPane(true); } }, '📝'));
  const wrap = cell.querySelector('.page-wrap');
  const p = shared.postit(doc.path, page);
  let flag = wrap.querySelector('.postit-flag');
  if (p && !flag) {
    flag = h('div', { class: 'postit-flag', title: 'Post-it (cliquer pour le décoller)' }, 'post-it');
    flag.onclick = (e) => { e.stopPropagation(); shared.removePostit(doc.path, page); };
    wrap.appendChild(flag);
  } else if (!p && flag) flag.remove();
  const box = wrap.querySelector('.page-box');
  if (box) drawPins(box, doc, page);
}

let tickSig = '';
/** Petits repères de couleur sur la réglette : cœurs, post-it, à traiter, notes. */
export function markTicks() {
  const box = $('mticks');
  if (!box) return;
  const { pages, docs } = A.S;
  const n = pages.length;
  const sig = `${shared.version}|${n}|${A.S.loadGen}|${A.S.view?.kind}|${docs[0]?.path}|${docs.length}`;
  if (sig === tickSig) return;
  tickSig = sig;
  if (n < 2 || n > 20000) { box.innerHTML = ''; return; }
  // Couleur de chaque page marquée, par référence partagée.
  const colorOf = new Map();
  const put = (pk, col) => { if (!colorOf.has(pk)) colorOf.set(pk, col); };
  for (const c of shared.collections()) for (const m of shared.members(c.id)) put(`${m.ref}#${m.page}`, c.color);
  for (const t of shared.todos()) put(`${t.ref}#${t.page}`, '#2f80c9');
  for (const p of shared.postits()) put(`${p.ref}#${p.page}`, '#e8c300');
  for (const [, v] of shared.live('n:')) put(`${v.ref}#${v.page}`, '#8a94a3');
  if (!colorOf.size) { box.innerHTML = ''; return; }
  const refs = new Map();
  let html = '';
  pages.forEach((pg, i) => {
    const path = docs[pg.d].path;
    let ref = refs.get(path);
    if (!ref) { ref = shared.refOf(path); refs.set(path, ref); }
    const col = colorOf.get(`${ref}#${pg.p}`);
    if (col) html += `<b style="left:${(i / (n - 1)) * 100}%;background:${col}"></b>`;
  });
  box.innerHTML = html;
}

/** Met à jour tout ce qui montre les repères, sans redessiner les pages. */
export function updateMarksUI({ cells = true } = {}) {
  if (!A) return;
  const a = A.activePage();
  const cols = a ? shared.collectionsOf(a.doc.path, a.page) : [];
  const hb = $('heart-btn');
  hb.textContent = cols.length ? '♥' : '♡';
  hb.style.color = cols.length ? shared.collection(cols[0]).color : '';
  hb.classList.toggle('marked', !!cols.length);
  hb.title = cols.length ? `Dans : ${cols.map((id) => shared.collection(id).name).join(', ')} (H pour modifier)` : 'Cœur : ranger cette page dans une collection (H)';
  const pi = a && shared.postit(a.doc.path, a.page);
  $('postit-btn').classList.toggle('on-yellow', !!pi);
  $('postit-btn').title = pi ? 'Décoller le post-it de cette page (J)' : 'Post-it : mettre cette page de côté (J)';
  const t = a && shared.todo(a.doc.path, a.page);
  $('todo-btn').classList.toggle('on', !!t && t.status !== 'done');
  const n = a && shared.note(a.doc.path, a.page);
  $('note-btn').classList.toggle('on', notesOpen);
  $('note-btn').classList.toggle('has', !!n);
  for (const id of ['heart-btn', 'postit-btn', 'todo-btn', 'note-btn']) $(id).disabled = !a;
  if (cells) {
    A.el.spread.querySelectorAll('.cell[data-i]').forEach((cell) => {
      const pg = A.S.pages[+cell.dataset.i];
      if (pg) decorateCell(cell, A.S.docs[pg.d], pg.p);
    });
    markTicks();
  }
  if (!$('heart-menu').hidden) renderHeartMenu();
  if (!$('todo-menu').hidden) renderTodoMenu();
  syncNotesPane();
}

// ---------- Réglages : synchronisation et durée des post-it ----------
const fmtTime = (ms) => new Date(ms).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
const fmtWhen = (ms) => {
  const d = new Date(ms);
  return d.toDateString() === new Date().toDateString() ? `à ${fmtTime(ms)}` : `le ${d.toLocaleDateString('fr-FR')}`;
};

export function renderSyncInfo() {
  const box = $('sync-info');
  if (!box) return;
  const i = shared.info, st = shared.status;
  box.innerHTML = '';
  if (i.local) {
    box.append(h('div', { class: 'warn' }, '⚠ iCloud Drive est introuvable sur cet ordinateur : les cœurs, post-it et notes restent sur cet ordinateur seulement. Indiquez le dossier iCloud Drive ci-dessous.'));
  } else {
    box.append(h('div', {}, '☁︎ Partagé par iCloud Drive, dossier « Liseuse de factures »'));
    box.title = i.dataDir;
  }
  if (st.state === 'error') box.append(h('div', { class: 'warn' }, `Écriture impossible : ${st.message}`));
  else if (st.at) box.append(h('div', {}, `Dernière synchronisation ${fmtWhen(st.at)}${shared.dirty ? ' (changements en attente)' : ''}`));
  const others = shared.devices;
  if (others.length) box.append(h('div', {}, `Autres ordinateurs : ${others.map((d) => `${d.name} (${d.alive ? 'ouvert' : `vu ${fmtWhen(d.heartbeat)}`})`).join(', ')}`));
  $('sync-auto').hidden = !i.custom;
  $('opt-postit').value = String(shared.postitDays());
}

// ---------- Mise en place ----------
export function initMarks(app) {
  A = app;
  app.convertPostit = convertPostit;
  $('heart-btn').onclick = (e) => { e.stopPropagation(); heartClick(); };
  $('postit-btn').onclick = postitClick;
  $('todo-btn').onclick = (e) => { e.stopPropagation(); todoClick(); };
  $('note-btn').onclick = noteClick;
  $('np-close').onclick = () => { notesOpen = false; applyNotesPane(); };
  $('np-text').oninput = noteInput;
  $('np-text').onblur = flushNote;
  $('np-pin').onclick = () => setPinMode(!pinMode);
  const clear = $('np-clear');
  clear.onclick = () => {
    if (!notesFor) return;
    if (!clear.dataset.armed) {
      clear.dataset.armed = '1';
      clear.textContent = 'Confirmer l\u2019effacement';
      setTimeout(() => { delete clear.dataset.armed; clear.textContent = '🗑 Effacer la note'; }, 3000);
      return;
    }
    clearTimeout(noteT?.t); noteT = null;
    shared.setNote(notesFor.doc, notesFor.page, { text: '', pins: [] });
    delete clear.dataset.armed; clear.textContent = '🗑 Effacer la note';
    syncNotesPane(true);
    A.toast('Note et notes épinglées effacées');
  };
  $('heart-new').onsubmit = (e) => {
    e.preventDefault();
    const name = $('heart-new-name').value.trim();
    const a = A.activePage();
    if (!name || !a) return;
    const id = shared.addCollection(name);
    shared.setMember(id, a.doc, a.page, true);
    $('heart-new-name').value = '';
  };
  $('coll-name').onkeydown = (e) => { if (e.key === 'Enter') $('coll-ok').click(); };
  $('coll-cancel').onclick = () => { $('coll-menu').hidden = true; };
  // Un clic ailleurs ferme les petites fenêtres.
  document.addEventListener('click', (e) => {
    for (const p of pops()) if (!p.hidden && !e.composedPath().includes(p)) p.hidden = true;
  });
  // Pose d'une note épinglée : clic sur la page.
  A.el.stage.addEventListener('click', (e) => { if (pinMode) placePin(e); }, true);

  $('opt-postit').onchange = (e) => shared.setPostitDays(+e.target.value);
  $('sync-now').onclick = async () => { await shared.pull(); await shared.push(); const n = await shared.relink(); A.toast(n ? `Synchronisation faite, ${n} fichier${n > 1 ? 's' : ''} déplacé${n > 1 ? 's' : ''} retrouvé${n > 1 ? 's' : ''}` : 'Synchronisation faite'); };
  $('sync-pick').onclick = async () => {
    const p = await (await import('./api.js')).api.pickFolder('Choisir le dossier iCloud Drive');
    if (p) { await shared.setIcloudRoot(p); A.toast('Dossier iCloud Drive enregistré'); }
  };
  $('sync-auto').onclick = () => shared.setIcloudRoot(null);

  shared.version = 0;
  shared.onChange((kind) => {
    if (kind === 'status') { renderSyncInfo(); return; }
    shared.version++;
    renderMarksSide();
    if (A.S.view && A.S.view.kind !== 'basket') A.buildVirtualBook();
    else updateMarksUI();
    renderSyncInfo();
  });
  renderMarksSide();
  renderSyncInfo();
  setTimeout(remindPostits, 4000);
  // Repères des PDF déplacés ou renommés : recherche au démarrage, puis toutes les 20 minutes.
  const relink = async () => {
    const n = await shared.relink();
    if (n) A.toast(`${n} fichier${n > 1 ? 's' : ''} marqué${n > 1 ? 's' : ''} déplacé${n > 1 ? 's' : ''} ou renommé${n > 1 ? 's' : ''} : repères rattachés à leur nouvelle place`, 7000);
  };
  setTimeout(relink, 6000);
  setInterval(relink, 20 * 60 * 1000);
  setInterval(remindPostits, 30 * 60 * 1000);
}
