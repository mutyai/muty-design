# Muty Design

[English](../README.md) · [Simplified Chinese](../web/locales/documentation/README.zh-CN.md) · **Français** · [Deutsch](README.de.md) · [Español](README.es.md) · [Japanese](../web/locales/documentation/README.ja.md)

[![MIT](https://img.shields.io/badge/license-MIT-24292f)](../LICENSE) [![Release](https://img.shields.io/github/v/release/mutyai/muty-design?color=e92c56)](https://github.com/mutyai/muty-design/releases/latest)

Transformez une idée, vos photos ou un texte en publication sociale, guide visuel ou présentation. Demandez à l’IA de préparer le plan et la mise en page, choisissez un modèle ou partez d’un canevas vierge. Modifiez le texte, les images et les calques, puis exportez en image, PDF ou PowerPoint.

**[Essayer Muty Design sur le site officiel →](https://www.mutyai.com/)** · [Guide d’installation pour Codex](https://www.mutyai.com/codex/fr)

[![Modifier le titre sans déplacer les éléments graphiques](../docs/editor.gif)](https://www.mutyai.com/)

Choisissez l’une de ces trois façons indépendantes d’utiliser Muty Design.

[Site officiel](#website) · [Extensions Codex](#codex-plugins) · [Auto-hébergement](#self-host)

<a name="website"></a>

## 1. Site officiel

### Trois façons de connecter une IA

| Option IA | Comment démarrer |
| --- | --- |
| Souscrire un **abonnement payant Muty AI** | Utilisez un abonnement payant Muty AI si vous n’avez ni CLI d’IA ni clé API LLM. [Voir les abonnements](https://www.mutyai.com/?view=membership) |
| Votre clé API LLM | Ajoutez votre clé API LLM dans les paramètres des fournisseurs. |
| Connecter un **terminal IA local** | Installez Muty Connector pour macOS ou Windows et détectez votre CLI Codex, Claude Code ou DeepSeek Harness dans les paramètres. [Télécharger Muty Connector](https://www.mutyai.com/?view=settings&tab=providers) |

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

Connectez-vous à Muty Design et autorisez la connexion dans une nouvelle conversation Codex. Retrouvez également vos créations cloud sur le site en utilisant le même compte.

Si Codex vous indique que vous êtes déconnecté, ouvrez Muty Design dans la même application Codex et reconnectez-vous. Le terminal peut stocker les identifiants séparément. Le module enregistre automatiquement `muty_design`. Aucun ajout manuel de serveur MCP n’est nécessaire. Vos créations locales restent intactes.

### Extension locale pour macOS

Utilisez Node.js 22.24.0 ou ultérieur. Connectez-vous à la CLI Codex pour l’IA. Les créations et les modèles personnels sont enregistrés sur votre Mac.

```sh
npm ci
codex plugin add muty-design-local@muty-design
```

<a name="self-host"></a>

## 3. Auto-héberger Muty Design

Pour déployer l’application cloud, choisissez Vercel ou Docker avec un stockage compatible S3. Les deux options utilisent une instance Supabase gérée ou auto-hébergée. [Exemple de configuration](../.env.example) · [Guide d’auto-hébergement](self-host.fr.md)

### Lancer l’espace de travail en local pour le développement

Exécutez `npm ci` et `npm run dev`, puis ouvrez l’adresse affichée. L’espace de travail local peut démarrer sans fichier d’environnement.

[Licence MIT](../LICENSE) · [Licences et ressources](../NOTICE.md)
