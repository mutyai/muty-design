import {inject,pageview} from '@vercel/analytics';
import {injectSpeedInsights} from '@vercel/speed-insights';
import {createMembershipService} from './membership-client.js';
import {t} from './browser-i18n.js';
import {guestWorkspace} from './guest.js';
import {designServicePath,workbenchOrigin} from './public-address.js';
const $ = id => document.getElementById(id);
const query = new URLSearchParams(location.search);
const branded = location.origin === workbenchOrigin;
const mount = branded || /^\/design(?:\/|$)/.test(location.pathname) ? designServicePath : '';
const home = branded ? '/' : mount || '/';
const emailHome = mount || '/';
const consentPath = mount + '/oauth/consent';
const connecting = location.pathname === consentPath;
const consentId = connecting ? query.get('authorization_id') : null;
const socialCallback = mount + '/auth/callback';
const returningFromProvider = location.pathname === socialCallback;
const signInReturnKey = 'muty-design-sign-in-return';
const providers = ['google', 'github'];
const state = { client:null,user:null,features:JSON.parse(document.querySelector('#studio-configuration')?.textContent || 'null')?.features };
const speedInsightsPath = state.features?.speedInsightsPath;
if (branded && speedInsightsPath) {
  injectSpeedInsights({
    scriptSrc: speedInsightsPath + '/script.js',
    endpoint: speedInsightsPath + '/vitals',
    beforeSend(event) {
      const url = new URL(event.url,location.origin);
      return {...event,url:url.origin + url.pathname};
    },
  });
}
const analyticsPaths = new Set(['/','/create/idea','/create/outline','/create/canvas','/create/export']);
let lastAnalyticsPath;
function reportPageView(path){
  if(state.features?.analytics===false||!branded||!analyticsPaths.has(path)||path===lastAnalyticsPath)return;
  if(lastAnalyticsPath===undefined){
    const analyticsPath = state.features?.analyticsPath;
    inject({
      disableAutoTrack:true,
      ...(analyticsPath && {
        scriptSrc: analyticsPath + '/script.js',
        viewEndpoint: analyticsPath + '/view',
        eventEndpoint: analyticsPath + '/event',
      }),
      beforeSend(event){
        const pathname=new URL(event.url,location.origin).pathname;
        if(event.type!=='pageview'||!analyticsPaths.has(pathname))return null;
        return {...event,url:new URL(pathname,location.origin).href};
      },
    });
  }
  lastAnalyticsPath=path;
  pageview({route:path,path});
}
const dialog = $('auth-shell');
let loginWaiter, providersReady, providerConfig, popup;
let mailReady=false,otpAddress='',otpMode=false,otpRequestedAt=0;
let loginContext="account.sign_in_to_open_and_save_your_designs";
let consentDetails,noticeMessage;
function renderLanguage(){
  for(const el of dialog.querySelectorAll('[data-copy]'))el.textContent=t(el.dataset.copy);
  for(const el of [dialog,...dialog.querySelectorAll('[data-copy-label]')])if(el.dataset.copyLabel)el.setAttribute('aria-label',t(el.dataset.copyLabel));
  $('login-context').textContent=t(loginContext);
  if(connecting){
    $('login-title').querySelector('[data-copy]').textContent=t("account.connect_muty_design_to_codex");
    $('sign-out').querySelector('[data-copy]').textContent=t("account.switch_account");
  }
  if(consentDetails){
    $('consent-details').textContent=t("account.client_requests_access_to_create_and_open_designs",consentDetails);
    $('consent-account').textContent=consentDetails.email?t("account.signed_in_as_email",consentDetails):'';
  }
  if(otpAddress)$('otp-recipient').textContent=t("account.if_the_account_can_receive_email_a_code",{email:otpAddress});
  $('notice').textContent=noticeMessage?t(noticeMessage):'';
}
document.addEventListener('muty-design:language',renderLanguage);
renderLanguage();

function showAuthUnavailable() {
  showGuestPanel(null);
  notice("account.sign_in_is_not_available_on_this_deployment");
  if (!dialog.open) dialog.showModal();
}

