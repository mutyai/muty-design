import fs from 'node:fs/promises';
import path from 'node:path';
import { pluginRoot } from './paths.js';

const readWebFile = name => fs.readFile(path.join(pluginRoot, 'web', name), 'utf8');
const translatedLanguages = ['fr', 'de', 'es', 'ja'];

export async function localizationScript({cardOnly = false, lazyLanguages = false} = {}) {
  const [runtime, card, studio, chinese, accountEnglish, accountChinese, ...translations] = await Promise.all([
    readWebFile('i18n.js'),
    readWebFile('locales/en-card.json'),
    cardOnly ? '{}' : readWebFile('locales/en.json'),
    readWebFile('locales/zh-CN.json'),
    cardOnly ? '{}' : readWebFile('locales/account-en.json'),
    cardOnly ? '{}' : readWebFile('locales/account-zh-CN.json'),
    ...translatedLanguages.map(language => readWebFile(`locales/${language}.json`)),
  ]);
  const english = {...JSON.parse(card), ...JSON.parse(studio), ...JSON.parse(accountEnglish)};
  const allChinese = {...JSON.parse(chinese), ...JSON.parse(accountChinese)};
  const sourceChinese = cardOnly
    ? Object.fromEntries(Object.entries(allChinese).filter(([key])=>Object.hasOwn(english,key)))
    : allChinese;
  const messages = {en: english,'zh-CN': sourceChinese};
  for (const [index, language] of translatedLanguages.entries()) {
    const dictionary = JSON.parse(translations[index]);
    messages[language] = cardOnly
      ? Object.fromEntries(Object.entries(dictionary).filter(([key]) => Object.hasOwn(english, key)))
      : dictionary;
  }
  if(lazyLanguages){
    const loaders=translatedLanguages.map(language=>
      `"${language}":()=>import("../web/locales/${language}.json").then(module=>module.default)`);
    return `const studioMessages=${JSON.stringify({en:english,'zh-CN':sourceChinese}).replaceAll('<','\\u003c')};
      const loaders={${loaders.join(',')}};
      async function loadLanguage(language){
        if(loaders[language]&&!studioMessages[language])studioMessages[language]=await loaders[language]();
      }
      ${runtime}
      await loadLanguage(studioLanguage());
      async function switchLanguage(language,options){
        await loadLanguage(language);
        setStudioLanguage(language,options);
      }
      export {studioText,studioHtml,studioLanguage,switchLanguage as setStudioLanguage,studioLanguageButton,simplifiedChineseLanguageName,bindStudioLanguagePicker,studioProgressText};`;
  }
  return `const studioMessages = ${JSON.stringify(messages).replaceAll('<', '\\u003c')};\n${runtime}`;
}
