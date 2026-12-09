# DuoSync Desktop 3.0.0

Votre cinéma, à deux. Application Windows et macOS, lecteur intégré, salon privé mémorisé.

## Utilisation quotidienne

À l'ouverture, le salon apparaît sans restaurer automatiquement le dernier épisode. La salle et les connexions aux services vidéo restent mémorisées. Seule la déconnexion volontaire oublie la salle sur cet appareil.

- **Regarder ensemble** : choisissez Crunchyroll, YouTube, Vimeo ou Autre. La barre d'adresse unique accepte une URL HTTPS ou une recherche. Les liens directs reconnus (YouTube, épisode Crunchyroll, Vimeo, fichier vidéo) sont partagés directement. Pour un site quelconque, naviguez jusqu'à l'épisode puis cliquez sur **Regarder ensemble**. Votre partenaire, s'il est dans le salon, reçoit la nouvelle sélection automatiquement. Si elle regarde seule, elle ne sera pas interrompue.
- **Regarder seul** : navigation indépendante dans le même profil vidéo, sans quitter le salon. Vous pouvez revenir à Ensemble et partager la vidéo en cours.
- **S'appeler** / **Micro** : active ou coupe le microphone. La discussion (💬) est fermée par défaut, et peut être ouverte en un clic.
- Le logo **duosync.** ramène au salon. Le plein écran se quitte avec Échap ou F11. Ctrl+L (Windows) / Cmd+L (Mac) sélectionne la barre d'adresse.
- **Paramètres > Notre salle** : copie de l'invitation et déconnexion explicite. Aucun code créateur pour rejoindre ou retrouver une salle existante. Le code est requis uniquement pour créer une nouvelle salle, côté serveur.
- **Paramètres > Audio** : réglage du micro, volume reçu, atténuation, test d'enregistrement local (3 secondes), réécoute et choix des périphériques selon les capacités du système. La voix de test ne part pas vers le partenaire ni le serveur. Le changement de microphone pendant un appel nécessite de couper et réactiver le micro.
- **Paramètres > Vidéo et synchronisation** : type de lecteur exceptionnel pour le prochain partage. Détection automatique par défaut. La qualité YouTube reste accessible via la roue dentée de YouTube lorsque disponible. Les flux HLS/DASH conservent leur sélecteur de qualité lorsqu'il est proposé.
- **Paramètres > Avancé > Activer le mode développeur** : informations techniques et export de diagnostic. Désactivé au démarrage et lorsqu'on quitte les réglages avancés. L'export ne doit pas contenir d'invitation, de cookies ou de jetons d'authentification.

## Mise à jour d'une installation existante (2.1.x)

1. Sauvegarder les modifications locales éventuelles. Décompresser le ZIP cumulatif à la racine du dépôt local (`DuoSync-Desktop`), en autorisant le remplacement des fichiers. Les fichiers `wrangler.jsonc`, `public/downloads.json`, les secrets, les clés TURN et la configuration Git ne sont pas inclus dans le ZIP.
2. Exécuter `TESTER.bat` (tests Node). Commit puis Push origin dans GitHub Desktop.
3. Lancer **Run workflow** dans Actions > DuoSync Desktop - Compiler et publier. Ne pas relancer une ancienne exécution. Le workflow conserve les trois architectures et la vérification Monterey, et exécute un smoke test Electron natif sur Windows et Mac Intel.
4. Après publication des trois exécutables v3.0.0, déployer le site avec `INSTALLER.bat`, option 2. Si la page de téléchargement n'est pas configurée, utiliser d'abord `CONFIGURER_TELECHARGEMENTS.bat` avec `israeltankam/DuoSync-Desktop`. `VERIFIER_DEPLOIEMENT.bat` permet de vérifier `/api/health` (version 3.0.0, révision 2026-12-09-ui3).
5. Fermer complètement les deux anciennes applications (Cmd+Q sur Mac), télécharger et remplacer les exécutables. Ne pas effacer les dossiers de profil Electron ni désinstaller en supprimant les données. Le Mac Monterey Intel utilise le ZIP x64. Les liens permanents sont :
   - Windows : https://github.com/israeltankam/DuoSync-Desktop/releases/latest/download/DuoSync-Windows-x64.exe
   - macOS Intel : https://github.com/israeltankam/DuoSync-Desktop/releases/latest/download/DuoSync-macOS-x64.zip
   - macOS Apple Silicon : https://github.com/israeltankam/DuoSync-Desktop/releases/latest/download/DuoSync-macOS-arm64.zip

Si vous voulez éviter toute confusion, vérifier que les deux appareils affichent bien 3.0.0 dans Paramètres > À propos, et que Cloudflare répond 3.0.0. Ne pas utiliser les liens figés de versions anciennes.

## Fichiers

`desktop/` (application Electron et contrôleur), `public/` (site, lecteur, voix et chat), `src/` (Worker et salle), `tests/` (tests et médias de test), `scripts/`, `docs/`, `.github/`, `package.json`, `package-lock.json`, `wrangler.jsonc`, `LICENSE` : conserver. Les fichiers `.bat` de gestion restent à la racine. `RANGER_ANCIENS_FICHIERS.bat` déplace uniquement les notes historiques et résultats de validation connus vers une archive située à côté du dépôt, après confirmation. Il ne supprime pas les fichiers de compilation ni les données privées.

## Limites

Les tests automatisés locaux ne certifient pas un épisode Crunchyroll authentifié, la qualité réellement proposée par YouTube, les lecteurs arbitraires, un appel entre deux ordinateurs ou le démarrage de l'exécutable sur Monterey. La synchronisation native conserve le contrôleur 2.1.3 et ses tests. Le serveur conserve la règle de deux lecteurs prêts avant lecture commune. Le nouveau parcours ajoute un identifiant de sélection pour distinguer une nouvelle vidéo d'un ancien épisode. Le test Electron de GitHub doit réussir avant la publication; l'exécution ARM64 demeure non testée sur le runner Intel. Le site web hors Desktop garde son interface héritée. Voir `QUALITE_ET_LIMITES.md`.
