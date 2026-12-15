import {workbenchOrigin} from '../cloud/public-address.js';
import {buildCodexConnector} from './build-codex-connector.mjs';
import {build} from 'esbuild';
import path from 'node:path';
import {publicConfig} from '../cloud/backend.js';
import {createHash} from 'node:crypto';
import {localizationScript} from '../server/localization.js';
import fs from 'node:fs/promises';
import {loadingMarkup,loadingStyles} from '../cloud/loading.js';
import {loadStudioConfiguration} from '../cloud/studio.js';
import {buildPublicDesign, workspaceSeoHead} from '../cloud/public-design/site.mjs';

import { widgetAssets } from '../server/widget.js';

await fs.mkdir('cloud-dist', { recursive: true });
for (const [from, to] of Object.entries({
  'config/connector-apps.json':'muty-connector-apps.json',
  'cloud/support.html': 'support.html',
  'cloud/privacy.html': 'privacy.html',
  'cloud/terms.html': 'terms.html',
  'cloud/template-files.js':'template-files.js',
  'cloud/motion-export.js':'motion-export.js',
  'cloud/background-cutout.js':'background-cutout.js',
  'cloud/image-eraser.js':'image-eraser.js',
  'cloud/dictation.js':'dictation.js',
  'cloud/browser-i18n.js':'browser-i18n.js',
  'cloud/guest.js': 'guest.js',
  'cloud/account.css': 'account.css',
  'cloud/embed.js': 'embed.js',
  'cloud/membership-client.js':'membership-client.js',
  'web/conversation.css': 'conversation.css',
  'node_modules/@modelcontextprotocol/ext-apps/dist/src/app-with-deps.js': 'mcp-app.js',
  'cloud/share-view.js': 'share-view.js',
  'cloud/studio-browser.js': 'studio-browser.js',
  'cloud/workspace-settings.js': 'workspace-settings.js',
  'cloud/membership-page.js': 'membership-page.js',
  'cloud/provider-settings.js': 'provider-settings.js',
  'cloud/browser-models.js': 'browser-models.js',
  'cloud/artwork-plan.js':'artwork-plan.js',
  'cloud/outline-layout.js': 'outline-layout.js',
  'cloud/restyle-guide.js': 'restyle-guide.js',
  'cloud/photo-fit.js': 'photo-fit.js',
  'cloud/page-queue.js': 'page-queue.js',
  'cloud/browser-workflow.js': 'browser-workflow.js',
  'cloud/creation-direction.js': 'creation-direction.js',
  'node_modules/jszip/dist/jszip.min.js': 'zip.js',
  'node_modules/pptxgenjs/dist/pptxgen.bundle.js': 'powerpoint.js',
  'node_modules/jspdf/dist/jspdf.umd.min.js': 'pdf.js',
  'cloud/workbench.js': 'workbench.js',
  'cloud/site-config.js': 'site-config.js',
  'cloud/public-address.js': 'public-address.js',
  'cloud/workbench.css': 'workbench.css',
  'web/canvas-fonts.js': 'canvas-fonts.js',
  'web/canvas-runtime.js': 'canvas-runtime.js',
  'web/canvas-limits.js': 'canvas-limits.js',
  'web/muty-logo.png': 'muty-logo.png',
  'node_modules/fabric/dist/index.min.js': 'fabric.js',
  'node_modules/@supabase/supabase-js/dist/umd/supabase.js': 'supabase.js',
})) {
  await fs.copyFile(from, 'cloud-dist/' + to);
}

await buildCodexConnector();

await fs.cp('cloud/provider-logos','cloud-dist/provider-logos',{recursive:true});

await Promise.all([
  fs.rm('cloud-dist/canvas-fonts', {recursive:true, force:true}),
  fs.rm('cloud-dist/canvas-fonts.css', {force:true}),
]);

const studio = await widgetAssets({ externalLocalization: true });
await Promise.all([
  fs.writeFile('cloud-dist/locale-runtime.js', await localizationScript()+'\nexport {studioText,studioHtml,studioLanguage,setStudioLanguage,studioLanguageButton,simplifiedChineseLanguageName,bindStudioLanguagePicker,studioProgressText,studioCreationProgressMarkup,applyStudioHostLocale,studioLanguageEvent};'),
  fs.writeFile('cloud-dist/studio.js', studio.module),
  fs.writeFile('cloud-dist/studio.css', studio.css),
]);

