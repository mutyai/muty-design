// One-time, local adaptation of the user's official Canva PPTX exports.
// The resulting packs stay in the user's private library, never in the builtin catalogue.
import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {canvasObjects,normalizeCanvasDocument} from '../server/canvas-document.js';
const root=path.resolve('test-results/canva-reference');
const definitions=[
  {id:'ui-learning',name:'白色模拟UI学习方法小红书详情页',category:'知识干货',design:'DAHaT9PY5Wc',title:'白色模拟UI学习方法小红书详情页'},
  {id:'pink-sale',name:'粉红色大字风双十一购物小红书封面',category:'醒目海报',design:'DAHaT6oezkE',title:'粉红色大字风双十一购物小红书封面'},
  {id:'memory',name:'念',category:'生活记录',design:'DAHaULa7OA8',title:'念（萌宠知识图文）'},
];
function field(o,binding){delete o.binding;delete o.bindingJoin;o.role='decoration';if(binding){o.binding=binding;o.role=['title','body'].includes(binding)?binding:'decoration';}o.styles=[];}
const text=(value,x,y,w,h,size,color,binding,extra={})=>({type:'Textbox',id:randomUUID(),name:binding==='title'?'页面标题':binding==='body'?'页面正文':'装饰文字',left:x,top:y,width:w,height:h,text:value,fontFamily:'PingFang SC',fontSize:size,fill:color,lineHeight:1.35,splitByGrapheme:true,...(binding?{binding,role:['title','body'].includes(binding)?binding:'decoration'}:{}),...extra});
for(const d of definitions){
  const preview=JSON.parse(await fs.readFile(path.join(root,d.id+'-preview.json'),'utf8'));
  const staged=JSON.parse(await fs.readFile(path.resolve('test-results/canva-import-review/template-library/pptx-previews',preview.importId+'.json'),'utf8'));
  const pkg=staged.package,v=pkg.template.variants[0],nodes=canvasObjects(v.canvas),texts=nodes.filter(o=>typeof o.text==='string');
  // Preserve all original artwork and edit source text into reusable content slots.
  if(d.id==='ui-learning'){
    for(const o of texts){const value=o.text;field(o,o.binding==='title'?'title':value.length>20?'body':undefined);if(o.binding==='body'){o.bindingJoin='concat';o.fontSize=30;o.lineHeight=1.4;}if(/^\d{2}/.test(value))o.text=value.slice(0,2)+' / NOTES';}
  }
  if(d.id==='pink-sale'){
    const bindings={'双11':'title','抢先购':'body','多重惊喜等你来':'note'};
    for(const o of texts){const value=o.text;field(o,bindings[value]);if(value.startsWith('* '))o.text='✦ 分享观察  /  记录灵感  /  自由表达';if(value==='秒杀！!')o.text='记录此刻';if(value.startsWith('限量'))o.text='把想法变成自己的表达';if(value==='双11抢先购')o.text='为新想法开场';if(value.startsWith('DUO '))o.text='SHARE / CREATE / INSPIRE';}
    Object.assign(texts.find(o=>o.binding==='title'),{left:100,top:490,width:800,height:340,fontSize:118,textAlign:'center'});
    Object.assign(texts.find(o=>o.binding==='body'),{left:120,top:900,width:840,height:195,fontSize:38,lineHeight:1.35,textAlign:'left'});
    Object.assign(texts.find(o=>o.binding==='note'),{left:115,top:215,width:850,height:70,fontSize:50,fill:'#fff6e0'});
  }
  if(d.id==='memory'){
    const oldBody=texts.filter(o=>o.text.length>20).map(o=>o.text).join('\n');
    const removeText=nodes=>nodes.flatMap(o=>{if(typeof o.text==='string')return [];if(o.objects){o.objects=removeText(o.objects);if(!o.objects.length)return [];}return [o];});v.canvas.objects=removeText(v.canvas.objects);
    v.canvas.objects.push(text('选猫篇',120,155,350,220,112,'#bb851b','title',{fontWeight:'bold',stroke:'#28428d',strokeWidth:1.7,paintFirst:'stroke'}),text('LIFE\nNOTES',540,170,430,200,69,'#34b0ed',undefined,{fontFamily:'Arial',fontWeight:'bold',stroke:'#28428d',strokeWidth:1,paintFirst:'stroke'}),text('记录日常的小美好',135,625,570,90,44,'#30b3ef'),text(oldBody,145,770,600,410,33,'#242424','body'),text('',150,1200,560,74,27,'#587078','note'));
    preview.warnings.push('已适配原装饰字体：标题区改为通用字体排版，保留原拼贴素材与可编辑正文');
  }
  v.canvas=normalizeCanvasDocument(v.canvas);
  v.slots=canvasObjects(v.canvas).filter(o=>o.binding).map(o=>({objectId:o.id,field:o.binding,width:o.width,height:o.height}));
  for(const [i,slot]of v.slots.filter(s=>s.field==='body').entries())if(d.id==='ui-learning')slot.height+=12;
  pkg.template={...pkg.template,name:d.name,category:d.category,tags:['Canva','PPTX','可编辑',d.category],description:'用户 Canva 设计经官方 PPTX 导出并适配。原装饰素材保留，文字使用本机字体；具体转换差异见来源说明。',provenance:{provider:'canva',sourceDesignId:d.design,sourceTitle:d.title,method:'official-pptx-export',warnings:preview.warnings}};
  await fs.writeFile(path.join(root,d.id+'.studio-template.json'),JSON.stringify(pkg));
  console.log(JSON.stringify({name:d.name,category:d.category,slots:v.slots.length,images:Object.keys(pkg.assets).length,warnings:preview.warnings}));
}
