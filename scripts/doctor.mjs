import fs from 'node:fs/promises';import {existsSync} from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';import {execFileSync} from 'node:child_process';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');let failures=0;
function check(name,fn,required=true){try{fn();console.log('✓ '+name);}catch{console.log((required?'✗ ':'△ ')+name);if(required)failures++;}}
check('Node.js 22+',()=>{if(Number(process.versions.node.split('.')[0])<22)throw Error();});
check('macOS (supported for this release)',()=>{if(process.platform!=='darwin')throw Error();});
check('Plugin handshake and named tools',()=>execFileSync(process.execPath,[path.join(root,'scripts/check-plugin.mjs')],{stdio:'pipe'}));
check('Codex CLI',()=>execFileSync(process.env.CODEX_BIN||'codex',['--version'],{stdio:'pipe'}));
check('Codex is signed in',()=>execFileSync(process.env.CODEX_BIN||'codex',['login','status'],{stdio:'pipe'}),false);
check('Google Chrome (Xiaohongshu sign-in and uploads)',()=>{if(!existsSync('/Applications/Google Chrome.app'))throw Error();},false);
try{const {launchRenderBrowser}=await import('../server/runtime-dependencies.js');const browser=await launchRenderBrowser();await browser.close();console.log('✓ Rendering components are ready');}catch{console.log('△ Rendering components will be prepared at first preview or export');}
try{const {findPython}=await import('../server/runtime-dependencies.js');if(!await findPython(['pypdf','docx','pptx','openpyxl','PIL']))throw Error();console.log('✓ Document components are ready');}catch{console.log('△ Document components will be prepared when a supported document is first read');}
try{await import('sharp');await fs.access(path.join(root,'node_modules/fabric/dist/index.min.js'));console.log('✓ Image and canvas dependencies');}catch{console.log('✗ Plugin dependencies are missing. Run npm ci.');failures++;}
check('Scanned PDF support (optional Poppler)',()=>execFileSync('pdftoppm',['-v'],{stdio:'pipe'}),false);
check('Legacy Office and OpenDocument support (optional LibreOffice)',()=>{if(!existsSync('/Applications/LibreOffice.app/Contents/MacOS/soffice'))throw Error();},false);
check('Optional voice build tools',()=>execFileSync('/usr/bin/xcrun',['--find','swiftc'],{stdio:'pipe'}),false);
console.log(failures?failures+' required checks failed':'All required checks passed');process.exitCode=failures?1:0;
