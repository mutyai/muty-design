# Muty Design

[English](../README.md) · [简体中文](README.zh-CN.md) · [Français](README.fr.md) · [Deutsch](README.de.md) · **Español** · [日本語](README.ja.md)

Convierte una idea, tus fotos o un texto en una publicación editable, una guía visual o una presentación. Pide a la IA que prepare el esquema y el diseño, elige una plantilla o empieza con un lienzo en blanco. Edita el texto, las imágenes y las capas, y exporta a imagen, PDF o PowerPoint.

**[Probar Muty Design en el sitio oficial →](https://www.mutyai.com/)**

## Crea tu primer diseño

1. Describe tu idea en el sitio web. Por ejemplo, pide una guía de fin de semana de tres páginas.
2. Revisa el esquema y añade tus fotos o una plantilla de referencia.
3. Genera el diseño, ajusta las capas y expórtalo.

## Complemento en la nube para Codex

1. Activa **Muty Design** si aparece en el catálogo de complementos de tu cliente Codex. Si tu cliente admite servidores MCP HTTP, también puedes usar el [punto de acceso MCP oficial](https://www.mutyai.com/design/api/mcp).
2. Inicia sesión en Muty Design y autoriza la conexión. Prueba en una conversación nueva «Crea con Muty Design una guía de mi barrio de tres páginas, con una portada y dos páginas editables».
3. Revisa la vista previa en la conversación y pulsa **Editar**. Con la misma cuenta puedes abrir tus diseños en la nube desde el sitio web.

## Complemento de escritorio local para macOS

1. Instala la CLI de Codex e inicia sesión en Codex para usar las funciones de IA.
2. Desde este repositorio, con Node.js 22.17 o posterior, ejecuta `npm ci` y `npm run release -- --source`. Encontrarás el ZIP en `dist/`.
3. Descomprímelo en una carpeta permanente, ejecuta `Install.command` y activa **Muty Design 桌面版** en una nueva conversación de Codex. Pide que abra Muty Design o describe directamente el diseño.

El complemento local guarda los diseños y las plantillas personales en el Mac. **Muty Connector** permite que el sitio web use herramientas locales de IA. En los ajustes del sitio, abre **Proveedores de modelos → Terminales de IA locales**, instala Connector para macOS o Windows y detecta tu CLI. [Ajustes del sitio oficial](https://www.mutyai.com/?view=settings&tab=providers)

## Ejecutar desde el código o alojar tu instancia

Ejecuta `npm ci` y `npm run dev`, y abre la dirección que imprime la terminal. Para desplegar la aplicación en la nube, usa Vercel o Docker con almacenamiento compatible con S3. Ambas opciones admiten Supabase gestionado o autoalojado. [Guía de alojamiento propio](self-host.es.md)
