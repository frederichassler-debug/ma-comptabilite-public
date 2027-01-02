// Accès au système : par Tauri dans l'application, par un petit serveur d'essai dans un navigateur.
const enTauri = '__TAURI_INTERNALS__' in window;
const invoquer = enTauri ? (await import('@tauri-apps/api/core')).invoke : null;
const dialogue = enTauri ? await import('@tauri-apps/plugin-dialog') : null;

async function essai(chemin, corps) {
  const r = await fetch(`/__essai/${chemin}`, { method: 'POST', body: JSON.stringify(corps ?? {}) });
  if (!r.ok) throw new Error(await r.text());
  return r;
}
const appel = async (nom, args) => (enTauri ? invoquer(nom, args) : (await essai(nom, args)).json());

export const api = {
  enTauri,
  choisirDossier: async (title = 'Choisir le dossier Comptabilité') => (enTauri ? dialogue.open({ directory: true, title }) : appel('choisir_dossier', { title })),
  async choisirPdfs() {
    if (!enTauri) return appel('choisir_pdfs');
    const defaultPath = await import('@tauri-apps/api/path').then((p) => p.downloadDir()).catch(() => undefined);
    return dialogue.open({ multiple: true, title: 'Choisir des factures en PDF', defaultPath, filters: [{ name: 'PDF', extensions: ['pdf'] }] });
  },
  choisirPieces: async () => (enTauri ? dialogue.open({ multiple: true, title: 'Choisir les pièces du dossier', filters: [{ name: 'Documents et images', extensions: ['pdf', 'png', 'jpg', 'jpeg', 'heic', 'docx', 'odt', 'eml', 'txt'] }] }) : appel('choisir_pieces')),
  sauvegarder: (racine, vers) => appel('sauvegarder', { racine, vers }),
  choisirReleve: async () => (enTauri ? dialogue.open({ title: 'Choisir un relevé', filters: [{ name: 'Relevés', extensions: ['pdf', 'csv', 'ofx'] }] }) : appel('choisir_releve')),
  sousDossiers: (dossier) => appel('sous_dossiers', { dossier }),
  lister: (dossier) => appel('lister', { dossier }),
  lire: async (chemin) => new Uint8Array(enTauri ? await invoquer('lire', { chemin }) : await (await essai('lire', { chemin })).arrayBuffer()),
  journalLire: () => appel('journal_lire'),
  journalAjouter: (lignes) => appel('journal_ajouter', { lignes }),
  synchroniser: (racine) => appel('synchroniser', { racine }),
  cacheLire: () => appel('cache_lire'),
  cacheEcrire: (contenu) => appel('cache_ecrire', { contenu }),
  ouvrir: (chemin) => appel('ouvrir', { chemin }),
  montrer: (chemin) => appel('montrer', { chemin }),
  classer: (racine, actions) => appel('classer', { racine, actions }),
  annulerClassement: (racine, actions) => appel('annuler_classement', { racine, actions }),
  effacerOriginaux: (racine, actions) => appel('effacer_originaux', { racine, actions }),
  ancienneImpression: () => appel('ancienne_impression'),
  imprimer: async () => (enTauri ? invoquer('imprimer') : window.print()),
  /** Commandes reprises de la Liseuse (src-tauri/src/liseuse.rs), sous le nom que ses écrans leur donnent. */
  liseuse: {
    isTauri: enTauri,
    scanTree: (root) => appel('scan_tree', { root }),
    listPdfs: (dir, recursive) => appel('list_pdfs', { dir, recursive }),
    syncDefaults: () => appel('sync_defaults'),
    syncRead: (dir) => appel('sync_read', { dir }),
    syncWrite: (dir, device, content) => appel('sync_write', { dir, device, content }),
    fingerprint: (path) => appel('file_fingerprint', { path }),
    relinkFiles: (search, wanted) => appel('relink_files', { search, wanted }),
    pickFolder: (title) => (enTauri ? dialogue.open({ directory: true, title }) : null),
    async onClose(fn) {
      if (!enTauri) return addEventListener('pagehide', () => { fn(); });
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      await getCurrentWindow().onCloseRequested(async () => { try { await Promise.race([fn(), new Promise((r) => setTimeout(r, 1500))]); } catch { /* on ferme quand même */ } });
    },
    async toggleFullscreen() {
      if (!enTauri) return;
      const f = (await import('@tauri-apps/api/window')).getCurrentWindow();
      await f.setFullscreen(!(await f.isFullscreen()));
    },
  },
  ouvrirBanque: (banque) => appel('ouvrir_banque', { banque }),
  mailConnecter: (boite, adresse, mot) => appel('mail_connecter', { boite, adresse, mot }),
  mailOublier: (boite, adresse) => appel('mail_oublier', { boite, adresse }),
  mailRelever: (demande) => appel('mail_relever', demande),
  mailEnvoyer: ({ boite, adresse, a, cc, objet, corps, jointes }) => appel('mail_envoyer', { boite, adresse, a, cc, objet, corps, jointes }),
  mailRanger: (racine, vers, contenu) => appel('mail_ranger', { racine, vers, contenu }),
  mailRegles: (racine) => appel('mail_regles', { racine }),
  ouvrirSite: (adresse) => appel('ouvrir_site', { adresse }),
  async enregistrerAide(contenu) {
    if (!enTauri) return appel('ecrire_aide', { chemin: 'aide.txt', contenu }).then(() => 'aide.txt');
    const chemin = await dialogue.save({ title: 'Enregistrer le fichier d’aide', defaultPath: 'aide-releve.txt', filters: [{ name: 'Texte', extensions: ['txt'] }] });
    if (chemin) await invoquer('ecrire_aide', { chemin, contenu });
    return chemin;
  },
};
