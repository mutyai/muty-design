import {t} from './browser-i18n.js';

const localUnavailable='local_speech_recognition_is_unavailable_in_this_host';
const localLanguageUnavailable='the_local_speech_pack_for_this_language_is';
const unavailable=(message,code)=>Object.assign(Error(t(message)),{code});
const languages={zh:'zh-CN',en:'en-US',fr:'fr-FR',de:'de-DE',es:'es-ES',ja:'ja-JP'};

export function dictation({browserService=false}={}) {
  let active;
  window.addEventListener('pagehide',()=>active?.recognizer.abort());
  const failureMessage=code=>{
    if(code==='not-allowed')return t(browserService?"allow_microphone_access_in_your_browser_settings":"allow_microphone_access_in_codex_or_system_settings");
    if(code==='service-not-allowed')return t(browserService?"the_browser_could_not_start_its_speech_service":localUnavailable);
    if(['language-not-supported','language-unavailable'].includes(code))return t(browserService?"this_speech_service_does_not_support_this_language":localLanguageUnavailable);
    if(code==='audio-capture')return t("could_not_access_the_microphone_check_the_device");
    if(code==='no-speech')return t("no_speech_was_captured_try_again");
    if(code==='network')return t("could_not_connect_to_the_speech_service_use");
    return t(browserService?"dictation_didn_t_complete":localUnavailable);
  };
  return async (action,id) => {
    if (action==='voice_start') {
      if (active && ['authorizing','listening'].includes(active.status)) throw Error(t("account.dictation_is_already_active"));
      const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition;
      const recognizer=Recognition && new Recognition();
      if (!recognizer||(!browserService&&!('processLocally' in recognizer))) throw unavailable('Use your keyboard’s dictation on this browser. On-device speech recognition is unavailable.','speech-api-unavailable');
      const policy=document.permissionsPolicy||document.featurePolicy;
      if(policy?.allowsFeature?.('microphone')===false)throw unavailable('this_host_has_not_enabled_microphone_access_for','microphone-policy-blocked');
      if('processLocally' in recognizer)recognizer.processLocally=!browserService;
      recognizer.continuous=true;recognizer.interimResults=true;
      recognizer.lang=languages[document.documentElement.lang]||document.documentElement.lang||'zh-CN';
      const session={id:crypto.randomUUID(),status:'authorizing',text:'',recognizer};active=session;
      recognizer.onstart=()=>session.status='listening';
      recognizer.onresult=e=>session.text=Array.from(e.results,r=>r[0].transcript).join(' ');
      recognizer.onerror=e=>{
        if(session.status==='cancelled')return;
        session.status='failed';session.code=e.error;
        session.message=failureMessage(e.error);
      };
      recognizer.onend=()=>{if(session.status!=='failed'&&session.status!=='cancelled')session.status='completed';};
      try{
        // Local support is independent of the selected text model. Never send
        // speech to a remote service as a fallback for a connected host.
        if(!browserService&&typeof Recognition.available==='function'){
          let availability;
          try{availability=await Recognition.available({langs:[recognizer.lang],processLocally:true});}
          catch{throw unavailable(localUnavailable,'local-service-unavailable');}
          if(availability!=='available')throw unavailable(['downloadable','downloading'].includes(availability)?localLanguageUnavailable:localUnavailable,'local-speech-'+availability);
        }
        recognizer.start();
      }catch(error){
        session.status='failed';
        session.message=['NotAllowedError','SecurityError'].includes(error.name)?failureMessage('not-allowed'):error.message;
        throw Object.assign(Error(session.message),{code:error.code||error.name});
      }
      return {id:session.id};
    }
    if (!active || active.id!==id) throw Error(t("account.dictation_session_expired"));
    if (action==='voice_stop') active.recognizer.stop();
    if (action==='voice_cancel') {active.status='cancelled';active.recognizer.abort();}
    return {status:active.status,text:active.text,message:active.message,code:active.code};
  };
}
