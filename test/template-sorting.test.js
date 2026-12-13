import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
process.env.CONTENT_STUDIO_HOME=await fs.mkdtemp(path.join(os.tmpdir(),'template-sort-'));
const {filterTemplates,listTemplates,templatePreference,templateRoot}=await import('../server/template-library.js');
const {cloudLibrary}=await import('../server/template-cloud.js');
cloudLibrary.metadata=async()=>({templates:[],enabled:false});
after(()=>fs.rm(process.env.CONTENT_STUDIO_HOME,{recursive:true,force:true}));
const id=n=>'tpl-00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const prefFile=path.join(templateRoot,'preferences.json');
await fs.mkdir(path.join(templateRoot,'entries'),{recursive:true});
for(const [n,date,extra] of [[1,'2025-01-01',{}],[2,'2026-01-01',{}],[3,'2024-01-01',{featured:true}],[4,'invalid',{}]]) {
 await fs.writeFile(path.join(templateRoot,'entries',id(n)+'.json'),JSON.stringify({id:id(n),name:'SortFixture',origin:'personal',createdAt:date,updatedAt:'2030-01-01',variants:[{id:'v',name:'page',kind:'cover'}],...extra}));
}
const own=r=>r.templates.filter(t=>t.name==='SortFixture').map(t=>t.id);
test('mine: creation descending, invalid dates last, edits do not reorder; search ties retain order',async()=>{
 assert.deepEqual(own(await listTemplates({tab:'mine'})),[id(2),id(1),id(3),id(4)]);
 assert.deepEqual(own(await listTemplates({tab:'mine',query:'SortFixture'})),[id(2),id(1),id(3),id(4)]);
});
test('recommended: an empty public catalog never substitutes personal, featured or built-in templates',async()=>{
 const p=path.join(templateRoot,'entries',id(1)+'.json');const entry=JSON.parse(await fs.readFile(p));entry.publishedAt='2027-01-01';await fs.writeFile(p,JSON.stringify(entry));
 assert.deepEqual((await listTemplates({tab:'recommended'})).templates,[]);
 assert.deepEqual((await listTemplates({tab:'recommended',query:'SortFixture'})).templates,[]);
});
test('recommended: newer uploads stay within their ratio group',async()=>{
 const previous=cloudLibrary.metadata;
 const fixtures=[
  {id:'cloud-wide-new',ratio:'16:9',publishedAt:'2030-01-01'},
  {id:'cloud-default-old',ratio:'3:4',publishedAt:'2025-01-01'},
  {id:'cloud-wide-old',ratio:'16:9',publishedAt:'2024-01-01'},
  {id:'cloud-default-new',ratio:'3:4',publishedAt:'2029-01-01'},
  {id:'cloud-square',ratio:'1:1',publishedAt:'2022-01-01'},
 ];
 cloudLibrary.metadata=async()=>({templates:fixtures.map(item=>({...item,origin:'cloud',sourceId:id(1),name:'RatioOrderFixture',variants:[]})),enabled:true});
 try{
  const query='RatioOrderFixture';
  const ids=async args=>(await listTemplates({tab:'recommended',query,...args})).templates.map(item=>item.id);
  assert.deepEqual(await ids(),['cloud-default-new','cloud-default-old','cloud-square','cloud-wide-new','cloud-wide-old']);
  assert.deepEqual((await ids({ratio:'16:9'})).slice(0,2),['cloud-wide-new','cloud-wide-old']);
 }finally{cloudLibrary.metadata=previous;}
});
test('favorites: newest action first, timestamp persistence, idempotence, unfavorite and refavorite',async()=>{
 await fs.writeFile(prefFile,JSON.stringify({favorites:[id(1),id(2)],recent:[]}));
 assert.deepEqual(own(await listTemplates({tab:'favorites'})),[id(1),id(2)]);
 await templatePreference({templateId:id(3),favorite:true});
 assert.deepEqual(own(await listTemplates({tab:'favorites'})),[id(3),id(1),id(2)]);
 const before=JSON.parse(await fs.readFile(prefFile));
 await templatePreference({templateId:id(3),favorite:true});
 assert.deepEqual(JSON.parse(await fs.readFile(prefFile)),before);
 await templatePreference({templateId:id(1),favorite:false});
 await templatePreference({templateId:id(1),favorite:true});
 assert.deepEqual(own(await listTemplates({tab:'favorites'})),[id(1),id(3),id(2)]);
 assert.deepEqual(own(await listTemplates({tab:'favorites',query:'SortFixture'})),[id(1),id(3),id(2)]);
});

test('mine: a newer 4:5 template sorts before older 3:4 and 16:9 templates',()=>{
 const templates=[
  {id:id(11),ratio:'3:4',createdAt:'2026-11-20',publishedAt:'2027-01-01'},
  {id:id(12),ratio:'16:9',createdAt:'2026-11-22'},
  {id:id(13),ratio:'4:5',createdAt:'2026-11-30'},
 ].map(template=>({...template,origin:'imported',variants:[]}));
 assert.deepEqual(filterTemplates(templates,{favorites:[],recent:[]},{tab:'mine'}).map(t=>t.id),[id(13),id(12),id(11)]);
});

test('favorites: date ordering is independent of canvas ratio and works with search',()=>{
 const templates=[{id:id(11),ratio:'3:4'},{id:id(12),ratio:'16:9'},{id:id(13),ratio:'4:5'}]
   .map(template=>({...template,name:'Fixture',origin:'cloud',variants:[]}));
 const favorites=templates.map(t=>t.id),favoriteTimes={[id(12)]:'2026-11-28',[id(13)]:'2026-11-30'};
 assert.deepEqual(filterTemplates(templates,{favorites,favoriteTimes,recent:[]},{tab:'favorites',query:'Fixture',ratio:'3:4'}).map(t=>t.id),
   [id(13),id(12),id(11)]);
});

test('cloud and desktop recommendations keep only published catalog entries, including in searches',async()=>{
 const {studioAction}=await import('../cloud/studio.js');
 const {library}=await import('../cloud/backend.js');
 const original=library.metadata;
 const item={id:'cloud-'+id(1),origin:'cloud',name:'SortFixture',ratio:'3:4',variants:[{id:'v'}]};
 library.metadata=async()=>({templates:[item]});
 try{
  const reads=[];
  const user={client:{from:()=>({select:()=>({like:(_,pattern)=>{reads.push(pattern);return {data:[]};}})})}};
  const args={tab:'recommended',query:'SortFixture',pageCount:1};
  assert.deepEqual((await studioAction(user,'template_list',args)).templates.map(t=>t.id),[item.id]);
  assert.deepEqual(reads,['pref:%']);
  const mixed=['personal','saved','imported','ai','builtin'].map(origin=>({...item,id:origin,origin}));
  const pref={favorites:['saved',item.id],recent:['imported']};
  assert.deepEqual(filterTemplates([item,...mixed],pref,args).map(t=>t.id),[item.id]);
  assert.deepEqual(filterTemplates([item,...mixed],pref,{tab:'recent'}).map(t=>t.id),['imported']);
 }finally{library.metadata=original;}
});
