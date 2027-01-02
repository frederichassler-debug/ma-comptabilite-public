//! Factures reçues par mail. La boîte est seulement lue : dossiers ouverts par EXAMINE, messages par BODY.PEEK.
//! Aucun mail n'est modifié, déplacé, effacé, ni marqué comme lu. Un mail ne part que par `mail_envoyer`, après votre clic. Le mot de passe reste dans le trousseau de l'ordinateur.

use base64::{engine::general_purpose::STANDARD as B64, Engine};
use mail_parser::{Message, MessageParser, MimeHeaders};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::io::{Read, Write};
use std::net::{TcpStream, ToSocketAddrs};
use std::path::Path;
use std::time::Duration;

const SERVICE: &str = "Ma Comptabilité, boîte mail";
const TAILLE_MAX: u64 = 15 * 1024 * 1024;
/// Messages rapportés en une fois ; l'écran rappelle tant qu'il en reste.
const PAR_LOT: usize = 15;

fn serveur(boite: &str) -> Result<&'static str, String> {
    match boite {
        "gmail" => Ok("imap.gmail.com"),
        "orange" => Ok("imap.orange.fr"),
        _ => Err("Boîte mail inconnue".into()),
    }
}

/// Une règle : mot cherché dans l'adresse de l'expéditeur, mot éventuel dans le sujet, site d'où un lien peut être téléchargé.
#[derive(Deserialize, Clone, Default)]
pub struct Regle {
    cle: String,
    de: String,
    #[serde(default)]
    sujet: String,
    #[serde(default)]
    lien: String,
}

#[derive(Serialize, Debug)]
pub struct Piece {
    nom: String,
    contenu: String,
}

#[derive(Serialize, Debug)]
pub struct Courrier {
    cle: String,
    regle: String,
    de: String,
    sujet: String,
    date: String,
    texte: String,
    pieces: Vec<Piece>,
    /// Le lien attendu était là, mais n'a pas donné de PDF : on réessaiera.
    rate: Option<String>,
}

/// Mail qui ressemble à une facture, mais qu'aucune règle ne connaît.
#[derive(Serialize, Debug)]
pub struct Inconnu {
    de: String,
    sujet: String,
    date: String,
}

#[derive(Serialize, Debug, Default)]
pub struct Releve {
    courriers: Vec<Courrier>,
    inconnus: Vec<Inconnu>,
    reste: bool,
}

struct Entete {
    cle: String,
    de: String,
    sujet: String,
    date: String,
}

fn entete(m: &Message) -> Entete {
    let de = m.from().and_then(|a| a.first()).and_then(|a| a.address()).unwrap_or("").to_lowercase();
    let sujet = m.subject().unwrap_or("").trim().to_string();
    let date = m.date().map_or(String::new(), |d| format!("{:04}-{:02}-{:02}", d.year, d.month, d.day));
    let cle = match m.message_id().map(str::trim).filter(|i| !i.is_empty()) {
        Some(i) => i.to_string(),
        None => format!("{de}|{date}|{sujet}"),
    };
    Entete { cle, de, sujet, date }
}

fn regle_de<'a>(regles: &'a [Regle], e: &Entete) -> Option<&'a Regle> {
    let sujet = e.sujet.to_lowercase();
    regles.iter().find(|r| !r.de.trim().is_empty() && e.de.contains(&r.de.trim().to_lowercase()) && sujet.contains(&r.sujet.trim().to_lowercase()))
}

fn ressemble(sujet: &str) -> bool {
    let s = sujet.to_lowercase();
    ["votre facture", "nouvelle facture", "facture n", "facture du", "facture disponible", "votre reçu", "invoice", "receipt"].iter().any(|m| s.contains(m))
}

fn pdf(c: &[u8]) -> bool {
    c.starts_with(b"%PDF-")
}

fn pieces_jointes(m: &Message) -> Vec<(String, Vec<u8>)> {
    m.attachments()
        .filter(|p| pdf(p.contents()) && p.contents().len() as u64 <= TAILLE_MAX)
        .map(|p| (p.attachment_name().unwrap_or("facture.pdf").to_string(), p.contents().to_vec()))
        .collect()
}

/// « site.fr » accepte site.fr et x.site.fr, mais pas autresite.fr. Toujours en https.
fn lien_permis(lien: &str, site: &str) -> bool {
    let (site, Ok(u)) = (site.trim().to_lowercase(), ureq::http::Uri::try_from(propre(lien))) else { return false };
    let hote = u.host().unwrap_or("").to_lowercase();
    !site.is_empty() && u.scheme_str() == Some("https") && !u.authority().is_some_and(|a| a.as_str().contains('@')) && (hote == site || hote.ends_with(&format!(".{site}")))
}

