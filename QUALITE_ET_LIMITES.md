# Qualité et limites — 3.0.0

## Périmètre du correctif

Refonte du shell natif et de la présentation du client web embarqué. Pas de changement du moteur Castlabs/Electron, du contrôleur vidéo 2.1.3, des seuils de préparation, de la logique de synchronisation stricte, du traitement vocal WebRTC ou du relais PCM. Les ajouts côté serveur sont la version de santé et l'identifiant de sélection vidéo, qui permet de distinguer un nouveau partage de l'ancien épisode. Le nouveau shell reste dans le salon, en écoute sans participer à une lecture, jusqu'à la sélection volontaire ou au nouveau partage du partenaire. Le serveur exige toujours deux lecteurs prêts.

Le code créateur demeure un secret serveur et n'est ni mémorisé dans le shell ni transmis au partenaire. Il n'est utilisé qu'à la création d'une salle. Le profil de visionnage persistant `persist:duosync-media` et la salle `persist:duosync-room` sont conservés. Ne pas supprimer les données utilisateur lors d'une mise à jour.

## Validation

- Suite Node : tests du serveur, de la synchronisation, de la voix, du chat, de la détection des lecteurs et du parcours de salle. Voir `npm run check` pour le résultat courant. Les nouveaux tests du salon utilisent le Worker réel et des vues Electron simulées.
- Le smoke test GitHub utilise Electron réel pour les commandes UI avec IPC simulé et la détection d'une vidéo WebM réelle dans un cadre isolé. Il reste à exécuter sur Windows et Mac Intel lors de la compilation. Il ne teste pas Crunchyroll ni la qualité réelle de YouTube.
- La vérification visuelle Chromium locale n'a pas pu être réalisée : l'environnement de test bloque la navigation, y compris vers des pages de test locales. Aucune affirmation de réussite d'un test Chromium n'est donc faite pour cette refonte.
- Les tests des lecteurs natifs 2.1.3 sont conservés. Les défauts de compatibilité des lecteurs arbitraires ne sont pas résolus par une simple refonte de présentation. Un test réel est nécessaire sur chacun de vos ordinateurs.
- La qualité YouTube reste celle proposée par le lecteur YouTube d'origine dans son intégration; elle ne peut pas être garantie sur toutes les vidéos. Le choix de qualité des flux adaptatifs reste celui du code existant.
- L'enregistrement local de test micro et le choix de sortie doivent être validés en conditions réelles. Le choix du périphérique dépend des API disponibles dans le moteur et des permissions du système.
- Le service TURN peut toujours nécessiter sa configuration séparée si les connexions directes échouent. Le relais vocal de secours n'est pas chiffré de bout en bout.

## Vérification réelle recommandée

Ouvrir les deux applications 3.0.0 sur la salle existante. Confirmer l'accueil sans ancien lien et sans code créateur. Tester YouTube (play/pause, déplacement de position, qualité, chat, voix et plein écran). Ensuite tester Crunchyroll, puis un autre lecteur. Vérifier le retour au salon, le passage en solo et la reconnexion. En cas d'échec, activer les détails techniques dans Paramètres > Avancé et copier le diagnostic des deux appareils. Aucun nouveau correctif ne doit être considéré comme validé sur Crunchyroll avant ce test.
