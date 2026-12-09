const electron=require('electron');
const {app,BrowserWindow,WebContentsView,ipcMain,session}=electron;
const path=require('node:path');
const {DesktopSync,publicUrl,samePage}=require('./controller.cjs');
const {EmbeddedPage,layout}=require('./embedded.cjs');
const {Membership,invitation,roomAddress}=require('./membership.cjs');
let ui,room,video,controller,membership,origin='',mode='duo',active='auth',side=false,busy=false,closing=false,full=false,drm='initialisation',drmReady=Promise.resolve(),phase='signedOut',roomPoll=null,inspecting=false,roomEpoch=0,roomLoading=false,connectStarted=0;
let selectedMode='duo',browsing=false,settingsTab='',returnView='home',roomInfo={},initialSelection=null,theme='system',layoutKey='',nativeDetail='',autoJoining=false,seenInvite=null,handledInvite=null;
const configFile=()=>path.join(app.getPath('userData'),'site.json');

function report(message){nativeDetail=String(message);if(ui&&!ui.isDestroyed()&&/Invitation copiée|impossible|refusé|inaccessible/i.test(nativeDetail)&&!/^Lecteur :|^Synchronisation :|^Inspection /i.test(nativeDetail))ui.webContents.send('status',/Invitation copiée/.test(nativeDetail)?'Invitation copiée.':'Une opération n’a pas abouti. Réessayez ou consultez les paramètres avancés.');}
function pendingInvitation(){const i=roomInfo.watchInvitation;return phase==='connected'&&roomInfo.partner&&i?.status==='pending'?i:null;}
function snapshot(){const source=roomInfo.source||null;const current=active==='room'?source?.url:active==='video'?video?.url():'';return {mode,selectedMode,active,side,chat:side,full,origin,phase,remembered:!!membership?.data.invite,url:current&&/^https:/.test(current)?current:'',partner:phase==='connected'&&!!roomInfo.partner,mic:!!roomInfo.mic,voice:roomInfo.voice||'',playbackLabel:roomInfo.playbackLabel||'',unread:roomInfo.unread||0,joinable:phase==='connected'&&!!roomInfo.partner&&!!source&&!!roomInfo.joinable,invitation:pendingInvitation(),canShare:active==='video'&&(browsing||!samePage(current,source?.url))&&phase==='connected'&&!!roomInfo.partner&&shareableAddress(current),browsing,settingsTab,retry:!browsing&&['video','room'].includes(active)&&roomInfo.stopReason==='préparation expirée',chatWidth:Math.min(360,Math.max(300,Math.round((ui?.getContentSize()?.[0]||1440)*.30)))};}
function state(){if(ui&&!ui.isDestroyed())ui.webContents.send('view-state',snapshot());}
function arrange(){if(!ui||ui.isDestroyed()||!room||!video)return;const [width,height]=ui.getContentSize();const player=active==='video'||active==='room',nav=player||active==='choose';const settingsView=active==='settings'&&['audio','advanced','video-settings'].includes(settingsTab);const l=layout({width,height,toolbar:(nav?104:54)+(pendingInvitation()?48:0),mode,active,side,full,chatOnly:side&&!full&&['home','choose','video'].includes(active),settingsView});for(const [p,b,visible] of [[room,l.room,l.roomVisible],[video,l.video,l.videoVisible]]){p.view.setBounds(b);p.view.setVisible(visible);}updateRoomLayout();state();}
function updateRoomLayout(){if(!room||room.isClosed()||!room.url().startsWith(origin+'/'))return;const view=active==='settings'&&['audio','advanced','video-settings'].includes(settingsTab)?settingsTab:active==='room'?'player':side?'chat':'idle';const key=JSON.stringify([room.url(),view,side,theme]);if(key===layoutKey)return;layoutKey=key;void room.evaluate(({view,chat,theme})=>{document.body?.classList.add('desktop-shell');return window.__duosyncUIView?.({view,chat,theme});},{view,chat:side,theme}).then(r=>{if(r!==true)layoutKey='';}).catch(()=>{layoutKey='';});}
function show(kind){if(phase==='signedOut'||phase==='connecting')return;if(active==='settings'){returnView=kind;return;}active=kind;browsing=false;arrange();}
function safeNavigation(wc,kind){const allowed=url=>{try{const u=publicUrl(url);return kind!=='room'||u.origin===origin;}catch{return false;}};wc.on('will-navigate',(e,url)=>{if(!allowed(e.url||url))e.preventDefault();});wc.on('will-redirect',(e,url,isInPlace,isMainFrame)=>{if((e.isMainFrame??isMainFrame)!==false&&!allowed(e.url||url))e.preventDefault();});wc.setWindowOpenHandler(()=>({action:'deny'}));wc.on('enter-html-full-screen',()=>{active=kind;full=true;ui.setFullScreen(true);arrange();});wc.on('leave-html-full-screen',()=>{full=false;ui.setFullScreen(false);arrange();});wc.on('did-fail-load',(_e,code,_desc,_url,isMain)=>{if(isMain&&code!==-3)report('Chargement impossible ('+code+'). Vérifiez le lien ou le réseau.');});wc.on('did-navigate',state);if(kind==='room')wc.on('dom-ready',()=>{layoutKey='';updateRoomLayout();});wc.on('did-navigate-in-page',state);wc.on('render-process-gone',()=>report('Le moteur de lecture a été interrompu. Rechargez la page.'));}
function configurePermissions(s,kind){const allowed=(permission,requestOrigin)=>{if(permission==='fullscreen')return true;if(kind==='video')return permission==='mediaKeySystem';try{return new URL(requestOrigin).origin===origin&&['media','clipboard-sanitized-write','mediaKeySystem','speaker-selection'].includes(permission);}catch{return false;}};s.setPermissionCheckHandler((_wc,p,requestOrigin)=>allowed(p,requestOrigin));s.setPermissionRequestHandler((wc,p,cb,details)=>{const micOnly=p!=='media'||!details.mediaTypes||details.mediaTypes.every(t=>t==='audio');cb(micOnly&&allowed(p,details.requestingUrl||wc.getURL()));});}
function makePage(kind){const partition=kind==='room'?'persist:duosync-room':'persist:duosync-media';const s=session.fromPartition(partition);configurePermissions(s,kind);const view=new WebContentsView({webPreferences:{partition,sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true,backgroundThrottling:false,spellcheck:false}});ui.contentView.addChildView(view);safeNavigation(view.webContents,kind);return new EmbeddedPage(view,{kind,show,hide:()=>arrange(),beforeLoad:()=>kind==='video'?drmReady:Promise.resolve()});}
function getController(){if(!controller)controller=new DesktopSync({context:{newPage:async()=>{video.closed=false;return video;}},origin,status:report,onSource:source=>{if(mode==='duo'&&source&&(source.type!=='external'||source.format==='embed'))show('room');}});controller.origin=origin;controller.videoPage=video;return controller;}
async function startRoom(nextOrigin,link='',restore=false){
  const epoch=++roomEpoch;roomLoading=true;roomInfo={};initialSelection=null;seenInvite=null;handledInvite=null;layoutKey='';side=false;browsing=false;mode='solo';selectedMode='duo';phase='connecting';connectStarted=Date.now();active='auth';arrange();report('Connexion à votre salle…');
  try{if(controller){await controller.solo();controller=null;}origin=publicUrl(nextOrigin).origin;await room.goto(roomAddress(origin,link,mode,restore));
    // Migrate the previously authenticated web room, but only after its document has loaded.
    if(restore&&!link){const old=await room.evaluate(()=>{try{return JSON.parse(localStorage.getItem('duosync-last-room')||'null');}catch{return null;}});if(old&&/^[a-f0-9]{24}$/.test(old.roomId||'')&&/^[a-f0-9]{48}$/.test(old.secret||''))await room.goto(roomAddress(origin,origin+'/#'+new URLSearchParams({room:old.roomId,key:old.secret}),mode));}}
  catch(err){if(epoch===roomEpoch){phase=membership.data.invite?'offline':'signedOut';active='auth';arrange();}throw Error('Connexion impossible : '+err.message);}
  finally{if(epoch===roomEpoch)roomLoading=false;}
  await inspectRoom();
}
async function inspectRoom(){
  if(inspecting||roomLoading||closing||!room||room.isClosed()||!origin||!room.url().startsWith(origin+'/')||phase==='signedOut')return;
  inspecting=true;const epoch=roomEpoch;
  try{
    const info=await deadline(room.evaluate(()=>typeof window.__duosyncDesktopRoomStatus==='function'?window.__duosyncDesktopRoomStatus():null),2500);
    if(epoch!==roomEpoch||closing)return;
    if(!info){if(phase==='connecting'&&Date.now()-connectStarted>12000){phase=membership.data.invite?'offline':'signedOut';active='auth';arrange();report('Le serveur DuoSync ne répond pas avec la nouvelle interface. Vérifiez le déploiement Cloudflare.');}return;}
    if(info.phase==='connecting'&&phase==='connecting'&&Date.now()-connectStarted>20000){phase=membership.data.invite?'offline':'signedOut';active='auth';if(!membership.data.invite)await room.close().catch(()=>{});arrange();report('Connexion non confirmée. Réessayez avec le lien d’invitation.');return;}
    if(info.phase==='connected'){
      const first=phase!=='connected',priorInvite=pendingInvitation()?.id;roomInfo=info;membership.accept(room.url(),origin,mode);phase='connected';
      if(first){await room.evaluate(m=>window.__duosyncDesktopSetMode?.(m),mode);if(epoch!==roomEpoch)return;initialSelection=info.selection??null;if(active==='auth')active='home';if(mode==='duo')await getController().duo(room);layoutKey='';arrange();}
      const i=info.watchInvitation;
      if(i?.status==='pending'){
        const changed=seenInvite!==i.id;seenInvite=i.id;
        if(changed&&full){full=false;ui.setFullScreen(false);}
      }
      if(i?.status==='accepted'&&seenInvite===i.id&&handledInvite!==i.id&&info.source?.url===i.source?.url&&info.source?.type===i.source?.type&&!autoJoining&&!busy){
        autoJoining=true;try{await joinCurrent();handledInvite=i.id;}finally{autoJoining=false;}
      }
      if(i?.status==='declined'&&seenInvite===i.id&&handledInvite!==i.id){handledInvite=i.id;ui.webContents.send('status',i.mine?'Invitation terminée. Vous pouvez continuer seul.':'Invitation fermée.');}
      if(priorInvite!==pendingInvitation()?.id)arrange();else{updateRoomLayout();state();}
    }else if(info.phase==='landing'||info.phase==='rejected'){
      if(phase==='offline'&&membership.data.invite)return;if(controller)await controller.solo();phase=membership.data.invite?'offline':'signedOut';active='auth';arrange();report(info.phase==='rejected'?info.detail+' · vérifiez votre invitation ou réessayez.':'Créez ou rejoignez votre salle.');
    }else if(phase==='connected'){phase='offline';report('Connexion interrompue · DuoSync réessaie sans oublier la salle.');state();}
  }catch(err){if(epoch===roomEpoch&&phase==='connecting')report('Vérification de la salle : '+String(err.message||err));}finally{inspecting=false;}
}
async function createRoom(value,pin){
  if(phase!=='signedOut'&&!(phase==='offline'&&!membership.data.invite))throw Error('Déconnectez-vous de la salle actuelle avant d’en créer une autre.');
  const site=publicUrl(value).origin;if(!String(pin||'').trim())throw Error('Indiquez le code créateur.');
  const res=await fetch(site+'/api/create',{method:'POST',redirect:'error',headers:{'content-type':'application/json'},body:JSON.stringify({creatorPin:pin.trim()}),signal:AbortSignal.timeout(15000)});const d=await res.json();if(!res.ok)throw Error(d.error||'Création impossible.');
  const link=invitation(site+'/#'+new URLSearchParams({room:d.roomId,key:d.secret}));mode='duo';await startRoom(site,link);
}
async function joinRoom(value){if(phase!=='signedOut'&&!(phase==='offline'&&!membership.data.invite))throw Error('Déconnectez-vous de la salle actuelle avant d’en rejoindre une autre.');const link=invitation(value);mode='duo';await startRoom(new URL(link).origin,link);}
function deadline(p,ms){let timer;return Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Délai de réponse dépassé. Réessayez.')),ms);})]).finally(()=>clearTimeout(timer));}
async function pauseNative(){await deadline(Promise.allSettled(video.frames().map(frame=>frame.evaluate(()=>{for(const v of document.querySelectorAll('video'))v.pause();}))),1800).catch(()=>{});}
async function setMode(next){
  if(!membership.data.invite)throw Error('Créez ou rejoignez d’abord une salle.');
  if(next===mode&&phase==='connected'){active=next==='solo'?'video':'room';arrange();return;}
  // Stop native playback commands BEFORE enabling independent playback; room stays loaded.
  if(next==='solo'&&controller)await controller.solo();
  if(next==='duo'&&mode==='solo')await pauseNative();
  mode=next;membership.setMode(mode);
  try{const applied=await room.evaluate(m=>window.__duosyncDesktopSetMode?.(m),mode);if(!applied)throw Error('Salle non chargée');}catch{if(mode==='duo'){await startRoom(origin,membership.data.invite);return;}/* offline solo must work without server */}
  if(mode==='duo'&&phase==='offline'){await startRoom(origin,membership.data.invite);return;}
  if(mode==='duo'){active='room';await getController().duo(room);report('Mode duo · même salle, même profil vidéo.');}
  else{active='video';}
  arrange();
}
async function logout(){
  roomEpoch++;phase='signedOut';full=false;ui.setFullScreen(false);if(controller){await controller.solo();controller=null;}
  membership.forget(origin);phase='signedOut';mode='duo';selectedMode='duo';active='auth';side=false;roomInfo={};initialSelection=null;seenInvite=null;handledInvite=null;settingsTab='';
  if(!room.isClosed()&&room.url().startsWith(origin+'/'))await room.evaluate(()=>{if(window.__duosyncDesktopForget)return window.__duosyncDesktopForget();localStorage.removeItem('duosync-last-room');}).catch(()=>{});
  await room.close().catch(()=>{}); // never clear the separate persist:duosync-media profile
  await pauseNative();await video.close().catch(()=>{});
  arrange();report('Déconnecté de DuoSync. Vos connexions aux sites vidéo sont conservées.');
}
async function browse(value){if(!membership.data.invite)throw Error('Rejoignez d’abord votre salle.');const u=publicUrl(value);if(origin&&u.origin===origin){show('room');return;}active='video';arrange();await video.goto(u.href);report('Lecteur intégré. En duo, cliquez sur Partager la vidéo pour synchroniser.');}
async function roomAction(action,arg){if(!room||room.isClosed()||!room.url().startsWith(origin+'/'))throw Error('Le salon n’est pas disponible.');const r=await deadline(room.evaluate(({action,arg})=>window.__duosyncUIAction?.(action,arg),{action,arg},action==='mic'),action==='mic'?30000:8000);if(!r||r.ok===false)throw Error(r?.error||'Mettez à jour le site DuoSync (Cloudflare).');return r;}
async function goHome(){if(!membership.data.invite)throw Error('Connectez-vous à votre salon.');if(pendingInvitation()?.mine)await roomAction('answer',{id:pendingInvitation().id,accept:false}).catch(()=>{});await pauseNative();if(mode!=='solo')await setMode('solo');initialSelection=roomInfo.selection??null;active='home';selectedMode='duo';browsing=false;side=false;settingsTab='';await video.close().catch(()=>{});arrange();}
async function chooseMode(next){
  if(next==='duo')await inspectRoom();
  if(next==='duo'&&(phase!=='connected'||!roomInfo.partner)){next='solo';ui.webContents.send('status','Votre partenaire est absent. Vous pouvez regarder seul.');}
  const oldActive=active,oldSource=roomInfo.source?.url;
  if(next==='duo'&&oldActive==='video'&&(browsing||!samePage(video.url(),oldSource))&&shareableAddress(video.url())){selectedMode='duo';if(mode!=='solo')await setMode('solo');browsing=true;await shareCurrent(video.url());return;}
  if(['video','room'].includes(active)&&selectedMode===next&&!browsing&&mode===next)return;
  if(next==='solo'&&pendingInvitation()?.mine){await roomAction('answer',{id:pendingInvitation().id,accept:false}).catch(()=>{});}
  selectedMode=next;if(mode!=='solo')await setMode('solo');initialSelection=roomInfo.selection??null;
  if(oldActive==='room'&&next==='solo'&&oldSource){browsing=true;active='video';arrange();await video.goto(oldSource);}
  else if(oldActive==='video'&&/^https:/.test(video.url())){browsing=true;active='video';}
  else{active='choose';browsing=true;}arrange();
}
async function joinCurrent(){if(phase!=='connected'||!roomInfo.partner)throw Error('Votre partenaire n’est pas connecté.');if(!roomInfo.source)throw Error('Aucune vidéo partagée.');selectedMode='duo';browsing=false;await setMode('duo');active=roomInfo.source.type==='external'&&roomInfo.source.format!=='embed'?'video':'room';arrange();}
function resolveAddress(value){const s=String(value||'').trim();if(!s)throw Error('Saisissez une adresse ou une recherche.');if(/^https:\/\//i.test(s))return publicUrl(s);if(/^[a-z][a-z0-9+.-]*:/i.test(s))throw Error('Utilisez une adresse HTTPS.');if(/^[^\s/]+\.[^\s/]+(?:\/.*)?$/.test(s))return publicUrl('https://'+s);return new URL('https://www.google.com/search?q='+encodeURIComponent(s));}
function directLink(u){return /\.(mp4|webm|ogg|m3u8|mpd)$/i.test(u.pathname)||(/^(www\.)?youtu\.be$/.test(u.hostname)&&/^\/[\w-]{11}\/?$/.test(u.pathname))||(/(^|\.)youtube\.com$/.test(u.hostname)&&((u.pathname==='/watch'&&/^[\w-]{11}$/.test(u.searchParams.get('v')||''))||/^\/(shorts|live|embed)\/[\w-]{11}\/?$/.test(u.pathname)))||(/(^|\.)vimeo\.com$/.test(u.hostname)&&/\d/.test(u.pathname))||(/(^|\.)crunchyroll\.com$/.test(u.hostname)&&/\/watch\/[^/]+/i.test(u.pathname));}
function shareableAddress(value){try{const u=publicUrl(value);const known=/(^|\.)(?:youtube\.com|youtu\.be|vimeo\.com|crunchyroll\.com)$/.test(u.hostname);return !known||directLink(u);}catch{return false;}}
async function shareCurrent(value){
  if(!shareableAddress(value))throw Error('Ouvrez d’abord un épisode ou une vidéo.');
  if(phase!=='connected'||!roomInfo.partner)throw Error('Votre partenaire n’est pas connecté. Regardez seul en attendant.');
  const url=publicUrl(value).href;if(new URL(url).origin===origin)throw Error('Choisissez une vidéo.');
  if(pendingInvitation()?.mine&&pendingInvitation().source?.url===url)return;
  if(mode==='solo')await pauseNative();
  const r=await roomAction('invite',url);seenInvite=r.id;selectedMode='duo';
  // The pending offer does not activate either watcher. The room status poll will
  // activate the actual player only after the partner accepts this invitation.
  ui.webContents.send('status','Invitation envoyée.');state();
}
async function respondInvitation(accept){const i=pendingInvitation();if(!i||accept&&i.mine)throw Error('Invitation indisponible.');seenInvite=i.id;await roomAction('answer',{id:i.id,accept});}
async function openAddress(value){const u=resolveAddress(value);if(!membership.data.invite)throw Error('Connectez-vous à votre salon.');if(u.origin===origin)throw Error('Cette adresse correspond à votre salon.');if(selectedMode==='duo'){await inspectRoom();if(phase!=='connected'||!roomInfo.partner){selectedMode='solo';ui.webContents.send('status','Votre partenaire est absent. Vous pouvez regarder seul.');}}if(selectedMode==='duo'&&directLink(u)&&phase==='connected'&&roomInfo.partner){if(mode!=='solo')await setMode('solo');browsing=true;if(active!=='video'||!/^https:/.test(video.url()))active='choose';arrange();await shareCurrent(u.href);return;}if(mode!=='solo')await setMode('solo');browsing=true;active='video';arrange();await video.goto(u.href);}
async function openSettings(){if(active==='settings'){await settingsBack();return;}returnView=active;active='settings';settingsTab='';arrange();}
async function settingsBack(close=false){if(settingsTab&&!close){settingsTab='';arrange();return;}active=returnView||'home';settingsTab='';arrange();}
async function startDrm(){try{if(!electron.components){drm='Moteur sans Widevine';state();return;}await Promise.race([electron.components.whenReady(),new Promise((_,reject)=>setTimeout(()=>reject(Error('Délai DRM')),45000))]);const list=electron.components.status();drm=JSON.stringify(list).includes('Widevine')||JSON.stringify(list).toLowerCase().includes('widevine')?'Composants DRM initialisés':'Composants initialisés · DRM à vérifier';}catch{drm='Initialisation DRM échouée';}state();}
function window(){ui=new BrowserWindow({width:1440,height:940,minWidth:780,minHeight:520,backgroundColor:'#191c1b',webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true},title:'DuoSync Desktop'});ui.loadFile(path.join(__dirname,'launcher.html'));ui.webContents.setWindowOpenHandler(()=>({action:'deny'}));ui.webContents.on('will-navigate',e=>e.preventDefault());room=makePage('room');video=makePage('video');ui.on('resize',arrange);ui.on('leave-full-screen',()=>{full=false;arrange();});ui.on('enter-full-screen',arrange);ui.webContents.once('did-finish-load',()=>{arrange();if(origin&&!membership.data.signedOut){mode='solo';void startRoom(origin,membership.data.invite,!membership.data.invite).catch(e=>report(e.message));}roomPoll=setInterval(()=>void inspectRoom(),500);});for(const wc of [ui.webContents,room.wc,video.wc])wc.on('before-input-event',(e,input)=>{if(input.type==='keyDown'&&(input.control||input.meta)&&input.key.toLowerCase()==='l'&&active!=='auth'){e.preventDefault();if(!['room','video','choose'].includes(active)){void chooseMode('duo').then(()=>{ui.webContents.focus();ui.webContents.send('focus-address');});}else{ui.webContents.focus();ui.webContents.send('focus-address');}return;}if(['room','video'].includes(active)&&input.type==='keyDown'&&((input.key==='Escape'&&full)||input.key==='F11')){e.preventDefault();full=!full;ui.setFullScreen(full);arrange();}});arrange();}
if(!app.requestSingleInstanceLock()){app.quit();}else{app.on('second-instance',()=>{ui?.show();ui?.focus();});app.whenReady().then(()=>{membership=new Membership(configFile());origin=membership.data.origin;drmReady=startDrm();window();});app.on('window-all-closed',()=>app.quit());app.on('before-quit',e=>{if(closing)return;e.preventDefault();closing=true;clearInterval(roomPoll);Promise.resolve(controller?.solo()).catch(()=>{}).finally(()=>{for(const p of [room,video])if(p&&!p.wc.isDestroyed())p.wc.close();app.quit();});});}
function guard(event){if(!ui||event.sender!==ui.webContents||event.senderFrame?.url!==ui.webContents.getURL())throw Error('Commande locale invalide.');}
ipcMain.handle('get-config',e=>{guard(e);return snapshot();});
ipcMain.handle('action',async(e,data)=>{guard(e);if(busy)return {ok:false,error:'Opération en cours.'};busy=true;try{switch(data.action){case 'home':await goHome();break;case 'watch-duo':await chooseMode('duo');break;case 'watch-solo':await chooseMode('solo');break;case 'open-url':await openAddress(data.url);break;case 'share-current':await shareCurrent(video.url());break;case 'accept-invite':await respondInvitation(true);break;case 'decline-invite':await respondInvitation(false);break;case 'join-current':await joinCurrent();break;case 'mic':await roomAction('mic');break;case 'chat':side=!side;arrange();break;case 'settings':await openSettings();break;case 'settings-section':if(!['general','membership','audio','video-settings','advanced','about'].includes(data.section))throw Error('Rubrique inconnue.');settingsTab=data.section;arrange();break;case 'settings-back':await settingsBack();break;case 'theme':theme=['light','dark','system'].includes(data.theme)?data.theme:'system';layoutKey='';arrange();break;case 'retry':await roomAction('retry');break;case 'updates':electron.clipboard.writeText('https://github.com/israeltankam/DuoSync-Desktop/releases/latest');ui.webContents.send('status','Lien de mise à jour copié.');break;case 'forward':if(active==='video'&&video.wc.navigationHistory.canGoForward()){if(mode!=='solo')await setMode('solo');browsing=true;video.wc.navigationHistory.goForward();arrange();}break;case 'create':await createRoom(data.origin,data.pin);break;case 'join':await joinRoom(data.invite);break;case 'duo':await setMode('duo');break;case 'solo':await setMode('solo');break;case 'logout':await logout();break;case 'reconnect':if(!membership.data.invite)throw Error('Aucune salle mémorisée.');await startRoom(origin,membership.data.invite);break;case 'copy-invite':if(!membership.data.invite)throw Error('Salle non connectée.');electron.clipboard.writeText(membership.data.invite);report('Invitation copiée.');break;case 'browse':await browse(data.url);break;case 'continue':show('video');break;case 'room':if(!membership.data.invite)throw Error('Rejoignez votre salle.');show('room');break;case 'share':if(mode!=='duo'||!controller?.authed)throw Error('Rejoignez d’abord votre salle.');await controller.share(video.url());break;case 'side':side=!side;arrange();break;case 'full':full=!full;ui.setFullScreen(full);arrange();break;case 'back':if(active==='room'){await goHome();active='choose';arrange();}else if(active==='video'&&video.wc.navigationHistory.canGoBack()){if(mode!=='solo')await setMode('solo');browsing=true;video.wc.navigationHistory.goBack();arrange();}break;case 'reload':if(active==='room')await roomAction('reload');else if(active==='video')video.wc.reload();break;case 'quit':app.quit();break;default:throw Error('Commande inconnue.');}return {ok:true};}catch(err){report(String(err.message||err));return {ok:false,error:String(err.message||err)};}finally{busy=false;state();}});
