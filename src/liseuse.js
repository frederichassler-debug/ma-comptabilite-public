// La Liseuse de factures, dans le programme. Ses écrans et ses repères sont ceux de la Liseuse elle-même (dossier « liseuse/ », repris
// par scripts/reprendre-liseuse.mjs) : ses améliorations arrivent donc ici sans être reprogrammées. Ce fichier fait seulement le lien.
import { api } from './api.js';
import { suivre, estOriginal } from './coeur/reperes.js';

const dossierDe = (c) => c.slice(0, Math.max(c.lastIndexOf('/'), c.lastIndexOf('\\')));
const MAX_IMPRESSION = 40;

/**
 * dialogue : l'élément <dialog> et son cadre ; racine() : le dossier Comptabilité ; infos(chemin) : { date, detail } si on les connaît ;
 * notes(chemin) : complément affiché au-dessus des pages (HTML déjà sûr) ; dire(texte) : message bref ;
 * mouvements() : { lots, factures, originaux }, ce que le programme a déplacé ; surReperes() : les repères ont changé ; geste() : la personne agit.
 */
export function creerLiseuse({ dialogue, racine, infos = () => ({}), notes = () => '', dire, mouvements, surReperes = () => {}, geste = () => {} }) {
  const $ = (s) => dialogue.querySelector(s);
  let L = null, preparation = null, affiche = null, demande = 0;
  const garder = (cle, v) => localStorage.setItem(cle, JSON.stringify(v));

  // ---------- Ce que la Liseuse demande au système ----------
  window.__pontLiseuse = {
    ...api.liseuse,
    pickFolders: async () => [],
    startupFolder: async () => null,
    openFile: (c) => api.ouvrir(c),
    revealFile: (c) => api.montrer(c),
    readPdf: (c) => api.lire(c),
    syncDefaults: async () => { const d = await api.liseuse.syncDefaults(); return { ...d, device_name: `${d.device_name} (Ma Comptabilité)` }; },
    // La date lue sur le document remplace celle du fichier : l'ordre « Date » est celui des factures.
    listPdfs: async (d, sousDossiers) => (await api.liseuse.listPdfs(d, sousDossiers)).map((f) => { const { date } = infos(f.path); return date ? { ...f, mtime: new Date(`${date}T12:00:00`).getTime() } : f; }),
    async relinkFiles(ou, voulus) {
      const m = mouvements();
      if (!m) return api.liseuse.relinkFiles(ou, voulus);
      const connus = suivre({ ...m, marques: voulus, fichiers: (await api.lister(racine())).map((f) => f.chemin) }), faits = new Set(connus.map((x) => x.id));
      const reste = voulus.filter((v) => !faits.has(v.id));
      return [...connus, ...(reste.length ? await api.liseuse.relinkFiles(ou, reste) : []).filter((x) => !estOriginal(x.path, m.originaux))];
    },
    // Le cadre ne s'imprime pas seul : ses pages passent dans la fenêtre du programme.
    async print() {
      const zone = document.querySelector('#a-imprimer');
      zone.replaceChildren(...[...$('iframe').contentDocument.querySelectorAll('#print-area img')].map((i) => { const f = document.createElement('div'), image = new Image(); image.src = i.src; image.alt = ''; f.append(image); return f; }));
      await Promise.all([...zone.querySelectorAll('img')].map((i) => i.decode()));
      await api.imprimer();
    },
  };

  // ---------- Mise en route ----------
  function preparer() {
    preparation ??= (async () => {
      // Elle démarre vide : rien n'est lu avant qu'on ouvre un document.
      garder('roots', []);
      if (localStorage.getItem('dark') === null) garder('dark', false);
      const cadre = document.createElement('iframe');
      cadre.title = 'Liseuse';
      cadre.src = new URL('./liseuse.html', document.baseURI).href;
      $('.cadre-liseuse').replaceChildren(cadre);
      const fin = Date.now() + 20000;
      for (;;) {
        const l = cadre.contentWindow?.__liseuse;
        if (l && l.shared.status.state !== 'init' && l.el.empty.innerHTML) { L = l; break; }
        if (Date.now() > fin) throw new Error('la liseuse n’a pas démarré');
        await new Promise((r) => setTimeout(r, 50));
      }
      const f = cadre.contentWindow, d = cadre.contentDocument;
      for (const t of ['pointerdown', 'keydown', 'wheel', 'input']) f.addEventListener(t, geste, { capture: true, passive: true });
      f.addEventListener('keydown', (ev) => {
        if (ev.key !== 'Escape' || L.S.view || ev.target.matches('input, textarea, select') || d.querySelector('#stage.pinning') || d.body.classList.contains('loupe-on') || d.querySelector('.menu:not([hidden]), .overlay:not([hidden])')) return;
        dialogue.close();
      }, true);
      new f.MutationObserver(situer).observe(d.querySelector('#main'), { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
      L.shared.onChange((quoi) => { if (quoi !== 'status') surReperes(); });
      surReperes();
      return L;
    })().catch((err) => { preparation = null; throw err; });
    return preparation;
  }

  let minuterie;
  function situer() { clearTimeout(minuterie); minuterie = setTimeout(() => {
    if (!dialogue.open) return;
    const p = L?.activePage(), chemin = p?.doc.path ?? '';
    $('[data-l=imprimer]').disabled = !p;
    if (affiche === chemin) return;
    affiche = chemin;
    $('#lecteur-titre').textContent = p?.doc.name ?? 'Liseuse';
    $('#lecteur-place').textContent = (p && infos(chemin).detail) ?? '';
    $('#lecteur-notes').innerHTML = p ? notes(chemin) : '';
  }, 30); }

  /** Montre la fenêtre, puis place la Liseuse. Un nouveau clic remplace le précédent. */
  async function montrer(aller) {
    const mien = ++demande;
    affiche = null;
    for (const s of ['#lecteur-place', '#lecteur-notes']) $(s).replaceChildren();
    $('#lecteur-titre').textContent = 'Ouverture…';
    if (!dialogue.open) dialogue.showModal();
    try {
      await preparer();
      if (mien !== demande || !dialogue.open) return;
      const r = racine();
      if (L.S.roots[0] !== r) { L.S.roots.splice(0, Infinity, r); await L.refreshTrees(); } else L.refreshTrees();
      if (mien !== demande || !dialogue.open) return;
      await aller();
      $('iframe').contentWindow.focus(); L.el.stage.focus();
      situer();
    } catch (err) { console.error(err); dire(`La liseuse ne s’ouvre pas : ${err?.message ?? err}`); }
  }

  async function imprimerDocument() {
    const { doc, page } = L.activePage(), n = (await L.loadDoc(doc.path)).numPages, tout = n <= MAX_IMPRESSION;
    await L.printPages((tout ? Array.from({ length: n }, (_, i) => i + 1) : [page]).map((p) => ({ path: doc.path, name: doc.name, page: p })));
    if (!tout) dire(`Document de ${n} pages : seule la page affichée est imprimée. Le bouton ▦ permet d’en choisir d’autres.`);
  }
  dialogue.addEventListener('click', (ev) => { if (ev.target.closest('[data-l=imprimer]')) imprimerDocument().catch((err) => dire(`L’impression n’a pas marché : ${err?.message ?? err}`)); });

  dialogue.addEventListener('close', () => { demande++; affiche = null; $('#lecteur-notes').replaceChildren(); });

  return {
    preparer,
    /** Ouvre un document à sa place parmi ceux de son dossier. */
    ouvrir: (chemin) => montrer(async () => {
      Object.assign(L.S, { anchor: { path: chemin, page: 1 }, active: 0, zoom: 1 });
      await L.openDir(dossierDe(chemin), { keepAnchor: true });
      if (!L.S.docs.some((d) => d.path === chemin)) dire('Ce document n’est plus à cette place. Cliquez sur « Actualiser ».');
    }),
    ouvrirATraiter: () => montrer(() => L.enterVirtual({ kind: 'todo' })),
    /** Pages du bac « À traiter », les plus urgentes d'abord. */
    aTraiter: () => (L ? L.shared.todoItems().map((t) => { const v = L.shared.todo(t.path, t.page); return { nom: t.name, page: t.page, action: v.action, avant: v.due, retard: L.shared.isOverdue(v) }; }) : []),
    /** Après un classement ou un changement de dossier : les repères suivent leurs factures. */
    rattacher: async () => { await preparer(); return L.shared.relink(); },
  };
}
