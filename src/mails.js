// Pro › Mails : connexion aux boîtes, factures récupérées, factures à télécharger soi-même et règles.
import { ajouterJours, dateFr, dateCourte } from './coeur/texte.js';
import { MODES_MAIL, aTelecharger, cleRegle, expediteursInconnus, regleMail } from './coeur/mails.js';

export const BOITES = { gmail: 'Gmail', orange: 'Orange ou Wanadoo' };

export function creerMails({ M, mails, api, noter, rendre, dire, aller, esc, btn, option, pluriel, chemin, aujourdhui, ranger }) {
  const S = { ajout: null, adresses: {}, occupe: '', regle: null };
  const m = () => M.e.mail, attente = () => aTelecharger(m(), M.docs);
  const siteDe = (r) => m().regles[r.regle]?.site;

  function connexion() {
    const boites = mails.boites();
    const etat = boites.map((b) => {
      const e = M.mails.erreurs[b.boite];
      return `<div class="ligne"><div class="libelle"><b>${BOITES[b.boite]}</b><br><span class="doux">${esc(b.adresse)}</span>${e ? `<br><span class="fort-t" style="color:var(--regler)">${esc(e)}</span>` : ''}</div><div class="boutons">${btn('Changer le mot de passe', 'mail-ajouter', { boite: b.boite })}${btn('Retirer', 'mail-retirer', { boite: b.boite })}</div></div>`;
    }).join('');
    const reste = Object.keys(BOITES).filter((k) => !boites.some((b) => b.boite === k));
    const k = S.ajout, texte = k === 'gmail'
      ? `<p>Google ne donne pas accès avec votre mot de passe habituel. Il faut en créer un réservé à Ma Comptabilité :</p><ol style="margin:0;padding-left:22px"><li>Ouvrez la page de Google avec le bouton ci-dessous.</li><li>Donnez un nom, par exemple « Ma Comptabilité », puis validez.</li><li>Recopiez ici les 16 lettres affichées.</li></ol><p class="doux">Si Google dit que ce réglage n’est pas disponible, activez d’abord la validation en deux étapes. Vous pourrez supprimer ce mot de passe à tout moment sur la même page.</p><div>${btn('Ouvrir la page de Google', 'mail-google')}</div>`
      : '<p>C’est le mot de passe de votre boîte mail, celui que Thunderbird utilise.</p>';
    return `<section class="bloc"><h2>Boîtes mail</h2>
      ${etat ? `<div>${etat}</div>` : '<p>Le programme lit la boîte, et range les factures dans votre dossier Factures. Il ne modifie et n’efface aucun mail. Le mot de passe reste dans le trousseau de cet ordinateur : la boîte se connecte donc sur chacun, et une facture déjà prise par l’un n’est pas reprise par l’autre.</p>'}
      ${k ? `<form class="act" data-form="mail-boite" data-boite="${k}"><h3>${BOITES[k]}</h3>${texte}<label class="champ">Adresse mail<input type="email" name="adresse" required autocomplete="off" value="${esc(S.adresses[k] ?? boites.find((b) => b.boite === k)?.adresse ?? '')}"></label><label class="champ">${k === 'gmail' ? 'Mot de passe d’application (16 lettres)' : 'Mot de passe'}<input type="password" name="mot" required autocomplete="off"></label><div class="boutons"><button class="btn fort"${S.occupe ? ' disabled' : ''}>${S.occupe || 'Connecter'}</button>${btn('Annuler', 'mail-ajouter', { boite: '' })}</div></form>`
    : reste.length ? `<div class="boutons">${reste.map((b) => btn(`Ajouter ${BOITES[b]}`, 'mail-ajouter', { boite: b }, !boites.length && b === 'gmail')).join('')}</div>` : ''}</section>`;
  }

  function recuperees() {
    const l = Object.values(m().recus).filter((r) => r.issue === 'range' || r.issue === 'doublon').sort((a, b) => b.date.localeCompare(a.date));
    return `<section class="bloc"><h2>Factures récupérées</h2>${l.length ? `<div>${l.slice(0, 30).map((r) => {
      const d = M.docsParId.get(r.doc), nom = r.issue === 'doublon' ? 'Déjà dans votre dossier' : r.vers?.split('/').slice(1, -1).join(' › ');
      return `<div class="ligne"><div class="libelle"><b>${esc(r.fournisseur)}</b>, mail du ${dateFr(r.date)}<br><span class="doux">${esc(nom ?? '')}</span></div><div class="boutons">${d || r.vers ? btn('Ouvrir', 'ouvrir', { chemin: d?.chemin ?? chemin(r.vers) }) : ''}</div></div>`;
    }).join('')}</div>${l.length > 30 ? `<p class="doux">Et ${l.length - 30} plus anciennes.</p>` : ''}` : '<p class="doux">Aucune pour l’instant.</p>'}</section>`;
  }

  function telecharger() {
    const l = attente();
    return l.length ? `<section class="bloc"><h2>À télécharger vous-même : ${l.length}</h2><p class="doux">Le mail ne contient pas la facture. Rangez-la dans votre dossier Factures : la ligne disparaîtra toute seule.</p><div>${l.map((r) => `<div class="ligne"><div class="libelle"><b>${esc(r.fournisseur)}</b>, mail du ${dateFr(r.date)}<br><span class="doux">${esc(r.sujet)}${m().regles[r.regle]?.lien && r.date > ajouterJours(aujourdhui(), -60) ? '<br>Le lien du mail n’a pas donné la facture. Le programme réessaie tout seul.' : ''}</span></div><div class="boutons">${siteDe(r) ? btn('Ouvrir le site', 'mail-site', { regle: r.regle }, true) : ''}${btn('C’est fait', 'mail-fait', { mail: r.cle })}</div></div>`).join('')}</div></section>` : '';
  }

  function enPanne() {
    const l = Object.entries(M.mails.liens).filter(([cle]) => !m().recus[cle]).map(([, r]) => r);
    return l.length ? `<section class="bloc"><h2>Site du fournisseur en panne</h2><p class="doux">Le lien du mail ne répond pas. Le programme réessaie tout seul plusieurs fois par jour, et vous prévient dans « À faire » au bout d’une semaine.</p><div>${l.map((r) => `<div class="ligne"><div class="libelle"><b>${esc(r.fournisseur)}</b>, mail du ${dateFr(r.date)}<br><span class="doux">${esc(r.sujet)}</span></div></div>`).join('')}</div></section>` : '';
  }

  function inconnus() {
    const l = expediteursInconnus(M.mails.inconnus, m());
    return l.length ? `<section class="bloc"><h2>Nouveaux expéditeurs</h2><p class="doux">Ces mails ressemblent à des factures, mais aucune règle ne les connaît.</p><div>${l.slice(0, 20).map((x) => `<div class="ligne"><div class="libelle"><b>${esc(x.de)}</b><br><span class="doux">${esc(x.sujet)}, le ${dateFr(x.date)}${x.n > 1 ? `, et ${x.n - 1} de plus` : ''}</span></div><div class="boutons">${btn('Créer une règle', 'mail-regle', { de: x.de })}${btn('Ignorer', 'mail-ignorer', { de: x.de })}</div></div>`).join('')}</div></section>` : '';
  }

  function regles() {
    const l = Object.entries(m().regles).sort((a, b) => a[1].fournisseur.localeCompare(b[1].fournisseur, 'fr')), r = S.regle;
    return `<section class="bloc" id="mail-regles"><h2>Règles</h2>${l.length ? `<div>${l.map(([cle, x]) => `<div class="ligne"><div class="libelle"><b>${esc(x.fournisseur)}</b><br><span class="doux">${esc(x.de)}${x.sujet ? `, sujet avec « ${esc(x.sujet)} »` : ''}<br>${MODES_MAIL[x.mode]}</span></div><div class="boutons">${btn('Modifier', 'mail-regle', { cle })}</div></div>`).join('')}</div>` : '<p class="doux">Aucune règle : le programme ne sait pas encore quels mails contiennent vos factures.</p>'}
      ${r ? `<form class="act" data-form="mail-regle" data-cle="${esc(r.cle ?? '')}"><h3>${r.cle ? 'Modifier la règle' : 'Nouvelle règle'}</h3>
        <label class="champ">L’adresse de l’expéditeur contient<input name="de" required minlength="4" value="${esc(r.de)}"></label><label class="champ">Le sujet contient (facultatif)<input name="sujet" value="${esc(r.sujet)}"></label><label class="champ">Fournisseur, et nom de son dossier<input name="fournisseur" required maxlength="60" value="${esc(r.fournisseur)}"></label>
        <label class="champ">Que faire ?<select name="mode">${Object.entries(MODES_MAIL).map(([k, t]) => option(k, t, r.mode)).join('')}</select></label><label class="champ">Site du lien vers le PDF (facultatif)<input name="lien" placeholder="exemple.fr" value="${esc(r.lien)}"></label><label class="champ">Adresse de l’espace client (facultatif)<input name="site" type="url" placeholder="https://" value="${esc(r.site)}"></label>
        <div class="boutons"><button class="btn fort">Enregistrer</button>${btn('Annuler', 'mail-regle', { annuler: 1 })}${r.cle ? btn('Supprimer', 'mail-regle', { oter: r.cle }) : ''}</div></form>` : `<div>${btn('Ajouter une règle', 'mail-regle', { de: '' })}</div>`}</section>`;
  }

  function vue() {
    const pret = mails.boites().length, n = M.mails.attente;
    return `${pret ? `<div class="boutons" style="margin-bottom:16px;align-items:center">${btn(M.mails.enCours ? 'Lecture en cours…' : 'Chercher maintenant', 'mail-relever', {}, true)}${btn('Chercher depuis le début du suivi', 'mail-relever', { tout: 1 })}<span class="doux">${M.mails.le ? `Dernière lecture à ${M.mails.le.getHours()} h ${String(M.mails.le.getMinutes()).padStart(2, '0')}. ` : ''}Le programme regarde seul quand il est ouvert.</span></div>${n ? `<p>${pluriel(n, 'nouveau mail', 'nouveaux mails')} : le programme vérifie d’abord qu’un autre ordinateur ne s’en est pas déjà occupé. Cela prend quelques minutes. « Chercher maintenant » n’attend pas.</p>` : ''}` : ''}
    <div class="colonnes"><div class="large">${telecharger()}${ranger()}${enPanne()}${recuperees()}${inconnus()}</div><div class="etroite">${connexion()}${regles()}</div></div>`;
  }

  const actions = {
    mails: () => aller(),
    'mail-ajouter': ({ boite }) => { S.ajout = boite || null; rendre(); document.querySelector('[data-form=mail-boite] [name=adresse]')?.focus(); },
    'mail-google': () => api.ouvrirSite('https://myaccount.google.com/apppasswords'),
    async 'mail-retirer'({ boite }) { await mails.retirer(boite); dire(`${BOITES[boite]} est retirée. Les factures déjà rangées restent.`); rendre(); },
    async 'mail-relever'({ tout }) { const n = await mails.relever({ force: true, tout: !!tout }); if (n != null) dire(Object.keys(M.mails.erreurs).length ? 'Un problème est indiqué sous la boîte mail.' : n ? `${pluriel(n, 'facture récupérée', 'factures récupérées')}.` : 'Aucune nouvelle facture.'); },
    'mail-site': ({ regle }) => api.ouvrirSite(m().regles[regle].site),
    'mail-fait': ({ mail }) => noter({ type: 'mail-recu', mail, valeurs: { issue: 'fait' } }),
    'mail-ignorer': ({ de }) => noter({ type: 'mail-ignore', de }),
    async 'mail-regle'({ cle, de, annuler, oter }) {
      if (oter) await noter({ type: 'mail-regle', cle: oter });
      S.regle = annuler || oter ? null : cle ? { cle, ...m().regles[cle] } : { de, sujet: '', fournisseur: '', mode: 'pdf', lien: '', site: '' };
      rendre();
      document.querySelector('[data-form=mail-regle] [name=fournisseur]')?.focus();
    },
  };

  const mien = (ev) => ev.target.closest?.('form[data-form^=mail-]');
  document.addEventListener('input', (ev) => {
    const f = mien(ev);
    // Le mot de passe n'est jamais gardé ici.
    if (f?.dataset.form === 'mail-boite' && ev.target.name === 'adresse') S.adresses[f.dataset.boite] = ev.target.value;
    if (f?.dataset.form === 'mail-regle' && S.regle) S.regle[ev.target.name] = ev.target.value;
  });
  document.addEventListener('submit', async (ev) => {
    const f = mien(ev);
    if (!f) return;
    ev.preventDefault();
    try {
      if (f.dataset.form === 'mail-regle') {
        const regle = regleMail(Object.fromEntries(new FormData(f)));
        if (!regle) return dire('Il faut au moins quatre lettres de l’adresse, et le nom du fournisseur.');
        const cle = cleRegle(regle), avant = f.dataset.cle;
        document.activeElement?.blur();
        S.regle = null;
        await noter(...(avant && avant !== cle ? [{ type: 'mail-regle', cle: avant }] : []), { type: 'mail-regle', cle, regle });
        dire('Règle enregistrée. Elle servira à la prochaine lecture.');
      } else {
        const boite = f.dataset.boite, adresse = f.adresse.value.trim(), mot = f.mot.value;
        document.activeElement?.blur();
        S.occupe = 'Connexion…';
        f.querySelector('.fort').disabled = true; f.querySelector('.fort').textContent = S.occupe;
        try { await mails.connecter(boite, adresse, mot); } finally { S.occupe = ''; f.querySelector('.fort').disabled = false; f.querySelector('.fort').textContent = 'Connecter'; }
        S.ajout = null;
        rendre();
        dire('La boîte est connectée. Je cherche les factures des deux derniers mois.');
        await mails.relever({ force: true });
      }
    } catch (err) { dire(mails.expliquer(err)); }
  });

  return {
    actions, vue,
    aFaire() {
      const l = [], a = attente(), refus = Object.entries(M.mails.erreurs).filter(([, e]) => /mot de passe/.test(e));
      for (const [b] of refus) l.push([`Reconnecter ${BOITES[b]}`, 'La boîte refuse le mot de passe enregistré. Les nouvelles factures n’arrivent plus.', [btn('Ouvrir les réglages des mails', 'mails', {}, true)]]);
      for (const b of mails.boites()) {
        const jours = Math.floor((Date.now() - (b.panne ?? Date.now())) / 86400000);
        if (jours >= 3 && M.mails.erreurs[b.boite] && !refus.some(([x]) => x === b.boite)) l.push([`Vérifier ${BOITES[b.boite]}`, `La boîte ne répond plus depuis ${jours} jours. Le programme réessaie tout seul, mais les nouvelles factures n’arrivent plus.`, [btn('Voir le problème', 'mails', {}, true)]]);
      }
      if (a.length) l.push([`Télécharger ${pluriel(a.length, 'facture')}`, `Annoncée${a.length > 1 ? 's' : ''} par mail, sans le PDF. ${a.slice(-3).map((r) => `${r.fournisseur}, mail du ${dateCourte(r.date)}`).join('. ')}${a.length > 3 ? `. Et ${a.length - 3} de plus.` : '.'}`, [...(a.length === 1 && siteDe(a[0]) ? [btn('Ouvrir le site', 'mail-site', { regle: a[0].regle }, true)] : []), btn('Voir la liste', 'mails', {}, a.length > 1 || !siteDe(a[0]))]]);
      return l;
    },
  };
}
