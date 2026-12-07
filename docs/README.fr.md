# Muty Design

[English](../README.md) · [简体中文](README.zh-CN.md) · **Français** · [Deutsch](README.de.md) · [Español](README.es.md) · [日本語](README.ja.md)

Transformez une idée, vos photos ou un texte en publication sociale, guide visuel ou présentation. Demandez à l’IA de préparer le plan et la mise en page, choisissez un modèle ou partez d’un canevas vierge. Modifiez le texte, les images et les calques, puis exportez en image, PDF ou PowerPoint.

**[Essayer Muty Design sur le site officiel →](https://www.mutyai.com/)**

## Créer votre premier projet

1. Décrivez votre idée sur le site. Par exemple, demandez un guide de week-end de trois pages.
2. Relisez le plan et ajoutez vos photos ou un modèle de référence.
3. Générez le design, ajustez les calques et exportez-le.

## Extension cloud pour Codex

1. Activez **Muty Design** si l’extension figure dans le catalogue de votre client Codex. Si votre client accepte les serveurs MCP HTTP, utilisez aussi le [point d’accès MCP officiel](https://www.mutyai.com/design/api/mcp).
2. Connectez-vous à Muty Design et autorisez la connexion. Essayez dans une nouvelle conversation « Crée un guide de quartier de trois pages avec Muty Design, avec une couverture et deux pages modifiables. »
3. Vérifiez le résultat dans la carte de conversation, puis cliquez sur **Modifier**. Le même compte donne accès à vos créations cloud sur le site.

## Extension locale pour macOS

1. Installez la CLI Codex et connectez-vous à Codex pour utiliser les fonctions d’IA.
2. Depuis ce dépôt, avec Node.js 22.17 ou ultérieur, exécutez `npm ci`, puis `npm run release -- --source`. Le ZIP est créé dans `dist/`.
3. Décompressez-le dans un dossier permanent, lancez `Install.command`, puis activez **Muty Design 桌面版** dans une nouvelle conversation Codex. Demandez d’ouvrir Muty Design ou décrivez directement votre création.

L’extension locale conserve les créations et modèles personnels sur le Mac. **Muty Connector** permet au site d’utiliser vos outils d’IA locaux. Dans les paramètres du site, ouvrez **Fournisseurs de modèles → Terminaux IA locaux**, installez le Connector pour macOS ou Windows et détectez votre CLI. [Paramètres du site officiel](https://www.mutyai.com/?view=settings&tab=providers)

## Lancer le code ou auto-héberger

Exécutez `npm ci` et `npm run dev`, puis ouvrez l’adresse affichée. Pour déployer l’application cloud, choisissez Vercel ou Docker avec un stockage compatible S3. Les deux options utilisent une instance Supabase gérée ou auto-hébergée. [Guide d’auto-hébergement](self-host.fr.md)
