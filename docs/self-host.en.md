# Self-hosting Muty Design

**English** · [Simplified Chinese](../web/locales/documentation/self-host.zh-CN.md) · [Français](self-host.fr.md) · [Deutsch](self-host.de.md) · [Español](self-host.es.md) · [Japanese](../web/locales/documentation/self-host.ja.md)

[Back to the README](../README.md)

## 1. Prepare the project

Clone the repository and install Node.js 22.17 or later. Run `npm ci` and copy [`.env.example`](../.env.example) to `.env.local`. Set `MUTY_PUBLIC_HOST` to your hostname without `https://` and set `MUTY_SUPPORT_EMAIL`. Keep `.env.local` outside Git.

Fill in the Supabase section for sign-in, cloud designs and server-managed uploads. Configure your site URL and login providers in Supabase, and allow `https://YOUR_HOST/design/auth/callback`. For Vercel, set `BLOB_READ_WRITE_TOKEN` for a private Blob store. For Docker, fill in the S3 section and follow the Docker instructions below.

## 2. Configure optional services

| Feature | Configuration |
| --- | --- |
| Scheduled cleanup | Set `CRON_SECRET` when running the cleanup job. Vercel schedules the job for production. |
| Subscriptions | Stripe server key, both price IDs, and the signing secret for `/design/api/stripe-webhook`. Use Stripe test mode for a preview. |
| Hosted AI | Server-side provider key, text model ID, and image model ID. |
| Public templates | Set `MUTY_TEMPLATE_LIBRARY_ENABLED=1` and provide a public HTTPS index or configure your template bucket. The default instance includes editable starter templates. |
| Remote Codex plugin | Enable Supabase OAuth and set `public.muty_remote_access_token` as the Custom Access Token Hook after applying the migrations. |
| Connector downloads | Supply signed packages and their checksum manifest in `connector-release/` or the directory specified by `MUTY_CODEX_PACKAGE_DIR`. |

Stripe is optional. Without its credentials the instance hides checkout and billing links. Sign-in, cloud storage and supported user-provided AI use their own settings. Add the variables for any feature you enable using the [optional configuration reference](configuration.md). The official site can build a pinned public commit with protected Vercel variables. Operator-only code, if needed, belongs in a separate private repository.

## 3. Generate and deploy

Run the exporter from the Git clone. It reads a committed revision and writes the selected public settings to a new directory. Apply the generated `supabase/migrations/` in order to your Supabase project. Link the generated directory to your Vercel project, set the required runtime and build variables in Vercel, then deploy a preview.

```sh
node --env-file=.env.local scripts/export-instance.mjs ../my-design-deploy HEAD
cd ../my-design-deploy
vercel link
vercel deploy
```

You can stop after generating the directory to apply migrations, then proceed with the Vercel commands. Verify the homepage, sign-in and callback, plus any enabled Stripe webhook, MCP session and Connector installer downloads. Use `vercel deploy --prod` when those checks pass.

## 4. Package the plugins

From the generated directory, run `npm run release:remote` to build the Codex plugin pointing to your own MCP endpoint. Build a local plugin ZIP with `npm run release -- --source`. For signed desktop packages, see the [Connector source guide](../native/codex/README.md). An independent Connector distribution needs its own app identifiers, pairing data directory and port if it must coexist with the official app.

## Run the cloud workspace with Docker

Use Docker Compose, a private S3-compatible bucket, and a Supabase instance. The Supabase origin may be a custom HTTPS domain. A self-hosted Supabase installation needs its Auth, PostgREST and database services, plus the OAuth server and the app's access-token hook if you use the remote Codex plugin.

1. In the original clone, copy the sample to `.env.local` and fill in the site host, Supabase and S3 settings. If you use PowerPoint import, add `MUTY_PPTX_TICKET_SECRET` as described in the [optional configuration reference](configuration.md#cloud-features-and-operations). Allow your website origin in the bucket's CORS policy for **GET**, **HEAD** and **PUT**, with `Content-Type` allowed. The browser must reach the S3 endpoint directly. Keep the bucket private. The server needs permission to list the bucket and read, put and delete its objects.
2. Export a fresh deployment directory and apply the rendered migrations to your Supabase project. Set your site URL and allow the Muty login callback. For Codex, enable the OAuth server, set its consent URL to `/design/oauth/consent`, and enable the rendered Custom Access Token Hook.
3. Launch the container from the exported directory using the private file from the original checkout.

```sh
node --env-file=.env.local scripts/export-instance.mjs ../my-docker-deploy HEAD
cd ../my-docker-deploy
export MUTY_ENV_FILE=/absolute/path/to/.env.local
docker compose --env-file "$MUTY_ENV_FILE" up -d --build
```

Point an HTTPS reverse proxy for `MUTY_PUBLIC_HOST` at `127.0.0.1:3000`. Allow a 32 MiB request body and a response timeout of at least 180 seconds. Preserve the request path and query for OAuth and MCP. `/healthz` reports that the HTTP server is ready. To enable background file cleanup, set `CRON_SECRET` and schedule a GET to `/api/cleanup` with `Authorization: Bearer <CRON_SECRET>`.

Web assets and public templates are generated at startup using the runtime configuration. The public catalog and segmentation model must be reachable during setup. Secrets never need to go into Docker build arguments. Vercel Analytics defaults to off in the standalone runtime.
