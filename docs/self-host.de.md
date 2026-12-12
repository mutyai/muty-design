# Muty Design selbst hosten

[English](self-host.en.md) · [Simplified Chinese](../web/locales/documentation/self-host.zh-CN.md) · [Français](self-host.fr.md) · **Deutsch** · [Español](self-host.es.md) · [Japanese](../web/locales/documentation/self-host.ja.md)

[Zurück zur README](README.de.md)
Docker Compose mit einem privaten S3-kompatiblen Speicher und einer selbst gehosteten Supabase-Instanz wird ebenfalls unterstützt. Die Beispieldatei erklärt die Umgebungsvariablen; die [Docker-Anleitung auf Englisch](self-host.en.md#run-the-cloud-workspace-with-docker) enthält die Startbefehle und Proxy-Einstellungen.

## 1. Projekte vorbereiten

Klone das Repository mit Node.js 22.17 oder neuer. Führe `npm ci` aus und kopiere [`.env.example`](../.env.example) nach `.env.local`. Trage unter `MUTY_PUBLIC_HOST` den Hostnamen ohne `https://` ein und setze `MUTY_SUPPORT_EMAIL`. Halte diese Datei privat.

Erstelle eigene Vercel- und Supabase-Projekte. Setze `MUTY_SUPABASE_URL` und `MUTY_SUPABASE_PUBLISHABLE_KEY` für Anmeldung und Cloud-Entwürfe. Konfiguriere in Supabase die Website-URL sowie die Anmeldeanbieter und erlaube `https://YOUR_HOST/design/auth/callback` als Weiterleitungsziel.

## 2. Optionale Dienste konfigurieren

- **Dateien und Bereinigung** — Supabase konfigurieren und in der Beispieldatei Vercel Blob oder S3 wählen. Für die geplante Bereinigung `CRON_SECRET` ergänzen.
- **Abonnements** — Stripe-Serverschlüssel, beide Preis-IDs und das Signaturgeheimnis für `/design/api/stripe-webhook`. Verwende für die Vorschau den Stripe-Testmodus.
- **Gehostete KI** — Schlüssel des Anbieters sowie die Modell-IDs für Text und Bilder auf dem Server hinterlegen.
- **Öffentliche Vorlagen** — `MUTY_TEMPLATE_LIBRARY_ENABLED=1` setzen und einen öffentlichen HTTPS-Index oder Vorlagen-Bucket konfigurieren. Eingebaute Vorlagen sind standardmäßig verfügbar.
- **Remote-Codex-Plugin** — Supabase OAuth aktivieren und nach den Migrationen `public.muty_remote_access_token` als Custom Access Token Hook einstellen.
- **Connector-Downloads** — signierte Installationspakete und Prüfsummenmanifest in `connector-release/` oder `MUTY_CODEX_PACKAGE_DIR` bereitstellen.

Stripe ist optional. Ohne Stripe-Konfiguration bleiben Zahlungs- und Abonnementlinks ausgeblendet. Anmeldung, Cloud-Speicher und eigene KI-Anbieter werden separat konfiguriert. Öffentliche Preisangaben sind optional. Ergänze nur die Variablen der Funktionen, die du aktivierst. [Konfigurationsreferenz auf Englisch](configuration.md)

## 3. Generieren und bereitstellen

Erstelle aus einem Git-Commit ein neues Bereitstellungsverzeichnis. Spiele dessen `supabase/migrations/` der Reihe nach in deinem Supabase-Projekt ein. Verknüpfe das Verzeichnis mit Vercel, hinterlege dort die Build- und Laufzeitvariablen und veröffentliche eine Vorschau.

```sh
node --env-file=.env.local scripts/export-instance.mjs ../my-design-deploy HEAD
cd ../my-design-deploy
vercel link
vercel deploy
```

Prüfe Startseite, Anmeldung und Anmelderückruf sowie bei Bedarf Stripe-Webhook, MCP-Sitzung und Connector-Downloads. Nach erfolgreicher Prüfung kannst du mit `vercel deploy --prod` veröffentlichen.

## 4. Plugins verpacken

Führe im generierten Verzeichnis `npm run release:remote` für ein Codex-Plugin mit deinem MCP-Endpunkt aus. `npm run release -- --source` erstellt ein ZIP des lokalen Plugins. Hinweise zu signierten Installationspaketen findest du im [Connector-Handbuch](../native/codex/README.md).
