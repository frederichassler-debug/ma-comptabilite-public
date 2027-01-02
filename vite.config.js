import { defineConfig } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

// Serveur d'essai : joue le rôle de l'application dans un navigateur, sur le dossier « exemple » (données inventées).
function serveurEssai() {
  const racine = path.resolve('exemple/Comptabilité'), donnees = path.resolve('exemple/donnees');
  const dedans = (p) => { const r = path.resolve(p); if (!r.startsWith(path.resolve('exemple'))) throw new Error('hors du dossier d’exemple'); return r; };
  const lister = (d, base = d, out = []) => {
    for (const x of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, x.name);
      if (x.name.startsWith('.')) continue;
      if (x.isDirectory()) lister(p, base, out);
      else if (/\.(pdf|csv|ofx)$/i.test(x.name)) { const s = fs.statSync(p); out.push({ nom: x.name, relatif: path.relative(base, p), chemin: p, taille: s.size, modifie: Math.round(s.mtimeMs) }); }
    }
    return out;
  };
  const empreinte = (p) => createHash('sha1').update(fs.readFileSync(p)).digest('hex');
  const arbre = (d) => {
    const children = fs.readdirSync(d, { withFileTypes: true }).filter((x) => x.isDirectory() && !x.name.startsWith('.')).map((x) => arbre(path.join(d, x.name)));
    const pdf_count = fs.readdirSync(d).filter((n) => /\.pdf$/i.test(n)).length;
    return { name: path.basename(d), path: d, pdf_count, total_pdf_count: pdf_count + children.reduce((s, c) => s + c.total_pdf_count, 0), children };
  };
  const lireSi = (p, defaut) => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : defaut);
  const actions = {
    choisir_dossier: ({ title }) => (/disque/.test(title) ? path.resolve('exemple/disque') : racine),
    choisir_pdfs: () => JSON.parse(lireSi('exemple/telecharges.json', '[]')).map((n) => path.resolve('exemple/telechargements', n)),
    choisir_pieces: () => [`${racine}/Factures/Pro/2026/Orange/copie.pdf`, path.resolve('exemple/eau.pdf')],
    // La vraie sauvegarde est essayée en Rust.
    sauvegarder: ({ vers }) => { fs.mkdirSync(dedans(vers), { recursive: true }); fs.cpSync(`${racine}/Factures`, `${dedans(vers)}/Sauvegarde Factures`, { recursive: true }); return { copies: 1, deja: 0, echecs: [] }; },
    choisir_releve: () => path.resolve('exemple/a-importer.csv'),
    sous_dossiers: ({ dossier }) => fs.readdirSync(dedans(dossier), { withFileTypes: true }).filter((x) => x.isDirectory()).map((x) => ({ nom: x.name, chemin: path.join(dossier, x.name) })),
    lister: ({ dossier }) => lister(dedans(dossier)),
    journal_lire: () => lireSi(`${donnees}/journal.jsonl`, '').split('\n').filter(Boolean).map((texte) => ({ ici: true, texte })).concat(lireSi(`${donnees}/autre.jsonl`, '').split('\n').filter(Boolean).map((texte) => ({ ici: false, texte }))),
    journal_ajouter: ({ lignes }) => { fs.mkdirSync(donnees, { recursive: true }); fs.appendFileSync(`${donnees}/journal.jsonl`, lignes.map((l) => `${l}\n`).join('')); return null; },
    // L'autre ordinateur est joué par « exemple/partage.jsonl ». Le vrai partage est essayé en Rust.
    synchroniser: () => {
      const la = lireSi('exemple/partage.jsonl', ''), recu = la !== lireSi(`${donnees}/autre.jsonl`, '');
      if (recu) { fs.mkdirSync(donnees, { recursive: true }); fs.writeFileSync(`${donnees}/autre.jsonl`, la); }
      return { dossier: 'exemple', recu, autres: la ? 1 : 0, attente: false, desaccords: [] };
    },
    cache_lire: () => lireSi(`${donnees}/lecture.json`, 'null'),
    cache_ecrire: ({ contenu }) => { fs.mkdirSync(donnees, { recursive: true }); fs.writeFileSync(`${donnees}/lecture.json`, contenu); return null; },
    ecrire_aide: ({ contenu }) => { fs.writeFileSync('exemple/aide.txt', contenu); return null; },
    // Le classement est joué ici simplement ; le vrai, avec ses contrôles, est essayé en Rust.
    classer: ({ actions: l }) => l.map((a) => {
      const de = dedans(`${racine}/Factures/${a.de}`), vers = dedans(`${racine}/Factures/${a.vers}`), garde = dedans(`${racine}/Originaux à vérifier/${a.de}`);
      if (fs.existsSync(vers)) return { ok: false, erreur: `Existe déjà : ${a.vers}` };
      fs.mkdirSync(path.dirname(vers), { recursive: true });
      if (a.garder) { fs.copyFileSync(de, vers); return { ok: true, original: null }; }
      fs.mkdirSync(path.dirname(garde), { recursive: true }); fs.copyFileSync(de, garde); fs.renameSync(de, vers);
      return { ok: true, original: a.de };
    }),
    annuler_classement: ({ actions: l }) => l.map((a) => {
      const de = `${racine}/Factures/${a.de}`, vers = `${racine}/Factures/${a.vers}`;
      if (a.original) { fs.renameSync(vers, de); fs.rmSync(`${racine}/Originaux à vérifier/${a.original}`); } else fs.rmSync(vers);
      return { ok: true };
    }),
    effacer_originaux: ({ actions: l }) => l.map((a) => { fs.rmSync(dedans(`${racine}/Originaux à vérifier/${a.original}`)); return { ok: true }; }),
    // Commandes de la Liseuse. Les vraies sont en Rust ; iCloud Drive est joué par le dossier « exemple ».
    scan_tree: ({ root }) => arbre(dedans(root)),
    list_pdfs: ({ dir, recursive }) => lister(dedans(dir)).filter((f) => /\.pdf$/i.test(f.nom) && (recursive || path.dirname(f.chemin) === path.resolve(dir))).map((f) => ({ path: f.chemin, name: f.nom, dir: path.dirname(f.chemin), mtime: f.modifie, size: f.taille, cloud: false })),
    sync_defaults: () => ({ icloud_root: path.resolve('exemple'), local_dir: path.resolve('exemple/donnees'), device_name: 'Navigateur' }),
    sync_read: ({ dir }) => { const d = `${dedans(dir)}/appareils`; return fs.existsSync(d) ? fs.readdirSync(d).filter((n) => n.endsWith('.json')).map((n) => fs.readFileSync(`${d}/${n}`, 'utf8')) : []; },
    sync_write: ({ dir, device, content }) => { const d = `${dedans(dir)}/appareils`; fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(`${d}/${device}.json`, content); return null; },
    file_fingerprint: ({ path: p }) => empreinte(dedans(p)),
    relink_files: ({ search, wanted }) => { const tous = search.flatMap((d) => lister(dedans(d))); return wanted.filter((w) => !fs.existsSync(w.path)).flatMap((w) => { const l = tous.filter((f) => f.taille === w.size && w.fp === empreinte(f.chemin)); return l.length === 1 ? [{ id: w.id, path: l[0].chemin, name: l[0].nom }] : []; }); },
    // L'ancien outil d'impression du PC est joué par « exemple/ancienne-impression.json ».
    ancienne_impression: () => JSON.parse(lireSi('exemple/ancienne-impression.json', 'null')),
    ouvrir: () => null, montrer: () => null, ouvrir_banque: () => null, ouvrir_site: () => null,
    // La boîte mail est jouée par « exemple/mails.json » ; la vraie lecture est essayée en Rust.
    mail_connecter: ({ mot }) => { if (mot === 'faux') throw new Error('REFUS'); return null; },
    mail_oublier: () => null,
    mail_relever: ({ regles, connus }) => {
      if (fs.existsSync('exemple/boite-en-panne')) throw new Error('La boîte ne répond pas.');
      const r = { courriers: [], inconnus: [], reste: false };
      for (const m of JSON.parse(lireSi('exemple/mails.json', '[]'))) {
        if (connus.includes(m.cle)) continue;
        const g = regles.find((x) => m.de.includes(x.de) && m.sujet.toLowerCase().includes(x.sujet));
        if (!g) r.inconnus.push({ de: m.de, sujet: m.sujet, date: m.date });
        else if (r.courriers.length === 2) { r.reste = true; break; } else r.courriers.push({ texte: '', pieces: [], rate: null, ...m, regle: g.cle });
      }
      return r;
    },
    mail_envoyer: (m) => { if (fs.existsSync('exemple/boite-en-panne')) throw new Error('La boîte ne répond pas.'); fs.appendFileSync('exemple/envoyes.jsonl', `${JSON.stringify(m)}\n`); return null; },
    mail_ranger: ({ vers, contenu }) => { const p = dedans(`${racine}/Factures/${vers}`); if (fs.existsSync(p)) throw new Error(`Existe déjà : ${vers}`); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, Buffer.from(contenu, 'base64')); return null; },
    mail_regles: () => lireSi('exemple/regles-mail.json', 'null'),
  };
  return {
    name: 'serveur-essai',
    configureServer(s) {
      s.middlewares.use('/__essai', (req, res) => {
        let corps = '';
        req.on('data', (c) => { corps += c; }).on('end', () => {
          try {
            const nom = req.url.slice(1), args = JSON.parse(corps || '{}');
            if (nom === 'lire') return res.end(fs.readFileSync(dedans(args.chemin)));
            res.end(JSON.stringify(actions[nom](args) ?? null));
          } catch (e) { res.statusCode = 500; res.end(String(e.message)); }
        });
      });
    },
  };
}

