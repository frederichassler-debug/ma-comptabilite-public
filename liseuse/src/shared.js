// Données de l'utilisateur partagées entre ses ordinateurs par iCloud :
// collections et cœurs, post-it, notes en marge, pages « à traiter ».
//
// Une page est désignée par son chemin RELATIF à iCloud Drive (le chemin
// complet n'est pas le même sur le PC et sur le Mac) et son numéro de page.
// Les PDF eux-mêmes ne sont jamais modifiés.

import { api } from './api.js';
import { Table, FORMAT, parseDeviceFile } from './sync.js';

const SYNC_FOLDER = 'Liseuse de factures';
const ALIVE_MS = 5 * 60 * 1000;   // un ordinateur qui n'a rien écrit depuis 5 min est considéré fermé
const HEARTBEAT_MS = 2 * 60 * 1000;
const PULL_MS = 30 * 1000;

export const COLORS = ['#d64545', '#e07a2e', '#d9a400', '#3c9a5f', '#2f80c9', '#7b5cc4', '#c2508f', '#6b7684'];
export const TODO_ACTIONS = ['Répondre', 'Payer', 'Appeler', 'Classer'];
export const TODO_STATUS = { todo: 'À traiter', doing: 'En cours', done: 'Fait' };

const ls = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* plein */ } },
};

const randomId = (n = 10) => {
  const a = new Uint8Array(n);
  crypto.getRandomValues(a);
  return [...a].map((b) => (b % 36).toString(36)).join('');
};

const isWin = (p) => /^[a-zA-Z]:[\\/]/.test(p) || p.startsWith('\\\\');
const norm = (p) => p.replace(/\\/g, '/').replace(/\/+$/, '');

function parentDir(p) {
  const i = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'));
  return i > 0 ? p.slice(0, i) : p;
}

function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

class Shared {
  constructor() {
    this.device = ls.get('deviceId', null);
    if (!this.device) { this.device = `${randomId(6)}-${Date.now().toString(36)}`; ls.set('deviceId', this.device); }
    this.session = randomId(8);
    this.table = new Table(this.device);
    this.listeners = new Set();
    this.devices = []; // autres ordinateurs vus : { name, heartbeat, closed }
    this.status = { state: 'init', message: '' };
    this.dirty = false;
    this.pushT = null;
    this.closing = false;
    this.info = { icloudRoot: null, dataDir: null, local: true, deviceName: '' };
  }

  // ---------- Démarrage, lecture et écriture ----------

  async init() {
    let def = { icloud_root: null, local_dir: null, device_name: '' };
    try { def = await api.syncDefaults(); } catch { /* mode essai */ }
    this.defaults = def;
    this.applyLocation();
    // Données gardées dans le navigateur au cas où le dossier serait inaccessible au démarrage.
    this.table.merge(ls.get('sharedCache', {}));
    this.emit();
    await this.pull({ startup: true });
    this.push();
    setInterval(() => this.pull(), PULL_MS);
    setInterval(() => this.push(), HEARTBEAT_MS);
    window.addEventListener('focus', () => this.pull());
    api.onClose(() => this.close());
  }

  /** Calcule où sont iCloud Drive et le dossier des données. */
  applyLocation() {
    const def = this.defaults || {};
    const custom = ls.get('icloudRoot', null);
    const root = custom || def.icloud_root || null;
    const s = root && isWin(root) ? '\\' : '/';
    this.info = {
      icloudRoot: root,
      dataDir: root ? root.replace(/[\\/]+$/, '') + s + SYNC_FOLDER : def.local_dir,
      local: !root,
      custom: !!custom,
      deviceName: def.device_name || 'Cet ordinateur',
    };
  }

  /** L'utilisateur indique lui-même le dossier iCloud Drive (null = détection automatique). */
  async setIcloudRoot(path) {
    ls.set('icloudRoot', path || null);
    this.applyLocation();
    await this.pull();
    this.dirty = true;
    await this.push();
    this.emit();
  }

