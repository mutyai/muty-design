# Muty Design

[English](../README.md) · [简体中文](README.zh-CN.md) · [Français](README.fr.md) · **Deutsch** · [Español](README.es.md) · [日本語](README.ja.md)

Verwandle eine Idee, eigene Fotos oder einen Text in einen bearbeitbaren Social-Media-Beitrag, einen visuellen Leitfaden oder eine Präsentation. Lass die KI Gliederung und Layout erstellen, wähle eine Vorlage oder beginne mit einer leeren Leinwand. Bearbeite Texte, Bilder und Ebenen und exportiere als Bild, PDF oder PowerPoint.

**[Muty Design auf der offiziellen Website ausprobieren →](https://www.mutyai.com/)**

## Erstelle dein erstes Design

1. Beschreibe deine Idee auf der Website. Probiere zum Beispiel einen dreiseitigen Wochenendführer.
2. Überarbeite die Gliederung und füge eigene Fotos oder eine Referenzvorlage hinzu.
3. Erstelle das Design, passe die Ebenen an und exportiere es.

## Cloud-Plugin für Codex

1. Aktiviere **Muty Design**, falls es im Plugin-Katalog deines Codex-Clients verfügbar ist. Unterstützt dein Client HTTP-MCP-Server, kannst du den [offiziellen MCP-Endpunkt](https://www.mutyai.com/design/api/mcp) hinterlegen.
2. Melde dich bei Muty Design an und bestätige die Verbindung. Probiere in einem neuen Chat „Erstelle mit Muty Design einen dreiseitigen Stadtteilführer mit einem Titelblatt und zwei bearbeitbaren Inhaltsseiten.“
3. Prüfe die Vorschau in der Chat-Karte und wähle **Bearbeiten**. Mit demselben Konto findest du die Cloud-Entwürfe auch auf der Website.

## Lokales Desktop-Plugin für macOS

1. Installiere die Codex CLI und melde dich für die KI-Funktionen bei Codex an.
2. Führe im Repository mit Node.js 22.17 oder neuer `npm ci` und `npm run release -- --source` aus. Das ZIP landet im Verzeichnis `dist/`.
3. Entpacke es in einen festen Ordner, starte `Install.command` und aktiviere **Muty Design 桌面版** in einem neuen Codex-Chat. Bitte Codex, Muty Design zu öffnen, oder beschreibe direkt deinen Entwurf.

Das lokale Plugin speichert Entwürfe und persönliche Vorlagen auf deinem Mac. **Muty Connector** verbindet die Website mit lokalen KI-Terminals. Öffne in den Website-Einstellungen **Modellanbieter → Lokale KI-Terminals**, installiere den Connector für macOS oder Windows und lasse die installierte CLI erkennen. [Einstellungen auf der offiziellen Website](https://www.mutyai.com/?view=settings&tab=providers)

## Aus dem Quellcode starten oder selbst hosten

Führe `npm ci` und `npm run dev` aus, und öffne die im Terminal angezeigte Adresse. Für die Cloud-Anwendung kannst du Vercel oder Docker mit S3-kompatiblem Speicher verwenden. Beide Varianten unterstützen verwaltetes oder selbst gehostetes Supabase. [Anleitung zum Selbsthosting](self-host.de.md)
