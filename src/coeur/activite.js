// Onglet Activité : consultations, payé, absences, primes et prévision. Règles pures, sans écran ni fichier.
// Montants en centimes, dates « AAAA-MM-JJ », mois « AAAA-MM ». Uniquement des totaux : jamais un nom de patient.
import { MOIS, ajouterJours, finDeMois } from './texte.js';

export const SORTES = { vacances: 'Vacances', formation: 'Formation', absence: 'Absence' };
export const MOMENTS = { jour: 'Journée entière', matin: 'Matin', apresmidi: 'Après-midi' };
export const REGLEMENTS = { cb: 'Cartes', vir: 'Virements', esp: 'Espèces', aut: 'Autres' };
export const ACTES = { con: 'Consultations', vis: 'Visites', tec: 'Actes techniques', div: 'Autres' };
export const CHAMPS_MOIS = ['recettes', 'facture', 'paye', ...Object.keys(REGLEMENTS), ...Object.keys(ACTES)];

export const activiteInitiale = () => ({
  journees: {}, mois: {}, absences: {}, primes: {}, patienteles: {}, objectifs: {},
  // Demi-journées de consultation d'une semaine normale, de lundi (1) à vendredi (5) : matin, puis après-midi.
  reglages: { delai: 3, semaine: { 1: [true, true], 2: [true, true], 3: [true, false], 4: [true, true], 5: [false, false] } },
});

/** Événements du journal propres à l'onglet. Une valeur vide (null) efface la précédente. */
export function appliquerActivite(a, ev) {
  switch (ev.type) {
    case 'activite-journee':
      if (ev.annule) delete a.journees[ev.date];
      else a.journees[ev.date] = ev.sans ? { sans: true } : { recettes: ev.recettes, facture: ev.facture };
      break;
    case 'activite-mois': {
      const m = { ...a.mois[ev.mois] };
      for (const k of CHAMPS_MOIS) if (k in ev.valeurs) { if (ev.valeurs[k] == null) delete m[k]; else m[k] = ev.valeurs[k]; }
      if ('paye' in ev.valeurs) m.payeLe = ev.le ?? ev.t.slice(0, 10);
      a.mois[ev.mois] = m;
      break;
    }
    case 'activite-absence':
      if (ev.annule) delete a.absences[ev.absence];
      else a.absences[ev.absence] = { id: ev.absence, sorte: ev.sorte, debut: ev.debut, fin: ev.fin, moment: ev.moment ?? 'jour' };
      break;
    case 'activite-prime':
      if (ev.annule) delete a.primes[ev.prime];
      else a.primes[ev.prime] = { ...a.primes[ev.prime], ...ev.valeurs };
      break;
    case 'activite-patientele': a.patienteles[ev.annee] = { ...a.patienteles[ev.annee], ...ev.valeurs }; break;
    case 'activite-objectif': if (ev.montant) a.objectifs[ev.annee] = ev.montant; else delete a.objectifs[ev.annee]; break;
    case 'activite-reglage': Object.assign(a.reglages, ev.valeurs); break;
  }
}

// ---------- Calendrier ----------

const p2 = (n) => String(n).padStart(2, '0');
export const cleMois = (annee, i) => `${annee}-${p2(i + 1)}`;
export const jourSemaine = (d) => new Date(`${d}T00:00:00Z`).getUTCDay();
const finMois = (m) => `${m}-${p2(finDeMois(Number(m.slice(0, 4)), Number(m.slice(5))))}`;
const ecartMois = (a, b) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7));

const feries = new Map();
/** Jours fériés de métropole. */
export function joursFeries(annee) {
  if (feries.has(annee)) return feries.get(annee);
  const a = annee % 19, b = Math.floor(annee / 100), c = annee % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), n = h + l - 7 * m + 114;
  const paques = `${annee}-${p2(Math.floor(n / 31))}-${p2((n % 31) + 1)}`;
  const s = new Set([...['01-01', '05-01', '05-08', '07-14', '08-15', '11-01', '11-11', '12-25'].map((x) => `${annee}-${x}`), ...[1, 39, 50].map((x) => ajouterJours(paques, x))]);
  feries.set(annee, s);
  return s;
}

