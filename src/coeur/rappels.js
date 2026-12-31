// Rappels de relevés : jamais avant que le relevé ait de bonnes chances d'être disponible.
import { ajouterJours, ecartJours, finDeMois, dateFr, MOIS } from './texte.js';

const DELAI_DEPART = 5;

/** Périodes d'un compte, de debut jusqu'à la dernière période terminée. */
export function periodes(rythme, debut, aujourdhui) {
  if (rythme !== 'decade' && rythme !== 'mois') return [];
  const out = [];
  let [a, m] = debut.split('-').map(Number);
  for (;;) {
    const mm = `${a}-${String(m).padStart(2, '0')}`, fdm = finDeMois(a, m);
    for (const [j1, j2] of rythme === 'decade' ? [[1, 10], [11, 20], [21, fdm]] : [[1, fdm]]) {
      const p = { debut: `${mm}-${String(j1).padStart(2, '0')}`, fin: `${mm}-${String(j2).padStart(2, '0')}` };
      if (p.fin >= aujourdhui) return out;
      if (p.fin >= debut) out.push(p);
    }
    if (++m > 12) { m = 1; a++; }
  }
}

export function nomPeriode(p) {
  const [a, m, j1] = p.debut.split('-').map(Number), j2 = Number(p.fin.slice(8));
  if (j1 === 1 && j2 >= 28) return `${MOIS[m - 1]} ${a}`;
  return `du ${j1 === 1 ? '1er' : j1} au ${dateFr(p.fin)}`;
}

/** Une période est couverte par un relevé qui se termine à sa fin (à 4 jours près) ou par des exports qui la recouvrent. */
export function estCouverte(p, releves) {
  return releves.some((r) => {
    if (!r.fin) return false;
    if (r.format === 'pdf') return Math.abs(ecartJours(r.fin, p.fin)) <= 4 || (r.debut && r.debut < p.debut && r.fin > p.fin);
    // Sans dates écrites dans le fichier, on ne connaît que la première et la dernière opération : on tolère quelques jours vides.
    const marge = r.finExplicite ? 0 : 3;
    return ajouterJours(r.fin, marge) >= p.fin && (!r.debut || r.debut <= ajouterJours(p.debut, r.debutExplicite ? 0 : 15));
  });
}

/** Délai habituel de la banque : médiane des trois derniers délais constatés. */
export function delaiConstate(releves) {
  const d = releves.filter((r) => r.recuLe && r.fin && r.finExplicite).map((r) => ({ fin: r.fin, n: ecartJours(r.fin, r.recuLe) }))
    .filter((x) => x.n >= 0 && x.n <= 15).sort((a, b) => a.fin.localeCompare(b.fin)).slice(-3).map((x) => x.n).sort((a, b) => a - b);
  return d.length === 3 ? Math.max(2, d[1]) : DELAI_DEPART;
}

/**
 * Relevés à demander aujourd'hui, un seul élément par compte.
 * reports : { compteId: date } posé par « Pas encore disponible » ; recus : { « compte|fin » : true }.
 */
export function relevesADemander({ comptes, releves, debutSuivi, aujourdhui, reports = {}, recus = {} }) {
  const out = [];
  for (const c of comptes) {
    const siens = releves.filter((r) => r.compte === c.id);
    const delai = delaiConstate(siens);
    const manquantes = periodes(c.rythme, debutSuivi, aujourdhui)
      .filter((p) => !recus[`${c.id}|${p.fin}`] && !estCouverte(p, siens) && ajouterJours(p.fin, delai) <= aujourdhui);
    if (manquantes.length && !(reports[c.id] > aujourdhui)) out.push({ compte: c, periodes: manquantes });
  }
  return out;
}

/** Compare le solde de fin d'un relevé avec le solde de départ du suivant. */
export function trousDeSolde(releves) {
  const pdf = releves.filter((r) => r.format === 'pdf' && r.soldeDebut != null && r.soldeFin != null && r.fin).sort((a, b) => a.fin.localeCompare(b.fin));
  const out = [];
  for (let i = 1; i < pdf.length; i++) if (pdf[i].soldeDebut !== pdf[i - 1].soldeFin) out.push({ avant: pdf[i - 1], apres: pdf[i], ecart: pdf[i].soldeDebut - pdf[i - 1].soldeFin });
  return out;
}

/**
 * Relevés d'un compte, mois par mois, du plus récent au plus ancien :
 * [{ mois: '2026-01', cases: [{ periode, releves, etat }] }], état : 'recu', 'manquant', 'attendu' (trop tôt pour le réclamer) ou 'aucun' (vous l'avez dit).
 */
export function relevesParMois({ compte, releves, debutSuivi, aujourdhui, recus = {} }) {
  const siens = releves.filter((r) => r.compte === compte.id && r.fin), delai = delaiConstate(siens), places = new Set(), mois = new Map();
  const ajouter = (m, c) => { if (!mois.has(m)) mois.set(m, []); mois.get(m).push(c); };
  for (const p of periodes(compte.rythme, debutSuivi, aujourdhui)) {
    const l = siens.filter((r) => !places.has(r) && (r.format === 'pdf' ? Math.abs(ecartJours(r.fin, p.fin)) <= 4 : r.fin >= p.debut && r.fin <= p.fin));
    l.forEach((r) => places.add(r));
    const etat = l.length || estCouverte(p, siens) ? 'recu' : recus[`${compte.id}|${p.fin}`] ? 'aucun' : ajouterJours(p.fin, delai) <= aujourdhui ? 'manquant' : 'attendu';
    ajouter(p.fin.slice(0, 7), { periode: p, releves: l, etat });
  }
  for (const r of siens) if (!places.has(r)) ajouter(r.fin.slice(0, 7), { periode: null, releves: [r], etat: 'recu' });
  const jour = (c) => c.periode?.fin ?? c.releves[0].fin;
  return [...mois].sort((a, b) => b[0].localeCompare(a[0])).map(([m, cases]) => ({ mois: m, cases: cases.sort((a, b) => jour(a).localeCompare(jour(b))) }));
}
