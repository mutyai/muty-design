import test from 'node:test';
import assert from 'node:assert/strict';
import {finishWorkflow,studioAction} from '../cloud/studio.js';

test('cloud image import saves ordered editable pages only after confirmation',async()=>{
  const records=new Map();
  const user={id:'account',client:{from(table){
    assert.equal(table,'muty_studio_library');
    let key;
    return {
      select(){return this;},
      eq(field,value){if(field==='key')key=value;return this;},
      async maybeSingle(){return {data:records.has(key)?{value:structuredClone(records.get(key))}:null};},
      async upsert(row){records.set(row.key,structuredClone(row.value));return {};},
      update(value){return {eq(_field,id){return {eq(_status,expected){return {select(){return {async maybeSingle(){
        if(records.get(id)?.status!==expected)return {data:null};
        records.set(id,structuredClone(value.value));return {data:{key:id}};
      }};}};}};}};},
    };
  }}};
  const source={id:'a'.repeat(64),title:'poster.png',mime:'image/png',images:[0],content:''};
  await assert.rejects(studioAction(user,'template_image_start',{sources:Array(11).fill(source),ratio:'16:9'}));
  const job=await studioAction(user,'template_image_start',{sources:[source,{...source,id:'b'.repeat(64),title:'second.jpg',mime:'image/jpeg'}],ratio:'16:9',name:'Poster'});
  const identity={workId:job.id,jobId:job.id,revision:0};
  const canvas={version:1,width:1920,height:1080,objects:[
    {type:'Textbox',id:'headline',text:'Editable headline',binding:'title',left:100,top:100,width:900,height:120},
  ]};
  await assert.rejects(finishWorkflow(user,{...identity,canvases:[canvas]}),/exactly 2/);
  await assert.rejects(finishWorkflow(user,{...identity,canvases:[canvas,{...canvas,objects:[]}]}),/editable text/);
  await assert.rejects(finishWorkflow(user,{...identity,canvases:[canvas,{...canvas,width:1080,height:1440}]}),/dimensions/);
  const second={...canvas,objects:[{...canvas.objects[0],text:'Second page'}]};
  await finishWorkflow(user,{...identity,canvases:[canvas,second]});
  const preview=await studioAction(user,'template_image_status',{jobId:job.id});
  assert.deepEqual(preview.pages.map(p=>p.canvas.objects[0].text),['Editable headline','Second page']);
  assert.equal(records.has('tpl-'+job.id),false);
  const template=await studioAction(user,'template_image_save',{jobId:job.id,name:'Saved poster'});
  assert.equal(template.ratio,'16:9');
  assert.equal(template.variants.length,2);
  assert.equal(template.name,'Saved poster');
  assert.equal((await studioAction(user,'template_image_save',{jobId:job.id})).id,template.id);
});

