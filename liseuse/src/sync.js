// Table partagée entre ordinateurs, sans serveur.
//
// Chaque ordinateur écrit SON propre fichier dans le dossier iCloud
// (« appareils/<identifiant>.json ») et lit ceux des autres : iCloud ne voit
// donc jamais deux ordinateurs écrire le même fichier, et ne crée pas de
// copies en conflit.
//
// Le contenu est une table « clé → entrée » où chaque entrée porte sa valeur,
// l'heure de sa dernière modification et l'ordinateur qui l'a faite :
//   { v: valeur (null = supprimée), t: horodatage en ms, d: appareil }
// Pour fusionner deux tables, on garde pour chaque clé l'entrée la plus
// récente. La fusion donne le même résultat dans n'importe quel ordre : si le
// PC et le Mac modifient la même collection en même temps, les pages ajoutées
// des deux côtés sont toutes gardées (une entrée par page), et pour une même
// page c'est le dernier geste qui l'emporte.

export const FORMAT = 1;
const TOMBSTONE_DAYS = 180; // une suppression est retenue 6 mois, puis oubliée

/** Vrai si l'entrée a est plus récente que b. */
export function newer(a, b) {
  if (!a) return false;
  if (!b) return true;
  return a.t > b.t || (a.t === b.t && String(a.d) > String(b.d));
}

export class Table {
  constructor(device) {
    this.device = device;
    this.entries = new Map();
    this.clock = 0; // plus grand horodatage connu
  }

  /** Valeur d'une clé, ou undefined si absente ou supprimée. */
  get(key) {
    const e = this.entries.get(key);
    return e && e.v !== null ? e.v : undefined;
  }

  /** Modifie une clé (valeur null ou undefined = suppression). */
  set(key, value, now = Date.now()) {
    // L'horodatage dépasse toujours ce qu'on a déjà vu : un geste fait après
    // avoir reçu les changements de l'autre ordinateur l'emporte, même si
    // les horloges des deux ordinateurs ne sont pas tout à fait à l'heure.
    const t = Math.max(now, this.clock + 1);
    this.clock = t;
    this.entries.set(key, { v: value ?? null, t, d: this.device });
  }

  delete(key, now) {
    if (this.entries.has(key) && this.get(key) !== undefined) this.set(key, null, now);
  }

  /** Paires [clé, valeur] vivantes dont la clé commence par prefix. */
  *list(prefix = '') {
    for (const [k, e] of this.entries) if (e.v !== null && k.startsWith(prefix)) yield [k, e.v];
  }

  /** Fusionne des entrées venues d'ailleurs. Renvoie vrai si quelque chose a changé. */
  merge(entries) {
    let changed = false;
    for (const [k, e] of Object.entries(entries || {})) {
      if (!e || typeof e.t !== 'number') continue;
      if (newer(e, this.entries.get(k))) {
        this.entries.set(k, { v: e.v ?? null, t: e.t, d: e.d });
        changed = true;
      }
      if (e.t > this.clock) this.clock = e.t;
    }
    return changed;
  }

  /** Oublie les suppressions très anciennes. */
  prune(now = Date.now()) {
    const limit = now - TOMBSTONE_DAYS * 86400000;
    for (const [k, e] of this.entries) if (e.v === null && e.t < limit) this.entries.delete(k);
  }

  toJSON() {
    return Object.fromEntries(this.entries);
  }
}

/** Lit le contenu d'un fichier d'appareil ; renvoie null s'il est illisible. */
export function parseDeviceFile(text) {
  try {
    const o = JSON.parse(text);
    if (!o || o.app !== 'liseuse-factures' || typeof o.entries !== 'object') return null;
    return o;
  } catch {
    return null;
  }
}
