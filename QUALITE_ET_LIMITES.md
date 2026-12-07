# Validation DuoSync 2.0.0

- Base : ZIP complet v1.9.0 et correctif v1.9.1 réellement ouverts et combinés.
- Vérification `npm run check` : syntaxe et 53 tests Node, dont six nouveaux tests du contrôleur Desktop et des téléchargements. Le serveur réel est testé avec des sockets simulées. Les anciens tests spécifiques à l'ancien mécanisme de navigation ont été retirés, pas comptés comme réussis.
- Test Chromium `tests/browser-desktop-200.cjs` : tentative de navigation locale bloquée (`ERR_BLOCKED_BY_ADMINISTRATOR`), puis tentative avec une vidéo isolée interrompue (code de sortie 9). Aucun succès de bout en bout n'est revendiqué pour Desktop. Le script de test est inclus pour exécution sur un ordinateur compatible.
- Compilation Electron Windows et macOS : non exécutée ici. Le workflow GitHub Actions est fourni ; la présence des trois fichiers et leurs noms sont contrôlés, mais la chaîne de compilation doit être exécutée sur GitHub.
- Crunchyroll, Vidmoly, DRM, connexion persistante réelle, appel à deux sur Windows/Mac : non validés. Google Chrome peut refuser l'autoplay, demander une connexion ou rendre le contrôle d'un lecteur indisponible. Aucun contournement de DRM, cookies, identifiants ou politique de connexion n'est réalisé. Le profil local reste distinct du Chrome/Opera habituel.
- Sur les lecteurs externes, qualité et plein écran natifs ; chat et voix dans l'onglet de salle séparé. Le mode duo exige deux connexions ; le mode solo ne contacte pas la salle et conserve l'onglet vidéo local.
- Les binaires gratuits ne sont pas notarifiés par Apple ni signés par un éditeur Windows reconnu. Ne jamais désactiver globalement Gatekeeper ou SmartScreen ; vérifier provenance et intégrité.
- La page de téléchargement devient active après configuration de la release ; aucune publication sur un compte distant n'a été effectuée. Les runners standard GitHub sur dépôt public permettent une compilation gratuite, sous réserve des conditions du service.
