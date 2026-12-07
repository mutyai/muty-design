import {randomUUID} from 'node:crypto';
import {normalizeCanvasDocument} from './canvas-document.js';

// Original, editable compositions informed by common social/editorial design patterns.
// Reference records describe inspiration only; no Canva artwork or marketplace files are bundled.
export const canvasCollectionCatalog = [
  ['browser','灵感窗口','知识干货','模拟浏览器 · 搜索框 · 层叠窗口','#7772d6',['UI','学习','工具','效率']],
  ['cornell','康奈尔笔记','知识干货','笔记分栏 · 重点标记 · 方格底纸','#3476ba',['笔记','学习','复盘','教育']],
  ['comparison','左右对照','知识干货','双栏对照 · VS 标记 · 清晰分区','#6568ad',['对比','测评','选择','分析']],
  ['roadmap','路线手册','知识干货','节点路线 · 编号索引 · 阅读路径','#397361',['路线','步骤','攻略','旅行']],
  ['chalk','黑板课堂','知识干货','粉笔框线 · 板书留白 · 彩色注解','#436356',['课堂','教程','教育','知识']],
  ['blueprint','蓝图档案','知识干货','工程标尺 · 档案标签 · 技术图纸','#256493',['蓝图','科技','研发','方法']],
  ['swiss','瑞士网格','编辑文艺','红黑网格 · 非对称排版 · 巨型序号','#df4938',['极简','网格','观点','设计']],
  ['newspaper','周末报纸','编辑文艺','报刊栏头 · 双栏阅读 · 复古印刷','#81735e',['报纸','复古','阅读','评论']],
  ['ink','东方留白','编辑文艺','朱砂印记 · 水墨远山 · 宋体留白','#9d4635',['中国风','中式','诗词','文化']],
  ['poetry','诗意书页','编辑文艺','竖向书脊 · 大号引文 · 安静纸色','#7d6989',['金句','诗歌','文艺','书单']],
  ['cream','奶油日常','生活记录','柔和拱形 · 奶油粉绿 · 生活手札','#cba595',['奶油','生活','温柔','家居']],
  ['polaroid','胶片来信','生活记录','拍立得画框 · 胶片孔 · 日期印记','#826550',['胶片','摄影','旅行','Plog']],
  ['moodboard','灵感拼图','生活记录','大小拼图 · 色彩样本 · 视觉档案','#9c745d',['拼贴','拼图','Plog','家居']],
  ['botanical','植物手记','生活记录','植物线描 · 细线画框 · 自然绿意','#567257',['植物','养生','自然','生活']],
  ['receipt','生活小票','生活记录','票据锯齿 · 条码 · 日常清单','#7a7564',['小票','清单','咖啡','美食']],
  ['pop','泡泡宣言','醒目海报','粉红棋盘 · 气泡描边 · 俏皮大字','#df65a2',['粉色','可爱','活动','大字']],
  ['sale','热烈开场','醒目海报','红白票券 · 爆炸星 · 强烈节奏','#e3432f',['活动','促销','海报','双十一']],
  ['neon','夜色电台','醒目海报','深色舞台 · 霓虹线条 · 节目单','#8b6ee0',['夜色','音乐','潮流','海报']],
].map(([id,name,category,description,color,tags])=>({id,name,category,description,color,tags,version:1,featured:true,provenance:{kind:'original',inspiration:'Canva 小红书公开目录与通用编辑设计语汇'}}));

