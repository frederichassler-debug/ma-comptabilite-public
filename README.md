# Ma Comptabilité

Programme de bureau pour Mac et PC. Cette première étape couvre les trois comptes pro : import des relevés, lecture des factures, rapprochement et liste « À faire ».

## Ce qu'il fait

- **Relevés** : lit les PDF, CSV et OFX du dossier `Banques`. Un PDF n'est importé que si solde de départ + opérations = solde de fin. Un débit de carte différé est remplacé par ses achats quand leur total est exact. Une ligne déjà connue n'est pas comptée deux fois.
- **Factures** : lit les PDF de `Factures/Pro`, y compris les scans (lecture sur l'ordinateur, sans Internet).
- **Statuts** : Justifié, À vérifier, Sans justificatif, Ticket perdu, Pas de facture attendue.
- **Montants différents** : la pièce et la banque sont montrées côte à côte (pourboire probable, montant mal lu) et rien n'est validé sans vous. Un ticket de carte sans aucun paiement passe dans « Tickets à contrôler ».
- **Cartes bleues** : lit les quatre derniers chiffres sur les tickets, trouve le compte débité d'après les paiements déjà rattachés et les montre dans l'onglet Pro. Une carte inconnue ne demande qu'une réponse (compte pro, perso, ne pas suivre). Un ticket scanné deux fois n'est plus réclamé ; un ticket dont on ne se souvient pas peut être mis de côté. Règles dans `src/coeur/cartes.js`.
- **Rappels de relevés** : 5 jours après la fin de période, puis selon le retard constaté.

- **Activité** : nombre de recettes et total facturé chaque soir, payé remis à jour chaque mois (à encaisser, puis impayé), comparaison avec le même mois de l'année d'avant, absences, prévision, primes de la Sécurité sociale estimées puis reçues. Des totaux seulement, jamais un nom de patient. Pas encore fait : lire les absences dans Google Agenda, comparer avec les relevés bancaires.
- **Impôts, simulation de la 2035** : range chaque opération pro dans une ligne du formulaire (une réponse vaut pour le même nom), estime l'année entière, applique les déductions du secteur 1 et les amortissements, compare avec les anciennes 2035 lues en PDF. Une estimation, pas une déclaration. Règles dans `src/coeur/fiscal.js`, à revoir à chaque nouveau formulaire.

- **Procédures** : un dossier par litige, avec ses tâches à cocher, ses dates, ses montants, ses pièces, la marche à suivre et les personnes concernées, rangées par société et par service. Un mail préparé part de votre boîte déjà connectée, seulement après votre clic et une confirmation ; il ne part pas s’il reste un passage entre crochets. Une tâche ou une date de la semaine apparaît dans « À faire ». Les pièces restent à leur place ; celles d’iCloud Drive s’ouvrent depuis chaque ordinateur. Règles dans `src/coeur/procedures.js`.

- **Mails** (Pro › Mails) : lit une boîte Gmail, et si besoin une boîte Orange ou Wanadoo, puis range dans `Factures/Pro/année/fournisseur` les factures jointes ou en lien direct. Un reçu sans pièce jointe peut devenir un PDF. Une facture à prendre sur un espace client devient un rappel dans « À faire ». Un lien en panne est réessayé plusieurs fois par jour, avec un rappel au bout d'une semaine ; une boîte muette depuis trois jours est signalée. Une facture déjà dans le dossier n'est pas copiée, aucun fichier n'est remplacé, aucun mail reçu n'est modifié ni effacé. Chaque ordinateur où la boîte est connectée la relève ; il attend d'abord les réponses des autres, pour ne pas prendre deux fois le même mail. Les règles (expéditeur, sujet, fournisseur) se créent à l'écran, ou sont reprises une fois de `MaCompta-partage/regles-mail.json`. Aucune n'est dans ce dépôt.

- **Impression** (Pro › Impression) : imprime les nouvelles factures pro pour le classeur, par fournisseur puis par date, une seule fois chacune. Nombre de pages et recto verso réglables par fournisseur ; en recto verso, chaque facture commence sur une nouvelle feuille. Une facture n'est notée « imprimée » qu'après votre réponse, et cette note est partagée entre les ordinateurs. Rappel mensuel, réimpression d'un mois ou d'une facture. Sur un PC qui a l'ancien outil `ImpressionFactures`, sa liste et ses réglages sont repris, sans y toucher.
- **PDF téléchargés** (Pro › Mails) : vous choisissez les fichiers, le programme propose fournisseur et date, puis les copie dans `Factures/Pro/année/fournisseur`. Une pièce déjà présente est reconnue ; le fichier téléchargé n'est pas touché.
- **Sauvegarde** (Pro › Classement) : copie `Factures` dans `Sauvegarde Factures` sur le disque choisi. Seuls les fichiers nouveaux ou plus récents sont copiés, chaque copie est relue, rien n'est effacé sur le disque.

- **Liseuse** : la Liseuse de factures elle-même, dans le programme (cœurs, collections, post-it, notes, « À traiter », impression de pages choisies). Les repères sont ceux du dossier `Liseuse de factures` d'iCloud Drive, communs avec la Liseuse seule. Ils suivent une facture renommée ou changée de dossier par le programme, et le bac « À traiter » apparaît dans « À faire ».

Le dossier `Banques` est seulement lu. Dans `Factures`, le classement renomme ou copie des fichiers, seulement après votre accord ou, si vous l'avez activé, tout seul pour les pièces sûres. L'original est d'abord mis de côté dans `Originaux à vérifier`, à côté de `Factures`, et chaque classement peut être annulé tant que ses originaux n'ont pas été effacés. Les données ne vont nulle part ailleurs que sur vos ordinateurs et dans votre iCloud Drive. Les mails sont lus directement auprès de la boîte ; son mot de passe reste dans le trousseau du Mac ou le gestionnaire d'identification de Windows, jamais dans un fichier. Le journal garde l'expéditeur de chaque règle, la date et le sujet des mails de factures.

## Données du programme

Un journal (`journal-*.jsonl`), où l'on ajoute sans jamais effacer, dans le dossier de données local du système :
`%LOCALAPPDATA%\app.macomptabilite` sur PC, `~/Library/Application Support/app.macomptabilite` sur Mac.
`lecture.json` est un aide-mémoire qui se refait tout seul.

Partage entre PC et Mac : si le dossier Comptabilité est dans iCloud Drive, chaque journal est aussi copié dans `iCloud Drive/MaCompta-partage`. Chaque ordinateur n'écrit que le sien et lit les autres ; une copie n'est remplacée que par une version qui la prolonge. Le chemin du dossier Comptabilité ne se partage pas.

Pas encore fait : mot de passe et chiffrement, sauvegarde automatique, sauvegarde des réponses sur disque.

## Pour les développeurs

```bash
npm install
npm test                  # règles de lecture et de rapprochement
npm run exemple           # dossier « exemple » de données inventées (demande Playwright)
npm run dev               # interface dans un navigateur, sur ce dossier
npm run test:interface    # essai complet, avec npm run dev lancé
node scripts/essai-activite.mjs   # onglet Activité, avec npm run dev lancé
node scripts/essai-impots.mjs     # onglet Impôts, avec npm run dev lancé
node scripts/essai-procedures.mjs # onglet Procédures, avec npm run dev lancé
node scripts/essai-mails.mjs      # Pro › Mails, avec npm run dev lancé (refaire l'exemple avant)
node scripts/essai-impression.mjs # Pro › Impression, avec npm run dev lancé (refaire l'exemple avant)
node scripts/essai-cartes.mjs     # Cartes bleues, avec npm run dev lancé (refaire l'exemple avant et après)
npx tauri dev             # vraie application
cd src-tauri && cargo test
```

- `src/coeur/` : règles pures, sans écran ni fichier. `src/moteur.js` : parcours des dossiers et journal. `src/main.js` : écrans.
- `src-tauri/` : accès au système, en Rust.
- `liseuse/`, `liseuse.html` et `src-tauri/src/liseuse.rs` : copie de la Liseuse, **jamais modifiée à la main**. Une amélioration de la Liseuse se fait dans son dépôt. `pont/` et `src/liseuse.js` font le lien.

### Reprendre une nouvelle version de la Liseuse

Automatique : quatre fois par jour, `.github/workflows/reprendre-liseuse.yml` regarde la branche `main` de [la Liseuse](https://github.com/frederichassler-debug/liseuse-de-factures). Si elle a changé, il la reprend, lance les essais, puis enregistre le résultat dans `main`. Si un essai échoue, rien n'est enregistré et l'exécution apparaît en rouge dans l'onglet Actions. Pour ne pas attendre : Actions › Reprendre la Liseuse › Run workflow. Les installateurs restent à lancer ensuite.

À la main :

```bash
git clone https://github.com/frederichassler-debug/liseuse-de-factures ../liseuse   # ou « git -C ../liseuse fetch origin » si le clone existe
node scripts/reprendre-liseuse.mjs ../liseuse
npm test                 # dit ce qui manque si la Liseuse demande une chose nouvelle au système
npm run test:interface
```

Le script note la version reprise dans `liseuse/origine.json`.

- **Jamais de vrai relevé ni de vraie facture dans ce dépôt**, même pour un essai : ni montant, ni date, ni nom de fichier recopié d'un vrai document.