test('browser outline persists its media plan and keeps photo attribution with the source on reopen',async()=>{
  const workId=crypto.randomUUID(),jobId=crypto.randomUUID(),sourceId='b'.repeat(64);
  const canvas={version:1,width:1080,height:1440,background:'#ffffff',objects:[]};
  let row={id:workId,title:'Harbor',revision:1,document:{pages:[canvas]},
    studio:{hasDraft:false,creation:{prompt:'Find an archival photograph of Rotterdam harbor',pageCount:1},job:{type:'outline',execution:'browser',id:jobId,status:'running'}}};
  const user={id:'author',client:{from(){
    let patch;
    return {update(value){patch=value;return this;},eq(){return this;},select(){return this;},
      async maybeSingle(){if(patch)row={...row,...structuredClone(patch)};return {data:structuredClone(row)};}};
  }}};
  const artwork={mode:'search',query:'Rotterdam harbor',fallback:'Rotterdam',searchRequest:'Find an archival photograph of Rotterdam harbor'};
  await finishWorkflow(user,{workId,jobId,revision:1,outline:{title:'Harbor',caption:'A port visit',tags:[],researchSources:[{title:'Port information',url:'https://example.com/harbor'}],
    pages:[{title:'Rotterdam',body:'At the harbor',visual:'Use an archival image',expression:'editorial',artwork}]}});
  const {artworkKey}=await import('../cloud/artwork-plan.js');
  assert.equal(row.studio.outline.artworkKey,await artworkKey(row.studio.outline,row.studio.creation));
  assert.deepEqual(row.studio.outline.pages[0].artwork,artwork);
  assert.equal(row.studio.outline.researchSources[0].url,'https://example.com/harbor');
  row.studio.job={type:'outline-render',execution:'browser',id:jobId,status:'running'};
  const image={type:'Image',id:'port',name:'Port',left:30,top:60,width:100,height:100,assetRef:{kind:'source',sourceId,imageIndex:0}};
  const source='https://commons.wikimedia.org/?curid=23';
  await finishWorkflow(user,{workId,jobId,revision:2,artwork:[artwork],artworkSourceIds:[sourceId],
    artworkAssets:[{sourceId,title:'Rotterdam',author:'Example',license:'CC BY 4.0',source}],canvases:[{...canvas,objects:[image]}]});
  const reopened=await studioAction(user,'get',{id:workId});
  assert.equal(reopened.outline.pages[0].artworkSourceId,sourceId);
  assert.equal(reopened.sources[0].attribution,'Example · CC BY 4.0 · '+source);
  assert.deepEqual(reopened.draft.slides[0].canvas.objects.map(o=>o.type),['Image']);
  // Older saved works still carry the previously inserted credit textbox.
  row.studio.sources=[];
  row.document.pages[0].objects.push({type:'Textbox',name:'Photo credit',text:'Legacy author · CC0 · '+source});
  const older=await studioAction(user,'get',{id:workId});
  assert.equal(older.sources[0].attribution,'Legacy author · CC0 · '+source);
  assert.deepEqual(older.draft.slides[0].canvas.objects.map(o=>o.type),['Image']);
  row.studio.job.missingPhotoPages=[1];
  const recovered=await studioAction(user,'get',{id:workId});
  assert.deepEqual(recovered.outline.pages[0].artwork,artwork);
  delete row.studio.outline.pages[0].artworkSourceId;
  const missing=await studioAction(user,'get',{id:workId});
  assert.equal(missing.outline.pages[0].artwork,undefined);

});

test('running ratio previews retain the requested page count before canvases are saved',async()=>{
  const id=crypto.randomUUID();
  const jobs=new Map();
  const canvas={version:1,width:1080,height:1350,background:'#ffffff',objects:[]};
  const row={id,title:'Five pages',revision:1,document:{pages:Array(5).fill(canvas)},studio:{}};
  const user={id:'author',client:{from(){
    let key;
    return {
      select(){return this;},
      eq(field,value){if(field==='key')key=value;return this;},
      async maybeSingle(){return {data:key?{value:jobs.get(key)}:structuredClone(row)};},
      async upsert({key,value}){jobs.set(key,value);return {};},
    };
  }}};
  for(const [scope,total] of [['deck',5],['page',1]]){
    const job=await studioAction(user,'canvas_reflow_start',{id,revision:1,execution:'browser',executionModel:{provider:'custom-test',model:'saved-model'},scope,slideIndex:2});
    assert.equal(job.total,total);
    const saved=[...jobs.values()].find(value=>value.id===job.jobId);
    assert.deepEqual(saved.executionModel,{provider:'custom-test',model:'saved-model'});
    const status=await studioAction(user,'template_restyle_status',{id,jobId:job.jobId});
    assert.equal(status.state,'running');
    assert.equal(status.total,total);
    assert.equal(status.completed,0);
    assert.equal(status.page,scope==='deck'?1:3);
  }
});