  async pull({ startup = false } = {}) {
    if (!this.info.dataDir) return;
    let texts;
    try {
      texts = await api.syncRead(this.info.dataDir);
    } catch (e) {
      this.status = { state: 'error', message: String(e?.message || e) };
      this.emit('status');
      return;
    }
    let changed = false;
    const now = Date.now();
    const devices = [];
    let othersAlive = false;
    for (const text of texts) {
      const f = parseDeviceFile(text);
      if (!f) continue;
      if (f.device === this.device) { if (this.table.merge(f.entries)) changed = true; continue; }
      if (this.table.merge(f.entries)) changed = true;
      const alive = !f.closed && now - (f.heartbeat || 0) < ALIVE_MS;
      if (alive) othersAlive = true;
      devices.push({ name: f.deviceName || 'Autre ordinateur', heartbeat: f.heartbeat || 0, alive });
    }
    this.devices = devices.sort((a, b) => b.heartbeat - a.heartbeat);
    // Post-it « jusqu'à la fermeture » : ils disparaissent quand l'appli a été
    // fermée sur tous les ordinateurs.
    if (startup && !othersAlive) {
      for (const [k, v] of [...this.table.list('p:')]) if (v.sess) { this.table.delete(k); changed = true; this.dirty = true; }
    }
    if (this.expirePostits()) changed = true;
    this.status = { state: 'ok', message: '', at: now };
    if (changed) { this.saveCache(); this.emit(); } else this.emit('status');
  }

  saveCache() { ls.set('sharedCache', this.table.toJSON()); }

  /** Enregistre un changement et prévoit l'écriture du fichier. */
  touch() {
    this.dirty = true;
    this.saveCache();
    clearTimeout(this.pushT);
    this.pushT = setTimeout(() => this.push(), 1200);
    this.emit();
  }

  async push({ closed = false } = {}) {
    if (!this.info.dataDir) return;
    clearTimeout(this.pushT);
    this.table.prune();
    const body = JSON.stringify({
      app: 'liseuse-factures',
      format: FORMAT,
      device: this.device,
      deviceName: this.info.deviceName,
      session: this.session,
      heartbeat: Date.now(),
      closed,
      entries: this.table.toJSON(),
    });
    try {
      await api.syncWrite(this.info.dataDir, this.device, body);
      this.dirty = false;
      this.status = { state: 'ok', message: '', at: Date.now() };
    } catch (e) {
      this.status = { state: 'error', message: String(e?.message || e) };
    }
    this.emit('status');
  }

  async close() {
    if (this.closing) return;
    this.closing = true;
    await this.push({ closed: true });
  }

  onChange(fn) { this.listeners.add(fn); }
  emit(kind = 'data') { for (const fn of this.listeners) fn(kind); }

  /** Valeur d'une clé, sauf si le repère a été rattaché ailleurs (fichier déplacé). */
  g(key) { const v = this.table.get(key); return v && !v.movedTo ? v : undefined; }

  *live(prefix) { for (const [k, v] of this.table.list(prefix)) if (!v.movedTo) yield [k, v]; }

  /**
   * Retrouve les PDF marqués qui ont été renommés ou déplacés (par exemple
   * « Factures » rangé dans « Comptabilité ») et y rattache leurs repères.
   * En cas de doute entre plusieurs fichiers, rien n'est rattaché. L'ancien
   * repère est gardé (marqué « movedTo ») pour pouvoir revenir en arrière.
   */
  async relink() {
    const groups = new Map();
    for (const prefix of ['m:', 'n:', 't:', 'p:']) {
      for (const [k, v] of this.live(prefix)) {
        if (!v.ref) continue;
        if (!groups.has(v.ref)) groups.set(v.ref, { v, keys: [] });
        groups.get(v.ref).keys.push(k);
      }
    }
    const wanted = [];
    for (const [ref, { v }] of groups) {
      const path = this.pathOf(ref);
      if (path) wanted.push({ id: ref, path, name: v.name || '', size: v.size || 0, fp: v.fp || null });
    }
    if (!wanted.length) return 0;
    const root = this.info.icloudRoot;
    const roots = ls.get('roots', []);
    const search = root ? [root, ...roots.filter((r) => this.refOf(r + '/x').startsWith('abs:'))] : roots;
    let found;
    try { found = await api.relinkFiles(search, wanted); } catch { return 0; }
    let n = 0;
    for (const r of found || []) {
      const oldRef = r.id;
      const newRef = this.refOf(r.path);
      if (newRef === oldRef || !groups.has(oldRef)) continue;
      for (const k of groups.get(oldRef).keys) {
        const v = this.table.get(k);
        if (!v || v.movedTo) continue;
        const nk = k.replace(`${oldRef}#`, `${newRef}#`);
        if (!this.g(nk)) this.table.set(nk, { ...v, ref: newRef, name: r.name });
        this.table.set(k, { ...v, movedTo: newRef });
      }
      n++;
    }
    if (n) this.touch();
    return n;
  }

  // ---------- Désignation des pages ----------

