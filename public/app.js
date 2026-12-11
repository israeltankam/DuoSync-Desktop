/* Pure, testable microphone activity detector and volume ducking helpers. */
function duckingVolume(normal, duckLevel, enabled, speaking){
  const max=Math.max(0,Math.min(1,Number(normal)||0));
  const duck=Math.max(0,Math.min(1,Number(duckLevel)||0));
  return enabled && speaking ? Math.min(max,duck) : max;
}
function createSpeechDetector(){
  let background=.0025, envelope=0, hits=0, voiceUntil=0, previous=false;
  return {
    update(level,now){
      const sample=Number.isFinite(level)?Math.max(0,Math.min(level,1)):0;
      envelope=envelope*.48+sample*.52;
      // Dynamic noise baseline adapts slowly even if the environment is noisy.
      if(envelope<background*1.7) background=.974*background+.026*Math.max(.0002,envelope);
      else if(now>voiceUntil+2200)background=.993*background+.007*envelope;
      background=Math.max(.0004,Math.min(.15,background));
      const threshold=Math.max(.002,background*2.5);
      const activity=envelope>threshold;
      hits=activity?Math.min(4,hits+1):0;
      if(hits>=2||envelope>threshold*1.9)voiceUntil=now+1050;
      const speaking=now<voiceUntil;
      const changed=speaking!==previous;previous=speaking;
      return {speaking,changed,threshold,level:envelope,noise:background};
    }
  };
}

function voiceGain(value){const n=Number(value);return Number.isFinite(n)&&n>0?Math.min(8,Math.max(1,n)):2;}
function speechGate(enabled,speaking){return enabled&&!speaking?.015:1;}
function createNoiseGateDetector(){
  let baseline=.001,envelope=0,hold=0,previous=false,warm=[],started=null,recent=[];
  return {update(level,now){
    const x=Math.max(0,Math.min(1,Number(level)||0));if(started===null)started=now;
    envelope=envelope*.45+x*.55;
    if(now-started<490){warm.push(x);baseline=Math.max(.00025,warm.slice().sort((a,b)=>a-b)[Math.floor(warm.length*.5)]||.00025);return {speaking:false,changed:false,threshold:baseline*2.15,level:envelope,noise:baseline};}
    recent.push(x);if(recent.length>25)recent.shift();
    // A sustained stationary floor (fan, hiss) must not hold the gate open forever.
    if(recent.length===25){const q=recent.slice().sort((a,b)=>a-b),median=q[12];if(q[22]<Math.max(.0005,q[2])*1.55&&median>baseline*1.35){baseline=median;hold=Math.min(hold,now);}}
    const threshold=Math.max(.0012,baseline*2.15);const activity=envelope>threshold;
    if(activity)hold=now+650;else if(now>=hold||envelope<baseline*1.35)baseline=Math.max(.00025,baseline*.96+envelope*.04);
    const speaking=now<hold,changed=speaking!==previous;previous=speaking;
    return {speaking,changed,threshold,level:envelope,noise:baseline};
  }};
}
/* DuoSync client: no build step. Cloudflare serves this file verbatim. */
const $ = id => document.getElementById(id);
const show = (id, yes) => $(id).classList.toggle('hidden', !yes);
const notice = (text, ms = 4500) => { if((document.body?.classList?.contains?.('desktop-ui3')&&document.body.dataset.duoView!=='advanced')||(document.body?.classList?.contains?.('web-ui3')&&!($('webSettingsPanel').open&&$('developerMode').checked))){if(/^(?:Vidéo partagée|Reprise demandée)/.test(text))return;if(/(?:WebRTC|ICE|SDP|TURN|Lecteur Desktop|code \d+)/i.test(text))text='Un problème empêche la lecture ou l’appel. Vérifiez vos paramètres.';} $('toast').textContent = text; show('toast', true); clearTimeout(notice.timer); notice.timer = setTimeout(() => show('toast', false), ms); };
const fmt = s => !Number.isFinite(s) ? '00:00' : `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const randomId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
const urlState = () => { const p = new URLSearchParams(location.hash.slice(1)); return {roomId:p.get('room'),secret:p.get('key')}; };
// Short non-secret room fingerprint to verify the two devices really joined the same room.
function roomCode(roomId) {
  let h = 2166136261;
  for (const ch of String(roomId || '')) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16).toUpperCase().padStart(8, '0').slice(0, 6);
}
const savedName = localStorage.getItem('duosync-name') || 'Moi';
const peerId = localStorage.getItem('duosync-peer-id') || randomId();
localStorage.setItem('duosync-peer-id', peerId);
// Local association identity is appended only to this browser's address. Invitations omit it.
if (/^[a-f0-9]{24}$/.test(new URLSearchParams(location.hash.slice(1)).get('room')||'') && /^[a-f0-9]{48}$/.test(new URLSearchParams(location.hash.slice(1)).get('key')||'')) {
  const p=new URLSearchParams(location.hash.slice(1));
  if(p.get('peer')!==peerId){p.set('peer',peerId);history.replaceState(null,'',location.pathname+location.search+'#'+p.toString());}
}
const desktopQuery=new URLSearchParams(location.search);
const desktopShell=desktopQuery.get('desktop')==='1';
const webUI=!desktopShell&&document.body?.dataset?.webUi==='3';
let webIdle=webUI,webSeen=false,webView='home';
const d = { ...urlState(), desktopSolo:desktopShell&&desktopQuery.get('desktopMode')==='solo', authRejected:false, ws:null, source:null, playback:{position:0,playing:false,pending:false,revision:0}, peers:[], serverOffset:0,
  playerMode:null, hls:null, dash:null, yt:null, ytReady:false, sourceKey:'', preparing:null, prepareTimer:null, playTimer:null,
  connected:false, lastRosterAt:0, micStream:null, voiceStream:null, voiceInput:null, voiceGate:null, voiceFilters:null, audioContext:null, analyser:null, rtc:null, remoteId:null, queuedIce:[], speaking:false,
  otherSpeaking:new Set(), lastSpeech:0, voiceConnected:false, normalVolume:0.75, duckLevel:0.25, duckEnabled:true, voiceMonitor:null,
  micReady:false, ending:false, rtcRetry:null, sourceLoadPromise:Promise.resolve(),
  voicePhase:'off',voiceError:'',voiceAck:false,iceLabel:'TURN non vérifié',voiceSince:0,voiceWatchdog:null,voiceLog:[],voiceSignal:{sentOffer:0,receivedOffer:0,sentAnswer:0,receivedAnswer:0,sentIce:0,receivedIce:0,serverConfirmed:0},voiceLastEvent:'—',voiceIceGathering:'new',voiceSignalling:'stable',relayActive:false,relayNode:null,relayMute:null,relayGain:null,relayPlayAt:0,relayReceived:0,relaySent:0,relayStarting:false,relayLastAttempt:0,chatOpen:false,chatUnread:0,chatMessages:[],chatKnown:new Set(),chatPending:null };

// Save only a room whose credentials were accepted by the server, never the creator PIN.
const lastRoomKey='duosync-last-room';
function validRoom(r){return !!r && /^[a-f0-9]{24}$/.test(r.roomId||'') && /^[a-f0-9]{48}$/.test(r.secret||'');}
function readLastRoom(){try{const r=JSON.parse(localStorage.getItem(lastRoomKey)||'null');return validRoom(r)?r:null;}catch{return null;}}
function rememberRoom(r){if(validRoom(r))try{localStorage.setItem(lastRoomKey,JSON.stringify({roomId:r.roomId,secret:r.secret}));}catch{}}
function forgetLastRoom(){try{localStorage.removeItem(lastRoomKey);}catch{}}
const savedRoom=readLastRoom();
if(webUI&&!location.hash&&!validRoom(d)&&savedRoom){Object.assign(d,savedRoom);history.replaceState(null,'',location.pathname+location.search+'#'+new URLSearchParams({room:d.roomId,key:d.secret,peer:peerId}));}
show('savedRoom',!!savedRoom);
$('resumeRoom').addEventListener('click',()=>{const r=readLastRoom();if(r)openRoom(r.roomId,r.secret);else show('savedRoom',false);});
$('forgetRoom').addEventListener('click',()=>{forgetLastRoom();show('savedRoom',false);});
function openRoom(roomId, secret) { location.hash = new URLSearchParams({room:roomId,key:secret}).toString(); location.reload(); }
$('create').addEventListener('click', async () => {
  const pin = $('creatorPin').value.trim();
  if (!pin) return showLandingError('Indiquez le code créateur.');
  $('create').disabled=true;
  try {
    const r = await fetch('/api/create',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({creatorPin:pin})});
    const data=await r.json(); if (!r.ok) throw Error(data.error||'Création impossible.');
    openRoom(data.roomId,data.secret);
  } catch(e){showLandingError(e.message);} finally {$('create').disabled=false;}
});
$('join').addEventListener('click',()=>{
  try { const u=new URL($('inviteLink').value.trim()); const params=new URLSearchParams(u.hash.slice(1));
    if (u.origin!==location.origin || !/^[a-f0-9]{24}$/.test(params.get('room')||'') || !/^[a-f0-9]{48}$/.test(params.get('key')||'')) throw Error();
    openRoom(params.get('room'),params.get('key'));
  } catch {showLandingError('Lien invalide. Utilisez une invitation DuoSync de ce site.');}
});
$('inviteLink').addEventListener('keydown',e=>{if(e.key==='Enter')$('join').click();});
function showLandingError(s){$('landingError').textContent=s;show('landingError',true);}
function send(msg){if((d.desktopSolo||d.webSolo)&&['source','intent','ready','report'].includes(msg.t))return;if(d.ws?.readyState===WebSocket.OPEN) d.ws.send(JSON.stringify(msg));}
function syncClock(serverNow,sent){
  const now=Date.now(); const estimate=sent ? now-(now-sent)/2 : now;
  d.serverOffset=serverNow-estimate;
}
function connect(){
  const wsProtocol=location.protocol==='https:'?'wss:':'ws:';
  const ws=new WebSocket(`${wsProtocol}//${location.host}/api/room/${d.roomId}/ws`); d.ws=ws;
  $('connText').textContent='Connexion en cours…';$('connDot').className='dot amber';
  ws.onopen=()=>send({t:'auth',secret:d.secret,peerId,kind:'app',name:savedName,...(desktopShell||webUI?{watchActive:!d.desktopSolo&&!d.webSolo}:{})});
  ws.onmessage=ev=>{try{handleMessage(JSON.parse(ev.data));}catch(err){console.error('DuoSync',err);}};
  ws.onclose=event=>{
    if (d.ws !== ws) return; // A stale socket must never reset a newer connection.
    d.connected=false;d.chatPending=null;updateChatStatus();stopRelay(false);d.otherSpeaking.clear();applyDucking();
    const replaced=event.code===4009;
    d.authRejected=event.code===1008;
    if(d.authRejected){$('connText').textContent=event.reason==='Salle complète'?'Salle complète':'Invitation refusée';$('connDot').className='dot amber';d.voiceAck=false;closeRtc();updateVoiceStatus();return;}
    $('connText').textContent=replaced?'Salle déjà ouverte dans un autre onglet':'Connexion perdue · reconnexion';
    $('connDot').className='dot amber';
    if(!d.webSolo){$('syncBadge').textContent='⏸ Déconnecté';pauseLocal();}closeRtc();d.voiceAck=false;d.voiceError='';updateVoiceStatus();
    if(!d.ending&&!replaced)setTimeout(()=>{if(d.ws===ws)connect();},1200);
    if(replaced)notice('Fermez les autres onglets DuoSync de ce navigateur, puis actualisez celui-ci.',10000);
  };
  ws.onerror=()=>{};
}
let offsetPing=0;
function onRoster(peers){
  d.peers=peers;d.lastRosterAt=Date.now();renderPeers();
  // Rebuild the remote speech state after reconnects, rather than waiting for an edge event.
  const activePeers=new Set(peers.filter(p=>p.app&&p.peerId!==peerId&&p.speaking).map(p=>p.peerId));
  const changed=activePeers.size!==d.otherSpeaking.size||[...activePeers].some(id=>!d.otherSpeaking.has(id));
  d.otherSpeaking=activePeers;if(changed)applyDucking();
  if(d.rtc&&!voicePeerSummary().other?.voiceReady)closeRtc();
  if(d.relayActive&&!voicePeerSummary().other?.voiceReady)stopRelay();
  if(!d.relayActive&&d.micReady&&d.voiceAck&&voicePeerSummary().other?.voiceRelay)startRelay(false).catch(markVoiceFailure);
  updateVoiceStatus();maybeCall();
}
function voicePeerSummary(){const apps=d.peers.filter(p=>p.app);return {apps,active:apps.filter(p=>p.voiceReady).length,other:apps.find(p=>p.peerId!==peerId)};}
function updateVoiceStatus(){
  const {apps,active,other}=voicePeerSummary();
  const label=$('voiceStatus');
  if(!d.micReady){label.textContent=d.voiceError?'Micro inaccessible : '+d.voiceError:'Micro désactivé · Appel non démarré';}
  else if(!d.voiceAck){label.textContent='Micro actif · Envoi de votre état au serveur…';}
  else if(!other){label.textContent='Micro actif · Autre session DuoSync absente de la salle';}
  else if(!other.voiceReady){label.textContent='Micro actif · Micro de votre moitié non annoncé au serveur';}
  else if(d.audioContext?.state==='suspended'||d.audioContext?.state==='interrupted'){label.textContent='Audio suspendu par le navigateur · Cliquez sur Réessayer la connexion vocale';}
  else if(d.relayActive){const stale=other.speaking&&(!d.lastRelayReceived||Date.now()-d.lastRelayReceived>4000);label.textContent=stale?'Relais actif · Votre moitié parle mais aucun paquet récent n’arrive':d.relayReceived>0?'● Voix distante reçue via DuoSync · Sans TURN':'Relais DuoSync actif · En attente des premiers paquets vocaux distants';}
  else if(d.voiceConnected){label.textContent='● Voix connectée · Liaison WebRTC établie';}
  else if(d.voiceError){label.textContent='Échec vocal : '+d.voiceError;}
  else {label.textContent='Deux micros prêts · '+(d.voicePhase==='waiting-offer'?'En attente de la proposition WebRTC':d.voicePhase==='connecting'?'Négociation WebRTC en cours…':d.voicePhase==='offering'?'Envoi de la proposition WebRTC…':'Connexion vocale en préparation…');}
  $('relayVoice').textContent=d.relayActive?'↻ Revenir à l’appel WebRTC':'♬ Utiliser la voix sans TURN (relais DuoSync)';
  $('voiceDetails').textContent=`Salle : ${roomCode(d.roomId)} · Participants : ${apps.length}/2 · Micros signalés : ${active}/2 · TURN : ${d.iceLabel} · WebRTC : ${d.relayActive?'relay':(d.rtc?.connectionState||'aucune liaison')} · SDP : ${d.rtc?.signalingState||'—'} · ICE : ${d.rtc?.iceConnectionState||'—'} · Signaux : offre ${d.voiceSignal.sentOffer}/${d.voiceSignal.receivedOffer}, réponse ${d.voiceSignal.sentAnswer}/${d.voiceSignal.receivedAnswer} · Étape : ${d.voiceLastEvent} · Audio : ${d.audioContext?.state||'—'} · Relais paquets : ${d.relaySent}/${d.relayReceived} · Micro : ${d.micStream?.getAudioTracks()?.[0]?.readyState||'—'}`;
}
function voiceTrace(event){
  d.voiceLastEvent=event;
  d.voiceLog.push({at:new Date().toISOString(),event});
  if(d.voiceLog.length>18)d.voiceLog.shift();
  updateVoiceStatus();
}
function voiceSend(to,signal){
  if(signal.type==='offer')d.voiceSignal.sentOffer++;
  if(signal.type==='answer')d.voiceSignal.sentAnswer++;
  if(signal.type==='ice')d.voiceSignal.sentIce++;
  voiceTrace('Signal émis : '+signal.type);
  send({t:'signal',to,signal});
}
function markVoiceFailure(err){d.voiceError=String(err?.message||err||'erreur inconnue').slice(0,160);updateVoiceStatus();}

