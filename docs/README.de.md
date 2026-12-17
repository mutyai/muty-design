# Muty Design

[English](../README.md) · [Simplified Chinese](../web/locales/documentation/README.zh-CN.md) · [Français](README.fr.md) · **Deutsch** · [Español](README.es.md) · [Japanese](../web/locales/documentation/README.ja.md)

[![MIT](https://img.shields.io/badge/license-MIT-24292f)](../LICENSE) [![Release](https://img.shields.io/github/v/release/mutyai/muty-design?color=e92c56)](https://github.com/mutyai/muty-design/releases/latest)

Verwandle eine Idee, eigene Fotos oder einen Text in einen bearbeitbaren Social-Media-Beitrag, einen visuellen Leitfaden oder eine Präsentation. Lass die KI Gliederung und Layout erstellen, wähle eine Vorlage oder beginne mit einer leeren Leinwand. Bearbeite Texte, Bilder und Ebenen und exportiere als Bild, PDF oder PowerPoint.

**[Muty Design auf der offiziellen Website ausprobieren →](https://www.mutyai.com/)** · [Installationsanleitung für Codex](https://www.mutyai.com/codex/de)

[![Plakattitel ändern, ohne die Grafik zu verschieben](../docs/editor.gif)](https://www.mutyai.com/)

Wähle eine dieser drei unabhängigen Möglichkeiten, Muty Design zu nutzen.

[Website](#website) · [Codex-Plugins](#codex-plugins) · [Selbst hosten](#self-host)

<a name="website"></a>

## 1. Offizielle Website

### Drei Möglichkeiten, KI zu verbinden

| KI-Option | So geht’s |
| --- | --- |
| Ein **kostenpflichtiges Muty-AI-Abo** abschließen | Nutze ein kostenpflichtiges Muty-AI-Abo, wenn du weder eine lokale KI-CLI noch einen LLM-API-Schlüssel hast. [Abo upgraden](https://www.mutyai.com/?view=membership) |
| Eigener LLM-API-Schlüssel | Hinterlege deinen eigenen LLM-API-Schlüssel in den Anbietereinstellungen. |
| Ein **lokales KI-Terminal** verbinden | Installiere Muty Connector für macOS oder Windows und erkenne deine Codex-, Claude-Code- oder DeepSeek-Harness-CLI in den Einstellungen. [Muty Connector herunterladen](https://www.mutyai.com/?view=settings&tab=providers) |

### Erstelle dein erstes Design

1. Beschreibe deine Idee auf der Website. Probiere zum Beispiel einen dreiseitigen Wochenendführer.
2. Überarbeite die Gliederung und füge eigene Fotos oder eine Referenzvorlage hinzu.
3. Erstelle das Design, passe die Ebenen an und exportiere es.

<a name="codex-plugins"></a>

## 2. Codex-Plugins

Klone das GitHub-Repository und registriere es als lokalen Marktplatz. Installiere anschließend das gewünschte Plugin aus demselben Verzeichnis.

```sh
git clone https://github.com/mutyai/muty-design.git
cd muty-design
codex plugin marketplace add .
```

### Cloud-Plugin

```sh
codex plugin add muty-design@muty-design
```

Starte einen neuen Codex-Chat und melde dich bei Muty Design an. Deine Cloud-Designs findest du auch auf der Website, wenn du dasselbe Konto verwendest.

Bei fehlender Anmeldung öffne Muty Design in derselben Codex-App und verbinde es erneut. Das Terminal kann Anmeldedaten getrennt speichern. Das Plugin registriert `muty_design` automatisch. Ein manueller MCP-Eintrag ist unnötig. Lokale Designs bleiben unverändert.

### Lokales Plugin für macOS

Verwende Node.js 22.24.0 oder neuer. Melde dich für KI bei der Codex CLI an. Entwürfe und persönliche Vorlagen bleiben auf deinem Mac.

```sh
npm ci
codex plugin add muty-design-local@muty-design
```

<a name="self-host"></a>

## 3. Muty Design selbst hosten

Für die Cloud-Anwendung kannst du Vercel oder Docker mit S3-kompatiblem Speicher verwenden. Beide Varianten unterstützen verwaltetes oder selbst gehostetes Supabase. [Konfigurationsbeispiel](../.env.example) · [Anleitung zum Selbsthosting](self-host.de.md)

### Workbench lokal für die Entwicklung starten

Führe `npm ci` und `npm run dev` aus, und öffne die im Terminal angezeigte Adresse. Die lokale Workbench startet ohne Umgebungsdatei.

[MIT-Lizenz](../LICENSE) · [Lizenzen und Medien](../NOTICE.md)