const popKey='muty-sign-in-popup';
let stopPopupWatch=()=>{};
const auth = {
  reportPageView,
  reportCodex(event){
    if(!branded||state.features?.analytics===false)return;
    void fetch(mount+'/api/remote',{method:'POST',credentials:'omit',keepalive:true,
      headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'codex_funnel',payload:event})}).catch(()=>{});
  },
  user:()=>state.user,
  async require(reason){
    if(state.user)return true;
    if(!state.client){showAuthUnavailable();return false;}
    if(loginWaiter)return loginWaiter.promise;
    let done;
    const promise=new Promise(resolve=>done=resolve);
    loginWaiter={promise,done};
    showGuestPanel('login');
    const messages={save:"account.sign_in_to_save_this_design_to_your",upload:"account.sign_in_to_upload_files_and_use_them",codex:"account.sign_in_to_access_your_designs_across_devices",generate:"account.sign_in_to_access_your_designs_across_devices"};
    loginContext=messages[reason]||"account.sign_in_to_access_your_designs_across_devices";
    renderLanguage();
    if(!dialog.open)dialog.showModal();
    await loadProviders();
    return promise;
  },
  async updateDisplayName(name){
    const {data,error}=await state.client.auth.updateUser({data:{display_name:name}});
    if(error)throw error;
    state.user=data.user;
    window.dispatchEvent(new Event('muty-account-change'));
  },
  async signOut(resume){
    const {error}=await state.client.auth.signOut({scope:'local'});
    if(error)throw error;
    const {clearProviderKeys}=await import('./browser-models.js');
    clearProviderKeys();
    const target=new URL(signInDestination(resume),location.origin);
    if(resume?.work)target.searchParams.set('signin','1');
    location.replace(target.href);
  }
};
auth.workspace=guestWorkspace(api,auth);
function finishLogin(session){
  state.user=session.user;
  stopPopupWatch();
  const pending=loginWaiter;
  loginWaiter=null;
  dialog.close();
  pending?.done(true);
  window.dispatchEvent(new Event('muty-account-change'));
}
dialog.addEventListener('close',()=>{
  if(loginWaiter&&!state.user){
    const pending=loginWaiter;loginWaiter=null;stopPopupWatch();popup?.close();pending.done(false);
  }
});
on('auth-close','click',()=>connecting?location.assign(home):dialog.close());
window.addEventListener('message',async event=>{
  if(event.origin!==location.origin||event.source!==popup||event.data?.type!=='muty-sign-in')return;
  if(!event.data.ok){notice("account.sign_in_didn_t_finish_return_to_muty");return;}
  const {data:{session}}=await state.client.auth.getSession();
  if(session&&loginWaiter)finishLogin(session);
});


function notice(message = '') {
  noticeMessage=message;
  $('notice').textContent = t(message);
}

window.mutyMembership=createMembershipService({user:()=>state.user,request:(action,payload,signal)=>api(action,payload,false,signal),url:home+'?view=membership',features:()=>state.features,login:()=>auth.require('Sign in to manage your membership.')});
async function api(action, payload, publicOnly=false,signal) {
  const session = publicOnly || !state.client ? null : (await state.client.auth.getSession()).data.session;
  const response = await fetch(mount+'/api/remote', {
    method: 'POST',signal,
    headers: { 'Content-Type': 'application/json', ...(!publicOnly&&session?{Authorization:'Bearer '+session.access_token}:{}) },
    body: JSON.stringify({ action, payload }),
  });
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.error || 'Workspace request failed.'),{status:response.status});
  return data;
}

function report(error) {
  const errors={invalid_credentials:"account.invalid_email_or_password",email_not_confirmed:"account.please_verify_your_email_before_signing_in",otp_expired:"account.this_code_is_invalid_or_has_expired",
    weak_password:"account.use_a_stronger_password",over_request_rate_limit:"account.too_many_attempts_wait_a_moment_and_try",over_email_send_rate_limit:"account.too_many_attempts_wait_a_moment_and_try",
    email_address_not_authorized:"account.email_registration_and_verification_codes_are_awaiting_email"};
  notice(errors[error.code]||(error.status===429?"account.too_many_attempts_wait_a_moment_and_try":"account.the_account_request_could_not_be_completed_try"));
}