// Le dossier « liseuse/ » est la copie exacte de la Liseuse. Deux choses seulement changent, ici, à la volée :
// son accès au système passe par pont/api.js, et le programme reçoit de quoi la commander.
const COMMANDES = ['S', 'el', 'shared', 'activePage', 'openDir', 'enterVirtual', 'refreshTrees', 'loadDoc', 'printPages'];
const pontLiseuse = {
  name: 'pont-liseuse',
  enforce: 'pre',
  resolveId: (source, de) => (source === './api.js' && de?.replaceAll('\\', '/').includes('/liseuse/src/') ? path.resolve('pont/api.js') : null),
  transform: (code, id) => (/\/liseuse\/src\/main\.js$/.test(id.replaceAll('\\', '/').split('?')[0]) ? { code: `${code}\nwindow.__liseuse = { ${COMMANDES.join(', ')} };\n`, map: null } : null),
};

export default defineConfig({
  base: './',
  plugins: [pontLiseuse, serveurEssai()],
  // Le numéro affiché en haut à droite est toujours celui de l'installateur.
  define: { __VERSION__: JSON.stringify(JSON.parse(fs.readFileSync('src-tauri/tauri.conf.json', 'utf8')).version) },
  clearScreen: false,
  server: { port: 5174, strictPort: true, watch: { ignored: ['**/src-tauri/**', '**/exemple/**'] } },
  build: { target: ['es2022', 'safari16'], chunkSizeWarningLimit: 3000, rollupOptions: { input: ['index.html', 'liseuse.html'] } },
});
