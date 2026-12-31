// Repris de la Liseuse 0.2.3 par scripts/reprendre-liseuse.mjs. Ne pas modifier ici.
//! Côté « système » de la liseuse : parcours des dossiers, liste des PDF,
//! lecture des fichiers et ouverture dans l'Explorateur ou le Finder.
//! L'application ne modifie jamais les PDF. Elle peut lancer l'impression des
//! pages choisies, et enregistre ses propres données (cœurs, collections,
//! post-it, notes, pages à traiter) dans son dossier de synchronisation iCloud.

use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant, UNIX_EPOCH};

/// Un dossier de l'arborescence affichée dans le panneau latéral.
#[derive(Serialize, Debug, Clone)]
pub struct DirNode {
    pub name: String,
    pub path: String,
    /// PDF rangés directement dans ce dossier.
    pub pdf_count: u32,
    /// PDF de ce dossier et de tous ses sous-dossiers.
    pub total_pdf_count: u32,
    pub children: Vec<DirNode>,
}

/// Un PDF trouvé dans un dossier.
#[derive(Serialize, Debug, Clone)]
pub struct PdfEntry {
    pub path: String,
    pub name: String,
    /// Dossier qui contient le fichier.
    pub dir: String,
    /// Date de modification, en millisecondes depuis 1970.
    pub mtime: f64,
    pub size: u64,
    /// Vrai si iCloud n'a pas encore téléchargé le fichier sur ce Mac.
    pub cloud: bool,
}

fn is_hidden(name: &str) -> bool {
    name.starts_with('.') || name.starts_with('~') || name == "$RECYCLE.BIN" || name == "node_modules"
}

/// Reconnaît un PDF, y compris un PDF qu'iCloud a laissé dans le nuage sur
/// un Mac : il apparaît alors comme « .Facture.pdf.icloud ».
/// Renvoie le nom affiché et l'indication « dans le nuage ».
fn pdf_name(file_name: &str) -> Option<(String, bool)> {
    let lower = file_name.to_lowercase();
    if file_name.starts_with('.') && lower.ends_with(".pdf.icloud") {
        let shown = &file_name[1..file_name.len() - ".icloud".len()];
        return Some((shown.to_string(), true));
    }
    if is_hidden(file_name) {
        return None;
    }
    if lower.ends_with(".pdf") {
        return Some((file_name.to_string(), false));
    }
    None
}

fn path_str(p: &Path) -> String {
    p.to_string_lossy().to_string()
}

fn build_tree(dir: &Path, depth: u32) -> DirNode {
    let name = dir
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| path_str(dir));
    let mut node = DirNode {
        name,
        path: path_str(dir),
        pdf_count: 0,
        total_pdf_count: 0,
        children: vec![],
    };
    let Ok(entries) = fs::read_dir(dir) else {
        return node;
    };
    let mut subdirs: Vec<PathBuf> = vec![];
    for entry in entries.flatten() {
        let file_name = entry.file_name().to_string_lossy().to_string();
        let Ok(ft) = entry.file_type() else { continue };
        if ft.is_dir() {
            if !is_hidden(&file_name) && depth < 32 {
                subdirs.push(entry.path());
            }
        } else if pdf_name(&file_name).is_some() {
            node.pdf_count += 1;
        }
    }
    subdirs.sort_by_key(|p| p.file_name().map(|n| n.to_string_lossy().to_lowercase()));
    node.total_pdf_count = node.pdf_count;
    for sub in subdirs {
        let child = build_tree(&sub, depth + 1);
        node.total_pdf_count += child.total_pdf_count;
        node.children.push(child);
    }
    node
}