function receiveWatchInvitation(i){
  const previous=d.watchInvitation;
  if(previous?.id===i?.id&&previous?.status!=='pending'&&i?.status==='pending')return;
  d.watchInvitation=i&&i.expiresAt>Date.now()?i:null;
  if(webUI&&i?.status==='accepted'&&previous?.id===i.id&&previous.status==='pending'){
    const wasSolo=d.webSolo,wasIdle=webIdle;webLeaveSolo();webIdle=false;webSetView('player');$('sourceUrl').value=d.source?.url||i.source.url;
    if(wasSolo||wasIdle)d.sourceLoadPromise=loadSource(d.source||i.source).catch(e=>notice(e.message));
  }
  if(webUI&&typeof webRefresh==='function')webRefresh();
}
async function requestWatch(source){
  if(!d.connected||!voicePeerSummary().other)throw Error('Votre partenaire n’est pas connecté.');
  const id=randomId();d.watchInviteError=null;send({t:'watch-invite',id,source});
  for(let n=0;n<50;n++){if(d.watchInviteError?.id===id)throw Error(d.watchInviteError.message);if(d.watchInvitation?.id===id)return {ok:true,id};await new Promise(r=>setTimeout(r,100));}
  throw Error('Invitation non confirmée. Réessayez.');
}
async function answerWatch(id,accept){
  d.watchInviteError=null;send({t:'watch-answer',id,accept:!!accept});
  for(let n=0;n<50;n++){if(d.watchInviteError?.id===id)throw Error(d.watchInviteError.message);if(d.watchInvitation?.id===id&&d.watchInvitation.status!=='pending')return {ok:true,id};await new Promise(r=>setTimeout(r,100));}
  throw Error('Réponse non confirmée. Réessayez.');
}
function handleMessage(msg){
  switch(msg.t){
    case 'welcome':
      rememberRoom(d);
      d.authRejected=false;d.connected=true;updateChatStatus();
      if (d.micReady) {d.voiceAck=false;send({t:'voice-ready',ready:true});if(d.speaking)send({t:'speaking',active:true});}syncClock(msg.serverNow);$('connText').textContent='Salle connectée';$('connDot').className='dot teal';
      applyState(msg);receiveWatchInvitation(msg.watchInvitation||null);onRoster(msg.peers||[]);renderChatHistory(msg.chat||[]);send({t:'ping',sent:Date.now()});break;
    case 'chat-message':receiveChatMessage(msg.message);break;
    case 'chat-error':d.chatPending=null;notice(msg.message||'Message non envoyé.');updateChatStatus();break;
    case 'roster':onRoster(msg.peers||[]);break;
    case 'pong':syncClock(msg.serverNow,msg.sent);if(Array.isArray(msg.peers))onRoster(msg.peers);if('watchInvitation' in msg)receiveWatchInvitation(msg.watchInvitation);break;
    case 'voice-ack':d.voiceAck=!!msg.ready;updateVoiceStatus();if(d.voiceAck&&d.micReady&&voicePeerSummary().other?.voiceRelay&&!d.relayActive)startRelay(false).catch(markVoiceFailure);else maybeCall();break;
    case 'voice-reset':if(msg.from!==peerId){d.voiceError='';stopRelay(false);closeRtc();d.voiceAttemptSince=Date.now();d.relayLastAttempt=msg.relay?0:Date.now();if(msg.relay&&d.micReady&&d.voiceAck)startRelay().catch(markVoiceFailure);else setTimeout(maybeCall,300);}break;
    case 'state':applyState(msg);break;
    case 'watch-invitation':receiveWatchInvitation(msg.invitation);break;
    case 'watch-invite-error':d.watchInviteError={id:msg.id,message:msg.message};notice(msg.message||'Invitation impossible.');break;
    case 'source-ack': if(d.uiShare&&msg.requestId===d.uiShare.id){d.uiShare.ack=msg.accepted===true;if(!msg.accepted)d.uiShare.error=msg.error||'Vidéo non compatible.';}break;
    case 'prepare-progress':d.prepareProgress={ready:msg.ready,total:msg.total};renderPreparation();break;
    case 'desktop-status':d.nativeStatus=Array.isArray(msg.readers)?msg.readers:[];renderPreparation();break;
    case 'command':onCommand(msg).catch(e=>notice('Commande vidéo impossible : '+e.message));break;
    case 'notice':if(!d.webSolo||!/Vidéo partagée|Reprise demandée|lecteurs/i.test(msg.message||''))notice(msg.message);break;
    case 'error':notice(msg.message||'Erreur de connexion.');break;
    case 'speaking':if(msg.peerId!==peerId){if(msg.active)d.otherSpeaking.add(msg.peerId);else d.otherSpeaking.delete(msg.peerId);applyDucking();}break;
    case 'voice-relay-ack':if(!msg.enabled && d.relayActive){d.voiceError='Le serveur n’a pas autorisé le relais vocal.';stopRelay(false);}else if(msg.enabled)voiceTrace('Relais confirmé par le serveur');break;
    case 'voice-relay':if(msg.from!==peerId){if(msg.enabled&&d.micReady&&d.voiceAck&&!d.relayActive)startRelay(false).catch(markVoiceFailure);if(!msg.enabled&&d.relayActive)voiceTrace('Partenaire a quitté le mode relais');}break;
    case 'voice-pcm':if(d.relayActive && msg.from!==peerId)playRelayPacket(msg.data);break;
    case 'signal':handleSignal(msg).catch(e=>{console.error('WebRTC signal:',e);markVoiceFailure(e);voiceTrace('Signal refusé par le navigateur');});break;
    case 'signal-ack':d.voiceSignal.serverConfirmed+=(msg.delivered?1:0);if(!msg.delivered)voiceTrace('Relais de signal impossible : destinataire absent');break;
    case 'signal-error':markVoiceFailure((msg.code||'signal')+': '+(msg.message||'erreur de signalisation'));voiceTrace('Erreur signalisation serveur');break;
  }
}
// One private chat per room, carried on the existing authenticated room WebSocket.
// Server messages are rendered as text, never injected into HTML.
function updateChatStatus() {
  $('chatStatus').textContent = !d.connected ? 'Connexion interrompue · Vos messages ne peuvent pas partir.' : d.chatPending ? 'Envoi en cours…' : 'Entrée pour envoyer · Maj + Entrée pour aller à la ligne';
  $('chatSend').disabled = !d.connected || !!d.chatPending;
}
function setChatOpen(open) {
  d.chatOpen = !!open;
  show('chatPanel', d.chatOpen);
  $('chatPanel').setAttribute('aria-hidden', String(!d.chatOpen));
  $('videoCard').classList.toggle('chat-open', d.chatOpen);
  $('chatToggle').setAttribute('aria-expanded', String(d.chatOpen));
  $('chatToggle').setAttribute('aria-label', d.chatOpen ? 'Fermer le chat' : 'Ouvrir le chat');
  if (d.chatOpen) {
    d.chatUnread = 0;
    updateUnread();
    $('chatScroll').scrollTop = $('chatScroll').scrollHeight;
    $('chatInput').focus({preventScroll:true});
  } else {toggleEmojiPicker(false);$('chatToggle').focus({preventScroll:true});}
}
function updateUnread() {
  show('chatUnread', d.chatUnread > 0);
  $('chatUnread').textContent = d.chatUnread > 9 ? '9+' : String(d.chatUnread);
  $('chatToggle').title = d.chatUnread ? `Discussion : ${d.chatUnread} nouveau(x) message(s)` : 'Ouvrir la discussion';
}
function isChatMessage(entry) {
  return entry && typeof entry.id === 'string' && /^[a-f0-9]{24}$/.test(entry.id) &&
    typeof entry.peerId === 'string' && typeof entry.text === 'string' && entry.text.length <= 800 &&
    Number.isFinite(entry.at);
}
function addChatEntry(entry, notifyUnread = true) {
  if (!isChatMessage(entry) || d.chatKnown.has(entry.id)) return;
  d.chatKnown.add(entry.id);
  d.chatMessages.push(entry);
  const mine = entry.peerId === peerId;
  const row = document.createElement('div');
  row.className = 'chat-message ' + (mine ? 'mine' : 'theirs');
  const meta = document.createElement('div');meta.className = 'chat-meta';
  const author = document.createElement('strong');author.textContent = mine ? 'Moi' : 'Ma moitié';
  const time = document.createElement('time');time.dateTime = new Date(entry.at).toISOString();
  time.textContent = new Date(entry.at).toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'});
  meta.append(author,time);
  const body = document.createElement('div');body.className = 'chat-text';body.textContent = entry.text;
  row.append(meta,body);$('chatMessages').append(row);
  show('chatEmpty', false);
  if (d.chatMessages.length > 50) {
    const removed = d.chatMessages.shift();d.chatKnown.delete(removed.id);
    $('chatMessages').firstElementChild?.remove();
  }
  if (!mine && !d.chatOpen && notifyUnread) {
    d.chatUnread=Math.min(99,d.chatUnread+1);updateUnread();
  }
  if (d.chatOpen) $('chatScroll').scrollTop = $('chatScroll').scrollHeight;
}
function renderChatHistory(entries) {
  $('chatMessages').replaceChildren();
  d.chatMessages=[];d.chatKnown.clear();d.chatUnread=0;updateUnread();
  show('chatEmpty', true);
  if (Array.isArray(entries)) for (const entry of entries.slice(-50)) {
    if (entry?.peerId===peerId && entry.text===d.chatPending) {if($('chatInput').value.trim()===d.chatPending)$('chatInput').value='';d.chatPending=null;updateChatStatus();}
    addChatEntry(entry,false);
  }
  if (d.chatOpen) $('chatScroll').scrollTop = $('chatScroll').scrollHeight;
}
function receiveChatMessage(entry){
  if (entry?.peerId===peerId && d.chatPending===entry.text) {
    if ($('chatInput').value.trim()===d.chatPending) $('chatInput').value='';
    d.chatPending=null;updateChatStatus();
  }
  addChatEntry(entry,true);
}
$('chatToggle').addEventListener('click',()=>setChatOpen(!d.chatOpen));
// The native video and room are side by side; keep chat accessible without a second player.
let desktopCompact=false;
window.addEventListener('duosync-desktop-layout',e=>{const compact=e.detail?.compact===true;if(compact&&!desktopCompact&&!d.chatOpen)setChatOpen(true);desktopCompact=compact;});
$('chatClose').addEventListener('click',()=>setChatOpen(false));
$('chatForm').addEventListener('submit',event=>{
  event.preventDefault();
  const text=$('chatInput').value.trim();
  if (!text || d.chatPending || !d.connected || d.ws?.readyState!==WebSocket.OPEN) {if(!d.connected || d.ws?.readyState!==WebSocket.OPEN)notice('Salle déconnectée : message non envoyé.');return;}
  if (text.length > 800){notice('800 caractères maximum.');return;}
  d.chatPending=text;updateChatStatus();
  send({t:'chat',text});
  // The input is cleared only when the server confirms receipt.
});
$('chatInput').addEventListener('keydown',event=>{
  if (event.key==='Enter'&&!event.shiftKey&&!event.isComposing){event.preventDefault();$('chatForm').requestSubmit();}
});
updateChatStatus();
const emojiOptions=['😀','😂','🥰','😍','😘','❤️','💕','🫶','😭','😱','😮','😳','😅','😤','🙄','🤔','😴','🔥','👏','👍','👀','✨','🍿','🎬','💀','🤣','💜','💙','🤭','🥹','😎','🙈'];
function insertEmoji(input,emoji){
  const start=input.selectionStart??input.value.length,end=input.selectionEnd??start;
  if(input.value.length-(end-start)+emoji.length>800)return false;
  input.setRangeText(emoji,start,end,'end');input.focus();return true;
}
function toggleEmojiPicker(open){show('emojiPicker',open);$('emojiToggle').setAttribute('aria-expanded',String(open));}
$('emojiToggle').addEventListener('click',()=>toggleEmojiPicker($('emojiPicker').classList.contains('hidden')));
for(const emoji of emojiOptions){const button=document.createElement('button');button.type='button';button.textContent=emoji;button.setAttribute('aria-label',emoji);button.addEventListener('click',()=>{if(insertEmoji($('chatInput'),emoji))toggleEmojiPicker(false);});$('emojiPicker').append(button);}
$('chatInput').addEventListener('focus',()=>toggleEmojiPicker(false));

