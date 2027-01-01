// Deux aides : ranger des PDF téléchargés à la main (Pro › Mails), et sauvegarder les factures sur un disque externe (Pro › Classement).
import { dateFr } from './coeur/texte.js';

export function creerOutils({ M, telecharges, api, noter, rendre, dire, esc, btn, pluriel, chemin }) {
  const S = { liste: [], lecture: false, sauve: false, bilan: null };

  function ligne(x, i) {
    if (x.vers) return `<div class="ligne"><div class="libelle"><b>${esc(x.nom)}</b><br><span class="doux">${x.deja ? 'Déjà dans votre dossier' : 'Rangé dans'} : ${esc(x.vers.split(/[\\/]/).slice(1, -1).join(' › '))}</span></div><div class="boutons">${btn('Ouvrir', 'ouvrir', { chemin: chemin(x.vers) })}${btn('Retirer de la liste', 'tel-oter', { n: i })}</div></div>`;
    if (x.erreur) return `<div class="ligne"><div class="libelle"><b>${esc(x.nom)}</b><br><span class="doux">Ce fichier ne se lit pas : ${esc(x.erreur)}</span></div><div class="boutons">${btn('Retirer de la liste', 'tel-oter', { n: i })}</div></div>`;
    return `<form class="act" data-form="tel-ranger" data-n="${i}"><div class="libelle"><button type="button" class="lien" data-a="ouvrir" data-chemin="${esc(x.chemin)}">${esc(x.nom)}</button></div>
      ${x.semblable ? `<p class="fort-t">Une facture du même fournisseur, du même montant et à la même date est déjà là : ${esc(x.semblable.split(/[\\/]/).at(-1))}</p>` : ''}
      <label class="champ">Fournisseur, et nom de son dossier<input name="fournisseur" list="tel-fournisseurs" required maxlength="60" autocomplete="off" value="${esc(x.fournisseur)}"></label><label class="champ">Date de la facture<input type="date" name="date" required value="${esc(x.date)}"></label>
      <div class="boutons"><button class="btn fort">${x.semblable ? 'Ranger quand même' : 'Ranger'}</button>${btn('Retirer de la liste', 'tel-oter', { n: i })}</div></form>`;
  }

  function ranger() {
    return `<section class="bloc"><h2>Ranger des PDF téléchargés</h2><p class="doux">Choisissez les factures que vous avez téléchargées. Le programme propose le fournisseur et la date, puis copie le PDF dans votre dossier Factures. Le fichier téléchargé reste où il est.</p>
      <datalist id="tel-fournisseurs">${telecharges.fournisseurs().map((f) => `<option value="${esc(f)}"></option>`).join('')}</datalist>
      ${S.liste.map(ligne).join('')}<div class="boutons">${btn(S.lecture ? 'Lecture en cours…' : 'Choisir des PDF', 'tel-choisir').replace('>', S.lecture || !M.maj ? ' disabled>' : '>')}</div></section>`;
  }

  function sauvegarde() {
    const d = M.e.reglages.sauvegarde, b = S.bilan;
    return `<section class="bloc" style="margin-top:32px"><h2>Sauvegarde sur un disque externe</h2><p class="doux">Copie les factures nouvelles ou modifiées dans un dossier « Sauvegarde Factures ». Rien n’est effacé sur le disque.</p>
      <p>${d ? `Dernière sauvegarde complète le ${dateFr(d.slice(0, 10))}.` : 'Aucune sauvegarde faite avec ce programme.'}</p>
      ${b ? `<div class="alerte"><p class="fort-t">${b.echecs.length ? `Sauvegarde incomplète : ${pluriel(b.echecs.length, 'fichier')} en échec` : 'Sauvegarde terminée'}</p><p>${pluriel(b.copies, 'fichier copié', 'fichiers copiés')}, ${pluriel(b.deja, 'fichier déjà à jour', 'fichiers déjà à jour')}.</p>${b.echecs.slice(0, 10).map((x) => `<p class="libelle">${esc(x)}</p>`).join('')}</div>` : ''}
      <div class="boutons">${btn(S.sauve ? 'Sauvegarde en cours…' : 'Choisir le disque et sauvegarder', 'sauvegarder').replace('>', S.sauve ? ' disabled>' : '>')}</div></section>`;
  }

  const actions = {
    async 'tel-choisir'() {
      const l = await api.choisirPdfs();
      if (!l?.length) return;
      S.lecture = true; rendre();
      try { for (const c of l) if (!S.liste.some((x) => x.chemin === c && !x.vers)) S.liste.push(await telecharges.lire(c)); } finally { S.lecture = false; rendre(); }
    },
    'tel-oter': ({ n }) => { S.liste.splice(Number(n), 1); rendre(); },
    async sauvegarder() {
      const vers = await api.choisirDossier('Choisir le disque externe');
      if (!vers) return;
      S.sauve = true; S.bilan = null; rendre();
      try {
        S.bilan = await api.sauvegarder(M.e.reglages.racine, vers);
        if (!S.bilan.echecs.length) await noter({ type: 'reglage', valeurs: { sauvegarde: new Date().toISOString() } });
      } catch (err) { dire(`La sauvegarde n’a pas marché : ${err?.message ?? err}`); } finally { S.sauve = false; rendre(); }
    },
  };

  const mien = (ev) => ev.target.closest?.('form[data-form=tel-ranger]');
  document.addEventListener('input', (ev) => {
    const f = mien(ev), x = f && S.liste[f.dataset.n];
    if (x && ev.target.name) { x[ev.target.name] = ev.target.value; x.semblable = null; }
  });
  document.addEventListener('submit', async (ev) => {
    const f = mien(ev);
    if (!f) return;
    ev.preventDefault();
    const x = S.liste[f.dataset.n];
    f.querySelector('.fort').disabled = true;
    document.activeElement?.blur();
    try { Object.assign(x, await telecharges.ranger(x, { fournisseur: f.fournisseur.value, date: f.date.value, force: !!x.semblable })); } catch (err) { dire(`Le PDF n’a pas été rangé : ${err?.message ?? err}`); }
    rendre();
  });

  return { actions, ranger, sauvegarde };
}
