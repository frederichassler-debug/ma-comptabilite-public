// Écrans de l'onglet Impôts : simulation de la 2035. Les calculs sont dans coeur/fiscal.js.
import { dateCourte, dateFr, euros, lireMontant } from './coeur/texte.js';
import { AILLEURS, DEPENSES, GROUPES, NOMS, RECETTES, cleFiscale, groupes, referenceDe, reserves, simuler } from './coeur/fiscal.js';
import { bilanAnnee, primesRecues } from './coeur/activite.js';

const VUES = { resultat: 'Simulation 2035', ranger: 'Ranger les opérations', reglages: 'Compléter' };
const DUREES = [3, 4, 5, 7, 10];

/** outils : état du programme, écriture dans le journal et petites fonctions d'écran de main.js. */
export function creerImpots({ M, nomCompte, noter, rendre, dire, chercher2035, esc, btn, option, pluriel, aujourdhui }) {
  const S = { vue: 'resultat', annee: null, entiere: true, tout: false, ouverte: '', groupe: '', cherche: null, brouillon: {} };
  const F = () => M.e.fiscal, cette = () => Number(aujourdhui().slice(0, 4));
  const donnees = () => ({ operations: M.e.operations, releves: M.e.releves, statuts: M.statuts, fournisseurs: M.fournisseurs, fiscal: F(), debutSuivi: M.e.reglages.debutSuivi });
  const annees = () => [...new Set([...M.e.operations.filter((o) => o.date >= M.e.reglages.debutSuivi).map((o) => Number(o.date.slice(0, 4))), cette()])].sort();
  // En janvier, c'est l'année qui vient de finir qui se déclare.
  const annee = () => { const l = annees(); return S.annee ?? (Number(aujourdhui().slice(5, 7)) <= 6 && l.includes(cette() - 1) ? cette() - 1 : cette()); };
  const calcul = () => simuler(donnees(), annee(), { entiere: S.entiere });

  const eu = (n) => `${n < 0 ? '−' : ''}${String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f')}\u00a0€`;
  const ce = (c) => eu(Math.round(c / 100));
  const bloc = (titre, corps) => `<section class="bloc"><h2>${titre}</h2>${corps}</section>`;
  const choixAnnee = () => `<div class="puces" role="group" aria-label="Choix de l’année">${annees().map((y) => `<button type="button" data-a="imp-annee" data-v="${y}" aria-pressed="${y === annee()}">${y}</button>`).join('')}</div>`;
  const montant = (c) => (c == null ? '' : (c / 100).toFixed(2).replace('.', ',').replace(/,00$/, ''));
  const identifiant = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

  /** Liste des lignes possibles. positif : recette ou remboursement. */
  function choixLigne(positif, choisi, donnee, nom) {
    const groupe = (t, l) => `<optgroup label="${t}">${Object.entries(l).map(([k, x]) => option(k, x.nom ?? x, choisi ?? '')).join('')}</optgroup>`;
    const r = groupe('Recettes', RECETTES), d = groupe(positif ? 'Remboursement d’une dépense' : 'Dépenses professionnelles', DEPENSES), { bien, ...reste } = AILLEURS;
    return `<select ${donnee} aria-label="${esc(nom)}">${option('', 'À ranger', choisi ?? '')}${positif ? r + d : d + groupe('Recettes en moins', RECETTES)}${groupe('Hors des dépenses de l’année', positif ? reste : AILLEURS)}</select>`;
  }

  // ---------- Simulation ----------

  function vueResultat() {
    const y = annee(), s = calcul(), c = s.codes, ref = referenceDe(F(), y), r = s.restant, act = bilanAnnee(M.e.activite, y, aujourdhui()), payes = act.filter((m) => m.paye != null);
    const vide = !M.e.operations.some((o) => o.date.startsWith(`${y}`)) && !s.ajouts.length;
    const tete = `${choixAnnee()}<h2 class="manchette">Simulation de la 2035, année ${y}</h2>`;
    if (vide) return `${tete}<p>Aucun relevé importé pour ${y}. La simulation se remplira avec vos relevés.</p>`;
    const l = reserves(s, { debutSuivi: M.e.reglages.debutSuivi, activite: payes.length === 12 ? payes.reduce((t, m) => t + m.paye, 0) + primesRecues(M.e.activite, y) : null });
    const compare = (n, v) => (v == null ? '' : eu(v)), ecart = (n, v) => (v == null ? '' : n === v ? '=' : `${n > v ? '+' : '−'}\u202f${eu(Math.abs(n - v))}`);
    const dates = Object.entries(s.couverture.comptes).filter(([, x]) => x.au).map(([id, x]) => `${nomCompte(id)} jusqu’au ${dateFr(x.au, false)}`).join(', ');
    const rangee = (n, code, nom, v, avant, classe = '', cle = '') => `<tr class="${classe}"><td class="nb num">${n ?? ''}</td><th scope="row">${cle && s.detail[cle]?.length ? `<button type="button" class="lien" data-a="imp-detail" data-v="${cle}" aria-expanded="${S.ouverte === cle}">${nom}</button>` : nom}</th><td class="doux">${code ?? ''}</td><td class="nb">${eu(v)}</td>${ref ? `<td class="nb">${compare(v, avant)}</td><td class="nb doux">${ecart(v, avant)}</td>` : ''}</tr>${cle && S.ouverte === cle && s.detail[cle]?.length ? `<tr><td></td><td colspan="${ref ? 5 : 3}">${detail(s, cle)}</td></tr>` : ''}`;
    const ligne = (k, def) => (s.lignes[k] || ref?.lignes?.[k] || s.detail[k]?.length ? rangee(def.n, def.code, def.nom, def.moins ? -s.lignes[k] : s.lignes[k], ref?.lignes?.[k], def.groupe ? 'sous-ligne' : '', k) : '');
    const total = (n, code, nom, v = c[code]) => rangee(n, code, nom, v, ref?.codes?.[code], 'total');
    const depenses = [], faits = new Set();
    for (const [k, d] of Object.entries(DEPENSES)) {
      if (d.groupe && !faits.has(d.groupe)) { faits.add(d.groupe); if (c[d.groupe] || ref?.codes?.[d.groupe]) depenses.push(rangee('', d.groupe, GROUPES[d.groupe], c[d.groupe], ref?.codes?.[d.groupe], 'sous-total')); }
      depenses.push(ligne(k, d));
    }
    const extreme = s.resultat + Math.round((r.montantRecettes - r.montantDepenses) / 100);
    return `${tete}
    ${s.couverture.incomplete ? `<div class="puces" role="group" aria-label="Période">${[[1, 'Année entière, estimée'], [0, 'Relevés reçus seulement']].map(([v, t]) => `<button type="button" data-a="imp-entiere" data-v="${v}" aria-pressed="${!!v === s.prolongee}"${v && !s.couverture.possible ? ' disabled' : ''}>${t}</button>`).join('')}</div><p class="doux">Relevés reçus : ${esc(dates)}. ${s.couverture.possible ? 'L’année entière prolonge vos recettes et vos dépenses courantes au même rythme.' : 'L’estimation de l’année entière demande au moins trois mois de relevés.'}</p>` : ''}
    <div class="cartes"><div><span>${s.resultat < 0 ? 'Déficit estimé' : 'Bénéfice estimé'}</span><b class="nb">${eu(Math.abs(s.resultat))}</b><span class="doux">${ref ? `${eu(ref.resultat)} en ${ref.annee}` : 'à reporter sur la 2042'}</span></div>
      <div><span>Recettes</span><b class="nb">${eu(c.AG)}</b><span class="doux">${ref ? `${eu(ref.codes.AG)} en ${ref.annee}` : ''}</span></div>
      <div><span>Dépenses</span><b class="nb">${eu(c.BR)}</b><span class="doux">${ref ? `${eu(ref.codes.BR)} en ${ref.annee}` : ''}</span></div>
      <div><span>Abattements secteur 1</span><b class="nb">${eu(c.CL)}</b><span class="doux">3 % et groupe III</span></div></div>
    ${s.aRanger.length ? `<div class="alerte"><p><b>${pluriel(s.aRanger.length, 'opération')} à ranger.</b> ${[r.depenses && `${pluriel(r.depenses, 'dépense')} pour ${ce(r.montantDepenses)}`, r.recettes && `${pluriel(r.recettes, 'recette')} pour ${ce(r.montantRecettes)}`].filter(Boolean).join(' et ')} ne ${s.aRanger.length > 1 ? 'comptent' : 'compte'} pas encore. Si tout était professionnel, le résultat serait d’environ ${eu(extreme)}.</p><div class="boutons">${btn('Ranger', 'imp-vue', { v: 'ranger' }, true)}</div></div>` : ''}
    ${l.length ? bloc('Ce qui peut changer le résultat', `<ul class="simple">${l.map((t) => `<li class="ligne">${esc(t)}</li>`).join('')}</ul><div class="boutons">${btn('Compléter', 'imp-vue', { v: 'reglages' })}</div>`) : ''}
    ${bloc('Votre 2035, ligne par ligne', `<p class="doux">Cliquez sur une ligne pour voir ses opérations.${ref ? '' : ' Reprenez votre dernière 2035 dans « Compléter » pour comparer.'}</p><div class="tableau"><table class="formulaire" aria-label="Simulation de la 2035"><thead><tr><th class="nb">Ligne</th><th>Intitulé</th><th>Case</th><th class="nb">${y}</th>${ref ? `<th class="nb">${ref.annee}</th><th class="nb">Écart</th>` : ''}</tr></thead><tbody>
      ${Object.entries(RECETTES).map(([k, d]) => ligne(k, d)).join('')}${total(7, 'AG', 'Total des recettes')}
      ${depenses.join('')}${total(33, 'BR', 'Total des dépenses')}
      ${c.CF ? total(39, 'CF', 'Insuffisance') : total(34, 'CA', 'Excédent')}
      ${rangee(36, 'CC', 'Divers à réintégrer', c.CC, ref?.codes?.CC)}
      ${rangee(41, 'CH', 'Amortissements', -c.CH, ref && -ref.codes.CH)}
      ${rangee(43, 'DG', 'Déduction de 3 %, secteur 1', -c.DG, ref?.codes?.DG ? -ref.codes.DG : null)}
      ${rangee(43, 'DH', 'Abattement du groupe III, secteur 1', -c.DH, ref?.codes?.DH ? -ref.codes.DH : null)}
      ${s.resultat < 0 ? total(47, 'CR', 'Déficit') : total(46, 'CP', 'Bénéfice')}</tbody></table></div>
      ${s.lignes.reception ? `<p class="doux">Vous déduisez ${eu(s.lignes.reception)} de réception et congrès en frais réels. L’abattement de 2 % qui les remplace, avec les petits déplacements, serait de ${eu(s.deuxPourCent)} ; les deux ne se cumulent pas.</p>` : ''}
      <p class="doux">Estimation d’après vos relevés et le formulaire de 2026. Votre comptable garde le dernier mot : la vraie déclaration peut différer.</p>`)}`;
  }

  function detail(s, cle) {
    const l = [...s.detail[cle]].sort((a, b) => b.date.localeCompare(a.date));
    return `<table class="interieur" aria-label="${esc(NOMS[cle])}"><tbody>${l.map((o) => `<tr><td>${dateCourte(o.date)}</td><td class="libelle">${esc(o.libelle)}</td><td class="nb">${euros(o.montant)}</td><td>${choixLigne(o.montant > 0, cle, `data-imp-op="${esc(o.id)}"`, `Ligne de ${o.libelle}`)}</td></tr>`).join('')}</tbody></table>`;
  }

  // ---------- Ranger ----------

  function vueRanger() {
    const s = calcul(), y = annee(), ops = S.tout ? M.e.operations.filter((o) => s.rang.has(o.id) && o.date.startsWith(`${y}`)) : s.aRanger, l = groupes(ops);
    const commune = (g) => { const v = new Set(g.ops.map((o) => s.rang.get(o.id).ligne ?? '')); return v.size === 1 ? [...v][0] : null; };
    return `${choixAnnee()}<h2 class="manchette">Ranger les opérations de ${y}</h2>
    <div class="puces" role="group" aria-label="Opérations montrées">${[[0, `À ranger (${s.aRanger.length})`], [1, 'Toutes']].map(([v, t]) => `<button type="button" data-a="imp-tout" data-v="${v}" aria-pressed="${!!v === S.tout}">${t}</button>`).join('')}</div>
    <p>Une réponse vaut pour toutes les opérations du même nom, y compris les prochaines. Si elles diffèrent, ouvrez le détail et répondez ligne par ligne.</p>
    ${l.length ? `<div class="tableau"><table aria-label="Opérations à ranger"><thead><tr><th>Nom</th><th class="nb">Total</th><th>Ligne de la 2035</th></tr></thead><tbody>${l.map((g) => {
    const v = commune(g), nom = g.seule ? g.ops[0].libelle : g.cle.slice(2), ouvert = S.groupe === g.cle, attr = g.seule ? `data-imp-op="${esc(g.ops[0].id)}"` : `data-imp-regle="${esc(g.cle)}"`;
    return `<tr><td class="libelle"><b>${esc(nom)}</b><br><button type="button" class="lien" data-a="imp-groupe" data-v="${esc(g.cle)}" aria-expanded="${ouvert}">${pluriel(g.ops.length, 'opération')}</button></td><td class="nb">${euros(g.total)}</td><td>${v == null ? `<span class="doux">Plusieurs lignes</span><br>` : ''}${choixLigne(g.total > 0, v ?? '', attr, `Ligne de ${nom}`)}</td></tr>${ouvert ? g.ops.map((o) => `<tr class="interieur"><td class="libelle">${dateCourte(o.date)} · ${esc(o.libelle)}</td><td class="nb">${euros(o.montant)}</td><td>${choixLigne(o.montant > 0, s.rang.get(o.id).ligne ?? '', `data-imp-op="${esc(o.id)}"`, `Ligne de ${o.libelle} du ${dateCourte(o.date)}`)}</td></tr>`).join('') : ''}`;
  }).join('')}</tbody></table></div>` : '<p>Tout est rangé.</p>'}`;
  }

  // ---------- Compléter ----------

  const saisi = (cle, nom, defaut) => S.brouillon[`${cle}|${nom}`] ?? defaut ?? '';
  const oublier = (cle) => { for (const k of Object.keys(S.brouillon)) if (k.startsWith(`${cle}|`)) delete S.brouillon[k]; };
  const champ = (cle, nom, titre, valeur, aide = '') => `<label class="champ">${titre}<input name="${nom}" inputmode="decimal" autocomplete="off" value="${esc(saisi(cle, nom, valeur))}">${aide ? `<span>${aide}</span>` : ''}</label>`;

  function vueReglages() {
    const y = annee(), s = calcul(), r = F().annees[y] ?? {}, refs = Object.values(F().references).sort((a, b) => b.annee - a.annee), cle = `annee-${y}`, forfait = saisi(cle, 'voiture', r.voiture ?? 'reel') === 'forfait';
    return `${choixAnnee()}<h2 class="manchette">Compléter l’année ${y}</h2>
    ${bloc('Mes anciennes 2035', `<p>Le programme lit les 2035 en PDF de votre dossier Comptabilité, pour comparer les années et reprendre le matériel encore à amortir. Un document scanné n’est pas lu.</p>
      ${refs.length ? `<ul class="simple">${refs.map((x) => `<li class="ligne"><span>${x.annee} : ${x.resultat < 0 ? 'déficit' : 'bénéfice'} de ${eu(Math.abs(x.resultat))}</span><span class="doux">${x.biens.length ? pluriel(x.biens.length, 'bien') + ' encore à amortir' : 'aucun amortissement repris'}</span></li>`).join('')}</ul>` : ''}
      <div class="boutons"><button type="button" class="btn${refs.length ? '' : ' fort'}" data-a="imp-chercher"${S.cherche ? ' disabled' : ''}>${S.cherche ?? 'Chercher mes 2035'}</button></div>`)}
    ${bloc('Ce que les relevés ne disent pas', `<form class="act" data-form="imp-annee" data-cle="${cle}">
      ${champ(cle, 'csg', 'CSG et CRDS payées dans l’année', montant(r.csg), 'Total écrit sur les documents de l’URSSAF. Le programme en déduit la part autorisée et retire le reste.')}
      <label class="champ">Voiture<select name="voiture">${option('reel', 'Frais réels', forfait ? 'forfait' : 'reel')}${option('forfait', 'Forfait kilométrique', forfait ? 'forfait' : 'reel')}</select></label>
      ${champ(cle, 'forfait', 'Indemnité kilométrique, si forfait', montant(r.forfait), 'Elle remplace alors toutes les dépenses de voiture de l’année.')}
      ${champ(cle, 'reintegrerVoiture', 'Voiture : part à ne pas déduire', montant(r.reintegrerVoiture), 'Usage personnel et part non déductible des loyers. Écrivez 0 s’il n’y en a pas.')}
      ${champ(cle, 'reintegrerAutres', 'Autres sommes à ne pas déduire', montant(r.reintegrerAutres), 'Par exemple les intérêts d’un découvert.')}
      <label class="case"><input type="checkbox" name="secteur1"${saisi(cle, 'secteur1', r.secteur1 !== false) ? ' checked' : ''}> Médecin conventionné de secteur 1 : déduire les 3 % et l’abattement du groupe III</label>
      <div class="boutons"><button class="btn fort">Enregistrer</button></div></form>`)}
    ${bloc('Payé ou reçu hors des comptes pro', `<p class="doux">Une dépense professionnelle réglée avec un compte personnel, ou des espèces gardées.</p>
      ${s.ajouts.length ? `<ul class="simple">${s.ajouts.map((a) => `<li class="ligne"><span>${esc(a.libelle)}<br><span class="doux">${esc(NOMS[a.ligne])}</span></span><span class="nb">${euros(a.montant)} <button type="button" class="lien" data-a="imp-oter" data-type="ajout" data-v="${esc(a.id)}">Retirer</button></span></li>`).join('')}</ul>` : ''}
      <form class="act" data-form="imp-ajout" data-cle="ajout"><div class="champs"><label class="champ">Description<input name="libelle" required maxlength="60" value="${esc(saisi('ajout', 'libelle'))}"></label>${champ('ajout', 'montant', 'Montant', '')}
      <label class="champ">Ligne<select name="ligne" required>${option('', 'Choisir', saisi('ajout', 'ligne'))}${Object.entries({ ...RECETTES, ...DEPENSES }).map(([k, d]) => option(k, d.nom, saisi('ajout', 'ligne'))).join('')}</select></label></div><div class="boutons"><button class="btn">Ajouter</button></div></form>`)}
    ${bloc('Matériel à amortir', `<p class="doux">Au-delà de 500 € hors taxes, un achat se déduit sur plusieurs années.</p>
      ${s.biens.length ? `<div class="tableau"><table aria-label="Matériel à amortir"><thead><tr><th>Bien</th><th>Acheté le</th><th class="nb">Prix</th><th>Durée</th><th class="nb">Déduit en ${y}</th></tr></thead><tbody>${s.biens.map((b) => `<tr><td class="libelle">${esc(b.libelle)}<br><span class="doux">${esc(b.origine)}</span></td><td>${dateCourte(b.date)}</td><td class="nb">${euros(b.montant)}</td><td>${b.op ? `<select data-imp-duree="${esc(b.op)}" aria-label="Durée pour ${esc(b.libelle)}">${DUREES.map((d) => option(String(d), `${d} ans`, String(b.duree))).join('')}</select>` : b.duree ? `${b.duree} ans <button type="button" class="lien" data-a="imp-oter" data-type="bien" data-v="${esc(b.id)}">Retirer</button>` : ''}</td><td class="nb">${euros(b.dotation)}</td></tr>`).join('')}</tbody></table></div>` : ''}
      <form class="act" data-form="imp-bien" data-cle="bien"><div class="champs"><label class="champ">Bien<input name="libelle" required maxlength="60" value="${esc(saisi('bien', 'libelle'))}"></label><label class="champ">Acheté le<input type="date" name="date" required value="${esc(saisi('bien', 'date'))}"></label>${champ('bien', 'montant', 'Prix payé', '')}
      <label class="champ">Durée<select name="duree">${DUREES.map((d) => option(String(d), `${d} ans`, String(saisi('bien', 'duree', 5)))).join('')}</select></label></div><p class="doux">Pour un achat déjà sur vos relevés, choisissez plutôt « Matériel à amortir » dans « Ranger les opérations ».</p><div class="boutons"><button class="btn">Ajouter</button></div></form>`)}`;
  }

  // ---------- Actions ----------

  const actions = {
    'imp-vue': ({ v }) => { S.vue = v; rendre(); scrollTo(0, 0); },
    'imp-annee': ({ v }) => { S.annee = Number(v); S.ouverte = S.groupe = ''; rendre(); },
    'imp-entiere': ({ v }) => { S.entiere = v === '1'; rendre(); },
    'imp-tout': ({ v }) => { S.tout = v === '1'; rendre(); },
    'imp-detail': ({ v }) => { S.ouverte = S.ouverte === v ? '' : v; rendre(); },
    'imp-groupe': ({ v }) => { S.groupe = S.groupe === v ? '' : v; rendre(); },
    async 'imp-oter'({ type, v }) { await noter({ type: `fiscal-${type}`, [type]: v, annule: true }); dire('Retiré.'); },
    async 'imp-chercher'() {
      if (!M.e.reglages.racine) return dire('Choisissez d’abord votre dossier Comptabilité dans « Réglages ».');
      S.cherche = 'Recherche en cours…'; rendre();
      try {
        const l = (await chercher2035()).filter((r) => JSON.stringify(F().references[r.annee]) !== JSON.stringify(r));
        if (l.length) await noter(...l.map((reference) => ({ type: 'fiscal-reference', annee: reference.annee, reference })));
        dire(l.length ? `2035 reprise : ${l.map((r) => r.annee).sort().join(', ')}.` : Object.keys(F().references).length ? 'Rien de nouveau.' : 'Aucune 2035 lisible trouvée dans votre dossier Comptabilité.');
      } finally { S.cherche = null; rendre(); }
    },
  };

  const lireChamp = (f, nom) => { const t = f.elements[nom].value.trim(), v = t === '' ? null : lireMontant(t); if (t !== '' && (v == null || v < 0)) { dire('Ce montant n’est pas lisible. Exemple : 985,50'); f.elements[nom].focus(); return undefined; } return v; };
  const formulaires = {
    annee(f) {
      const valeurs = { voiture: f.voiture.value, secteur1: f.secteur1.checked };
      for (const k of ['csg', 'forfait', 'reintegrerVoiture', 'reintegrerAutres']) { const v = lireChamp(f, k); if (v === undefined) return null; valeurs[k] = v; }
      if (valeurs.voiture === 'forfait' && !valeurs.forfait) { dire('Écrivez l’indemnité kilométrique de l’année.'); f.forfait.focus(); return null; }
      return { type: 'fiscal-annee', annee: annee(), valeurs };
    },
    ajout(f) { const m = lireChamp(f, 'montant'); if (!m) { if (m !== undefined) dire('Écrivez un montant.'); return null; } return { type: 'fiscal-ajout', ajout: identifiant(), annee: annee(), ligne: f.ligne.value, libelle: f.libelle.value.trim(), montant: m }; },
    bien(f) { const m = lireChamp(f, 'montant'); if (!m) { if (m !== undefined) dire('Écrivez un montant.'); return null; } return { type: 'fiscal-bien', bien: identifiant(), libelle: f.libelle.value.trim(), date: f.date.value, montant: m, duree: Number(f.duree.value) }; },
  };
  const mien = (ev) => ev.target.closest?.('form[data-form^=imp-]');
  document.addEventListener('input', (ev) => { const f = mien(ev), t = ev.target; if (f && t.name) S.brouillon[`${f.dataset.cle}|${t.name}`] = t.type === 'checkbox' ? t.checked : t.value; });
  document.addEventListener('submit', async (ev) => {
    const f = mien(ev);
    if (!f) return;
    ev.preventDefault();
    const e = formulaires[f.dataset.form.slice(4)](f);
    if (!e) return;
    document.activeElement?.blur();
    const garde = { ...S.brouillon };
    oublier(f.dataset.cle);
    try { await noter(e); dire('C’est enregistré.'); } catch (err) { console.error(err); S.brouillon = garde; dire(`Cela n’a pas marché : ${err?.message ?? err}`); }
  });
  document.addEventListener('change', async (ev) => {
    const { impOp, impRegle, impDuree } = ev.target.dataset ?? {}, v = ev.target.value || null;
    if (!impOp && !impRegle && !impDuree) return;
    try {
      if (impDuree) await noter({ type: 'fiscal-ligne', op: impDuree, ligne: 'bien', duree: Number(v) });
      else if (impOp) await noter({ type: 'fiscal-ligne', op: impOp, ligne: v });
      else {
        // La réponse pour un nom remplace celles données ligne par ligne sous ce nom.
        const une = M.e.operations.filter((o) => F().lignes[o.id] && cleFiscale(o) === impRegle);
        await noter({ type: 'fiscal-regle', cle: impRegle, ligne: v }, ...une.map((o) => ({ type: 'fiscal-ligne', op: o.id, ligne: null })));
      }
      if (!impDuree) dire(v ? `Rangé dans « ${NOMS[v]} ».` : 'Votre réponse est retirée.');
    } catch (err) { console.error(err); dire(`Cela n’a pas marché : ${err?.message ?? err}`); }
  });

  return {
    actions,
    vue: () => `<div class="sous" role="group" aria-label="Rubriques">${Object.entries(VUES).map(([k, t]) => `<button type="button" data-a="imp-vue" data-v="${k}" aria-current="${S.vue === k}">${t}</button>`).join('')}</div><div class="activite impots">${{ resultat: vueResultat, ranger: vueRanger, reglages: vueReglages }[S.vue]()}</div>`,
  };
}