/// Une adresse telle qu'un serveur l'accepte : les signes interdits (« < », espace, accent) sont codés.
fn propre(lien: &str) -> String {
    let mut s = String::new();
    for c in lien.split('#').next().unwrap_or("").trim().bytes() {
        if c.is_ascii_graphic() && !b"<>\"{}|\\^`".contains(&c) {
            s.push(c as char);
        } else {
            s.push_str(&format!("%{c:02X}"));
        }
    }
    s
}

fn liens(html: &str, site: &str) -> Vec<String> {
    // `to_ascii_lowercase` garde la position de chaque caractère.
    let (bas, mut i, mut out) = (html.to_ascii_lowercase(), 0, vec![]);
    while let Some(p) = bas[i..].find("href") {
        i += p + 4;
        let apres = html[i..].trim_start();
        let Some(apres) = apres.strip_prefix('=').map(str::trim_start) else { continue };
        let Some(g) = apres.chars().next().filter(|c| *c == '"' || *c == '\'') else { continue };
        let Some(fin) = apres[1..].find(g) else { break };
        let l = apres[1..=fin].replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&#38;", "&").replace("&amp;", "&");
        if lien_permis(&l, site) && !out.contains(&l) {
            out.push(l);
        }
    }
    out
}

fn telecharger(lien: &str) -> Result<Vec<u8>, String> {
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .https_only(true)
        .timeout_global(Some(Duration::from_secs(45)))
        .max_redirects(5)
        .tls_config(ureq::tls::TlsConfig::builder().provider(ureq::tls::TlsProvider::NativeTls).root_certs(ureq::tls::RootCerts::PlatformVerifier).build())
        .user_agent("Mozilla/5.0")
        .build()
        .into();
    let mut r = agent.get(propre(lien)).call().map_err(|e| e.to_string())?;
    let c = r.body_mut().with_config().limit(TAILLE_MAX).read_to_vec().map_err(|e| e.to_string())?;
    if pdf(&c) { Ok(c) } else { Err("le lien ne donne pas un PDF".into()) }
}

/// Le texte du mail. Sans version texte, la mise en forme (« <style type=… >») est ôtée avant la conversion.
fn texte(m: &Message) -> String {
    let Some(mail_parser::PartType::Html(h)) = m.text_body.first().and_then(|i| m.part(*i)).map(|p| &p.body) else {
        return m.body_text(0).unwrap_or_default().into_owned();
    };
    let (bas, mut i, mut net) = (h.to_ascii_lowercase(), 0, String::with_capacity(h.len()));
    while let Some(d) = bas[i..].find("<style").map(|p| i + p) {
        net.push_str(&h[i..d]);
        i = bas[d..].find("</style>").map_or(h.len(), |p| d + p + 8);
    }
    net.push_str(&h[i..]);
    mail_parser::decoders::html::html_to_text(&net)
}

fn courrier(brut: &[u8], regle: &Regle, prendre: &dyn Fn(&str) -> Result<Vec<u8>, String>) -> Option<Courrier> {
    let m = MessageParser::default().parse(brut)?;
    let e = entete(&m);
    let mut pieces = pieces_jointes(&m);
    let mut rate = None;
    if pieces.is_empty() && !regle.lien.trim().is_empty() {
        let trouves: Vec<String> = m.html_bodies().filter_map(|p| p.text_contents()).flat_map(|h| liens(h, &regle.lien)).take(5).collect();
        for l in &trouves {
            match prendre(l) {
                // Le même PDF est souvent proposé par un bouton et par une image.
                Ok(c) if !pieces.iter().any(|(_, x)| *x == c) => pieces.push(("facture.pdf".into(), c)),
                Ok(_) => {}
                Err(x) => rate = Some(x),
            }
        }
        if !pieces.is_empty() {
            rate = None;
        }
    }
    Some(Courrier {
        cle: e.cle,
        regle: regle.cle.clone(),
        de: e.de,
        sujet: e.sujet,
        date: e.date,
        texte: texte(&m).chars().take(20000).collect(),
        pieces: pieces.into_iter().map(|(nom, c)| Piece { nom, contenu: B64.encode(c) }).collect(),
        rate,
    })
}

const IGNORES: [&str; 20] = [
    "corbeille", "trash", "deleted messages", "deleted items", "brouillons", "drafts", "envoyés", "envoy&aok-s", "envoyes", "sent", "sent items", "sent messages",
    "indésirables", "ind&aok-sirables", "indesirables", "junk", "spam", "quarantaine", "outbox", "pourriel",
];