test('work covers backfill from the first page and survive edits outside the cover',async()=>{
  const id=crypto.randomUUID();
  const canvas={version:1,width:1080,height:1440,background:'#ffffff',objects:[]};
  let row={id,title:'Two pages',revision:1,updated_at:'2026-12-05T00:00:00Z',
    document:{pages:[canvas,{...canvas,background:'#222222'}]},studio:{}};
  const queries=[];
  const user={id:'author',client:{from(){
    let fields,patch,revision;
    return {
      select(value){fields=value;return this;},
      eq(field,value){if(field==='revision')revision=value;return this;},
      order(){return this;},or(){return this;},
      async limit(count){queries.push({fields,count});return {data:[{id,title:row.title,revision:row.revision}]};},
      async in(_field,ids){
        queries.push({fields,ids});
        return {data:[{id,revision:row.revision,coverKey:row.document.coverKey,
          ...(fields.includes('canvas:')?{canvas:row.document.pages[0]}:{thumbnail:row.document.coverThumbnail})}]};
      },
      update(value){patch=value;return this;},
      async maybeSingle(){
        if(patch){if(revision!==row.revision)return {data:null};row={...row,...structuredClone(patch)};}
        return {data:structuredClone(row)};
      },
    };
  }}};
  const recent=await studioAction(user,'recent_works');
  assert.equal(queries[0].count,5);
  assert.equal(recent[0].coverVersion,'r1');
  assert.doesNotMatch(queries[0].fields,/coverThumbnail|outlinePage/);
  const [page]=await studioAction(user,'work_cover_pages',{ids:[id]});
  assert.equal(page.canvas.background,'#ffffff');
  const thumbnail='data:image/webp;base64,'+Buffer.from('RIFF0000WEBP').toString('base64');
  assert.deepEqual(await studioAction(user,'work_cover_put',{id,version:page.version,thumbnail}),{saved:true});
  assert.equal(row.revision,1);
  assert.equal(row.updated_at,'2026-12-05T00:00:00Z');
  const before=(await studioAction(user,'work_covers',{ids:[id]}))[0];
  assert.equal(before.thumbnail,thumbnail);
  assert.doesNotMatch(queries.at(-1).fields,/pages/);

  const project=await studioAction(user,'get',{id});
  const draft=structuredClone(project.draft);
  draft.slides[1].canvas.background='#333333';
  const edited=await studioAction(user,'edit',{id,revision:project.revision,draft});
  assert.equal(edited.coverVersion,before.version);
  assert.equal(edited.hasCover,true);
  assert.equal(edited.coverThumbnail,undefined);

  draft.slides[0].canvas.background='#444444';
  const changed=await studioAction(user,'edit',{id,revision:edited.revision,draft});
  assert.notEqual(changed.coverVersion,before.version);
  assert.equal(changed.hasCover,false);
  assert.deepEqual(await studioAction(user,'work_cover_put',{id,version:before.version,thumbnail}),{saved:false});
});

test('selected home template reaches planning and rejects unrelated final canvases across hosts',async()=>{
  const {readWorkflow}=await import('../cloud/studio.js');
  for(const execution of ['browser','codex']){
    const id=crypto.randomUUID(),templateId='tpl-'+crypto.randomUUID();
    const master={version:1,width:1080,height:1440,background:'#123AB9',objects:[
      {type:'Rect',id:'panel',fill:'#FFCF36',left:55,top:45,width:200,height:40},
      {type:'Textbox',id:'title',text:'Sample only',binding:'title',fill:'#FFFAE9',fontSize:72,left:56,top:120,width:900,height:100}
    ]};
    let row={id,title:'New post',revision:1,document:{pages:[]},studio:{hasDraft:false,
      creation:{prompt:'Compare farm costs',templateId,ratio:'3:4',pageCount:1}}};
    const user={id:'author',client:{from(table){
      let patch;
      return {update(value){patch=value;return this;},eq(){return this;},select(){return this;},
        async maybeSingle(){
          if(table==='muty_studio_library')return {data:{value:{name:'Private master',variants:[{canvas:master}]}}};
          if(patch)row={...row,...structuredClone(patch)};
          return {data:structuredClone(row)};
        }};
    }}};
    const begin=async action=>{
      await studioAction(user,action,{id,revision:row.revision,execution});
      return readWorkflow(user,id,row.studio.job.id);
    };
    const plan=await begin('outline_generate');
    assert.match(plan.reference.direction,/#123AB9/);
    assert.ok(!plan.reference.direction.includes('Sample only'));
    await finishWorkflow(user,{workId:id,revision:row.revision,jobId:plan.job.id,outline:{
      title:'Farm',caption:'Costs',tags:[],pages:[{title:'Farm',body:'',visual:'Title',expression:'editorial'}]
    }});
    const render=await begin('outline_render');
    assert.equal(render.reference.variants[0].guide.titleInk,'#FFFAE9');
    const submit=canvas=>finishWorkflow(user,{workId:id,revision:render.revision,jobId:render.job.id,canvases:[canvas]});
    const result=structuredClone(master);
    result.objects[1].text='Farm';
    await assert.rejects(submit({...result,background:'#F6F2E5'}),/restyled_reference_mismatch/);
    assert.equal(row.document.pages[0].objects.length,0);
    await submit(result);
    assert.equal(row.document.pages[0].templateId,templateId);
  }
});
