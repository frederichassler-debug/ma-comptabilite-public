//! Côté « système » de Ma Comptabilité : lecture des dossiers, journal et ouverture des fichiers.
//! Les relevés sont seulement lus. Les factures ne changent de nom que par `classer`, à votre demande, et l'original est d'abord mis de côté.
//! Les données du programme vont dans son propre dossier.

/// Commandes de la Liseuse de factures, reprises telles quelles.
#[allow(dead_code)]
mod liseuse;
mod mail;

use serde::{Deserialize, Serialize};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant, UNIX_EPOCH};
use tauri::Manager;

#[derive(Serialize, Debug)]
pub struct Dossier {
    nom: String,
    chemin: String,
}

#[derive(Serialize, Debug)]
pub struct Fichier {
    nom: String,
    /// Chemin à partir du dossier parcouru.
    relatif: String,
    chemin: String,
    taille: u64,
    /// Date de modification, en millisecondes depuis 1970.
    modifie: u64,
}

fn texte(p: &Path) -> String {
    p.to_string_lossy().to_string()
}

fn cache(nom: &str) -> bool {
    nom.starts_with('.') || nom.starts_with('~') || nom == "$RECYCLE.BIN"
}

fn extension_lisible(nom: &str) -> bool {
    let n = nom.to_lowercase();
    [".pdf", ".csv", ".ofx"].iter().any(|e| n.ends_with(e))
}

/// Nom réel d'un fichier, même si iCloud l'a laissé dans le nuage (« .Facture.pdf.icloud »).
fn nom_reel(nom: &str) -> Option<String> {
    let reel = match nom.strip_prefix('.').and_then(|n| n.strip_suffix(".icloud")) {
        Some(n) => n,
        None if cache(nom) => return None,
        None => nom,
    };
    extension_lisible(reel).then(|| reel.to_string())
}

fn parcourir(base: &Path, dossier: &Path, profondeur: u32, out: &mut Vec<Fichier>) -> std::io::Result<()> {
    for e in fs::read_dir(dossier)?.flatten() {
        let nom = e.file_name().to_string_lossy().to_string();
        let Ok(genre) = e.file_type() else { continue };
        if genre.is_dir() {
            if !cache(&nom) && profondeur < 32 {
                // Un sous-dossier illisible n'arrête pas le reste.
                let _ = parcourir(base, &e.path(), profondeur + 1, out);
            }
            continue;
        }
        let Some(reel) = nom_reel(&nom) else { continue };
        let chemin = dossier.join(&reel);
        let meta = e.metadata().ok();
        let modifie = meta
            .as_ref()
            .and_then(|m| m.modified().ok())
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map_or(0, |d| d.as_millis() as u64);
        out.push(Fichier {
            relatif: texte(chemin.strip_prefix(base).unwrap_or(&chemin)),
            chemin: texte(&chemin),
            nom: reel,
            taille: meta.map_or(0, |m| m.len()),
            modifie,
        });
    }
    Ok(())
}

#[tauri::command]
async fn sous_dossiers(dossier: String) -> Result<Vec<Dossier>, String> {
    let mut out: Vec<Dossier> = fs::read_dir(&dossier)
        .map_err(|e| e.to_string())?
        .flatten()
        .filter(|e| e.path().is_dir())
        .map(|e| Dossier { nom: e.file_name().to_string_lossy().to_string(), chemin: texte(&e.path()) })
        .filter(|d| !cache(&d.nom))
        .collect();
    out.sort_by(|a, b| a.nom.cmp(&b.nom));
    Ok(out)
}

#[tauri::command]
async fn lister(dossier: String) -> Result<Vec<Fichier>, String> {
    let base = PathBuf::from(&dossier);
    let mut out = vec![];
    parcourir(&base, &base, 0, &mut out).map_err(|e| e.to_string())?;
    out.sort_by(|a, b| a.relatif.cmp(&b.relatif));
    Ok(out)
}

/// Sur Mac, demande à iCloud un fichier resté dans le nuage et l'attend (2 minutes au plus).
fn attendre_icloud(p: &Path) -> Result<(), String> {
    if p.exists() {
        return Ok(());
    }
    let absent = || format!("Fichier introuvable : {}", texte(p));
    let (Some(d), Some(n)) = (p.parent(), p.file_name()) else { return Err(absent()) };
    if !d.join(format!(".{}.icloud", n.to_string_lossy())).exists() {
        return Err(absent());
    }
    #[cfg(target_os = "macos")]
    let _ = std::process::Command::new("brctl").arg("download").arg(p).status();
    let debut = Instant::now();
    while debut.elapsed() < Duration::from_secs(120) {
        if p.exists() {
            return Ok(());
        }
        std::thread::sleep(Duration::from_millis(400));
    }
    Err("iCloud n'a pas fini de télécharger ce fichier".into())
}