function on(id, event, handle) {
  $(id).addEventListener(event, e => {
    try { Promise.resolve(handle(e)).catch(report); } catch (error) { if(!dialog.open)dialog.showModal();report(error); }
  });
}

function connectionError(error) {
  if (error.status === 404 || ['oauth_authorization_expired', 'oauth_authorization_not_found'].includes(error.code)) {
    $('consent').hidden = true;
    notice("account.this_connection_link_has_expired_return_to_codex");
    return;
  }
  throw error;
}

async function showConsent(session) {
  const { data, error } = await state.client.auth.oauth.getAuthorizationDetails(consentId);
  if (error) return connectionError(error);
  if (data.redirect_url) {
    location.assign(data.redirect_url);
    return;
  }
  consentDetails={client:data.client?.name||'Codex',email:session.user?.email||''};
  $('consent-account').hidden=!consentDetails.email;
  renderLanguage();
  $('consent').hidden = false;
}

async function showSession(session) {
  state.user=session?.user||null;
  if(connecting){
    $('auth-close').hidden=true;
    if(session)showGuestPanel('consent');else showGuestPanel('login');
    $('consent').hidden=true;
    $('sign-out').hidden=!session;
    renderLanguage();
    if(!dialog.open)dialog.showModal();
    if(session)await showConsent(session);
    return;
  }
  dialog.close();
  if(query.get('view')==='membership'||query.get('billing')==='1'){
    if(!window.mutyMembership.billingEnabled){
      const address=new URL(location.href);
      for(const key of ['view','billing','checkout_session'])address.searchParams.delete(key);
      history.replaceState(history.state,'',address);
      query.delete('view');
      query.delete('billing');
    }else{
      if(query.get('view')!=='membership'){
        const address=new URL(location.href);
        for(const key of ['billing','tab','from','fromTab'])address.searchParams.delete(key);
        address.searchParams.set('view','membership');history.replaceState(history.state,'',address);
      }
      const css=document.createElement('link');
      css.rel='stylesheet';css.href=new URL('./studio.css',import.meta.url).href;
      document.head.append(css);
      const [{mountMembership},{applyWorkspaceAppearance}]=await Promise.all([
        import('./membership-page.js'),import('./workspace-settings.js'),
      ]);
      applyWorkspaceAppearance();
      document.title='Muty Design · Membership';
      mountMembership($('app'),window.mutyMembership,{home});
      return;
    }
  }
  const {startStudio}=await import('./studio-browser.js');
  await startStudio(auth.workspace.request,auth.signOut,undefined,undefined,undefined,auth);
  if(query.get('connect')==='local')void window.mutyRemote?.openSettings?.({focusModel:true});
  if(!session&&(query.has('work')||query.has('signin'))){
    if(query.has('signin'))history.replaceState(null,'',signInDestination({work:query.get('work'),step:query.get('step')}));
    void auth.require('account').then(ok=>{if(ok&&query.has('work'))location.reload();});
  }
}

function loadProviders() {
  return providersReady??=showLoginOptions(providerConfig);
}

