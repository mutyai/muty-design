// Render instance-specific public files into a clean copy of one Git revision.
import {execFileSync} from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {serviceOrigin} from '../config/service-origin.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const [destination, ...args] = process.argv.slice(2);
const revision = args[0]==='--instance' ? args[1] || 'HEAD' : args[0] || 'HEAD';
if (!destination || args.length > (args[0]==='--instance' ? 2 : 1))
  throw Error('Usage: node scripts/export-instance.mjs NEW_DIRECTORY [GIT_REVISION]');

const placeholderHost = 'design.example.invalid';
const placeholderEmail = 'support@example.invalid';
const hostPattern = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
function validateHost(value, name) {
  if (!value || !hostPattern.test(value) || value.endsWith('.invalid')) throw Error('Set '+name+' to a valid hostname.');
  return value;
}

const host = validateHost(process.env.MUTY_PUBLIC_HOST,'MUTY_PUBLIC_HOST');
const origin = 'https://'+host;
const alias = process.env.MUTY_CONNECTOR_ALIAS_HOST;
const aliasHost = alias ? validateHost(alias,'MUTY_CONNECTOR_ALIAS_HOST') : '';
const legacy = process.env.MUTY_LEGACY_MCP_HOST;
const legacyOrigin = legacy ? 'https://'+validateHost(legacy,'MUTY_LEGACY_MCP_HOST') : origin;
const email = process.env.MUTY_SUPPORT_EMAIL || placeholderEmail;
const [mailbox, domain, ...extra] = email.split('@');
if (!/^[a-zA-Z0-9._+-]+$/.test(mailbox) || !hostPattern.test(domain || '') || extra.length)
  throw Error('Set MUTY_SUPPORT_EMAIL to a valid mailbox.');
const project = process.env.MUTY_SUPABASE_URL ? serviceOrigin(process.env.MUTY_SUPABASE_URL,{allowLoopback:true}) : '';
const bucket = process.env.SUPABASE_TEMPLATE_BUCKET || 'lex-template';
const templatesEnabled = process.env.MUTY_TEMPLATE_LIBRARY_ENABLED === '1';
const catalogUrl = process.env.MUTY_TEMPLATE_CATALOG_URL;
if (!/^[a-zA-Z0-9_-]{1,100}$/.test(bucket)) throw Error('Invalid template bucket.');
if (templatesEnabled && !project && !catalogUrl) throw Error('Set a template catalog URL or Supabase project.');
if (templatesEnabled && !catalogUrl && project.startsWith('http:')) throw Error('Use a public HTTPS catalog for templates.');
if (catalogUrl) {
  const url = new URL(catalogUrl);
  if (url.protocol!=='https:' || url.username || url.password || url.search || url.hash)
    throw Error('The public template catalog must use HTTPS and have no credentials or query parameters.');
}

const commit = execFileSync('git',['rev-parse','--verify','--end-of-options',revision+'^{commit}'],{cwd:root,encoding:'utf8'}).trim();
const parent = await fs.realpath(path.dirname(path.resolve(destination)));
const out = path.join(parent,path.basename(path.resolve(destination)));
if (out.startsWith(root) || out===path.resolve(root)) throw Error('Choose a new directory outside the source checkout.');
await fs.mkdir(out);

const read = file => fs.readFile(path.join(out,file),'utf8');
const write = (file,contents) => fs.writeFile(path.join(out,file),contents);
const writeJson = (file,data) => write(file,JSON.stringify(data,null,2)+'\n');
try {
  const archive = execFileSync('git',['archive',commit],{cwd:root,maxBuffer:64*1024*1024});
  execFileSync('tar',['-xf','-','-C',out],{input:archive});

  const string = JSON.stringify;
  await write('cloud/site-config.js',`export const siteOrigin = ${string(origin)};\nexport const legacyMcpOrigin = ${string(legacyOrigin)};\n`);
  await write('native/codex/site_config.go',`package main\n\nconst appOrigin = ${string(origin)}\nconst legacyAppOrigin = ${string(aliasHost ? 'https://'+aliasHost : '')}\n`);
  await writeJson('config/connector-apps.json', [{name:'Muty Design',domains:[...new Set([host,aliasHost].filter(Boolean))]}]);
  const catalogFile = 'config/public-template-library.json';
  const defaultCatalog = JSON.parse(await read(catalogFile)).catalogUrl;
  await writeJson(catalogFile, {
    enabled: templatesEnabled,
    catalogUrl: catalogUrl || (project ? new URL('/storage/v1/object/public/'+bucket+'/catalog.json',project).href : defaultCatalog),
  });

  const remotePlugin = 'plugins/muty-design/';
  const mcpFile = remotePlugin+'mcp.json';
  const mcp = JSON.parse(await read(mcpFile));
  mcp.mcpServers.muty_design.url = origin+'/design/api/mcp';
  await writeJson(mcpFile,mcp);
  for (const file of ['plugin.json','.codex-plugin/plugin.json']) {
    const filename = remotePlugin+file;
    const plugin = JSON.parse(await read(filename));
    const ui = plugin.interface || plugin.extensions['com.openai'].interface;
    if (plugin.homepage) plugin.homepage = origin+'/';
    if (ui.websiteURL) ui.websiteURL = origin+new URL(ui.websiteURL).pathname;
    ui.supportURL = origin+'/design/support';
    ui.privacyPolicyURL = origin+'/design/privacy';
    ui.termsOfServiceURL = origin+'/design/terms';
    await writeJson(filename,plugin);
  }
  for (const page of ['privacy','terms','support']) {
    const file = 'cloud/'+page+'.html';
    await write(file,(await read(file)).replaceAll(placeholderEmail,email));
  }
  const migrations = 'supabase/migrations/';
  for (const [name,target] of [
    ['20261126120000_muty_remote_oauth_audience.sql',legacyOrigin],
    ['20261126150000_muty_public_mcp_audience.sql',origin],
  ]) {
    const file = migrations+name;
    await write(file,(await read(file)).replace('https://'+placeholderHost,target));
  }
  console.log(`Prepared ${commit} in ${out}`);
} catch (error) {
  await fs.rm(out,{recursive:true,force:true});
  throw error;
}