type Session<T> = imap::Session<T>;

/// Dossiers à parcourir. Gmail réunit tout dans « Tous les messages », sans la corbeille ni les indésirables.
fn dossiers<T: Read + Write>(s: &mut Session<T>) -> Result<Vec<String>, String> {
    use imap_proto::NameAttribute as A;
    let noms = s.list(Some(""), Some("*")).map_err(|e| e.to_string())?;
    if let Some(t) = noms.iter().find(|n| n.attributes().contains(&A::All)) {
        return Ok(vec![t.name().to_string()]);
    }
    Ok(noms
        .iter()
        .filter(|n| !n.attributes().iter().any(|a| matches!(a, A::NoSelect | A::Trash | A::Junk | A::Sent | A::Drafts)))
        .map(|n| (n.name().to_string(), n.delimiter().map_or(n.name(), |d| n.name().rsplit(d).next().unwrap_or("")).to_lowercase()))
        .filter(|(_, dernier)| !IGNORES.contains(&dernier.as_str()))
        .map(|(nom, _)| nom)
        .collect())
}

const MOIS: [&str; 12] = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/// « 2026-01-31 » → « 31-Jan-2026 »
fn date_imap(d: &str) -> Result<String, String> {
    let p: Vec<usize> = d.split('-').filter_map(|x| x.parse().ok()).collect();
    match p[..] {
        [a, m @ 1..=12, j @ 1..=31] if (1990..2200).contains(&a) => Ok(format!("{j:02}-{}-{a}", MOIS[m - 1])),
        _ => Err("Date invalide".into()),
    }
}

fn relever<T: Read + Write>(s: &mut Session<T>, depuis: &str, regles: &[Regle], connus: &HashSet<String>, prendre: &dyn Fn(&str) -> Result<Vec<u8>, String>) -> Result<Releve, String> {
    let err = |e: imap::Error| e.to_string();
    let depuis = date_imap(depuis)?;
    let (mut out, mut vus) = (Releve::default(), connus.clone());
    for d in dossiers(s)? {
        // Un dossier qui ne s'ouvre pas n'arrête pas les autres.
        if s.examine(&d).is_err() {
            continue;
        }
        let mut uids: Vec<u32> = s.uid_search(format!("SINCE {depuis}")).map_err(err)?.into_iter().collect();
        uids.sort_unstable();
        let mut a_lire: BTreeMap<u32, &Regle> = BTreeMap::new();
        for lot in uids.chunks(200) {
            let lot = lot.iter().map(u32::to_string).collect::<Vec<_>>().join(",");
            let r = s.uid_fetch(lot, "(UID BODY.PEEK[HEADER.FIELDS (FROM SUBJECT DATE MESSAGE-ID)])").map_err(err)?;
            for f in r.iter() {
                let (Some(uid), Some(h)) = (f.uid, f.header()) else { continue };
                let Some(m) = MessageParser::default().parse_headers(h) else { continue };
                let e = entete(&m);
                if vus.contains(&e.cle) {
                    continue;
                }
                if let Some(r) = regle_de(regles, &e) {
                    vus.insert(e.cle);
                    a_lire.insert(uid, r);
                } else if ressemble(&e.sujet) {
                    vus.insert(e.cle);
                    out.inconnus.push(Inconnu { de: e.de, sujet: e.sujet, date: e.date });
                }
            }
        }
        for (uid, regle) in a_lire {
            if out.courriers.len() >= PAR_LOT {
                out.reste = true;
                return Ok(out);
            }
            let r = s.uid_fetch(uid.to_string(), "(UID BODY.PEEK[])").map_err(err)?;
            if let Some(c) = r.iter().find_map(|f| f.body()).and_then(|b| courrier(b, regle, prendre)) {
                out.courriers.push(c);
            }
        }
    }
    Ok(out)
}

const REFUS: &str = "REFUS";

