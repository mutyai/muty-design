# Alojar tu propia instancia de Muty Design

[English](self-host.en.md) · [Simplified Chinese](../web/locales/documentation/self-host.zh-CN.md) · [Français](self-host.fr.md) · [Deutsch](self-host.de.md) · **Español** · [Japanese](../web/locales/documentation/self-host.ja.md)

[Volver al README](README.es.md)
También puedes desplegar la aplicación con Docker Compose, un almacenamiento S3 privado y tu propia instancia de Supabase. Consulta las variables en el archivo de ejemplo y los comandos y ajustes del proxy en la [guía de Docker en inglés](self-host.en.md#run-the-cloud-workspace-with-docker).

## 1. Preparar los proyectos

Clona el repositorio con Node.js 22.17 o posterior. Ejecuta `npm ci` y copia [`.env.example`](../.env.example) a `.env.local`. Configura `MUTY_PUBLIC_HOST` con el dominio sin `https://` y rellena `MUTY_SUPPORT_EMAIL`. Mantén el archivo fuera de Git.

Crea tus proyectos de Vercel y Supabase. Configura `MUTY_SUPABASE_URL` y `MUTY_SUPABASE_PUBLISHABLE_KEY` para el acceso y los diseños en la nube. En Supabase, define la URL del sitio, los proveedores de inicio de sesión y la redirección permitida `https://YOUR_HOST/design/auth/callback`.

## 2. Configurar los servicios opcionales

- **Archivos y limpieza** — completa los ajustes de Supabase y elige Vercel Blob o S3 en el archivo de ejemplo. Añade `CRON_SECRET` si activas la limpieza programada.
- **Suscripciones** — clave de servidor de Stripe, identificadores de ambos precios y secreto de firma de `/design/api/stripe-webhook`. Usa el modo de prueba en la vista previa.
- **IA alojada** — clave de servidor e identificadores de modelos de texto y de imagen.
- **Plantillas públicas** — activa `MUTY_TEMPLATE_LIBRARY_ENABLED=1` e indica un índice HTTPS público o un bucket. Las plantillas incluidas están disponibles de forma predeterminada.
- **Codex remoto** — activa OAuth en Supabase y, tras las migraciones, selecciona `public.muty_remote_access_token` como Custom Access Token Hook.
- **Descargas de Connector** — añade los instaladores firmados y el manifiesto de sumas de comprobación a `connector-release/` o `MUTY_CODEX_PACKAGE_DIR`.

Stripe es opcional. Si no se configura, se ocultan los enlaces de pago y suscripción. El acceso, el almacenamiento y tus servicios de IA tienen su propia configuración. Las etiquetas públicas de precio son opcionales. Añade solo las variables de las funciones que actives. [Referencia de configuración en inglés](configuration.md)

## 3. Generar y desplegar

Genera la carpeta de despliegue desde un commit. Aplica en orden las migraciones de `supabase/migrations/` de la carpeta generada en tu proyecto Supabase. Vincula la carpeta a Vercel, configura allí las variables de compilación y ejecución y despliega una vista previa.

```sh
node --env-file=.env.local scripts/export-instance.mjs ../my-design-deploy HEAD
cd ../my-design-deploy
vercel link
vercel deploy
```

Comprueba la página inicial, el inicio de sesión y su redirección. Si activaste Stripe, MCP o las descargas de Connector, comprueba esos servicios. Después ejecuta `vercel deploy --prod` para publicar.

## 4. Empaquetar los complementos

En la carpeta generada, `npm run release:remote` crea un complemento de Codex que se conecta a tu servidor MCP. `npm run release -- --source` crea el ZIP del complemento local. Consulta la [guía de Connector](../native/codex/README.md) para distribuir los instaladores firmados.
