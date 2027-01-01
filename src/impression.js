// Pro › Impression : les nouvelles factures pour le classeur, le nombre de pages par fournisseur et les réimpressions.
import { dateFr, ajouterJours, MOIS } from './coeur/texte.js';
import { PAGES, aImprimer, classeur, cleFournisseur, feuilles, finDuMois, moisPasse, pagesVoulues, rappelDu, reglageDe, sansBlancFinal } from './coeur/impression.js';
import { ouvrirPdf, pourImprimer } from './pdf.js';

const PAR_ENVOI = 40; // pages préparées à la fois, pour ne pas remplir la mémoire

export function creerImpression({ M, mails, api, noter, rendre, dire, aller, esc, btn, option, pluriel, aujourdhui }) {
  // sortie : ce qui vient de partir et attend votre réponse. Rien n'est noté « imprimé » avant elle.
  const S = { decochees: new Set(), occupe: '', sortie: null, suite: [], mois: '', nbPages: new Map(), compte: false };
  const p = () => M.e.impression, annee = () => Number(aujourdhui().slice(0, 4));
  const liste = () => (M.maj ? aImprimer(M.docs.filter((d) => !M.doublons.has(d.id)), p(), annee()) : []);
  const cochees = () => liste().filter((x) => !S.decochees.has(x.doc.id));
  const nomMois = (m) => `${MOIS[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`;

  // ---------- Impression ----------

  let adresses = [];
  function vider() { adresses.forEach((u) => URL.revokeObjectURL(u)); adresses = []; document.querySelector('#a-imprimer').replaceChildren(); }

  /** Prépare un envoi, puis ouvre la fenêtre d'impression de l'ordinateur. Une facture n'est jamais coupée entre deux envois. */
  async function envoyer(file) {
    const zone = document.querySelector('#a-imprimer'), faites = [], rates = [];
    let faces = [], pages = 0;
    vider();
    S.sortie = null;
    while (file.length) {
      const x = file[0];
      S.occupe = `Préparation de ${esc(x.fournisseur)}…`; rendre();
      let images = [];
      try {
        const r = reglageDe(p(), x.fournisseur), pdf = await ouvrirPdf(await api.lire(x.doc.chemin));
        try {
          // Une facture demandée exprès s'imprime, même si son fournisseur est sur « Ne pas imprimer ».
          const voulues = pagesVoulues(r.pages === '0' ? 'toutes' : r.pages, pdf.numPages);
          S.nbPages.set(x.doc.id, pdf.numPages);
          if (pages && pages + voulues.length > PAR_ENVOI) break;
          for (const f of feuilles(voulues, { imprimanteRectoVerso: p().rectoVerso, rectoVerso: r.rectoVerso })) images.push(f ? await pourImprimer(pdf, f) : null);
          pages += voulues.length;
          faites.push(x);
        } finally { pdf.destroy(); }
      } catch (err) { console.error(err); rates.push(x); images = []; }
      faces.push(...images);
      file.shift();
    }
    faces = sansBlancFinal(faces);
    for (const blob of faces) {
      const feuille = document.createElement('div');
      if (blob) { const i = new Image(); i.alt = ''; i.src = URL.createObjectURL(blob); adresses.push(i.src); feuille.append(i); await i.decode(); }
      zone.append(feuille);
    }
    S.occupe = ''; S.suite = file;
    S.sortie = { faites, rates, pages, absentes: new Set() };
    rendre();
    if (faites.length) await api.imprimer();
  }
  async function lancer(l) {
    if (S.occupe || S.sortie) return;
    if (!l.length) return dire('Aucune facture à imprimer.');
    try { await envoyer([...l]); } catch (err) { S.sortie = null; S.suite = []; throw err; } finally { S.occupe = ''; rendre(); }
  }

  // ---------- Nombre de pages ----------

  /** Compte les pages des factures affichées, pour voir où une seule suffirait. */
  async function compter() {
    if (S.compte) return;
    S.compte = true;
    try {
      for (const x of liste().slice(0, 80)) {
        if (S.nbPages.has(x.doc.id) || S.occupe) continue;
        try { const pdf = await ouvrirPdf(await api.lire(x.doc.chemin)); S.nbPages.set(x.doc.id, pdf.numPages); pdf.destroy(); } catch { S.nbPages.set(x.doc.id, 0); }
        const z = document.querySelector(`[data-pages="${x.doc.id}"]`);
        if (z) z.textContent = textePages(x);
      }
    } finally { S.compte = false; }
  }
  function textePages(x) {
    const n = S.nbPages.get(x.doc.id);
    if (!n) return n === 0 ? 'illisible' : '';
    const v = pagesVoulues(reglageDe(p(), x.fournisseur).pages, n).length;
    return v === n ? pluriel(n, 'page') : `${v} sur ${n} pages`;
  }

  // ---------- Écran ----------

  const fichier = (x) => `<button type="button" class="lien libelle" data-a="ouvrir" data-chemin="${esc(x.doc.chemin)}">${esc(x.doc.nom)}</button>`;

  function reponse() {
    const { faites, rates, pages, absentes } = S.sortie, ok = faites.length - absentes.size;
    return `<section class="bloc" id="sortie"><h2>${faites.length ? 'Les factures sont-elles bien sorties ?' : 'Rien n’a été imprimé'}</h2>
      ${faites.length ? `<p>${pluriel(faites.length, 'facture')}, ${pluriel(pages, 'page')}.${S.suite.length ? ` Il en reste ${S.suite.length}, qui partiront ensuite.` : ''} Décochez celles qui ne sont pas sorties : elles resteront à imprimer.</p>
      <div>${faites.map((x) => `<label class="case ligne" style="justify-content:flex-start"><input type="checkbox" data-sortie="${esc(x.doc.id)}"${absentes.has(x.doc.id) ? '' : ' checked'}><span class="libelle"><b>${esc(x.fournisseur)}</b> <span class="doux">${esc(x.doc.nom)}</span></span></label>`).join('')}</div>` : ''}
      ${rates.length ? `<p class="alerte">Impossible à ouvrir, donc pas ${rates.length > 1 ? 'imprimées' : 'imprimée'} : ${rates.map((x) => esc(x.doc.nom)).join(', ')}.</p>` : ''}
      <div class="boutons">${faites.length ? btn(S.suite.length ? 'C’est sorti, imprimer la suite' : ok === faites.length ? 'Oui, tout est sorti' : `Oui, sauf ${faites.length - ok}`, 'impression-sortie', {}, true) : ''}${btn(faites.length ? 'Rien n’est sorti' : 'Fermer', 'impression-rien')}</div></section>`;
  }

  function nouvelles() {
    const l = liste(), n = cochees().length, groupes = new Map();
    for (const x of l) groupes.set(x.fournisseur, [...(groupes.get(x.fournisseur) ?? []), x]);
    if (!p().debut && l.length) {
      return `<section class="bloc"><h2>Point de départ</h2><p>${pluriel(l.length, 'facture est', 'factures sont')} dans vos dossiers, mais cet ordinateur ne sait pas lesquelles sont déjà dans votre classeur. Sur le PC qui a l’ancien outil d’impression, le programme reprend sa liste tout seul : <b>ouvrez-le d’abord là-bas</b>, il n’y aura rien à faire ici.</p><p class="doux">Sans ancien outil, choisissez :</p><div class="boutons">${btn('Tout est déjà imprimé', 'impression-debut', { deja: 1 })}${btn('Rien n’est imprimé', 'impression-debut')}</div></section>`;
    }
    return `<section class="bloc"><h2>${l.length ? `${pluriel(l.length, 'nouvelle facture', 'nouvelles factures')} à imprimer` : 'Aucune nouvelle facture à imprimer'}</h2>
      <div class="boutons">${l.length ? btn(`Imprimer ${n === 1 ? 'cette facture' : `ces ${n} factures`}`, 'impression-lancer', {}, true) : ''}${mails.boites().length ? btn('Récupérer les mails et imprimer', 'impression-recuperer', {}, !l.length) : ''}</div>
      ${l.length ? `<p class="doux">La fenêtre d’impression de l’ordinateur s’ouvre ensuite. ${p().rectoVerso ? 'Choisissez-y « recto verso » : chaque facture commence sur une nouvelle feuille.' : 'Choisissez-y « recto » seulement.'}</p>
      ${[...groupes].map(([f, x]) => `<div><h3 style="font-size:19px;padding:6px 0">${esc(f)}</h3>${x.map((y) => `<div class="ligne" style="justify-content:flex-start;align-items:center"><input type="checkbox" style="width:20px;min-height:20px;height:20px;flex:none" data-imprimer="${esc(y.doc.id)}" aria-label="Imprimer ${esc(y.doc.nom)}"${S.decochees.has(y.doc.id) ? '' : ' checked'}><span class="nb doux" style="width:92px;flex:none">${y.doc.date ? dateFr(y.doc.date) : 'sans date'}</span><span style="flex:1;min-width:0">${fichier(y)}</span><span class="doux nb" data-pages="${esc(y.doc.id)}">${textePages(y)}</span></div>`).join('')}</div>`).join('')}
      <div>${btn('Noter la sélection comme déjà imprimée', 'impression-deja')}</div>` : ''}</section>`;
  }

  function parFournisseur() {
    const noms = new Map(classeur(M.docs, annee()).map((x) => [cleFournisseur(x.fournisseur), x.fournisseur]));
    const l = [...noms].sort((a, b) => a[1].localeCompare(b[1], 'fr'));
    return `<section class="bloc"><h2>Pages par fournisseur</h2><p class="doux">Pour économiser le papier, quand la 1re page suffit. Vérifiez qu’elle porte bien la date et le total.</p>
      <label class="case"><input type="checkbox" data-impression="rectoVerso"${p().rectoVerso ? ' checked' : ''}> L’imprimante imprime en recto verso</label>
      ${l.map(([, nom]) => { const r = reglageDe(p(), nom), choix = { ...PAGES, ...(PAGES[r.pages] ? {} : { [r.pages]: `Pages ${r.pages}` }) }; return `<div class="ligne" style="align-items:center;flex-wrap:wrap"><span class="libelle" style="flex:1 1 110px">${esc(nom)}</span><select aria-label="Pages pour ${esc(nom)}" data-impression="pages" data-fournisseur="${esc(nom)}">${['toutes', '1', '1-2', ...Object.keys(choix).filter((k) => !PAGES[k]), '0'].map((k) => option(k, choix[k], r.pages)).join('')}</select>${p().rectoVerso && r.pages !== '0' && r.pages !== '1' ? `<label class="case" style="font-size:14px"><input type="checkbox" data-impression="rv" data-fournisseur="${esc(nom)}"${r.rectoVerso ? ' checked' : ''}> recto verso</label>` : ''}</div>`; }).join('')}</section>`;
  }

  function refaire() {
    const mois = [...new Set(classeur(M.docs, annee()).map((x) => x.doc.date?.slice(0, 7)).filter(Boolean))].sort().reverse(), choisi = duMois();
    const faites = classeur(M.docs, annee()).filter((x) => p().docs[x.doc.id]).sort((a, b) => p().docs[b.doc.id].localeCompare(p().docs[a.doc.id])).slice(0, 60);
    return `${mois.length ? `<section class="bloc"><h2>Réimprimer un mois</h2><p class="doux">Même si c’est déjà fait. Utile en janvier : les factures de décembre sont souvent sur le relevé de janvier.</p><label class="champ">Factures datées de<select data-impression="mois">${mois.map((m) => option(m, nomMois(m), choisi)).join('')}</select></label><div>${btn(`Imprimer ${pluriel(facturesDuMois().length, 'facture')}`, 'impression-mois')}</div></section>` : ''}
      ${faites.length ? `<details class="bloc" id="deja-imprimees"${S.ouvert ? ' open' : ''}><summary><h2>Dernières imprimées</h2></summary>${faites.map((x) => `<div class="ligne"><div class="libelle"><b>${esc(x.fournisseur)}</b><br>${fichier(x)}<br><span class="doux">notée le ${dateFr(p().docs[x.doc.id].slice(0, 10))}</span></div>${btn('À réimprimer', 'impression-refaire', { doc: x.doc.id })}</div>`).join('')}</details>` : ''}`;
  }
  const duMois = () => S.mois || moisPasse(aujourdhui());
  const facturesDuMois = () => classeur(M.docs, annee()).filter((x) => x.doc.date?.startsWith(duMois()));

  function vue() {
    if (!M.maj) return '<p>Lecture des factures en cours…</p>';
    setTimeout(compter);
    return `<div class="colonnes"><div class="large">${S.occupe ? `<section class="bloc"><h2>${S.occupe}</h2><p class="doux">La fenêtre d’impression va s’ouvrir.</p></section>` : S.sortie ? reponse() : nouvelles()}</div><div class="etroite">${parFournisseur()}
      <section class="bloc"><h2>Rappel</h2><label class="champ">M’avertir dans « À faire »<select data-impression="rappel">${option('mois', 'Une fois par mois', p().rappel)}${option('aucun', 'Jamais', p().rappel)}</select></label></section>${refaire()}</div></div>`;
  }

  const actions = {
    impression: () => aller(),
    'impression-lancer': () => lancer(cochees()),
    'impression-mois': () => lancer(facturesDuMois()),
    async 'impression-recuperer'() {
      if (S.occupe || S.sortie) return aller();
      S.occupe = 'Lecture des mails…'; aller();
      let n;
      try { n = await mails.relever({ force: true }); } finally { S.occupe = ''; rendre(); }
      // Une facture manquante doit se voir avant d'imprimer.
      if (Object.keys(M.mails.erreurs).length) return dire('Une boîte mail n’a pas répondu (voir Pro › Mails). Vous pouvez quand même imprimer les factures déjà là.');
      if (n == null) return dire('Les mails sont déjà en cours de lecture. Réessayez dans un instant.');
      await lancer(cochees());
    },
    async 'impression-debut'({ deja }) { const l = liste(); await noter(...(deja ? [{ type: 'impression-faite', docs: l.map((x) => x.doc.id) }] : []), { type: 'impression-debut' }); },
    async 'impression-deja'() { const l = cochees(); if (!l.length) return; await noter({ type: 'impression-faite', docs: l.map((x) => x.doc.id), reprise: true }); dire(`${pluriel(l.length, 'facture notée', 'factures notées')}. Pour revenir en arrière : « Dernières imprimées ».`); },
    async 'impression-sortie'() {
      const { faites, absentes } = S.sortie, docs = faites.map((x) => x.doc.id).filter((id) => !absentes.has(id)), suite = S.suite;
      S.sortie = null; S.suite = [];
      vider();
      if (docs.length) await noter({ type: 'impression-faite', docs });
      if (absentes.size) await noter({ type: 'impression-a-refaire', docs: [...absentes] });
      if (suite.length) return lancer(suite);
      rendre();
      dire('C’est noté.');
    },
    'impression-rien': () => { S.sortie = null; S.suite = []; vider(); rendre(); },
    async 'impression-refaire'({ doc }) { await noter({ type: 'impression-a-refaire', docs: [doc] }); dire('Elle est de nouveau à imprimer.'); },
    'impression-reporter': ({ mois }) => noter({ type: 'impression-reglage', valeurs: { report: mois ? finDuMois(aujourdhui()) : ajouterJours(aujourdhui(), 2) } }),
  };

  document.addEventListener('change', (ev) => {
    const t = ev.target, { imprimer, sortie, impression, fournisseur } = t.dataset ?? {};
    if (imprimer) { S.decochees[t.checked ? 'delete' : 'add'](imprimer); rendre(); }
    else if (sortie && S.sortie) { S.sortie.absentes[t.checked ? 'delete' : 'add'](sortie); rendre(); }
    else if (impression === 'mois') { S.mois = t.value; rendre(); }
    else if (impression === 'rappel') noter({ type: 'impression-reglage', valeurs: { rappel: t.value } });
    else if (impression === 'rectoVerso') noter({ type: 'impression-reglage', valeurs: { rectoVerso: t.checked } });
    else if (impression) noter({ type: 'impression-fournisseur', fournisseur, valeurs: impression === 'rv' ? { rectoVerso: t.checked } : { pages: t.value } });
  });
  document.addEventListener('toggle', (ev) => { if (ev.target.id === 'deja-imprimees') S.ouvert = ev.target.open; }, true);

  return {
    actions, vue,
    aFaire() {
      const n = liste().length;
      if (!rappelDu(p(), n, aujourdhui())) return [];
      return [[`Imprimer ${pluriel(n, 'facture')} pour le classeur`, 'Elles sortent par fournisseur, puis par date.', [btn(mails.boites().length ? 'Récupérer les mails et imprimer' : 'Voir et imprimer', mails.boites().length ? 'impression-recuperer' : 'impression', {}, true), ...(mails.boites().length ? [btn('Voir la liste', 'impression')] : []), btn('Dans 3 jours', 'impression-reporter'), btn('Le mois prochain', 'impression-reporter', { mois: 1 })]]];
    },
  };
}