/** Demi-journées de consultation prévues ce jour-là : [matin, après-midi], jours fériés retirés. */
export function demisDuJour(a, d) { return joursFeries(Number(d.slice(0, 4))).has(d) ? [false, false] : a.reglages.semaine[jourSemaine(d)] ?? [false, false]; }

const absenceDe = (absences, d, matin) => absences.find((x) => x.debut <= d && d <= x.fin && (x.moment === 'jour' || (x.moment === 'matin') === matin));

/** Demi-journées travaillées et absences d'un mois. essais : absences seulement supposées, pour voir. */
export function calendrierMois(a, mois, essais = []) {
  const absences = [...Object.values(a.absences), ...essais], parSorte = { vacances: 0, formation: 0, absence: 0 }, jours = new Set();
  let travaillees = 0, absentes = 0;
  for (let j = `${mois}-01`, fin = finMois(mois); j <= fin; j = ajouterJours(j, 1)) {
    demisDuJour(a, j).forEach((prevue, k) => {
      if (!prevue) return;
      const x = absenceDe(absences, j, k === 0);
      if (!x) { travaillees++; return; }
      absentes++; parSorte[x.sorte]++; jours.add(j);
    });
  }
  const semaine = Object.values(a.reglages.semaine).flat().filter(Boolean).length, sortes = Object.keys(parSorte).filter((k) => parSorte[k]);
  const n = semaine && absentes % semaine === 0 ? absentes / semaine : 0;
  const duree = !absentes ? '' : n ? `${n} sem.` : `${jours.size} jour${jours.size > 1 ? 's' : ''}`;
  return { travaillees, absentes, parSorte, duree, nature: !absentes ? '' : sortes.length > 1 ? 'absences' : sortes[0] };
}

// ---------- Mois et années ----------

/** Bilan d'un mois. Le total recopié d'HelloDoc fait foi ; à défaut, la somme des saisies du soir. */
export function bilanMois(a, mois, aujourdhui) {
  const s = a.mois[mois] ?? {}, soirs = Object.entries(a.journees).filter(([d, j]) => d.startsWith(mois) && !j.sans).map(([, j]) => j);
  const somme = (k) => (soirs.length ? soirs.reduce((t, j) => t + j[k], 0) : null);
  const facture = s.facture ?? somme('facture'), recettes = s.recettes ?? (s.facture == null ? somme('recettes') : null), paye = s.paye ?? null;
  const courant = aujourdhui.slice(0, 7), reste = facture != null && paye != null ? facture - paye : null;
  const age = ecartMois(mois, courant), etat = reste == null ? null : reste <= 0 ? 'solde' : age > a.reglages.delai ? 'impaye' : 'encaisser';
  return { ...s, mois, facture, recettes, paye, reste, etat, age, soirs: soirs.length, sommeSoirs: somme('facture'), desSoirs: s.facture == null && soirs.length > 0, enCours: age === 0, aVenir: age < 0, clos: age > 0 };
}

export const bilanAnnee = (a, annee, aujourdhui) => MOIS.map((_, i) => bilanMois(a, cleMois(annee, i), aujourdhui));

export function anneesConnues(a, aujourdhui) {
  const l = [...Object.keys(a.mois).filter((m) => Object.keys(a.mois[m]).some((k) => k !== 'payeLe')), ...Object.keys(a.journees), ...Object.values(a.primes).filter((p) => p.recu != null && p.mois).map((p) => p.mois)];
  return [...new Set([aujourdhui, ...l].map((x) => Number(x.slice(0, 4))))].sort();
}

