// Repères de la Liseuse (cœurs, post-it, notes, à traiter) : suivre une facture que le programme a renommée ou changée de dossier.
const cle = (c) => c.normalize('NFC').replaceAll('\\', '/');

/**
 * Nouvelle place de chaque document marqué, d'après ce que le programme a lui-même déplacé.
 * marques : [{ id, path }] ; lots : [{ annule, actions: [{ de, vers, garder, original, etat }] }] ;
 * factures, originaux : dossiers complets ; fichiers : chemins présents sur le disque.
 */
export function suivre({ marques, lots, factures, originaux, fichiers }) {
  const presents = new Map(fichiers.map((c) => [cle(c), c])), sous = (d, r) => cle(`${d}/${r}`), vers = new Map();
  for (const l of lots) for (const a of l.actions) {
    if (a.garder) continue; // une copie : l'original n'a pas bougé
    const annule = l.annule || a.etat === 'annule', [de, a2] = [sous(factures, a.de), sous(factures, a.vers)];
    if (annule) { vers.set(a2, de); if (vers.get(de) === a2) vers.delete(de); } else { vers.set(de, a2); if (vers.get(a2) === de) vers.delete(a2); }
    // La copie mise de côté n'est jamais la bonne place d'un repère.
    if (a.original) vers.set(sous(originaux, a.original), annule ? de : a2);
  }
  const garde = `${cle(originaux)}/`, out = [];
  for (const { id, path } of marques) {
    const depart = cle(path);
    if (presents.has(depart) && !depart.startsWith(garde)) continue;
    const vus = new Set();
    let c = depart;
    while (vers.has(c) && !vus.has(c)) { vus.add(c); c = vers.get(c); if (presents.has(c)) break; }
    if (c !== depart && presents.has(c)) out.push({ id, path: presents.get(c), name: c.split('/').pop() });
  }
  return out;
}
export const estOriginal = (chemin, originaux) => cle(chemin).startsWith(`${cle(originaux)}/`);
