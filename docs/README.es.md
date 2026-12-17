# Muty Design

[English](../README.md) · [Simplified Chinese](../web/locales/documentation/README.zh-CN.md) · [Français](README.fr.md) · [Deutsch](README.de.md) · **Español** · [Japanese](../web/locales/documentation/README.ja.md)

[![MIT](https://img.shields.io/badge/license-MIT-24292f)](../LICENSE) [![Release](https://img.shields.io/github/v/release/mutyai/muty-design?color=e92c56)](https://github.com/mutyai/muty-design/releases/latest)

Convierte una idea, tus fotos o un texto en una publicación editable, una guía visual o una presentación. Pide a la IA que prepare el esquema y el diseño, elige una plantilla o empieza con un lienzo en blanco. Edita el texto, las imágenes y las capas, y exporta a imagen, PDF o PowerPoint.

**[Probar Muty Design en el sitio oficial →](https://www.mutyai.com/)** · [Guía de instalación para Codex](https://www.mutyai.com/codex/es)

[![Cambiar el título sin mover los gráficos](../docs/editor.gif)](https://www.mutyai.com/)

Elige cualquiera de estas tres formas independientes de usar Muty Design.

[Sitio web](#website) · [Complementos de Codex](#codex-plugins) · [Alojamiento propio](#self-host)

<a name="website"></a>

## 1. Sitio web oficial

### Tres formas de conectar IA

| Opción de IA | Cómo empezar |
| --- | --- |
| Contratar un **plan de pago de Muty AI** | Usa un plan de pago de Muty AI si no tienes una CLI local de IA ni una clave API de LLM. [Mejorar el plan](https://www.mutyai.com/?view=membership) |
| Tu propia clave API de LLM | Añade tu propia clave API de LLM en los ajustes de proveedores. |
| Conectar un **terminal de IA local** | Instala Muty Connector para macOS o Windows y detecta tu CLI de Codex, Claude Code o DeepSeek Harness en los ajustes. [Descargar Muty Connector](https://www.mutyai.com/?view=settings&tab=providers) |

### Crea tu primer diseño

1. Describe tu idea en el sitio web. Por ejemplo, pide una guía de fin de semana de tres páginas.
2. Revisa el esquema y añade tus fotos o una plantilla de referencia.
3. Genera el diseño, ajusta las capas y expórtalo.

<a name="codex-plugins"></a>

## 2. Complementos de Codex

Clona el repositorio de GitHub y regístralo como catálogo local. Después instala el complemento que quieras desde la misma carpeta.

```sh
git clone https://github.com/mutyai/muty-design.git
cd muty-design
codex plugin marketplace add .
```

### Complemento en la nube

```sh
codex plugin add muty-design@muty-design
```

Abre una conversación nueva en Codex e inicia sesión en Muty Design. También puedes abrir tus diseños en la nube desde el sitio web con la misma cuenta.

Si Codex indica que no has iniciado sesión, abre Muty Design en la misma aplicación de Codex y vuelve a conectarte. La terminal puede guardar las credenciales por separado. El complemento registra `muty_design` automáticamente. No hace falta añadir otro servidor MCP. Tus diseños locales se conservan.

### Complemento local para macOS

Usa Node.js 22.24.0 o posterior. Inicia sesión en la CLI de Codex para usar IA. Los diseños y las plantillas personales se guardan en tu Mac.

```sh
npm ci
codex plugin add muty-design-local@muty-design
```

<a name="self-host"></a>

## 3. Aloja tu propia instancia de Muty Design

Para desplegar la aplicación en la nube, usa Vercel o Docker con almacenamiento compatible con S3. Ambas opciones admiten Supabase gestionado o autoalojado. [Ejemplo de configuración](../.env.example) · [Guía de alojamiento propio](self-host.es.md)

### Ejecuta el entorno de desarrollo localmente

Ejecuta `npm ci` y `npm run dev`, y abre la dirección que imprime la terminal. El entorno local puede iniciarse sin un archivo de variables de entorno.

[Licencia MIT](../LICENSE) · [Licencias y recursos](../NOTICE.md)
