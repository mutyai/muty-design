import { localizationScript } from './localization.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pluginRoot } from './paths.js';
import { canvasScripts } from './render-canvas.js';
export async function widgetAssets({externalLocalization = false} = {}) {
  const [[css, js, plan, editor, tools, shortcuts, library, canvasCss, limits], [fabric, runtime], localization] = await Promise.all([
    Promise.all(['style.css','app.js','analysis-plan.js','canvas-editor.js','canvas-tools.js','canvas-shortcuts.js','template-library.js','canvas.css','canvas-limits.js'].map((name) => fs.readFile(path.join(pluginRoot, 'web', name), 'utf8'))), canvasScripts(), externalLocalization ? 'import {studioText,studioHtml,studioLanguage,setStudioLanguage,studioLanguageButton,simplifiedChineseLanguageName,bindStudioLanguagePicker,studioProgressText} from "./locale-runtime.js";' : localizationScript(),
  ]);
  return {
    css: css + '\n' + canvasCss,
    fabric,
    module: [localization, runtime, limits, tools, shortcuts, library, editor, plan, js].map(source=>source.replace(/^export /gm, '')).join('\n'),
  };
}

export async function widgetHtml() {
  const [html, assets] = await Promise.all([fs.readFile(path.join(pluginRoot, 'web/index.html'), 'utf8'), widgetAssets()]);
  return html.replace('/* STUDIO_CSS */', () => assets.css)
    .replace('<script type="module">', () => '<script>' + assets.fabric.replace(/<\/script/gi, '<\\/script') + '</script><script type="module">')
    .replace('/* STUDIO_JS */', () => assets.module);
}