const node=(type,extra)=>({type,id:randomUUID(),originX:'left',originY:'top',...extra});
const rect=(x,y,w,h,fill,extra={})=>node('Rect',{left:x,top:y,width:w,height:h,fill,...extra});
const circle=(x,y,r,fill,extra={})=>node('Circle',{left:x,top:y,width:r*2,height:r*2,radius:r,fill,...extra});
const path=(x,y,w,h,commands,fill,extra={})=>node('Path',{left:x,top:y,width:w,height:h,path:commands,fill,...extra});
const rule=(x,y,w,color,extra={})=>node('Line',{left:x,top:y,width:w,height:0,x1:0,y1:0,x2:w,y2:0,stroke:color,strokeWidth:2,fill:'transparent',...extra});
const text=(value,x,y,w,h,size,fill,binding,extra={})=>node('Textbox',{name:({title:'页面标题',body:'页面正文',note:'页面附注',kicker:'栏目标题',footer:'项目署名',pageNumber:'页码'})[binding]||'装饰文字',text:String(value??''),left:x,top:y,width:w,height:h,fontSize:size,fontFamily:'PingFang SC',fill,lineHeight:1.35,splitByGrapheme:true,...(binding?{binding,role:['title','body'].includes(binding)?binding:'decoration'}:{}),...extra});
function split(value,count){const parts=[];let cursor=0;for(let i=0;i<count;i++){let end=i===count-1?value.length:Math.round((i+1)*value.length/count);if(i<count-1){const boundary=value.indexOf('\n',Math.max(cursor,end-25));if(boundary>=cursor&&boundary<end+35)end=boundary+1;}parts.push(value.slice(cursor,end));cursor=end;}return parts;}

