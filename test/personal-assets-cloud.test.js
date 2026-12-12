import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import sharp from 'sharp';

test('configured material library lists and reads Supabase assets without the local library',async()=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'muty-cloud-assets-'));
  process.env.CONTENT_STUDIO_HOME=root;
  process.env.MUTY_PERSONAL_ASSET_URL='https://fixture.supabase.co/storage/v1/object/public/lex-materials/personal-assets/v1/';
  const {listPersonalAssets,personalAssetPreview,importPersonalAsset}=await import('../server/personal-assets.js');
  const original=globalThis.fetch;
  try{
    const png=await sharp({create:{height:12,width:16,channels:4,background:'#12aaff'}}).png().toBuffer();
    const sha256=createHash('sha256').update(png).digest('hex');
    const ref={path:'objects/'+sha256+'.png',sha256,bytes:png.length};
    const item={id:'a'.repeat(64),name:'Cloud sample image',category:'photos',source:'https://example.com/source',license:'CC0',files:{original:ref,still:ref,thumbnail:ref}};
    globalThis.fetch=async url=>{
      assert.equal(url.host,'fixture.supabase.co');
      assert.match(url.pathname,/\/public\/lex-materials\/personal-assets\/v1\//);
      if(url.pathname.endsWith('/catalog.json'))return Response.json({version:1,items:[item]});
      assert.ok(url.pathname.endsWith(ref.path));
      return new Response(png);
    };
    const data=await listPersonalAssets({category:'photos',query:'Cloud'});
    assert.equal(data.total,1);
    assert.equal(data.items[0].files,undefined);
    assert.match((await personalAssetPreview(item.id)).dataUrl,/^data:image\/png;base64,/);
    const project={id:'1'.repeat(36)};
    const inserted=await importPersonalAsset(project,item.id);
    assert.equal(inserted.asset.attribution.license,'CC0');
    assert.equal(inserted.still.width,16);
    await assert.rejects(fs.access(path.join(root,'personal-assets')), {code:'ENOENT'});
  }finally{
    globalThis.fetch=original;
    await fs.rm(root,{recursive:true,force:true});
  }
});
