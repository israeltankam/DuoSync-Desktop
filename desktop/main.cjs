const electron=require('electron');
const {app,BrowserWindow,WebContentsView,ipcMain,session}=electron;
const path=require('node:path');
const {DesktopSync,publicUrl}=require('./controller.cjs');
const {EmbeddedPage,layout}=require('./embedded.cjs');
const {Membership,invitation,roomAddress}=require('./membership.cjs');
let ui,room,video,controller,membership,origin='',mode='duo',active='auth',side=true,busy=false,closing=false,full=false,drm='initialisation',drmReady=Promise.resolve(),phase='signedOut',roomPoll=null,inspecting=false,roomEpoch=0,roomLoading=false,connectStarted=0;
const configFile=()=>path.join(app.getPath('userData'),'site.json');

function report(message){if(ui&&!ui.isDestroyed())ui.webContents.send('status',String(message));}
function state(){if(ui&&!ui.isDestroyed())ui.webContents.send('view-state',{mode,active,side,full,drm,origin,phase,remembered:!!membership?.data.invite,url:video?.url()||''});}
function arrange(){if(!ui||ui.isDestroyed()||!room||!video)return;const [width,height]=ui.getContentSize();const l=layout({width,height,toolbar:width<1100?168:128,mode,active,side,full});for(const [p,b,visible] of [[room,l.room,l.roomVisible],[video,l.video,l.videoVisible]]){p.view.setBounds(b);p.view.setVisible(visible);}updateRoomLayout();state();}
function updateRoomLayout(){if(!room||room.isClosed()||!room.url().startsWith(origin+'/'))return;const compact=mode==='duo'&&active==='video';void room.evaluate(({compact})=>{document.body?.classList.toggle('desktop-side',compact);document.body?.classList.add('desktop-shell');window.dispatchEvent(new CustomEvent('duosync-desktop-layout',{detail:{compact}}));},{compact}).catch(()=>{});}
function show(kind){if(phase==='signedOut'||phase==='connecting')return;active=kind;arrange();}
function safeNavigation(wc,kind){const allowed=url=>{try{const u=publicUrl(url);return kind!=='room'||u.origin===origin;}catch{return false;}};wc.on('will-navigate',(e,url)=>{if(!allowed(e.url||url))e.preventDefault();});wc.on('will-redirect',(e,url,isInPlace,isMainFrame)=>{if((e.isMainFrame??isMainFrame)!==false&&!allowed(e.url||url))e.preventDefault();});wc.setWindowOpenHandler(()=>({action:'deny'}));wc.on('enter-html-full-screen',()=>{active=kind;full=true;ui.setFullScreen(true);arrange();});wc.on('leave-html-full-screen',()=>{full=false;ui.setFullScreen(false);arrange();});wc.on('did-fail-load',(_e,code,_desc,_url,isMain)=>{if(isMain&&code!==-3)report('Chargement impossible ('+code+'). Vérifiez le lien ou le réseau.');});wc.on('did-navigate',state);if(kind==='room')wc.on('dom-ready',updateRoomLayout);wc.on('did-navigate-in-page',state);wc.on('render-process-gone',()=>report('Le moteur de lecture a été interrompu. Rechargez la page.'));}
function configurePermissions(s,kind){const allowed=(permission,requestOrigin)=>{if(permission==='fullscreen')return true;if(kind==='video')return permission==='mediaKeySystem';try{return new URL(requestOrigin).origin===origin&&['media','clipboard-sanitized-write','mediaKeySystem'].includes(permission);}catch{return false;}};s.setPermissionCheckHandler((_wc,p,requestOrigin)=>allowed(p,requestOrigin));s.setPermissionRequestHandler((wc,p,cb,details)=>{const micOnly=p!=='media'||!details.mediaTypes||details.mediaTypes.every(t=>t==='audio');cb(micOnly&&allowed(p,details.requestingUrl||wc.getURL()));});}
function makePage(kind){const partition=kind==='room'?'persist:duosync-room':'persist:duosync-media';const s=session.fromPartition(partition);configurePermissions(s,kind);const view=new WebContentsView({webPreferences:{partition,sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true,backgroundThrottling:false,spellcheck:false}});ui.contentView.addChildView(view);safeNavigation(view.webContents,kind);return new EmbeddedPage(view,{kind,show,hide:()=>arrange(),beforeLoad:()=>kind==='video'?drmReady:Promise.resolve()});}
function getController(){if(!controller)controller=new DesktopSync({context:{newPage:async()=>{video.closed=false;return video;}},origin,status:report,onSource:source=>{if(mode==='duo'&&source&&(source.type!=='external'||source.format==='embed'))show('room');}});controller.origin=origin;controller.videoPage=video;return controller;}
async function startRoom(nextOrigin,link='',restore=false){
  const epoch=++roomEpoch;roomLoading=true;phase='connecting';connectStarted=Date.now();active='auth';arrange();report('Connexion à votre salle…');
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
    const info=await room.evaluate(()=>typeof window.__duosyncDesktopRoomStatus==='function'?window.__duosyncDesktopRoomStatus():null);
    if(epoch!==roomEpoch||closing)return;
    if(!info){if(phase==='connecting'&&Date.now()-connectStarted>12000){phase=membership.data.invite?'offline':'signedOut';active='auth';arrange();report('Le serveur DuoSync ne répond pas avec la nouvelle interface. Vérifiez le déploiement v2.1.1.');}return;}
    if(info.phase==='connecting'&&phase==='connecting'&&Date.now()-connectStarted>20000){phase=membership.data.invite?'offline':'signedOut';active='auth';if(!membership.data.invite)await room.close().catch(()=>{});arrange();report('Connexion non confirmée. Réessayez avec le lien d’invitation.');return;}
    if(info.phase==='connected'){
      const first=phase!=='connected';membership.accept(room.url(),origin,mode);phase='connected';
      if(first){await room.evaluate(m=>window.__duosyncDesktopSetMode?.(m),mode);if(epoch!==roomEpoch)return;if(mode==='duo'){if(active==='auth')active='room';await getController().duo(room);}else{if(active==='auth')active='video';if(!/^https:/.test(video.url()))void video.goto('https://www.crunchyroll.com/').catch(()=>{});}report('Salle connectée et mémorisée.');arrange();}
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
async function pauseNative(){for(const frame of video.frames())await frame.evaluate(()=>{for(const v of document.querySelectorAll('video'))v.pause();}).catch(()=>{});}
async function setMode(next){
  if(!membership.data.invite)throw Error('Créez ou rejoignez d’abord une salle.');
  if(next===mode&&phase==='connected'){show(next==='solo'?'video':'room');if(next==='solo'&&!/^https:/.test(video.url()))void video.goto('https://www.crunchyroll.com/').catch(()=>{});return;}
  // Stop native playback commands BEFORE enabling independent playback; room stays loaded.
  if(next==='solo'&&controller)await controller.solo();
  if(next==='duo'&&mode==='solo')await pauseNative();
  mode=next;membership.setMode(mode);
  try{const applied=await room.evaluate(m=>window.__duosyncDesktopSetMode?.(m),mode);if(!applied)throw Error('Salle non chargée');}catch{if(mode==='duo'){await startRoom(origin,membership.data.invite);return;}/* offline solo must work without server */}
  if(mode==='duo'&&phase==='offline'){await startRoom(origin,membership.data.invite);return;}
  if(mode==='duo'){active='room';await getController().duo(room);report('Mode duo · même salle, même profil vidéo.');}
  else{active='video';if(!/^https:/.test(video.url()))void video.goto('https://www.crunchyroll.com/').catch(()=>{});report('Mode solo · salle toujours connectée, lecture libre.');}
  arrange();
}
async function logout(){
  roomEpoch++;phase='signedOut';full=false;ui.setFullScreen(false);if(controller){await controller.solo();controller=null;}
  membership.forget(origin);phase='signedOut';mode='duo';active='auth';
  if(!room.isClosed()&&room.url().startsWith(origin+'/'))await room.evaluate(()=>{if(window.__duosyncDesktopForget)return window.__duosyncDesktopForget();localStorage.removeItem('duosync-last-room');}).catch(()=>{});
  await room.close().catch(()=>{}); // never clear the separate persist:duosync-media profile
  await pauseNative();
  arrange();report('Déconnecté de DuoSync. Vos connexions aux sites vidéo sont conservées.');
}
async function browse(value){if(!membership.data.invite)throw Error('Rejoignez d’abord votre salle.');const u=publicUrl(value);if(origin&&u.origin===origin){show('room');return;}active='video';arrange();await video.goto(u.href);report('Lecteur intégré. En duo, cliquez sur Partager la vidéo pour synchroniser.');}
async function startDrm(){try{if(!electron.components){drm='Moteur sans Widevine';state();return;}await Promise.race([electron.components.whenReady(),new Promise((_,reject)=>setTimeout(()=>reject(Error('Délai DRM')),45000))]);const list=electron.components.status();drm=JSON.stringify(list).includes('Widevine')||JSON.stringify(list).toLowerCase().includes('widevine')?'Composants DRM initialisés':'Composants initialisés · DRM à vérifier';}catch{drm='Initialisation DRM échouée';}state();}
function window(){ui=new BrowserWindow({width:1440,height:940,minWidth:780,minHeight:520,backgroundColor:'#101224',webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true},title:'DuoSync Desktop'});ui.loadFile(path.join(__dirname,'launcher.html'));ui.webContents.setWindowOpenHandler(()=>({action:'deny'}));ui.webContents.on('will-navigate',e=>e.preventDefault());room=makePage('room');video=makePage('video');ui.on('resize',arrange);ui.on('leave-full-screen',()=>{full=false;arrange();});ui.on('enter-full-screen',arrange);ui.webContents.once('did-finish-load',()=>{arrange();if(origin&&!membership.data.signedOut){mode=membership.data.mode;void startRoom(origin,membership.data.invite,!membership.data.invite).catch(e=>report(e.message));}roomPoll=setInterval(()=>void inspectRoom(),500);});for(const wc of [ui.webContents,room.wc,video.wc])wc.on('before-input-event',(e,input)=>{if(active!=='auth'&&input.type==='keyDown'&&((input.key==='Escape'&&full)||input.key==='F11')){e.preventDefault();full=!full;ui.setFullScreen(full);arrange();}});arrange();}
if(!app.requestSingleInstanceLock()){app.quit();}else{app.on('second-instance',()=>{ui?.show();ui?.focus();});app.whenReady().then(()=>{membership=new Membership(configFile());origin=membership.data.origin;drmReady=startDrm();window();});app.on('window-all-closed',()=>app.quit());app.on('before-quit',e=>{if(closing)return;e.preventDefault();closing=true;clearInterval(roomPoll);Promise.resolve(controller?.solo()).catch(()=>{}).finally(()=>{for(const p of [room,video])if(p&&!p.wc.isDestroyed())p.wc.close();app.quit();});});}
function guard(event){if(!ui||event.sender!==ui.webContents||event.senderFrame?.url!==ui.webContents.getURL())throw Error('Commande locale invalide.');}
ipcMain.handle('get-config',e=>{guard(e);return {origin,mode,phase,active,remembered:!!membership?.data.invite};});
ipcMain.handle('action',async(e,data)=>{guard(e);if(busy)return {ok:false,error:'Opération en cours.'};busy=true;try{switch(data.action){case 'create':await createRoom(data.origin,data.pin);break;case 'join':await joinRoom(data.invite);break;case 'duo':await setMode('duo');break;case 'solo':await setMode('solo');break;case 'logout':await logout();break;case 'reconnect':if(!membership.data.invite)throw Error('Aucune salle mémorisée.');await startRoom(origin,membership.data.invite);break;case 'copy-invite':if(!membership.data.invite)throw Error('Salle non connectée.');electron.clipboard.writeText(membership.data.invite);report('Invitation copiée.');break;case 'browse':await browse(data.url);break;case 'continue':show('video');break;case 'room':if(!membership.data.invite)throw Error('Rejoignez votre salle.');show('room');break;case 'share':if(mode!=='duo'||!controller?.authed)throw Error('Rejoignez d’abord votre salle.');await controller.share(video.url());break;case 'side':side=!side;arrange();break;case 'full':full=!full;ui.setFullScreen(full);arrange();break;case 'back':if(video.wc.navigationHistory.canGoBack())video.wc.navigationHistory.goBack();break;case 'reload':(active==='room'?room:video).wc.reload();break;case 'quit':app.quit();break;default:throw Error('Commande inconnue.');}return {ok:true};}catch(err){report(String(err.message||err));return {ok:false,error:String(err.message||err)};}finally{busy=false;}});
