# Cloudflare Tunnel + Zero Trust — Lienor

> **Statut : procédure de référence non validée.** Ce guide décrit une architecture possible,
> sans l'avoir exécutée sur un serveur Debian réel. Le déploiement direct avec IP publique reste
> décrit dans [`DEBIAN_INSTALL.md`](DEBIAN_INSTALL.md). Le verdict de préparation production de
> Lienor reste **FEU ROUGE**.

Cet exemple utilise `lienor.swinux.ch`. Remplacez ce nom par votre sous-domaine de test et ne
utilisez jamais de comptes ou de données familiales réelles pour la recette.

## Architecture

```text
Navigateur / PWA
  → HTTPS et WebSocket wss:// via Cloudflare
  → Cloudflare Tunnel (connexion sortante de cloudflared)
  → Caddy local sur le serveur Debian
  → services Docker Lienor
```

Cloudflare termine le TLS public dans ce scénario. `cloudflared` n'a pas besoin d'accepter de
connexions entrantes sur le serveur. **Zero Trust Access ajoute une couche d'authentification ;
il ne remplace ni l'authentification Lienor, ni le chiffrement E2EE Matrix.**

## 1. Prérequis

- Un domaine actif sur Cloudflare en configuration complète, ou en configuration partielle `CNAME`.
  Si `swinux.ch` est actuellement géré par un autre fournisseur DNS, suivez la procédure
  **Partial (CNAME) setup** de Cloudflare ; ne supposez pas que le tableau de bord Zero Trust
  fonctionnera sans cette préparation.
- Un compte Cloudflare avec Zero Trust activé et un fournisseur d'identité pris en charge, ou des
  *one-time pins* pour un test limité.
- Des comptes et une adresse e-mail de **test**, jamais des identités familiales réelles.
- Debian 12/13 avec Docker Compose et Lienor installé, selon [`DEBIAN_INSTALL.md`](DEBIAN_INSTALL.md).
- Une connexion HTTPS sortante autorisée pour `cloudflared`. Les ports `80` et `443` n'ont pas
  besoin d'être ouverts sur la box dans ce mode.
- Une copie de sauvegarde des configurations Lienor direct avant toute modification.

## 2. Installer `cloudflared` sur Debian

Suivre la procédure APT officielle Cloudflare :

```bash
sudo mkdir -p --mode=0755 /usr/share/keyrings
curl -fsSL https://pkg.cloudflare.com/cloudflare-main.gpg | \
  sudo tee /usr/share/keyrings/cloudflare-main.gpg >/dev/null

echo "deb [signed-by=/usr/share/keyrings/cloudflare-main.gpg] https://pkg.cloudflare.com/cloudflared any main" | \
  sudo tee /etc/apt/sources.list.d/cloudflared.list >/dev/null

sudo apt-get update && sudo apt-get install cloudflared
cloudflared --version
```

Référence : [installation de cloudflared](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/do-more-with-tunnels/local-management/create-local-tunnel/).

## 3. Créer le tunnel et la route DNS

Exécuter les commandes suivantes avec le compte administrateur du serveur, **sans `sudo`**, afin
que les fichiers soient créés dans le répertoire `.cloudflared` de ce compte :

```bash
cloudflared tunnel login
cloudflared tunnel create lienor
cloudflared tunnel route dns lienor lienor.swinux.ch
```

Noter l'UUID du tunnel et le chemin du fichier d'identifiants affiché par Cloudflare. Ne jamais
publier `cert.pem`, le fichier `UUID.json` ou leur contenu dans Git, une release ou un journal.

Si vous préférez gérer le DNS manuellement, créez à la place :

```text
Type  : CNAME
Source: lienor
Valeur: UUID_DU_TUNNEL.cfargotunnel.com
```

`UUID_DU_TUNNEL` est à remplacer par l'UUID réel. Ne mettez pas l'IP du serveur dans cette valeur.
La route DNS et le tunnel sont indépendants : une route peut exister alors que le tunnel est arrêt.

Références : [DNS des tunnels](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/routing-to-tunnel/dns/)
et [configuration du tunnel](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/do-more-with-tunnels/local-management/create-local-tunnel/).

## 4. Configurer `cloudflared` comme service

Choisir **une seule** source de configuration pour les routes : CLI ou tableau de bord Cloudflare.
L'exemple ci-dessous utilise le CLI. Adapter le fichier de configuration avec l'UUID et le chemin
réels des identifiants :

```yaml
# /home/VOTRE_UTILISATEUR/.cloudflared/config.yml — exemple à adapter
tunnel: UUID_DU_TUNNEL
credentials-file: /home/VOTRE_UTILISATEUR/.cloudflared/UUID_DU_TUNNEL.json
ingress:
  - hostname: lienor.swinux.ch
    service: http://127.0.0.1:8080
  - service: http_status:404
```

Installer le service en indiquant explicitement le chemin de configuration, sans le démarrer
encore :

```bash
sudo cloudflared --config /home/VOTRE_UTILISATEUR/.cloudflared/config.yml service install
```

Référence : [cloudflared comme service Linux](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/do-more-with-tunnels/local-management/as-a-service/linux/).

## 5. Adapter Caddy et Docker Compose pour le tunnel

