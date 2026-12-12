import sharp from 'sharp';
import {imageNode} from './canvas-templates.js';
import {storeTemplateAsset,templateImage} from './template-library.js';

// Generate matching photo panels together, then persist each as its own asset.
// The editor receives ordinary unlocked Image objects, never a flattened grid.
export async function addOutlineImages(page, snapshot, index, style, signal, {imageGenerator,runDir}) {
  const panels=page.scene.images;
  for(const {box} of panels) if(box.left+box.width>(page.canvas.width||1080)||box.top+box.height>(page.canvas.height||1440)) throw Error('image_area_outside_canvas');
  const columns=Math.ceil(Math.sqrt(panels.length)),rows=Math.ceil(panels.length/columns);
  const visual=structuredClone(snapshot);visual.sources=[];
  visual.draft.slides[index]={...visual.draft.slides[index],title:'',body:'',note:'',sourceIds:[],canvas:undefined};
  const descriptions=panels.map((p,i)=>`Row ${Math.floor(i/columns)+1}, column ${i%columns+1}: ${p.brief}`).join('\n');
  const result=await imageGenerator(visual,{prompt:`Generate a contact sheet with ${columns} columns and ${rows} rows that will be cut into separate visual assets. Use equal square cells, with no gaps, borders, text, or numbers. Keep each subject entirely within its own cell with 10% clearance on each side. Follow the specified subjects, media, and backgrounds for each cell without substituting other objects or photographic styles. Style: ${style}. Cell requirements:\n${descriptions}
Fill unused cells with the same background color. The program will slice the image along exact grid divisions. Do not render a post layout.`,slideIndex:index,backgroundOnly:true,generateImage:true,templateId:'magazine'},signal,{runDir,imageAspect:`${columns}:${rows}`,assetOnly:true,referenceImages:snapshot.sources.filter(s=>snapshot.selectedSourceIds?.includes(s.id)).flatMap(s=>s.images).slice(0,2)});
  signal?.throwIfAborted();
  if(!result.image?.data) throw Error('artwork_not_generated');
  const sheet=await sharp(Buffer.from(result.image.data,'base64')).resize(columns*512,rows*512,{fit:'fill'}).png().toBuffer();
  const nodes=[];
  for(const [i,{box}] of panels.entries()) {
    signal?.throwIfAborted();
    const bytes=await sharp(sheet).extract({left:(i%columns)*512,top:Math.floor(i/columns)*512,width:512,height:512}).png().toBuffer();
    const id=await storeTemplateAsset(bytes),node=imageNode({kind:'design',id},512,512),scale=Math.max(box.width/512,box.height/512);
    Object.assign(node,{name:`Artwork ${i+1}`,left:box.left,top:box.top,width:box.width/scale,height:box.height/scale,scaleX:scale,scaleY:scale,cropX:(512-box.width/scale)/2,cropY:(512-box.height/scale)/2,locked:false});
    page.assets[JSON.stringify(node.assetRef)]=await templateImage(node.assetRef);nodes.push(node);
  }
  page.canvas.objects.unshift(...nodes);
}