async function showLoginOptions(config) {
  let settings;
  try {
    const response = await fetch(new URL('/auth/v1/settings', config.url), {
      headers: { apikey: config.key }, cache: 'no-store', signal: AbortSignal.timeout(5000),
    });
    if (response.ok) settings = await response.json();
  } catch { /* Existing email accounts can sign in if provider discovery is unavailable. */ }
  const enabled = providers.filter(provider => settings?.external?.[provider] === true);
  const signupsAllowed = settings?.disable_signup !== true;
  for (const provider of providers){
    const button=$(provider+'-login'),available=enabled.includes(provider);
    button.hidden=!available&&provider!=='github';
    button.disabled=!available;
    if(!available&&provider==='github')button.querySelector('[data-copy]').dataset.copy="account.github_sign_in_unavailable";
  }
  $('social-login').hidden=false;
  $('email-login').hidden = settings?.external?.email === false;
  mailReady=config.emailOnboarding===true&&settings?.external?.email!==false;
  $('show-signup').hidden=!signupsAllowed;
  $('send-confirmation').disabled=!mailReady||!signupsAllowed;
  $('signup-service-status').hidden=mailReady&&signupsAllowed;
  $('send-otp').disabled=!mailReady;
  if(consentId)loginContext="account.sign_in_to_your_muty_design_account_then";
  toggleEmailMode(otpMode);
  renderLanguage();
}

function signInDestination(saved = {}, homePath = home) {
  if (typeof saved.consent === 'string' && /^[\w-]{1,256}$/.test(saved.consent)) {
    return consentPath + '?' + new URLSearchParams({authorization_id: saved.consent});
  }
  if (typeof saved.work === 'string' && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(saved.work)) {
    return homePath + '?' + new URLSearchParams({work: saved.work,...(['auto','idea','outline','canvas','export'].includes(saved.step)?{step:saved.step}:{})});
  }
  return homePath;
}

for(const provider of providers)on(provider+'-login','click',async()=>{
  const child=connecting?null:window.open('','muty-sign-in','popup,width=510,height=720');
  const here=new URLSearchParams(location.search);
  const saved={consent:consentId,work:here.get('work'),step:here.get('step')};
  if(child){
    popup=child;
    child.sessionStorage.setItem(popKey,'1');
    child.document.title=t("account.sign_in_to_muty_design");
    child.document.body.textContent=t("account.opening_secure_sign_in");
  }else if(!connecting){
    notice("account.allow_the_sign_in_pop_up_in_your");return;
  }
  sessionStorage.setItem(signInReturnKey,JSON.stringify(saved));
  try{
    const {data,error}=await state.client.auth.signInWithOAuth({provider,options:{redirectTo:location.origin+socialCallback,skipBrowserRedirect:!!child}});
    if(error)throw error;
    if(child){
      child.location.replace(data.url);
      stopPopupWatch();
      const timer=setInterval(async()=>{
        const {data:{session}}=await state.client.auth.getSession();
        if(session&&loginWaiter)finishLogin(session);
        else if(child.closed)stopPopupWatch();
      },650);
      stopPopupWatch=()=>clearInterval(timer);
    }
  }catch(error){child?.close();throw error;}
});

async function finishSocialSignIn() {
  if(!dialog.open)dialog.showModal();
  $('sign-in-return').hidden = false;
  const inPopup=sessionStorage.getItem(popKey)==='1'&&window.opener;
  let destination = '/';
  try {
    destination = signInDestination(JSON.parse(sessionStorage.getItem(signInReturnKey) || '{}') || {});
    sessionStorage.removeItem(signInReturnKey);
    const code = query.get('code');
    if (code) {
      const { data, error } = await state.client.auth.exchangeCodeForSession(code);
      if (error) throw error;
      if (data.session) {
        if(inPopup){window.opener.postMessage({type:'muty-sign-in',ok:true},location.origin);window.close();return;}
        location.replace(destination);
        return;
      }
    }
  } catch { /* The user can retry with a new authorization code. */ }
  if(inPopup)window.opener.postMessage({type:'muty-sign-in',ok:false},location.origin);
  history.replaceState(null, '', socialCallback);
  $('sign-in-return-error').hidden = false;
  $('sign-in-return-link').href = destination;
  $('sign-in-return-link').hidden = false;
}

function showGuestPanel(panel) {
  for (const id of ['login','email','signup','recovery','new-password','consent','sign-in-return']) $(id).hidden = id !== panel;
  notice();
}

for (const [buttonId, panel] of [
  ['email-login','email'], ['back-from-email','login'],
  ['show-signup', 'signup'], ['show-recovery', 'recovery'],
  ['cancel-signup', 'email'], ['cancel-recovery', 'email'],
]) on(buttonId, 'click', () => showGuestPanel(panel));

