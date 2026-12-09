# DuoSync 3.0.2 — Invitation de visionnage et traitement audio

## Installer
1. Fermer DuoSync Desktop. Extraire cette archive à la racine du dépôt DuoSync-Desktop et accepter les remplacements.
2. Lancer TESTER.bat (105 tests Node attendus). Commit et Push, puis nouvelle exécution Run workflow de desktop-release.yml. Attendre la publication des trois fichiers v3.0.2. Ne pas relancer un ancien run.
3. Lancer INSTALLER.bat, option 2, puis VERIFIER_DEPLOIEMENT.bat : version 3.0.2, révision 2026-12-09-web4.
4. Installer la dernière version sur les deux appareils (Windows, macOS Intel ou macOS Apple Silicon selon la machine), depuis les liens permanents /releases/latest/download/. Ne pas effacer les données utilisateur, ne pas recréer le salon.

## Utiliser
- Choisir une plateforme, puis une vidéo. Pendant la navigation libre, une fois le partenaire connecté, cliquer sur Regarder ensemble (le bouton Ensemble prend ce libellé lorsqu'une vidéo est partageable).
- Le partenaire reçoit un bandeau temporaire, indépendamment de son écran, avec Rejoindre / Plus tard. L'initiateur peut annuler. L'invitation expire au bout de 2 minutes. Après acceptation, les lecteurs ouvrent la source commune et attendent deux confirmations avant de lancer la lecture. YouTube conserve son lecteur intégré et ses réglages de qualité ; les lecteurs externes utilisent le contrôleur natif existant.
- Solo ne déconnecte pas du salon. L'interface et les réglages avancés restent inchangés hors du bandeau temporaire.
- Audio : coupe-bruit activé par défaut, acquisition avec réduction de bruit et annulation d'écho, analyse avant gain, amplification initiale réduite (ancien gain > 2 ramené une fois à 2), atténuation en silence. Attendre une demi-seconde sans parler à l'activation du microphone. Les gains sont ensuite réglables dans Audio. La coupure de bruit reste désactivable en mode avancé si la parole est étouffée.

## Validation
Tests Node : logique du serveur réel, interfaces simulées et clients d'invitation, scénario de deux participants, refus, invitations expirées et contrôle strict des deux confirmations. Le test Chromium local n'a pas terminé dans l'environnement disponible. Le test Electron dans GitHub doit encore être exécuté. La lecture réelle Crunchyroll/YouTube et le bruit résiduel d'un appel réel ne sont pas certifiés. Le workflow Monterey et le contrôleur natif vidéo sont inchangés.
