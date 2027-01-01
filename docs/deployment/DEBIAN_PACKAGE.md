# Paquet Debian — release candidate V1.5

La release candidate **`v1.5.0-rc1`** fournit deux artefacts de test :

- `lienor_1.5.0-rc1_all.deb` : bundle Debian installable sous `/opt/lienor` ;
- `lienor-pwa-1.5.0-rc1.zip` : build PWA autonome à déposer derrière un serveur HTTPS.

Le paquet n’est **ni un APK, ni une application native desktop**. Il ne valide pas non plus un
déploiement de production : le verdict du [rapport de préparation production](../releases/V1.5_FINAL_PRODUCTION_READINESS.md)
demeure **FEU ROUGE** tant que les validations réelles documentées ne sont pas effectuées.

## Contenu du paquet

Le paquet installe :

- les sources et configurations Docker Compose sous `/opt/lienor` ;
- le build PWA sous `/opt/lienor/dist` ;
- le wrapper `/usr/bin/lienor` pour initialiser, démarrer, vérifier et prévisualiser le bundle.

Il ne contient ni `.env` réel, ni clé de signature Synapse, ni base de données, ni
`node_modules`, ni dépôt `.git`. Les fichiers `.env.example` et
`deploy/.env.docker.example` sont des modèles sans secret réel.

## Prérequis

- Debian 12 ou 13 avec `sudo` ;
- Docker Engine et Docker Compose v2 installés selon [`DEBIAN_INSTALL.md`](DEBIAN_INSTALL.md) ;
- un domaine DNS de test. En accès direct, un enregistrement `A`/`AAAA` vers l’IP publique et les
  ports `80/tcp` et `443/tcp` accessibles ; avec Cloudflare Tunnel + Zero Trust, un `CNAME` vers la
  cible Cloudflare, une adaptation du reverse proxy et une politique Access ([guide dédié](CLOUDFLARE_TUNNEL_ZERO_TRUST.md)),
  variante non validée.

Le paquet n’installe pas Docker et ne démarre aucun service automatiquement.

## Installer et démarrer la stack de test

Télécharger les artefacts depuis la [release GitHub `v1.5.0-rc1`](https://github.com/pnoualhier/Lienor/releases/tag/v1.5.0-rc1),
puis, depuis le répertoire qui contient le `.deb` :

```bash
sudo apt install ./lienor_1.5.0-rc1_all.deb
sudo lienor init lienor-test.votredomaine.tld admin@votredomaine.tld
sudo lienor up
sudo lienor verify
```

`lienor init` génère un `.env` avec des droits `600` et ne l’écrase pas s’il existe déjà.
Conserver ce fichier et la clé de signature Synapse dans une sauvegarde chiffrée hors site.
Ne jamais les publier dans la release ou dans Git.

Commandes utiles :

```bash
sudo lienor status                 # état des conteneurs
sudo lienor logs backend           # journaux du backend
sudo lienor restart backend        # redémarrage d’un service
sudo lienor down                   # arrêt sans suppression volontaire des volumes
sudo lienor check                  # validation de .env sans afficher les secrets
```

## Prévisualiser seulement l’interface sur desktop

```bash
sudo lienor preview
```

Ouvrir **http://127.0.0.1:4173/** sur la machine Debian. Cette commande sert uniquement
`/opt/lienor/dist` : elle ne démarre ni FastAPI, ni PostgreSQL, ni Synapse. La connexion, les
conversations et les médias nécessitent la stack complète. L’installation PWA, le microphone et
Web Push requièrent un contexte HTTPS de confiance ; ne pas désactiver la vérification TLS.

Pour tester l’interface sur mobile, déployer le contenu de
`lienor-pwa-1.5.0-rc1.zip` derrière un serveur HTTPS de test, ou utiliser la stack complète avec
`https://<domaine-de-test>`. Le build PWA de la release utilise les routes de même origine ;
Caddy fournit `/api/*` et `/_matrix/*` vers les services internes.

## Reconstruire les artefacts

Depuis un commit propre, avec Bun 1.4.5, `dpkg-deb` et Python 3 :

```bash
./deploy/scripts/build-release.sh
```

Les fichiers sont écrits par défaut dans `/tmp/lienor-release-1.5.0-rc1/`, avec `SHA256SUMS`.
Les variables `DEB_VERSION`, `RELEASE_VERSION` et `RELEASE_OUT` permettent de choisir une autre
version ou un autre répertoire de sortie. La construction refuse un arbre de travail non propre
et exclut les fichiers de configuration sensibles du bundle.
