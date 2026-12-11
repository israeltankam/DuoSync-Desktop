// A media navigation must never strand the room or erase the persistent media profile.
const {publicUrl}=require('./controller.cjs');
const expected=new WeakMap();
function installNavigationPolicy(wc,{kind,getOrigin=()=>'',onBlocked=()=>{}}){
  const allowed=url=>{try{const u=publicUrl(url);return kind!=='room'||u.origin===getOrigin();}catch{return false;}};
  function check(e,arg,_same,main){
    // Support both Electron event-object and older positional signatures.
    const details=arg&&typeof arg==='object'?arg:e;
    if((details.isMainFrame??e.isMainFrame??main)===false)return;
    const url=details.url??e.url??(typeof arg==='string'?arg:null);
    if(!allowed(url)){onBlocked(url);e.preventDefault();}
  }
  wc.on('will-navigate',check);wc.on('will-redirect',check);
  wc.on('will-prevent-unload',e=>{
    // Electron's preventDefault here explicitly *allows* departure. Only for
    // a video navigation initiated by DuoSync, never the trusted room document.
    if(kind==='video'&&expected.has(wc))e.preventDefault();
  });
}
function mediaAddress(value){const u=publicUrl(value);if(!u.port&&u.pathname==='/'&&!u.search&&!u.hash&&['youtube.com','crunchyroll.com'].includes(u.hostname))u.hostname='www.'+u.hostname;return u.href;}
function retryable(e){return ['ERR_FAILED','ERR_ABORTED'].includes(e?.code)||[-2,-3].includes(e?.errno)||/\bERR_(?:FAILED|ABORTED)\b/.test(String(e?.message||''));}
function cancelled(){const e=Error('Navigation remplacée.');e.code='DUOSYNC_CANCELLED';return e;}
function bounded(p,ms){let timer;return Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>{const e=Error('Le site met trop de temps à répondre.');e.code='DUOSYNC_TIMEOUT';reject(e);},ms);})]).finally(()=>clearTimeout(timer));}
async function explicitLoad(wc,url,{current=()=>true,timeout=18000}={}){
  if(!current())throw cancelled();const token={};expected.set(wc,token);
  try{const result=await bounded(Promise.resolve().then(()=>{if(!current())throw cancelled();return wc.loadURL(url);}),timeout);if(!current())throw cancelled();return result;}
  finally{if(expected.get(wc)===token)expected.delete(wc);}
}
async function loadMedia(wc,url,{current=()=>true,onStatus=()=>{},timeout=18000}={}){
  const href=mediaAddress(url);if(!current())throw cancelled();
  try{if(wc.isLoadingMainFrame?.())wc.stop?.();}catch{}
  try{onStatus('loading',href);const r=await explicitLoad(wc,href,{current,timeout});onStatus('loaded',href);return r;}
  catch(e){if(!current())throw cancelled();if(!retryable(e)&&e.code!=='DUOSYNC_TIMEOUT'){onStatus('failed',href,e);throw e;}
    // A provisional navigation may fail while leaving the existing document active.
    // Reset just that document once, not the browser profile or its cookies.
    onStatus('retrying',href,e);try{wc.stop?.();}catch{}
    try{await explicitLoad(wc,'about:blank',{current,timeout:5000});}catch(resetError){if(!current())throw cancelled();onStatus('reset_failed',href,resetError);throw resetError;}
    try{const r=await explicitLoad(wc,href,{current,timeout});onStatus('loaded',href);return r;}catch(last){if(!current())throw cancelled();onStatus('failed',href,last);throw last;}
  }
}
module.exports={installNavigationPolicy,mediaAddress,explicitLoad,loadMedia,retryable};
