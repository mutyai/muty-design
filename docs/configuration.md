# Optional configuration

[Self-hosting guide](self-host.en.md) · [Simplified Chinese self-hosting guide](../web/locales/documentation/self-host.zh-CN.md) · [Starter configuration](../.env.example)

Start with the settings in `.env.example`. When enabling a feature below, add its variables to the same private `.env.local` for local or Docker use. For Vercel, set them in the project's environment. Keep server keys and signing secrets private.

## Stripe subscriptions

Set all four variables to enable paid checkout and subscription management. Otherwise the instance hides those entries. Sign-in, cloud saving and user-provided AI have separate settings.

| Variable | Value |
| --- | --- |
| `MUTY_STRIPE_SECRET_KEY` | Stripe server API key. Use a test key with test prices and a test webhook for previews. |
| `MUTY_STRIPE_WEBHOOK_SECRET` | Signing secret for the endpoint at `https://YOUR_HOST/design/api/stripe-webhook`. |
| `MUTY_STRIPE_CREATOR_PRICE` | Recurring Stripe Price ID (`price_…`) for the Creator plan. |
| `MUTY_STRIPE_AI_PRICE` | Recurring Stripe Price ID (`price_…`) for the AI plan. |

Activate Stripe's customer portal for subscription management. Subscribe the webhook to `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid` and `invoice.payment_failed`.

Stripe charges the amount defined by the Price ID. The optional `MUTY_BILLING_CREATOR_DISPLAY_PRICE` and `MUTY_BILLING_AI_DISPLAY_PRICE` variables only set public labels on the membership page. Leave them unset to show “See checkout for pricing.” Set `MUTY_BILLING_RETURN_URL` only if you need a custom return URL from Stripe. By default it returns to the instance's membership page.

## Hosted AI

Set `MUTY_OPENROUTER_API_KEY`, `MUTY_PLATFORM_TEXT_MODEL` and `MUTY_PLATFORM_IMAGE_MODEL` together to offer instance-hosted AI. Supply the server-side OpenRouter key and separate model IDs for text and image generation. Users who connect their own providers or local terminals can use those without this configuration.

## Cloud features and operations

| Feature | Configuration |
| --- | --- |
| PowerPoint import on Docker or standalone Node | Set `MUTY_PPTX_TICKET_SECRET` to a dedicated random secret of at least 32 bytes. Generate one with `openssl rand -hex 32`. |
| Scheduled cleanup | Set `CRON_SECRET` to a separate random secret. Send it as the bearer token on a GET request to `/api/cleanup`. On Docker, schedule the request yourself. To also discard unreferenced image edits, set `MUTY_IMAGE_CLEANUP_SUPABASE_KEY` to a Supabase server key with access to the cleanup tables and functions. |
| Public templates | At export time, set `MUTY_TEMPLATE_LIBRARY_ENABLED=1`. Set `MUTY_TEMPLATE_CATALOG_URL` to a publicly readable HTTPS index URL or host the index in the Supabase bucket named by `SUPABASE_TEMPLATE_BUCKET` (defaults to `lex-template`). The bundled starter templates are available by default. |
| Custom public assets | Set `MUTY_PERSONAL_ASSET_URL` to the base URL for shared personal assets if you publish your own library. |
| Email onboarding | Set `MUTY_EMAIL_ONBOARDING=1` to expose email onboarding. Configure email authentication in Supabase as well. |
| Analytics | Set `MUTY_ANALYTICS_PROVIDER=none` to opt out of Vercel Analytics. Standalone defaults to `none`. If a shared domain routes multiple Vercel projects, set the optional build-time `MUTY_ANALYTICS_BASE_PATH` to a same-origin path that forwards `script.js`, `view`, and `event` to this project's Analytics endpoints. |
| Speed Insights | Set the optional build-time `MUTY_SPEED_INSIGHTS_BASE_PATH` to a same-origin path serving this project's `script.js` and `vitals` endpoints. Leave it unset to disable Speed Insights. |
| OpenAI domain verification | Set `MUTY_OPENAI_DOMAIN_CHALLENGE` to the token issued for your domain when you need the verification endpoint. |
| Existing deployment aliases | At export time, set `MUTY_LEGACY_MCP_HOST` or `MUTY_CONNECTOR_ALIAS_HOST` to preserve historical MCP or Connector addresses. Use hostnames without a scheme, port or path. |

## Hosting and developer overrides

- **Storage adapter.** `MUTY_STORAGE_PROVIDER` accepts `vercel` or `s3`. The default is `s3` on standalone and `vercel` on Vercel. Custom S3 endpoints default to path-style addressing. Set `MUTY_S3_FORCE_PATH_STYLE=0` for a custom endpoint that requires virtual-hosted addressing. Set `MUTY_S3_SESSION_TOKEN` with the access key pair when supplying temporary S3 credentials.
- **Standalone runtime.** Docker Compose sets `MUTY_RUNTIME=standalone` and publishes port 3000 on loopback. Set `MUTY_HTTP_PORT` to change the published port and `MUTY_ENV_FILE` to locate the original configuration when running Compose from the exported directory. If running Node directly, set `MUTY_RUNTIME=standalone` before both `npm run cloud:build` and `npm run cloud:start`.
- **Connector releases.** The build looks in `connector-release/` for installable packages and their checksum manifest. Use `MUTY_CODEX_PACKAGE_DIR` to override the directory. For `MUTY_GO_BINARY`, `MUTY_APP_SIGN` and `MUTY_PKG_SIGN`, see the [Connector build guide](../native/codex/README.md).
- **Local workbench development.** Use `CONTENT_STUDIO_HOME` or `CONTENT_STUDIO_PORT` to override the data directory or port, and `CONTENT_STUDIO_PYTHON` or `CODEX_BIN` to select a specific executable. `CONTENT_STUDIO_TEMPLATE_CATALOG` overrides the template index, and `CONTENT_STUDIO_PERSONAL_ASSETS_LOCAL=1` selects local personal assets. `JIHU_TEST_DIR` points end-to-end fixture tests to a local card directory.
