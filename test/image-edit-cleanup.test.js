import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { classifyImageEdits } from '../cloud/image-edit-cleanup.js';
import { workAssets } from '../cloud/personal-storage.js';

const id=character=>character.repeat(64);
const data=character=>({assetRef:{kind:'source',sourceId:id(character),imageIndex:0}});

test('image cleanup retains original sources, live canvases and compressed editing history',()=>{
  const references=new Set();
  workAssets({
    document:{pages:[data('a')]},
    studio:{
      sources:[{id:id('b'),imageEdit:true},{id:id('c')}],
      archive:gzipSync(JSON.stringify({
        draftHistory:{undo:[data('d')],redo:[data('e')]},
        editorBaseline:data('f'),
      })).toString('base64'),
    },
  },references,{includeEditRegistrations:false});
  assert.deepEqual([...references].sort(),['a','c','d','e','f'].map(id));
});

test('image cleanup waits 48 hours from loss of the last reference and resets reused assets',()=>{
  const now=Date.parse('2026-11-29T19:00:00Z'), grace=48*60*60*1000;
  const rows=[
    {asset_id:id('a'),unreferenced_since:new Date(now-grace).toISOString()},
    {asset_id:id('b'),unreferenced_since:new Date(now-grace+1).toISOString()},
    {asset_id:id('c'),unreferenced_since:null},
    {asset_id:id('d'),unreferenced_since:new Date(now-grace-1000).toISOString()},
    {asset_id:id('e'),unreferenced_since:new Date(now-grace-1000).toISOString(),image_edit:false},
  ];
  assert.deepEqual(classifyImageEdits(rows,new Set([id('d'),id('e')]),now),{
    adoptedUploads:[id('e')],referencedAgain:[id('d')],newlyUnused:[id('c')],expired:[id('a')],
  });
});