fn ouvrir(boite: &str, adresse: &str, mot: &str) -> Result<Session<native_tls::TlsStream<TcpStream>>, String> {
    let hote = serveur(boite)?;
    let injoignable = |e: String| format!("Le serveur de la boîte mail ne répond pas ({e})");
    let adresses = (hote, 993).to_socket_addrs().map_err(|e| injoignable(e.to_string()))?;
    let mut tcp = Err("adresse introuvable".to_string());
    for a in adresses {
        tcp = TcpStream::connect_timeout(&a, Duration::from_secs(15)).map_err(|e| e.to_string());
        if tcp.is_ok() {
            break;
        }
    }
    let tcp = tcp.map_err(injoignable)?;
    let _ = tcp.set_read_timeout(Some(Duration::from_secs(60)));
    let _ = tcp.set_write_timeout(Some(Duration::from_secs(60)));
    let tls = native_tls::TlsConnector::new().map_err(|e| e.to_string())?.connect(hote, tcp).map_err(|e| injoignable(e.to_string()))?;
    let mut client = imap::Client::new(tls);
    client.read_greeting().map_err(|e| injoignable(e.to_string()))?;
    client.login(adresse, mot).map_err(|(e, _)| match e {
        imap::Error::No(_) | imap::Error::Bad(_) => REFUS.to_string(),
        e => injoignable(e.to_string()),
    })
}

fn casier(boite: &str, adresse: &str) -> Result<keyring::Entry, String> {
    serveur(boite)?;
    keyring::Entry::new(SERVICE, &format!("{boite}:{adresse}")).map_err(|e| e.to_string())
}

async fn a_part<R: Send + 'static>(f: impl FnOnce() -> Result<R, String> + Send + 'static) -> Result<R, String> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(|e| e.to_string())?
}

/// Essaie la connexion, puis garde le mot de passe dans le trousseau. Rend « REFUS » si la boîte n'en veut pas.
#[tauri::command]
pub async fn mail_connecter(boite: String, adresse: String, mot: String) -> Result<(), String> {
    a_part(move || {
        // Google affiche son mot de passe d'application par groupes de quatre lettres.
        let mot = if boite == "gmail" { mot.split_whitespace().collect() } else { mot };
        let _ = ouvrir(&boite, &adresse, &mot)?.logout();
        casier(&boite, &adresse)?.set_password(&mot).map_err(|e| format!("Le trousseau de cet ordinateur a refusé le mot de passe ({e})"))
    })
    .await
}

#[tauri::command]
pub async fn mail_oublier(boite: String, adresse: String) -> Result<(), String> {
    a_part(move || match casier(&boite, &adresse)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.to_string()),
    })
    .await
}

#[tauri::command]
pub async fn mail_relever(boite: String, adresse: String, depuis: String, regles: Vec<Regle>, connus: Vec<String>) -> Result<Releve, String> {
    a_part(move || {
        let mot = casier(&boite, &adresse)?.get_password().map_err(|e| match e {
            keyring::Error::NoEntry => REFUS.to_string(),
            e => format!("Le trousseau de cet ordinateur n'a pas donné le mot de passe ({e})"),
        })?;
        let mut s = ouvrir(&boite, &adresse, &mot)?;
        let r = relever(&mut s, &depuis, &regles, &connus.into_iter().collect(), &telecharger);
        let _ = s.logout();
        r
    })
    .await
}

// ---------- Envoi ----------

fn serveur_envoi(boite: &str) -> Result<&'static str, String> {
    match boite {
        "gmail" => Ok("smtp.gmail.com"),
        "orange" => Ok("smtp.orange.fr"),
        _ => Err("Boîte mail inconnue".into()),
    }
}

/// Le mail prêt à partir. copie_a_soi : Orange ne garde pas les mails envoyés d'ici, une copie cachée revient donc à l'expéditeur.
fn preparer(de: &str, a: &[String], cc: &[String], objet: &str, corps: &str, jointes: Vec<(String, Vec<u8>)>, copie_a_soi: bool) -> Result<lettre::Message, String> {
    use lettre::message::{header::ContentType, Attachment, Mailbox, MultiPart, SinglePart};
    let boite = |x: &str| x.parse::<Mailbox>().map_err(|_| format!("Adresse mal écrite : {x}"));
    if a.is_empty() {
        return Err("Il manque le destinataire".into());
    }
    let mut m = lettre::Message::builder().from(boite(de)?).subject(objet);
    for x in a {
        m = m.to(boite(x)?);
    }
    for x in cc {
        m = m.cc(boite(x)?);
    }
    if copie_a_soi {
        m = m.bcc(boite(de)?);
    }
    let texte = SinglePart::plain(corps.to_string());
    if jointes.is_empty() {
        return m.singlepart(texte).map_err(|e| e.to_string());
    }
    let tout = jointes.into_iter().fold(MultiPart::mixed().singlepart(texte), |p, (nom, contenu)| {
        let genre = if nom.to_lowercase().ends_with(".pdf") { "application/pdf" } else { "application/octet-stream" };
        p.singlepart(Attachment::new(nom).body(contenu, ContentType::parse(genre).expect("type connu")))
    });
    m.multipart(tout).map_err(|e| e.to_string())
}

