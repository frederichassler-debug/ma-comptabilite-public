// Écrans de l'onglet Activité, d'après la maquette. Les calculs sont dans coeur/activite.js.
import { MOIS, ajouterJours, dateFr, dateCourte, ecartJours, euros, lireMontant } from './coeur/texte.js';
import { ACTES, DONUM_MAX, MOMENTS, REGLEMENTS, SORTES, TRANCHES, absencesNotees, anneesConnues, bilanAnnee, bilanMois, calendrierMois, cleMois, explication, forfaitMedecinTraitant, jourDeConsultation, jourSemaine, journeeMoyenne, payesAMettreAJour, prevision, primesAnnee, primesRecues, soirsASaisir } from './coeur/activite.js';

const VUES = { annee: 'Année', mois: 'Mois par mois', toutes: 'Toutes les années', prevision: 'Prévision', saisie: 'Saisie', primes: 'Primes' };
const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const ETATS = { solde: 'Soldé', encaisser: 'À encaisser', impaye: 'Impayé' };
const maj = (t) => t[0].toUpperCase() + t.slice(1);
const vide = '–';

/** outils : état du programme, écriture dans le journal et petites fonctions d'écran de main.js. */
export function creerActivite({ M, noter, rendre, dire, aller, esc, btn, option, pluriel, aujourdhui }) {
  const S = { vue: 'annee', annee: null, mois: null, prevue: null, primes: null, grille: null, jour: null, essais: [], anciens: false, ouverts: new Set(), brouillon: {} };
  const A = () => M.e.activite, cetteAnnee = () => Number(aujourdhui().slice(0, 4)), ceMois = () => aujourdhui().slice(0, 7);

  // ---------- Petits outils ----------
  const eu = (c) => (c == null ? vide : euros(Math.round(c / 100) * 100).replace(',00', ''));
  const nb = (n) => (n == null ? vide : String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f'));
  const pc = (x) => `${(x * 100).toFixed(1).replace('.', ',')}\u00a0%`;
  const somme = (l, k) => { const x = l.map((m) => m[k]).filter((v) => v != null); return x.length ? x.reduce((s, v) => s + v, 0) : null; };
  const nomMois = (m) => `${MOIS[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`;
  const jourLong = (d) => `${JOURS[jourSemaine(d)]} ${dateFr(d, d.slice(0, 4) !== aujourdhui().slice(0, 4))}`;
  const ecartTexte = (x, y, quand) => { const e = Math.round((x - y) / 100) * 100; return e ? `${eu(Math.abs(e))} de ${e < 0 ? 'moins' : 'plus'} qu’en ${quand}` : `autant qu’en ${quand}`; };
  const cartes = (l) => `<div class="cartes">${l.filter(Boolean).map(([t, v, s]) => `<div><span>${t}</span><b class="nb">${v}</b><span class="doux">${s ?? ''}</span></div>`).join('')}</div>`;
  const bloc = (titre, corps) => `<section class="bloc"><h2>${titre}</h2>${corps}</section>`;
  const tableau = (nom, tetes, lignes, pied = '', texte = []) => `<div class="tableau"><table aria-label="${nom}"><thead><tr>${tetes.map((t, i) => `<th scope="col"${i && !texte.includes(i) ? ' class="nb"' : ''}>${t}</th>`).join('')}</tr></thead><tbody>${lignes.map((l) => `<tr${l.classe ? ` class="${l.classe}"` : ''}>${l.map((c, i) => (i ? `<td${texte.includes(i) ? '' : ' class="nb"'}>${c}</td>` : `<th scope="row">${c}</th>`)).join('')}</tr>`).join('')}</tbody>${pied ? `<tfoot><tr>${pied.map((c, i) => `<td${i && !texte.includes(i) ? ' class="nb"' : ''}>${c}</td>`).join('')}</tr></tfoot>` : ''}</table></div>`;
  const barres = (l) => { const max = Math.max(...l.map((x) => x[1] ?? 0), 1); return `<div class="barres">${l.map(([t, v, s]) => `<div><span>${t}</span><span><i style="width:${(((v ?? 0) / max) * 72).toFixed(1)}%"></i><b class="nb">${eu(v)}</b>${s ? `<span class="doux">${s}</span>` : ''}</span></div>`).join('')}</div>`; };
  const choix = (nom, l, action, actif) => `<div class="puces" role="group" aria-label="${nom}">${l.map(([v, t]) => `<button type="button" data-a="${action}" data-v="${v}" aria-pressed="${String(v) === String(actif)}">${t}</button>`).join('')}</div>`;

  // Une saisie commencée est gardée si l'écran se redessine.
  const saisi = (cle, nom, defaut) => S.brouillon[`${cle}|${nom}`] ?? defaut ?? '';
  const oublier = (cle) => { for (const k of Object.keys(S.brouillon)) if (k.startsWith(`${cle}|`)) delete S.brouillon[k]; };
  const montant = (c) => (c == null ? '' : (c / 100).toFixed(2).replace('.', ',').replace(/,00$/, ''));
  const entree = (cle, nom, valeur, plus = '') => `<input name="${nom}" inputmode="decimal" autocomplete="off" value="${esc(saisi(cle, nom, valeur))}" ${plus}>`;
  const champ = (cle, nom, titre, valeur, plus) => `<label class="champ">${titre}${entree(cle, nom, valeur, plus)}</label>`;
  const formulaire = (type, cle, corps, donnees = '') => `<form class="act" data-form="act-${type}" data-cle="${cle}" ${donnees}>${corps}</form>`;
  const enregistrer = '<div class="boutons"><button class="btn fort">Enregistrer</button></div>';

  /** Lit les champs d'un formulaire ; ne garde que ce qui a changé. avant : { nom: valeur connue }. */
  function lire(form, avant, entiers = []) {
    const valeurs = {};
    for (const [nom, connu] of Object.entries(avant)) {
      const c = form.elements[nom], t = c?.value.trim();
      if (!c) continue;
      const v = t === '' ? null : entiers.includes(nom) ? (/^\d+$/.test(t.replace(/[\s\u202f\u00a0]/g, '')) ? Number(t.replace(/[\s\u202f\u00a0]/g, '')) : NaN) : lireMontant(t) ?? NaN;
      if (Number.isNaN(v) || v < 0) { dire(entiers.includes(nom) ? 'Écrivez un nombre entier, par exemple 28.' : 'Ce montant n’est pas lisible. Exemple : 985,50'); c.focus(); return null; }
      if (v !== (connu ?? null)) valeurs[nom] = v;
    }
    return valeurs;
  }

  // ---------- Année ----------
  function anneeChoisie() {
    if (S.annee) return S.annee;
    const l = anneesConnues(A(), aujourdhui());
    return [...l].reverse().find((y) => bilanAnnee(A(), y, aujourdhui()).some((m) => m.facture != null)) ?? cetteAnnee();
  }
  const choixAnnee = () => { const l = anneesConnues(A(), aujourdhui()); return choix('Choix de l’année', [...new Set([...l, anneeChoisie()])].sort().map((y) => [y, y]), 'act-annee', anneeChoisie()); };
  const rienEncore = (quoi) => `<div class="bloc"><p>${quoi}</p><p class="doux">Il suffit de totaux recopiés d’HelloDoc, sans aucun nom de patient.</p><div class="boutons">${btn('Aller à la saisie', 'act-vue', { v: 'saisie' }, true)}</div></div>`;

  /** Mois terminés, renseignés dans les deux années : les seuls qu'on puisse comparer. */
  function comparables(y) {
    const l = bilanAnnee(A(), y, aujourdhui()), p = bilanAnnee(A(), y - 1, aujourdhui()), ok = l.map((m, i) => m.clos && m.facture != null && p[i].facture != null);
    return { n: ok.filter(Boolean).length, ici: somme(l.filter((_, i) => ok[i]), 'facture'), avant: somme(p.filter((_, i) => ok[i]), 'facture') };
  }

  const colonne = ({ action, v, titre, valeur, max, classe, cal, etiquette }) => `<${action ? `button type="button" data-a="${action}" data-v="${v}"` : 'div'} class="colonne" title="${esc(titre)}" ${action ? `aria-label="${esc(titre)}"` : ''}><span>${valeur ? (valeur / 100000).toFixed(1).replace('.', ',') : ''}</span><i class="${classe ?? ''}" style="height:${valeur ? Math.max(2, Math.round((valeur / max) * 170)) : 0}px"></i><span class="doux">${etiquette}</span><span class="jours">${String(cal.travaillees / 2).replace('.', ',')} j</span><span class="absent${cal.absentes ? ' oui' : ''}">${cal.duree}<br>${cal.nature}</span></${action ? 'button' : 'div'}>`;
  const abrege = (i) => ['jan', 'fév', 'mar', 'avr', 'mai', 'jun', 'jul', 'aoû', 'sep', 'oct', 'nov', 'déc'][i];
  const legende = '<span><i class="jours"></i>Jours de consultation du mois</span><span><i class="oui"></i>Absence notée</span>';

  function vueAnnee() {
    const y = anneeChoisie(), a = A(), l = bilanAnnee(a, y, aujourdhui()), f = somme(l, 'facture');
    if (f == null && somme(l, 'paye') == null) return `${choixAnnee()}<h2 class="manchette">Année ${y}</h2>${rienEncore('Aucun chiffre saisi pour cette année.')}`;
    const recettes = somme(l, 'recettes'), avecRec = l.filter((m) => m.recettes && m.facture != null), c = comparables(y), primes = primesRecues(a, y), paye = somme(l, 'paye');
    const enc = l.filter((m) => m.etat === 'encaisser'), imp = l.filter((m) => m.etat === 'impaye'), max = Math.max(...l.map((m) => m.facture ?? 0), 1);
    const cals = l.map((m) => calendrierMois(a, m.mois)), notees = absencesNotees(a, y);
    const details = [...Object.keys(REGLEMENTS), ...Object.keys(ACTES)].filter((k) => l.some((m) => m[k] != null)), regl = Object.keys(REGLEMENTS).filter((k) => details.includes(k));
    const moy = journeeMoyenne(a, aujourdhui()), avant = bilanAnnee(a, y - 1, aujourdhui());
    return `${choixAnnee()}<h2 class="manchette">Année ${y}</h2>
    ${cartes([
    recettes != null && ['Recettes', nb(recettes), `${euros(Math.round(somme(avecRec, 'facture') / somme(avecRec, 'recettes')))} en moyenne`],
    ['Facturé', eu(f), c.n ? `${ecartTexte(c.ici, c.avant, y - 1)}${c.n < 12 ? `, sur ${c.n > 1 ? `les ${c.n} mois terminés` : 'le seul mois terminé'}` : ''}` : ''],
    ['Payé', eu(paye), paye != null && primes ? `${eu(paye + primes)} avec les primes` : ''],
    enc.length && ['Reste à encaisser', eu(somme(enc, 'reste')), enc.map((m) => MOIS[Number(m.mois.slice(5)) - 1]).join(', ')],
    ['Impayé', eu(somme(imp, 'reste') ?? 0), imp.length ? `${pc(somme(imp, 'reste') / somme(l.filter((m) => m.age > a.reglages.delai && m.paye != null), 'facture'))} du facturé, plus de ${pluriel(a.reglages.delai, 'mois', 'mois')} après` : `plus de ${pluriel(a.reglages.delai, 'mois', 'mois')} après`],
    primes && ['Primes reçues', eu(primes), '']])}
    ${bloc('Évolution du facturé', `<p class="doux">En milliers d’euros. Cliquez sur un mois pour voir son bilan. Un mercredi matin compte pour une demi-journée.</p><div class="legende">${legende}</div>
    <div class="tableau"><div class="graphique">${l.map((m, i) => colonne({ action: 'act-voir-mois', v: m.mois, titre: `${maj(nomMois(m.mois))} : ${m.facture == null ? 'rien de saisi' : eu(m.facture)}`, valeur: m.facture, max, cal: cals[i], etiquette: abrege(i) })).join('')}</div></div>`)}
    ${bloc('Pourquoi ça monte ou ça baisse', `${tableau('Explication mois par mois', ['Mois', `Facturé ${y}`, `Facturé ${y - 1}`, 'Demi-journées travaillées', 'Demi-journées d’absence', 'Facturé par demi-journée', 'Explication'],
    l.map((m, i) => [maj(MOIS[i]), eu(m.facture), eu(avant[i].facture), cals[i].travaillees, cals[i].absentes || '', m.clos && m.facture != null && cals[i].travaillees && notees ? eu(m.facture / cals[i].travaillees) : '', esc(explication(a, m.mois, aujourdhui()))]), null, [6])}
    <p class="doux">Chaque mois est comparé au même mois de l’année d’avant. Un écart de moins de 3 % est noté « Stable ».${notees ? '' : ` Aucune absence n’est notée pour ${y} : les demi-journées travaillées sont donc un maximum. Vous pouvez les ajouter dans « Saisie ».`}</p>`)}
    ${details.length ? `<div class="deux">${[['Règlements de l’année', REGLEMENTS], ['Actes de l’année', ACTES]].map(([t, x]) => { const k = Object.keys(x).filter((n) => details.includes(n)); return k.length ? bloc(t, barres(k.map((n) => [x[n], somme(l, n)]))) : ''; }).join('')}</div>` : ''}
    ${bloc('Mois par mois', `${tableau('Bilan mois par mois', ['Mois', ...(recettes != null ? ['Recettes'] : []), 'Facturé', 'Payé', ...regl.map((k) => REGLEMENTS[k]), 'Non payé', 'Taux', 'État', 'Primes'],
    l.map((m, i) => { const p = primesAnnee(a, y).filter((x) => x.mois === m.mois && x.recu != null); return [maj(MOIS[i]), ...(recettes != null ? [nb(m.recettes)] : []), eu(m.facture), eu(m.paye), ...regl.map((k) => eu(m[k])), m.reste == null ? vide : eu(Math.max(0, m.reste)), m.reste > 0 && m.facture ? pc(m.reste / m.facture) : '', m.enCours ? 'En cours' : ETATS[m.etat] ?? '', p.length ? eu(somme(p, 'recu')) : '']; }),
    ['Total', ...(recettes != null ? [nb(recettes)] : []), eu(f), eu(paye), ...regl.map((k) => eu(somme(l, k))), eu(l.reduce((s, m) => s + Math.max(0, m.reste ?? 0), 0)), '', '', primes ? eu(primes) : ''])}
    <p class="doux">Une somme non payée reste « à encaisser » pendant ${pluriel(a.reglages.delai, 'mois', 'mois')}, puis devient « impayé ». Le payé de chaque mois reste modifiable.</p>`)}
    ${y === cetteAnnee() && moy.length ? bloc('Une journée moyenne', `${barres(moy.map((x) => [x.nom, x.facture, `${Math.round(x.recettes)} recettes`]))}<p class="doux">Total facturé, moyenne de vos saisies du soir des trois derniers mois.</p>`) : ''}`;
  }

  // ---------- Mois par mois ----------
  function moisChoisi() {
    if (S.mois) return S.mois;
    const y = anneeChoisie(), l = bilanAnnee(A(), y, aujourdhui()).filter((m) => m.facture != null);
    return l.at(-1)?.mois ?? (y === cetteAnnee() ? ceMois() : `${y}-01`);
  }

  function vueMois() {
    const cle = moisChoisi(), y = Number(cle.slice(0, 4)), i = Number(cle.slice(5)) - 1, a = A(), m = bilanMois(a, cle, aujourdhui()), p = bilanMois(a, cleMois(y - 1, i), aujourdhui()), avant = `${MOIS[i]} ${y - 1}`;
    const cal = calendrierMois(a, cle), calP = calendrierMois(a, p.mois), notees = absencesNotees(a, y), primes = primesAnnee(a, y).filter((x) => x.mois === cle && x.recu != null);
    const autres = anneesConnues(a, aujourdhui()).map((x) => [x, bilanMois(a, cleMois(x, i), aujourdhui()).facture]).filter(([, v]) => v != null), dits = Object.keys(REGLEMENTS).filter((k) => m[k] != null);
    const regles = somme([m], 'paye') != null && dits.length === 4 ? dits.reduce((s, k) => s + m[k], 0) - m.paye : 0, form = `mois-${cle}`;
    const titres = { recettes: 'Nombre de recettes', facture: 'Total facturé', paye: 'Payé', ...REGLEMENTS, ...ACTES, aut: 'Autres règlements', div: 'Autres actes' };
    return `${choixAnnee()}${choix('Mois', MOIS.map((n, k) => [cleMois(y, k), maj(n)]), 'act-mois', cle)}<h2 class="manchette">${maj(nomMois(cle))}</h2>
    ${m.facture == null && m.paye == null ? '<p>Rien n’est encore saisi pour ce mois. Recopiez les totaux d’HelloDoc ci-dessous.</p>' : cartes([
    m.recettes != null && ['Recettes', nb(m.recettes), m.recettes && m.facture != null ? `${euros(Math.round(m.facture / m.recettes))} en moyenne` : ''],
    ['Facturé', m.facture == null ? vide : euros(m.facture), m.desSoirs ? `d’après ${pluriel(m.soirs, 'saisie')} du soir` : m.clos && p.facture ? ecartTexte(m.facture, p.facture, avant) : ''],
    ['Payé', m.paye == null ? 'À saisir' : euros(m.paye), m.payeLe && m.paye != null ? `mis à jour le ${dateFr(m.payeLe)}` : ''],
    m.reste != null && [m.etat === 'solde' ? 'Écart' : m.etat === 'impaye' ? 'Impayé' : 'Reste à encaisser', euros(Math.max(0, m.reste)), m.etat === 'solde' ? (m.reste < 0 ? `payé ${euros(-m.reste)} de plus que facturé` : 'soldé') : `${pc(m.reste / m.facture)} du facturé`],
    p.facture != null && ['Même mois en ' + (y - 1), euros(p.facture), 'facturé'],
    primes.length && ['Primes reçues ce mois', eu(somme(primes, 'recu')), '']])}
    ${m.soirs && !m.desSoirs && !m.enCours && m.sommeSoirs !== m.facture ? `<p class="doux">Vos ${pluriel(m.soirs, 'saisie')} du soir donnent ${euros(m.sommeSoirs)}. Le total recopié d’HelloDoc est celui qui compte.</p>` : ''}
    ${regles ? `<p class="alerte">Les règlements font ${euros(Math.abs(regles))} de ${regles > 0 ? 'plus' : 'moins'} que le payé. Une ligne est peut-être mal recopiée.</p>` : ''}
    ${bloc('Absences et demi-journées travaillées', `${cartes([['Demi-journées travaillées', cal.travaillees, `${calP.travaillees} en ${avant}`], ['Demi-journées d’absence', cal.absentes || 'Aucune', cal.absentes ? `${cal.duree} ${cal.nature}` : notees ? '' : `aucune absence notée en ${y}`], notees && m.clos && m.facture != null && cal.travaillees && ['Facturé par demi-journée', eu(m.facture / cal.travaillees), '']])}${explication(a, cle, aujourdhui()) ? `<p>${esc(explication(a, cle, aujourdhui()))}${m.clos && p.facture ? ` (par rapport à ${avant})` : ''}.</p>` : ''}`)}
    ${[REGLEMENTS, ACTES].some((x) => Object.keys(x).some((k) => m[k] != null)) ? `<div class="deux">${[['Règlements du mois', REGLEMENTS], ['Actes du mois', ACTES]].map(([t, x]) => (Object.keys(x).some((k) => m[k] != null) ? bloc(t, barres(Object.keys(x).filter((k) => m[k] != null).map((k) => [x[k], m[k]]))) : '')).join('')}</div>` : ''}
    ${autres.length > 1 ? bloc(`${maj(MOIS[i])}, d’une année à l’autre`, `${barres(autres)}<p class="doux">Total facturé pour ce mois, chaque année.</p>`) : ''}
    ${m.aVenir ? '' : bloc('Chiffres HelloDoc de ce mois', `<p class="doux">Recopiez ce que vous avez, laissez le reste vide. Seuls le total facturé et le payé sont vraiment utiles.</p>${formulaire('mois', form, `<div class="champs">${Object.entries(titres).map(([k, t]) => champ(form, k, t, k === 'recettes' ? a.mois[cle]?.recettes : montant(a.mois[cle]?.[k]))).join('')}</div>${enregistrer}`, `data-mois="${cle}"`)}`)}`;
  }

  // ---------- Toutes les années ----------
  function vueToutes() {
    const a = A(), cette = cetteAnnee(), l = anneesConnues(a, aujourdhui()).filter((y) => y < cette).map((y) => {
      const m = bilanAnnee(a, y, aujourdhui()), n = m.filter((x) => x.facture != null || x.paye != null).length, paye = somme(m, 'paye'), primes = primesRecues(a, y), obj = a.objectifs[y] ?? null;
      return { y, n, facture: somme(m, 'facture'), paye, primes, total: paye == null ? null : paye + primes, obj, ecart: m.reduce((s, x) => s + Math.max(0, x.reste ?? 0), 0), pleine: n === 12 && m.every((x) => x.paye != null) };
    }).filter((x) => x.n || x.primes);
    const prev = prevision(a, cette, aujourdhui()), sansPrimes = !prev.sommePrimes && prev.primes.length > 0, prevue = !prev.manquants && !sansPrimes && { y: cette, paye: prev.honoraires, total: prev.total, prevu: true }, pleines = l.filter((x) => x.pleine), points = [...pleines, ...(prevue ? [prevue] : [])];
    if (!l.length) return `<h2 class="manchette">Toutes les années</h2>${rienEncore('Aucune année passée n’est saisie. Vous pouvez reprendre votre tableau dans « Saisie », partie « Reprendre une année ».')}`;
    const jugees = pleines.filter((x) => x.obj), mieux = [...pleines].sort((x, z) => z.total - x.total)[0];
    return `<h2 class="manchette">Toutes les années</h2>${pleines.length ? cartes([['Honoraires payés, en moyenne', eu(somme(pleines, 'paye') / pleines.length), `par an, sur ${pluriel(pleines.length, 'année complète', 'années complètes')}`], ['Meilleure année', mieux.y, `${eu(mieux.total)} avec les primes`], jugees.length && ['Objectif atteint', `${jugees.filter((x) => x.paye >= x.obj).length} fois sur ${jugees.length}`, 'honoraires payés, sans les primes']]) : ''}
    ${points.length > 1 ? bloc(`Évolution de ${points[0].y} à ${points.at(-1).y}`, `<div class="tableau">${courbe(points)}</div><p class="doux">En milliers d’euros. L’échelle ne commence pas à zéro.${prevue ? ` L’année ${cette} est une prévision, en pointillés.` : ''}</p>`) : ''}
    ${bloc('Une ligne par année', `${tableau('Toutes les années', ['Année', 'Facturé', 'Payé', 'Écart', 'Primes', 'Total avec primes', 'Objectif', 'Résultat'], [
      ...(prev.honoraires ? [[`<button type="button" class="lien" data-a="act-vue" data-v="prevision">${cette}, prévu</button>`, eu(prev.facture), eu(prev.honoraires), '', sansPrimes ? 'À estimer' : eu(prev.sommePrimes), sansPrimes ? vide : eu(prev.total), eu(prev.objectif), prev.manquants ? `${pluriel(prev.manquants, 'mois', 'mois')} sans estimation` : 'En cours']] : []),
      ...[...l].reverse().map((x) => [`<button type="button" class="lien" data-a="act-ouvrir-annee" data-v="${x.y}">${x.y}</button>`, eu(x.facture), eu(x.paye), x.facture && x.paye != null ? pc(x.ecart / x.facture) : '', eu(x.primes), eu(x.total), eu(x.obj), !x.pleine ? `${x.n} mois sur 12` : x.obj ? (x.paye >= x.obj ? 'Atteint' : 'Non atteint') : ''])], null, [7])}<p class="doux">Cliquez sur une année pour ouvrir son bilan. L’objectif porte sur les honoraires payés, sans les primes. Une année incomplète n’entre ni dans la courbe, ni dans la moyenne.</p>`)}`;
  }

  function courbe(points) {
    const v = points.flatMap((x) => [x.paye, x.total]).map((x) => x / 100000), pas = [5, 10, 20, 50, 100].find((s) => (Math.max(...v) - Math.min(...v)) / s <= 4) ?? 200;
    const bas = Math.floor(Math.min(...v) / pas) * pas, haut = Math.max(bas + pas, Math.ceil(Math.max(...v) / pas) * pas), X = (i) => 70 + (i * 880) / (points.length - 1), Y = (c) => 290 - ((c / 100000 - bas) / (haut - bas)) * 260, reels = points.filter((x) => !x.prevu);
    let yt = Y(points.at(-1).total), yp = Y(points.at(-1).paye); if (yp - yt < 20) { const c = (yp + yt) / 2; yt = c - 10; yp = c + 10; }
    const serie = (k, couleur, nom, y) => `<polyline fill="none" stroke="${couleur}" stroke-width="2.5" points="${reels.map((x, i) => `${X(i).toFixed(1)},${Y(x[k]).toFixed(1)}`).join(' ')}"/>${points.length > reels.length && reels.length ? `<line x1="${X(reels.length - 1)}" y1="${Y(reels.at(-1)[k])}" x2="${X(reels.length)}" y2="${Y(points.at(-1)[k])}" stroke="${couleur}" stroke-width="2.5" stroke-dasharray="5 5"/>` : ''}${points.map((x, i) => `<circle cx="${X(i)}" cy="${Y(x[k])}" r="5" fill="${x.prevu ? '#fff' : couleur}" stroke="${couleur}" stroke-width="2.5"><title>${x.y} : ${eu(x[k])}${x.prevu ? ', prévu' : ''}</title></circle>`).join('')}<text x="966" y="${y + 5}" font-size="15" font-weight="600" fill="${couleur}">${nom}</text>`;
    const traits = []; for (let t = bas; t <= haut; t += pas) traits.push(`<line x1="60" x2="960" y1="${Y(t * 100000)}" y2="${Y(t * 100000)}" stroke="#D5DBE0"/><text x="50" y="${Y(t * 100000) + 5}" text-anchor="end" font-size="14" fill="#55616D">${t}</text>`);
    return `<svg class="courbe" viewBox="0 0 1168 330" role="img" aria-label="Honoraires payés et total avec primes, de ${points[0].y} à ${points.at(-1).y}">${traits.join('')}${serie('total', '#17212B', 'Total avec primes', yt)}${serie('paye', '#C0272D', 'Honoraires payés', yp)}${points.map((x, i) => `<text x="${X(i)}" y="318" text-anchor="middle" font-size="14" fill="#55616D">${x.y}</text>`).join('')}</svg>`;
  }

  // ---------- Prévision ----------
  const anneesAVenir = () => [cetteAnnee(), cetteAnnee() + 1];
  const anneePrevue = () => S.prevue ?? (Number(ceMois().slice(5)) === 12 ? cetteAnnee() + 1 : cetteAnnee());
  const semaineDe = (d) => { const lundi = ajouterJours(d, -((jourSemaine(d) + 6) % 7)); return { id: lundi, sorte: 'vacances', debut: lundi, fin: ajouterJours(lundi, 4), moment: 'jour' }; };
  const dateDuAu = (x) => (x.debut === x.fin ? `le ${dateFr(x.debut, false)}` : `du ${dateFr(x.debut, false)} au ${dateFr(x.fin, false)}`);

  function vuePrevision() {
    const y = anneePrevue(), a = A(), essais = S.essais.filter((x) => x.debut.startsWith(String(y))), p = prevision(a, y, aujourdhui(), essais), sans = essais.length ? prevision(a, y, aujourdhui()) : p, tete = `${choix('Année prévue', anneesAVenir().map((x) => [x, x]), 'act-prevue', y)}<h2 class="manchette">Prévision ${y}</h2>`;
    const objectif = bloc('Votre objectif', formulaire('objectif', `objectif-${y}`, `${champ(`objectif-${y}`, 'objectif', `Honoraires visés en ${y}, en euros`, montant(a.objectifs[y]))}${enregistrer}`, `data-annee="${y}"`));
    if (p.manquants === 12) return `${tete}<div class="bloc"><p>Pour estimer ${y}, il faut les chiffres de ${y - 1}, et si possible de ${y - 2}.</p><div class="boutons">${btn('Reprendre une année', 'act-reprendre', { v: y - 1 }, true)}</div></div>${objectif}`;
    const max = Math.max(...p.mois.map((m) => m.paye ?? 0), 1), ecart = p.objectif ? p.honoraires - p.objectif : null, moyenne = p.mois.some((m) => m.source === 'moyenne');
    const etat = (m) => (m.source === 'reel' ? (m.reel ? 'Réel' : 'Encaissement en cours') : m.source ? (m.enCours ? 'En cours, estimé' : 'Estimé') : 'Chiffres manquants'), gris = (t, m) => (m.reel ? t : `<em>${t}</em>`);
    // Vacances habituelles pas encore notées : sans cet avertissement, le total paraîtrait trop beau.
    const oublies = p.mois.filter((m, i) => m.source === 'demis' && !m.absentes && [1, 2].every((k) => calendrierMois(a, cleMois(y - k, i)).absentes >= 6)).map((m) => MOIS[Number(m.mois.slice(5)) - 1]);
    const absences = (i) => Object.values(a.absences).concat(essais.map((x) => ({ ...x, essai: true }))).filter((x) => x.debut.slice(0, 7) <= cleMois(y, i) && x.fin.slice(0, 7) >= cleMois(y, i)).sort((u, v) => u.debut.localeCompare(v.debut)).map((x) => `${x.essai ? 'Essai' : SORTES[x.sorte]} ${dateDuAu(x)}`).join(', ');
    const b1 = bilanAnnee(a, y - 1, aujourdhui()), b2 = bilanAnnee(a, y - 2, aujourdhui()), lignes = [];
    p.mois.forEach((m, i) => {
      lignes.push([maj(MOIS[i]), eu(b2[i].facture), eu(b2[i].paye), eu(b1[i].facture), eu(b1[i].paye), gris(eu(m.facture), m), gris(eu(m.paye), m), etat(m)]);
      for (const x of p.primes.filter((q) => q.mois === m.mois)) lignes.push(Object.assign([`${esc(x.nom)}${x.quand ? `<br><span class="doux">${x.quand}</span>` : ''}`, '', '', '', '', '', x.recu != null ? eu(x.recu) : `<em>${eu(x.estime)}</em>`, x.recu != null ? 'Reçu' : x.estime != null ? 'Estimé' : 'À estimer'], { classe: 'prime' }));
    });
    return `${tete}
    ${p.manquants ? `<p class="alerte">${pluriel(p.manquants, 'mois ne peut pas être estimé', 'mois ne peuvent pas être estimés')} : il manque les chiffres de ${y - 2} et ${y - 1}. Le total ci-dessous est donc incomplet.</p>` : ''}
    ${oublies.length ? `<p class="alerte">Aucune absence n’est notée en ${oublies.join(', ')} ${y}, alors que vous étiez en partie absent ces mois-là les deux années d’avant. La prévision vous compte donc présent tout le mois : elle baissera quand vous noterez vos vacances.</p>` : ''}
    ${cartes([[`Honoraires prévus en ${y}`, eu(p.honoraires), p.dejaPaye ? `dont ${eu(p.dejaPaye)} pour les mois terminés` : 'aucun mois terminé'],
    ['Par rapport à l’objectif', ecart == null ? 'À fixer' : `${eu(Math.abs(ecart))} de ${ecart < 0 ? 'moins' : 'plus'}`, p.objectif ? `objectif : ${eu(p.objectif)}` : 'en bas de page'],
    ['Primes prévues', eu(p.sommePrimes), p.primes.some((x) => x.recu == null && x.estime == null) ? 'incomplètes, voir « Primes »' : p.primesRecues ? `dont ${eu(p.primesRecues)} déjà reçus` : ''], ['Total prévu avec primes', eu(p.total), '']])}
    ${bloc('Honoraires payés, mois par mois', `<div class="legende"><span><i class="reel"></i>Terminé</span><span><i class="estime"></i>Estimé</span>${legende}</div><div class="tableau"><div class="graphique">${p.mois.map((m, i) => colonne({ titre: `${maj(MOIS[i])} : ${eu(m.paye)}, ${etat(m).toLowerCase()}`, valeur: m.paye, max, classe: m.source === 'reel' ? '' : 'estime', cal: m, etiquette: abrege(i) })).join('')}</div></div>
    <p class="doux">En milliers d’euros. ${moyenne ? `Un mois estimé, c’est la moyenne du même mois des deux années d’avant. Quand vos absences de ces années seront notées, le programme tiendra compte de vos vacances.` : 'Un mois estimé, c’est le nombre de demi-journées que vous travaillerez, multiplié par ce que rapporte une demi-journée de ce mois, en moyenne sur les deux années d’avant.'}</p>`)}
    ${bloc('Et si je prenais une semaine de plus ?', `<p>Choisissez un jour de la semaine à essayer : le total prévu change tout de suite. C’est un simple essai, rien n’est noté.</p>${moyenne ? `<p class="alerte">Pas encore possible pour tous les mois : notez d’abord vos absences de ${y - 2} et ${y - 1} dans « Saisie ».</p>` : ''}
    ${formulaire('essai', 'essai', `<div class="champs"><label class="champ">Un jour de cette semaine<input type="date" name="jour" required min="${[aujourdhui(), `${y}-01-01`].sort().at(-1)}" max="${y}-12-31" value="${esc(saisi('essai', 'jour'))}"></label><div class="boutons"><button class="btn">Essayer</button></div></div>`)}
    ${essais.length ? `<div class="puces">${essais.map((x) => `<button type="button" data-a="act-oter-essai" data-v="${x.id}" aria-pressed="true">${dateDuAu(x)}, retirer</button>`).join('')}</div><p role="status"><b>${eu(p.total)}</b> prévus avec primes, soit ${eu(sans.total - p.total)} de moins.</p>` : ''}`)}
    ${bloc('Vos absences et vos demi-journées travaillées', `${tableau('Demi-journées travaillées', ['Mois', `Absences ${y}`, `Demi-journées ${y - 2}`, `Demi-journées ${y - 1}`, `Demi-journées ${y}`, 'Payé par demi-journée, en moyenne', `Payé en ${y}`], p.mois.map((m, i) => [maj(MOIS[i]), absences(i), calendrierMois(a, cleMois(y - 2, i)).travaillees, calendrierMois(a, cleMois(y - 1, i)).travaillees, m.travaillees, m.parDemi ? eu(m.parDemi) : '', gris(eu(m.paye), m)]), null, [1])}<p class="doux">Les jours fériés et les absences sont retirés. Les visites du mercredi après-midi ne comptent pas comme demi-journées.</p>`)}
    ${bloc('Le tableau de l’année', `${tableau('Prévision de l’année', ['Mois', `Facturé ${y - 2}`, `Payé ${y - 2}`, `Facturé ${y - 1}`, `Payé ${y - 1}`, `Facturé ${y}`, `Payé ${y}`, `État ${y}`], lignes, ['Total avec primes', '', eu((somme(b2, 'paye') ?? 0) + primesRecues(a, y - 2)), '', eu((somme(b1, 'paye') ?? 0) + primesRecues(a, y - 1)), '', eu(p.total), 'Prévu'], [7])}<p class="doux">Les montants estimés sont en gris et en italique. Chaque prime est comptée dans le mois où elle est versée. Pour un mois récent, le payé attendu est affiché tant que les règlements arrivent.</p>`)}
    ${objectif}`;
  }

  // ---------- Saisie ----------
  function jourASaisir() { return S.jour ?? soirsASaisir(A(), aujourdhui(), new Date().getHours())[0] ?? aujourdhui(); }

  function vueSaisie() {
    const a = A(), j = jourASaisir(), fait = a.journees[j], reste = soirsASaisir(a, aujourdhui(), new Date().getHours()), lundi = ajouterJours(j, -((jourSemaine(j) + 6) % 7));
    const semaine = Array.from({ length: 7 }, (_, i) => ajouterJours(lundi, i)).filter((d) => a.journees[d] || jourDeConsultation(a, d)), faits = semaine.map((d) => a.journees[d]).filter((x) => x && !x.sans);
    const recents = Array.from({ length: a.reglages.delai }, (_, i) => bilanMois(a, moisAvant(i + 1), aujourdhui())), limite = recents.at(-1).mois, anciens = Object.keys(a.mois).filter((m) => m < limite).map((m) => bilanMois(a, m, aujourdhui())).filter((m) => m.facture != null && m.etat !== 'solde').sort((x, y) => y.mois.localeCompare(x.mois));
    const lignePaye = (m) => [maj(nomMois(m.mois)), m.facture != null ? euros(m.facture) : entree('payes', `facture-${m.mois}`, '', `aria-label="Total facturé en ${nomMois(m.mois)}"`), entree('payes', `paye-${m.mois}`, montant(m.paye), `aria-label="Payé pour ${nomMois(m.mois)}"`), m.reste == null ? '' : euros(Math.max(0, m.reste)), ETATS[m.etat] ?? '', m.payeLe && m.paye != null ? dateCourte(m.payeLe) : ''];
    const tetes = ['Mois', 'Facturé', 'Payé, à corriger', 'Écart', 'État', 'Mis à jour'], dernier = recents[0];
    return `<div class="deux">${bloc(`<span id="act-titre-jour">${titreJour(j)}</span>`, `${formulaire('journee', 'journee', `<div class="champs"><label class="champ">Jour<input type="date" name="date" required min="2002-01-01" max="${aujourdhui()}" value="${j}"></label>${champ('journee', 'recettes', 'Nombre de recettes', fait?.recettes, 'required')}${champ('journee', 'facture', 'Total facturé, en euros', montant(fait?.facture), 'required')}</div><div class="boutons"><button class="btn fort">Enregistrer</button>${btn('Pas de consultation ce jour-là', 'act-sans')}</div>`)}
    ${reste.length > 1 ? `<p class="doux">Reste à saisir : ${reste.map(jourLong).join(', ')}.</p>` : ''}<p class="doux">Deux chiffres à recopier d’HelloDoc le soir, sans aucun nom de patient.</p>`)}
    ${bloc(`Semaine du ${dateFr(lundi)}`, tableau('Semaine', ['Jour', 'Recettes', 'Facturé'], semaine.map((d) => { const x = a.journees[d]; return [`<button type="button" class="lien" data-a="act-jour" data-v="${d}"${d > aujourdhui() ? ' disabled' : ''}>${maj(JOURS[jourSemaine(d)])} ${Number(d.slice(8))}</button>`, x?.sans ? '' : x?.recettes ?? '', x?.sans ? 'Pas de consultation' : x ? euros(x.facture) : d > aujourdhui() ? '' : 'À saisir']; }), ['Total', faits.length ? nb(somme(faits, 'recettes')) : '', faits.length ? euros(somme(faits, 'facture')) : '']))}</div>
    ${bloc('Une fois par mois : ce qui a été payé', `<p>Les paiements continuent d’arriver après la fin du mois. Recopiez le nouveau payé d’HelloDoc, l’écart se recalcule tout seul.</p>${formulaire('payes', 'payes', `${tableau('Mois à encaisser', tetes, recents.map(lignePaye), null, [4])}${anciens.length ? `<div>${btn(S.anciens ? 'Masquer les mois plus anciens' : `Voir ${pluriel(anciens.length, 'mois plus ancien', 'mois plus anciens')} pas entièrement payé${anciens.length > 1 ? 's' : ''}`, 'act-anciens')}</div>` : ''}${S.anciens && anciens.length ? tableau('Mois plus anciens', tetes, anciens.map(lignePaye), null, [4]) : ''}<div class="champs">${champ('payes', 'esp', `Espèces ${/^[ao]/.test(nomMois(dernier.mois)) ? 'd’' : 'de '}${nomMois(dernier.mois)}, en euros`, montant(dernier.esp))}</div>${enregistrer}`, `data-esp="${dernier.mois}"`)}`)}
    ${partieAbsences()}${partieReprise()}${partieReglages()}`;
  }
  const moisAvant = (n) => { const [y, m] = ceMois().split('-').map(Number); return new Date(Date.UTC(y, m - 1 - n, 1)).toISOString().slice(0, 7); };
  const titreJour = (j) => `${A().journees[j] ? 'À corriger' : 'À saisir'} : ${jourLong(j)}`;

  function partieAbsences() {
    const l = Object.values(A().absences).sort((x, y) => y.debut.localeCompare(x.debut)), s = saisi('absence', 'sorte', 'vacances'), m = saisi('absence', 'moment', 'jour');
    return bloc('Vacances, formations, absences', `<p>Elles expliquent les baisses et entrent dans la prévision.</p>${formulaire('absence', 'absence', `<div class="champs"><label class="champ">Sorte<select name="sorte">${Object.entries(SORTES).map(([k, t]) => option(k, t, s)).join('')}</select></label><label class="champ">Du<input type="date" name="debut" required min="2002-01-01" max="2099-12-31" value="${esc(saisi('absence', 'debut'))}"></label><label class="champ">Au, inclus<input type="date" name="fin" min="2002-01-01" max="2099-12-31" value="${esc(saisi('absence', 'fin'))}"></label><label class="champ">Moment<select name="moment">${Object.entries(MOMENTS).map(([k, t]) => option(k, t, m)).join('')}</select></label></div><div class="boutons"><button class="btn">Ajouter</button></div>`)}
    ${l.length ? `<details data-act="absences"${S.ouverts.has('absences') ? ' open' : ''}><summary>Voir ${pluriel(l.length, 'absence notée', 'absences notées')}</summary><ul class="simple">${l.map((x) => `<li class="ligne"><span>${SORTES[x.sorte]} ${x.debut === x.fin ? `le ${dateFr(x.debut)}` : `du ${dateFr(x.debut)} au ${dateFr(x.fin)}`}${x.moment === 'jour' ? '' : `, ${MOMENTS[x.moment].toLowerCase()}`}</span><button type="button" class="lien" data-a="act-oter-absence" data-v="${esc(x.id)}">Retirer</button></li>`).join('')}</ul></details>` : ''}`);
  }

  function partieReprise() {
    const y = S.grille ?? cetteAnnee() - 1, a = A(), cle = `annee-${y}`;
    return `<div id="act-reprise">${bloc('Reprendre une année', `<details data-act="reprise"${S.ouverts.has('reprise') ? ' open' : ''}><summary>Recopier les douze mois d’une année passée</summary><p class="doux">Pour reprendre votre tableau, ou les bilans mensuels d’HelloDoc. Une case vide reste vide. Les primes d’une année passée s’ajoutent dans « Primes ».</p>
    ${choix('Année à reprendre', Array.from({ length: cetteAnnee() - 2017 }, (_, i) => [2018 + i, 2018 + i]), 'act-grille', y)}
    ${formulaire('annee', cle, `${tableau(`Année ${y}`, ['Mois', 'Recettes', 'Facturé', 'Payé'], MOIS.map((n, i) => cleMois(y, i)).filter((m) => m <= ceMois()).map((m) => [maj(nomMois(m)), ...['recettes', 'facture', 'paye'].map((k) => entree(cle, `${k}-${m}`, k === 'recettes' ? a.mois[m]?.recettes : montant(a.mois[m]?.[k]), `aria-label="${{ recettes: 'Nombre de recettes', facture: 'Total facturé', paye: 'Payé' }[k]}, ${nomMois(m)}"`))]))}<div class="champs">${champ(cle, 'objectif', `Objectif d’honoraires ${y}`, montant(a.objectifs[y]))}</div>${enregistrer}`, `data-annee="${y}"`)}</details>`)}</div>`;
  }

  function partieReglages() {
    const r = A().reglages;
    return bloc('Réglages de l’activité', `<details data-act="reglages"${S.ouverts.has('reglages') ? ' open' : ''}><summary>Semaine normale et délai des impayés</summary>${formulaire('reglages', 'reglages', `<p class="doux">Cochez vos demi-journées de consultation d’une semaine normale.</p><div class="champs">${[1, 2, 3, 4, 5].map((j) => `<fieldset><legend>${maj(JOURS[j])}</legend>${['Matin', 'Après-midi'].map((t, k) => `<label class="case"><input type="checkbox" name="s${j}${k}"${saisi('reglages', `s${j}${k}`, r.semaine[j]?.[k]) === true ? ' checked' : ''}> ${t}</label>`).join('')}</fieldset>`).join('')}</div><label class="champ" style="max-width:320px">Une somme devient « impayé » après<select name="delai">${[1, 2, 3, 4, 5, 6, 12].map((n) => option(String(n), `${n} mois`, String(saisi('reglages', 'delai', r.delai)))).join('')}</select></label>${enregistrer}`)}</details>`);
  }

  // ---------- Primes ----------
  const anneePrimes = () => S.primes ?? anneePrevue();
  function vuePrimes() {
    const y = anneePrimes(), a = A(), l = primesAnnee(a, y), p = a.patienteles[y] ?? {}, cle = `patientele-${y}`, forfait = forfaitMedecinTraitant(p), recu = primesRecues(a, y), autre = `prime-${y}`;
    const etat = (x) => (x.recu != null ? '<span class="statut s-justifie"><span aria-hidden="true">✓</span>Reçu</span>' : x.estime == null ? 'À estimer' : x.mois < ceMois() ? 'En attente' : 'Estimé');
    const annees = [...new Set([...anneesConnues(a, aujourdhui()), ...anneesAVenir(), y])].sort(), mois = saisi(autre, 'mois', '1');
    return `${choix('Année des primes', annees.map((x) => [x, x]), 'act-primes', y)}<h2 class="manchette">Primes ${y}</h2>
    ${l.length ? cartes([['Prévues', eu(l.reduce((s, x) => s + (x.recu ?? x.estime ?? 0), 0)), 'reçues et estimées'], ['Déjà reçues', eu(recu), ''], forfait != null && ['Forfait médecin traitant', eu(forfait), 'en quatre parts']]) : ''}
    ${bloc('Primes de la Sécurité sociale', `<p>Chaque prime est d’abord estimée, puis remplacée par le montant reçu.</p>${l.length ? formulaire('recues', `recues-${y}`, `${tableau('Primes', ['Prime', 'Versement', 'Estimé', 'Reçu', 'État'], l.map((x) => [`${esc(x.nom)}${x.prevue ? '' : `<br><button type="button" class="lien" data-a="act-oter-prime" data-v="${esc(x.id)}">Retirer</button>`}`, x.quand ?? nomMois(x.mois), eu(x.estime), entree(`recues-${y}`, `recu-${x.id}`, montant(x.recu), `aria-label="Reçu : ${esc(x.nom)}"`), etat(x)]), null, [1, 4])}${enregistrer}`, `data-annee="${y}"`) : `<p class="doux">Aucune prime notée pour ${y}.</p>`}`)}
    ${y >= 2026 ? bloc(`Votre patientèle au 31 décembre ${y - 1}`, `<p class="doux">Des nombres de patients seulement. Ils servent à estimer les primes de ${y}.</p>${formulaire('patientele', cle, `${tableau('Patientèle', ['Âge', 'Sans ALD', 'Avec ALD'], TRANCHES.map((t) => [t.nom, ...['Sans', 'Ald'].map((k) => entree(cle, `${t.cle}${k}`, p[`${t.cle}${k}`], `aria-label="${t.nom}, ${k === 'Ald' ? 'avec' : 'sans'} ALD"`))]))}
    <div class="champs">${champ(cle, 'nonVus', 'Patients non vus depuis deux ans', p.nonVus)}${champ(cle, 'c2s', 'Complémentaire santé solidaire', p.c2s)}${y >= 2027 ? `${champ(cle, 'prevention', `Indicateurs de prévention validés en ${y - 1}`, p.prevention)}${champ(cle, 'donum', `Donum attendue, ${eu(DONUM_MAX)} au plus`, montant(p.donum))}` : ''}</div>
    <label class="case"><input type="checkbox" name="zone"${saisi(cle, 'zone', p.zone !== false) ? ' checked' : ''}> Cabinet en zone ZIP ou QPV : 10 % de plus. À vérifier chaque année sur amelipro</label><label class="case"><input type="checkbox" name="ans67"${saisi(cle, 'ans67', !!p.ans67) ? ' checked' : ''}> 67 ans ou plus au 31 décembre ${y - 1} : 10 % de plus</label>
    ${enregistrer}<p class="doux">Les patients non vus depuis deux ans se comptent à part, pas dans le tableau. Barème d’Ameli en vigueur depuis janvier 2026. C’est une estimation : le montant versé fait foi.</p>`, `data-annee="${y}"`)}`) : ''}
    ${bloc('Ajouter une autre prime', formulaire('prime', autre, `<div class="champs"><label class="champ">Nom<input name="nom" required maxlength="60" placeholder="Rosp, forfait structure…" value="${esc(saisi(autre, 'nom'))}"></label><label class="champ">Mois de versement<select name="mois">${MOIS.map((n, i) => option(String(i + 1), `${n} ${y}`, mois)).join('')}</select></label>${champ(autre, 'recu', 'Montant reçu, en euros', null, 'required')}</div><div class="boutons"><button class="btn">Ajouter</button></div>`, `data-annee="${y}"`))}`;
  }

  // ---------- Actions ----------
  const montrer = (o) => { Object.assign(S, o); rendre(); };
  const actions = {
    'act-vue': ({ v }) => { montrer({ vue: v }); scrollTo(0, 0); },
    'act-annee': ({ v }) => { const m = S.mois?.slice(5); montrer({ annee: Number(v), mois: S.vue === 'mois' && m ? `${v}-${m}` : null }); },
    'act-ouvrir-annee': ({ v }) => { montrer({ vue: 'annee', annee: Number(v), mois: null }); scrollTo(0, 0); },
    'act-mois': ({ v }) => montrer({ mois: v, annee: Number(v.slice(0, 4)) }),
    'act-voir-mois': ({ v }) => { montrer({ vue: 'mois', mois: v, annee: Number(v.slice(0, 4)) }); scrollTo(0, 0); },
    'act-prevue': ({ v }) => montrer({ prevue: Number(v) }),
    'act-primes': ({ v }) => montrer({ primes: Number(v) }),
    'act-grille': ({ v }) => montrer({ grille: Number(v) }),
    'act-reprendre': ({ v }) => { S.ouverts.add('reprise'); montrer({ vue: 'saisie', grille: Number(v) }); document.querySelector('#act-reprise')?.scrollIntoView(); },
    'act-anciens': () => montrer({ anciens: !S.anciens }),
    'act-jour': ({ v }) => { oublier('journee'); montrer({ jour: v }); document.querySelector('[data-form=act-journee] [name=recettes]')?.focus(); },
    'act-saisir': () => { S.vue = 'saisie'; S.jour = null; aller(); },
    async 'act-sans'() { const date = document.querySelector('[data-form=act-journee]').date.value; if (!date) return; oublier('journee'); S.jour = null; await noter({ type: 'activite-journee', date, sans: true }); dire(`C’est noté : pas de consultation le ${dateFr(date)}.`); },
    'act-oter-absence': ({ v }) => noter({ type: 'activite-absence', absence: v, annule: true }),
    'act-oter-prime': ({ v }) => noter({ type: 'activite-prime', prime: v, annule: true }),
    'act-oter-essai': ({ v }) => montrer({ essais: S.essais.filter((x) => x.id !== v) }),
  };

  const identifiant = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  /** Un formulaire validé devient un ou plusieurs événements du journal ; null si la saisie est à corriger. */
  const formulaires = {
    journee(f) {
      const v = lire(f, { recettes: null, facture: null }, ['recettes']);
      if (!v) return null;
      if (v.recettes == null || v.facture == null) { dire('Il faut le nombre de recettes et le total facturé.'); return null; }
      S.jour = null;
      return { evs: [{ type: 'activite-journee', date: f.date.value, ...v }], dit: `Enregistré pour ${jourLong(f.date.value)}.` };
    },
    mois(f) {
      const v = lire(f, Object.fromEntries(['recettes', 'facture', 'paye', ...Object.keys(REGLEMENTS), ...Object.keys(ACTES)].map((k) => [k, A().mois[f.dataset.mois]?.[k]])), ['recettes']);
      return v && { evs: Object.keys(v).length ? [{ type: 'activite-mois', mois: f.dataset.mois, valeurs: v, le: aujourdhui() }] : [] };
    },
    // Le payé affiché vaut confirmation : même inchangé, il est noté comme vérifié aujourd'hui.
    payes(f) {
      const l = [...f.querySelectorAll('[name^=paye-]')].map((c) => c.name.slice(5)), avant = {};
      for (const m of l) { avant[`facture-${m}`] = null; avant[`paye-${m}`] = null; }
      avant.esp = A().mois[f.dataset.esp]?.esp;
      const v = lire(f, avant);
      if (!v) return null;
      const evs = l.map((m) => ({ m, valeurs: { ...(v[`facture-${m}`] != null ? { facture: v[`facture-${m}`] } : {}), ...(v[`paye-${m}`] != null ? { paye: v[`paye-${m}`] } : A().mois[m]?.paye != null ? { paye: null } : {}), ...(m === f.dataset.esp && 'esp' in v ? { esp: v.esp } : {}) } }));
      return { evs: evs.filter((x) => Object.keys(x.valeurs).length).map((x) => ({ type: 'activite-mois', mois: x.m, valeurs: x.valeurs, le: aujourdhui() })) };
    },
    annee(f) {
      const y = f.dataset.annee, avant = { objectif: A().objectifs[y] }, entiers = [];
      for (const c of f.querySelectorAll('[name*="-"]')) { const [k, ...m] = c.name.split('-'); avant[c.name] = A().mois[m.join('-')]?.[k]; if (k === 'recettes') entiers.push(c.name); }
      const v = lire(f, avant, entiers);
      if (!v) return null;
      const parMois = {};
      for (const [nom, x] of Object.entries(v)) if (nom !== 'objectif') { const [k, ...m] = nom.split('-'); (parMois[m.join('-')] ??= {})[k] = x; }
      return { evs: [...Object.entries(parMois).map(([mois, valeurs]) => ({ type: 'activite-mois', mois, valeurs, le: aujourdhui() })), ...('objectif' in v ? [{ type: 'activite-objectif', annee: Number(y), montant: v.objectif }] : [])], dit: `Année ${y} enregistrée.` };
    },
    objectif(f) { const y = Number(f.dataset.annee), v = lire(f, { objectif: A().objectifs[y] }); return v && { evs: 'objectif' in v ? [{ type: 'activite-objectif', annee: y, montant: v.objectif }] : [] }; },
    essai(f) { const x = semaineDe(f.jour.value); if (!S.essais.some((e) => e.id === x.id)) S.essais.push(x); return { evs: [], dit: ' ' }; },
    absence(f) {
      const debut = f.debut.value, fin = f.fin.value || debut;
      if (fin < debut || ecartJours(debut, fin) > 366) { dire('La date de fin doit suivre la date de début.'); f.fin.focus(); return null; }
      return { evs: [{ type: 'activite-absence', absence: identifiant(), sorte: f.sorte.value, debut, fin, moment: f.moment.value }], dit: 'Absence ajoutée.' };
    },
    reglages(f) { return { evs: [{ type: 'activite-reglage', valeurs: { delai: Number(f.delai.value), semaine: Object.fromEntries([1, 2, 3, 4, 5].map((j) => [j, [f[`s${j}0`].checked, f[`s${j}1`].checked]])) } }] }; },
    recues(f) {
      const l = primesAnnee(A(), Number(f.dataset.annee)), v = lire(f, Object.fromEntries(l.map((x) => [`recu-${x.id}`, x.recu])));
      return v && { evs: Object.entries(v).map(([k, recu]) => ({ type: 'activite-prime', prime: k.slice(5), valeurs: { recu } })) };
    },
    patientele(f) {
      const p = A().patienteles[f.dataset.annee] ?? {}, noms = [...TRANCHES.flatMap((t) => [`${t.cle}Sans`, `${t.cle}Ald`]), 'nonVus', 'c2s', 'prevention'], v = lire(f, Object.fromEntries([...noms, 'donum'].map((k) => [k, p[k]])), noms);
      return v && { evs: [{ type: 'activite-patientele', annee: Number(f.dataset.annee), valeurs: { ...v, zone: f.zone.checked, ans67: f.ans67.checked } }] };
    },
    prime(f) {
      const v = lire(f, { recu: null });
      return v && { evs: [{ type: 'activite-prime', prime: identifiant(), valeurs: { nom: f.nom.value.trim(), mois: cleMois(f.dataset.annee, Number(f.mois.value) - 1), recu: v.recu } }], dit: 'Prime ajoutée.' };
    },
  };

  const mien = (ev) => ev.target.closest?.('form[data-form^=act-]');
  document.addEventListener('input', (ev) => {
    const f = mien(ev), t = ev.target;
    if (!f || !t.name) return;
    if (f.dataset.cle === 'journee' && t.name === 'date') {
      // Autre jour choisi : on montre ce qui y est déjà saisi, sans redessiner pendant la frappe de la date.
      if (!t.value || t.value < '2002' || t.value > aujourdhui()) return;
      S.jour = t.value; oublier('journee');
      const x = A().journees[t.value];
      f.recettes.value = x?.recettes ?? ''; f.facture.value = montant(x?.facture);
      document.querySelector('#act-titre-jour').textContent = titreJour(t.value);
      return;
    }
    S.brouillon[`${f.dataset.cle}|${t.name}`] = t.type === 'checkbox' ? t.checked : t.value;
  });
  document.addEventListener('toggle', (ev) => { const k = ev.target.dataset?.act; if (k) S.ouverts[ev.target.open ? 'add' : 'delete'](k); }, true);
  document.addEventListener('submit', async (ev) => {
    const f = mien(ev);
    if (!f) return;
    ev.preventDefault();
    const r = formulaires[f.dataset.form.slice(4)](f);
    if (!r) return;
    document.activeElement?.blur();
    // Effacé avant l'écriture, qui redessine l'écran ; remis si elle échoue, pour ne rien perdre.
    const garde = { ...S.brouillon };
    oublier(f.dataset.cle);
    try { if (r.evs.length) await noter(...r.evs); else rendre(); dire(r.dit?.trim() ?? (r.evs.length ? 'C’est enregistré.' : 'Rien n’a changé.')); } catch (err) { console.error(err); S.brouillon = garde; dire(`Cela n’a pas marché : ${err?.message ?? err}`); }
  });

  return {
    actions,
    vue: () => `<div class="sous" role="group" aria-label="Rubriques">${Object.entries(VUES).map(([k, t]) => `<button type="button" data-a="act-vue" data-v="${k}" aria-current="${S.vue === k}">${t}</button>`).join('')}</div><div class="activite">${{ annee: vueAnnee, mois: vueMois, toutes: vueToutes, prevision: vuePrevision, saisie: vueSaisie, primes: vuePrimes }[S.vue]()}</div>`,
    /** Demandes pour la page d'accueil : [titre, texte, boutons]. */
    aFaire() {
      const soirs = soirsASaisir(A(), aujourdhui(), new Date().getHours()), payes = payesAMettreAJour(A(), aujourdhui()), l = [];
      if (soirs.length) l.push([soirs.length > 1 ? `Saisir ${soirs.length} journées de consultation` : `Saisir la journée de ${jourLong(soirs[0])}`, `Deux chiffres à recopier d’HelloDoc : nombre de recettes et total facturé.${soirs.length > 1 ? ` ${maj(soirs.map(jourLong).join(', '))}.` : ''}`, [btn('Saisir', 'act-saisir', {}, true)]]);
      if (payes.length) l.push([`Mettre à jour le payé de ${pluriel(payes.length, 'mois', 'mois')}`, `${maj(payes.map((m) => nomMois(m.mois)).join(', '))} : recopiez le payé affiché aujourd’hui dans HelloDoc.`, [btn('Mettre à jour', 'act-saisir', {}, true)]]);
      return l;
    },
  };
}
