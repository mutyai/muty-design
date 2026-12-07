import vm from 'node:vm';
import { localizationScript } from '../server/localization.js';

export const uiLocalizationScript = await localizationScript();

// Unit fixtures evaluate isolated editor modules. Supply the same localization
// runtime the workbench bundles, with the default Chinese locale.
export const chineseUI = vm.runInNewContext(
  uiLocalizationScript + ';({studioText, studioHtml, studioLanguage, studioLanguageButton, studioProgressText})',
  {document:{documentElement:{lang:'zh-CN'}}},
);