/** Sans aucune absence notée dans une année, on ne sait pas combien de demi-journées ont vraiment été travaillées. */
export const absencesNotees = (a, annee) => Object.values(a.absences).some((x) => x.debut.slice(0, 4) <= String(annee) && x.fin.slice(0, 4) >= String(annee));

const demis = (n) => `${n} demi-journée${n > 1 ? 's' : ''}`;
const enEuros = (c) => `${String(Math.round(c / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f')}\u00a0€`;

/** Pourquoi ce mois monte ou baisse, par rapport au même mois de l'année d'avant. */
export function explication(a, mois, aujourdhui) {
  const an = Number(mois.slice(0, 4)), avant = `${an - 1}${mois.slice(4)}`, m = bilanMois(a, mois, aujourdhui), p = bilanMois(a, avant, aujourdhui);
  if (m.facture == null || m.aVenir) return '';
  if (m.enCours) return 'Mois en cours';
  if (!p.facture) return `Pas de chiffre pour ${MOIS[Number(mois.slice(5)) - 1]} ${an - 1}`;
  if (Math.abs(m.facture - p.facture) <= p.facture * 0.03) return 'Stable';
  const sens = m.facture < p.facture ? -1 : 1, titre = sens < 0 ? 'En baisse' : 'En hausse';
  const inconnues = [an - 1, an].filter((x) => !absencesNotees(a, x));
  if (inconnues.length) return `${titre} de ${Math.round((Math.abs(m.facture - p.facture) / p.facture) * 100)}\u00a0% ; vos absences de ${inconnues.join(' et ')} ne sont pas notées`;
  const c = calendrierMois(a, mois), d = calendrierMois(a, avant), ecart = c.travaillees - d.travaillees, dates = ecart + c.absentes - d.absentes, raisons = [];
  if (ecart * sens > 0) {
    for (const k of Object.keys(SORTES)) { const n = (d.parSorte[k] - c.parSorte[k]) * sens; if (n > 0) raisons.push(`${demis(n)} ${k === 'absence' ? 'd’absence' : `de ${k}`} ${sens < 0 ? 'de plus' : 'de moins'}`); }
    if (dates * sens > 0) raisons.push(`${demis(dates * sens)} de consultation ${sens < 0 ? 'de moins' : 'de plus'} au calendrier`);
  }
  if (c.travaillees && d.travaillees) {
    const x = m.facture / c.travaillees, y = p.facture / d.travaillees;
    if ((x / y - 1) * sens > 0.05) raisons.push(`${enEuros(Math.abs(x - y))} ${sens < 0 ? 'de moins' : 'de plus'} par demi-journée`);
  }
  return `${titre} : ${raisons.join(' et ') || (sens < 0 ? 'léger recul de l’activité' : 'légère hausse de l’activité')}`;
}

// ---------- Primes ----------

// Forfait médecin traitant, barème en vigueur depuis le 1er janvier 2026 (ameli.fr, « Le nouveau forfait médecin traitant »).
export const TRANCHES = [
  { cle: 'a', nom: 'Moins de 7 ans', sans: 1500, ald: 5500 },
  { cle: 'b', nom: '7 à 74 ans', sans: 500, ald: 5500 },
  { cle: 'c', nom: '75 à 79 ans', sans: 1500, ald: 5500 },
  { cle: 'd', nom: '80 ans et plus', sans: 5500, ald: 10000 },
];
const NON_VU = 500, C2S = 1000, PREVENTION = 500;
export const DONUM_MAX = 294000;

/** Forfait de l'année, d'après la patientèle au 31 décembre d'avant ; null si elle n'est pas saisie. */
export function forfaitMedecinTraitant(p) {
  if (!p || !TRANCHES.some((t) => p[`${t.cle}Sans`] || p[`${t.cle}Ald`])) return null;
  const socle = TRANCHES.reduce((s, t) => s + (p[`${t.cle}Sans`] ?? 0) * t.sans + (p[`${t.cle}Ald`] ?? 0) * t.ald, 0) + (p.nonVus ?? 0) * NON_VU;
  // Ameli applique les majorations au socle ; elles s'ajoutent entre elles et ne portent pas ici sur la complémentaire santé solidaire.
  return Math.round(socle * (1 + (p.zone === false ? 0 : 0.1) + (p.ans67 ? 0.1 : 0))) + (p.c2s ?? 0) * C2S;
}

