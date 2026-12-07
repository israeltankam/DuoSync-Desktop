# DuoSync 2.1.1 — Tout dans l’application

Le lecteur, le mode solo, la salle duo, la voix et le chat sont regroupés dans une seule fenêtre. Le moteur intégré est Electron for Content Security (Castlabs), avec des vues Chromium isolées et un profil vidéo persistant. Il n'y a pas de lancement de Chrome, Opera ou autre navigateur externe. Le serveur Cloudflare existant reste le même. Chaque utilisateur reçoit sa propre vidéo depuis son fournisseur, avec son propre compte.

## Mettre à jour sans perdre votre serveur
1. Décompressez l'archive dans un dossier distinct. Sauvegardez votre ancien dossier. Dans le dépôt GitHub local existant, copiez le contenu du dossier `DuoSync` du ZIP (y compris `.github`) puis faites Commit et Push. Ne publiez ni `CODE_CREATEUR.txt`, ni `.dev.vars`, ni les secrets Cloudflare, EVS ou liens d'invitation.
2. Pour le serveur, conservez vos paramètres personnalisés dans `wrangler.jsonc` (nom du Worker, domaine, compte, migrations existantes). Le serveur utilise toujours le même Durable Object `Room`. Conservez le code créateur local si vous l'avez ; les secrets distants et salles sont préservés en déployant le même Worker. Ne choisissez pas la première installation.
3. Dans votre dépôt GitHub, Actions → **DuoSync Desktop - Compiler et publier** → Run workflow (main). Pour les services protégés, lisez d'abord la section DRM ci-dessous : une signature de production est fortement recommandée. Après succès, Releases → `v2.1.1` contient les trois binaires et `SHA256SUMS.txt`.
4. Dans votre dossier local de déploiement, exécutez `CONFIGURER_TELECHARGEMENTS.bat` (nom de votre dépôt public, identique au précédent), puis `INSTALLER.bat` option 2. `VERIFIER_DEPLOIEMENT.bat` doit indiquer 2.1.1. La page `/desktop.html` pointe vers GitHub Releases. Vous pouvez d'abord vérifier le nouveau binaire dans Releases avant de modifier les liens Cloudflare. Ne copiez jamais les binaires dans le dossier public du Worker.
5. Installez ou remplacez l'application 2.1.0 par 2.1.1 sur chaque appareil. Windows : portable x64. macOS : ZIP arm64 pour Apple Silicon ou x64 pour Intel. Vérifiez la provenance et les sommes SHA-256. Les paquets gratuits ne sont pas signés par un éditeur Windows reconnu ni notariés par Apple ; un avertissement est possible. Ne désactivez pas les protections du système.

## Usage : une seule connexion, deux modes indépendants
- Au premier démarrage, l'accueil natif propose **Créer une salle** ou **Rejoindre une salle**. Le créateur entre l'adresse HTTPS du Worker et son code créateur, puis clique sur **Copier l’invitation**. L'autre personne colle seulement le lien complet : ni adresse séparée ni code créateur. Vous pouvez aussi rejoindre une salle préexistante.
- Après confirmation du serveur, la salle est mémorisée localement. Les redémarrages et les reconnexions réseau n'exigent pas de nouvelle invitation. Une ancienne salle web déjà authentifiée dans la partition Desktop est reprise si elle peut être récupérée.
- **Solo** : visionnage libre dans la fenêtre avec le même profil média que Duo. La salle reste connectée, le chat et la voix restent disponibles si activés, mais la lecture solo n'est pas synchronisée et n'envoie aucune commande vidéo à la salle. Si une séance commune était en cours, elle est mise en pause. Le bouton **Duo** retrouve la même salle sans reconnexion ni code.
- **Se déconnecter** : action distincte avec confirmation. Oublie la salle de cet appareil, revient à l'accueil et ferme la connexion de salle. N'efface pas les cookies du profil vidéo et ne supprime pas la salle sur le serveur. Au prochain lancement, il faudra choisir Créer ou Rejoindre à nouveau. Fermer l'application n'est pas se déconnecter.
- Pour Crunchyroll ou un autre site, ouvrez le site avec la barre d'adresse puis cliquez sur **Partager la vidéo** en Duo. L'autre application reçoit la source et affiche le lecteur. Les deux lecteurs doivent être prêts. Chaque compte doit être autorisé à lire le contenu. Certains sites ne permettent pas cette lecture ou ce contrôle.
- YouTube, Vimeo, liens vidéo compatibles : le lecteur de la salle reste disponible. **Chat & voix**, **Vidéo**, **Panneau**, **⛶ / F11** et les commandes natives de qualité sont conservés. Une reconnexion aux services vidéo peut être exigée par leur fournisseur.
- Le mode Solo peut aussi fonctionner si le serveur est indisponible après la première connexion ; le retour en Duo retentera la connexion à la salle mémorisée.

## DRM : important avant de compiler
Le moteur [Castlabs ECS](https://github.com/castlabs/electron-releases) initialise Widevine par son mécanisme de mise à jour officiel. Le CDM n'est pas inclus dans le ZIP source, et aucun contournement de DRM n'est prévu. Une production VMP signée peut être exigée par le fournisseur. Le compte [EVS](https://github.com/castlabs/electron-releases/wiki/EVS) de Castlabs est gratuit mais nécessite une inscription. Il s'agit d'une signature DRM, distincte de la notarisation Apple ou de la signature Windows.

Sur Windows avec Python installé, pour créer ce compte (une fois) :

```bat
py -m pip install --upgrade castlabs-evs
py -m castlabs_evs.account signup
```

Dans votre dépôt GitHub, Settings → Secrets and variables → Actions → New repository secret, créez **EVS_ACCOUNT_NAME** et **EVS_PASSWD**, avec le nom du compte EVS et son mot de passe. Ne les mettez jamais dans le code ou les journaux. Le workflow les transmet uniquement à la compilation et au hook de signature. Si vous ne configurez pas ces secrets, le workflow produit un moteur avec signature de développement : les contenus DRM peuvent être refusés. Si un seul secret est configuré, le build échoue volontairement. Si la signature échoue, consultez le journal GitHub et la FAQ Castlabs. Même signée, l'application n'est pas certifiée compatible Crunchyroll ; les politiques du fournisseur et les versions Widevine peuvent bloquer la lecture.

## Exécution locale et validation
- `TESTER.bat` / `npm run check` : syntaxe et tests Node.
- `LANCER_DESKTOP_WINDOWS.bat` : Node.js LTS, accès npm et Git nécessaires ; installe le moteur puis démarre l'app. Le moteur source non signé peut ne pas lire des contenus DRM.
- `TESTER_DESKTOP_WINDOWS.bat` : essai réel du moteur sur une vidéo locale non protégée après installation des dépendances.
- `COMPILER_DESKTOP_WINDOWS.bat` : build local Windows (sans signature VMP sauf si EVS est configuré dans l'environnement). Le workflow GitHub compile les trois architectures.

Voir `QUALITE_ET_LIMITES.md` : les tests réels Electron, les compilations, la lecture Crunchyroll et l'appel entre deux appareils restent à valider.
