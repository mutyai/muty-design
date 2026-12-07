import fs from 'node:fs/promises';import {existsSync} from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';import {execFileSync} from 'node:child_process';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');let failures=0;
function check(name,fn,required=true){try{fn();console.log('✓ '+name);}catch{console.log((required?'✗ ':'△ ')+name);if(required)failures++;}}
check('Node.js 22+',()=>{if(Number(process.versions.node.split('.')[0])<22)throw Error();});
check('macOS（本版验证平台）',()=>{if(process.platform!=='darwin')throw Error();});
check('插件工具握手与具名接口',()=>execFileSync(process.execPath,[path.join(root,'scripts/check-plugin.mjs')],{stdio:'pipe'}));
check('Codex CLI',()=>execFileSync(process.env.CODEX_BIN||'codex',['--version'],{stdio:'pipe'}));
check('Codex 已登录',()=>execFileSync(process.env.CODEX_BIN||'codex',['login','status'],{stdio:'pipe'}),false);
check('Google Chrome（小红书登录上传）',()=>{if(!existsSync('/Applications/Google Chrome.app'))throw Error();},false);
try{const {launchRenderBrowser}=await import('../server/runtime-dependencies.js');const browser=await launchRenderBrowser();await browser.close();console.log('✓ 绘图组件可复用');}catch{console.log('△ 绘图组件将在首次预览或导出时准备');}
try{const {findPython}=await import('../server/runtime-dependencies.js');if(!await findPython(['pypdf','docx','pptx','openpyxl','PIL']))throw Error();console.log('✓ 文档组件可复用');}catch{console.log('△ 文档组件将在首次读取相关文档时准备');}
try{await import('sharp');await fs.access(path.join(root,'node_modules/fabric/dist/index.min.js'));console.log('✓ 图像和画布依赖');}catch{console.log('✗ 插件依赖，请运行 npm ci');failures++;}
check('扫描 PDF 支持：Poppler（可选）',()=>execFileSync('pdftoppm',['-v'],{stdio:'pipe'}),false);
check('旧版 Office/OpenDocument 支持：LibreOffice（可选）',()=>{if(!existsSync('/Applications/LibreOffice.app/Contents/MacOS/soffice'))throw Error();},false);
check('语音编译工具（可选）',()=>execFileSync('/usr/bin/xcrun',['--find','swiftc'],{stdio:'pipe'}),false);
console.log(failures?'仍有 '+failures+' 项必需环境未就绪':'必需环境检查通过');process.exitCode=failures?1:0;
