# DuoSync 2.1.0 — Tout dans l’application

Le lecteur, le mode solo, la salle duo, la voix et le chat sont regroupés dans une seule fenêtre. Le moteur intégré est Electron for Content Security (Castlabs), avec des vues Chromium isolées et un profil vidéo persistant. Il n'y a pas de lancement de Chrome, Opera ou autre navigateur externe. Le serveur Cloudflare existant reste le même. Chaque utilisateur reçoit sa propre vidéo depuis son fournisseur, avec son propre compte.

## Mettre à jour sans perdre votre serveur
1. Décompressez l'archive dans un dossier distinct. Sauvegardez votre ancien dossier. Dans le dépôt GitHub local existant, copiez le contenu du dossier `DuoSync` du ZIP (y compris `.github`) puis faites Commit et Push. Ne publiez ni `CODE_CREATEUR.txt`, ni `.dev.vars`, ni les secrets Cloudflare, EVS ou liens d'invitation.
2. Pour le serveur, conservez vos paramètres personnalisés dans `wrangler.jsonc` (nom du Worker, domaine, compte, migrations existantes). Le serveur utilise toujours le même Durable Object `Room`. Conservez le code créateur local si vous l'avez ; les secrets distants et salles sont préservés en déployant le même Worker. Ne choisissez pas la première installation.
3. Dans votre dépôt GitHub, Actions → **DuoSync Desktop - Compiler et publier** → Run workflow (main). Pour les services protégés, lisez d'abord la section DRM ci-dessous : une signature de production est fortement recommandée. Après succès, Releases → `v2.1.0` contient les trois binaires et `SHA256SUMS.txt`.
4. Dans votre dossier local de déploiement, exécutez `CONFIGURER_TELECHARGEMENTS.bat` (nom de votre dépôt public, identique au précédent), puis `INSTALLER.bat` option 2. `VERIFIER_DEPLOIEMENT.bat` doit indiquer 2.1.0. La page `/desktop.html` pointe vers GitHub Releases. Vous pouvez d'abord vérifier le nouveau binaire dans Releases avant de modifier les liens Cloudflare. Ne copiez jamais les binaires dans le dossier public du Worker.
5. Installez ou remplacez l'application 2.0.0 par 2.1.0 sur chaque appareil. Windows : portable x64. macOS : ZIP arm64 pour Apple Silicon ou x64 pour Intel. Vérifiez la provenance et les sommes SHA-256. Les paquets gratuits ne sont pas signés par un éditeur Windows reconnu ni notariés par Apple ; un avertissement est possible. Ne désactivez pas les protections du système.

## Usage
- **Solo** : ouvre le lecteur dans la fenêtre. La navigation s'effectue dans la barre d'adresse DuoSync ; utilisez Ouvrir ou Entrée. Crunchyroll est la page initiale. Vous pouvez vous connecter normalement, puis regarder indépendamment de la salle.
- **Salle duo** : indiquez l'adresse HTTPS de votre site DuoSync (pas de lien privé dans ce champ) et rejoignez l'invitation dans la salle. Lors du premier usage du moteur intégré, vous devrez peut-être saisir de nouveau votre invitation et vous identifier sur les services vidéo : l'ancien profil Chrome n'est pas importé. Le stockage persiste ensuite entre les séances et entre Solo et Duo.
- Pour une vidéo sur Crunchyroll ou un autre site, collez son URL dans le champ de partage de la salle, ou ouvrez le site avec la barre d'adresse, puis cliquez sur **Partager la vidéo**. L'autre application reçoit la source et affiche le lecteur. Les deux lecteurs doivent être prêts. Chaque compte doit être autorisé à lire le contenu. Certains sites ne permettent pas cette lecture ou ce contrôle.
- YouTube, Vimeo, liens vidéo compatibles : le lecteur de la salle reste disponible dans la même fenêtre. Pour une page HTML5 intégrée, sélectionnez **Lecteur natif (Desktop)** si nécessaire. Sur un site quelconque, l'autorisation de lecture dépend du fournisseur et de ses protections. Le lecteur ne prend pas en charge les popups d'authentification distinctes ; utilisez la connexion normale si elle est disponible dans la page.
- **Chat & voix** affiche toute la salle ; **Vidéo** revient au lecteur natif. **Panneau** affiche ou masque la salle sur le côté (fenêtre large). Le chat et la voix continuent quand le panneau est masqué. **⛶ / F11** met la vue en plein écran ; Échap permet d'en sortir. Les contrôles natifs de qualité restent disponibles. Pour le lecteur intégré à la salle, utilisez son plein écran et son chat habituels.
- Cliquez sur **Solo** pour quitter la synchronisation sans fermer le lecteur natif ni perdre les cookies du profil vidéo. La salle et ses micros sont fermés. Une reconnexion au service peut être exigée par le fournisseur. Pas de garantie d'absence de décalage sur toutes les connexions.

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