  /** Référence partagée d'un fichier : relative à iCloud Drive quand c'est possible. */
  refOf(path) {
    const root = this.info.icloudRoot;
    if (root) {
      const r = norm(root), p = norm(path);
      const ci = isWin(root) || !/^\/(home|mnt)\//.test(r); // Windows et Mac ignorent la casse
      const head = p.slice(0, r.length);
      if ((ci ? head.toLowerCase() === r.toLowerCase() : head === r) && p[r.length] === '/') return 'ic:' + p.slice(r.length + 1);
    }
    return 'abs:' + path;
  }

  /** Chemin complet, sur cet ordinateur, d'une référence. */
  pathOf(ref) {
    if (ref.startsWith('abs:')) return ref.slice(4);
    const root = this.info.icloudRoot;
    if (!root || !ref.startsWith('ic:')) return null;
    const s = isWin(root) ? '\\' : '/';
    return root.replace(/[\\/]+$/, '') + s + ref.slice(3).split('/').join(s);
  }

  pk(path, page) { return `${this.refOf(path)}#${page}`; }

  /** Infos gardées avec chaque repère pour pouvoir l'afficher ailleurs. */
  meta(doc, page) {
    return { ref: this.refOf(doc.path), page, name: doc.name, mtime: doc.mtime || 0, size: doc.size || 0 };
  }

  /** Transforme une valeur enregistrée en page affichable dans un livre. */
  item(v, extra = {}) {
    const path = this.pathOf(v.ref);
    if (!path) return null;
    return { path, name: v.name, dir: parentDir(path), mtime: v.mtime, size: v.size, page: v.page, ...extra };
  }

  async addFingerprint(key, path) {
    try {
      const fp = await api.fingerprint(path);
      const v = this.g(key);
      if (fp && v && !v.fp) { this.table.set(key, { ...v, fp }); this.touch(); }
    } catch { /* fichier momentanément illisible */ }
  }

  // ---------- Collections et cœurs ----------

  collections() {
    return [...this.live('c:')]
      .map(([k, v]) => ({ id: k.slice(2), ...v }))
      .sort((a, b) => (a.created || 0) - (b.created || 0));
  }

  collection(id) { const v = this.g('c:' + id); return v ? { id, ...v } : null; }

  addCollection(name, color) {
    const id = randomId(8);
    const n = this.collections().length;
    this.table.set('c:' + id, { name: name.trim() || 'Sans nom', color: color || COLORS[n % COLORS.length], created: Date.now(), order: 'added' });
    this.touch();
    return id;
  }

  updateCollection(id, patch) {
    const v = this.g('c:' + id);
    if (!v) return;
    this.table.set('c:' + id, { ...v, ...patch });
    this.touch();
  }

  deleteCollection(id) {
    this.table.delete('c:' + id);
    for (const [k] of [...this.table.list(`m:${id}|`)]) this.table.delete(k);
    this.touch();
  }

  /** Identifiants des collections qui contiennent cette page. */
  collectionsOf(path, page) {
    const pk = this.pk(path, page);
    return this.collections().filter((c) => this.g(`m:${c.id}|${pk}`)).map((c) => c.id);
  }

  inCollection(id, path, page) { return !!this.g(`m:${id}|${this.pk(path, page)}`); }

  setMember(id, doc, page, on) {
    const key = `m:${id}|${this.pk(doc.path, page)}`;
    if (on) {
      if (this.g(key)) return;
      const members = this.members(id);
      const pos = members.length ? Math.max(...members.map((m) => m.pos || 0)) + 1 : 1;
      this.table.set(key, { ...this.meta(doc, page), added: Date.now(), pos });
      ls.set('lastCollection', id);
      this.addFingerprint(key, doc.path);
    } else this.table.delete(key);
    this.touch();
  }

  members(id) {
    return [...this.live(`m:${id}|`)].map(([k, v]) => ({ key: k, ...v }));
  }

  memberCount(id) { let n = 0; for (const _ of this.live(`m:${id}|`)) n++; return n; }

  /** Pages d'une collection, dans l'ordre choisi pour elle. */
  collectionItems(id) {
    const c = this.collection(id);
    const order = c?.order || 'added';
    const list = this.members(id);
    if (order === 'doc') list.sort((a, b) => (a.mtime - b.mtime) || (a.page - b.page));
    else if (order === 'manual') list.sort((a, b) => (a.pos || 0) - (b.pos || 0) || a.added - b.added);
    else list.sort((a, b) => a.added - b.added);
    return list.map((m) => this.item(m, { key: m.key })).filter(Boolean);
  }

