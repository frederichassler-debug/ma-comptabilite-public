// Une facture rangée au mauvais endroit : la passer de Pro à Perso ou à la SCI, ou l'inverse. Rien n'est touché ici, on dit seulement où elle va.
import { normaliser } from './texte.js';

export const FAMILLES = { Pro: 'professionnelle', Perso: 'personnelle', SCI: 'de la SCI' };
const parties = (r) => r.split(/[\\/]/);

/** « Pro/2026/EDF/x.pdf » → « Pro » ; null hors des trois dossiers. */
export function familleDe(relatif) { const p = parties(relatif); return p.length > 1 ? Object.keys(FAMILLES).find((f) => normaliser(f) === normaliser(p[0])) ?? null : null; }

/**
 * relatifs : la pièce et ses exemplaires, dans Factures ; dossiers : ceux de Factures, tels qu'ils s'écrivent sur le disque ;
 * fichiers : tous ceux de Factures. Rend [{ de, vers }], sans jamais viser un nom déjà pris.
 * L'année est celle du dossier où la pièce se trouvait, sinon celle de sa date.
 */
export function deplacements({ relatifs, famille, dossiers, fichiers, date }) {
  const cle = (r) => normaliser(r.replaceAll('\\', '/')), pris = new Set(fichiers.map(cle));
  const haut = dossiers.find((d) => normaliser(d) === normaliser(famille)) ?? famille;
  return relatifs.map((r) => {
    const p = parties(r), nom = p.at(-1), annee = p.slice(0, -1).find((d) => /^(19|20)\d{2}$/.test(d)) ?? date?.slice(0, 4);
    const base = [haut, ...(annee ? [annee] : [])].join('/'), racine = nom.replace(/\.pdf$/i, '');
    let vers = `${base}/${nom}`;
    for (let n = 2; pris.has(cle(vers)); n++) vers = `${base}/${racine} (${n}).pdf`;
    pris.add(cle(vers));
    return { de: p.join('/'), vers };
  });
}