**Ne pas utiliser le Caddyfile direct sans modification.** Le fichier fourni demande un HTTPS
automatique sur les ports `80`/`443`. Dans ce scénario, Cloudflare termine le TLS public et Caddy
doit servir le trafic local en HTTP.

Exemple de transformation à faire sur une **copie** des fichiers, après sauvegarde :

1. Copier `deploy/caddy/Caddyfile` vers `deploy/caddy/Caddyfile.tunnel`.
2. Dans cette copie, remplacer le bloc global et l'adresse du site :

   ```text
   # Avant :
   {
       email {$CADDY_ACME_EMAIL}
   }

   {$LIENOR_DOMAIN} {

   # Après :
   {
       auto_https off
   }

   :80 {
   ```

   Conserver dans le bloc `:80` les routes existantes, les en-têtes de sécurité et surtout le
   blocage de `/_synapse/*`. Ne pas exposer l'API d'administration ou la fédération Synapse.
3. Dans `docker-compose.yml`, pour ce mode, publier Caddy uniquement sur le loopback de l'hôte :

   ```yaml
   reverse-proxy:
     ports:
       - "127.0.0.1:8080:80"
     volumes:
       - ./deploy/caddy/Caddyfile.tunnel:/etc/caddy/Caddyfile:ro
       - caddy_data:/data
       - caddy_config:/config
   ```

   Retirer la publication directe `443:443` pour ce mode. L'origine du tunnel est alors
   `http://127.0.0.1:8080`, cohérente avec l'exemple `config.yml` précédent.
4. Valider la configuration Compose et Caddy, redémarrer la stack, puis démarrer `cloudflared` :

   ```bash
   sudo lienor up
   sudo systemctl enable --now cloudflared
   systemctl status cloudflared
   ```

Ces exemples ne sont pas une configuration validée. Tester aussi les en-têtes CSP, les routes
`/_matrix/client/*`, `/_matrix/media/*`, `/api/*` et les WebSocket `wss://`.

## 6. Créer l'application Zero Trust Access

Dans le tableau de bord Cloudflare :

1. Ouvrir **Zero Trust → Access controls → Applications**.
2. Choisir **Create new application → Self-hosted and private**.
3. Ajouter le *public hostname* `lienor.swinux.ch`.
4. Créer une politique **Allow** qui n'inclut que les identités ou groupes de test autorisés.
   Les applications Access sont **deny by default** : une politique Allow doit être explicite.
5. Configurer le fournisseur d'identité choisi et, si disponible, exiger MFA. Pour un test très
   limité, des *one-time pins* peuvent être étudiés, mais ne constituent pas une politique de
   production validée.
6. Appliquer la politique à **toute l'origine et à tous les chemins**, y compris `/api/*` et
   `/_matrix/*`. Ne pas rendre publics les API Matrix pour contourner un problème de connexion.
   Toute exception de healthcheck doit être strictement limitée et justifiée.

Référence : [publier une application auto-hébergée avec Access](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/).

**Proton VPN ne remplace pas un fournisseur d'identité Zero Trust.** Le VPN peut protéger la
connexion sortante du serveur, mais il ne définit pas les utilisateurs autorisés à ouvrir Lienor.

## 7. Recette obligatoire avant utilisation

- [ ] `cloudflared` est actif et le tunnel est connecté.
- [ ] Les conteneurs Lienor sont sains et la configuration Compose/Caddy est validée.
- [ ] Sans session Access, une visite de `https://lienor.swinux.ch` aboutit à l'authentification
  Cloudflare ou à un refus, jamais directement à l'application.
- [ ] Un utilisateur de test autorisé peut se connecter à Lienor.
- [ ] La création d'une conversation de test, l'envoi d'un message et la synchronisation Matrix
  fonctionnent, y compris les WebSocket `wss://`.
- [ ] La réception et le déchiffrement d'un média de test fonctionnent.
- [ ] L'installation PWA et, si les prérequis sont réunis, les messages vocaux fonctionnent.
- [ ] Un utilisateur non autorisé est refusé par Zero Trust.
- [ ] Les ports `80` et `443` ne sont pas accessibles depuis Internet sur l'IP du serveur.
- [ ] Le comportement après redémarrage contrôlé du serveur et de `cloudflared` est vérifié.

Si la synchronisation Matrix ou les WebSocket échouent avec Access, **ne pas désactiver Zero Trust
pour faire passer le test**. Documenter l'échec et étudier une architecture VPN ou une configuration
Access compatible.

## 8. Secrets et limites

- `cert.pem` et les fichiers `UUID.json` sont des secrets : permissions restrictives, sauvegarde
  chiffrée hors site, jamais de commit ni d'artefact de release.
- Proton VPN installé sur Debian est indépendant de ce guide. Il n'est pas nécessaire de router
  `cloudflared` à travers Proton ; si vous le faites, tester la connectivité sortante et ne jamais
  exposer les identifiants Proton. Le protocole WireGuard affiché dans le client Proton est un
  protocole de connexion sortante, pas un serveur WireGuard familial.
- Cette procédure ne valide ni le déploiement Debian/TLS réel, ni les appareils physiques, ni Web
  Push réel, ni les messages vocaux réels.
- Le verdict global de préparation production de Lienor reste **FEU ROUGE**.
