# Muty Design

[English](../README.md) · [简体中文](README.zh-CN.md) · **Français** · [Deutsch](README.de.md) · [Español](README.es.md) · [日本語](README.ja.md)

Transformez une idée, vos photos ou un texte en publication sociale, guide visuel ou présentation. Demandez à l’IA de préparer le plan et la mise en page, choisissez un modèle ou partez d’un canevas vierge. Modifiez le texte, les images et les calques, puis exportez en image, PDF ou PowerPoint.

**[Essayer Muty Design sur le site officiel →](https://www.mutyai.com/)**

Choisissez l’une de ces trois façons indépendantes d’utiliser Muty Design.

## 1. Site officiel

### Trois façons d’utiliser l’IA sur le site

| Option IA | Comment démarrer |
| --- | --- |
| **Abonnement Muty AI** | Utilisez un abonnement payant Muty AI si vous n’avez ni CLI d’IA ni clé API LLM. |
| **Votre clé API LLM** | Ajoutez votre clé API LLM dans les paramètres des fournisseurs. |
| **CLI locale via Muty Connector** | Installez Muty Connector pour macOS ou Windows et détectez votre CLI Codex, Claude Code ou DeepSeek Harness dans les paramètres. |

[Model settings](https://www.mutyai.com/?view=settings&tab=providers)

### Créer votre premier projet

1. Décrivez votre idée sur le site. Par exemple, demandez un guide de week-end de trois pages.
2. Relisez le plan et ajoutez vos photos ou un modèle de référence.
3. Générez le design, ajustez les calques et exportez-le.

## 2. Extensions Codex

Clonez le dépôt GitHub et ajoutez-le comme catalogue local. Installez ensuite l’extension de votre choix depuis ce même dossier.

```sh
git clone https://github.com/mutyai/muty-design.git
cd muty-design
codex plugin marketplace add .
```

### Extension cloud

```sh
codex plugin add muty-design@muty-design
```

Connectez-vous à Muty Design et autorisez la connexion dans une nouvelle conversation Codex.

### Extension locale pour macOS

Utilisez Node.js 22.17 ou ultérieur. Connectez-vous à la CLI Codex pour l’IA. Les créations sont enregistrées sur votre Mac.

```sh
npm ci
codex plugin add muty-design-local@muty-design
```

## 3. Auto-héberger Muty Design

Pour déployer l’application cloud, choisissez Vercel ou Docker avec un stockage compatible S3. Les deux options utilisent une instance Supabase gérée ou auto-hébergée. [Guide d’auto-hébergement](self-host.fr.md)

### Lancer l’espace de travail en local pour le développement

Exécutez `npm ci` et `npm run dev`, puis ouvrez l’adresse affichée.