// Keep standalone web assets beside the unbundled modules used by the embedded editor.
const {metafile} = await build({
  absWorkingDir: process.cwd(), outdir:'cloud-dist', entryPoints:[
    'cloud-dist/workbench.js','cloud-dist/studio-browser.js','cloud-dist/studio.js',
  ], entryNames:'muty-web-[name]-[hash]', chunkNames:'muty-web-chunk-[hash]',
  plugins:[{name:'web-language-packs',setup(build){
    build.onLoad({filter:/[/\\]locale-runtime\.js$/},async args=>({
      contents:await localizationScript({lazyLanguages:true}),resolveDir:path.dirname(args.path),
    }));
  }}],
  charset:'utf8', format:'esm', target:'es2022', bundle:true, splitting:true, minify:true, metafile:true,
});
const outputs=metafile.outputs;
const entryFile=name=>Object.keys(outputs).find(file=>outputs[file].entryPoint==='cloud-dist/'+name+'.js');
const preload=new Set();
function preloadModule(file){
  if(preload.has(file))return;
  preload.add(file);
  for(const resource of outputs[file].imports)if(resource.kind==='import-statement')preloadModule(resource.path);
}
for(const entry of ['workbench','studio-browser','studio'])preloadModule(entryFile(entry));
const config=publicConfig();
const publicSettings=config.key?{...config,emailOnboarding:process.env.MUTY_EMAIL_ONBOARDING==='1'}:null;
const [source,accountCss,logo]=await Promise.all([
  fs.readFile('cloud/index.html','utf8'),fs.readFile('cloud/account.css','utf8'),fs.readFile('web/muty-logo.svg'),
]);
const firstPaint=await fs.readFile('cloud/first-paint.html','utf8');
const homeKeys=[...firstPaint.matchAll(/data-(?:copy|placeholder|label|language-name)="([^"]+)"/g)].map(match=>match[1]);
const translations=Object.fromEntries(await Promise.all(['en','zh-CN','fr','de','es','ja'].map(async lang=>{
  const dictionary=JSON.parse(await fs.readFile(`web/locales/${lang}.json`,'utf8'));
  return [lang,Object.fromEntries(homeKeys.map(key=>[key,dictionary[key]]))];
})));
const accents=Object.fromEntries([...studio.css.matchAll(/data-accent="([a-z]+)"\]\) \{ --workspace-accent-fill: (#[a-f0-9]+);/g)].map(match=>[match[1],match[2]]));
const [homeMarkup,homeScript]=firstPaint.replace('<!-- BRAND_MARK -->',()=>logo.toString())
  .replace('/* HOME_TRANSLATIONS */ {}',()=>JSON.stringify(translations).replaceAll('<','\\u003c'))
  .replace('/* HOME_ACCENTS */ {}',()=>JSON.stringify(accents))
  .split('<!-- FIRST_PAINT_SCRIPT -->');
const studioConfiguration=await loadStudioConfiguration();
const html=source
  .replace('/* MUTY_SITE_HOST */ null',()=>JSON.stringify(new URL(workbenchOrigin).hostname))
  .replace('<!-- HOME_FIRST_PAINT -->',()=>homeMarkup)
  .replace('<!-- FIRST_PAINT_SCRIPT -->',()=>homeScript)
  .replace('<!-- WORKSPACE_SEO -->',()=>workspaceSeoHead)
  .replace('<!-- PUBLIC_CONFIGURATION -->',()=>JSON.stringify(publicSettings).replaceAll('<','\\u003c'))
  .replace('/* STUDIO_PRELOADS */ []',()=>JSON.stringify([...preload].map(file=>path.basename(file))))
  .replace('src="./workbench.js"',()=>`src="./${path.basename(entryFile('workbench'))}"`)
  .replace('<!-- ACCOUNT_STYLES -->',()=>`<style>${accountCss}</style>`)
  .replace('<!-- STUDIO_BOOT_STYLES -->',()=>loadingStyles)
  .replace('<!-- STUDIO_BOOT_MARKUP -->',()=>loadingMarkup('data:image/svg+xml;base64,'+logo.toString('base64')))
  .replace('<!-- STUDIO_CONFIGURATION -->',()=>JSON.stringify(studioConfiguration).replaceAll('<','\\u003c'));
await Promise.all([fs.writeFile('cloud-dist/index.html',html),buildPublicDesign('cloud-dist')]);

// Pin the segmentation model independently of runtime updates.
const cutout = 'cloud-dist/cutout';
const model = cutout+'/magic-touch.tflite';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const modelHash = 'e24338a717c1b7ad8d159666677ef400babb7f33b8ad60c4d96db4ecf694cd25';
await fs.mkdir(cutout,{recursive:true});
const vision = 'node_modules/@mediapipe/tasks-vision/';
await fs.copyFile(vision+'vision_bundle.mjs',cutout+'/vision.mjs');
await fs.cp(vision+'wasm',cutout,{recursive:true});
if(await fs.readFile(model).then(hash).catch(()=>false)!==modelHash){
  const response=await fetch('https://storage.googleapis.com/mediapipe-models/interactive_segmenter/magic_touch/float32/1/magic_touch.tflite',{signal:AbortSignal.timeout(30000)});
  if(!response.ok)throw new Error('Could not fetch the pinned MediaPipe model.');
  const bytes=Buffer.from(await response.arrayBuffer());
  if(hash(bytes)!==modelHash)throw new Error('Unexpected MediaPipe model checksum.');
  await fs.writeFile(model,bytes);
}

const publicLocales={};
for(const lang of Object.keys(translations)){
  const entries=JSON.parse(await fs.readFile('web/locales/'+lang+'.json','utf8'));
  publicLocales[lang]=Object.fromEntries(Object.entries(entries).filter(([key])=>
    key.startsWith('public_')||['browse_templates','loading','retry','share_make_copy','preview_unavailable','count_pages','message_1_page','use_this_template'].includes(key)));
}
await fs.writeFile('cloud-dist/public-language.js',(await fs.readFile('cloud/public-design/localize.js','utf8'))
  .replace('/* PUBLIC_LOCALES */ {}',()=>JSON.stringify(publicLocales)));