fn collect_pdfs(dir: &Path, recursive: bool, out: &mut Vec<PdfEntry>, depth: u32) {
    let Ok(entries) = fs::read_dir(dir) else { return };
    for entry in entries.flatten() {
        let file_name = entry.file_name().to_string_lossy().to_string();
        let Ok(ft) = entry.file_type() else { continue };
        if ft.is_dir() {
            if recursive && !is_hidden(&file_name) && depth < 32 {
                collect_pdfs(&entry.path(), true, out, depth + 1);
            }
            continue;
        }
        let Some((shown, cloud)) = pdf_name(&file_name) else { continue };
        let meta = entry.metadata().ok();
        let mtime = meta
            .as_ref()
            .and_then(|m| m.modified().ok())
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as f64)
            .unwrap_or(0.0);
        let size = meta.map(|m| m.len()).unwrap_or(0);
        // Pour un fichier resté dans le nuage, on expose le chemin du vrai PDF :
        // c'est celui-là qui existera une fois téléchargé.
        let real_path = if cloud { dir.join(&shown) } else { entry.path() };
        out.push(PdfEntry {
            path: path_str(&real_path),
            name: shown,
            dir: path_str(dir),
            mtime,
            size,
            cloud,
        });
    }
}

#[tauri::command]
pub fn scan_tree(root: String) -> Result<DirNode, String> {
    let p = PathBuf::from(&root);
    if !p.is_dir() {
        return Err(format!("Dossier introuvable : {root}"));
    }
    Ok(build_tree(&p, 0))
}

#[tauri::command]
pub fn list_pdfs(dir: String, recursive: bool) -> Result<Vec<PdfEntry>, String> {
    let p = PathBuf::from(&dir);
    if !p.is_dir() {
        return Err(format!("Dossier introuvable : {dir}"));
    }
    let mut out = vec![];
    collect_pdfs(&p, recursive, &mut out, 0);
    Ok(out)
}

/// Sur Mac, demande à iCloud de télécharger un fichier resté dans le nuage,
/// puis attend qu'il soit là (au plus 2 minutes).
fn ensure_downloaded(path: &Path) -> Result<(), String> {
    if path.exists() {
        return Ok(());
    }
    let (Some(dir), Some(name)) = (path.parent(), path.file_name()) else {
        return Err("Chemin invalide".into());
    };
    let placeholder = dir.join(format!(".{}.icloud", name.to_string_lossy()));
    if !placeholder.exists() {
        return Err(format!("Fichier introuvable : {}", path_str(path)));
    }
    #[cfg(target_os = "macos")]
    {
        let _ = std::process::Command::new("brctl").arg("download").arg(path).status();
    }
    let start = Instant::now();
    while start.elapsed() < Duration::from_secs(120) {
        if path.exists() {
            return Ok(());
        }
        std::thread::sleep(Duration::from_millis(400));
    }
    Err("iCloud n'a pas fini de télécharger ce fichier".into())
}

/// Renvoie le contenu brut d'un PDF à l'affichage.
#[tauri::command]
pub async fn read_pdf(path: String) -> Result<tauri::ipc::Response, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let p = PathBuf::from(&path);
        let lower = path.to_lowercase();
        if !lower.ends_with(".pdf") {
            return Err("Seuls les fichiers PDF peuvent être lus".to_string());
        }
        ensure_downloaded(&p)?;
        fs::read(&p).map(tauri::ipc::Response::new).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Dossier à ajouter au premier lancement, donné par la variable
/// d'environnement LISEUSE_DOSSIER (utile pour les essais automatiques).
#[tauri::command]
pub fn startup_folder() -> Option<String> {
    std::env::var("LISEUSE_DOSSIER").ok().filter(|p| Path::new(p).is_dir())
}

#[tauri::command]
pub fn open_file(path: String) -> Result<(), String> {
    tauri_plugin_opener::open_path(path, None::<&str>).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn reveal_file(path: String) -> Result<(), String> {
    tauri_plugin_opener::reveal_item_in_dir(path).map_err(|e| e.to_string())
}

/// Ouvre la fenêtre d'impression du système pour le contenu « à imprimer »
/// préparé par l'interface (sur Mac, `window.print()` ne fait rien dans la
/// vue web : il faut passer par ici).
#[tauri::command]
pub fn print_window(window: tauri::WebviewWindow) -> Result<(), String> {
    window.print().map_err(|e| e.to_string())
}

// ---------------------------------------------------------------------------
// Données partagées entre ordinateurs (synchronisées par iCloud Drive)
// ---------------------------------------------------------------------------

/// Où ranger les données de l'appli, tel que détecté sur cet ordinateur.
#[derive(Serialize, Debug)]
pub struct SyncDefaults {
    /// Racine d'iCloud Drive, si on l'a trouvée.
    pub icloud_root: Option<String>,
    /// Dossier de repli, propre à cet ordinateur (si iCloud est introuvable).
    pub local_dir: String,
    /// Nom de l'ordinateur, pour l'affichage.
    pub device_name: String,
}

fn home_dir() -> Option<PathBuf> {
    std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from)
}

