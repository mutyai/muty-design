# Muty Design

[English](../README.md) · [简体中文](README.zh-CN.md) · [Français](README.fr.md) · [Deutsch](README.de.md) · **Español** · [日本語](README.ja.md)

Convierte una idea, tus fotos o un texto en una publicación editable, una guía visual o una presentación. Pide a la IA que prepare el esquema y el diseño, elige una plantilla o empieza con un lienzo en blanco. Edita el texto, las imágenes y las capas, y exporta a imagen, PDF o PowerPoint.

**[Probar Muty Design en el sitio oficial →](https://www.mutyai.com/)**

## Crea tu primer diseño

1. Describe tu idea en el sitio web. Por ejemplo, pide una guía de fin de semana de tres páginas.
2. Revisa el esquema y añade tus fotos o una plantilla de referencia.
3. Genera el diseño, ajusta las capas y expórtalo.

## Tres formas de usar IA en el sitio web

1. Usa un plan de pago de Muty AI si no tienes una CLI local de IA ni una clave API de LLM.
2. Añade tu propia clave API de LLM en los ajustes de proveedores.
3. Instala Muty Connector para macOS o Windows y detecta tu CLI de Codex, Claude Code o DeepSeek Harness en los ajustes.

[Model settings](https://www.mutyai.com/?view=settings&tab=providers)

## Instalar los complementos de Codex desde GitHub

### Complemento en la nube

```sh
codex plugin marketplace add mutyai/muty-design
codex plugin add muty-design-cloud@muty-design
```

Abre una conversación nueva en Codex e inicia sesión en Muty Design.

### Complemento local para macOS

Usa Node.js 22.17 o posterior. Inicia sesión en la CLI de Codex para usar IA. Los diseños se guardan en tu Mac.

```sh
git clone https://github.com/mutyai/muty-design.git
cd muty-design
npm ci
codex plugin marketplace add .
codex plugin add muty-design@muty-design
```

Para un repositorio privado, autentica Git por HTTPS o usa una clave SSH autorizada con `git@github.com:mutyai/muty-design.git`.

Para instalar ambos complementos, registra la copia local y ejecuta `codex plugin add muty-design-cloud@muty-design`. Si ya registraste el origen de GitHub, retíralo antes con `codex plugin marketplace remove muty-design`.

## Ejecutar desde el código o alojar tu instancia

Ejecuta `npm ci` y `npm run dev`, y abre la dirección que imprime la terminal. Para desplegar la aplicación en la nube, usa Vercel o Docker con almacenamiento compatible con S3. Ambas opciones admiten Supabase gestionado o autoalojado. [Guía de alojamiento propio](self-host.es.md)
