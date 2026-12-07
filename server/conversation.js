import { localizationScript } from './localization.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pluginRoot} from './paths.js';

// The conversation is a progress/result card. The browser route keeps the full editor.
export async function conversationHtml() {
  const [html,css,js,localization]=await Promise.all([
    ...['conversation.html','conversation.css','conversation.js'].map(name=>fs.readFile(path.join(pluginRoot,'web',name),'utf8')),
    localizationScript({cardOnly:true}),
  ]);
  return html.replace('/* CARD_CSS */',()=>css).replace('/* CARD_JS */',()=>(localization+'\n'+js).replace(/<\/script/gi,'<\\/script'));
}
