import test from 'node:test';
import assert from 'node:assert/strict';
import {gzipSync,gunzipSync} from 'node:zlib';
import {historyLifetime,pruneHistory,rememberEdit,applyHistory,historyTarget} from '../server/edit-history.js';
import {planLocalHistory} from '../server/store.js';
import {planHistoryCleanup,sweepHistory} from '../cloud/history-retention.js';
import {ownerReferences,classifyImageEdits} from '../cloud/image-edit-cleanup.js';

const id=c=>c.repeat(64);
const start=Date.parse('2026-01-01T00:00:00Z');
const at=new Date(start).toISOString();
const end=start+historyLifetime;
const ref=c=>({assetRef:{kind:'source',sourceId:id(c)}});
const source=c=>({id:id(c),type:'image',mime:'image/jpeg',content:'',origin:{title:c},title:c});
const archive=value=>gzipSync(JSON.stringify(value)).toString('base64');
const row=()=>({id:'w',owner_id:'o',updated_at:at,revision:3,document:{pages:[ref('a')]},
 studio:{sources:[...'abcdef'].map(source),selectedSourceIds:[id('b')],outlineUndo:ref('c'),
  archive:archive({draftHistory:{undo:[{draft:ref('d'),at}],redo:[{draft:ref('e'),at}]},
    editorBaseline:ref('d'),ratioLayouts:{anchor:[ref('f')]}})}});

test('At seven days undo, redo, original and outline expire together, retaining current pages, uploads and alternate layouts',()=>{
 const input=row(),copy=structuredClone(input);
 assert.deepEqual(planHistoryCleanup(input,end-1).released,[]);
 const {studio,released}=planHistoryCleanup(input,end);
 assert.deepEqual(released,['c','d','e'].map(id));
 assert.deepEqual(JSON.parse(gunzipSync(Buffer.from(studio.archive,'base64'))),{ratioLayouts:{anchor:[ref('f')]}});
 assert.equal(studio.outlineUndo,undefined);
 assert.deepEqual(input,copy);
 assert.deepEqual(planHistoryCleanup({...input,studio},end+1).released,[]);
});
test('Saved history keeps ten states and timestamps a newly created redo state',()=>{
 const project={draft:{i:0}};
 for(let i=1;i<=15;i++)rememberEdit(project,{i});
 assert.equal(project.draftHistory.undo.length,10);
 project.draftHistory.undo.at(-1).at=at;
 applyHistory(project,'undo_edit',historyTarget(project,'undo_edit'));
 assert.equal(project.draft.i,14);
 assert.notEqual(project.draftHistory.redo[0].at,at);
 pruneHistory(project,Date.now()+historyLifetime+1);
 assert.equal(project.draftHistory,undefined);
 assert.equal(project.editorBaseline,undefined);
});
test('Desktop maintenance preserves live, manually uploaded and recent assets through the grace period',()=>{
 const p={draft:ref('a'),updatedAt:at,designAssets:[{id:id('a'),generated:true},{id:id('b'),generated:true},{id:id('c'),name:'upload'}]};
 assert.deepEqual(planLocalHistory(p,end),[]);
 assert.deepEqual(planLocalHistory(p,end+48*3600000-1),[]);
 assert.deepEqual(planLocalHistory(p,end+48*3600000),[id('b')]);
 p.draft=[ref('a'),ref('b')];
 assert.deepEqual(planLocalHistory(p,end+49*3600000),[]);
});
test('Other works, templates, public links and editor sessions independently prevent deletion after the grace period',async()=>{
 const library=[{key:'tpl-test',value:ref('c')},{key:'share:w',value:{pages:[ref('d')]}},
  {key:'image-history:s',value:{expiresAt:new Date(end+1).toISOString(),assetIds:[id('e')]}}];
 const db={from(table){let data=table==='muty_remote_works'?[{document:ref('a'),studio:{archive:archive(ref('b'))}}]:library;
 return {select(){return this},eq(){return this},like(_,prefix){data=data.filter(r=>r.key.startsWith(prefix.slice(0,-1)));return this},order(){return this},limit(){return {data}}};}};
 const live=await ownerReferences(db,'o',end);
 const tickets=[...'abcdef'].map(c=>({asset_id:id(c),image_edit:true,unreferenced_since:at}));
 assert.deepEqual(classifyImageEdits(tickets,live,end).expired,[id('f')]);
});
test('A failed queue write leaves the original history intact',async()=>{
 let writes=0;
 const db={from(){return {select(){return this},not(){return this},or(){return this},order(){return this},limit(){return {data:[row()]}},
  upsert(){throw Error('offline')},update(){writes++;return this}}}};
 assert.equal((await sweepHistory(db,end)).failed,1);
 assert.equal(writes,0);
});

test('An edit between scanning and saving prevents the maintenance update',async()=>{
 const original=row(), constraints={},events=[];
 const db={from(){return {
   select(){return this},not(){return this},or(){return this},order(){return this},limit(){return {data:[original]}},
   upsert(rows){events.push('queue');assert.ok(rows.every(r=>r.unreferenced_since===null&&r.image_edit));return {data:null}},
   update(payload){assert.deepEqual(Object.keys(payload),['studio']);events.push('update');return this},
   eq(field,value){constraints[field]=value;return this},maybeSingle(){return {data:null}}
 }}};
 const result=await sweepHistory(db,end);
 assert.deepEqual(events,['queue','update']);
 assert.deepEqual(constraints,{owner_id:'o',id:'w',revision:3,updated_at:at});
 assert.equal(result.checked,0);
 assert.deepEqual(original,row());
});

test('Desktop cleanup on disk leaves current art, template copies, source uploads and revision unchanged',async t=>{
 const fs=await import('node:fs/promises');
 const {tmpdir}=await import('node:os');
 const {join}=await import('node:path');
 const {randomUUID}=await import('node:crypto');
 const {execFileSync}=await import('node:child_process');
 const root=await fs.mkdtemp(join(tmpdir(),'muty-history-'));
 t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const key=randomUUID(),dir=join(root,'projects',key);
 const assets=join(dir,'design-assets'),library=join(root,'template-library','assets');
 for(const folder of [assets,library])await fs.mkdir(folder,{recursive:true});
 const project={id:key,revision:25,updatedAt:at,draft:ref('a'),draftHistory:{undo:[{draft:ref('b'),at}],redo:[]},
  designAssets:[{id:id('a'),generated:true},{id:id('b'),name:'Template artwork'},{id:id('c'),name:'Original upload'}]};
 await fs.writeFile(join(dir,'project.json'),JSON.stringify(project));
 for(const asset of project.designAssets)await fs.writeFile(join(assets,asset.id+'.png'),'image');
 await fs.writeFile(join(library,id('b')+'.png'),'template');
 const run=now=>execFileSync(process.execPath,['--input-type=module','-e',
   "import {sweepLocalHistory} from './server/store.js';await sweepLocalHistory("+now+");"],{env:{...process.env,CONTENT_STUDIO_HOME:root}});
 run(end);
 assert.equal((await fs.readdir(assets)).length,3);
 run(end+48*3600000);
 assert.deepEqual((await fs.readdir(assets)).sort(),[id('a')+'.png',id('c')+'.png']);
 assert.equal(await fs.readFile(join(library,id('b')+'.png'),'utf8'),'template');
 const saved=JSON.parse(await fs.readFile(join(dir,'project.json')));
 assert.equal(saved.revision,25);
 assert.equal(saved.draftHistory,undefined);
 assert.deepEqual(saved.draft,project.draft);
});
