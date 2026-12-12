import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';

process.env.CONTENT_STUDIO_HOME = await fs.mkdtemp(path.join(os.tmpdir(), 'muty-restyle-edit-'));
const {action} = await import('../server/service.js');
const {loadProject} = await import('../server/store.js');
const {startRestyle, stopRestyles} = await import('../server/template-restyle.js');

test.after(async () => {
  stopRestyles();
  await fs.rm(process.env.CONTENT_STUDIO_HOME, {recursive:true, force:true});
});

test('Deck restyle previews are read-only and committed restyles support undo and redo', {timeout:15000}, async () => {
  const created = await action('canvas_new', {title:'Keep original draft'});
  const draft = structuredClone(created.draft);
  draft.slides = ['First page', 'Second page'].map((text, index) => ({
    ...structuredClone(draft.slides[0]),
    title:text,
    canvas:{version:1,width:1080,height:1440,objects:[
      {id:'title-'+index,type:'Textbox',binding:'title',text,left:80,top:100,width:800,height:100,fontSize:60},
    ]},
  }));
  const original = await action('edit', {id:created.id, revision:created.revision, draft});
  const {jobId} = startRestyle(await loadProject(original.id), {
    templateId:'journal', scope:'deck', references:['data:image/png;base64,AA=='],
  }, async ({prompt}) => ({
    background:'#efe7da', panels:[],
    placements:[{id:prompt.includes('title-0')?'title-0':'title-1',
      x:120,y:260,w:800,h:150,ink:'#122334',size:60,bold:true,font:'PingFang SC',align:'left'}],
  }));
  let result;
  do {
    await delay(20);
    result = await action('template_restyle_status', {id:original.id, jobId});
  } while (result.state === 'running');
  assert.equal(result.state, 'ready', result.error);
  assert.equal(result.pages.length, 2);
  assert.deepEqual((await loadProject(original.id)).draft, original.draft);

  const next = structuredClone(original.draft);
  for (const page of result.pages) next.slides[page.slideIndex].canvas = page.canvas;
  const applied = await action('edit', {id:original.id, revision:original.revision, draft:next, restyleJobId:jobId});
  assert.deepEqual(applied.draft.slides.map(s=>s.title), original.draft.slides.map(s=>s.title));
  assert.ok(applied.draft.slides.every(s=>s.canvas.background==='#efe7da'));
  await assert.rejects(action('edit', {id:original.id, revision:applied.revision, draft:next, restyleJobId:jobId}), {message:"template_preview_expired"});
  const undone = await action('undo_edit', {id:original.id, revision:applied.revision});
  assert.deepEqual(undone.draft, original.draft);
  const redone = await action('redo_edit', {id:original.id, revision:undone.revision});
  assert.deepEqual(redone.draft, applied.draft);
});
