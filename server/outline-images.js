import sharp from 'sharp';
import {imageNode} from './canvas-templates.js';
import {storeTemplateAsset,templateImage} from './template-library.js';

// Generate matching photo panels together, then persist each as its own asset.
// The editor receives ordinary unlocked Image objects, never a flattened grid.
export async function addOutlineImages(page, snapshot, index, style, signal, {imageGenerator,runDir}) {
  const panels=page.scene.images;
  for(const {box} of panels) if(box.left+box.width>(page.canvas.width||1080)||box.top+box.height>(page.canvas.height||1440)) throw Error('配图区域超出画布');
  const columns=Math.ceil(Math.sqrt(panels.length)),rows=Math.ceil(panels.length/columns);
  const visual=structuredClone(snapshot);visual.sources=[];
  visual.draft.slides[index]={...visual.draft.slides[index],title:'',body:'',note:'',sourceIds:[],canvas:undefined};
  const descriptions=panels.map((p,i)=>`第${Math.floor(i/columns)+1}行第${i%columns+1}列：${p.brief}`).join('\n');
  const result=await imageGenerator(visual,{prompt:`生成用于分切为独立视觉素材的拼版，${columns}列×${rows}行，每格完全等大正方形、无间隙、无边框、无文字和编号。每个主体完整置于对应格内，距离格边保留10%空间，不跨格。每格的主体、媒介和背景严格依据逐格要求，不能擅自替换为其他物体或摄影风格。风格：${style}。逐格要求：\n${descriptions}。如有空格只画同色背景。此图将被程序严格按等分网格切成独立素材文件，不生成帖子版式。`,slideIndex:index,backgroundOnly:true,generateImage:true,templateId:'magazine'},signal,{runDir,imageAspect:`${columns}:${rows}`,assetOnly:true,referenceImages:snapshot.sources.filter(s=>snapshot.selectedSourceIds?.includes(s.id)).flatMap(s=>s.images).slice(0,2)});
  signal?.throwIfAborted();
  if(!result.image?.data) throw Error('未生成实际配图，原稿保持不变');
  const sheet=await sharp(Buffer.from(result.image.data,'base64')).resize(columns*512,rows*512,{fit:'fill'}).png().toBuffer();
  const nodes=[];
  for(const [i,{box}] of panels.entries()) {
    signal?.throwIfAborted();
    const bytes=await sharp(sheet).extract({left:(i%columns)*512,top:Math.floor(i/columns)*512,width:512,height:512}).png().toBuffer();
    const id=await storeTemplateAsset(bytes),node=imageNode({kind:'design',id},512,512),scale=Math.max(box.width/512,box.height/512);
    Object.assign(node,{name:`独立配图 ${i+1}`,left:box.left,top:box.top,width:box.width/scale,height:box.height/scale,scaleX:scale,scaleY:scale,cropX:(512-box.width/scale)/2,cropY:(512-box.height/scale)/2,locked:false});
    page.assets[JSON.stringify(node.assetRef)]=await templateImage(node.assetRef);nodes.push(node);
  }
  page.canvas.objects.unshift(...nodes);
}