function renderPeers(){
  const root=$('participants');root.replaceChildren();
  for (const [i,p] of d.peers.entries()) {
    const line=document.createElement('div');line.className='person';
    const avatar=document.createElement('span');avatar.className='avatar';avatar.textContent=i+1;
    const name=document.createElement('span');name.textContent=p.peerId===peerId?'Vous':'Votre moitié';
    const status=document.createElement('small');status.textContent=p.desktop?'▣ Desktop':p.voiceReady?'● Micro':'● En ligne';
    line.append(avatar,name,status);root.append(line);
  }
  if(d.peers.length===1){const e=document.createElement('div');e.className='person';e.innerHTML='<span class="avatar">♡</span><span style="color:#a4a8c2">En attente de votre moitié…</span>';root.append(e);}
  if($('desktopPeers'))$('desktopPeers').textContent=`Lecteurs Desktop connectés : ${d.peers.filter(p=>p.desktop).length}/2`;
  if($('desktopStatus'))$('desktopStatus').textContent=d.peers.some(p=>p.peerId===peerId&&p.desktop)?'✓ Votre application Desktop est connectée.':'Application Desktop non connectée (facultative pour YouTube).';
  $('syncDetail').textContent=d.source?.format==='embed'?'Lecteur dans DuoSync · contrôle par les deux applications Desktop.':d.source?.type==='iframe'?'Lecteur intégré · synchronisation seulement si le protocole est reconnu sur les deux appareils.':d.source?.type==='external'?'L’épisode s’ouvre dans les fenêtres DuoSync Desktop lorsque les deux applications sont connectées.':'Lecture automatique commune dès que les deux personnes sont prêtes.';
}
function applyState(msg){
  if(webUI&&d.webSolo){d.webRoomState={...msg};return;}
  const prevSelection=d.playback.selectionRevision;
  const prevSource=d.source?`${d.source.type}:${d.source.url}:${d.source.format||''}`:'';
  d.source=msg.source||null;d.playback=msg.playback||d.playback;
  if(msg.nativeStatus)d.nativeStatus=msg.nativeStatus;
  if(!d.playback.pending)d.prepareProgress=null;else if(d.playback.nonce!==d.prepareNonce){d.prepareProgress={ready:0,total:2};d.prepareNonce=d.playback.nonce;}
  if(d.playback.pending&&Number.isFinite(d.playback.readyCount))d.prepareProgress={ready:d.playback.readyCount,total:2};
  const current=d.source?`${d.source.type}:${d.source.url}:${d.source.format||''}`:'';
  if(prevSource!==current)d.nativeStatus=[];
  const changed=prevSource!==current||(d.playback.selectionRevision!=null&&prevSelection!==d.playback.selectionRevision);
  if(webUI){if(webSeen&&changed&&d.source){webIdle=false;webSetView('player');if(document.activeElement!==$('sourceUrl'))$('sourceUrl').value=d.source.url;}webSeen=true;webRefresh();}
  if(!d.desktopSolo&&!webIdle&&changed)d.sourceLoadPromise=loadSource(d.source).catch(e=>notice('Lecture non prise en charge : '+e.message,9500));
  $('sourceTitle').textContent=d.source ? (d.source.title||new URL(d.source.url).hostname) : 'Choisissez votre premier épisode';
  $('sourceInfo').textContent=d.source ? ({external:d.source.format==='embed'?'Lecteur intégré assisté':'DuoSync Desktop',iframe:'Lecteur intégré (iframe)',direct:'Lecteur DuoSync',youtube:'YouTube intégré',vimeo:'Vimeo intégré'}[d.source.type]) : 'Aucune vidéo sélectionnée';
  if(!webUI&&d.source && $('sourceUrl').value!==d.source.url)$('sourceUrl').value=d.source.url;
  $('syncBadge').textContent=d.playback.pending?'⌛ Préparation':d.playback.playing?'● Lecture commune':'⏸ Pause commune';
  $('btnPlay').textContent=d.playback.playing||d.playback.pending?'❚❚':'▶';
  show('waitingMask', !!d.playback.pending && !['iframe'].includes(d.source?.type) && d.source?.format!=='embed');
  if(d.source?.type==='iframe' && (d.source.format==='manual'||d.frameManual))$('syncBadge').textContent='Lecture manuelle · non synchronisée';
  if (!d.playback.playing) show('enablePlayback',false);
  $('waitingTitle').textContent='On prépare les deux lecteurs…';renderPreparation();
  if(d.desktopSolo){$('syncBadge').textContent='Mode solo · salle toujours connectée';show('waitingMask',false);}
}
function renderPreparation(){
  if(d.desktopSolo||d.webSolo)return;
  if(d.playback.pending){const p=d.prepareProgress||{ready:0,total:2};$('syncBadge').textContent=`⌛ Préparation · ${p.ready}/${p.total} prêts`;$('waitingTitle').textContent=(document.body?.classList?.contains?.('web-ui3')||document.body?.classList?.contains?.('desktop-ui3'))?'On attend que les deux vidéos soient prêtes…':`Préparation · ${p.ready}/${p.total} lecteurs prêts`;}
  const el=$('nativeStatus');if(!el)return;
  if(d.source?.type!=='external'){el.textContent='';return;}
  const descriptions={searching:'Recherche du lecteur',loading:'Chargement du lecteur',metadata:'Attente des données vidéo',warmup:'Préchargement en cours',seeking:'Alignement de la position',ready:'Prêt',playing:'Lecture',paused:'Pause',blocked:'Lecture refusée : démarrez dans le lecteur',key:'Attente d’une licence DRM',error:'Erreur du lecteur',no_frame:'Vue vidéo non disponible',source_mismatch:'Adresse différente de la vidéo partagée : ouvrez et partagez le bon épisode',frame_error:'Inspection des cadres vidéo impossible',no_video:'Page ouverte, aucune vidéo détectée : cliquez sur Vidéo',video_hidden:'Vidéo non identifiable : affichez la vue Vidéo',embed_wait:'Cadre intégré en attente'};
  const list=d.nativeStatus||[];el.textContent=list.length?list.map((r,i)=>`${r.peerId===peerId?'Vous':'Partenaire'} : ${r.legacy?'contrôleur ancien · état détaillé indisponible':(descriptions[r.phase]||'En attente')}${r.nativeVersion?` [Desktop ${r.nativeVersion}]`:''}${r.readyState==null?'':` (état ${r.readyState}/4, tampon ${Math.round((r.ahead||0)*10)/10}s)`}`).join(' · '):'En attente des diagnostics des lecteurs Desktop.';
  if(!d.playback.pending&&d.playback.stopReason==='préparation expirée')el.textContent+=' · Préparation expirée. Lancez une fois la vidéo dans le lecteur officiel si elle ne charge pas.';
}
function identifySource(url,format='auto'){
  const u=new URL(url);if(u.protocol!=='https:')throw Error('Une URL HTTPS est nécessaire.');
  if(u.username||u.password)throw Error('Ne partagez pas de mots de passe dans une URL.');
  if(format==='native')return {type:'external',url};
  if(['file','hls','dash'].includes(format))return {type:'direct',url,format};
  if(['iframe','manual','assisted'].includes(format)){
    if(!u.hostname.includes('.') || /^\d|^\[|\.(?:local|internal|localhost)$/i.test(u.hostname))throw Error('Adresse publique HTTPS requise.');
    return format==='assisted'?{type:'external',url,format:'embed'}:{type:'iframe',url,format:format==='manual'?'manual':'playerjs'};
  }
  const host=u.hostname.toLowerCase();
  if(host==='youtube.com'||host.endsWith('.youtube.com')||host==='youtu.be')return {type:'youtube',url};
  if(['vimeo.com','www.vimeo.com','player.vimeo.com'].includes(host))return {type:'vimeo',url};
  if (['vidmoly.me','vidmoly.to','www.vidmoly.me','www.vidmoly.to'].includes(host) && /^\/embed[-/]/i.test(u.pathname))return {type:'iframe',url,format:'playerjs'};
  if (host==='streamable.com' && /^\/[a-z0-9]+\/?$/i.test(u.pathname))return {type:'iframe',url:'https://streamable.com/e/'+u.pathname.split('/')[1],format:'playerjs'};
  if ((host==='streamable.com' && u.pathname.startsWith('/e/')) || host==='iframe.mediadelivery.net' || host==='player.mux.com' || ['play.gumlet.io','player.gumlet.io'].includes(host))return {type:'iframe',url,format:'playerjs'};
  if(/\.(mp4|webm|ogg|m3u8|mpd)(?:$|\?)/i.test(u.pathname+u.search))return {type:'direct',url};
  if(/(?:^|\/)embed(?:[/-]|$)/i.test(u.pathname))return {type:'iframe',url,format:'playerjs'};
  return {type:'external',url};
}
$('setSource').addEventListener('click',()=>{
  try{if(webUI){void webOpenAddress($('sourceUrl').value).catch(e=>notice(e.message));return;}const source=identifySource($('sourceUrl').value.trim(),$('sourceFormat').value);if($('sourceFormat').value==='auto'&&source.type==='iframe'&&source.format==='playerjs'&&d.peers.filter(p=>p.desktop).length===2){source.type='external';delete source.format;}send({t:'source',source});}
  catch(e){notice(e.message||'Collez une URL HTTPS valide.');}
});
$('sourceUrl').addEventListener('keydown',e=>{if(e.key==='Enter')$('setSource').click();});
function youtubeId(raw){
  const u=new URL(raw);if(u.hostname==='youtu.be')return u.pathname.split('/')[1];
  if(u.pathname.startsWith('/shorts/'))return u.pathname.split('/')[2];
  if(u.pathname.startsWith('/embed/')||u.pathname.startsWith('/live/'))return u.pathname.split('/')[2];
  return u.searchParams.get('v');
}
async function loadScript(url, check){
  if(check())return;await new Promise((resolve,reject)=>{
    const s=document.createElement('script');s.src=url;s.async=true;s.onload=resolve;s.onerror=()=>reject(Error('Impossible de charger la bibliothèque vidéo.'));document.head.append(s);
  });
}
async function loadSource(source){
  clearTimeout(d.playTimer);clearInterval(d.prepareTimer);d.preparing=null;pauseLocal();
  if(d.hls){d.hls.destroy();d.hls=null;}if(d.dash){d.dash.reset();d.dash=null;}
  if(d.frameDestroy){d.frameDestroy();d.frameDestroy=null;}d.frameSupported=false;d.frameManual=false;
  if(d.yt){try{const result=d.yt.destroy();result?.catch?.(()=>{});}catch{}d.yt=null;}d.ytReady=false;d.embedGeneration=(d.embedGeneration||0)+1;const generation=d.embedGeneration;
  $('video').removeAttribute('src');$('video').load();$('youtube').replaceChildren();$('videoCard').classList.toggle('embed-active',source?.type==='youtube'||source?.type==='vimeo'||source?.type==='iframe'||source?.format==='embed');show('qualityHelp',source?.type==='youtube'||source?.type==='vimeo'||source?.type==='iframe'||source?.format==='embed');$('qualityHelp').textContent='Qualité : utilisez ⚙ dans la vidéo si disponible (choix individuel). Utilisez les commandes DuoSync pour les pauses et la position.';show('streamQuality',false);$('streamQuality').replaceChildren();
  show('emptyVideo',!source);show('externalVideo',source?.type==='external'&&source?.format!=='embed');show('video',source?.type==='direct');show('youtube',source?.type==='youtube'||source?.type==='vimeo'||source?.type==='iframe'||source?.format==='embed');
  setIframeControls(false);if(!source){d.playerMode=null;return;}
  d.playerMode=source.type;
  if(source.type==='iframe'||source.format==='embed'){loadIframe(source,generation);return;}
  if(source.type==='external'){$('openExternal').href=source.url;return;}
  if(source.type==='vimeo'){await loadVimeo(source,generation);return;}
  if(source.type==='youtube'){
    const id=youtubeId(source.url);if(!id||!/^[\w-]{11}$/.test(id))throw Error('Identifiant YouTube invalide.');
    if(!window.YT?.Player){
      await new Promise((resolve,reject)=>{
        const s=document.createElement('script');s.src='https://www.youtube.com/iframe_api';s.onerror=()=>reject(Error('API YouTube indisponible.'));
        const old=window.onYouTubeIframeAPIReady;window.onYouTubeIframeAPIReady=()=>{old?.();resolve();};document.head.append(s);
        if(window.YT?.Player)resolve();
      });
    }
    if(generation!==d.embedGeneration)return;
    const mount=document.createElement('div');$('youtube').append(mount);
    d.yt=new window.YT.Player(mount,{width:'100%',height:'100%',videoId:id,playerVars:{controls:1,disablekb:1,fs:0,playsinline:1,rel:0,origin:location.origin},events:{onReady:()=>{if(generation!==d.embedGeneration)return;d.ytReady=true;applyDucking();},onStateChange:e=>{if(generation!==d.embedGeneration)return;onEmbedState(e.data);},onPlaybackQualityChange:e=>{if(generation===d.embedGeneration){const labels={tiny:'144p',small:'240p',medium:'360p',large:'480p',hd720:'720p',hd1080:'1080p',hd1440:'1440p',hd2160:'2160p',highres:'Haute résolution'};$('qualityHelp').textContent='Qualité signalée : '+(labels[e.data]||e.data)+' · Réglez-la via ⚙ dans YouTube. Utilisez les commandes DuoSync pour la lecture.';}},onAutoplayBlocked:()=>{if(generation===d.embedGeneration){show('enablePlayback',true);send({t:'intent',action:'pause'});}},onError:e=>{if(generation===d.embedGeneration)notice('YouTube refuse cette vidéo intégrée (code '+e.data+').',8000);}}});
    return;
  }
  const video=$('video');
  if(source.format==='hls'||/\.m3u8(?:$|\?)/i.test(source.url)){
    if(video.canPlayType('application/vnd.apple.mpegurl')&&!window.MediaSource)video.src=source.url;
    else{await loadScript('https://cdn.jsdelivr.net/npm/hls.js@1.5.20/dist/hls.min.js',()=>!!window.Hls);
      if(!window.Hls?.isSupported())throw Error('HLS indisponible dans ce navigateur.');
      if(generation!==d.embedGeneration)return;
      d.hls=new window.Hls();const hls=d.hls;
      hls.on(window.Hls.Events.MANIFEST_PARSED,()=>{if(d.hls!==hls)return;setQualityOptions(hls.levels.map((level,index)=>({id:index,label:level.height?`${level.height}p · ${Math.round(level.bitrate/1000)} kb/s`:`${Math.round(level.bitrate/1000)} kb/s`})));});
      hls.on(window.Hls.Events.ERROR,(_event,error)=>{if(d.hls===hls&&error.fatal)notice('Flux HLS inaccessible ou incompatible : '+error.details,9000);});
      hls.loadSource(source.url);hls.attachMedia(video);}
  }else if(source.format==='dash'||/\.mpd(?:$|\?)/i.test(source.url)){
    await loadScript('https://cdn.dashjs.org/v4.7.4/dash.all.min.js',()=>!!window.dashjs);
    if(generation!==d.embedGeneration)return;
    d.dash=window.dashjs.MediaPlayer().create();const dash=d.dash;
    dash.on(window.dashjs.MediaPlayer.events.STREAM_INITIALIZED,()=>{if(d.dash!==dash)return;setQualityOptions(dash.getBitrateInfoListFor('video').map((level,index)=>({id:level.qualityIndex??index,label:level.height?`${level.height}p · ${Math.round(level.bitrate/1000)} kb/s`:`${Math.round(level.bitrate/1000)} kb/s` })));});
    dash.on(window.dashjs.MediaPlayer.events.ERROR,()=>{if(d.dash===dash)notice('Flux DASH inaccessible ou incompatible.',9000);});
    dash.initialize(video,source.url,false);
  }else video.src=source.url;
  video.volume=d.normalVolume;
  if(!d.hls&&!d.dash)video.load?.();
}
function setQualityOptions(levels){
  const select=$('streamQuality');select.replaceChildren();
  for(const entry of [{id:-1,label:'Auto'},...levels]){const opt=document.createElement('option');opt.value=String(entry.id);opt.textContent=entry.label;select.append(opt);}
  show('streamQuality',levels.length>1);select.value='-1';
}
$('streamQuality').addEventListener('change',()=>{
  const value=Number($('streamQuality').value);
  if(d.hls)d.hls.currentLevel=value;
  if(d.dash){d.dash.updateSettings({streaming:{abr:{autoSwitchBitrate:{video:value<0}}}});if(value>=0)d.dash.setQualityFor('video',value,true);}
});
function isEmbed(){return d.playerMode==='youtube'||d.playerMode==='vimeo'||d.playerMode==='iframe';}
function onEmbedState(state){
  if(d.webSolo){if([0,1,2].includes(state))d.playback.playing=state===1;return;}
  if(state===3){sendReport(true);return;}
  // Native controls are available for quality. A manual play/pause still requests a room action.
  if(!d.connected||!d.ytReady||d.preparing||d.playback.pending||Date.now()<(d.embedCommandUntil||0))return;
  if(state===1&&!d.playback.playing){pauseLocal();send({t:'intent',action:'play'});}
  if(state===2&&d.playback.playing)send({t:'intent',action:'pause'});
  if(state===0&&d.playback.playing)send({t:'intent',action:'pause'});
}
function setIframeControls(disabled){
  for(const id of ['btnPlay','btnBack','btnForward','progress','volume']){const el=$(id);if(el)el.disabled=disabled;}
}
function loadIframe(source,generation){
  const u=new URL(source.url);
  if(u.origin===location.origin)throw Error('Une salle DuoSync ne peut pas être intégrée dans elle-même.');
  const assisted=source.type==='external'&&source.format==='embed';
  const manual=source.format==='manual';
  d.frameManual=manual;setIframeControls(!assisted);
  const frame=document.createElement('iframe');frame.title='Lecteur vidéo intégré';
  // No pop-ups, top navigation, microphone, camera, downloads or access to the parent.
  frame.setAttribute('sandbox','allow-scripts allow-same-origin allow-presentation');
  frame.setAttribute('allow','autoplay; fullscreen; encrypted-media; picture-in-picture');
  frame.allowFullscreen=true;frame.referrerPolicy='strict-origin-when-cross-origin';
  $('qualityHelp').textContent=assisted?'Lecteur intégré · les applications Desktop pilotent la vidéo. Qualité dans le lecteur natif.':manual?'Lecture manuelle : commandes locales uniquement, aucune synchronisation ni atténuation automatique.':'Lecteur intégré · recherche d’un protocole de contrôle compatible…';
  if(assisted||manual){frame.src=u.href;$('youtube').append(frame);return;}
  let pos=0,dur=0,state=5,methods=new Set(),events=new Set(),lastProgress=Date.now(),poll=null,timer=null;
  const listener='duosync-'+generation+'-'+Math.random().toString(36).slice(2);
  const valid=()=>generation===d.embedGeneration;
  const post=(method,value,tag)=>{if(!valid())return;frame.contentWindow?.postMessage(JSON.stringify({context:'player.js',version:'0.0.11',method,...(value===undefined?{}:{value}),listener:listener+'-'+(tag||method)}),u.origin);};
  const required=['play','pause','getCurrentTime','setCurrentTime','getDuration','getPaused'];
  const query=()=>{post('getCurrentTime');post('getDuration');post('getPaused');};
  function receive(e){
    if(!valid()||e.origin!==u.origin||e.source!==frame.contentWindow)return;
    let m=e.data;if(typeof m==='string'){try{m=JSON.parse(m);}catch{return;}}
    if(!m||m.context!=='player.js')return;
    if(m.event==='ready'){
      if(!Array.isArray(m.value?.methods)||!Array.isArray(m.value?.events))return;
      methods=new Set(m.value.methods);events=new Set(m.value.events);
      if(!required.every(x=>methods.has(x)))return;
      for(const event of ['play','pause','ended','error','timeupdate','progress'])if(events.has(event))post('addEventListener',event,event);
      query();return;
    }
    if(!required.every(x=>methods.has(x))||m.listener!==listener+'-'+m.event)return;
    if(m.event==='getDuration'&&typeof m.value==='number'&&Number.isFinite(m.value)&&m.value>0)dur=m.value;
    if(m.event==='getCurrentTime'&&typeof m.value==='number'&&Number.isFinite(m.value)&&m.value>=0){if(Math.abs(pos-m.value)>.05)lastProgress=Date.now();pos=m.value;d.frameLastSample=Date.now();}
    if(m.event==='getPaused'&&typeof m.value==='boolean'){const next=m.value?2:(Date.now()-lastProgress>2500?3:1);if(next!==state){state=next;if(d.ytReady)onEmbedState(state);}}
    if(m.event==='timeupdate'&&typeof m.value?.seconds==='number'&&Number.isFinite(m.value.seconds)){if(Math.abs(pos-m.value.seconds)>.05)lastProgress=Date.now();pos=m.value.seconds;d.frameLastSample=Date.now();}
    if(m.event==='play'){lastProgress=Date.now();state=1;onEmbedState(1);}if(m.event==='pause'){state=2;onEmbedState(2);}if(m.event==='ended'){state=0;onEmbedState(0);}
    if(m.event==='error'){notice('Le lecteur intégré signale une erreur.',6000);send({t:'intent',action:'pause'});}
    if(!d.ytReady&&dur>0&&d.frameLastSample&&[1,2,3].includes(state)){
      d.frameSupported=true;d.ytReady=true;clearTimeout(timer);setIframeControls(false);
      if(!methods.has('setVolume'))$('volume').disabled=true;
      $('qualityHelp').textContent='Contrôle Player.js détecté · pauses et position synchronisables ; buffering estimé, volume '+(methods.has('setVolume')?'contrôlable':'non contrôlable')+'. Qualité dans le lecteur natif.';
      applyDucking();
      if(!d.webSolo&&(d.playback.pending||!d.playback.playing))pauseLocal();
    }
  }
  d.frameLastSample=0;
  window.addEventListener('message',receive);
  d.yt={destroy:()=>{},getCurrentTime:()=>pos,getDuration:()=>dur,getVideoLoadedFraction:()=>0,getPlayerState:()=>state,seekTo:seconds=>post('setCurrentTime',seconds),pauseVideo:()=>post('pause'),playVideo:()=>{lastProgress=Date.now();post('play');},setVolume:v=>{if(methods.has('setVolume'))post('setVolume',v);}};
  d.frameDestroy=()=>{clearInterval(poll);clearTimeout(timer);window.removeEventListener('message',receive);};
  frame.src=u.href;$('youtube').append(frame);
  poll=setInterval(()=>{if(required.every(x=>methods.has(x)))query();},750);
  timer=setTimeout(()=>{if(!valid()||d.ytReady)return;d.frameManual=true;d.frameDestroy?.();setIframeControls(true);show('waitingMask',false);send({t:'intent',action:'pause'});$('qualityHelp').textContent='Contrôle non détecté. Le lecteur peut rester visible mais n’est pas synchronisé. Essayez le mode « Iframe Desktop » si les deux applications Desktop sont installés, ou « Iframe manuelle ». Si le cadre est vide, le site refuse peut-être l’intégration.';$('syncBadge').textContent='Non synchronisé';},12000);
}

async function loadVimeo(source,generation){
  await loadScript('https://player.vimeo.com/api/player.js',()=>!!window.Vimeo?.Player);
  if(generation!==d.embedGeneration)return;
  const mount=document.createElement('div');$('youtube').append(mount);
  const player=new window.Vimeo.Player(mount,{url:source.url,controls:true,autoplay:false,playsinline:true});
  let pos=0,dur=0,fraction=0,state=5;
  const safe=fn=>{try{const result=fn();result?.catch?.(e=>{if(generation===d.embedGeneration)notice('Vimeo : '+e.message,6500);});}catch(e){if(generation===d.embedGeneration)notice('Vimeo : '+e.message,6500);}};
  const eventState=value=>{state=value;if(generation===d.embedGeneration)onEmbedState(value);};
  player.on('timeupdate',e=>{pos=e.seconds;dur=e.duration;});player.on('progress',e=>{fraction=e.percent;dur=e.duration;});
  player.on('play',()=>eventState(1));player.on('pause',()=>eventState(2));player.on('ended',()=>eventState(0));player.on('bufferstart',()=>eventState(3));player.on('bufferend',()=>{player.getPaused().then(paused=>eventState(paused?2:1)).catch(()=>{});});
  player.on('error',e=>{if(generation===d.embedGeneration)notice('Vimeo : '+(e.message||'vidéo non intégrable'),9000);});
  // A small adapter uses the same authoritative room protocol as YouTube; no extra desktop.
  d.yt={destroy:()=>player.destroy(),getCurrentTime:()=>pos,getDuration:()=>dur,getVideoLoadedFraction:()=>fraction,getPlayerState:()=>state,seekTo:seconds=>safe(()=>player.setCurrentTime(seconds).then(value=>{pos=value;})),pauseVideo:()=>safe(()=>player.pause()),playVideo:()=>player.play().catch(e=>{if(generation===d.embedGeneration){show('enablePlayback',true);send({t:'intent',action:'pause'});notice('Vimeo : '+e.message,6500);}}),setVolume:volume=>safe(()=>player.setVolume(volume/100))};
  let readyTimeout;try{await Promise.race([player.ready(),new Promise((_,reject)=>{readyTimeout=setTimeout(()=>reject(Error('Lecteur Vimeo non prêt (intégration ou accès refusé).')),15000);})]);}finally{clearTimeout(readyTimeout);}if(generation!==d.embedGeneration)return;
  dur=await player.getDuration();if(generation!==d.embedGeneration)return;d.ytReady=true;applyDucking();
}
$('video').addEventListener('error',()=>{if(d.playerMode==='direct')notice('Vidéo inaccessible : vérifier le lien HTTPS, le format, les autorisations et CORS.',9000);});
function currentPosition(){
  if(isEmbed())return d.ytReady?(d.yt.getCurrentTime()||0):0;
  if(d.playerMode==='direct')return $('video').currentTime||0;
  return d.playback.position||0;
}
function duration(){if(isEmbed())return d.ytReady?(d.yt.getDuration()||0):0;
  if(d.playerMode==='direct')return Number.isFinite($('video').duration)?$('video').duration:0;return 0;}
function bufferedAhead(){
  if(isEmbed())return d.ytReady?Math.max(0,(d.yt.getVideoLoadedFraction()||0)*duration()-currentPosition()):0;
  const v=$('video');for(let i=0;i<v.buffered.length;i++)if(v.buffered.start(i)<=v.currentTime+0.15&&v.buffered.end(i)>=v.currentTime)return Math.max(0,v.buffered.end(i)-v.currentTime);
  return 0;
}
function ready(){
  if(d.playerMode==='iframe')return d.frameSupported && d.ytReady && Date.now()-(d.frameLastSample||0)<3000 && duration()>0 && d.yt.getPlayerState()!==3;
  if(isEmbed())return d.ytReady && (bufferedAhead()>.35 || d.yt.getPlayerState()===5 || d.yt.getPlayerState()===2);
  if(d.playerMode==='direct')return $('video').readyState>=3 || ($('video').readyState>=2 && bufferedAhead()>.35);
  return false;
}
function seekLocal(pos){
  if(!Number.isFinite(pos))return;
  if(d.playerMode==='direct'){if($('video').readyState>=1)try{$('video').currentTime=Math.max(0,pos);}catch{}}
  if(isEmbed() && d.ytReady){d.embedCommandUntil=Date.now()+1000;d.yt.seekTo(Math.max(0,pos),true);}
}
function pauseLocal(){if(d.playerMode==='direct')$('video').pause();if(isEmbed()&&d.ytReady)try{d.embedCommandUntil=Date.now()+1000;d.yt.pauseVideo();}catch{}}
function playLocal(){if(d.playerMode==='direct')$('video').play().catch(()=>{show('enablePlayback',true);send({t:'intent',action:'pause'});notice('Lecture automatique bloquée : cliquez une fois sur « Autoriser la lecture ».',7500);});
  if(isEmbed()&&d.ytReady)try{d.embedCommandUntil=Date.now()+1200;d.yt.playVideo();}catch{}}
async function onCommand(msg){
  if(d.desktopSolo||d.webSolo||webIdle)return;
  await d.sourceLoadPromise;
  if(d.desktopSolo||d.webSolo||webIdle)return;
  if(d.playerMode==='external'||d.frameManual)return;
  if(msg.action==='pause'){clearTimeout(d.playTimer);clearInterval(d.prepareTimer);d.preparing=null;pauseLocal();seekLocal(msg.position);show('waitingMask',false);}
  if(msg.action==='seek'){clearTimeout(d.playTimer);clearInterval(d.prepareTimer);d.preparing=null;pauseLocal();seekLocal(msg.position);show('waitingMask',false);}
  if(msg.action==='correct'){seekLocal(msg.position);}
  if(msg.action==='prepare'){
    clearTimeout(d.playTimer);clearInterval(d.prepareTimer);pauseLocal();seekLocal(msg.position);
    d.preparing=msg.nonce;show('waitingMask',d.playerMode!=='iframe');
    $('waitingTitle').textContent='Préchargement synchronisé…';
    const begin=Date.now();
    d.prepareTimer=setInterval(()=>{
      if(d.preparing!==msg.nonce){clearInterval(d.prepareTimer);return;}
      if(d.playerMode==='iframe'&&d.ytReady&&Date.now()-(d.frameLastSeek||0)>800&&Math.abs(currentPosition()-msg.position)>.35){d.frameLastSeek=Date.now();seekLocal(msg.position);}
      if(ready()&&(d.playerMode!=='iframe'||(Math.abs(currentPosition()-msg.position)<=.35&&d.yt.getPlayerState()===2))){
        clearInterval(d.prepareTimer);send({t:'ready',nonce:msg.nonce});
        $('waitingTitle').textContent='Prêt, en attente de votre moitié…';
      }else if(Date.now()-begin>45000){clearInterval(d.prepareTimer);notice('Vidéo non prête : vérifiez le lien et la connexion.');}
    },120);
  }
  if(msg.action==='playAt'){
    clearInterval(d.prepareTimer);clearTimeout(d.playTimer);d.preparing=null;
    pauseLocal();seekLocal(msg.position);
    const delay=Math.max(0,msg.startAt-(Date.now()+d.serverOffset));
    d.playTimer=setTimeout(()=>{if(d.desktopSolo||d.webSolo)return;show('waitingMask',false);playLocal();},delay);
  }
}
function sendReport(force=false){
  if(d.desktopSolo||d.webSolo||webIdle||!d.connected||!d.source||d.source.type==='external'||d.frameManual||(d.playerMode==='iframe'&&!d.frameSupported))return;
  if(!force && d.playback.pending && !d.preparing)return;
  const video=$('video');
  send({t:'report',position:currentPosition(),bufferedAhead:bufferedAhead(),ready:ready(),stalled:d.playerMode==='direct'?((!video.paused&&(video.readyState<3 || video.seeking))||(d.playback.playing&&video.paused&&Date.now()>(d.playback.startedAt-d.serverOffset)+1600)):((d.playerMode==='vimeo'||d.playerMode==='iframe')&&d.ytReady&&(d.yt.getPlayerState()===3||(d.playerMode==='iframe'&&d.playback.playing&&d.yt.getPlayerState()===2&&Date.now()>(d.playback.startedAt-d.serverOffset)+2200)))});
}
$('btnPlay').addEventListener('click',()=>videoIntent(d.playback.playing||d.playback.pending?'pause':'play'));
function videoIntent(action,position){if(d.webSolo){if(action==='seek')seekLocal(position);else if(action==='play')playLocal();else if(action==='pause')pauseLocal();return;}send({t:'intent',action,...(Number.isFinite(position)?{position}:{})});}
$('enablePlayback').addEventListener('click',async()=>{
  // A user gesture is required by Chromium for autoplay with sound. Never continue this device alone.
  try{if(d.playerMode==='direct'){await $('video').play();$('video').pause();}
    else if(isEmbed()&&d.ytReady){d.yt.playVideo();d.yt.pauseVideo();}
    show('enablePlayback',false);videoIntent('play');
  }catch(e){notice('La lecture reste bloquée : '+e.message,8000);}
});
$('btnBack').addEventListener('click',()=>videoIntent('seek',Math.max(0,currentPosition()-10)));
$('btnForward').addEventListener('click',()=>videoIntent('seek',currentPosition()+10));
$('progress').addEventListener('change',()=>{const dur=duration();if(dur>0)videoIntent('seek',dur*Number($('progress').value)/100);});
// Fullscreen is an individual display preference, never a shared playback command.
function updateFullscreenButton(){
  const active=document.fullscreenElement===$('videoCard');
  $('btnFullscreen').textContent=active?'⤢ Réduire':'⛶ Plein écran';
  $('btnFullscreen').setAttribute('aria-pressed',String(active));
}
async function toggleFullscreen(){
  if(d.playerMode==='external'&&d.source?.format!=='embed')return notice('Pour Crunchyroll, utilisez le plein écran du lecteur officiel.',5500);
  try{
    if(document.fullscreenElement)await document.exitFullscreen();
    else await $('videoCard').requestFullscreen();
  }catch(e){notice('Plein écran refusé par le navigateur : '+e.message,6000);}
  updateFullscreenButton();
}
$('btnFullscreen').addEventListener('click',toggleFullscreen);
document.addEventListener?.('fullscreenchange',updateFullscreenButton);
document.addEventListener?.('keydown',e=>{
  if(e.defaultPrevented||e.altKey||e.ctrlKey||e.metaKey||e.repeat)return;
  if(e.target?.matches?.('input,textarea,select,[contenteditable="true"]'))return;
  if(e.key.toLowerCase()==='f'&&!$('room').classList.contains('hidden')){e.preventDefault();void toggleFullscreen();}
});
$('volume').addEventListener('input',()=>{d.normalVolume=Number($('volume').value)/100;$('volumeLabel').textContent=Math.round(d.normalVolume*100)+'%';applyDucking();});
$('duckOn').addEventListener('change',()=>{d.duckEnabled=$('duckOn').checked;localStorage.setItem('duosync-duck-enabled',String(d.duckEnabled));applyDucking();});
$('duckVolume').addEventListener('input',()=>{d.duckLevel=Number($('duckVolume').value)/100;$('duckValue').textContent=$('duckVolume').value+'%';localStorage.setItem('duosync-duck-volume',$('duckVolume').value);applyDucking();});
try{const enabled=localStorage.getItem('duosync-duck-enabled'),level=localStorage.getItem('duosync-duck-volume');if(enabled!==null){d.duckEnabled=enabled==='true';$('duckOn').checked=d.duckEnabled;}if(level!==null&&Number.isFinite(Number(level))){const n=Math.max(5,Math.min(75,Number(level)));d.duckLevel=n/100;$('duckVolume').value=String(n);$('duckValue').textContent=n+'%';}}catch{}
function voiceReceiveLevel(){const n=Number($('voiceVolume').value);return Number.isFinite(n)?Math.min(2,Math.max(0,n/100)):1;}
function updateVoiceGain(){const gain=voiceGain($('micGain').value);try{localStorage.setItem('duosync-mic-gain',String(gain));}catch{}$('micGainValue').textContent='×'+gain.toFixed(1);if(d.micGainNode&&d.audioContext)d.micGainNode.gain.setTargetAtTime(gain,d.audioContext.currentTime,.05);}
$('micGain').addEventListener('input',updateVoiceGain);
try{const saved=localStorage.getItem('duosync-mic-gain');if(saved!==null){const migrated=localStorage.getItem('duosync-audio-clean-v1');$('micGain').value=String(migrated?voiceGain(saved):Math.min(2,voiceGain(saved)));updateVoiceGain();}localStorage.setItem('duosync-audio-clean-v1','1');}catch{}
$('voiceVolume').addEventListener('input',()=>{const v=voiceReceiveLevel();try{localStorage.setItem('duosync-voice-volume',String(v*100));}catch{}$('remoteAudio').volume=Math.min(1,v);if(d.remoteGain){d.remoteGain.gain.value=v;$('remoteAudio').muted=true;}if(d.relayGain)d.relayGain.gain.value=v;$('voiceValue').textContent=$('voiceVolume').value+'%';});
try{const saved=localStorage.getItem('duosync-voice-volume');if(saved!==null&&Number.isFinite(Number(saved))){$('voiceVolume').value=String(Math.max(0,Math.min(200,Number(saved))));$('voiceValue').textContent=$('voiceVolume').value+'%';$('remoteAudio').volume=Math.min(1,voiceReceiveLevel());}}catch{}
function disconnectRemoteGain(){try{d.remoteInput?.disconnect();d.remoteGain?.disconnect();d.remoteLimiter?.disconnect();}catch{}d.remoteInput=d.remoteGain=d.remoteLimiter=null;$('remoteAudio').muted=false;}
function setupRemoteGain(stream){disconnectRemoteGain();const ctx=d.audioContext;if(!ctx?.destination)return;try{d.remoteInput=ctx.createMediaStreamSource(stream);d.remoteGain=ctx.createGain();d.remoteLimiter=ctx.createDynamicsCompressor();d.remoteLimiter.threshold.value=-6;d.remoteLimiter.knee.value=0;d.remoteLimiter.ratio.value=20;d.remoteLimiter.attack.value=.003;d.remoteLimiter.release.value=.15;d.remoteGain.gain.value=voiceReceiveLevel();d.remoteInput.connect(d.remoteGain);d.remoteGain.connect(d.remoteLimiter);d.remoteLimiter.connect(ctx.destination);$('remoteAudio').muted=true;}catch{disconnectRemoteGain();}}

function applyDucking(){
  const active=d.duckEnabled&&(d.speaking||d.otherSpeaking.size>0);
  const volume=duckingVolume(d.normalVolume,d.duckLevel,d.duckEnabled, d.speaking||d.otherSpeaking.size>0);
  $('duckStatus').textContent=active?'🎙 Voix détectée — volume vidéo réduit à '+Math.round(volume*100)+' %':'🔊 Atténuation en veille — volume normal';
  if(d.playerMode==='direct')$('video').volume=volume;
  if(isEmbed()&&d.ytReady)try{d.yt.setVolume(Math.round(volume*100));}catch{}
  // For external players, the desktop applies ducking from server 'speaking' events.
  send({t:'duck-settings',level:Math.round(d.duckLevel*100),normal:Math.round(d.normalVolume*100),enabled:d.duckEnabled});
}
function diagnosticSnapshot(){
  const safe={version:'3.0.3',webRevision:'2026-12-11-web5',desktopVersion:desktopQuery.get('desktopVersion')||null,desktopPlaybackActive:desktopShell?!d.desktopSolo:null,nativeNavigation:desktopShell?(window.__duosyncNativeNavigation||null):null,nativeReaders:d.source?.type==='external'?(d.nativeStatus||[]).map(({peerId,...r})=>({...r,local:peerId===localStorage.getItem('duosync-peer-id')})):null,prepareProgress:d.prepareProgress||null,micGain:voiceGain($('micGain').value),micPeak:d.micPeak??null,time:new Date().toISOString(),serverConnected:d.connected,roomCode:roomCode(d.roomId),rosterAgeMs:d.lastRosterAt?Date.now()-d.lastRosterAt:null,participants:d.peers.map(p=>({app:p.app,desktop:p.desktop,micReady:p.voiceReady})),sourceType:d.source?.type||null,playing:d.playback.playing,pending:d.playback.pending,mode:d.playerMode,videoReady:d.source?.type==='external'?null:ready(),bufferedSeconds:d.source?.type==='external'?null:Math.round(bufferedAhead()*10)/10,rtcState:d.rtc?.connectionState||'none',rtcAudio:d.rtcAudioStats||null,iceState:d.rtc?.iceConnectionState||'none',microphoneEnabled:d.micReady,serverAcknowledgesMicrophone:d.voiceAck,voiceStatus:$('voiceStatus').textContent,voicePhase:d.voicePhase,iceMode:d.iceLabel,voiceError:d.voiceError||null,remoteAudioPaused:$('remoteAudio').paused,audioContextState:d.audioContext?.state||null,micTrackState:d.micStream?.getAudioTracks()?.[0]?.readyState||null,micTrackMuted:d.micStream?.getAudioTracks()?.[0]?.muted??null,micLevel:d.micLevel??null,relayDropped:d.relayDropped||0,lastRelayPacketAgeMs:d.lastRelayReceived?Date.now()-d.lastRelayReceived:null,relayActive:d.relayActive,relaySent:d.relaySent,relayReceived:d.relayReceived,voiceSignal:{...d.voiceSignal},voiceLastEvent:d.voiceLastEvent,voiceEventHistory:d.voiceLog};
  return safe;
}
$('copyDiagnostics').addEventListener('click',()=>copy(JSON.stringify(diagnosticSnapshot(),null,2),'Diagnostic sans identifiants copié.'));
$('copyInvite').addEventListener('click',()=>copy(`${location.origin}/#${new URLSearchParams({room:d.roomId,key:d.secret})}`,'Invitation copiée.'));
 
async function copy(s,feedback){try{await navigator.clipboard.writeText(s);notice(feedback);}catch{notice('Copie refusée : vérifiez les permissions du navigateur.');}}

// Voice: peer-to-peer WebRTC with explicit readiness ACK, observable states and watchdog.
function remoteVoicePeer(){return voicePeerSummary().other;}
let startingCall=false;
async function maybeCall(){
  const other=remoteVoicePeer();
  updateVoiceStatus();
  if(!d.connected||!d.micReady||!d.voiceAck||!other?.voiceReady||d.relayActive||d.relayStarting)return;
  if(other.voiceRelay){startRelay(false).catch(markVoiceFailure);return;}
  d.voiceAttemptSince ||= Date.now();
  if(d.remoteId&&d.remoteId!==other.peerId)closeRtc();
  if(d.rtc)return;
  // One deterministic caller, so simultaneous microphone activation cannot produce offer glare.
  if(peerId<other.peerId&&!startingCall){
    startingCall=true;d.voiceError='';d.voicePhase='offering';d.voiceSince=Date.now();updateVoiceStatus();
    try {
      const pc=await makeRtc(other.peerId);
      voiceTrace('Création de l’offre');
      if(!d.micReady||!d.connected||d.rtc!==pc||d.relayActive)return;
      const offer=await pc.createOffer();await pc.setLocalDescription(offer);
      if(d.rtc!==pc||d.relayActive)return;voiceSend(other.peerId,{type:'offer',sdp:pc.localDescription.sdp});
      d.voicePhase='connecting';updateVoiceStatus();
    }catch(e){markVoiceFailure(e);voiceTrace('Échec de création d’offre');closeRtc();}
    finally{startingCall=false;}
  }else if(peerId>other.peerId){d.voicePhase='waiting-offer';d.voiceSince ||= Date.now();updateVoiceStatus();}
}
async function iceConfig(){
  try{
    const r=await fetch('/api/ice',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({roomId:d.roomId,secret:d.secret}),...(typeof AbortSignal!=='undefined'&&AbortSignal.timeout?{signal:AbortSignal.timeout(6000)}:{})});
    if(!r.ok)throw Error('HTTP '+r.status+' (ICE)');
    const data=await r.json();
    if(!Array.isArray(data.iceServers)||!data.iceServers.length)throw Error('Liste ICE vide');
    d.iceLabel=data.turnConfigured?'relais configuré':'STUN seulement'+(data.turnError?' ('+data.turnError+')':'');
    updateVoiceStatus();
    return data.iceServers;
  }catch(e){d.iceLabel='STUN seulement (configuration ICE inaccessible)';updateVoiceStatus();return [{urls:'stun:stun.cloudflare.com:3478'}];}
}
async function makeRtc(otherId){
  if(d.rtc&&d.remoteId===otherId)return d.rtc;
  const pendingIce=[...d.queuedIce];closeRtc();
  voiceTrace('Demande de configuration ICE');
  const servers=await iceConfig();
  if(!d.micReady||!d.micStream||d.relayActive||d.relayStarting)throw Error('Préparation WebRTC annulée');
  const pc=new RTCPeerConnection({iceServers:servers,iceCandidatePoolSize:1});
  d.rtc=pc;d.remoteId=otherId;d.queuedIce=pendingIce;
  d.voiceSince=Date.now();d.voicePhase='connecting';updateVoiceStatus();
  const outgoing=d.voiceStream||d.micStream;for(const track of outgoing.getAudioTracks())pc.addTrack(track,outgoing);
  pc.onicecandidate=e=>{if(e.candidate)voiceSend(otherId,{type:'ice',candidate:e.candidate.toJSON()});};
  pc.oniceconnectionstatechange=()=>{if(d.rtc===pc)voiceTrace('ICE : '+pc.iceConnectionState);};
  pc.onsignalingstatechange=()=>{if(d.rtc===pc)voiceTrace('SDP : '+pc.signalingState);};
  pc.onicegatheringstatechange=()=>{if(d.rtc===pc)voiceTrace('Collecte ICE : '+pc.iceGatheringState);};
  pc.ontrack=e=>{
    voiceTrace('Piste audio distante reçue');
    const remote=$('remoteAudio');remote.srcObject=e.streams?.[0] || new MediaStream([e.track]);setupRemoteGain(remote.srcObject);
    remote.play().then(()=>{show('enableAudio',false);updateVoiceStatus();}).catch(()=>{
      show('enableAudio',true);d.voiceError='Audio reçu, mais lecture bloquée : cliquez « Activer le son reçu »';updateVoiceStatus();
    });
  };
  pc.onconnectionstatechange=()=>{
    if(d.rtc!==pc)return;
    d.voiceConnected=pc.connectionState==='connected';
    if(d.voiceConnected){d.voiceAttemptSince=0;d.voiceError='';d.voicePhase='connected';clearTimeout(d.rtcRetry);voiceTrace('Transport WebRTC connecté');}
    else if(pc.connectionState==='failed'){d.voiceError='ICE échoué : vérifiez la configuration TURN et les réseaux';}
    updateVoiceStatus();
    if(pc.connectionState==='failed'){
      closeRtc();clearTimeout(d.rtcRetry);d.rtcRetry=setTimeout(()=>{d.voiceError='';maybeCall();},4000);
    }else if(pc.connectionState==='disconnected'){
      clearTimeout(d.rtcRetry);d.rtcRetry=setTimeout(()=>{if(d.rtc?.connectionState==='disconnected'){closeRtc();maybeCall();}},6500);
    }
  };
  return pc;
}
async function handleSignal({from,signal}){
  if(!d.micReady||!signal||!d.connected||d.relayActive)return;
  if(signal.type==='offer'){
    d.voiceSignal.receivedOffer++;voiceTrace('Offre reçue du serveur');
    d.voiceError='';d.voicePhase='connecting';d.voiceSince=Date.now();
    const pc=await makeRtc(from);
    if(d.rtc!==pc||d.relayActive)return;
    await pc.setRemoteDescription({type:'offer',sdp:signal.sdp});
    for(const c of d.queuedIce)await pc.addIceCandidate(c).catch(()=>{});d.queuedIce=[];
    const answer=await pc.createAnswer();await pc.setLocalDescription(answer);
    if(d.rtc!==pc||d.relayActive)return;voiceSend(from,{type:'answer',sdp:pc.localDescription.sdp});
    updateVoiceStatus();
  }else if(signal.type==='answer'&&d.rtc&&d.remoteId===from){
    d.voiceSignal.receivedAnswer++;voiceTrace('Réponse reçue du serveur');
    await d.rtc.setRemoteDescription({type:'answer',sdp:signal.sdp});
    for(const c of d.queuedIce)await d.rtc.addIceCandidate(c).catch(()=>{});d.queuedIce=[];
    updateVoiceStatus();
  }else if(signal.type==='ice'&&signal.candidate){
    d.voiceSignal.receivedIce++;if(d.voiceSignal.receivedIce===1)voiceTrace('Premier candidat ICE distant');
    if(!d.rtc || d.remoteId!==from){d.queuedIce.push(signal.candidate);return;}
    if(d.rtc.remoteDescription)await d.rtc.addIceCandidate(signal.candidate).catch(()=>{});
    else d.queuedIce.push(signal.candidate);
  }
}
function closeRtc(){disconnectRemoteGain();if(d.rtc){d.rtc.onconnectionstatechange=null;d.rtc.ontrack=null;d.rtc.onicecandidate=null;d.rtc.close();d.rtc=null;}$('remoteAudio').srcObject=null;d.rtcAudioStats=null;d.voiceConnected=false;d.remoteId=null;d.voicePhase='idle';d.voiceSince=0;d.queuedIce=[];updateVoiceStatus();}
$('enableAudio').addEventListener('click',async()=>{
  try {await $('remoteAudio').play();show('enableAudio',false);d.voiceError='';updateVoiceStatus();}
  catch(e){markVoiceFailure('Sortie audio bloquée : '+e.message);}
});
$('retryVoice').addEventListener('click',async()=>{
  try{
    if(!d.micReady){await toggleMicrophone();return;}
    if(d.micStream?.getAudioTracks().some(t=>t.readyState==='ended')){await toggleMicrophone();await toggleMicrophone();return;}
    if(d.audioContext)await resumeVoiceContext(d.audioContext);
    const relay=d.relayActive||!!voicePeerSummary().other?.voiceRelay;
    send({t:'voice-reset',relay});stopRelay(false);closeRtc();d.voiceError='';d.voiceAttemptSince=Date.now();d.relayLastAttempt=0;
    if(relay&&d.voiceAck)await startRelay();else{d.voiceAck=false;send({t:'voice-ready',ready:true});}
    updateVoiceStatus();
  }catch(e){markVoiceFailure(e);}
});
// Resilient fallback: 16 kHz mono PCM packets over the authenticated room WebSocket.
// Transport encrypted (WSS) but NOT end-to-end encrypted. Audio passes through Cloudflare
// transiently without being stored. Use only for a two-person private room.
async function resumeVoiceContext(ctx){
  let timer;try{await Promise.race([ctx.resume(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Audio suspendu : autorisez le son dans votre navigateur, puis réessayez.')),3500);})]);}finally{clearTimeout(timer);}
}
function stopRelay(notify=true){
  d.relayEpoch=(d.relayEpoch||0)+1;d.relayStarting=false;
  if(!d.relayActive)return;
  if(notify)send({t:'voice-relay',enabled:false});
  try{d.relayNode?.disconnect();d.relayNode?.port?.close();}catch{}
  try{d.relayMute?.disconnect();d.relaySource?.disconnect();}catch{}
  try{d.relayGain?.disconnect();d.relayLimiter?.disconnect();}catch{}d.relayLimiter=null;
  d.relayNode=null;d.relayMute=null;d.relayGain=null;d.relaySource=null;d.relayPlayAt=0;
  d.relayActive=false;d.voiceConnected=false;updateVoiceStatus();
}
async function startRelay(notify=true){
  if(d.relayActive||d.relayStarting)return;
  d.relayStarting=true;d.relayLastAttempt=Date.now();const epoch=d.relayEpoch=(d.relayEpoch||0)+1;
  try{
  if(!d.connected||!d.micReady||!d.voiceAck||!d.micStream||!d.audioContext){d.relayStarting=false;throw Error('Attends que le serveur confirme ton microphone.');}
  if(!d.audioContext.audioWorklet){d.relayStarting=false;throw Error('AudioWorklet indisponible dans ce navigateur.');}
  await resumeVoiceContext(d.audioContext);
  if(d.audioContext.state!=='running')throw Error('Audio suspendu par le navigateur : réactive la voix en cliquant sur le bouton.');
  voiceTrace('Activation du relais PCM de secours');
  try{await d.audioContext.audioWorklet.addModule('/voice-worklet.js?v=1.8.0');}
  catch(e){throw e;}
  if(!d.micReady||!d.connected||epoch!==d.relayEpoch)return;
  closeRtc();
  d.relayNode=new AudioWorkletNode(d.audioContext,'duosync-pcm');
  d.relayMute=d.audioContext.createGain();d.relayMute.gain.value=0;
  const src=d.audioContext.createMediaStreamSource(d.voiceStream||d.micStream);d.relaySource=src;
  src.connect(d.relayNode);d.relayNode.connect(d.relayMute);d.relayMute.connect(d.audioContext.destination);
  d.relayGain=d.audioContext.createGain();
  d.relayGain.gain.value=voiceReceiveLevel();
  const limiter=d.audioContext.createDynamicsCompressor();limiter.threshold.value=-6;limiter.knee.value=0;limiter.ratio.value=20;limiter.attack.value=.003;limiter.release.value=.15;d.relayGain.connect(limiter);limiter.connect(d.audioContext.destination);d.relayLimiter=limiter;
  d.relayNode.port.onmessage=e=>{
    if(!d.relayActive||!d.connected||d.ws?.readyState!==WebSocket.OPEN)return;
    if((d.ws.bufferedAmount||0)>64000){d.relayDropped=(d.relayDropped||0)+1;return;}
    const bytes=new Uint8Array(e.data);
    let binary='';for(let j=0;j<bytes.length;j++)binary+=String.fromCharCode(bytes[j]);
    send({t:'voice-pcm',data:btoa(binary)});d.relaySent++;
  };
  d.relayActive=true;d.voiceConnected=false;d.voicePhase='relay';d.voiceError='';d.relayReceived=0;d.lastRelayReceived=0;
  // Always announce to the server; it must mark BOTH participants as relay enabled.
  send({t:'voice-relay',enabled:true});
  voiceTrace('Mode relais activé');updateVoiceStatus();
  }finally{if(epoch===d.relayEpoch)d.relayStarting=false;}
}
function playRelayPacket(base64){
  if(!d.relayActive||!d.audioContext||!d.relayGain)return;
  try{
    const binary=atob(base64);
    if(binary.length<2||binary.length>6400||binary.length%2)return;
    const frames=binary.length/2;
    const buffer=d.audioContext.createBuffer(1,frames,16000),dest=buffer.getChannelData(0);
    for(let i=0;i<frames;i++){
      let v=binary.charCodeAt(i*2)|(binary.charCodeAt(i*2+1)<<8);
      if(v>=32768)v-=65536;
      dest[i]=v/32768;
    }
    const ctx=d.audioContext,now=ctx.currentTime;
    const resync=d.relayPlayAt<now+.075||d.relayPlayAt>now+.9;
    if(resync)d.relayPlayAt=now+.16;
    // Short fades prevent discontinuity clicks at packet boundaries/rebuffering.
    const src=ctx.createBufferSource(), envelope=ctx.createGain();
    src.buffer=buffer;src.connect(envelope);envelope.connect(d.relayGain);
    const t=d.relayPlayAt,duration=frames/16000,fade=.003;
    envelope.gain.setValueAtTime(resync?0:0.75,t);
    envelope.gain.linearRampToValueAtTime(1,t+fade);
    envelope.gain.setValueAtTime(1,t+duration-fade);
    envelope.gain.linearRampToValueAtTime(.75,t+duration);
    src.onended=()=>{try{envelope.disconnect();}catch{}};
    src.start(t);d.relayPlayAt+=duration;d.relayReceived++;d.lastRelayReceived=Date.now();
    if(d.relayReceived===1){d.voiceConnected=true;voiceTrace('Premier paquet vocal distant reçu et planifié');}
  }catch(e){if(d.relayReceived===0)markVoiceFailure('Lecture PCM impossible : '+e.message);}
}
$('relayVoice').addEventListener('click',async()=>{
  try{
    if(d.relayActive){send({t:'voice-reset',relay:false});stopRelay(false);d.voiceError='';d.voicePhase='ready';d.voiceAttemptSince=Date.now();d.relayLastAttempt=Date.now();}
    else await startRelay();
  }catch(e){markVoiceFailure(e);}
});

let micBusy=false;
async function toggleMicrophone(){
  if(micBusy)return;micBusy=true;$('micButton').disabled=true;
  try{
  if(d.micReady){
    send({t:'voice-ready',ready:false});send({t:'speaking',active:false});clearTimeout(d.rtcRetry);stopRelay();
    d.micReady=false;d.voiceAck=false;d.speaking=false;d.voiceError='';d.voiceAttemptSince=0;clearInterval(d.voiceMonitor);
    d.micStream?.getTracks().forEach(t=>t.stop());
    d.voiceStream?.getTracks().forEach(t=>t.stop());
    await d.audioContext?.close().catch(()=>{});d.audioContext=null;d.micStream=null;d.voiceStream=null;d.voiceGate=null;d.analyser=null;d.voiceInput=null;closeRtc();
    $('micButton').textContent='🎙 Activer mon microphone';updateVoiceStatus();applyDucking();return;
  }
  try{
    if(!d.connected)throw Error('Attendez la connexion à la salle.');
    // Browser gain control first; user gain then compression prevents clipping on normal speech.
    d.micStream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:false,channelCount:1,...(localStorage.getItem('duosync-input-device')?{deviceId:{ideal:localStorage.getItem('duosync-input-device')}}:{})},video:false});
    d.audioContext=new AudioContext({latencyHint:'interactive'});
    const ctx=d.audioContext;
    if(ctx.setSinkId&&localStorage.getItem('duosync-output-device'))await ctx.setSinkId(localStorage.getItem('duosync-output-device')).catch(()=>{});
    if($('remoteAudio').setSinkId&&localStorage.getItem('duosync-output-device'))await $('remoteAudio').setSinkId(localStorage.getItem('duosync-output-device')).catch(()=>{});
    d.voiceInput=ctx.createMediaStreamSource(d.micStream);
    const hp=ctx.createBiquadFilter();hp.type='highpass';hp.frequency.value=95;
    const lp=ctx.createBiquadFilter();lp.type='lowpass';lp.frequency.value=6200;
    const compressor=ctx.createDynamicsCompressor();compressor.threshold.value=-18;
    compressor.knee.value=14;compressor.ratio.value=3;compressor.attack.value=.006;compressor.release.value=.18;
    d.micGainNode=ctx.createGain();d.micGainNode.gain.value=voiceGain($('micGain').value);d.micPeak=0;d.voiceGate=ctx.createGain();d.voiceGate.gain.value=speechGate($('micGateOn').checked,false);
    const output=ctx.createMediaStreamDestination();
    d.voiceInput.connect(hp);hp.connect(lp);lp.connect(d.micGainNode);d.micGainNode.connect(compressor);compressor.connect(d.voiceGate);d.voiceGate.connect(output);
    d.voiceStream=output.stream;d.voiceFilters=[hp,lp,compressor];
    d.analyser=ctx.createAnalyser();d.analyser.fftSize=2048;d.analyser.smoothingTimeConstant=.28;lp.connect(d.analyser);
    await resumeVoiceContext(ctx);
    d.micReady=true;d.voiceAck=false;d.voiceError='';d.voicePhase='ready';d.voiceAttemptSince=0;d.relayLastAttempt=0;
    for(const track of d.micStream.getAudioTracks())track.addEventListener?.('ended',()=>{if(d.micReady){toggleMicrophone().then(()=>markVoiceFailure('Microphone déconnecté : réactivez-le.'));}});
    $('micButton').textContent='✕ Désactiver mon microphone';updateVoiceStatus();
    send({t:'voice-ready',ready:true});startSpeechMonitor();
  }catch(e){d.micStream?.getTracks().forEach(t=>t.stop());d.voiceStream?.getTracks().forEach(t=>t.stop());
    await d.audioContext?.close().catch(()=>{});d.audioContext=null;d.micStream=null;d.voiceStream=null;d.voiceGate=null;d.micReady=false;markVoiceFailure('Microphone inaccessible : '+e.message);}
  }finally{micBusy=false;$('micButton').disabled=false;}
}
$('micButton').addEventListener('click',toggleMicrophone);
$('micGateOn').addEventListener('change',()=>{if(d.voiceGate&&d.audioContext)d.voiceGate.gain.setTargetAtTime(speechGate($('micGateOn').checked,d.speaking),d.audioContext.currentTime,.025);});
// Reconcile lost presence notifications, failed offers and silently stuck ICE negotiations.
d.voiceWatchdog=setInterval(()=>{
  if(!d.connected||!d.micReady)return;
  send({t:'voice-ready',ready:true});
  const bothReady=voicePeerSummary().other?.voiceReady;
  const other=voicePeerSummary().other;
  if(!bothReady)d.voiceAttemptSince=0;
  if(bothReady&&!d.voiceConnected)d.voiceAttemptSince ||= Date.now();
  if(bothReady && !d.relayActive && !d.relayStarting && Date.now()-d.relayLastAttempt>20000 && d.voiceAttemptSince && Date.now()-d.voiceAttemptSince>12000 && !d.voiceConnected){
    voiceTrace('WebRTC lent : bascule vers le relais sans TURN');
    startRelay().catch(e=>{markVoiceFailure(e);voiceTrace('Relais indisponible');});
  }
  if((d.audioContext?.state==='suspended'||d.audioContext?.state==='interrupted')&&!d.resumePending){d.resumePending=true;resumeVoiceContext(d.audioContext).catch(()=>{}).finally(()=>{d.resumePending=false;});}
  if(bothReady&&!d.relayActive)maybeCall();
  if(d.rtc?.getStats){const pc=d.rtc;pc.getStats().then(stats=>{if(d.rtc!==pc)return;let inbound=0,outbound=0;for(const report of stats.values()){if(report.kind!=='audio'&&report.mediaType!=='audio')continue;if(report.type==='inbound-rtp')inbound+=report.bytesReceived||0;if(report.type==='outbound-rtp')outbound+=report.bytesSent||0;}d.rtcAudioStats={inbound,outbound};}).catch(()=>{});}
  if(d.relayActive&&d.voiceAck&&bothReady&&!voicePeerSummary().apps.find(p=>p.peerId===peerId)?.voiceRelay)send({t:'voice-relay',enabled:true});
  updateVoiceStatus();
},5000);
function startSpeechMonitor(){
  clearInterval(d.voiceMonitor);
  const samples=new Float32Array(d.analyser.fftSize);
  const detector=createNoiseGateDetector();
  let lastRefresh=0;
  d.voiceMonitor=setInterval(()=>{
    if(!d.micReady||!d.analyser||!d.audioContext)return;
    d.analyser.getFloatTimeDomainData(samples);
    let power=0;for(let i=0;i<samples.length;i++)power+=samples[i]*samples[i];
    const state=detector.update(Math.sqrt(power/samples.length),Date.now());d.micLevel=state.level;d.micPeak=Math.max(state.level,(d.micPeak||0)*.985);
    const speaking=state.speaking;
    if(d.voiceGate){
      const gain=d.voiceGate.gain;
      gain.setTargetAtTime(speechGate($('micGateOn').checked,speaking),d.audioContext.currentTime,speaking?.015:.075);
    }
    const db=Math.max(-90,Math.round(20*Math.log10(Math.max(state.level,.00003))));
    $('voiceActivity').textContent=(speaking?'● Votre voix est détectée':'○ Micro silencieux (bruit de fond filtré)')+' · '+db+' dBFS';
    if(speaking!==d.speaking){
      d.speaking=speaking;send({t:'speaking',active:speaking});
      applyDucking();lastRefresh=Date.now();
    }else if(speaking&&Date.now()-lastRefresh>1600){
      // Restore ducking for an desktop that connected while we were already talking.
      send({t:'speaking',active:true});lastRefresh=Date.now();
    }
  },70);
}
function renderClock(){
  if(!d.source)return;
  if(d.webSolo){if(d.playerMode==='direct')d.playback.playing=!$('video').paused;else if(isEmbed()&&d.ytReady)d.playback.playing=d.yt.getPlayerState()===1; $('btnPlay').textContent=d.playback.playing?'❚❚':'▶';}
  const pos=currentPosition(),dur=duration();
  $('timeNow').textContent=fmt(pos);$('timeTotal').textContent=fmt(dur);
  if(!document.activeElement?.isSameNode($('progress')))$('progress').value=dur>0?Math.min(100,(pos/dur)*100):0;
}
applyDucking();
setInterval(()=>{
  renderClock();sendReport();if(d.ws?.readyState===WebSocket.OPEN){
    if(Date.now()-offsetPing>3000){offsetPing=Date.now();send({t:'ping',sent:offsetPing});}
  }
},750);
window.addEventListener('beforeunload',()=>{d.ending=true;d.micStream?.getTracks().forEach(t=>t.stop());d.ws?.close();});
// Local-only audio test. Never sends microphone samples to the room or server.
async function refreshAudioDevices(){if(!navigator.mediaDevices?.enumerateDevices)return;try{const devices=await navigator.mediaDevices.enumerateDevices();for(const [id,kind,key] of [['micDevice','audioinput','duosync-input-device'],['speakerDevice','audiooutput','duosync-output-device']]){const select=$(id);if(!select)continue;const current=localStorage.getItem(key)||'';select.replaceChildren();const def=document.createElement('option');def.value='';def.textContent='Par défaut';select.append(def);for(const [i,device] of devices.filter(x=>x.kind===kind&&x.deviceId&&x.deviceId!=='default').entries()){const o=document.createElement('option');o.value=device.deviceId;o.textContent=device.label||((kind==='audioinput'?'Microphone ':'Haut-parleur ')+(i+1));select.append(o);}select.value=current;}}catch{}}
let testingMic=false;
async function localMicTest(){if(testingMic)return;testingMic=true;const button=$('testMic'),feedback=$('testMicStatus'),meter=$('testMeter');button.disabled=true;feedback.textContent='Parlez pendant trois secondes…';let stream,ctx,raf,recorder;try{stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,...(localStorage.getItem('duosync-input-device')?{deviceId:{ideal:localStorage.getItem('duosync-input-device')}}:{})}});ctx=new AudioContext();await ctx.resume();const input=ctx.createMediaStreamSource(stream),gain=ctx.createGain(),analyser=ctx.createAnalyser(),dest=ctx.createMediaStreamDestination();gain.gain.value=voiceGain($('micGain').value);input.connect(gain);gain.connect(analyser);gain.connect(dest);analyser.fftSize=1024;const samples=new Float32Array(analyser.fftSize),chunks=[];let peak=0;const tick=()=>{analyser.getFloatTimeDomainData(samples);const level=Math.sqrt(samples.reduce((a,b)=>a+b*b,0)/samples.length);peak=Math.max(peak,level);meter.value=Math.min(100,Math.sqrt(level)*180);raf=requestAnimationFrame(tick);};tick();recorder=new MediaRecorder(dest.stream);recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};const stopped=new Promise((resolve,reject)=>{recorder.onstop=resolve;recorder.onerror=reject;});recorder.start();await new Promise(r=>setTimeout(r,3000));recorder.stop();await stopped;feedback.textContent=peak>.008?'Votre micro capte votre voix. Réécoutez votre test.':'Le son est faible. Vérifiez le microphone ou augmentez son volume.';const replay=$('testReplay');if(replay.dataset.objectUrl)URL.revokeObjectURL(replay.dataset.objectUrl);replay.dataset.objectUrl=URL.createObjectURL(new Blob(chunks,{type:recorder.mimeType}));replay.src=replay.dataset.objectUrl;replay.hidden=false;if(replay.setSinkId&&localStorage.getItem('duosync-output-device'))await replay.setSinkId(localStorage.getItem('duosync-output-device')).catch(()=>{});await refreshAudioDevices();}catch(e){feedback.textContent='Impossible de tester le micro. Vérifiez les autorisations du système.';}finally{cancelAnimationFrame(raf);stream?.getTracks().forEach(t=>t.stop());await ctx?.close().catch(()=>{});button.disabled=false;testingMic=false;}}
if(desktopShell||webUI){$('testMic')?.addEventListener('click',localMicTest);$('micDevice')?.addEventListener('change',()=>{localStorage.setItem('duosync-input-device',$('micDevice').value);$('testMicStatus').textContent=d.micReady?'Coupez et réactivez le micro pour appliquer ce choix.':'Microphone sélectionné.';});$('speakerDevice')?.addEventListener('change',async()=>{const id=$('speakerDevice').value;localStorage.setItem('duosync-output-device',id);try{if(d.audioContext?.setSinkId)await d.audioContext.setSinkId(id);if($('remoteAudio').setSinkId)await $('remoteAudio').setSinkId(id);if($('testReplay').setSinkId)await $('testReplay').setSinkId(id);$('testMicStatus').textContent='Sortie audio sélectionnée.';}catch{$('testMicStatus').textContent='Utilisez les réglages audio de votre système.';}});$('developerMode')?.addEventListener('change',()=>{if($('developerMode').checked)$('developerJson').textContent=JSON.stringify(diagnosticSnapshot(),null,2);});$('refreshDiagnostics')?.addEventListener('click',()=>{$('developerJson').textContent=JSON.stringify(diagnosticSnapshot(),null,2);});}
// The desktop main process calls these only in its trusted room view. No native IPC is exposed here.
if(desktopShell){
  document.body?.classList.toggle('desktop-solo',d.desktopSolo);
  window.__duosyncDesktopRoomStatus=()=>({phase:d.authRejected?'rejected':d.connected?'connected':validRoom(d)?'connecting':'landing',detail:$('connText').textContent,partner:!!voicePeerSummary().other,mic:d.micReady,voice:d.voiceConnected||d.relayActive?'connected':d.micReady?'waiting':'off',source:d.source,selection:d.playback.selectionRevision??null,watchInvitation:d.watchInvitation&&d.watchInvitation.expiresAt>Date.now()?{id:d.watchInvitation.id,status:d.watchInvitation.status,mine:d.watchInvitation.from===peerId,host:new URL(d.watchInvitation.source.url).hostname,source:d.watchInvitation.source}:null,joinable:!!(d.playback.autostart||d.playback.playing||d.playback.pending),stopReason:d.playback.stopReason||null,unread:d.chatUnread||0,playbackLabel:d.desktopSolo?'':d.playback.pending?'Préparation de la vidéo…':d.playback.playing?'Lecture ensemble':d.playback.stopReason==='préparation expirée'?'La vidéo n’a pas démarré':d.source?'En pause':'',});
  window.__duosyncUIView=({view,chat,theme})=>{document.body.dataset.duoView=view;document.body.dataset.duoTheme=theme;document.body.classList.toggle('desktop-ui3',true);if((view==='player'||view==='chat')&&d.chatOpen!==!!chat)setChatOpen(!!chat);if(view==='audio')void refreshAudioDevices();else if($('testReplay'))$('testReplay').pause();if(view!=='advanced'&&$('developerMode'))$('developerMode').checked=false;return true;};
  window.__duosyncUIAction=async(action,arg)=>{
    try{
      if(action==='mic'){await toggleMicrophone();if(d.voiceError&&!d.micReady)throw Error('Autorisez l’accès au microphone.');return {ok:true};}
      if(action==='retry'){send({t:'intent',action:'play'});return {ok:true};}
      if(action==='reload'){if(d.desktopSolo||!d.source)throw Error('Aucune vidéo.');await loadSource(d.source);send({t:'intent',action:'play'});return {ok:true};}
      if(action==='invite'){const format=$('sourceFormat').value||'auto';const source=identifySource(arg,format);if(format==='auto'&&source.type==='iframe'&&source.format==='playerjs'){source.type='external';delete source.format;}return await requestWatch(source);}
      if(action==='answer')return await answerWatch(arg.id,arg.accept);
      if(action==='share'){
        if(!d.connected)throw Error('Connectez-vous au salon.');
        const format=$('sourceFormat').value||'auto';const source=identifySource(arg,format);
        if(format==='auto'&&source.type==='iframe'&&source.format==='playerjs'){source.type='external';delete source.format;}
        const wasSolo=d.desktopSolo,oldSelection=d.playback.selectionRevision,id=randomId();
        if(wasSolo){d.desktopSolo=false;document.body.classList.toggle('desktop-solo',false);const u=new URL(location.href);u.searchParams.set('desktopMode','duo');history.replaceState(null,'',u.href);send({t:'watch-mode',active:true});}
        d.uiShare={id,ack:false,error:''};send({t:'source',source,requestId:id});
        try{for(let i=0;i<60;i++){if(d.uiShare.error)throw Error(d.uiShare.error);if(d.uiShare.ack&&d.playback.selectionRevision!==oldSelection&&d.source?.type===source.type&&d.source?.url===new URL(source.url).href){$('sourceFormat').value='auto';return {ok:true,sourceType:source.type,format:source.format||null};}await new Promise(r=>setTimeout(r,100));}throw Error('Le partage n’a pas été confirmé. Réessayez.');}
        catch(e){if(wasSolo){d.desktopSolo=true;document.body.classList.toggle('desktop-solo',true);const u=new URL(location.href);u.searchParams.set('desktopMode','solo');history.replaceState(null,'',u.href);send({t:'watch-mode',active:false});await loadSource(null);}throw e;}finally{d.uiShare=null;}
      }
      throw Error('Commande inconnue.');
    }catch(e){return {ok:false,error:String(e.message||e)};}
  };
  window.__duosyncDesktopSetMode=async(mode)=>{
    const solo=mode==='solo';
    const u=new URL(location.href);u.searchParams.set('desktopMode',solo?'solo':'duo');history.replaceState(null,'',u.href);
    if(d.desktopSolo===solo)return true;
    d.desktopSolo=solo;document.body?.classList.toggle('desktop-solo',solo);
    if(solo){
      send({t:'watch-mode',active:false});
      clearTimeout(d.playTimer);clearInterval(d.prepareTimer);d.preparing=null;
      d.sourceLoadPromise=loadSource(null).catch(()=>{});await d.sourceLoadPromise;
      $('syncBadge').textContent='Mode solo · salle toujours connectée';show('waitingMask',false);
    }else{
      d.sourceLoadPromise=loadSource(d.source).catch(e=>notice('Lecture non prise en charge : '+e.message));
      send({t:'watch-mode',active:true});
    }
    return true;
  };
  window.__duosyncDesktopForget=()=>{d.ending=true;forgetLastRoom();d.micStream?.getTracks().forEach(t=>t.stop());d.ws?.close();return true;};
}
if(webUI)initWebUI();
if(validRoom(d)){
  show('landing',false);show('room',true);connect();
}else{show('landing',true);show('room',false);}