  /** Déplace une page d'une collection (ordre manuel) d'un cran. */
  moveMember(id, key, delta) {
    const items = this.collectionItems(id);
    const i = items.findIndex((it) => it.key === key);
    const j = i + delta;
    if (i < 0 || j < 0 || j >= items.length) return false;
    [items[i], items[j]] = [items[j], items[i]];
    items.forEach((it, n) => { const v = this.g(it.key); if (v && v.pos !== n + 1) this.table.set(it.key, { ...v, pos: n + 1 }); });
    this.touch();
    return true;
  }

  lastCollection() {
    const id = ls.get('lastCollection', null);
    return id && this.collection(id) ? id : this.collections()[0]?.id || null;
  }

  // ---------- Post-it ----------

  postitDays() { const d = this.g('s:postitDays'); return d === undefined ? 7 : d; }

  setPostitDays(days) { this.table.set('s:postitDays', days); this.touch(); }

  postit(path, page) { return this.g('p:' + this.pk(path, page)); }

  togglePostit(doc, page) {
    const key = 'p:' + this.pk(doc.path, page);
    if (this.g(key)) { this.table.delete(key); this.touch(); return false; }
    const days = this.postitDays();
    this.table.set(key, { ...this.meta(doc, page), added: Date.now(), exp: days ? Date.now() + days * 86400000 : 0, sess: !days });
    this.touch();
    return true;
  }

  removePostit(path, page) { this.table.delete('p:' + this.pk(path, page)); this.touch(); }

  postits() {
    return [...this.live('p:')].map(([k, v]) => ({ key: k, ...v })).sort((a, b) => a.added - b.added);
  }

  postitItems() { return this.postits().map((p) => this.item(p, { key: p.key })).filter(Boolean); }

  clearPostits() { for (const [k] of [...this.live('p:')]) this.table.delete(k); this.touch(); }

  expirePostits() {
    const now = Date.now();
    let changed = false;
    for (const [k, v] of [...this.table.list('p:')]) if (v.exp && v.exp < now) { this.table.delete(k); changed = true; this.dirty = true; }
    return changed;
  }

  /** Post-it qui expirent dans les prochaines 24 heures. */
  expiringPostits() {
    const soon = Date.now() + 86400000;
    return this.postits().filter((p) => p.exp && p.exp < soon);
  }

  // ---------- Notes en marge ----------

  note(path, page) { return this.g('n:' + this.pk(path, page)); }

  setNote(doc, page, patch) {
    const key = 'n:' + this.pk(doc.path, page);
    const cur = this.g(key) || { ...this.meta(doc, page), text: '', pins: [] };
    const next = { ...cur, ...patch, updated: Date.now() };
    if (!next.text.trim() && !(next.pins || []).length) this.table.delete(key);
    else this.table.set(key, next);
    this.touch();
  }

  // ---------- Bac « À traiter » ----------

  todo(path, page) { return this.g('t:' + this.pk(path, page)); }

  setTodo(doc, page, patch) {
    const key = 't:' + this.pk(doc.path, page);
    if (patch === null) { this.table.delete(key); this.touch(); return; }
    const cur = this.g(key) || { ...this.meta(doc, page), action: TODO_ACTIONS[0], due: null, status: 'todo', created: Date.now() };
    const next = { ...cur, ...patch };
    if (patch.status === 'done' && cur.status !== 'done') next.doneAt = Date.now();
    if (patch.status && patch.status !== 'done') delete next.doneAt;
    this.table.set(key, next);
    this.touch();
  }

  todos({ done = false } = {}) {
    const list = [...this.live('t:')].map(([k, v]) => ({ key: k, ...v })).filter((t) => (t.status === 'done') === done);
    if (done) return list.sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
    const today = startOfToday();
    const due = (t) => (t.due ? new Date(t.due + 'T00:00:00').getTime() : Infinity);
    return list.sort((a, b) => {
      const la = due(a) < today, lb = due(b) < today;
      if (la !== lb) return la ? -1 : 1; // en retard d'abord
      return due(a) - due(b) || a.created - b.created;
    });
  }

  todoItems(opts) { return this.todos(opts).map((t) => this.item(t, { key: t.key })).filter(Boolean); }

  overdueCount() {
    const today = startOfToday();
    return this.todos().filter((t) => t.due && new Date(t.due + 'T00:00:00').getTime() < today).length;
  }

  isOverdue(t) { return !!(t && t.status !== 'done' && t.due && new Date(t.due + 'T00:00:00').getTime() < startOfToday()); }
}

export const shared = new Shared();
