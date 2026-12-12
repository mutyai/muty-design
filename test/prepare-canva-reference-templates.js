// One-time, local adaptation of the user's official Canva PPTX exports.
// The resulting packs stay in the user's private library, never in the builtin catalogue.
import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {canvasObjects,normalizeCanvasDocument} from '../server/canvas-document.js';
const root=path.resolve('test-results/canva-reference');
const definitions=[
  {id:'ui-learning',name:'White UI-inspired learning guide',category:'educational',design:'DAHaT9PY5Wc',title:'White UI-inspired learning guide'},
  {id:'pink-sale',name:'Pink oversized type shopping cover',category:'bold_posters',design:'DAHaT6oezkE',title:'Pink oversized type shopping cover'},
  {id:'memory',name:'Pet notes',category:'lifestyle',design:'DAHaULa7OA8',title:'Pet notes'},
];
function field(o,binding){delete o.binding;delete o.bindingJoin;o.role='decoration';if(binding){o.binding=binding;o.role=['title','body'].includes(binding)?binding:'decoration';}o.styles=[];}
const text=(value,x,y,w,h,size,color,binding,extra={})=>({type:'Textbox',id:randomUUID(),name:binding==='title'?'Page title':binding==='body'?'Page body':'Decorative text',left:x,top:y,width:w,height:h,text:value,fontFamily:'PingFang SC',fontSize:size,fill:color,lineHeight:1.35,splitByGrapheme:true,...(binding?{binding,role:['title','body'].includes(binding)?binding:'decoration'}:{}),...extra});
for(const d of definitions){
  const preview=JSON.parse(await fs.readFile(path.join(root,d.id+'-preview.json'),'utf8'));
  const staged=JSON.parse(await fs.readFile(path.resolve('test-results/canva-import-review/template-library/pptx-previews',preview.importId+'.json'),'utf8'));
  const pkg=staged.package,v=pkg.template.variants[0],nodes=canvasObjects(v.canvas),texts=nodes.filter(o=>typeof o.text==='string');
  // Preserve all original artwork and edit source text into reusable content slots.
  if(d.id==='ui-learning'){
    for(const o of texts){const value=o.text;field(o,o.binding==='title'?'title':value.length>20?'body':undefined);if(o.binding==='body'){o.bindingJoin='concat';o.fontSize=30;o.lineHeight=1.4;}if(/^\d{2}/.test(value))o.text=value.slice(0,2)+' / NOTES';}
  }
  if(d.id==='pink-sale'){
    const bindings={'\u53cc11':'title','\u62a2\u5148\u8d2d':'body','\u591a\u91cd\u60ca\u559c\u7b49\u4f60\u6765':'note'};
    for(const o of texts){const value=o.text;field(o,bindings[value]);if(value.startsWith('* '))o.text='✦ OBSERVE  /  RECORD  /  CREATE';if(value==='\u79d2\u6740！!')o.text='Capture the moment';if(value.startsWith('\u9650\u91cf'))o.text='Make the idea your own';if(value==='\u53cc11\u62a2\u5148\u8d2d')o.text='Introduce a new idea';if(value.startsWith('DUO '))o.text='SHARE / CREATE / INSPIRE';}
    Object.assign(texts.find(o=>o.binding==='title'),{left:100,top:490,width:800,height:340,fontSize:118,textAlign:'center'});
    Object.assign(texts.find(o=>o.binding==='body'),{left:120,top:900,width:840,height:195,fontSize:38,lineHeight:1.35,textAlign:'left'});
    Object.assign(texts.find(o=>o.binding==='note'),{left:115,top:215,width:850,height:70,fontSize:50,fill:'#fff6e0'});
  }
  if(d.id==='memory'){
    const oldBody=texts.filter(o=>o.text.length>20).map(o=>o.text).join('\n');
    const removeText=nodes=>nodes.flatMap(o=>{if(typeof o.text==='string')return [];if(o.objects){o.objects=removeText(o.objects);if(!o.objects.length)return [];}return [o];});v.canvas.objects=removeText(v.canvas.objects);
    v.canvas.objects.push(text('Choosing a cat',120,155,350,220,112,'#bb851b','title',{fontWeight:'bold',stroke:'#28428d',strokeWidth:1.7,paintFirst:'stroke'}),text('LIFE\nNOTES',540,170,430,200,69,'#34b0ed',undefined,{fontFamily:'Arial',fontWeight:'bold',stroke:'#28428d',strokeWidth:1,paintFirst:'stroke'}),text('Small moments worth keeping',135,625,570,90,44,'#30b3ef'),text(oldBody,145,770,600,410,33,'#242424','body'),text('',150,1200,560,74,27,'#587078','note'));
    preview.warnings.push('The heading uses a standard font and preserves the original collage artwork and editable body.');
  }
  v.canvas=normalizeCanvasDocument(v.canvas);
  v.slots=canvasObjects(v.canvas).filter(o=>o.binding).map(o=>({objectId:o.id,field:o.binding,width:o.width,height:o.height}));
  for(const [i,slot]of v.slots.filter(s=>s.field==='body').entries())if(d.id==='ui-learning')slot.height+=12;
  pkg.template={...pkg.template,name:d.name,category:d.category,tags:['Canva','PPTX','Editable',d.category],description:'Adapted from a Canva PowerPoint export. It preserves the original artwork and uses local fonts. See conversion notes for details.',provenance:{provider:'canva',sourceDesignId:d.design,sourceTitle:d.title,method:'official-pptx-export',warnings:preview.warnings.map(w=>typeof w==='string'?w:w.message)}};
  await fs.writeFile(path.join(root,d.id+'.studio-template.json'),JSON.stringify(pkg));
  console.log(JSON.stringify({name:d.name,category:d.category,slots:v.slots.length,images:Object.keys(pkg.assets).length,warnings:preview.warnings.map(w=>typeof w==='string'?w:w.message)}));
}
