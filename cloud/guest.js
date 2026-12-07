import {t} from './browser-i18n.js';
const ratioSizes={'3:4':[1080,1440],'4:5':[1080,1350],'1:1':[1080,1080],'4:3':[1080,810],
  '9:16':[1080,1920],'16:9':[1920,1080],'2:3':[1080,1620],'2.35:1':[900,383]};
const publicActions=new Set(['init','template_list','template_thumbnail']);
const temporaryActions=new Set(['get','creation_save','edit','studio_progress','undo_edit','redo_edit','restore_design','canvas_change_ratio','project_rename','project_delete']);
export function guestWorkspace(remote, auth) {
  const drafts=new Map(),saving=new Map();
  function make(data={}) {
    const p={id:crypto.randomUUID(),name:t("account.untitled_design"),revision:0,mode:'creative',sources:[],selectedSourceIds:[],
      packages:[],updatedAt:new Date().toISOString(),draft:null,...data};
    drafts.set(p.id,{p,undo:[],redo:[]});
    return structuredClone(p);
  }
  function show(d){
    return structuredClone({...d.p,editHistory:{canUndo:!!d.undo.length,canRedo:!!d.redo.length,canRestore:!!d.baseline}});
  }
  function change(d,draft) {
    d.baseline??=d.p.draft;d.undo.push(d.p.draft);if(d.undo.length>20)d.undo.shift();
    d.redo=[];d.p.draft=draft;
  }
  function cancelError(){return Object.assign(Error(t("account.sign_in_cancelled")),{code:'AUTH_CANCELLED'});}
  async function save(id) {
    if(!drafts.has(id))return;
    if(!saving.has(id)){
      const d=drafts.get(id);
      saving.set(id,(async()=>{
        if(!await auth.require('save'))throw cancelError();
        const saved=await remote('studio',{action:'save_guest',args:d.p});
        drafts.delete(id);return saved;
      })().finally(()=>saving.delete(id)));
    }
    return saving.get(id);
  }
  return {has:id=>drafts.has(id),save,require:async reason=>{if(!await auth.require(reason))throw cancelError();},async request(action,payload,signal){
    const forward=(action,payload,publicOnly=false)=>remote(action,payload,publicOnly,signal);
    if(action==='assets'&&!auth.user())return forward(action,payload,true);
    if(action!=='studio'){
      if(!await auth.require(action==='upload'?'upload':'account'))throw cancelError();
      return forward(action,payload);
    }
    const {action:name,args:a={}}=payload;
    const user=auth.user(),draft=drafts.get(a.id||a.workId);
    if(name==='guest_new'){
      const [width,height]=ratioSizes[a.ratio]||ratioSizes['3:4'];
      const data=a.templateId?await forward('studio',{action:'guest_template',args:a},true):{
        name:a.name?.trim().slice(0,150)||t("account.untitled_design"),
        draft:{title:a.name?.trim().slice(0,40)||t("account.untitled_design"),body:'',tags:[],slides:[{kind:'cover',title:'',body:'',canvas:{version:1,width,height,background:'#ffffff',objects:[]}}]}
      };
      return make(data);
    }
    if(name==='studio_open'&&!a.workId)return {view:'new',step:'idea',newWork:true};
    if(name==='studio_open'&&(draft||!user))return draft?{view:'project',workId:draft.p.id,step:a.step==='export'?'export':draft.p.draft?'canvas':'idea'}:{view:'new',step:'idea'};
    if(name==='studio_remember')return {remembered:true};
    if(draft&&temporaryActions.has(name)){
      const p=draft.p;
      switch(name){
        case 'get':return show(draft);
        case 'creation_save':p.creation={...a,attachments:[]};break;
        case 'edit':change(draft,a.draft);break;
        case 'restore_design':if(draft.baseline)change(draft,draft.baseline);break;
        case 'undo_edit':if(draft.undo.length){draft.redo.push(p.draft);p.draft=draft.undo.pop();}break;
        case 'redo_edit':if(draft.redo.length){draft.undo.push(p.draft);p.draft=draft.redo.pop();}break;
        case 'canvas_change_ratio':{
          const [width,height]=ratioSizes[a.ratio],next=structuredClone(p.draft);
          for(const slide of next.slides){
            const c=slide.canvas,scale=Math.min(width/c.width,height/c.height),x=(width-c.width*scale)/2,y=(height-c.height*scale)/2;
            for(const o of c.objects){o.left=o.left*scale+x;o.top=o.top*scale+y;o.scaleX=(o.scaleX||1)*scale;o.scaleY=(o.scaleY||1)*scale;}
            Object.assign(c,{width,height});
          }
          change(draft,next);break;
        }
        case 'project_rename':p.name=a.name;break;
        case 'project_delete':drafts.delete(p.id);return {deleted:true,id:p.id};
      }
      p.revision++;return show(draft);
    }
    if(!user&&publicActions.has(name))return forward(action,payload,true);
    if(!user&&(name==='list'||name==='recent_works'))return [];
    if(!user&&name==='creation_new')return make();
    if(name==='creation_new'||name==='list'||publicActions.has(name))return forward(action,payload);
    if(!await auth.require(name.includes('generate')||name.includes('outline')||name.includes('proposal')||name.includes('restyle')?'codex':name.includes('upload')?'upload':'account'))throw cancelError();
    if(draft){
      if(!draft.p.draft){
        const p=await forward('studio',{action:'creation_new',args:{}});
        const created=draft.p.creation?await forward('studio',{action:'creation_save',args:{...draft.p.creation,id:p.id,revision:p.revision}}):p;
        drafts.delete(a.id);
        return forward(action,{action:name,args:{...a,id:created.id,revision:created.revision}});
      }
      const saved=await save(draft.p.id);
      return forward(action,{action:name,args:{...a,id:saved.id,revision:saved.revision}});
    }
    return forward(action,payload);
  }};
}