on('signup-form', 'submit', async event => {
  event.preventDefault();
  if(!mailReady)return;
  const form = event.currentTarget;
  const fields = new FormData(form);
  const { error } = await state.client.auth.signUp({
    email: fields.get('email'), password: fields.get('password'),
    options: { emailRedirectTo: location.origin + signInDestination({consent:consentId,work:query.get('work'),step:query.get('step')}, emailHome) },
  });
  if (error) throw error;
  form.reset();
  showGuestPanel('email');
  notice("account.check_your_email_to_confirm_your_account_then");
});
on('recovery-form', 'submit', async event => {
  event.preventDefault();
  if(!mailReady)return;
  const form = event.currentTarget;
  const { error } = await state.client.auth.resetPasswordForEmail(new FormData(form).get('email'), {
    redirectTo: location.origin + emailHome + '?auth=recovery',
  });
  if (error) throw error;
  form.reset();
  showGuestPanel('email');
  notice("account.if_the_address_matches_an_account_you_will");
});
on('new-password-form', 'submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const { error } = await state.client.auth.updateUser({password: new FormData(form).get('password')});
  if (error) throw error;
  form.reset();
  history.replaceState(null, '', home);
  const { data: { session } } = await state.client.auth.getSession();
  await showSession(session);
  notice("account.your_password_has_been_updated");
});