/// Emplacements habituels d'iCloud Drive : sur Mac dans la Bibliothèque,
/// sur Windows dans le dossier personnel (« iCloudDrive » ou « iCloud Drive »).
fn icloud_candidates(home: &Path) -> Vec<PathBuf> {
    vec![
        home.join("Library/Mobile Documents/com~apple~CloudDocs"),
        home.join("iCloudDrive"),
        home.join("iCloud Drive"),
    ]
}

fn detect_icloud() -> Option<PathBuf> {
    let home = home_dir()?;
    icloud_candidates(&home).into_iter().find(|p| p.is_dir())
}

fn device_name() -> String {
    #[cfg(target_os = "macos")]
    {
        if let Ok(out) = std::process::Command::new("scutil").args(["--get", "ComputerName"]).output() {
            let n = String::from_utf8_lossy(&out.stdout).trim().to_string();
            if !n.is_empty() {
                return n;
            }
        }
    }
    std::env::var("COMPUTERNAME")
        .or_else(|_| std::env::var("HOSTNAME"))
        .unwrap_or_else(|_| "Cet ordinateur".into())
}

#[tauri::command]
pub fn sync_defaults(app: tauri::AppHandle) -> SyncDefaults {
    use tauri::Manager;
    let local = app
        .path()
        .app_local_data_dir()
        .map(|p| p.join("donnees"))
        .unwrap_or_else(|_| std::env::temp_dir().join("liseuse-factures"));
    SyncDefaults {
        icloud_root: detect_icloud().map(|p| path_str(&p)),
        local_dir: path_str(&local),
        device_name: device_name(),
    }
}

fn valid_device_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}

const MAX_SYNC_FILE: u64 = 50 * 1024 * 1024;

/// Lit tous les fichiers d'appareils du dossier de synchronisation.
/// Un fichier qu'iCloud n'a pas encore téléchargé sur le Mac est demandé
/// pour la prochaine lecture.
fn read_device_files(dir: &Path) -> Vec<String> {
    let folder = dir.join("appareils");
    let Ok(entries) = fs::read_dir(&folder) else { return vec![] };
    let mut out = vec![];
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        let lower = name.to_lowercase();
        if name.starts_with('.') {
            if lower.ends_with(".json.icloud") {
                #[cfg(target_os = "macos")]
                {
                    let real = folder.join(&name[1..name.len() - ".icloud".len()]);
                    let _ = std::process::Command::new("brctl").arg("download").arg(real).spawn();
                }
            }
            continue;
        }
        if !lower.ends_with(".json") {
            continue;
        }
        if entry.metadata().map(|m| m.len() > MAX_SYNC_FILE).unwrap_or(true) {
            continue;
        }
        if let Ok(text) = fs::read_to_string(entry.path()) {
            out.push(text);
        }
    }
    out
}

/// Écrit le fichier de cet appareil d'un seul coup (fichier temporaire puis
/// renommage), pour qu'iCloud ne copie jamais un fichier à moitié écrit.
fn write_device_file(dir: &Path, device: &str, content: &str) -> Result<(), String> {
    if !valid_device_id(device) {
        return Err("Identifiant d'appareil invalide".into());
    }
    let folder = dir.join("appareils");
    fs::create_dir_all(&folder).map_err(|e| format!("Dossier de synchronisation inaccessible : {e}"))?;
    let tmp = folder.join(format!(".{device}.json.tmp"));
    let dest = folder.join(format!("{device}.json"));
    fs::write(&tmp, content).map_err(|e| e.to_string())?;
    fs::rename(&tmp, &dest).map_err(|e| e.to_string())
}

