const { randomUUID } = require('node:crypto');
const nativeVersion=require('./package.json').version;
const sleep = ms => new Promise(r=>setTimeout(r,ms));
const framePhases=Object.freeze({source_mismatch:'L’adresse ouverte ne correspond pas à la vidéo partagée. Ouvrez l’épisode puis cliquez sur Partager la vidéo.',frame_error:'Le moteur ne répond pas à l’inspection des cadres vidéo.',no_video:'Page ouverte, aucune balise vidéo détectée. Lancez l’épisode dans la vue Vidéo.',video_hidden:'Vidéo détectée mais non identifiable comme lecteur principal. Affichez la vue Vidéo.',embed_wait:'Le cadre de lecture intégré n’est pas encore accessible.',loading:'Page vidéo en chargement.',no_frame:'Vue vidéo non disponible.'});
const defaults=Object.freeze({warmupDelayMs:1200,warmupMaxMs:3000,seekTolerance:.35,stallGraceMs:2000});
function desktopSettings(input={}){const bounded=(k,min,max)=>typeof input[k]==='number'&&Number.isFinite(input[k])?Math.min(max,Math.max(min,input[k])):defaults[k];return {warmupDelayMs:bounded('warmupDelayMs',300,5000),warmupMaxMs:bounded('warmupMaxMs',500,5000),seekTolerance:bounded('seekTolerance',.15,.5),stallGraceMs:bounded('stallGraceMs',900,5000)};}
function timed(promise,ms=2000){let timer;return Promise.race([Promise.resolve(promise),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Lecteur sans réponse')),ms);})]).finally(()=>clearTimeout(timer));}
function publicUrl(value){
  const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password||!u.hostname.includes('.')||/^\d|^\[|\.(?:local|internal|localhost)$/i.test(u.hostname))throw Error('Adresse HTTPS publique requise.');return u;
}
function roomFromUrl(value,origin){try{const u=new URL(value);if(u.origin!==origin)return null;const p=new URLSearchParams(u.hash.slice(1));const r={roomId:p.get('room'),secret:p.get('key'),peerId:p.get('peer')};return /^[a-f0-9]{24}$/.test(r.roomId||'')&&/^[a-f0-9]{48}$/.test(r.secret||'')&&/^[a-z0-9_-]{12,64}$/i.test(r.peerId||'')?r:null;}catch{return null;}}
function crunchyHost(h){return h==='crunchyroll.com'||h.endsWith('.crunchyroll.com');}
function episodeId(u){return u.pathname.match(/\/watch\/([^/]+)/i)?.[1];}
function samePage(a,b){try{const u=new URL(a),v=new URL(b);if(crunchyHost(u.hostname)&&crunchyHost(v.hostname)&&episodeId(u)&&episodeId(u)===episodeId(v))return true;return u.origin===v.origin&&u.pathname===v.pathname&&u.search===v.search&&u.hash===v.hash;}catch{return false;}}
function validResolvedPage(final,source){return samePage(final.href,source.href)||(!crunchyHost(source.hostname)&&final.origin===source.origin);}
function sameSource(a,b){return !!a&&!!b&&a.type===b.type&&a.url===b.url&&a.format===b.format;}
// Runs in each real browser frame. Never extracts media, cookies or credentials.
function videoOperation({action='sample',position,volume,token,nonce,warmupDelayMs=1200,warmupMaxMs=3000,seekTolerance=.35}){
  const pool=[];function scan(root){for(const v of root.querySelectorAll('video'))pool.push(v);for(const el of root.querySelectorAll('*'))if(el.shadowRoot)scan(el.shadowRoot);}
  scan(document);
  function score(v){const r=v.getBoundingClientRect();const area=Math.max(0,r.width)*Math.max(0,r.height);const duration=Number.isFinite(v.duration)?v.duration:0;
    // A compact/hidden WebContentsView can temporarily have no useful layout rectangle.
    // Only keep an invisible candidate when it has strong evidence of an actual episode,
    // not a hidden thumbnail, ad or uninitialised video element.
    const established=v.readyState>=2&&v.videoWidth>=160&&v.videoHeight>=90&&duration>=120;
    if(area<100&&!established)return -1;
    // A visible short video is supported; long episodes take precedence over previews.
    return Math.max(100,area)+(duration>=120?1e6:0)+(v.readyState>=1?1e5:0)+(!v.paused?200000:0)-(v.muted?1000:0)-(duration>0&&duration<30?Math.min(area/2,300000):0);}
  const candidates=pool.filter(x=>x.isConnected),ranked=candidates.map(v=>({v,score:score(v)})).filter(x=>x.score>0).sort((a,b)=>b.score-a.score);
  const v=ranked[0]?.v;
  if(action==='probe')return {score:ranked[0]?.score??-1,count:candidates.length,duration:v&&Number.isFinite(v.duration)?v.duration:0};
  if(!v)return null;
  const key='__duosyncNativeMedia';let state=window[key];
  if(!state||state.video!==v||state.token!==token){
    if(state?.cleanup)state.cleanup();state={video:v,token,events:[],suppressed:0,prep:null,waitingKey:false};window[key]=state;
    const listeners=[];for(const name of ['play','pause','seeking','ended','waitingforkey','playing','loadedmetadata','emptied']){const fn=()=>{if(name==='waitingforkey')state.waitingKey=true;if(['playing','emptied','loadedmetadata'].includes(name))state.waitingKey=false;if(['play','pause','seeking','ended'].includes(name)&&Date.now()>state.suppressed)state.events.push({name,position:v.currentTime});};v.addEventListener(name,fn);listeners.push([name,fn]);}
    state.cleanup=()=>{if(state.prep?.timer)clearTimeout(state.prep.timer);if(state.prep?.warming&&!v.paused)v.pause();listeners.forEach(([n,f])=>v.removeEventListener(n,f));};
  }
  const suppress=()=>{state.suppressed=Date.now()+500;state.events=[];};
  const cancelPrep=()=>{if(state.prep?.timer)clearTimeout(state.prep.timer);if(state.prep?.warming){suppress();v.pause();}state.prep=null;};
  const ahead=()=>{let n=0;for(let i=0;i<v.buffered.length;i++)if(v.buffered.start(i)<=v.currentTime+.15&&v.buffered.end(i)>=v.currentTime)n=Math.max(n,v.buffered.end(i)-v.currentTime);return n;};
  const sample=(phase)=>({position:v.currentTime||0,duration:Number.isFinite(v.duration)?v.duration:0,paused:v.paused,seeking:v.seeking,readyState:v.readyState,ahead:ahead(),phase:phase||(v.error?'error':state.waitingKey?'key':v.seeking?'seeking':v.readyState<1?'metadata':v.paused?'paused':'playing'),events:state.events.splice(0)});
  const align=()=>{if(Number.isFinite(position)&&v.readyState>=1&&!v.seeking&&Math.abs(v.currentTime-position)>.12){suppress();try{v.currentTime=Math.max(0,position);}catch{}}};
  const sufficient=()=>!v.error&&!state.waitingKey&&(v.readyState>=3||(v.readyState>=2&&ahead()>.5));
  if(action==='detach'){cancelPrep();if(Number.isFinite(volume))try{v.volume=volume;}catch{}state.cleanup();delete window[key];return true;}
  if(action==='volume'){try{if(Math.abs(v.volume-volume)>.01)v.volume=volume;}catch{}return true;}
  if(action==='prepare'){
    const id=String(nonce||'')+':'+String(position);
    if(!state.prep||state.prep.id!==id){cancelPrep();suppress();if(!v.paused)v.pause();try{v.preload='auto';}catch{}state.prep={id,at:Date.now(),attempted:false,warming:false,blocked:false,aligned:false,realigned:false};}
    const p=state.prep;
    if(p.blocked&&!v.paused&&v.readyState>=2)p.blocked=false;
    if(v.error)return sample('error');
    if(v.readyState>=1&&!p.aligned&&!v.seeking){align();p.aligned=true;}
    if(v.seeking)return sample('seeking');
    const aligned=()=>Math.abs(v.currentTime-position)<=seekTolerance;
    if(sufficient()&&(aligned()||p.warming||!v.paused)&&(!p.blocked||!v.paused)){
      if(p.timer)clearTimeout(p.timer);p.timer=null;p.warming=false;p.blocked=false;suppress();if(!v.paused)v.pause();
      if(!aligned()&&!p.realigned){align();p.realigned=true;}
      if(!v.seeking&&aligned()&&sufficient()&&v.paused)return sample('ready');
      return sample('seeking');
    }
    if(!p.attempted&&Date.now()-p.at>=warmupDelayMs&&!v.seeking){
      p.attempted=true;p.warming=true;suppress();
      // Some adaptive players fetch/decrypt only after play(). Warm up briefly, then pause and re-align.
      // Never send ready until the actual frame is available, paused, and at the common position.
      p.timer=setTimeout(()=>{if(state.prep!==p)return;p.warming=false;p.timer=null;suppress();v.pause();if(v.readyState>=1&&!v.seeking&&!p.realigned){align();p.realigned=true;}},warmupMaxMs);
      try{Promise.resolve(v.play()).catch(()=>{if(state.prep===p){p.blocked=true;p.warming=false;clearTimeout(p.timer);p.timer=null;}});}catch{p.blocked=true;p.warming=false;clearTimeout(p.timer);p.timer=null;}
    }
    return sample(state.waitingKey?'key':p.warming?'warmup':p.blocked?'blocked':v.readyState<1?'metadata':'loading');
  }
  if(action!=='sample'){
    cancelPrep();suppress();
    if(action==='pause')v.pause();align();
    if(action==='play'){return Promise.race([v.play().then(()=>true).catch(e=>({error:String(e.message||e)})),new Promise(r=>setTimeout(()=>r({error:'Délai de démarrage dépassé'}),4500))]);}
  }
  return sample();
}

class DesktopSync {
  constructor({context,origin,status=()=>{},onSource=()=>{},socketFactory=url=>new WebSocket(url),now=()=>Date.now()}){Object.assign(this,{context,origin,status,onSource,socketFactory,now});this.mode='solo';this.token=randomUUID();this.speakers=new Set();this.duck={normal:75,level:25,enabled:true};this.offset=0;this.generation=0;this.messageQueue=Promise.resolve();this.lastPing=0;this.lastReport=0;this.lastVolume=null;this.settings={...defaults};this.lastNativeReport=0;this.lastNativeSignature='';}
  async duo(page){if(this.mode==='duo'&&this.roomPage===page)return;await this.disconnect();this.mode='duo';this.roomPage=page;this.status('Ouvrez votre salle dans le navigateur DuoSync.');if(!this.timer)this.timer=setInterval(()=>this.tick().catch(e=>this.status('Lecteur : '+e.message)),220);}
  async solo(){this.mode='solo';clearInterval(this.timer);this.timer=null;await this.disconnect();this.status('Mode solo · lecture indépendante.');}
  async disconnect(){this.generation++;this.cancel();const old=this.socket;this.socket=null;this.config=null;this.authed=false;this.source=null;this.playback=null;this.speakers.clear();if(old)try{old.close();}catch{};if(this.frame){try{await this.frame.evaluate(videoOperation,{action:'detach',volume:this.duck.normal/100,token:this.token});}catch{}this.frame=null;}this.lastVolume=null;this.lastNativeSignature='';}
  cancel(){this.pending=null;this.ack=null;clearTimeout(this.playTimer);this.playTimer=null;this.commandRevision=-1;}
  send(m){if(this.socket?.readyState===1){this.socket.send(JSON.stringify(m));return true;}return false;}
  nativeReport(phase,s=null){const signature=JSON.stringify([phase,s?.readyState??null,this.pending?.nonce||null]);if(signature===this.lastNativeSignature&&this.now()-this.lastNativeReport<1800)return;this.lastNativeSignature=signature;this.lastNativeReport=this.now();this.send({t:'native-status',phase,nativeVersion,nonce:this.pending?.nonce||null,readyState:s?.readyState??null,ahead:s?.ahead||0});}
  async tick(){if(this.busy||this.mode!=='duo')return;this.busy=true;try{
    if(!this.roomPage||this.roomPage.isClosed()){await this.disconnect();this.status('Salle fermée · rouvrez-la depuis DuoSync Desktop.');return;}
    const c=roomFromUrl(this.roomPage.url(),this.origin);if(!c){if(this.socket)await this.disconnect();return;}
    // Wait until web session has been authenticated; never create a ghost room participant.
    const generationAtStart=this.generation;const accepted=await this.roomPage.evaluate(()=>document.getElementById('connText')?.textContent==='Salle connectée').catch(()=>false);if(this.mode!=='duo'||generationAtStart!==this.generation)return;if(!accepted){if(this.socket)await this.disconnect();return;}
    if(!this.socket||JSON.stringify(c)!==JSON.stringify(this.config)){await this.disconnect();if(this.mode==='duo')this.connect(c);return;}
    if(!this.authed)return;
    if(this.now()-this.lastPing>3000){this.lastPing=this.now();this.send({t:'ping',sent:this.lastPing});}
    if(this.source?.type!=='external')return;
    const generation=this.generation;const frame=await this.selectFrame();if(generation!==this.generation)return;if(!frame){this.reportFrameProblem();if(this.playback?.playing&&this.now()-this.lastReport>=750){this.lastReport=this.now();this.send({t:'report',position:this.playback.position||0,ready:false,bufferedAhead:0,stalled:true});}return;}
    if(this.pending&&this.ack!==this.pending.nonce){const p=this.pending;const sample=await timed(frame.evaluate(videoOperation,{action:'prepare',position:p.position,token:this.token,nonce:p.nonce,...this.settings}),2200).catch(()=>null);if(this.pending!==p||generation!==this.generation)return;this.nativeReport(sample?.phase||'loading',sample);if(sample&&!['key','error','blocked'].includes(sample.phase)&&!sample.seeking&&sample.paused&&Math.abs(sample.position-p.position)<=this.settings.seekTolerance&&(sample.readyState>=3||(sample.readyState>=2&&sample.ahead>.5))){if(this.send({t:'ready',nonce:p.nonce})){this.ack=p.nonce;this.nativeReport('ready',sample);this.status('Vidéo prête · attente du partenaire.');}}else if(sample?.phase==='blocked'||sample?.phase==='key'||sample?.phase==='error'){this.status(sample.phase==='key'?'Attente de la licence DRM du lecteur.':sample.phase==='blocked'?'Lecture refusée : essayez de lancer la vidéo dans le lecteur officiel.':'Erreur du lecteur natif.');}return;}
    const s=await timed(frame.evaluate(videoOperation,{action:'sample',token:this.token}),2200).catch(()=>null);if(!s||generation!==this.generation)return;this.nativeReport(this.pending&&s.readyState>=2&&!s.seeking?'ready':s.phase||(s.paused?'paused':'playing'),s);
    if(this.pending&&!s.paused)await frame.evaluate(videoOperation,{action:'pause',token:this.token}).catch(()=>{});
    const vol=(this.duck.enabled&&this.speakers.size?Math.min(this.duck.normal,this.duck.level):this.duck.normal)/100;if(vol!==this.lastVolume){await frame.evaluate(videoOperation,{action:'volume',volume:vol,token:this.token}).catch(()=>{});this.lastVolume=vol;}
    if(!this.pending&&!this.playTimer&&!this.playback?.playing&&!s.paused&&!s.events.some(e=>e.name==='play')){await frame.evaluate(videoOperation,{action:'pause',token:this.token}).catch(()=>{});this.send({t:'intent',action:'play'});}
    if(!this.pending&&!this.playTimer){for(const e of s.events){if(e.name==='play'&&!this.playback?.playing){await frame.evaluate(videoOperation,{action:'pause',token:this.token}).catch(()=>{});this.send({t:'intent',action:'play'});}else if(e.name==='pause'&&this.playback?.playing)this.send({t:'intent',action:'pause'});else if(e.name==='seeking'&&Number.isFinite(e.position))this.send({t:'intent',action:'seek',position:e.position});else if(e.name==='ended')this.send({t:'intent',action:'pause'});}}
    if(this.now()-this.lastReport>=750){this.lastReport=this.now();const expected=!!this.playback?.playing&&this.now()+this.offset>(this.playback.startedAt||0)+this.settings.stallGraceMs;this.send({t:'report',position:s.position,bufferedAhead:s.ahead,ready:s.readyState>=2,stalled:expected&&(s.paused||s.seeking||(s.readyState<3&&s.ahead<.15))});}
  }finally{this.busy=false;}}
  connect(c){this.config=c;const u=new URL(this.origin);u.protocol='wss:';u.pathname=`/api/room/${c.roomId}/ws`;const ws=this.socketFactory(u.href);this.socket=ws;this.status('Connexion du lecteur local à la salle…');
    ws.onopen=()=>{if(ws===this.socket)this.send({t:'auth',...c,kind:'desktop',name:'DuoSync Desktop'});};
    ws.onmessage=e=>{this.messageQueue=this.messageQueue.then(async()=>{if(ws!==this.socket)return;await this.message(JSON.parse(e.data));}).catch(err=>this.status('Synchronisation : '+err.message));};
    ws.onclose=()=>{if(ws!==this.socket)return;this.socket=null;this.authed=false;this.cancel();if(this.frame)void this.frame.evaluate(videoOperation,{action:'pause',token:this.token}).catch(()=>{});this.status('Connexion interrompue · reconnexion.');};ws.onerror=()=>this.status('Connexion au serveur indisponible.');
  }
  async message(m){
    if(this.mode!=='duo')return;
    if(m.t==='welcome'||m.t==='state'){
      if(m.t==='welcome'){this.authed=true;this.offset=m.serverNow-this.now();this.status('Desktop connecté à la salle.');this.send({t:'ping',sent:this.now()});}
      if(!sameSource(this.source,m.source)&&!(this.source==null&&m.source==null)){this.cancel();const generation=++this.generation;if(this.frame){await this.frame.evaluate(videoOperation,{action:'pause',token:this.token}).catch(()=>{});await this.frame.evaluate(videoOperation,{action:'detach',volume:this.duck.normal/100,token:this.token}).catch(()=>{});}if(this.mode!=='duo'||generation!==this.generation)return;this.frame=null;this.lastVolume=null;this.source=m.source;this.videoGeneration=null;this.loadedSourceUrl=null;this.lastNativeSignature='';this.lastProbe=0;this.lastFrameProblem=null;this.targetPage=null;this.framePhase='loading';if(this.source?.type==='external')await this.openSource();if(this.mode!=='duo'||generation!==this.generation)return;this.onSource(this.source);}
      this.source=m.source;this.playback=m.playback;
      if(this.source?.type==='external'&&m.playback?.pending&&this.pending?.nonce!==m.playback.nonce){this.pending={position:m.playback.position,nonce:m.playback.nonce};this.ack=null;}
      if(!m.playback?.pending&&this.pending){this.pending=null;this.ack=null;}
      if(m.t==='welcome'&&this.source?.type==='external'&&m.playback?.playing)this.send({t:'intent',action:'pause'});
    }else if(m.t==='desktop-config'){this.settings=desktopSettings(m);}
    else if(m.t==='pong'){if(Number.isFinite(m.sent))this.offset=m.serverNow-(m.sent+this.now())/2;this.roster(m.peers);}
    else if(m.t==='roster')this.roster(m.peers);
    else if(m.t==='speaking'){m.active?this.speakers.add(m.peerId):this.speakers.delete(m.peerId);}
    else if(m.t==='duck-settings'&&m.peerId===this.config?.peerId){this.duck={normal:m.normal,level:m.level,enabled:m.enabled};this.lastVolume=null;}
    else if(m.t==='command'&&this.source?.type==='external')await this.command(m);
    else if(m.t==='notice'||m.t==='error')this.status(m.message);
  }
  roster(peers){if(Array.isArray(peers))this.speakers=new Set(peers.filter(p=>p.speaking).map(p=>p.peerId));}
  async openSource(){if(this.mode!=='duo')return;const u=publicUrl(this.source.url);if(u.origin===this.origin)throw Error('Une salle ne peut pas devenir un lecteur.');if(this.source.format==='embed'){this.targetPage=this.roomPage;await this.roomPage.bringToFront().catch(()=>{});return;}
    // Reuse the dedicated tab; same profile and service login as solo mode.
    if(!this.videoPage||this.videoPage.isClosed())this.videoPage=await this.context.newPage();this.targetPage=this.videoPage;
    if(!samePage(this.videoPage.url(),u.href)){const p=this.videoPage,generation=this.generation;void p.goto(u.href,{waitUntil:'domcontentloaded',timeout:45000}).then(()=>{if(generation===this.generation){try{const final=publicUrl(p.url());if(validResolvedPage(final,u))this.loadedSourceUrl=final.href;}catch{}}}).catch(()=>this.status('Page vidéo en chargement ou accès à confirmer.'));}else this.loadedSourceUrl=this.videoPage.url();
    await this.videoPage.bringToFront().catch(()=>{});this.status('Épisode ouvert · recherche du lecteur HTML5.');}
  reportFrameProblem(){const phase=this.framePhase||'no_frame';this.nativeReport(phase);if(this.lastFrameProblem!==phase){this.lastFrameProblem=phase;this.status(framePhases[phase]||framePhases.no_frame);}}
  async selectFrame(){
    const page=this.targetPage, generation=this.generation;
    const unavailable=phase=>{if(generation===this.generation){this.frame=null;this.lastVolume=null;this.framePhase=phase;}return null;};
    if(!page||page.isClosed())return unavailable('no_frame');
    // Source identity is checked before inspecting remote documents. Never control a different episode.
    if(this.source?.format!=='embed'&&!samePage(page.url(),this.source.url)&&!(this.loadedSourceUrl&&samePage(page.url(),this.loadedSourceUrl)))return unavailable(page.isLoading?.()?'loading':'source_mismatch');
    let frames=[];try{frames=page.frames()||[];}catch{return unavailable('frame_error');}
    if(this.source?.format==='embed'){
      const u=new URL(this.source.url);let root=null;
      try{const iframe=await page.locator('#youtube iframe').first().elementHandle({timeout:300});if(iframe){const src=await iframe.getAttribute('src');if(src&&samePage(new URL(src,page.url()).href,u.href))root=await iframe.contentFrame();}}catch{}
      if(!root)return unavailable('embed_wait');
      frames=frames.filter(f=>{try{for(let x=f;x;x=x.parentFrame())if(x===root)return true;}catch{}return false;});
    }
    if(!frames.length)return unavailable(page.isLoading?.()?'loading':'frame_error');
    const probe=async f=>{try{const p=await timed(Promise.resolve().then(()=>f.evaluate(videoOperation,{action:'probe'})),3500);return {f,p,failed:p==null};}catch{return {f,p:null,failed:true};}};
    if(this.frame&&frames.includes(this.frame)&&this.now()-(this.lastProbe||0)<1800){const {p}=await probe(this.frame);if(generation!==this.generation)return null;if(p&&p.score>0){this.framePhase=null;this.lastFrameProblem=null;return this.frame;}}
    this.lastProbe=this.now();
    const scored=await Promise.all(frames.map(probe));if(generation!==this.generation)return null;
    scored.sort((a,b)=>(b.p?.score??-Infinity)-(a.p?.score??-Infinity));const selected=scored.find(x=>x.p&&x.p.score>0)?.f||null;
    if(!selected)return unavailable(scored.some(x=>x.failed)?'frame_error':scored.some(x=>x.p?.count>0)?'video_hidden':page.isLoading?.()?'loading':'no_video');
    if(selected!==this.frame){this.frame=selected;this.lastVolume=null;this.ack=null;}
    this.framePhase=null;this.lastFrameProblem=null;return selected;
  }
  async command(c){if(this.mode!=='duo')return;const generation=this.generation;if(Number.isFinite(c.revision)&&c.revision<this.commandRevision)return;this.commandRevision=c.revision??this.commandRevision;
    if(c.action!=='correct'){clearTimeout(this.playTimer);this.playTimer=null;this.pending=null;this.ack=null;}
    if(c.action==='prepare'){this.pending={nonce:c.nonce,position:c.position};return;}
    if(c.action==='playAt'){const generation=this.generation,revision=this.commandRevision;this.playTimer=setTimeout(async()=>{this.playTimer=null;if(generation!==this.generation||this.mode!=='duo'||revision!==this.commandRevision)return;const f=await this.selectFrame();if(generation!==this.generation||revision!==this.commandRevision||this.mode!=='duo')return;if(!f){this.reportFrameProblem();this.send({t:'intent',action:'pause'});return;}const r=await f.evaluate(videoOperation,{action:'play',position:c.position,token:this.token}).catch(e=>({error:e.message}));if(generation!==this.generation||revision!==this.commandRevision||this.mode!=='duo')return;if(r?.error){this.nativeReport('blocked');this.send({t:'intent',action:'pause'});this.status('Lecture refusée : cliquez sur Lecture dans le lecteur officiel.');}else this.status('Lecture commune demandée au lecteur.');},Math.max(0,c.startAt-(this.now()+this.offset)));return;}
    const f=await this.selectFrame();if(f&&this.mode==='duo'&&generation===this.generation)await f.evaluate(videoOperation,{action:c.action==='correct'?'seek':'pause',position:c.position,token:this.token}).catch(()=>{});
  }
  async share(url){if(this.mode!=='duo'||!this.authed)throw Error('Rejoignez d’abord votre salle.');const u=publicUrl(url);if(u.origin===this.origin)throw Error('Choisissez un onglet vidéo.');this.send({t:'source',source:{type:'external',url:u.href}});}
}
module.exports={DesktopSync,publicUrl,roomFromUrl,videoOperation,sameSource,samePage,desktopSettings};
