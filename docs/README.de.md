# Muty Design

[English](../README.md) · [简体中文](README.zh-CN.md) · [Français](README.fr.md) · **Deutsch** · [Español](README.es.md) · [日本語](README.ja.md)

Verwandle eine Idee, eigene Fotos oder einen Text in einen bearbeitbaren Social-Media-Beitrag, einen visuellen Leitfaden oder eine Präsentation. Lass die KI Gliederung und Layout erstellen, wähle eine Vorlage oder beginne mit einer leeren Leinwand. Bearbeite Texte, Bilder und Ebenen und exportiere als Bild, PDF oder PowerPoint.

**[Muty Design auf der offiziellen Website ausprobieren →](https://www.mutyai.com/)**

## Erstelle dein erstes Design

1. Beschreibe deine Idee auf der Website. Probiere zum Beispiel einen dreiseitigen Wochenendführer.
2. Überarbeite die Gliederung und füge eigene Fotos oder eine Referenzvorlage hinzu.
3. Erstelle das Design, passe die Ebenen an und exportiere es.

## Drei KI-Optionen auf der Website

1. Nutze ein kostenpflichtiges Muty-AI-Abo, wenn du weder eine lokale KI-CLI noch einen LLM-API-Schlüssel hast.
2. Hinterlege deinen eigenen LLM-API-Schlüssel in den Anbietereinstellungen.
3. Installiere Muty Connector für macOS oder Windows und erkenne deine Codex-, Claude-Code- oder DeepSeek-Harness-CLI in den Einstellungen.

[Model settings](https://www.mutyai.com/?view=settings&tab=providers)

## Codex-Plugins von GitHub installieren

### Cloud-Plugin

```sh
codex plugin marketplace add mutyai/muty-design
codex plugin add muty-design-cloud@muty-design
```

Starte einen neuen Codex-Chat und melde dich bei Muty Design an.

### Lokales Plugin für macOS

Verwende Node.js 22.17 oder neuer. Melde dich für KI bei der Codex CLI an. Entwürfe bleiben auf deinem Mac.

```sh
git clone https://github.com/mutyai/muty-design.git
cd muty-design
npm ci
codex plugin marketplace add .
codex plugin add muty-design@muty-design
```

Authentifiziere Git für private Repositories über HTTPS oder nutze einen freigegebenen SSH-Schlüssel mit `git@github.com:mutyai/muty-design.git`.

Für beide Plugins registriere den lokalen Checkout und führe zusätzlich `codex plugin add muty-design-cloud@muty-design` aus. Entferne eine zuvor registrierte GitHub-Quelle zuerst mit `codex plugin marketplace remove muty-design`.

## Aus dem Quellcode starten oder selbst hosten

Führe `npm ci` und `npm run dev` aus, und öffne die im Terminal angezeigte Adresse. Für die Cloud-Anwendung kannst du Vercel oder Docker mit S3-kompatiblem Speicher verwenden. Beide Varianten unterstützen verwaltetes oder selbst gehostetes Supabase. [Anleitung zum Selbsthosting](self-host.de.md)
