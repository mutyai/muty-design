# Muty Design

[English](../README.md) · [简体中文](README.zh-CN.md) · [Français](README.fr.md) · **Deutsch** · [Español](README.es.md) · [日本語](README.ja.md)

Verwandle eine Idee, eigene Fotos oder einen Text in einen bearbeitbaren Social-Media-Beitrag, einen visuellen Leitfaden oder eine Präsentation. Lass die KI Gliederung und Layout erstellen, wähle eine Vorlage oder beginne mit einer leeren Leinwand. Bearbeite Texte, Bilder und Ebenen und exportiere als Bild, PDF oder PowerPoint.

**[Muty Design auf der offiziellen Website ausprobieren →](https://www.mutyai.com/)**

Wähle eine dieser drei unabhängigen Möglichkeiten, Muty Design zu nutzen.

## 1. Offizielle Website

### Drei KI-Optionen auf der Website

| KI-Option | So geht’s |
| --- | --- |
| **Muty-AI-Abo** | Nutze ein kostenpflichtiges Muty-AI-Abo, wenn du weder eine lokale KI-CLI noch einen LLM-API-Schlüssel hast. |
| **Eigener LLM-API-Schlüssel** | Hinterlege deinen eigenen LLM-API-Schlüssel in den Anbietereinstellungen. |
| **Lokale KI-CLI über Muty Connector** | Installiere Muty Connector für macOS oder Windows und erkenne deine Codex-, Claude-Code- oder DeepSeek-Harness-CLI in den Einstellungen. |

[Model settings](https://www.mutyai.com/?view=settings&tab=providers)

### Erstelle dein erstes Design

1. Beschreibe deine Idee auf der Website. Probiere zum Beispiel einen dreiseitigen Wochenendführer.
2. Überarbeite die Gliederung und füge eigene Fotos oder eine Referenzvorlage hinzu.
3. Erstelle das Design, passe die Ebenen an und exportiere es.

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

Starte einen neuen Codex-Chat und melde dich bei Muty Design an.

### Lokales Plugin für macOS

Verwende Node.js 22.17 oder neuer. Melde dich für KI bei der Codex CLI an. Entwürfe bleiben auf deinem Mac.

```sh
npm ci
codex plugin add muty-design-local@muty-design
```

## 3. Muty Design selbst hosten

Für die Cloud-Anwendung kannst du Vercel oder Docker mit S3-kompatiblem Speicher verwenden. Beide Varianten unterstützen verwaltetes oder selbst gehostetes Supabase. [Anleitung zum Selbsthosting](self-host.de.md)

### Workbench lokal für die Entwicklung starten

Führe `npm ci` und `npm run dev` aus, und öffne die im Terminal angezeigte Adresse.