/** Primes d'une année : celles du calendrier d'Ameli (depuis 2026), puis celles que vous avez ajoutées. */
export function primesAnnee(a, annee) {
  const l = [], p = a.patienteles[annee] ?? {}, ajoute = (id, nom, mois, estime, quand) => l.push({ id, nom, mois, estime, quand, recu: a.primes[id]?.recu ?? null, prevue: true });
  if (annee >= 2026) {
    const total = forfaitMedecinTraitant(p), part = total == null ? null : Math.round(total / 4);
    // En 2026, année de mise en place, les deux premières parts ont été versées en juin.
    (annee === 2026 ? [6, 6, 9, 11] : [4, 6, 9, 11]).forEach((m, i) => ajoute(`${annee}-fmt-${i + 1}`, `Forfait médecin traitant, ${i + 1}${i ? 'e' : 're'} part`, cleMois(annee, m - 1), total == null ? null : i < 3 ? part : total - 3 * part));
  }
  if (annee >= 2027) {
    ajoute(`${annee}-prevention`, 'Prévention', cleMois(annee, 3), p.prevention != null ? p.prevention * PREVENTION : null);
    ajoute(`${annee}-donum`, 'Donum (équipement numérique)', cleMois(annee, 5), p.donum ?? null, `1er semestre ${annee}, mois à confirmer`);
  }
  for (const [id, x] of Object.entries(a.primes)) if (x.nom && x.mois?.startsWith(String(annee))) l.push({ id, nom: x.nom, mois: x.mois, estime: null, recu: x.recu ?? null, prevue: false });
  return l.sort((x, y) => x.mois.localeCompare(y.mois));
}
const total = (l) => l.reduce((s, x) => s + (x ?? 0), 0);
export const primesRecues = (a, annee) => total(primesAnnee(a, annee).map((p) => p.recu));

// ---------- Prévision ----------

/** Payé attendu d'un mois : le vrai s'il a eu le temps d'arriver, sinon le facturé corrigé de votre part habituelle d'impayés. */
function payeAttendu(m, taux) {
  if (m.facture == null) return m.paye;
  if (m.paye != null && (m.etat === 'solde' || m.etat === 'impaye')) return m.paye;
  return Math.max(m.paye ?? 0, Math.round(m.facture * taux));
}

/** Part du facturé finalement payée, sur les mois assez anciens. */
export function tauxPaye(a, aujourdhui) {
  const l = Object.keys(a.mois).map((m) => bilanMois(a, m, aujourdhui)).filter((m) => m.age > a.reglages.delai && m.facture && m.paye != null);
  const f = total(l.map((m) => m.facture));
  return f ? Math.min(1, total(l.map((m) => m.paye)) / f) : 1;
}

/**
 * Prévision d'une année. Un mois à venir = demi-journées prévues × ce qu'a rapporté une demi-journée du même mois
 * des deux années d'avant ; si leurs absences ne sont pas notées, moyenne simple de ces mois.
 */
