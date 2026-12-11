# DuoSync 3.0.3 — récupération de la navigation Desktop

Correctif ciblé sur la v3.0.2. Aucun changement de protocole de salle, de traitement audio ou de thème. Les profils persistants, l'identité de la salle et le workflow Castlabs/Monterey restent les mêmes.

## Diagnostic

`ERR_FAILED (-2)` est générique. Il peut notamment résulter d'une navigation annulée par un gestionnaire `beforeunload`. Le code 3.0.2 ne gérait ni ce cas ni la récupération du document après échec. La cause exacte sur les deux appareils n'est pas confirmée.

- Les deux formes d'événements Electron pour les redirections HTTPS sont traitées, avec les restrictions d'origine de la salle conservées.
- Les adresses d'accueil YouTube et Crunchyroll utilisent directement leur hôte `www`.
- Une navigation vidéo explicitement demandée peut quitter un document qui oppose un veto `beforeunload` (uniquement la vue vidéo, pas la salle).
- En cas d'échec -2/-3 ou de délai dépassé, réinitialisation du document vidéo et nouvelle tentative unique. Pas d'effacement de cookies, de stockage, de salle ou de profil.
- Une requête plus récente invalide les anciennes tentatives. La navigation manuelle ne bloque plus le traitement d'une invitation pendant le chargement du site.
- Diagnostics avancés : `desktopPlaybackActive`, `nativeNavigation` (phase, hôte, code, date). Aucune URL privée ni aucun jeton dans ces champs.

## Installer

1. Extraire cette archive à la racine du dépôt DuoSync-Desktop v3.0.2 et accepter les remplacements.
2. TESTER.bat (112 tests Node dans la base reconstituée).
3. Commit to main, Push origin. Lancer un nouveau Run workflow dans desktop-release.yml, pas Re-run.
4. Attendre la publication de la v3.0.3 et vérifier les trois fichiers de distribution.
5. INSTALLER.bat option 2, puis VERIFIER_DEPLOIEMENT.bat (3.0.3 / 2026-12-11-web5).
6. Fermer puis remplacer les anciennes applications. Ne pas supprimer les données utilisateur.

## Vérification

Tests locaux : 112 tests Node, incluant la politique de redirection, la récupération d'un ERR_FAILED simulé, l'annulation d'une ancienne tentative et l'invitation YouTube après récupération. Le test Electron natif du workflow comporte aussi un scénario de redirection HTTPS et de changement de site dans une vue réelle avec des réponses de test locales. Ce test n'a pas été exécuté ici. Les sites authentifiés et les appareils réels n'ont pas été vérifiés.