#[tauri::command]
async fn lire(chemin: String) -> Result<tauri::ipc::Response, String> {
    if !extension_lisible(&chemin) {
        return Err("Seuls les fichiers PDF, CSV et OFX sont lus".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let p = PathBuf::from(&chemin);
        attendre_icloud(&p)?;
        fs::read(&p).map(tauri::ipc::Response::new).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

// ---------- Classement des factures ----------

const ORIGINAUX: &str = "Originaux à vérifier";

/// Un changement de nom, ou une copie si `garder`. Les chemins partent du dossier « Factures » ; `original`, du dossier des originaux.
#[derive(Deserialize, Clone)]
struct Action {
    de: String,
    vers: String,
    #[serde(default)]
    garder: bool,
    #[serde(default)]
    original: Option<String>,
}

#[derive(Serialize, Debug)]
struct Resultat {
    ok: bool,
    erreur: Option<String>,
    original: Option<String>,
}

impl From<Result<Option<String>, String>> for Resultat {
    fn from(r: Result<Option<String>, String>) -> Self {
        match r {
            Ok(original) => Resultat { ok: true, erreur: None, original },
            Err(e) => Resultat { ok: false, erreur: Some(e), original: None },
        }
    }
}

/// Chemin d'un PDF sous `base`. Refuse tout ce qui en sortirait.
fn dessous(base: &Path, relatif: &str) -> Result<PathBuf, String> {
    let r = Path::new(relatif);
    let sain = r.components().all(|c| matches!(c, std::path::Component::Normal(_)));
    if !sain || r.components().next().is_none() || !relatif.to_lowercase().ends_with(".pdf") {
        return Err(format!("Chemin refusé : {relatif}"));
    }
    Ok(base.join(r))
}

/// Le dossier « Factures », avec l'orthographe qu'il a sur le disque.
fn dossier_factures(racine: &Path) -> Result<PathBuf, String> {
    let absent = || "Le dossier « Factures » est introuvable".to_string();
    fs::read_dir(racine).map_err(|_| absent())?.flatten().map(|e| e.path())
        .find(|p| p.is_dir() && p.file_name().is_some_and(|n| n.to_string_lossy().to_lowercase() == "factures"))
        .ok_or_else(absent)
}

fn identiques(a: &Path, b: &Path) -> Result<bool, String> {
    Ok(fs::read(a).map_err(|e| e.to_string())? == fs::read(b).map_err(|e| e.to_string())?)
}

/// Copie sans jamais remplacer un fichier, puis relit la copie pour s'assurer qu'elle est exacte.
fn copier(de: &Path, vers: &Path) -> Result<(), String> {
    let err = |e: std::io::Error| e.to_string();
    let contenu = fs::read(de).map_err(err)?;
    fs::create_dir_all(vers.parent().ok_or("Dossier invalide")?).map_err(err)?;
    let mut f = fs::OpenOptions::new().write(true).create_new(true).open(vers).map_err(|_| format!("Existe déjà : {}", texte(vers)))?;
    let ecrit = f.write_all(&contenu).and_then(|_| {
        if let Ok(t) = fs::metadata(de).and_then(|m| m.modified()) {
            let _ = f.set_modified(t);
        }
        f.sync_all()
    });
    drop(f);
    if ecrit.is_err() || fs::read(vers).map_or(true, |lu| lu != contenu) {
        let _ = fs::remove_file(vers);
        return Err("La copie n'est pas exacte, rien n'a été changé".into());
    }
    Ok(())
}

fn classer_un(racine: &Path, a: &Action) -> Result<Option<String>, String> {
    let factures = dossier_factures(racine)?;
    let (de, vers) = (dessous(&factures, &a.de)?, dessous(&factures, &a.vers)?);
    attendre_icloud(&de)?;
    if vers.exists() {
        return Err(format!("Existe déjà : {}", a.vers));
    }
    if a.garder {
        return copier(&de, &vers).map(|_| None);
    }
    // L'original est mis de côté avant tout changement de nom.
    let base = racine.join(ORIGINAUX);
    let (mut original, mut n) = (a.de.clone(), 2);
    while dessous(&base, &original)?.exists() {
        original = format!("{} ({n}).pdf", &a.de[..a.de.len() - 4]);
        n += 1;
    }
    let garde = dessous(&base, &original)?;
    copier(&de, &garde)?;
    let deplace = fs::create_dir_all(vers.parent().ok_or("Dossier invalide")?).and_then(|_| fs::rename(&de, &vers));
    if let Err(e) = deplace {
        let _ = fs::remove_file(&garde);
        return Err(e.to_string());
    }
    Ok(Some(original))
}

/// Remet tout comme avant ce changement.
fn annuler_un(racine: &Path, a: &Action) -> Result<Option<String>, String> {
    let factures = dossier_factures(racine)?;
    let (de, vers) = (dessous(&factures, &a.de)?, dessous(&factures, &a.vers)?);
    attendre_icloud(&vers)?;
    let Some(original) = &a.original else {
        if !identiques(&de, &vers)? {
            return Err("La copie a changé depuis, elle est laissée en place".into());
        }
        return fs::remove_file(&vers).map(|_| None).map_err(|e| e.to_string());
    };
    if de.exists() {
        return Err(format!("L'ancien nom est de nouveau pris : {}", a.de));
    }
    let garde = dessous(&racine.join(ORIGINAUX), original)?;
    fs::rename(&vers, &de).map_err(|e| e.to_string())?;
    if garde.exists() && identiques(&de, &garde)? {
        effacer(racine, &garde)?;
    }
    Ok(None)
}

/// Efface un original, seulement si la facture classée est là et identique.
fn effacer_un(racine: &Path, a: &Action) -> Result<Option<String>, String> {
    let vers = dessous(&dossier_factures(racine)?, &a.vers)?;
    let garde = dessous(&racine.join(ORIGINAUX), a.original.as_deref().ok_or("Aucun original")?)?;
    if !garde.exists() {
        return Ok(None);
    }
    attendre_icloud(&vers).map_err(|_| "La facture classée est introuvable, son original est gardé".to_string())?;
    if !identiques(&vers, &garde)? {
        return Err("La facture classée a changé, son original est gardé".into());
    }
    effacer(racine, &garde).map(|_| None)
}

/// Efface un fichier du dossier des originaux, puis les dossiers restés vides.
fn effacer(racine: &Path, garde: &Path) -> Result<(), String> {
    fs::remove_file(garde).map_err(|e| e.to_string())?;
    let mut d = garde.parent();
    while let Some(p) = d.filter(|p| *p != racine) {
        if fs::remove_dir(p).is_err() {
            break;
        }
        d = p.parent();
    }
    Ok(())
}

async fn chacune(racine: String, actions: Vec<Action>, f: fn(&Path, &Action) -> Result<Option<String>, String>) -> Result<Vec<Resultat>, String> {
    tauri::async_runtime::spawn_blocking(move || actions.iter().map(|a| f(Path::new(&racine), a).into()).collect())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn classer(racine: String, actions: Vec<Action>) -> Result<Vec<Resultat>, String> {
    chacune(racine, actions, classer_un).await
}

#[tauri::command]
async fn annuler_classement(racine: String, actions: Vec<Action>) -> Result<Vec<Resultat>, String> {
    chacune(racine, actions, annuler_un).await
}

#[tauri::command]
async fn effacer_originaux(racine: String, actions: Vec<Action>) -> Result<Vec<Resultat>, String> {
    chacune(racine, actions, effacer_un).await
}

// ---------- Données du programme ----------

// ---------- Sauvegarde sur un disque externe ----------

#[derive(Serialize, Debug, Default)]
struct Bilan {
    copies: u32,
    deja: u32,
    echecs: Vec<String>,
}

/// Copie « Factures » dans « Sauvegarde Factures ». Seuls les fichiers nouveaux ou plus récents sont copiés, et rien n'est effacé sur le disque.
#[tauri::command]
async fn sauvegarder(racine: String, vers: String) -> Result<Bilan, String> {
    tauri::async_runtime::spawn_blocking(move || sauver(Path::new(&racine), Path::new(&vers))).await.map_err(|e| e.to_string())?
}

fn sauver(racine: &Path, disque: &Path) -> Result<Bilan, String> {
    let source = dossier_factures(racine)?;
    let (r, d) = (fs::canonicalize(racine).map_err(|e| e.to_string())?, fs::canonicalize(disque).map_err(|_| "Ce disque est introuvable")?);
    if d.starts_with(&r) {
        return Err("choisissez un disque externe, pas le dossier Comptabilité".into());
    }
    let mut bilan = Bilan::default();
    sauver_dossier(&source, &source, &disque.join("Sauvegarde Factures"), 0, &mut bilan)?;
    Ok(bilan)
}

fn sauver_dossier(base: &Path, de: &Path, vers: &Path, profondeur: u32, bilan: &mut Bilan) -> Result<(), String> {
    fs::create_dir_all(vers).map_err(|e| e.to_string())?;
    for e in fs::read_dir(de).map_err(|e| e.to_string())? {
        let Ok(e) = e else { bilan.echecs.push(format!("{} : contenu illisible", texte(de))); continue };
        let nom = e.file_name().to_string_lossy().to_string();
        let Ok(genre) = e.file_type() else { continue };
        // Un fichier resté dans iCloud s'appelle « .Facture.pdf.icloud ».
        let reel = match nom.strip_prefix('.').and_then(|n| n.strip_suffix(".icloud")) {
            Some(n) => n.to_string(),
            None if cache(&nom) => continue,
            None => nom,
        };
        let (a, b) = (de.join(&reel), vers.join(&reel));
        let fait = if genre.is_dir() && profondeur < 32 {
            sauver_dossier(base, &a, &b, profondeur + 1, bilan).map(|_| None)
        } else if genre.is_file() {
            sauver_fichier(&a, &b).map(Some)
        } else {
            continue;
        };
        match fait {
            Ok(Some(true)) => bilan.copies += 1,
            Ok(Some(false)) => bilan.deja += 1,
            Ok(None) => {}
            Err(x) => bilan.echecs.push(format!("{} : {x}", texte(a.strip_prefix(base).unwrap_or(&a)))),
        }
    }
    Ok(())
}

/// Rend vrai si le fichier a été copié. La copie est écrite à côté, relue, puis mise en place : une coupure n'abîme pas l'ancienne.
fn sauver_fichier(de: &Path, vers: &Path) -> Result<bool, String> {
    let err = |e: std::io::Error| e.to_string();
    attendre_icloud(de)?;
    let quand = |p: &Path| fs::metadata(p).and_then(|m| Ok((m.len(), m.modified()?)));
    let (taille, date) = quand(de).map_err(err)?;
    if let Ok((t, d)) = quand(vers) {
        // Certains disques arrondissent l'heure à deux secondes.
        let plus_recent = date.duration_since(d).is_ok_and(|x| x > Duration::from_secs(2));
        if !plus_recent && (t == taille || d > date + Duration::from_secs(2)) {
            return Ok(false);
        }
    }
    let provisoire = vers.with_file_name(format!("{}.copie", vers.file_name().unwrap_or_default().to_string_lossy()));
    let _ = fs::remove_file(&provisoire);
    copier(de, &provisoire).and_then(|_| fs::rename(&provisoire, vers).map_err(err)).inspect_err(|_| { let _ = fs::remove_file(&provisoire); })?;
    Ok(true)
}

fn dossier_donnees(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    // MA_COMPTA_DONNEES sert aux essais automatiques.
    let d = match std::env::var_os("MA_COMPTA_DONNEES") {
        Some(v) => PathBuf::from(v),
        None => app.path().app_local_data_dir().map_err(|e| e.to_string())?,
    };
    fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    Ok(d)
}

/// Nom d'un journal du programme. Les copies en double faites par iCloud (« journal-1a 2.jsonl ») n'en sont pas.
fn est_journal(nom: &str) -> bool {
    nom.strip_prefix("journal-")
        .and_then(|n| n.strip_suffix(".jsonl"))
        .is_some_and(|p| !p.is_empty() && p.bytes().all(|c| c.is_ascii_alphanumeric()))
}

/// Une ligne de journal, et si elle a été écrite sur cet ordinateur.
#[derive(Serialize, Debug)]
pub struct Ligne {
    ici: bool,
    texte: String,
}

/// Lignes de tous les journaux du dossier (un fichier par ordinateur).
fn lire_journaux(d: &Path) -> std::io::Result<Vec<Ligne>> {
    let mien = journal_du_poste(d)?;
    let mut lignes = vec![];
    for e in fs::read_dir(d)?.flatten() {
        let n = e.file_name().to_string_lossy().to_string();
        if est_journal(&n) {
            let brut = fs::read(e.path())?;
            let ici = e.path() == mien;
            lignes.extend(String::from_utf8_lossy(&brut).lines().filter(|l| !l.trim().is_empty()).map(|l| Ligne { ici, texte: l.into() }));
        }
    }
    Ok(lignes)
}

/// Le journal de cet ordinateur ; son nom est choisi au premier lancement.
fn journal_du_poste(d: &Path) -> std::io::Result<PathBuf> {
    let f = d.join("poste.txt");
    let poste = match fs::read_to_string(&f) {
        Ok(p) if !p.trim().is_empty() => p.trim().to_string(),
        _ => {
            let n = std::time::SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |t| t.as_nanos());
            let p = format!("{:x}", n ^ u128::from(std::process::id()));
            fs::write(&f, &p)?;
            p
        }
    };
    Ok(d.join(format!("journal-{poste}.jsonl")))
}

fn ajouter(d: &Path, lignes: &[String]) -> std::io::Result<()> {
    let p = journal_du_poste(d)?;
    // Après une coupure au milieu d'une écriture, on repart sur une ligne neuve.
    let coupe = fs::read(&p).is_ok_and(|b| b.last().is_some_and(|c| *c != b'\n'));
    let mut bloc = String::new();
    if coupe {
        bloc.push('\n');
    }
    for l in lignes {
        bloc.push_str(&l.replace(['\n', '\r'], " "));
        bloc.push('\n');
    }
    let mut f = fs::OpenOptions::new().create(true).append(true).open(p)?;
    f.write_all(bloc.as_bytes())?;
    f.sync_all()
}

// ---------- Partage entre ordinateurs, par iCloud Drive ----------

/// Nom sans accent : iCloud peut coder un accent de deux façons et créer deux dossiers.
const DOSSIER_PARTAGE: &str = "MaCompta-partage";

/// Le dossier de partage, à la racine d'iCloud Drive, à côté de « Comptabilité » et jamais dedans.
fn dossier_partage(racine: &Path) -> Option<PathBuf> {
    racine
        .ancestors()
        .skip(1)
        .find(|a| a.file_name().is_some_and(|n| n == "iCloudDrive" || n == "com~apple~CloudDocs"))
        .map(|a| a.join(DOSSIER_PARTAGE))
}

fn remplacer(p: &Path, contenu: &[u8]) -> std::io::Result<()> {
    let provisoire = p.with_extension("tmp");
    fs::write(&provisoire, contenu)?;
    fs::rename(&provisoire, p)
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Partage {
    dossier: String,
    /// Du nouveau est arrivé d'un autre ordinateur.
    recu: bool,
    /// Nombre d'autres ordinateurs connus.
    autres: usize,
    /// Un journal attend encore d'être téléchargé par iCloud.
    attente: bool,
    /// Journaux qui se contredisent : aucun n'est touché.
    desaccords: Vec<String>,
}

/// Met en commun les journaux. Chacun ne fait que s'allonger et n'est écrit que par son ordinateur :
/// la version la plus longue est donc la bonne, à condition qu'elle commence par l'autre.
fn partager(local: &Path, commun: &Path) -> std::io::Result<Partage> {
    fs::create_dir_all(commun)?;
    let mien = journal_du_poste(local)?;
    let mut noms = std::collections::BTreeSet::new();
    let mut r = Partage { dossier: texte(commun), recu: false, autres: 0, attente: false, desaccords: vec![] };
    for d in [local, commun] {
        for e in fs::read_dir(d)?.flatten() {
            let n = e.file_name().to_string_lossy().to_string();
            if est_journal(&n) {
                noms.insert(n);
            } else if let Some(reel) = n.strip_prefix('.').and_then(|n| n.strip_suffix(".icloud")).filter(|n| est_journal(n)) {
                // Mac : fichier resté dans le nuage. On le demande, il sera pris au prochain passage.
                #[cfg(target_os = "macos")]
                let _ = std::process::Command::new("brctl").arg("download").arg(commun.join(reel)).status();
                r.attente = true;
                noms.insert(reel.to_string());
            }
        }
    }
    for n in noms {
        let (l, c) = (local.join(&n), commun.join(&n));
        if l != mien {
            r.autres += 1;
        }
        if !c.exists() && commun.join(format!(".{n}.icloud")).exists() {
            continue;
        }
        let ici = if l.exists() { fs::read(&l)? } else { vec![] };
        let la = if c.exists() { fs::read(&c)? } else { vec![] };
        if ici == la {
            continue;
        }
        if ici.starts_with(&la) {
            remplacer(&c, &ici)?;
        } else if la.starts_with(&ici) {
            // Une ligne à moitié arrivée attend le prochain passage.
            if la.last() == Some(&b'\n') {
                remplacer(&l, &la)?;
                r.recu = true;
            } else {
                r.attente = true;
            }
        } else {
            r.desaccords.push(n);
        }
    }
    Ok(r)
}

/// Rend `null` si le dossier Comptabilité n'est pas dans iCloud Drive.
#[tauri::command]
async fn synchroniser(app: tauri::AppHandle, racine: String) -> Result<Option<Partage>, String> {
    let Some(commun) = dossier_partage(Path::new(&racine)) else { return Ok(None) };
    let local = dossier_donnees(&app)?;
    let _un_seul = VERROU.lock().map_err(|e| e.to_string())?;
    partager(&local, &commun).map(Some).map_err(|e| e.to_string())
}

/// L'écriture du journal et le partage ne se croisent jamais.
static VERROU: std::sync::Mutex<()> = std::sync::Mutex::new(());

#[tauri::command]
fn journal_lire(app: tauri::AppHandle) -> Result<Vec<Ligne>, String> {
    lire_journaux(&dossier_donnees(&app)?).map_err(|e| e.to_string())
}

#[tauri::command]
fn journal_ajouter(app: tauri::AppHandle, lignes: Vec<String>) -> Result<(), String> {
    let _un_seul = VERROU.lock().map_err(|e| e.to_string())?;
    ajouter(&dossier_donnees(&app)?, &lignes).map_err(|e| e.to_string())
}

/// Ce qui a déjà été lu dans les documents. Se refait tout seul s'il est perdu.
#[tauri::command]
fn cache_lire(app: tauri::AppHandle) -> Result<String, String> {
    Ok(fs::read_to_string(dossier_donnees(&app)?.join("lecture.json")).unwrap_or_else(|_| "null".into()))
}

#[tauri::command]
fn cache_ecrire(app: tauri::AppHandle, contenu: String) -> Result<(), String> {
    let d = dossier_donnees(&app)?;
    let provisoire = d.join("lecture.tmp");
    fs::write(&provisoire, contenu).and_then(|_| fs::rename(&provisoire, d.join("lecture.json"))).map_err(|e| e.to_string())
}

/// Enregistre le fichier d'aide (sans données) à l'endroit choisi par la personne.
#[tauri::command]
fn ecrire_aide(chemin: String, contenu: String) -> Result<(), String> {
    if !chemin.to_lowercase().ends_with(".txt") {
        return Err("Le fichier d'aide doit se terminer par .txt".into());
    }
    fs::write(chemin, contenu).map_err(|e| e.to_string())
}

// ---------- Ouverture ----------

/// Ce qui s'ouvre dans le programme habituel de l'ordinateur : les pièces d'une procédure peuvent être des images ou des courriers.
fn extension_ouvrable(nom: &str) -> bool {
    let n = nom.to_lowercase();
    extension_lisible(&n) || [".png", ".jpg", ".jpeg", ".heic", ".docx", ".odt", ".eml", ".txt"].iter().any(|e| n.ends_with(e))
}

#[tauri::command]
fn ouvrir(chemin: String) -> Result<(), String> {
    if !extension_ouvrable(&chemin) {
        return Err("Ce type de fichier ne s'ouvre pas d'ici".into());
    }
    tauri_plugin_opener::open_path(chemin, None::<&str>).map_err(|e| e.to_string())
}

#[tauri::command]
fn montrer(chemin: String) -> Result<(), String> {
    tauri_plugin_opener::reveal_item_in_dir(chemin).map_err(|e| e.to_string())
}

/// Imprime ce que l'interface a préparé. Sur Mac, `window.print()` ne fait rien dans la vue web : il faut passer par ici.
#[tauri::command]
fn imprimer(fenetre: tauri::WebviewWindow) -> Result<(), String> {
    fenetre.print().map_err(|e| e.to_string())
}

/// Ancien outil d'impression du PC : factures déjà imprimées, pages par fournisseur et mode. Ses fichiers sont seulement lus.
#[derive(Serialize, Debug, PartialEq)]
struct AncienneImpression {
    deja: String,
    pages: String,
    mode: Option<String>,
}

fn lire_ancienne_impression(dossier: &Path) -> Option<AncienneImpression> {
    let lu = |n: &str| fs::read(dossier.join(n)).ok().map(|o| String::from_utf8_lossy(&o).trim_start_matches('\u{feff}').to_string());
    let deja = lu("deja-imprimees.txt")?;
    let mode = lu("config.json").and_then(|c| serde_json::from_str::<serde_json::Value>(&c).ok()).and_then(|v| v["Mode"].as_str().map(String::from));
    Some(AncienneImpression { deja, pages: lu("pages-par-fournisseur.csv").unwrap_or_default(), mode })
}

#[tauri::command]
fn ancienne_impression() -> Option<AncienneImpression> {
    let local = std::env::var_os("LOCALAPPDATA")?;
    lire_ancienne_impression(&Path::new(&local).join("ImpressionFactures"))
}

#[tauri::command]
fn ouvrir_banque(banque: String) -> Result<(), String> {
    let adresse = match banque.as_str() {
        "ce" => "https://www.caisse-epargne.fr/",
        "bnp" => "https://mabanquepro.bnpparibas/",
        _ => return Err("Banque inconnue".into()),
    };
    tauri_plugin_opener::open_url(adresse, None::<&str>).map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        // La fenêtre se rouvre où vous l'avez laissée, à la même taille ; si son écran n'est plus branché, à sa place habituelle.
        .plugin({
            use tauri_plugin_window_state::{Builder, StateFlags};
            Builder::default().with_state_flags(StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED).build()
        })
        .invoke_handler(tauri::generate_handler![
            sous_dossiers, lister, lire, journal_lire, journal_ajouter, cache_lire, cache_ecrire, synchroniser, ecrire_aide, ouvrir, montrer, imprimer, ancienne_impression, ouvrir_banque,
            classer, annuler_classement, effacer_originaux, sauvegarder,
            mail::mail_connecter, mail::mail_oublier, mail::mail_relever, mail::mail_ranger, mail::mail_envoyer, mail::mail_regles, mail::ouvrir_site,
            liseuse::scan_tree, liseuse::list_pdfs, liseuse::sync_defaults, liseuse::sync_read, liseuse::sync_write, liseuse::file_fingerprint, liseuse::relink_files
        ])
        .run(tauri::generate_context!())
        .expect("erreur au lancement de Ma Comptabilité");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn noms_de_fichiers() {
        assert_eq!(nom_reel(".EDF mars.pdf.icloud").as_deref(), Some("EDF mars.pdf"));
        assert_eq!(nom_reel("Releve.CSV").as_deref(), Some("Releve.CSV"));
        assert_eq!(nom_reel(".cache.pdf"), None);
        assert_eq!(nom_reel("identifiants.py"), None);
        assert_eq!(nom_reel(".notes.txt.icloud"), None);
    }

    #[test]
    fn sauvegarde_sur_disque() {
        let t = tempfile::tempdir().unwrap();
        let (r, d) = (t.path().join("Compta"), t.path().join("disque"));
        fs::create_dir_all(r.join("Factures/Pro/2026/Eau")).unwrap();
        fs::create_dir_all(&d).unwrap();
        let (f, s) = (r.join("Factures/Pro/2026/Eau/a.pdf"), d.join("Sauvegarde Factures/Pro/2026/Eau/a.pdf"));
        fs::write(&f, b"un").unwrap();
        fs::write(r.join("Factures/note.txt"), b"n").unwrap();
        fs::write(r.join("Factures/.DS_Store"), b"n").unwrap();
        let b = sauver(&r, &d).unwrap();
        assert_eq!((b.copies, b.deja, b.echecs.len()), (2, 0, 0));
        assert_eq!(sauver(&r, &d).unwrap().deja, 2);
        // Modifié : recopié. Effacé dans Factures : gardé sur le disque.
        fs::write(&f, b"deux").unwrap();
        fs::File::options().write(true).open(&f).unwrap().set_modified(std::time::SystemTime::now() + Duration::from_secs(60)).unwrap();
        assert_eq!(sauver(&r, &d).unwrap().copies, 1);
        assert_eq!(fs::read(&s).unwrap(), b"deux");
        fs::remove_file(&f).unwrap();
        sauver(&r, &d).unwrap();
        assert!(s.exists() && !d.join("Sauvegarde Factures/.DS_Store").exists());
        assert!(sauver(&r, &r.join("Factures")).is_err());
    }

    #[test]
    fn parcours_du_dossier() {
        let t = tempfile::tempdir().unwrap();
        let d = t.path().join("Pro/2026/Orange");
        fs::create_dir_all(&d).unwrap();
        fs::write(d.join("a.pdf"), b"x").unwrap();
        fs::write(d.join(".b.pdf.icloud"), b"x").unwrap();
        fs::write(d.join("c.txt"), b"x").unwrap();
        let mut out = vec![];
        parcourir(t.path(), t.path(), 0, &mut out).unwrap();
        let mut noms: Vec<_> = out.iter().map(|f| f.nom.as_str()).collect();
        noms.sort();
        assert_eq!(noms, ["a.pdf", "b.pdf"]);
        assert!(out[0].relatif.starts_with("Pro"));
    }

    #[test]
    fn journal_jamais_ecrase() {
        let t = tempfile::tempdir().unwrap();
        ajouter(t.path(), &["{\"a\":1}".into()]).unwrap();
        ajouter(t.path(), &["{\"b\":2}".into()]).unwrap();
        // Une écriture coupée ne mange pas la ligne suivante.
        let p = journal_du_poste(t.path()).unwrap();
        fs::OpenOptions::new().append(true).open(&p).unwrap().write_all(b"{\"coup").unwrap();
        ajouter(t.path(), &["{\"c\":3}".into()]).unwrap();
        // Un second ordinateur écrit dans son propre fichier.
        fs::write(t.path().join("journal-autre.jsonl"), "{\"d\":4}\n").unwrap();
        let lues = lire_journaux(t.path()).unwrap();
        assert!(lues.iter().all(|x| x.ici != x.texte.contains("\"d\"")));
        let mut l: Vec<_> = lues.into_iter().map(|x| x.texte).collect();
        l.sort();
        assert_eq!(l, ["{\"a\":1}", "{\"b\":2}", "{\"c\":3}", "{\"coup", "{\"d\":4}"]);
    }

    #[test]
    fn classement_reversible_et_sans_perte() {
        let t = tempfile::tempdir().unwrap();
        let r = t.path();
        let f = r.join("Factures/Pro/2026");
        for (p, c) in [("EDF/x.pdf", "edf"), ("Facturettes/t.pdf", "ticket"), ("EDF/pris.pdf", "autre")] {
            fs::create_dir_all(f.join(p).parent().unwrap()).unwrap();
            fs::write(f.join(p), c).unwrap();
        }
        let a = |de: &str, vers: &str, garder| Action { de: format!("Pro/2026/{de}"), vers: format!("Pro/2026/{vers}"), garder, original: None };
        let mut edf = a("EDF/x.pdf", "EDF/2026-01-10 EDF 150,00 EUR.pdf", false);
        edf.original = classer_un(r, &edf).unwrap();
        let garde = r.join(ORIGINAUX).join(edf.original.as_ref().unwrap());
        assert_eq!(fs::read_to_string(f.join("EDF/2026-01-10 EDF 150,00 EUR.pdf")).unwrap(), "edf");
        assert_eq!(fs::read_to_string(&garde).unwrap(), "edf");
        assert!(!f.join("EDF/x.pdf").exists());
        // Retour en arrière : tout est comme avant, sans original en trop.
        annuler_un(r, &edf).unwrap();
        assert_eq!(fs::read_to_string(f.join("EDF/x.pdf")).unwrap(), "edf");
        assert!(!r.join(ORIGINAUX).exists());
        // Une facture perso ou de la SCI sort du dossier Pro, et y revient.
        for famille in ["Perso", "SCI"] {
            let mut sortie = Action { de: "Pro/2026/EDF/x.pdf".into(), vers: format!("{famille}/2026/x.pdf"), garder: false, original: None };
            sortie.original = classer_un(r, &sortie).unwrap();
            assert!(!f.join("EDF/x.pdf").exists() && r.join(format!("Factures/{famille}/2026/x.pdf")).exists());
            annuler_un(r, &sortie).unwrap();
            assert_eq!(fs::read_to_string(f.join("EDF/x.pdf")).unwrap(), "edf");
            assert!(!r.join(format!("Factures/{famille}/2026/x.pdf")).exists() && !r.join(ORIGINAUX).exists());
        }
        // Une facturette est copiée, l'originale reste.
        let ticket = a("Facturettes/t.pdf", "A Mensuelles/1 Janvier/2026-01-05 Café 12,00 EUR.pdf", true);
        assert_eq!(classer_un(r, &ticket).unwrap(), None);
        assert!(f.join("Facturettes/t.pdf").exists() && f.join("A Mensuelles/1 Janvier/2026-01-05 Café 12,00 EUR.pdf").exists());
        annuler_un(r, &ticket).unwrap();
        assert!(!f.join("A Mensuelles/1 Janvier/2026-01-05 Café 12,00 EUR.pdf").exists() && f.join("Facturettes/t.pdf").exists());
        // Jamais de remplacement, ni de sortie du dossier.
        assert!(classer_un(r, &a("EDF/x.pdf", "EDF/pris.pdf", false)).is_err());
        assert_eq!(fs::read_to_string(f.join("EDF/pris.pdf")).unwrap(), "autre");
        assert!(classer_un(r, &a("EDF/x.pdf", "../../../ailleurs.pdf", false)).is_err());
        assert!(classer_un(r, &a("EDF/x.pdf", "EDF/x.exe", false)).is_err());
        assert!(!r.join(ORIGINAUX).exists());
        // Un original ne s'efface que si la facture classée est là, identique.
        edf.original = classer_un(r, &edf).unwrap();
        let classee = f.join("EDF/2026-01-10 EDF 150,00 EUR.pdf");
        fs::write(&classee, "abîmée").unwrap();
        assert!(effacer_un(r, &edf).is_err() && garde.exists());
        fs::write(&classee, "edf").unwrap();
        effacer_un(r, &edf).unwrap();
        assert!(!garde.exists() && classee.exists());
    }

    #[test]
    fn ancien_outil_d_impression() {
        let t = tempfile::tempdir().unwrap();
        assert_eq!(lire_ancienne_impression(t.path()), None);
        fs::write(t.path().join("deja-imprimees.txt"), "\u{feff}C:\\x\\Pro\\2026\\a.pdf\r\n").unwrap();
        fs::write(t.path().join("config.json"), "\u{feff}{\"Mode\":\"Mensuel\"}").unwrap();
        let a = lire_ancienne_impression(t.path()).unwrap();
        assert!(a.deja.starts_with("C:") && a.pages.is_empty());
        assert_eq!(a.mode.as_deref(), Some("Mensuel"));
    }

    #[test]
    fn dossier_de_partage() {
        let mac = Path::new("/Users/x/Library/Mobile Documents/com~apple~CloudDocs");
        assert_eq!(dossier_partage(&mac.join("Comptabilité")), Some(mac.join("MaCompta-partage")));
        assert_eq!(dossier_partage(&mac.join("Documents/Comptabilité")), Some(mac.join("MaCompta-partage")));
        assert_eq!(dossier_partage(Path::new("/home/x/iCloudDrive/Comptabilité")), Some("/home/x/iCloudDrive/MaCompta-partage".into()));
        assert_eq!(dossier_partage(Path::new("/home/x/Comptabilité")), None);
    }

    #[test]
    fn partage_entre_deux_ordinateurs() {
        let t = tempfile::tempdir().unwrap();
        let (pc, mac, commun) = (t.path().join("pc"), t.path().join("mac"), t.path().join("commun"));
        for (d, poste) in [(&pc, "aa1"), (&mac, "bb2")] {
            fs::create_dir_all(d).unwrap();
            fs::write(d.join("poste.txt"), poste).unwrap();
        }
        let lignes = |d: &Path| {
            let mut l: Vec<_> = lire_journaux(d).unwrap().into_iter().map(|x| x.texte).collect();
            l.sort();
            l
        };
        ajouter(&pc, &["1".into()]).unwrap();
        ajouter(&mac, &["2".into()]).unwrap();
        assert!(!partager(&pc, &commun).unwrap().recu);
        let r = partager(&mac, &commun).unwrap();
        assert!(r.recu && r.autres == 1);
        assert!(partager(&pc, &commun).unwrap().recu);
        assert_eq!(lignes(&pc), ["1", "2"]);
        assert_eq!(lignes(&mac), ["1", "2"]);
        // Chacun continue hors connexion, puis tout se retrouve.
        ajouter(&pc, &["3".into()]).unwrap();
        ajouter(&mac, &["4".into()]).unwrap();
        for d in [&pc, &mac, &pc] {
            partager(d, &commun).unwrap();
        }
        assert_eq!(lignes(&pc), ["1", "2", "3", "4"]);
        assert_eq!(lignes(&mac), ["1", "2", "3", "4"]);
        assert!(!partager(&pc, &commun).unwrap().recu);
        // Un fichier à moitié arrivé ou contradictoire ne remplace rien.
        fs::write(commun.join("journal-bb2.jsonl"), "2\n4\n5").unwrap();
        assert!(partager(&pc, &commun).unwrap().attente);
        fs::write(commun.join("journal-bb2.jsonl"), "9\n").unwrap();
        assert_eq!(partager(&pc, &commun).unwrap().desaccords, ["journal-bb2.jsonl"]);
        assert_eq!(lignes(&pc), ["1", "2", "3", "4"]);
        // Ordinateur réinstallé : il retrouve tout.
        let neuf = t.path().join("neuf");
        fs::create_dir_all(&neuf).unwrap();
        fs::write(neuf.join("poste.txt"), "cc3").unwrap();
        fs::write(commun.join("journal-bb2.jsonl"), "2\n4\n").unwrap();
        partager(&neuf, &commun).unwrap();
        assert_eq!(lignes(&neuf), ["1", "2", "3", "4"]);
    }
}