export function prevision(a, annee, aujourdhui, essais = []) {
  const taux = tauxPaye(a, aujourdhui);
  const mois = MOIS.map((_, i) => {
    const cle = cleMois(annee, i), m = bilanMois(a, cle, aujourdhui), cal = calendrierMois(a, cle, essais);
    if (m.clos && (m.facture != null || m.paye != null)) return { ...m, ...cal, facture: m.facture, paye: payeAttendu(m, taux), reel: m.paye != null && m.etat !== 'encaisser', source: 'reel' };
    const refs = [annee - 1, annee - 2].map((x) => ({ x, m: bilanMois(a, cleMois(x, i), aujourdhui), c: calendrierMois(a, cleMois(x, i)) })).filter((r) => r.m.clos && r.m.facture != null);
    const moyenne = (l, f) => l.reduce((s, r) => s + f(r), 0) / l.length;
    if (!refs.length) return { ...m, ...cal, facture: null, paye: null, reel: false, source: null };
    const precis = refs.every((r) => absencesNotees(a, r.x) && r.c.travaillees);
    const f = (g) => Math.round(precis ? moyenne(refs, (r) => g(r) / r.c.travaillees) * cal.travaillees : moyenne(refs, g));
    return { ...m, ...cal, facture: f((r) => r.m.facture), paye: f((r) => payeAttendu(r.m, taux)), parDemi: precis ? Math.round(moyenne(refs, (r) => payeAttendu(r.m, taux) / r.c.travaillees)) : null, reel: false, source: precis ? 'demis' : 'moyenne' };
  });
  const primes = primesAnnee(a, annee), honoraires = total(mois.map((m) => m.paye)), sommePrimes = total(primes.map((p) => p.recu ?? p.estime));
  return { mois, primes, honoraires, sommePrimes, total: honoraires + sommePrimes, facture: total(mois.map((m) => m.facture)), dejaPaye: total(mois.filter((m) => m.source === 'reel').map((m) => m.paye)), primesRecues: total(primes.map((p) => p.recu)), manquants: mois.filter((m) => m.paye == null).length, objectif: a.objectifs[annee] ?? null };
}

/** Moyenne facturée par jour de la semaine, sur les trois derniers mois de saisies du soir. */
export function journeeMoyenne(a, aujourdhui) {
  const debut = ajouterJours(aujourdhui, -91), l = Object.entries(a.journees).filter(([d, j]) => !j.sans && d > debut && d <= aujourdhui);
  return ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'].map((nom, k) => { const x = l.filter(([d]) => jourSemaine(d) === k).map(([, j]) => j); return { nom, k, jours: x.length, facture: x.length ? Math.round(total(x.map((j) => j.facture)) / x.length) : 0, recettes: x.length ? total(x.map((j) => j.recettes)) / x.length : 0 }; })
    .filter((x) => x.jours).sort((x, y) => (x.k || 7) - (y.k || 7));
}

// ---------- Ce qu'il reste à saisir ----------

export function jourDeConsultation(a, d) {
  const l = Object.values(a.absences);
  return demisDuJour(a, d).some((prevue, k) => prevue && !absenceDe(l, d, k === 0));
}

/** Soirs à saisir, du plus ancien au plus récent. Rien avant votre première saisie ; la journée même, seulement le soir. */
export function soirsASaisir(a, aujourdhui, heure) {
  const premier = Object.keys(a.journees).sort()[0], out = [];
  if (!premier) return out;
  for (let d = [premier, ajouterJours(aujourdhui, -14)].sort().at(-1); d < aujourdhui || (d === aujourdhui && heure >= 17); d = ajouterJours(d, 1)) if (!a.journees[d] && jourDeConsultation(a, d) && a.mois[d.slice(0, 7)]?.facture == null) out.push(d);
  return out;
}

/** Mois récents dont le payé est à remettre à jour, une fois par mois. Les mois plus vieux que votre délai ne sont plus réclamés. */
export function payesAMettreAJour(a, aujourdhui) {
  const courant = aujourdhui.slice(0, 7), l = [];
  for (let i = 1; i <= a.reglages.delai; i++) {
    const d = new Date(Date.UTC(Number(courant.slice(0, 4)), Number(courant.slice(5)) - 1 - i, 1)).toISOString().slice(0, 7), m = bilanMois(a, d, aujourdhui);
    if (m.facture != null && m.etat !== 'solde' && !(m.payeLe >= `${courant}-01`)) l.push(m);
  }
  return l;
}
