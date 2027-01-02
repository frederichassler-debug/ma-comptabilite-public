// Écrans de l'onglet Procédures. Les règles sont dans coeur/procedures.js.
import { dateFr, euros, lireMontant } from './coeur/texte.js';
import { ETATS, TYPES_MONTANT, cheminIci, cheminPartage, dossiers, lignes, rappels, taches, totaux } from './coeur/procedures.js';

const nouvelleCle = () => crypto.randomUUID().slice(0, 13);
const TITRES = { tache: 'la tâche', date: 'la date', piece: 'la pièce', montant: 'le montant', contact: 'le contact' };

export function creerProcedures({ M, api, noter, rendre, dire, aller, ouvrir, esc, btn, option, pluriel, aujourdhui }) {
  // form : la saisie ouverte, { sorte, cle, valeurs } ; rapide : la tâche en cours de frappe ; retiree : la dernière ligne retirée, pour la remettre.
  const S = { dossier: null, form: null, rapide: {}, retiree: null, faites: false };
  const P = () => M.e.procedures, actif = () => { const l = dossiers(P()); return l.find((d) => d.cle === S.dossier) ?? l[0] ?? null; };
  const dans = (sorte) => lignes(P(), actif().cle, sorte);

  // ---------- Saisies ----------
  const champ = (nom, titre, plus = '') => `<label class="champ">${titre}<input name="${nom}" autocomplete="off" value="${esc(S.form.valeurs[nom] ?? '')}" ${plus}></label>`;
  const zone = (nom, titre) => `<label class="champ">${titre}<textarea name="${nom}" rows="4">${esc(S.form.valeurs[nom] ?? '')}</textarea></label>`;
  const liste = (nom, titre, choix) => `<label class="champ">${titre}<select name="${nom}">${Object.entries(choix).map(([k, t]) => option(k, t, S.form.valeurs[nom])).join('')}</select></label>`;
  const CHAMPS = {
    dossier: () => champ('titre', 'Nom du dossier', 'required maxlength="80"') + champ('contre', 'Contre qui ?', 'maxlength="120"') + champ('reference', 'Référence ou n° de contrat (facultatif)', 'maxlength="80"') + liste('etat', 'Où en est-on ?', ETATS) + zone('resume', 'Le problème en quelques lignes'),
    tache: () => champ('texte', 'Tâche', 'required maxlength="200"') + champ('date', 'À faire avant le (facultatif)', 'type="date"'),
    date: () => champ('date', 'Date', 'type="date" required') + champ('texte', 'Ce qui s’est passé, ou ce qui est prévu', 'required maxlength="300"'),
    piece: () => champ('texte', 'Nom de la pièce', 'required maxlength="160"') + champ('date', 'Date de la pièce (facultatif)', 'type="date"') + (S.form.valeurs.icloud || S.form.valeurs.fichier ? '' : champ('lien', 'Lien, par exemple vers un mail (facultatif)', 'type="url" placeholder="https://" pattern="https://.*"')),
    montant: () => champ('texte', 'Libellé', 'required maxlength="160"') + champ('montant', 'Montant', 'required inputmode="decimal"') + liste('type', 'De quoi s’agit-il ?', TYPES_MONTANT) + champ('date', 'Date (facultatif)', 'type="date"'),
    contact: () => champ('texte', 'Nom', 'required maxlength="120"') + champ('role', 'Rôle', 'maxlength="120"') + champ('tel', 'Téléphone', 'maxlength="30"') + champ('mail', 'Mail', 'type="email"'),
  };
  function formulaire() {
    const { sorte, cle } = S.form;
    return `<form class="act proc-saisie" data-form="proc-saisie">${CHAMPS[sorte]()}<div class="boutons"><button class="btn fort">Enregistrer</button>${btn('Annuler', 'proc-fermer')}${cle ? btn(sorte === 'dossier' ? 'Retirer ce dossier' : `Retirer ${TITRES[sorte]}`, 'proc-retirer', { sorte, cle }) : ''}</div></form>`;
  }
  const enSaisie = (sorte, cle = null) => S.form?.sorte === sorte && S.form.cle === cle;
  const ajout = (sorte, texte, plus = '') => (enSaisie(sorte) ? formulaire() : `<div class="boutons">${btn(texte, 'proc-saisir', { sorte })}${plus}</div>`);
  const modifier = (sorte, x) => `<button type="button" class="lien" data-a="proc-saisir" data-sorte="${sorte}" data-cle="${esc(x.cle)}" aria-label="Modifier ${esc(x.texte)}">Modifier</button>`;
  const rang = (sorte, x, corps, boutons = '') => (enSaisie(sorte, x.cle) ? formulaire() : `<div class="ligne"><div class="libelle">${corps}</div><div class="proc-actions">${boutons}${modifier(sorte, x)}</div></div>`);

  // ---------- Rubriques ----------
  function tache(t) {
    if (enSaisie('tache', t.cle)) return formulaire();
    const retard = !t.fait && t.date && t.date < aujourdhui();
    return `<div class="ligne"><label class="case proc-tache${t.fait ? ' faite' : ''}"><input type="checkbox" data-proc-tache="${esc(t.cle)}"${t.fait ? ' checked' : ''}><span class="libelle"><span class="quoi">${esc(t.texte)}</span>${t.fait ? `<br><span class="doux">Fait le ${dateFr(t.fait)}</span>` : t.date ? `<br><span class="${retard ? 'proc-retard' : 'doux'}">${retard ? 'En retard, prévu' : 'Avant'} le ${dateFr(t.date)}</span>` : ''}</span></label><div class="proc-actions">${modifier('tache', t)}</div></div>`;
  }
  function blocTaches(d) {
    const { aFaire, faites } = taches(P(), d.cle), total = aFaire.length + faites.length;
    return `<section class="bloc"><h2>Tâches à effectuer</h2>${total ? `<p class="doux">${pluriel(faites.length, 'faite', 'faites')} sur ${total}</p>` : ''}
      <div>${aFaire.map(tache).join('') || `<p class="doux">${total ? 'Tout est fait.' : 'Aucune tâche pour l’instant.'}</p>`}</div>
      <form class="proc-rapide" data-form="proc-rapide"><label class="champ">Nouvelle tâche<input name="texte" maxlength="200" autocomplete="off" required value="${esc(S.rapide.texte ?? '')}"></label><label class="champ">Avant le (facultatif)<input type="date" name="date" value="${esc(S.rapide.date ?? '')}"></label><button class="btn">Ajouter</button></form>
      ${faites.length ? `<details id="proc-faites"${S.faites ? ' open' : ''}><summary>Tâches faites : ${faites.length}</summary><div>${faites.map(tache).join('')}</div></details>` : ''}</section>`;
  }
  function blocDates() {
    const j = aujourdhui(), l = dans('date'), venir = l.filter((x) => x.date >= j), passe = l.filter((x) => x.date < j);
    const une = (x) => rang('date', x, `<b>${dateFr(x.date)}</b><br>${esc(x.texte)}`);
    return `<section class="bloc"><h2>Dates à venir</h2><div>${venir.map(une).join('') || '<p class="doux">Aucune date à venir.</p>'}</div>${ajout('date', 'Ajouter une date')}</section>
      ${passe.length ? `<section class="bloc"><h2>Ce qui s’est passé</h2><div>${passe.map(une).join('')}</div></section>` : ''}`;
  }
  function blocMontants(d) {
    const ordre = Object.keys(TYPES_MONTANT), l = dans('montant').sort((a, b) => ordre.indexOf(a.type) - ordre.indexOf(b.type)), t = totaux(P(), d.cle);
    return `<section class="bloc"><h2>Montants</h2>${l.length ? `<div class="ligne proc-total"><span>Reste à obtenir</span><b class="nb">${euros(t.reste)}</b></div><p class="doux">Réclamé ${euros(t.reclame)}, remboursé ${euros(t.recu)}${t.frais ? `. Frais engagés, comptés à part : ${euros(t.frais)}` : ''}.</p>` : ''}
      <div>${l.map((x) => rang('montant', x, `${esc(x.texte)}<br><span class="doux">${TYPES_MONTANT[x.type]}${x.date ? `, le ${dateFr(x.date)}` : ''}</span>`, `<span class="nb fort-t">${euros(x.montant)}</span>`)).join('')}</div>${ajout('montant', 'Ajouter un montant')}</section>`;
  }
  function blocPieces() {
    const l = dans('piece');
    return `<section class="bloc"><h2>Pièces du dossier</h2><p class="doux">Le fichier reste à sa place : le programme garde seulement le chemin pour l’ouvrir.</p>
      <div>${l.map((x, i) => rang('piece', x, `<b>${i + 1}.</b> ${esc(x.texte)}${x.date ? `<br><span class="doux">${dateFr(x.date)}</span>` : ''}${x.fichier ? '<br><span class="doux">Hors d’iCloud Drive : s’ouvre seulement sur l’ordinateur où il est</span>' : ''}`, x.icloud || x.fichier || x.lien ? `<button type="button" class="lien" data-a="proc-ouvrir" data-cle="${esc(x.cle)}" aria-label="Ouvrir ${esc(x.texte)}">Ouvrir</button>` : '')).join('')}</div>
      ${ajout('piece', 'Ajouter un lien', btn('Ajouter des fichiers', 'proc-fichiers'))}</section>`;
  }
  const blocContacts = () => `<section class="bloc"><h2>Personnes</h2><div>${dans('contact').map((x) => rang('contact', x, `<b>${esc(x.texte)}</b>${[x.role, x.tel, x.mail].filter(Boolean).map((t) => `<br><span class="doux">${esc(t)}</span>`).join('')}`)).join('')}</div>${ajout('contact', 'Ajouter une personne')}</section>`;

  function vue() {
    const l = dossiers(P()), d = actif();
    const remettre = S.retiree ? `<p class="alerte proc-remettre">${esc(S.retiree.texte)} : retiré. ${btn('Remettre', 'proc-remettre')}</p>` : '';
    if (!d) return `<div class="procedures"><h2 class="manchette">Procédures</h2>${remettre}<p>Un dossier par litige : les tâches à cocher, les dates, les pièces, les montants et les personnes.</p>${enSaisie('dossier') ? formulaire() : `<div>${btn('Créer un dossier', 'proc-saisir', { sorte: 'dossier' }, true)}</div>`}</div>`;
    return `<div class="procedures"><div class="puces" role="group" aria-label="Dossiers">${l.map((x) => `<button type="button" data-a="proc-dossier" data-cle="${esc(x.cle)}" aria-pressed="${x.cle === d.cle}">${esc(x.titre)}${x.etat === 'clos' ? ' (clos)' : ''}</button>`).join('')}${btn('Nouveau dossier', 'proc-saisir', { sorte: 'dossier' })}</div>${remettre}
      ${enSaisie('dossier') || enSaisie('dossier', d.cle) ? `<h2>${S.form.cle ? 'Modifier le dossier' : 'Nouveau dossier'}</h2>${formulaire()}` : ''}
      <div class="proc-tete"><h2 class="manchette">${esc(d.titre)}</h2><p>${[ETATS[d.etat], d.contre && `contre ${esc(d.contre)}`, d.reference && `référence ${esc(d.reference)}`].filter(Boolean).join(', ')}</p>${d.resume ? `<p class="proc-resume">${esc(d.resume)}</p>` : ''}<div class="boutons">${btn('Modifier le dossier', 'proc-saisir', { sorte: 'dossier', cle: d.cle })}</div></div>
      <div class="colonnes"><div class="large">${blocTaches(d)}${blocDates()}</div><div class="etroite">${blocMontants(d)}${blocPieces()}${blocContacts()}</div></div></div>`;
  }

  // ---------- Actions ----------
  const actions = {
    'proc-dossier': ({ cle }) => { Object.assign(S, { dossier: cle, form: null, rapide: {}, retiree: null, faites: false }); rendre(); },
    'proc-voir': ({ cle }) => { actions['proc-dossier']({ cle }); aller(); },
    'proc-saisir'({ sorte, cle = null }) {
      const x = cle && (sorte === 'dossier' ? P().dossiers[cle] : P().lignes[cle]);
      S.form = { sorte, cle, valeurs: x ? { ...x, ...(sorte === 'montant' ? { montant: (x.montant / 100).toFixed(2).replace('.', ',') } : {}) } : {} };
      rendre();
      document.querySelector('[data-form=proc-saisie] input')?.focus();
    },
    'proc-fermer': () => { S.form = null; rendre(); },
    async 'proc-retirer'({ sorte, cle }) {
      const x = sorte === 'dossier' ? P().dossiers[cle] : P().lignes[cle];
      S.form = null; S.retiree = { sorte, cle, texte: x.titre ?? x.texte };
      await ecrire(sorte, cle, { retire: true });
    },
    async 'proc-remettre'() { const { sorte, cle } = S.retiree; S.retiree = null; await ecrire(sorte, cle, { retire: false }); },
    async 'proc-fichiers'() {
      const dossier = actif().cle, l = await api.choisirPieces();
      if (!l?.length) return;
      await noter(...l.map((c) => ({ type: 'procedure-ligne', dossier, ligne: nouvelleCle(), sorte: 'piece', valeurs: { texte: c.split(/[\\/]/).at(-1).normalize('NFC').replace(/\.[^.]+$/, ''), ...cheminPartage(c, M.e.reglages.racine) } })));
      dire(`${pluriel(l.length, 'pièce ajoutée', 'pièces ajoutées')}.`);
    },
    'proc-ouvrir'({ cle }) {
      const x = P().lignes[cle], chemin = cheminIci(x, M.e.reglages.racine);
      if (x.lien) return api.ouvrirSite(x.lien);
      if (!chemin) return dire('Choisissez d’abord votre dossier Comptabilité dans « À faire ».');
      return ouvrir(chemin);
    },
  };
  const ecrire = (sorte, cle, valeurs) => noter(sorte === 'dossier' ? { type: 'procedure-dossier', dossier: cle, valeurs } : { type: 'procedure-ligne', dossier: P().lignes[cle]?.dossier ?? actif().cle, ligne: cle, sorte, valeurs });

  const mien = (ev) => ev.target.closest?.('form[data-form^=proc-]');
  // Une saisie commencée est gardée si l'écran se redessine.
  document.addEventListener('input', (ev) => {
    const f = mien(ev);
    if (!f || !ev.target.name) return;
    (f.dataset.form === 'proc-rapide' ? S.rapide : S.form?.valeurs ?? {})[ev.target.name] = ev.target.value;
  });
  document.addEventListener('change', async (ev) => {
    const cle = ev.target.dataset?.procTache;
    if (cle) try { await ecrire('tache', cle, { fait: ev.target.checked ? aujourdhui() : null }); } catch (err) { ev.target.checked = !ev.target.checked; dire(`La case n’a pas été enregistrée : ${err?.message ?? err}`); }
  });
  document.addEventListener('toggle', (ev) => { if (ev.target.id === 'proc-faites') S.faites = ev.target.open; }, true);
  document.addEventListener('submit', async (ev) => {
    const f = mien(ev);
    if (!f) return;
    ev.preventDefault();
    const v = Object.fromEntries([...new FormData(f)].map(([k, t]) => [k, t.trim()])), rapide = f.dataset.form === 'proc-rapide';
    if (!(v.titre ?? v.texte)) return dire('Il manque le nom.');
    if ('montant' in v) {
      v.montant = lireMontant(v.montant);
      if (!(v.montant > 0)) { dire('Le montant n’est pas lisible. Exemple : 78,50'); return f.montant.focus(); }
    }
    const { sorte, cle } = rapide ? { sorte: 'tache', cle: null } : S.form, garde = cle ?? nouvelleCle(), avant = rapide ? S.rapide : S.form;
    document.activeElement?.blur();
    if (rapide) S.rapide = {}; else S.form = null;
    try {
      await ecrire(sorte, garde, v);
      if (sorte === 'dossier') { S.dossier = garde; rendre(); }
      if (rapide) document.querySelector('[data-form=proc-rapide] input')?.focus();
    } catch (err) { if (rapide) S.rapide = avant; else S.form = avant; rendre(); dire(`Ce n’est pas enregistré : ${err?.message ?? err}`); }
  });

  return {
    actions, vue,
    aFaire: () => rappels(P(), aujourdhui()).map(({ dossier: d, taches: t, dates }) => {
      const quoi = [...t.map((x) => `${x.texte}, ${x.date < aujourdhui() ? 'en retard depuis le' : 'avant le'} ${dateFr(x.date, false)}`), ...dates.map((x) => `Le ${dateFr(x.date, false)} : ${x.texte}`)];
      return [t.length ? `${d.titre} : ${pluriel(t.length, 'tâche à faire', 'tâches à faire')}` : `${d.titre} : une date approche`, `${quoi.slice(0, 3).join('. ')}${quoi.length > 3 ? `. Et ${quoi.length - 3} de plus` : ''}.`, [btn('Voir le dossier', 'proc-voir', { cle: d.cle }, true)]];
    }),
  };
}