fn lire_jointes(chemins: &[String]) -> Result<Vec<(String, Vec<u8>)>, String> {
    let mut total = 0;
    chemins
        .iter()
        .map(|c| {
            let p = Path::new(c);
            let nom = p.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
            if !super::extension_ouvrable(&nom) {
                return Err(format!("Ce type de fichier ne se joint pas : {nom}"));
            }
            super::attendre_icloud(p)?;
            let contenu = fs::read(p).map_err(|e| format!("La pièce « {nom} » ne se lit pas ({e})"))?;
            total += contenu.len() as u64;
            if total > TAILLE_MAX {
                return Err("Les pièces jointes dépassent 15 Mo".into());
            }
            Ok((nom, contenu))
        })
        .collect()
}

fn expedier(t: &lettre::SmtpTransport, m: &lettre::Message) -> Result<(), String> {
    use lettre::Transport;
    t.send(m).map(|_| ()).map_err(|e| match e.status().map(u16::from) {
        Some(530 | 534 | 535) => REFUS.to_string(),
        Some(_) => format!("Le mail n'est pas parti, la boîte l'a refusé ({e})"),
        // Sans réponse du serveur, on ne sait pas si le mail est parti.
        None => format!("La boîte n'a pas répondu ({e}). Avant de recommencer, vérifiez que le mail n'est pas déjà parti"),
    })
}

/// Envoie un mail depuis une boîte déjà connectée, avec le mot de passe du trousseau.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn mail_envoyer(boite: String, adresse: String, a: Vec<String>, cc: Vec<String>, objet: String, corps: String, jointes: Vec<String>) -> Result<(), String> {
    a_part(move || {
        let hote = serveur_envoi(&boite)?;
        let m = preparer(&adresse, &a, &cc, &objet, &corps, lire_jointes(&jointes)?, boite == "orange")?;
        let mot = casier(&boite, &adresse)?.get_password().map_err(|e| match e {
            keyring::Error::NoEntry => REFUS.to_string(),
            e => format!("Le trousseau de cet ordinateur n'a pas donné le mot de passe ({e})"),
        })?;
        let t = lettre::SmtpTransport::relay(hote)
            .map_err(|e| e.to_string())?
            .credentials(lettre::transport::smtp::authentication::Credentials::new(adresse, mot))
            .timeout(Some(Duration::from_secs(60)))
            .build();
        expedier(&t, &m)
    })
    .await
}

/// Range un PDF venu d'un mail dans « Factures ». Ne remplace jamais un fichier.
#[tauri::command]
pub async fn mail_ranger(racine: String, vers: String, contenu: String) -> Result<(), String> {
    a_part(move || ranger(Path::new(&racine), &vers, &B64.decode(contenu).map_err(|e| e.to_string())?)).await
}

fn ranger(racine: &Path, vers: &str, contenu: &[u8]) -> Result<(), String> {
    if !pdf(contenu) {
        return Err("Ce n'est pas un PDF".into());
    }
    let p = super::dessous(&super::dossier_factures(racine)?, vers)?;
    fs::create_dir_all(p.parent().ok_or("Dossier invalide")?).map_err(|e| e.to_string())?;
    let mut f = fs::OpenOptions::new().write(true).create_new(true).open(&p).map_err(|_| format!("Existe déjà : {vers}"))?;
    if let Err(e) = f.write_all(contenu).and_then(|_| f.sync_all()) {
        drop(f);
        let _ = fs::remove_file(&p);
        return Err(e.to_string());
    }
    Ok(())
}

/// Règles préparées pour vous, posées dans le dossier de partage d'iCloud. Rend « null » s'il n'y en a pas.
#[tauri::command]
pub async fn mail_regles(racine: String) -> Result<String, String> {
    let lu = super::dossier_partage(Path::new(&racine)).and_then(|d| fs::read_to_string(d.join("regles-mail.json")).ok());
    Ok(lu.unwrap_or_else(|| "null".into()))
}

