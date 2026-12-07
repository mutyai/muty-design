# Muty Design

[English](../README.md) · [简体中文](README.zh-CN.md) · **Français** · [Deutsch](README.de.md) · [Español](README.es.md) · [日本語](README.ja.md)

[Site officiel](#website) · [Extensions Codex](#codex-plugins) · [Auto-hébergement](#self-host)

Transformez une idée, vos photos ou un texte en publication sociale, guide visuel ou présentation. Demandez à l’IA de préparer le plan et la mise en page, choisissez un modèle ou partez d’un canevas vierge. Modifiez le texte, les images et les calques, puis exportez en image, PDF ou PowerPoint.

**[Essayer Muty Design sur le site officiel →](https://www.mutyai.com/)**

Choisissez l’une de ces trois façons indépendantes d’utiliser Muty Design.

<a name="website"></a>

## 1. Site officiel

### Trois façons de connecter une IA

| Option IA | Comment démarrer |
| --- | --- |
| Souscrire un **abonnement payant Muty AI** | Utilisez un abonnement payant Muty AI si vous n’avez ni CLI d’IA ni clé API LLM. [Voir les abonnements](https://www.mutyai.com/?view=membership) |
| Votre clé API LLM | Ajoutez votre clé API LLM dans les paramètres des fournisseurs. |
| Connecter un **terminal IA local** | Installez Muty Connector pour macOS ou Windows et détectez votre CLI Codex, Claude Code ou DeepSeek Harness dans les paramètres. [Télécharger Muty Connector](https://www.mutyai.com/?view=settings&tab=providers) |

[Model settings](https://www.mutyai.com/?view=settings&tab=providers)

### Créer votre premier projet

1. Décrivez votre idée sur le site. Par exemple, demandez un guide de week-end de trois pages.
2. Relisez le plan et ajoutez vos photos ou un modèle de référence.
3. Générez le design, ajustez les calques et exportez-le.

<a name="codex-plugins"></a>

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

<a name="self-host"></a>

## 3. Auto-héberger Muty Design

Pour déployer l’application cloud, choisissez Vercel ou Docker avec un stockage compatible S3. Les deux options utilisent une instance Supabase gérée ou auto-hébergée. [Guide d’auto-hébergement](self-host.fr.md)

### Lancer l’espace de travail en local pour le développement

Exécutez `npm ci` et `npm run dev`, puis ouvrez l’adresse affichée.