function toggleEmailMode(useCode){
  otpMode=useCode;
  $('password-mode').setAttribute('aria-pressed',String(!useCode));
  $('otp-mode').setAttribute('aria-pressed',String(useCode));
  $('login-form').hidden=useCode;
  $('show-recovery').hidden=useCode||!mailReady;
  $('otp-request').hidden=!useCode||Boolean(otpAddress);
  $('otp-verify').hidden=!useCode||!otpAddress;
  $('email-service-status').hidden=!useCode||mailReady;
}
on('password-mode','click',()=>{notice();toggleEmailMode(false);});
on('otp-mode','click',()=>{notice();toggleEmailMode(true);});
// Supabase Auth is configured to issue six-digit email codes.
const otpLength=6;
let otpVerifying=false;
$('otp-digits').style.setProperty('--otp-length',otpLength);
const otpInputs=Array.from({length:otpLength},(_,index)=>{
  const input=document.createElement('input');
  input.type='text';
  input.inputMode='numeric';
  input.autocomplete=index===0?'one-time-code':'off';
  input.maxLength=otpLength;
  input.setAttribute('aria-labelledby','otp-label');
  input.setAttribute('aria-description',String(index+1)+' / '+otpLength);
  input.addEventListener('focus',()=>input.select());
  input.addEventListener('input',()=>writeOtp(index,input.value));
  input.addEventListener('paste',event=>{
    event.preventDefault();
    writeOtp(index,event.clipboardData.getData('text'));
  });
  input.addEventListener('keydown',event=>{
    if(event.key==='Backspace'&&!input.value&&index>0){
      event.preventDefault();
      otpInputs[index-1].value='';
      otpInputs[index-1].focus();
      updateOtpSubmit();
    }
    if(event.key==='ArrowLeft'||event.key==='ArrowRight'){
      const target=otpInputs[index+(event.key==='ArrowLeft'?-1:1)];
      if(target){event.preventDefault();target.focus();}
    }
  });
  $('otp-digits').append(input);
  return input;
});
function otpValue(){return otpInputs.map(input=>input.value).join('');}
function updateOtpSubmit(){$('verify-otp').disabled=otpVerifying||otpValue().length!==otpLength;}
function writeOtp(index,text){
  const digits=text.normalize('NFKC').replace(/[^0-9]/g,'').slice(0,otpLength);
  const start=digits.length===otpLength?0:index;
  if(!digits)otpInputs[index].value='';
  for(let i=0;i<digits.length&&start+i<otpLength;i++)otpInputs[start+i].value=digits[i];
  if(digits)otpInputs[Math.min(start+digits.length,otpLength-1)].focus();
  updateOtpSubmit();
}
function resetOtp(){
  $('otp-verify').reset();
  updateOtpSubmit();
}
on('otp-change','click',()=>{otpAddress='';notice();resetOtp();toggleEmailMode(true);$('otp-request').elements.email.focus();});
async function sendOtp(email,button){
  if(!mailReady||button.disabled)return;
  if(Date.now()-otpRequestedAt<60000){notice("account.too_many_attempts_wait_a_moment_and_try");return;}
  button.disabled=true;
  try{
    const {error}=await state.client.auth.signInWithOtp({email,options:{shouldCreateUser:true,emailRedirectTo:location.origin+home}});
    if(error)throw error;
    otpAddress=email;
    otpRequestedAt=Date.now();
    notice();toggleEmailMode(true);renderLanguage();
    resetOtp();otpInputs[0].focus();
  }finally{button.disabled=false;}
}
on('otp-request','submit',event=>{event.preventDefault();return sendOtp(event.currentTarget.elements.email.value.trim(),$('send-otp'));});
on('otp-resend','click',event=>sendOtp(otpAddress,event.currentTarget));
on('otp-verify','submit',async event=>{
  event.preventDefault();
  if(!mailReady||!otpAddress)return;
  const button=$('verify-otp'),token=otpValue();
  if(button.disabled||token.length!==otpLength)return;
  otpVerifying=true;updateOtpSubmit();
  try{
    const {data,error}=await state.client.auth.verifyOtp({email:otpAddress,token,type:'email'});
    if(error)throw error;
    otpAddress='';resetOtp();await completeLogin(data.session);
  }finally{otpVerifying=false;updateOtpSubmit();}
});
async function completeLogin(session){
  notice();
  if(loginWaiter&&!connecting)finishLogin(session);else await showSession(session);
}
on('login-form', 'submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const fields = new FormData(form);
  const { data, error } = await state.client.auth.signInWithPassword({email: fields.get('email'), password: fields.get('password')});
  if (error) throw error;
  form.reset();
  await completeLogin(data.session);
});
on('sign-out', 'click', async () => {
  const { error } = await state.client.auth.signOut(consentId ? {scope: 'local'} : undefined);
  if (error) throw error;
  location.assign(signInDestination({consent: consentId}));
});
for (const [id, method] of [['approve', 'approveAuthorization'], ['deny', 'denyAuthorization']]) {
  on(id, 'click', async () => {
    const { data, error } = await state.client.auth.oauth[method](consentId, { skipBrowserRedirect: true });
    if (error) return connectionError(error);
    location.assign(data.redirect_url);
  });
}
try {
  let data = JSON.parse(document.querySelector('#public-configuration')?.textContent || 'null');
  if (!data) {
    const response = await (window.mutyPublicConfig ?? fetch(mount+'/api/remote'));
    data = await response.json();
    state.features=data.features??state.features;
    if (!response.ok) {
      if (response.status !== 503 || data.code !== 'AUTH_NOT_CONFIGURED') throw new Error(data.error);
      data = null;
    }
  }
  providerConfig=data;
  if (data) state.client = window.supabase.createClient(data.url, data.key, {
    auth: { flowType: 'pkce', detectSessionInUrl: !returningFromProvider },
  });
  if (!data) {
    if (returningFromProvider || connecting || query.get('auth') === 'recovery') showAuthUnavailable();
    else await showSession(null);
  } else if (returningFromProvider) {
    await finishSocialSignIn();
  } else if (connecting && !consentId) {
    if(!dialog.open)dialog.showModal();
    notice("account.this_connection_link_is_missing_information_return_to");
  } else {
    const { data: { session } } = await state.client.auth.getSession();
    if(connecting)await loadProviders();
    if (session && query.get('auth') === 'recovery' && query.has('code')) {
      $('new-password').hidden = false;
      dialog.showModal();
    } else {
      await showSession(session);
    }
  }
} catch (error) { if(!dialog.open)dialog.showModal();report(error); }