/// Ouvre un site de vos règles, ou la page de Google où se crée un mot de passe d'application.
#[tauri::command]
pub fn ouvrir_site(adresse: String) -> Result<(), String> {
    let u = ureq::http::Uri::try_from(&adresse).map_err(|_| "Adresse invalide")?;
    if u.scheme_str() != Some("https") || u.host().is_none() {
        return Err("Seules les adresses en https s'ouvrent".into());
    }
    tauri_plugin_opener::open_url(adresse, None::<&str>).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{BufRead, BufReader};

    const DOC: &str = "%PDF-1.4 essai";

    fn regle(cle: &str, de: &str, sujet: &str, lien: &str) -> Regle {
        Regle { cle: cle.into(), de: de.into(), sujet: sujet.into(), lien: lien.into() }
    }
    fn mail(id: &str, de: &str, sujet: &str, corps: &str) -> String {
        format!("Message-ID: <{id}>\r\nFrom: Essai <{de}>\r\nSubject: {sujet}\r\nDate: Mon, 02 Mar 2026 23:30:00 +0100\r\n{corps}")
    }
    fn avec_pdf() -> String {
        format!("MIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary=x\r\n\r\n--x\r\nContent-Type: text/plain\r\n\r\nBonjour\r\n--x\r\nContent-Type: application/octet-stream; name=\"F 12.pdf\"\r\nContent-Disposition: attachment; filename=\"F 12.pdf\"\r\nContent-Transfer-Encoding: base64\r\n\r\n{}\r\n--x--\r\n", B64.encode(DOC))
    }

    #[test]
    fn mise_en_forme_otee_du_texte() {
        let r = Regle { cle: "r".into(), ..Default::default() };
        let brut = b"From: a@boutique.test\r\nSubject: Recu\r\nMessage-ID: <s@t>\r\nContent-Type: text/html; charset=utf-8\r\n\r\n<html><head><STYLE type=\"text/css\">p { color: red }</STYLE></head><body><style media=\"all\">a { top: 0 }</style><p>Total 12,00</p></body></html>";
        let t = courrier(brut, &r, &|_| Err("non".into())).unwrap().texte;
        assert!(t.contains("Total 12,00") && !t.contains("color") && !t.contains("top"), "{t}");
    }

    #[test]
    fn liens_du_bon_site_seulement() {
        assert!(lien_permis("https://doc.exemple.fr/f?x=<ID>1</ID>", "exemple.fr"));
        for non in ["http://exemple.fr/f", "https://mauvaisexemple.fr/f", "https://exemple.fr.autre.com/f", "https://exemple.fr@autre.com/f", "https://x@exemple.fr/f", "pas un lien"] {
            assert!(!lien_permis(non, "exemple.fr"), "{non}");
        }
        assert!(!lien_permis("https://exemple.fr/", ""));
        let html = "<a HREF = 'https://autre.com/a'>é</a><a href=\"https://exemple.fr/f?a=1&amp;b=&lt;ID&gt;\">x</a><a href=\"https://exemple.fr/f?a=1&amp;b=&lt;ID&gt;\">y</a>";
        assert_eq!(liens(html, "exemple.fr"), ["https://exemple.fr/f?a=1&b=<ID>"]);
        assert_eq!(propre("https://exemple.fr/f?b=<I D>%20#x"), "https://exemple.fr/f?b=%3CI%20D%3E%20");
    }

    #[test]
    fn contenu_d_un_mail() {
        let non = |_: &str| -> Result<Vec<u8>, String> { panic!("aucun lien à suivre") };
        let c = courrier(mail("a", "facture@eau.test", "=?utf-8?q?Votre_re=C3=A7u?=", &avec_pdf()).as_bytes(), &regle("r", "eau.test", "", "eau.test"), &non).unwrap();
        assert_eq!((c.cle.as_str(), c.de.as_str(), c.sujet.as_str(), c.date.as_str()), ("a", "facture@eau.test", "Votre reçu", "2026-03-02"));
        assert_eq!((c.pieces[0].nom.as_str(), c.pieces[0].contenu.as_str()), ("F 12.pdf", B64.encode(DOC).as_str()));
        let html = mail("b", "x@auto.test", "Facture", "Content-Type: text/html\r\n\r\n<p>Voici</p><a href=\"https://pdf.test/1\">A</a><a href=\"https://pdf.test/2\">B</a>");
        let r = regle("r", "auto.test", "", "pdf.test");
        let c = courrier(html.as_bytes(), &r, &|_| Ok(DOC.into())).unwrap();
        assert_eq!((c.pieces.len(), c.rate), (1, None));
        let c = courrier(html.as_bytes(), &r, &|_| Err("expiré".into())).unwrap();
        assert_eq!((c.pieces.len(), c.rate.as_deref()), (0, Some("expiré")));
        assert!(c.texte.contains("Voici"));
    }

    #[test]
    fn rangement_sans_remplacer() {
        let t = tempfile::tempdir().unwrap();
        fs::create_dir_all(t.path().join("Factures")).unwrap();
        ranger(t.path(), "Pro/2026/Eau/a.pdf", DOC.as_bytes()).unwrap();
        assert!(ranger(t.path(), "Pro/2026/Eau/a.pdf", b"%PDF-autre").is_err());
        assert_eq!(fs::read_to_string(t.path().join("Factures/Pro/2026/Eau/a.pdf")).unwrap(), DOC);
        assert!(ranger(t.path(), "../x.pdf", DOC.as_bytes()).is_err());
        assert!(ranger(t.path(), "Pro/b.pdf", b"<html>").is_err() && !t.path().join("Factures/Pro/b.pdf").exists());
    }

    /// Une petite boîte mail : rend ce qu'on lui demande et note chaque commande reçue.
    fn boite(flux: TcpStream, dossiers: &'static str, mails: Vec<String>) -> Vec<String> {
        let (mut lu, mut ecrit, mut recu) = (BufReader::new(flux.try_clone().unwrap()), flux, vec![]);
        ecrit.write_all(b"* OK pret\r\n").unwrap();
        loop {
            let mut l = String::new();
            if lu.read_line(&mut l).unwrap() == 0 {
                return recu;
            }
            let (tag, cmd) = l.trim().split_once(' ').unwrap();
            let mut r = String::new();
            if cmd.starts_with("LIST") {
                r = dossiers.into();
            } else if cmd.starts_with("UID SEARCH") {
                r = format!("* SEARCH {}\r\n", (1..=mails.len()).map(|n| n.to_string()).collect::<Vec<_>>().join(" "));
            } else if let Some(x) = cmd.strip_prefix("UID FETCH ") {
                let (ids, quoi) = x.split_once(' ').unwrap();
                for id in ids.split(',').map(|n| n.parse::<usize>().unwrap()) {
                    let m = &mails[id - 1];
                    let (nom, c) = if quoi.contains("HEADER") { ("BODY[HEADER.FIELDS (FROM SUBJECT DATE MESSAGE-ID)]", m.split("\r\n").take(4).map(|l| format!("{l}\r\n")).collect::<String>() + "\r\n") } else { ("BODY[]", m.clone()) };
                    r += &format!("* {id} FETCH (UID {id} {nom} {{{}}}\r\n{c})\r\n", c.len());
                }
            }
            recu.push(cmd.to_string());
            ecrit.write_all(format!("{r}{tag} OK fait\r\n").as_bytes()).unwrap();
        }
    }

    #[test]
    fn mail_prepare_avec_piece_et_copie_cachee() {
        let a = vec!["a@exemple.fr".to_string()];
        let m = preparer("moi@exemple.fr", &a, &["b@exemple.fr".into()], "Été", "Bonjour,\nà bientôt", vec![("reçu.pdf".into(), b"%PDF-1".to_vec())], true).unwrap();
        assert_eq!(m.envelope().to().iter().map(|x| x.to_string()).collect::<Vec<_>>(), ["a@exemple.fr", "b@exemple.fr", "moi@exemple.fr"]);
        let brut = m.formatted();
        let lu = MessageParser::default().parse(&brut).unwrap();
        assert_eq!((lu.subject().unwrap(), lu.body_text(0).unwrap().replace("\r\n", "\n").trim()), ("Été", "Bonjour,\nà bientôt"));
        assert_eq!(lu.attachments().next().unwrap().attachment_name(), Some("reçu.pdf"));
        assert!(!String::from_utf8_lossy(&brut).contains("Bcc"));
        assert!(preparer("moi@exemple.fr", &["pas une adresse".into()], &[], "x", "y", vec![], false).is_err());
        assert!(preparer("moi@exemple.fr", &[], &[], "x", "y", vec![], false).is_err());
    }

    /// Faux serveur d'envoi : rend les lignes reçues. `reponse` : ce qu'il dit une fois le mail transmis.
    fn faux_envoi(reponse: &'static str) -> (Result<(), String>, Vec<String>) {
        use std::io::{BufRead, BufReader};
        let ecoute = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = ecoute.local_addr().unwrap().port();
        let serveur = std::thread::spawn(move || {
            let mut flux = ecoute.accept().unwrap().0;
            let mut lu = vec![];
            flux.write_all(b"220 essai\r\n").unwrap();
            let mut donnees = false;
            for l in BufReader::new(flux.try_clone().unwrap()).lines().map_while(Result::ok) {
                let r = if donnees && l != "." {
                    ""
                } else if l == "." {
                    donnees = false;
                    reponse
                } else if l == "DATA" {
                    donnees = true;
                    "354 oui\r\n"
                } else {
                    "250 oui\r\n"
                };
                lu.push(l);
                if flux.write_all(r.as_bytes()).is_err() {
                    break;
                }
            }
            lu
        });
        let m = preparer("moi@exemple.fr", &["a@exemple.fr".into()], &[], "x", "y", vec![], true).unwrap();
        let t = lettre::SmtpTransport::builder_dangerous("127.0.0.1").port(port).timeout(Some(Duration::from_secs(5))).build();
        let r = expedier(&t, &m);
        drop(t);
        (r, serveur.join().unwrap())
    }

    #[test]
    fn envoi_au_serveur() {
        let (r, lu) = faux_envoi("250 parti\r\n");
        r.unwrap();
        assert_eq!(lu.iter().filter(|l| l.starts_with("RCPT TO:")).count(), 2);
        assert_eq!(faux_envoi("535 non\r\n").0.unwrap_err(), REFUS);
        assert!(faux_envoi("550 non\r\n").0.unwrap_err().contains("refusé"));
    }

    #[test]
    fn releve_de_la_boite_sans_rien_changer() {
        let ecoute = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = ecoute.local_addr().unwrap().port();
        let mut mails = vec![
            mail("connu", "facture@eau.test", "Facture", &avec_pdf()),
            mail("neuf", "facture@eau.test", "Votre facture", &avec_pdf()),
            mail("pub", "promo@eau.test", "Nos offres", "\r\nx"),
            mail("autre", "compta@inconnu.test", "Votre facture de mars", "\r\nx"),
        ];
        mails.extend((0..PAR_LOT).map(|n| mail(&format!("s{n}"), "facture@eau.test", "Facture", &avec_pdf())));
        let dossiers = "* LIST (\\HasNoChildren) \"/\" \"INBOX\"\r\n* LIST (\\HasNoChildren \\Trash) \"/\" \"Poubelle\"\r\n* LIST (\\HasNoChildren) \"/\" \"INBOX/Spam\"\r\n* LIST (\\Noselect) \"/\" \"Groupe\"\r\n";
        let serveur = std::thread::spawn(move || boite(ecoute.accept().unwrap().0, dossiers, mails));
        let mut c = imap::Client::new(TcpStream::connect(("127.0.0.1", port)).unwrap());
        c.read_greeting().unwrap();
        let mut s = c.login("moi", "secret \"x\"").map_err(|e| e.0).unwrap();
        let r = relever(&mut s, "2026-03-01", &[regle("eau", "facture@EAU.test", "facture", "")], &["connu".to_string()].into(), &|_| Err(String::new())).unwrap();
        s.logout().unwrap();
        drop(s);
        assert_eq!(r.courriers[0].cle, "neuf");
        assert!(r.courriers.len() == PAR_LOT && r.reste);
        assert_eq!(r.inconnus.iter().map(|i| i.de.as_str()).collect::<Vec<_>>(), ["compta@inconnu.test"]);
        let recu = serveur.join().unwrap();
        assert!(recu.iter().filter(|c| c.starts_with("EXAMINE")).eq(["EXAMINE \"INBOX\""].iter()));
        assert!(recu.iter().any(|c| c.contains("SINCE 01-Mar-2026")));
        // Aucune commande ne change quoi que ce soit dans la boîte.
        assert!(recu.iter().all(|c| ["LOGIN", "LIST", "EXAMINE", "UID SEARCH", "LOGOUT"].iter().any(|p| c.starts_with(p)) || (c.starts_with("UID FETCH") && c.contains("BODY.PEEK["))));
    }

    #[test]
    fn gmail_tous_les_messages() {
        let ecoute = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = ecoute.local_addr().unwrap().port();
        let noms = "* LIST (\\HasNoChildren) \"/\" \"INBOX\"\r\n* LIST (\\All \\HasNoChildren) \"/\" \"[Gmail]/Tous les messages\"\r\n* LIST (\\HasNoChildren \\Junk) \"/\" \"[Gmail]/Spam\"\r\n";
        let serveur = std::thread::spawn(move || boite(ecoute.accept().unwrap().0, noms, vec![]));
        let mut c = imap::Client::new(TcpStream::connect(("127.0.0.1", port)).unwrap());
        c.read_greeting().unwrap();
        let mut s = c.login("moi", "x").map_err(|e| e.0).unwrap();
        assert_eq!(dossiers(&mut s).unwrap(), ["[Gmail]/Tous les messages"]);
        s.logout().unwrap();
        drop(s);
        serveur.join().unwrap();
    }
}
