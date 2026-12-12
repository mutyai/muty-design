# Auto-héberger Muty Design

[English](self-host.en.md) · [Simplified Chinese](../web/locales/documentation/self-host.zh-CN.md) · **Français** · [Deutsch](self-host.de.md) · [Español](self-host.es.md) · [Japanese](../web/locales/documentation/self-host.ja.md)

[Retour au README](README.fr.md)
Vous pouvez aussi déployer l’application avec Docker Compose, un stockage S3 privé et votre propre instance Supabase. Le fichier d’exemple explique les variables et le [guide Docker en anglais](self-host.en.md#run-the-cloud-workspace-with-docker) fournit les commandes et la configuration du proxy.

## 1. Préparer les projets

Clonez le dépôt avec Node.js 22.17 ou ultérieur. Exécutez `npm ci` et copiez [`.env.example`](../.env.example) dans `.env.local`. Renseignez `MUTY_PUBLIC_HOST` avec le nom de domaine sans `https://` et `MUTY_SUPPORT_EMAIL`. Gardez le fichier privé.

Créez vos projets Vercel et Supabase. Renseignez `MUTY_SUPABASE_URL` et `MUTY_SUPABASE_PUBLISHABLE_KEY` pour la connexion et les créations cloud. Dans Supabase, configurez l’URL du site, les fournisseurs de connexion et l’autorisation de redirection vers `https://YOUR_HOST/design/auth/callback`.

## 2. Activer les services souhaités

- **Fichiers et nettoyage** — complétez les paramètres Supabase et choisissez Vercel Blob ou S3 dans le fichier d’exemple. Ajoutez `CRON_SECRET` si vous activez le nettoyage planifié.
- **Abonnements** — renseignez la clé serveur Stripe, les deux identifiants de prix et le secret de signature du webhook `/design/api/stripe-webhook`. Utilisez le mode test pour la prévisualisation.
- **IA hébergée** — configurez la clé serveur et les identifiants des modèles de texte et d’image.
- **Modèles publics** — activez `MUTY_TEMPLATE_LIBRARY_ENABLED=1` et fournissez un index HTTPS public ou un bucket Supabase. Les modèles intégrés sont disponibles par défaut.
- **Codex à distance** — activez OAuth dans Supabase et configurez `public.muty_remote_access_token` comme Custom Access Token Hook après les migrations.
- **Téléchargements Connector** — fournissez les installateurs signés et leur manifeste de sommes de contrôle dans `connector-release/` ou `MUTY_CODEX_PACKAGE_DIR`.

Stripe est facultatif. Sans configuration Stripe, le paiement et la gestion des abonnements sont masqués. La connexion, le stockage et vos propres modèles IA utilisent leurs réglages respectifs. Les libellés de prix publics sont facultatifs. Ajoutez uniquement les variables des fonctions que vous activez. [Référence de configuration en anglais](configuration.md)

## 3. Générer et déployer

Préparez un nouveau dossier à partir d’un commit. Appliquez dans l’ordre les fichiers `supabase/migrations/` du dossier généré à votre projet Supabase. Liez ce dossier à Vercel, renseignez les variables de compilation et d’exécution dans Vercel, puis déployez une prévisualisation.

```sh
node --env-file=.env.local scripts/export-instance.mjs ../my-design-deploy HEAD
cd ../my-design-deploy
vercel link
vercel deploy
```

Vérifiez l’accueil, la connexion et son retour, ainsi que le webhook Stripe, la session MCP et les téléchargements Connector si ces fonctions sont activées. Une fois les vérifications terminées, utilisez `vercel deploy --prod`.

## 4. Créer les packages

Dans le dossier généré, exécutez `npm run release:remote` pour créer l’extension Codex qui pointe vers votre serveur MCP et `npm run release -- --source` pour créer le ZIP de l’extension locale. Pour distribuer vos installateurs signés, consultez le [guide Connector](../native/codex/README.md).