/// Date du jour (AAAA-MM-JJ, en temps universel) sans dépendance externe.
fn today_utc() -> String {
    let days = std::time::SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() / 86400)
        .unwrap_or(0) as i64;
    civil_from_days(days)
}

/// Convertit un nombre de jours depuis le 1er janvier 1970 en date.
fn civil_from_days(z: i64) -> String {
    let z = z + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + if m <= 2 { 1 } else { 0 };
    format!("{y:04}-{m:02}-{d:02}")
}

/// Copie de secours sur le disque de l'ordinateur, hors d'iCloud : une par
/// jour, les 30 dernières sont gardées.
fn write_local_copy(copies: &Path, content: &str) -> Result<(), String> {
    fs::create_dir_all(copies).map_err(|e| e.to_string())?;
    fs::write(copies.join(format!("{}.json", today_utc())), content).map_err(|e| e.to_string())?;
    let mut files: Vec<PathBuf> = fs::read_dir(copies)
        .map_err(|e| e.to_string())?
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.extension().map(|x| x == "json").unwrap_or(false))
        .collect();
    files.sort();
    while files.len() > 30 {
        let _ = fs::remove_file(files.remove(0));
    }
    Ok(())
}

#[tauri::command]
pub async fn sync_read(dir: String) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || read_device_files(Path::new(&dir)))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn sync_write(app: tauri::AppHandle, dir: String, device: String, content: String) -> Result<(), String> {
    use tauri::Manager;
    let copies = app.path().app_local_data_dir().map(|p| p.join("copies-de-secours")).ok();
    tauri::async_runtime::spawn_blocking(move || {
        write_device_file(Path::new(&dir), &device, &content)?;
        if let Some(c) = copies {
            let _ = write_local_copy(&c, &content);
        }
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Empreinte d'un fichier (taille + début et fin du contenu) : elle permettra
/// de retrouver une page marquée si le PDF est renommé ou déplacé.
fn fingerprint(path: &Path) -> Result<String, String> {
    use std::io::{Read, Seek, SeekFrom};
    const CHUNK: u64 = 64 * 1024;
    let mut f = fs::File::open(path).map_err(|e| e.to_string())?;
    let size = f.metadata().map_err(|e| e.to_string())?.len();
    let mut h: u64 = 0xcbf2_9ce4_8422_2325; // FNV-1a 64 bits
    let mut feed = |buf: &[u8]| {
        for b in buf {
            h ^= *b as u64;
            h = h.wrapping_mul(0x0100_0000_01b3);
        }
    };
    let mut buf = vec![0u8; CHUNK as usize];
    let n = f.read(&mut buf).map_err(|e| e.to_string())?;
    feed(&buf[..n]);
    if size > CHUNK * 2 {
        f.seek(SeekFrom::Start(size - CHUNK)).map_err(|e| e.to_string())?;
        let n = f.read(&mut buf).map_err(|e| e.to_string())?;
        feed(&buf[..n]);
    }
    Ok(format!("{size}-{h:016x}"))
}

#[tauri::command]
pub async fn file_fingerprint(path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || fingerprint(Path::new(&path)))
        .await
        .map_err(|e| e.to_string())?
}

// ---------------------------------------------------------------------------
// Repères dont le PDF a été renommé ou déplacé
// ---------------------------------------------------------------------------

/// Un PDF marqué que l'on veut retrouver.
#[derive(serde::Deserialize, Debug, Clone)]
pub struct Wanted {
    pub id: String,
    pub path: String,
    pub name: String,
    #[serde(default)]
    pub size: u64,
    #[serde(default)]
    pub fp: Option<String>,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Relinked {
    pub id: String,
    pub path: String,
    pub name: String,
}

struct Seen {
    path: PathBuf,
    name: String,
    size: u64,
    cloud: bool,
}

fn exists_or_cloud(p: &Path) -> bool {
    if p.exists() {
        return true;
    }
    match (p.parent(), p.file_name()) {
        (Some(d), Some(n)) => d.join(format!(".{}.icloud", n.to_string_lossy())).exists(),
        _ => false,
    }
}

fn walk_pdfs(dir: &Path, out: &mut Vec<Seen>, depth: u32) {
    let Ok(entries) = fs::read_dir(dir) else { return };
    for entry in entries.flatten() {
        let file_name = entry.file_name().to_string_lossy().to_string();
        let Ok(ft) = entry.file_type() else { continue };
        if ft.is_dir() {
            if !is_hidden(&file_name) && depth < 32 {
                walk_pdfs(&entry.path(), out, depth + 1);
            }
            continue;
        }
        let Some((shown, cloud)) = pdf_name(&file_name) else { continue };
        let size = if cloud { 0 } else { entry.metadata().map(|m| m.len()).unwrap_or(0) };
        out.push(Seen { path: dir.join(&shown), name: shown, size, cloud });
    }
}

/// Pour chaque PDF marqué introuvable à son ancien chemin, cherche dans les
/// dossiers donnés un fichier de même taille et de même empreinte (ou de même
/// nom s'il n'a pas d'empreinte). Un fichier encore dans le nuage iCloud est
/// reconnu à son nom seul, s'il est le seul à le porter.
fn find_moved(search: &[PathBuf], wanted: &[Wanted]) -> Vec<Relinked> {
    let missing: Vec<&Wanted> = wanted.iter().filter(|w| !exists_or_cloud(Path::new(&w.path))).collect();
    if missing.is_empty() {
        return vec![];
    }
    let mut seen = vec![];
    for root in search {
        walk_pdfs(root, &mut seen, 0);
    }
    let mut fps: std::collections::HashMap<PathBuf, Option<String>> = Default::default();
    let mut out = vec![];
    // Prudence : au moindre doute entre plusieurs fichiers, on ne rattache pas.
    for w in missing {
        let lname = w.name.to_lowercase();
        let same_size: Vec<&Seen> = seen.iter().filter(|s| !s.cloud && w.size > 0 && s.size == w.size).collect();
        let matches: Vec<&Seen> = match &w.fp {
            Some(fp) => same_size
                .into_iter()
                .filter(|s| {
                    let got = fps.entry(s.path.clone()).or_insert_with(|| fingerprint(&s.path).ok());
                    got.as_deref() == Some(fp.as_str())
                })
                .collect(),
            None => same_size.into_iter().filter(|s| s.name.to_lowercase() == lname).collect(),
        };
        let pick = match matches.len() {
            1 => Some(matches[0]),
            0 => {
                // Fichier resté dans le nuage : même nom, même dossier parent, et
                // aucun autre fichier de ce nom.
                let old_parent = Path::new(&w.path).parent().and_then(|p| p.file_name()).map(|n| n.to_string_lossy().to_lowercase());
                let named: Vec<&Seen> = seen.iter().filter(|s| s.name.to_lowercase() == lname).collect();
                let parent_ok = |s: &Seen| s.path.parent().and_then(|p| p.file_name()).map(|n| n.to_string_lossy().to_lowercase()) == old_parent;
                if named.len() == 1 && named[0].cloud && parent_ok(named[0]) { Some(named[0]) } else { None }
            }
            // Copies identiques : seulement si une seule porte encore le même nom.
            _ => {
                let same_name: Vec<&&Seen> = matches.iter().filter(|s| s.name.to_lowercase() == lname).collect();
                if same_name.len() == 1 { Some(*same_name[0]) } else { None }
            }
        };
        if let Some(s) = pick {
            out.push(Relinked { id: w.id.clone(), path: path_str(&s.path), name: s.name.clone() });
        }
    }
    out
}

#[tauri::command]
pub async fn relink_files(search: Vec<String>, wanted: Vec<Wanted>) -> Result<Vec<Relinked>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let roots: Vec<PathBuf> = search.into_iter().map(PathBuf::from).filter(|p| p.is_dir()).collect();
        find_moved(&roots, &wanted)
    })
    .await
    .map_err(|e| e.to_string())
}