// Browser presentation, isolated from the Electron bridge and native player.
function webAddress(value){const raw=String(value||'').trim();if(!raw)throw Error('Saisissez une adresse vidéo.');const text=/^[a-z][a-z0-9+.-]*:/i.test(raw)?raw:'https://'+raw;let u;try{u=new URL(text);}catch{throw Error('Adresse invalide. Vérifiez le lien.');}if(u.protocol!=='https:'||u.username||u.password||!u.hostname.includes('.')||/^[0-9\[]|\.(?:local|internal|localhost)$/i.test(u.hostname))throw Error('Utilisez une adresse HTTPS publique.');return u;}
function webBrowseLink(u){if(webView==='player'){webEnterSolo();d.sourceLoadPromise=loadSource(null);d.source=null;d.playback={position:0,playing:false,pending:false};}const hint=$('webProviderHint');hint.replaceChildren();const text=document.createTextNode('Pour parcourir ce site dans DuoSync, utilisez ');const desktop=document.createElement('a');desktop.href='/desktop.html';desktop.target='_blank';desktop.rel='noopener noreferrer';desktop.textContent='l’application Desktop';const sep=document.createTextNode('. Sur le web : ');const a=document.createElement('a');a.href=u.href;a.target='_blank';a.rel='noopener noreferrer';a.textContent='ouvrir le site dans un nouvel onglet';hint.append(text,desktop,sep,a);webSetView('choose');}
function webEnterSolo(){if(d.webSolo)return;d.webRoomState={source:d.source,playback:d.playback};d.webSolo=true;webIdle=true;send({t:'watch-mode',active:false});d.source=null;d.playback={position:0,playing:false,pending:false};d.sourceLoadPromise=loadSource(null);show('waitingMask',false);}
function webLeaveSolo(){if(!d.webSolo)return;d.sourceLoadPromise=loadSource(null);const saved=d.webRoomState;d.webSolo=false;d.webRoomState=null;d.source=saved?.source||null;d.playback=saved?.playback||{position:0,playing:false,pending:false};send({t:'watch-mode',active:true});}
function webChoose(solo){if(solo||!d.connected||!voicePeerSummary().other){webEnterSolo();if(!solo)notice('Votre partenaire est absent. Vous pouvez regarder seul.');}else webLeaveSolo();webSetView('choose');$('sourceUrl').value='';$('webProviderHint').textContent='';$('sourceUrl').focus();}
async function webLoadSolo(source){d.source=source;d.playback={position:0,playing:false,pending:false};webSetView('player');$('sourceTitle').textContent=new URL(source.url).hostname;$('sourceInfo').textContent='Lecture solo';$('syncBadge').textContent='Solo';$('btnPlay').textContent='▶';show('waitingMask',false);d.sourceLoadPromise=loadSource(source);await d.sourceLoadPromise;}
async function webOpenAddress(value){const u=webAddress(value);if(u.origin===location.origin)throw Error('Choisissez un site vidéo.');const format=$('sourceFormat').value,source=identifySource(u.href,format);if(source.type==='youtube'&&!/^[\w-]{11}$/.test(youtubeId(u.href)||'')||source.type==='vimeo'&&!/\d/.test(u.pathname)||source.type==='external'&&(d.webSolo||!d.connected||!voicePeerSummary().other||u.pathname==='/'||(/(^|\.)crunchyroll\.com$/.test(u.hostname)&&!/\/watch\/[^/]+/i.test(u.pathname)))){webBrowseLink(u);return;}if(!d.connected||!voicePeerSummary().other)webEnterSolo();if(d.webSolo){await webLoadSolo(source);return;}if(format==='auto'&&source.type==='iframe'&&source.format==='playerjs'&&d.peers.filter(p=>p.desktop).length===2){source.type='external';delete source.format;}await requestWatch(source);}
function webSetView(view){
  webView=view;document.body.dataset.webView=view;
  show('webLounge',view==='home');show('webChooser',view==='choose');
  if(view==='home')$('sourceUrl').value='';
  webRefresh();
}
function webRefresh(){
  if(!webUI)return;
  const other=d.connected&&voicePeerSummary().other;
  if($('webInvite')){const i=d.watchInvitation,visible=!!(other&&i?.status==='pending'&&i.expiresAt>Date.now());show('webInvite',visible);if(visible){const mine=i.from===peerId;$('webInviteText').textContent=mine?'Invitation envoyée · en attente de votre partenaire':'Votre partenaire vous invite à regarder '+new URL(i.source.url).hostname;show('webInviteAccept',!mine);$('webInviteDecline').textContent=mine?'Annuler':'Plus tard';}}
  show('webPartner',webView!=='home');$('webPartner').textContent=d.connected?(other?'🟢 Partenaire connecté(e)':'🔴 Partenaire déconnecté(e)'):'Connexion au salon indisponible';
  show('webMode',webView!=='home');$('webMode').textContent=d.webSolo?'Regarder ensemble':'Regarder seul';$('webMode').setAttribute('aria-label',d.webSolo?'Passer au visionnage ensemble':'Passer au visionnage solo');$('setSource').textContent=d.webSolo?'Ouvrir':'Ouvrir ensemble';
  $('webPresence').textContent=d.authRejected?'Impossible de rejoindre votre salon.':!d.connected?'Connexion à votre salon…':other?'Vous êtes tous les deux connectés.':'Votre partenaire n’est pas encore connecté.';
  $('webVoice').textContent=!d.micReady?(d.voiceError?'Micro indisponible · vérifiez les autorisations':'Micro coupé'):(d.voiceConnected||d.relayActive)?'Vous pouvez vous parler':d.voiceError?'Appel indisponible':'Connexion de l’appel…';
  $('micButton').textContent=d.micReady?'Couper le micro':'Activer le micro';
  $('webWatch').disabled=false;
  show('webResume',!d.webSolo&&!!d.source&&!!other&&webIdle);
  $('webResume').textContent=d.playback.playing||d.playback.pending||d.playback.autostart?'Rejoindre le visionnage':'Reprendre la dernière vidéo';
  if(d.source?.type==='external')$('externalVideo').querySelector('h3').textContent='Cette vidéo nécessite DuoSync Desktop';
  if(d.webSolo)$('syncBadge').textContent='Solo';else if(!other&&webView==='player')$('syncBadge').textContent='En attente du partenaire';else if(d.playback.pending)$('syncBadge').textContent='Préparation de la vidéo…';
  else if(d.playback.stopReason==='préparation expirée')$('syncBadge').textContent='La vidéo n’a pas démarré';
  const failed=!d.webSolo&&!d.playback.pending&&!d.playback.playing&&d.playback.stopReason==='préparation expirée'&&webView==='player';
  show('webIssue',failed);if(failed)$('webIssue').textContent=d.source?.type==='external'?'Ouvrez l’épisode dans DuoSync Desktop sur les deux appareils, puis relancez la lecture.':'Vérifiez que la vidéo est accessible sur les deux appareils, puis appuyez sur Lecture.';
}
function initWebUI(){
  document.body.classList.add('web-ui3');
  const room=validRoom(d),settings=$('webSettingsPanel'),side=document.querySelector('.side-column');
  show('webSettings',room);show('webDownload',!room);
  // Reuse the actual controls; no cloned controls or duplicate IDs.
  const sourceCard=document.querySelector('.source-card');
  document.querySelector('.main-column').prepend(sourceCard);
  settings.append(side);
  $('webRoomSettings').append($('copyInvite'));
  $('webVideoSettings').append(document.querySelector('label[for="sourceFormat"]'),$('sourceFormat'));
  $('webActions').append($('micButton'),$('enableAudio'),$('chatToggle'));
  const gateRow=$('micGateOn').closest('.option-row'),gateHint=gateRow.nextElementSibling;
  const relayHint=$('relayVoice').nextElementSibling;
  $('developerContent').append($('voiceDetails'),$('nativeStatus'),$('relayVoice'),relayHint,gateRow,gateHint,$('copyDiagnostics'));
  $('retryVoice').textContent='Réessayer l’appel';
  const inviteCard=document.querySelector('.invite-card');inviteCard.classList.add('web-obsolete');
  $('setSource').textContent='Ouvrir ensemble';
  $('sourceUrl').placeholder='Saisir une adresse ou coller un lien…';
  $('sourceUrl').autocomplete='off';
  $('chatToggle').title='Discussion';
  $('voiceDetails').removeAttribute('aria-live');
  $('webTheme').value=localStorage.getItem('duosync-web-theme')||'system';
  const theme=()=>document.body.dataset.webTheme=$('webTheme').value;
  theme();$('webTheme').addEventListener('change',()=>{theme();localStorage.setItem('duosync-web-theme',$('webTheme').value);});
  function tab(name){
    settings.dataset.tab=name;show('webGeneral',name==='general');show('webRoomSettings',name==='room');show('webVideoSettings',name==='video');
    for(const button of settings.querySelectorAll('[data-web-tab]'))button.setAttribute('aria-pressed',String(button.dataset.webTab===name));
    if(name==='audio')void refreshAudioDevices();else $('testReplay').pause();
    if(name!=='advanced')$('developerMode').checked=false;
  }
  $('webSettings').addEventListener('click',()=>{tab('general');settings.showModal();});
  $('webSettingsClose').addEventListener('click',()=>settings.close());
  settings.addEventListener('close',()=>{$('developerMode').checked=false;$('testReplay').pause();});
  settings.querySelectorAll('[data-web-tab]').forEach(button=>button.addEventListener('click',()=>tab(button.dataset.webTab)));
  $('webLogout').addEventListener('click',()=>{if(!confirm('Se déconnecter de votre salon sur ce navigateur ?'))return;d.ending=true;forgetLastRoom();d.micStream?.getTracks().forEach(t=>t.stop());d.ws?.close();location.replace(location.pathname+location.search);});
  document.querySelector('.brand').addEventListener('click',e=>{if(!room)return;e.preventDefault();if(!d.webSolo&&!webIdle&&(d.playback.playing||d.playback.pending||d.playback.autostart))send({t:'intent',action:'pause'});webIdle=true;d.sourceLoadPromise=loadSource(null);webLeaveSolo();webSetView('home');});
  $('webInviteAccept').addEventListener('click',()=>{const i=d.watchInvitation;if(i)answerWatch(i.id,true).catch(e=>notice(e.message));});$('webInviteDecline').addEventListener('click',()=>{const i=d.watchInvitation;if(i)answerWatch(i.id,false).catch(e=>notice(e.message));});
  $('webWatch').addEventListener('click',()=>webChoose(false));
  $('webSolo').addEventListener('click',()=>webChoose(true));
  $('webMode').addEventListener('click',()=>{if(d.webSolo){if(!d.connected||!voicePeerSummary().other){notice('Votre partenaire est absent. Vous pouvez continuer seul.');return;}const url=d.source?.url||$('sourceUrl').value;if(d.source){requestWatch(d.source).catch(e=>notice(e.message));return;}webLeaveSolo();webIdle=true;webSetView('choose');$('sourceUrl').value=url;}else{const source=d.source;webEnterSolo();if(source)void webLoadSolo(source);else webSetView('choose');}});
  document.querySelectorAll('[data-web-provider]').forEach(button=>button.addEventListener('click',()=>{const links={Crunchyroll:'https://www.crunchyroll.com/',YouTube:'https://www.youtube.com/',Vimeo:'https://vimeo.com/'};const url=links[button.dataset.webProvider];if(url){$('sourceUrl').value=url;webBrowseLink(new URL(url));}else $('sourceUrl').focus();}));
  $('webResume').addEventListener('click',()=>{if(!d.source||!d.connected||!voicePeerSummary().other)return;webIdle=false;webSetView('player');$('sourceUrl').value=d.source.url;d.sourceLoadPromise=loadSource(d.source).catch(e=>notice('Impossible de charger cette vidéo.'));send({t:'intent',action:'play'});});
  document.addEventListener('keydown',e=>{if(room&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='l'&&!settings.open){e.preventDefault();if(webView==='home')webSetView('choose');$('sourceUrl').focus();$('sourceUrl').select();}});
  webSetView('home');setInterval(webRefresh,500);
}