export function createCollectionDocument(id,content={},image=null){
  const item=canvasCollectionCatalog.find(t=>t.id===id);if(!item)return null;
  const variant=content.variant||(content.kind==='cover'?'cover':content.kind==='summary'?'closing':'content'),cover=variant==='cover',closing=variant==='closing';
  const title=String(content.title??'给生活一个新的视角'),body=String(content.body??'记录观察，整理经验。\n把值得分享的想法留在这一页。');
  let bg='#faf8f2',ink='#25282b',muted='#777b7c',accent=item.color,objects=[];
  const add=(...nodes)=>objects.push(...nodes);
  const T=(value,x,y,w,h,size,color,binding,extra)=>add(text(value,x,y,w,h,size,color,binding,extra));
  const H=(x,y,w,h,size=86,color=ink,extra={})=>T(title,x,y,w,h,size,color,'title',{fontWeight:'bold',...extra});
  const B=(x,y,w,h,size=37,color=ink,extra={})=>T(body,x,y,w,h,size,color,'body',extra);
  const columns=(frames,size=35,color=ink)=>split(body,frames.length).forEach((v,i)=>T(v,...frames[i],size,color,'body',{bindingJoin:'concat'}));
  const grid=(step=55,color='#e4e4de',x=0,y=0,w=1080,h=1440)=>{for(let a=x;a<x+w;a+=step)add(rule(a,y,h,color,{angle:90,strokeWidth:1}));for(let b=y;b<y+h;b+=step)add(rule(x,b,w,color,{strokeWidth:1}));};
  const star=(x,y,r,color,points=8)=>{const cmd=[];for(let i=0;i<points*2;i++){const a=i*Math.PI/points-Math.PI/2,rad=i%2?r*.48:r;cmd.push([i?'L':'M',r+Math.cos(a)*rad,r+Math.sin(a)*rad]);}cmd.push(['Z']);add(path(x,y,r*2,r*2,cmd,color,{name:'放射星装饰'}));};
  const scene=(x,y,w,h,palette=['#b9c8bb','#e7c991','#6d8b78'])=>{
    add(rect(x,y,w,h,palette[0],{name:image?'图片画框':'可替换插画画框'}));
    if(image){const scale=Math.max(w/image.width,h/image.height),iw=w/scale,ih=h/scale;add(node('Image',{name:'可替换配图',assetRef:image.assetRef,left:x,top:y,width:iw,height:ih,scaleX:scale,scaleY:scale,cropX:(image.width-iw)/2,cropY:(image.height-ih)/2}));}
    else {add(circle(x+w*.68,y+h*.12,Math.min(w,h)*.105,palette[1]),path(x,y+h*.35,w,h*.65,[['M',0,h*.65],['L',0,h*.4],['Q',w*.28,-h*.25,w*.5,h*.3],['Q',w*.75,-h*.03,w,h*.12],['L',w,h*.65],['Z']],palette[2],{name:'山丘插画'}));}
  };
  const label=(v,x,y,w,color=accent)=>{add(rect(x,y,w,49,color,{rx:24,ry:24}));T(v,x+14,y+8,w-28,34,22,'#ffffff',null,{textAlign:'center'});};

  switch(id){
    case 'browser': {
      bg='#eeedf6';ink='#29243d';muted='#817c91';
      add(rect(92,218,910,1040,'#dad8e8',{rx:28,ry:28}),rect(65,185,930,1050,'#ffffff',{rx:28,ry:28,stroke:'#d2cede',strokeWidth:2}),rect(65,185,930,90,'#e4e0f1',{rx:25,ry:25}));
      for(let i=0;i<3;i++)add(circle(103+i*32,216,9,['#e79b9b','#edcb81','#a3c5af'][i]));
      T('my workspace / ideas',260,211,650,42,23,muted);
      if(cover){add(rect(120,325,820,94,'#f7f5fb',{rx:18,ry:18,stroke:'#e6e0ef',strokeWidth:2}));T('⌕  把问题写下来',150,348,735,45,29,muted);H(122,495,805,290,92);add(rect(115,845,830,295,'#f4f1fb',{rx:22,ry:22}));B(150,881,760,220,36);}
      else if(closing){T('✓',450,337,200,130,105,accent);H(135,520,790,255,87,ink,{textAlign:'center'});B(145,885,790,235,37,ink,{textAlign:'center'});}
      else {H(125,333,810,190,71);add(rect(120,565,820,590,'#f6f4fa',{rx:15,ry:15}),rect(120,565,12,590,accent));B(160,605,735,490,36);}
      break;
    }
    case 'cornell': {
      bg='#fffef8';ink='#293b51';muted='#7692a7';grid(56,'#e9edf0');add(rect(0,0,1080,130,'#dceaf4'));
      const divider=cover?440:closing?1040:330;add(rule(105,divider,885,accent,{strokeWidth:3}));if(!closing)add(rule(295,divider+32,cover?765:880,'#b3cce0',{angle:90}));
      if(cover){H(92,175,900,255,84);T('关键词\n\n观察\n\n方法',108,480,155,650,29,accent);B(340,470,615,720,37);}
      else if(closing){T('SUMMARY',95,220,850,70,33,accent);H(95,360,880,270,88);B(108,765,855,230,36);T('把收获写在这里，让下一次行动更明确。',108,1110,840,100,29,muted);}
      else {H(92,178,910,120,65);T('NOTES\n\n问题\n\n线索',105,395,170,700,27,accent);B(365,395,590,785,36);}
      break;
    }
    case 'comparison': {
      bg='#f6f5fa';ink='#27233c';H(80,200,920,cover?275:190,cover?91:74);
      const top=cover?585:closing?685:485,bottom=1265,half=440;add(rect(76,top,half,bottom-top,'#e8e6f5',{rx:24,ry:24}),rect(548,top,half,bottom-top,'#e1eee8',{rx:24,ry:24}));
      label(closing?'保留':'观察 A',108,top+27,185,'#7776ab');label(closing?'行动':'观察 B',580,top+27,185,'#508471');
      columns([[110,top+111,365,bottom-top-155],[584,top+111,365,bottom-top-155]],35);
      add(circle(492,top+20,46,'#ffffff'));T('VS',503,top+45,73,50,30,accent,null,{fontWeight:'bold',textAlign:'center'});
      if(closing)T('做出适合自己的选择',85,500,890,100,38,muted);break;
    }
    case 'roadmap': {
      bg='#f2f2df';ink='#314b3e';muted='#748473';grid(90,'#e4e6cf');
      if(cover){add(rect(65,210,950,360,'#faf9e9',{angle:-1,stroke:'#cad2b7',strokeWidth:2}));H(100,258,855,255,92);scene(620,665,340,260);B(102,705,460,465,37);}
      else if(closing){T('DESTINATION',90,220,900,70,30,accent);H(90,410,900,285,93);B(170,875,760,330,38);}
      else {H(85,205,910,195,74);B(220,520,715,705,37);}
      const x=cover?595:closing?105:125,y=cover?705:closing?850:525,length=cover?480:closing?340:670;
      add(rule(x,y,length,'#9ba98d',{angle:90,strokeWidth:4,strokeDashArray:[10,14]}));for(let i=0;i<3;i++){add(circle(x-23,y+i*length/2,24,accent));T(String(i+1),x-14,y+8+i*length/2,30,35,24,'#ffffff',null,{textAlign:'center'});}break;
    }
    case 'chalk': {
      bg='#243d36';ink='#f2edda';muted='#a9bcae';accent='#f0d17e';add(rect(38,140,1004,1185,'transparent',{stroke:'#718b78',strokeWidth:3}),rule(75,175,930,'#4c6c59'));
      if(cover){star(820,250,62,accent,5);H(90,310,890,330,100,ink,{fontFamily:'STKaiti'});add(rule(100,708,750,accent,{strokeWidth:5}));B(100,840,860,370,40);}
      else if(closing){T('“',78,215,300,250,240,accent,null,{fontFamily:'Georgia'});H(110,485,865,300,91,ink,{fontFamily:'STKaiti'});B(115,990,850,240,37);}
      else {H(95,225,890,205,77,ink,{fontFamily:'STKaiti'});add(rect(95,492,885,730,'transparent',{stroke:'#a8c0a0',strokeWidth:2,strokeDashArray:[12,7]}));B(135,540,800,635,37);}
      add(rect(720,1336,130,13,'#e5d194'),rect(868,1336,110,13,'#d8a6a8'));break;
    }
    case 'blueprint': {
      bg='#17486b';ink='#f2f4e9';muted='#99bbce';accent='#c8e3e7';grid(70,'#2d607f');add(rect(40,145,1000,1185,'transparent',{stroke:'#779cb1',strokeWidth:2}));
      for(let i=0;i<12;i++)add(rule(55+i*80,146,i%2?13:25,'#9abecb',{angle:90}));
      if(cover){T('DESIGN FILE / 001',92,245,900,70,28,accent);H(92,425,860,300,98);add(rect(92,858,880,360,'#1e5274',{stroke:'#a3c5ce',strokeWidth:2}));B(126,900,810,270,37);}
      else if(closing){H(90,300,890,295,94);add(rule(90,730,900,accent,{strokeDashArray:[15,12]}));B(95,880,875,340,38);}
      else {H(95,230,890,195,73);add(rule(95,474,890,accent));B(95,540,875,650,37);}
      add(rect(770,1248,232,60,'transparent',{stroke:'#8cb4c6',strokeWidth:2}));T('ARCHIVE / EDITABLE',790,1262,200,35,17,accent);break;
    }
    case 'swiss': {
      bg='#f2f0e9';ink='#18191b';muted='#65665f';accent='#d94631';
      add(rule(78,170,925,ink),rule(78,1277,925,ink));
      if(cover){T('01',74,238,500,300,236,accent,null,{fontFamily:'Arial',fontWeight:'bold',lineHeight:1});H(84,635,900,300,100);B(390,995,600,250,33);add(rect(85,1040,220,180,accent));}
      else if(closing){add(rect(78,250,190,785,accent));H(340,290,650,390,97);B(340,920,650,285,36);}
      else {H(80,235,920,230,78);add(rect(80,550,120,635,accent));B(270,550,710,635,38);}
      break;
    }
    case 'newspaper': {
      bg='#eae2ce';ink='#39362d';muted='#837b66';accent='#686344';
      T('THE WEEKEND PAPER',80,170,920,95,64,ink,null,{fontFamily:'Georgia',fontWeight:'bold',textAlign:'center'});add(rule(78,286,925,ink,{strokeWidth:5}),rule(78,300,925,ink,{strokeWidth:1}));
      if(cover){H(88,365,900,240,94,ink,{fontFamily:'Songti SC',textAlign:'center'});scene(90,660,900,290,['#c9c2a7','#e5cf9b','#969b7a']);columns([[90,1012,426,230],[558,1012,426,230]],31);}
      else if(closing){T('EDITOR’S NOTE',90,365,900,65,26,muted,null,{textAlign:'center'});H(125,525,830,300,91,ink,{fontFamily:'Songti SC',textAlign:'center'});B(140,1000,800,220,35,ink,{textAlign:'center'});}
      else {H(90,362,900,200,72,ink,{fontFamily:'Songti SC'});add(rule(540,615,590,'#b7ac93',{angle:90,strokeWidth:1}));columns([[90,615,410,610],[580,615,410,610]],34);}
      add(rule(78,1290,925,ink));break;
    }
    case 'ink': {
      bg='#f7f3e9';ink='#343d38';muted='#96998b';accent='#a24c38';
      for(let i=0;i<4;i++)add(path(0,1000+i*45,1080,330,[['M',0,330],['L',0,230-i*15],['Q',260,-130+i*30,540,145],['Q',790,-20,1080,120],['L',1080,330],['Z']],['#e7e9de','#d9dfd3','#c4cfc2','#b0bead'][i],{name:'水墨远山',opacity:.66}));
      add(rect(899,215,72,90,accent,{rx:3,ry:3}));T('记',914,233,42,60,36,'#fff4e7',null,{fontFamily:'Songti SC'});
      if(cover){H(105,330,760,335,104,ink,{fontFamily:'Songti SC',lineHeight:1.48});B(115,830,780,255,37);}
      else if(closing){T('“',95,240,260,190,175,accent,null,{fontFamily:'Georgia'});H(160,490,760,310,93,ink,{fontFamily:'Songti SC'});B(160,940,750,210,35);}
      else {H(115,240,730,210,77,ink,{fontFamily:'Songti SC'});B(115,580,810,555,37);}
      break;
    }
    case 'poetry': {
      bg='#eee8f0';ink='#4b3e50';muted='#9a849a';accent='#947b96';add(rect(50,155,980,1160,'#faf6f8'),rect(50,155,25,1160,'#d2bfce'),rule(103,1252,875,'#d6c6d4'));
      if(cover){T('READ / FEEL / REMEMBER',120,240,850,70,27,muted);H(120,465,830,310,92,ink,{fontFamily:'Songti SC'});B(120,990,820,200,36);}
      else if(closing){T('”',685,200,300,270,260,accent,null,{fontFamily:'Georgia'});H(135,540,810,290,87,ink,{fontFamily:'Songti SC'});B(135,1000,800,200,35);}
      else {H(120,240,830,200,75,ink,{fontFamily:'Songti SC'});add(rule(120,515,95,accent));B(120,625,830,570,37);}
      T('一页 / 一种心情',1000,365,30,650,23,muted);break;
    }
    case 'cream': {
      bg='#f3ece1';ink='#554a40';muted='#aa9684';accent='#b58f80';
      add(rect(610,190,360,1000,'#e2c6b7',{rx:180,ry:180}),circle(80,1060,135,'#d4d9bd'));
      if(cover){add(rect(80,260,865,950,'#faf7ee',{rx:220,ry:220}));H(145,435,760,300,93,ink,{fontFamily:'Songti SC',textAlign:'center'});B(155,915,750,225,37,ink,{textAlign:'center'});}
      else if(closing){add(circle(330,210,210,'#dfcabc'));H(115,600,850,260,90,ink,{fontFamily:'Songti SC',textAlign:'center'});B(140,1000,800,220,35,ink,{textAlign:'center'});}
      else {H(90,235,800,210,78,ink,{fontFamily:'Songti SC'});add(rect(90,555,900,670,'#faf7ee',{rx:35,ry:35}));B(145,610,790,550,37);}
      break;
    }
    case 'polaroid': {
      bg='#d7cbb5';ink='#4a4037';muted='#826d56';accent='#b87d4b';
      add(rect(50,180,980,1105,'#faf7ef',{angle:cover?-1.3:0,shadow:{color:'#4a392523',blur:25,offsetX:9,offsetY:15}}));
      for(let i=0;i<9;i++){add(rect(16,200+i*120,18,58,'#5a5142',{rx:5,ry:5}),rect(1046,200+i*120,18,58,'#5a5142',{rx:5,ry:5}));}
      if(cover){scene(100,230,880,480);H(105,775,860,200,79,ink,{fontFamily:'Songti SC'});B(110,1030,850,220,31);}
      else if(closing){scene(110,240,370,330);H(110,700,850,240,83,ink,{fontFamily:'Songti SC'});B(110,1060,850,175,33);}
      else {H(108,255,850,190,74,ink,{fontFamily:'Songti SC'});scene(110,515,300,650);B(460,520,500,650,35);}
      T('35mm / KEEP THIS MOMENT',100,1302,880,50,24,muted);break;
    }
    case 'moodboard': {
      bg='#e8dfd0';ink='#493c32';muted='#8e7b69';accent='#a2775e';
      if(cover){scene(65,205,575,550);scene(665,205,350,265,['#c8b2a2','#f2e3c6','#927b66']);scene(665,495,350,260,['#c7c8ae','#e3c19b','#8d997c']);add(rect(65,785,950,472,'#fbf8ef'));H(100,825,870,180,80,ink,{fontFamily:'Songti SC'});B(100,1040,870,200,31);}
      else if(closing){scene(65,215,420,330);scene(515,215,500,330,['#b4bba6','#f0d4a0','#7c8f79']);H(80,680,910,230,86,ink,{fontFamily:'Songti SC'});B(90,1030,890,190,35);}
      else {H(80,205,920,200,74);scene(65,500,340,715);add(rect(435,500,580,715,'#faf7ed'));B(475,545,500,620,35);}
      for(let i=0;i<5;i++)add(rect(80+i*55,1290,43,32,['#534537','#a7876a','#c9bba2','#ddd9c6','#fcf7e8'][i]));break;
    }
    case 'botanical': {
      bg='#f1f3e8';ink='#3f5944';muted='#839078';accent='#638066';add(rect(65,190,950,1060,'transparent',{stroke:'#b1bda4',strokeWidth:2}));
      const leaf=(x,y,w,h,angle)=>add(path(x,y,w,h,[['M',0,h],['Q',-w*.08,h*.12,w,0],['Q',w*1.05,h*.86,0,h],['Z']],'#adbea0',{angle,name:'独立叶片'}));
      for(let i=0;i<4;i++){leaf(785+i*20,200+i*55,100,170,25+i*8);leaf(60+i*28,1050+i*20,90,150,-45-i*6);}
      if(cover){T('SLOW / GROW',110,280,700,55,29,accent);H(115,485,790,310,96,ink,{fontFamily:'Songti SC'});B(125,965,790,205,36);}
      else if(closing){T('把日子种成喜欢的样子',115,275,760,65,30,accent);H(120,530,790,280,91,ink,{fontFamily:'Songti SC'});B(125,900,790,280,35);}
      else {H(112,280,790,195,75,ink,{fontFamily:'Songti SC'});add(rule(120,550,740,'#a6b79b'));B(120,625,790,535,37);}
      break;
    }
    case 'receipt': {
      bg='#dcd9cd';ink='#343932';muted='#8c8d80';accent='#686b54';add(rect(108,190,864,1075,'#fdfbf1',{shadow:{color:'#3437221c',blur:25,offsetY:12}}));
      for(let i=0;i<22;i++){add(path(108+i*39.3,1245,40,30,[['M',0,0],['L',20,30],['L',40,0],['Z']],'#fdfbf1'));}
      T('DAILY / RECEIPT',145,240,790,65,36,ink,null,{fontFamily:'Arial',textAlign:'center'});add(rule(145,337,790,'#a2a38e',{strokeDashArray:[8,8]}));
      if(cover){H(155,410,770,270,86,ink,{textAlign:'center'});B(160,800,760,305,37);}
      else if(closing){T('TOTAL / TODAY',150,385,780,55,25,accent);H(155,550,770,250,86);B(160,860,760,250,34);}
      else {H(155,390,770,165,69);B(155,650,770,470,36);}
      add(rule(145,1155,790,'#a2a38e',{strokeDashArray:[8,8]}));for(let i=0;i<65;i++)add(rect(210+i*10,1194,3+(i%3),35+(i%4)*3,ink));break;
    }
    case 'pop': {
      bg='#f4c8dc';ink='#623259';muted='#a6648a';accent='#d95f9f';
      for(let i=0;i<10;i++)add(rect(i*108,170,108,55,i%2?'#f6e5ed':'#d895b5'),rect(i*108,1257,108,55,i%2?'#d895b5':'#f6e5ed'));
      if(cover){star(785,280,95,'#faf1b7',5);add(rect(72,365,937,485,'#fff4f5',{rx:90,ry:90,stroke:ink,strokeWidth:4}));H(110,430,860,340,106,ink,{textAlign:'center',stroke:'#fff8f4',strokeWidth:2,paintFirst:'stroke'});B(110,1000,860,195,39,ink,{textAlign:'center'});}
      else if(closing){T('♡',400,260,280,200,150,accent,null,{textAlign:'center'});H(100,550,880,250,95,ink,{textAlign:'center'});add(rect(90,925,900,280,'#fff3ed',{rx:60,ry:60}));B(130,970,820,190,38,ink,{textAlign:'center'});}
      else {H(90,285,900,220,80);add(rect(80,590,920,610,'#fff4f5',{rx:42,ry:42,stroke:'#c87ba3',strokeWidth:2}));B(130,640,820,500,38);}
      break;
    }
    case 'sale': {
      bg='#e8412d';ink='#fff5de';muted='#ffd1b7';accent='#fcda7c';add(rect(45,170,990,1145,'transparent',{stroke:'#f7a78a',strokeWidth:2}),rect(72,196,936,1090,'#fbf1dc',{rx:55,ry:55}));
      if(cover){star(770,245,96,'#f3cf70',10);add(rect(108,325,865,360,'#e8412d',{rx:30,ry:30}));H(140,380,800,250,112,ink,{textAlign:'center'});T('MAKE SOME NOISE',110,758,860,95,63,'#242323',null,{fontFamily:'Georgia',fontStyle:'italic',textAlign:'center'});B(145,975,790,240,39,'#3a3027');}
      else if(closing){T('LET’S GO',110,290,860,150,118,'#e8412d',null,{fontWeight:'bold'});H(115,580,850,250,100,'#322a24');add(rect(110,950,860,265,'#e8412d',{rx:30,ry:30}));B(150,990,780,180,37,ink);}
      else {H(120,275,835,210,80,'#cf3526');add(rule(115,550,850,'#dc7660',{strokeWidth:3}));B(125,620,825,560,39,'#342d27');}
      break;
    }
    case 'neon': {
      bg='#171529';ink='#f1edfc';muted='#a69abc';accent='#b399ef';add(rect(60,175,960,1130,'transparent',{rx:30,ry:30,stroke:'#574581',strokeWidth:2}));
      for(let i=0;i<5;i++)add(circle(660+i*28,240+i*28,120,'transparent',{stroke:['#654a8a','#7756a1','#976cbe','#b78cd3','#d7b7e8'][i],strokeWidth:2}));
      if(cover){T('ON AIR / LIVE IDEAS',100,260,700,60,28,accent);H(100,505,865,330,103,ink);add(rule(100,905,870,'#9e79d7',{strokeWidth:4}));B(105,1000,850,220,37);}
      else if(closing){T('STAY TUNED',100,250,850,75,44,accent,null,{charSpacing:180});H(105,545,850,285,96,ink,{fontFamily:'Songti SC'});B(115,1030,820,190,35);}
      else {H(100,260,860,210,78);add(rect(95,570,890,650,'#27213e',{rx:25,ry:25,stroke:'#5d477f',strokeWidth:2}));B(140,615,800,555,37);}
      break;
    }
  }
  T(content.kicker||item.name,80,65,760,48,25,muted,'kicker');
  T(`${String((content.index||0)+1).padStart(2,'0')} / ${String(content.count||1).padStart(2,'0')}`,880,65,125,42,23,muted,'pageNumber',{textAlign:'right'});
  T(content.note||'',82,1330,920,45,23,muted,'note');T(content.footer||'',82,1380,920,48,19,muted,'footer');
  return normalizeCanvasDocument({version:1,width:1080,height:1440,background:bg,templateId:id,templateVersion:1,objects});
}
