import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EventEmitter } from 'node:events';
import vm from 'node:vm';
import worker, { Room } from '../src/worker.js';
const require=createRequire(import.meta.url);
const {Membership,invitation,roomAddress}=require('../desktop/membership.cjs');
const {DesktopSync,publicUrl,roomFromUrl,samePage}=require('../desktop/controller.cjs');
const origin='https://duosync.example.workers.dev';
const id='a'.repeat(24),key='b'.repeat(48),peer='c'.repeat(32),link=`${origin}/#room=${id}&key=${key}`;
const nativeUrl=link+'&peer='+peer;
function temp(t){const dir=mkdtempSync(join(tmpdir(),'duosync-211-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));return dir;}
test('Invitation: one full link identifies the server and room, never imports the other device peer ID',()=>{
 assert.equal(invitation(nativeUrl),link);assert.equal(invitation(roomAddress(origin,link,'solo')),link);
 assert.equal(new URL(roomAddress(origin,link,'solo')).searchParams.get('desktopMode'),'solo');
 for(const invalid of ['https://example.com/','http://example.com/#room='+id+'&key='+key,link.slice(0,-1)])assert.throws(()=>invitation(invalid));
 assert.throws(()=>roomAddress('https://other.example',link));
});
test('Membership: disk survives restart, solo/duo, and explicit logout; old config migration remains possible',t=>{
 const file=join(temp(t),'site.json');writeFileSync(file,JSON.stringify({origin}));let m=new Membership(file);
 assert.equal(m.data.origin,origin);assert.equal(m.data.invite,'');assert.equal(m.data.signedOut,false);
 assert.throws(()=>m.accept(link,origin,'duo'));assert.throws(()=>m.accept(nativeUrl,'https://other.example','duo'));
 m.accept(nativeUrl,origin,'duo');m.setMode('solo');m=new Membership(file);assert.equal(m.data.invite,link);assert.equal(m.data.mode,'solo');
 assert.ok(!readFileSync(file,'utf8').includes(peer));m.setMode('duo');m=new Membership(file);assert.equal(m.data.mode,'duo');
 m.forget(origin);m=new Membership(file);assert.equal(m.data.invite,'');assert.equal(m.data.signedOut,true);assert.equal(m.data.origin,origin);
 m.accept(nativeUrl,origin,'duo');assert.equal(new Membership(file).data.signedOut,false);
});
function service(){
 const rooms=new Map();const env={CREATOR_PIN:'test-pin',ASSETS:{fetch:async()=>new Response('OK')},ROOMS:{idFromName:s=>s,get(id){if(!rooms.has(id)){const data=new Map(),sockets=[];const room=new Room({storage:{get:async k=>data.get(k),put:async(k,v)=>data.set(k,v),delete:async k=>data.delete(k),setAlarm:async()=>{},deleteAlarm:async()=>{}},getWebSockets:()=>sockets.filter(s=>s.readyState===1)},{});rooms.set(id,{room,data,sockets});}return {fetch:(u,init)=>rooms.get(id).room.fetch(new Request(u,init))};}}};
 async function create(){const r=await worker.fetch(new Request(origin+'/api/create',{method:'POST',body:JSON.stringify({creatorPin:env.CREATOR_PIN})}),env);return r.json();}
 async function open(roomId,secret,peerId,kind='app',watchActive=true){const h=rooms.get(roomId);const s={readyState:1,meta:{authed:false},messages:[],serializeAttachment(m){this.meta=m;},deserializeAttachment(){return this.meta;},send(raw){this.messages.push(JSON.parse(raw));},close(code,reason){this.readyState=3;this.reason=reason;}};h.sockets.push(s);await h.room.webSocketMessage(s,JSON.stringify({t:'auth',secret,peerId,kind,watchActive}));return s;}
 const emit=(h,s,m)=>h.room.webSocketMessage(s,JSON.stringify(m));
 return {rooms,env,create,open,emit};
}
test('Real room protocol: solo leaves chat, voice and membership connected but excludes playback and does not lose identity',async()=>{
 const svc=service(),r=await svc.create(),h=svc.rooms.get(r.roomId),a=await svc.open(r.roomId,r.secret,'1'.repeat(32)),b=await svc.open(r.roomId,r.secret,'2'.repeat(32));
 await svc.emit(h,a,{t:'voice-ready',ready:true});await svc.emit(h,b,{t:'voice-ready',ready:true});
 await svc.emit(h,a,{t:'source',source:{type:'youtube',url:'https://www.youtube.com/watch?v=dQw4w9WgXcQ'}});
 const nonce=h.data.get('room').playback.nonce;assert.ok(nonce);await svc.emit(h,a,{t:'ready',nonce});await svc.emit(h,b,{t:'ready',nonce});assert.ok(h.data.get('room').playback.playing);
 await svc.emit(h,b,{t:'watch-mode',active:false});assert.equal(h.room.members().length,2);assert.equal(h.room.members().filter(p=>p.voiceReady).length,2);assert.equal(h.room.watcherSockets(h.data.get('room').source).size,1);assert.equal(h.data.get('room').playback.playing,false);
 await svc.emit(h,b,{t:'chat',text:'Solo mais toujours connectée ❤️'});assert.ok(a.messages.some(m=>m.t==='chat-message'&&m.message.text.includes('Solo')));
 await svc.emit(h,b,{t:'source',source:{type:'external',url:'https://www.crunchyroll.com/watch/ABC'}});assert.equal(h.data.get('room').source.type,'youtube');
 await svc.emit(h,a,{t:'intent',action:'play'});assert.equal(h.data.get('room').playback.pending,false);
 await svc.emit(h,b,{t:'watch-mode',active:true});assert.equal(h.room.watcherSockets(h.data.get('room').source).size,2);const next=h.data.get('room').playback.nonce;assert.notEqual(next,nonce);await svc.emit(h,a,{t:'ready',nonce:next});await svc.emit(h,b,{t:'ready',nonce:next});assert.equal(h.data.get('room').playback.playing,true);
});
test('Real room protocol: startup in solo is present but is not a hidden playback watcher',async()=>{
 const svc=service(),r=await svc.create(),h=svc.rooms.get(r.roomId);const a=await svc.open(r.roomId,r.secret,'1'.repeat(32));const b=await svc.open(r.roomId,r.secret,'2'.repeat(32),'app',false);
 assert.equal(h.room.members().length,2);assert.equal(h.room.watcherSockets({type:'youtube'}).size,1);
 await svc.emit(h,a,{t:'source',source:{type:'external',url:'https://www.crunchyroll.com/watch/ABC'}});const da=await svc.open(r.roomId,r.secret,'1'.repeat(32),'desktop');assert.equal(h.room.watcherSockets(h.data.get('room').source).size,1);assert.equal(h.data.get('room').playback.pending,false);
 await svc.emit(h,b,{t:'watch-mode',active:true});const db=await svc.open(r.roomId,r.secret,'2'.repeat(32),'desktop');assert.equal(h.room.members().length,2);const n=h.data.get('room').playback.nonce;assert.ok(n);await svc.emit(h,da,{t:'ready',nonce:n});await svc.emit(h,db,{t:'ready',nonce:n});assert.equal(h.data.get('room').playback.playing,true);
});
// Execute the actual main-process source with a simulated Electron shell and real server Room objects.
// This is an integration test of control flow, not an actual Electron/Windows/macOS launch.
async function desktopHarness(dir,svc,peerId,oldRoom=null){
 const nativeCalls=[],views=[],ipc=new Map(),ticks=[],events=[];let window,clipboard='';
 class WC extends EventEmitter{
  constructor(kind){super();this.kind=kind;this.url='';this.closed=false;this.roomInfo=null;this.mode='duo';this.mainFrame={parent:null,framesInSubtree:[],executeJavaScript:code=>this.eval(code)};this.mainFrame.framesInSubtree=[this.mainFrame];this.navigationHistory={canGoBack:()=>false};}
  getURL(){return this.url;}isDestroyed(){return this.closed;}send(channel,value){events.push({channel,value});}setWindowOpenHandler(){}reload(){}close(){this.closed=true;void this.leave();}
  async leave(){if(this.sock){await this.h.room.webSocketClose(this.sock);this.sock=null;}}
  async loadURL(raw){await this.leave();this.url=raw;this.closed=false;this.roomInfo=null;this.mainFrame.url=raw;
   if(this.kind==='room'&&raw.startsWith('https:')){const u=new URL(raw);const params=new URLSearchParams(u.hash.slice(1));this.mode=u.searchParams.get('desktopMode')||'duo';if(params.has('room')){const roomId=params.get('room'),secret=params.get('key');this.h=svc.rooms.get(roomId);if(this.h){this.sock=await svc.open(roomId,secret,peerId,'app',this.mode!=='solo');params.set('peer',peerId);u.hash=params.toString();this.url=u.href;this.roomInfo={phase:this.sock.meta.authed?'connected':'rejected',detail:'Invitation refusée'};}else this.roomInfo={phase:'rejected',detail:'Invitation refusée'};}else this.roomInfo={phase:'landing',detail:''};}
   this.emit('did-navigate');return true;
  }
  async eval(code){if(code.includes('__duosyncDesktopRoomStatus')){if(!this.roomInfo)return null;const stored=this.h?.data.get('room');return {...this.roomInfo,source:stored?.source||null,selection:stored?.playback.selectionRevision??null,watchInvitation:stored?.watchInvitation?{...stored.watchInvitation,mine:stored.watchInvitation.from===peerId,host:new URL(stored.watchInvitation.source.url).hostname}:null,joinable:!!(stored?.playback.autostart||stored?.playback.playing||stored?.playback.pending),partner:(this.h?.room.members().length||0)>1};}if(code.includes('__duosyncUIAction')){const m=JSON.parse(code.match(/\)\((\{.*\})\)$/s)[1]);if(m.action==='invite'){const url=new URL(m.arg),type=url.hostname.includes('youtube')||url.hostname==='youtu.be'?'youtube':url.hostname.includes('vimeo')?'vimeo':'external';const id=globalThis.crypto.randomUUID().replaceAll('-','');await svc.emit(this.h,this.sock,{t:'watch-invite',id,source:{type,url:url.href}});return {ok:true,id};}if(m.action==='answer'){await svc.emit(this.h,this.sock,{t:'watch-answer',...m.arg});return {ok:true,id:m.arg.id};}if(m.action==='share'){const url=new URL(m.arg);const type=url.hostname.includes('youtube')||url.hostname==='youtu.be'?'youtube':url.hostname.includes('vimeo')?'vimeo':'external';await svc.emit(this.h,this.sock,{t:'watch-mode',active:true});await svc.emit(this.h,this.sock,{t:'source',source:{type,url:url.href}});this.mode='duo';return {ok:true,sourceType:type};}return {ok:true};}if(code.includes('__duosyncDesktopSetMode')){const m=code.includes(')("solo")')?'solo':'duo';this.mode=m;if(this.sock?.meta.authed)await svc.emit(this.h,this.sock,{t:'watch-mode',active:m!=='solo'});return !!this.roomInfo;}if(code.includes('__duosyncDesktopForget')){await this.leave();this.roomInfo=null;return true;}if(code.includes('localStorage.getItem'))return oldRoom;return true;}
 }
 class BW extends EventEmitter{constructor(){super();window=this;this.webContents=new WC('ui');this.contentView={addChildView:()=>{}};}loadFile(){this.webContents.url='file:///launcher.html';queueMicrotask(()=>this.webContents.emit('did-finish-load'));}isDestroyed(){return false;}getContentSize(){return [1440,940];}setFullScreen(){}show(){}focus(){}}
 class View{constructor(opts){this.partition=opts.webPreferences.partition;this.webContents=new WC(this.partition.includes('room')?'room':'video');views.push(this);}setBounds(){}setVisible(v){this.visible=v;}}
 class Sync{constructor(o){this.mode='solo';this.authed=false;nativeCalls.push(['construct',o.origin]);}async duo(page){this.roomPage=page;this.mode='duo';this.authed=true;nativeCalls.push(['duo']);}async solo(){this.mode='solo';this.authed=false;nativeCalls.push(['solo']);}async share(u){nativeCalls.push(['share',u]);}}
 const app=new EventEmitter();Object.assign(app,{requestSingleInstanceLock:()=>true,whenReady:()=>Promise.resolve(),getPath:()=>dir,quit:()=>{}});
 const electron={app,BrowserWindow:BW,WebContentsView:View,ipcMain:{handle:(k,v)=>ipc.set(k,v)},session:{fromPartition:()=>({setPermissionCheckHandler(){},setPermissionRequestHandler(){}})},clipboard:{writeText:s=>clipboard=s}};
 const source=readFileSync(new URL('../desktop/main.cjs',import.meta.url),'utf8');const ctx={require:n=>n==='electron'?electron:n==='./controller.cjs'?{DesktopSync:Sync,publicUrl,samePage}:n.startsWith('./')?require('../desktop/'+n.slice(2)):require(n),__dirname:dir,URL,URLSearchParams,AbortSignal,Date,JSON,Promise,setTimeout,clearTimeout,setInterval:fn=>{ticks.push(fn);return ticks.length;},clearInterval(){},fetch:(u,o)=>worker.fetch(new Request(u,o),svc.env)};
 vm.runInNewContext(source,ctx);const settle=async()=>{for(let i=0;i<8;i++)await new Promise(r=>setImmediate(r));};await settle();
 const evt=()=>({sender:window.webContents,senderFrame:{url:window.webContents.getURL()}});const act=async(action,extras={})=>{const r=await ipc.get('action')(evt(),{action,...extras});await settle();return r;};const conf=()=>ipc.get('get-config')(evt());
 return {act,conf,nativeCalls,views,events,clip:()=>clipboard,async restartClose(){for(const v of views)await v.webContents.leave();},async poll(){for(let i=0;i<100;i++){for(const fn of ticks)fn();await settle();if(conf().phase!=='connecting')return;await new Promise(r=>setTimeout(r,5));}}};
}
test('Two app shells: first creation, invitation only on guest, same authenticated room, solo, return, restart and explicit logout',async t=>{
 const svc=service(),dirA=temp(t),dirB=temp(t),pa='1'.repeat(32),pb='2'.repeat(32);let a=await desktopHarness(dirA,svc,pa),b=await desktopHarness(dirB,svc,pb);
 assert.equal(a.conf().phase,'signedOut');assert.equal(b.conf().phase,'signedOut');assert.equal((await a.act('create',{origin,pin:'test-pin'})).ok,true);assert.equal(a.conf().phase,'connected');assert.equal((await a.act('copy-invite')).ok,true);const invite=a.clip();
 assert.equal((await b.act('join',{invite})).ok,true);assert.equal(b.conf().phase,'connected');const rid=new URLSearchParams(new URL(invite).hash.slice(1)).get('room'),h=svc.rooms.get(rid);assert.equal(h.room.members().length,2);
 const originalSocket=b.views[0].webContents.sock;const originalMedia=b.views[1].webContents;assert.equal((await b.act('solo')).ok,true);assert.equal(b.conf().phase,'connected');assert.equal(b.conf().mode,'solo');assert.equal(b.views[0].webContents.sock,originalSocket);assert.equal(originalSocket.meta.watchActive,false);assert.equal(h.room.members().length,2);
 assert.equal((await b.act('browse',{url:'https://www.crunchyroll.com/watch/ABC'})).ok,true);assert.equal((await b.act('duo')).ok,true);assert.equal(b.views[1].webContents,originalMedia);assert.equal(b.views[0].webContents.sock,originalSocket);assert.equal(originalSocket.meta.watchActive,true);assert.equal(h.room.members().length,2);
 assert.equal((await b.act('solo')).ok,true);await b.restartClose();b=await desktopHarness(dirB,svc,pb);await b.poll();assert.equal(b.conf().phase,'connected');assert.equal(b.conf().mode,'solo');assert.equal(h.room.members().length,2);assert.equal(new Membership(join(dirB,'site.json')).data.invite,invite);
 assert.equal((await b.act('logout')).ok,true);assert.equal(b.conf().phase,'signedOut');assert.equal(h.room.members().length,1);assert.equal(new Membership(join(dirB,'site.json')).data.signedOut,true);
 b=await desktopHarness(dirB,svc,pb);await b.poll();assert.equal(b.conf().phase,'signedOut');assert.equal(h.room.members().length,1);assert.equal((await b.act('join',{invite})).ok,true);assert.equal(h.room.members().length,2);
});
test('App shell does not save invalid invitation, migrates existing accepted web room without a new code',async t=>{
 const svc=service(),r=await svc.create(),dir=temp(t),p='7'.repeat(32);const wrong=origin+'/#'+new URLSearchParams({room:r.roomId,key:'0'.repeat(48)});
 let a=await desktopHarness(dir,svc,p);await a.act('join',{invite:wrong});assert.equal(a.conf().phase,'signedOut');assert.equal(existsSync(join(dir,'site.json')),false);
 writeFileSync(join(dir,'site.json'),JSON.stringify({origin}));a=await desktopHarness(dir,svc,p,r);await a.poll();assert.equal(a.conf().phase,'connected');assert.equal(new Membership(join(dir,'site.json')).data.invite,origin+'/#'+new URLSearchParams({room:r.roomId,key:r.secret}));
});

test('Native desktop watcher is excluded even if its socket survives a transition to solo',async()=>{
 const svc=service(),r=await svc.create(),h=svc.rooms.get(r.roomId),pa='1'.repeat(32),pb='2'.repeat(32);const a=await svc.open(r.roomId,r.secret,pa),b=await svc.open(r.roomId,r.secret,pb);await svc.open(r.roomId,r.secret,pa,'desktop');await svc.open(r.roomId,r.secret,pb,'desktop');await svc.emit(h,a,{t:'source',source:{type:'external',url:'https://www.crunchyroll.com/watch/ABC'}});assert.ok(h.data.get('room').playback.pending);await svc.emit(h,b,{t:'watch-mode',active:false});assert.equal(h.room.watcherSockets(h.data.get('room').source).size,1);assert.equal(h.data.get('room').playback.pending,false);assert.equal(h.room.members().length,2);
});
test('Actual web client mode hooks preserve authentication and storage while rejecting playback traffic in solo',async()=>{
 const code=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');const dom=new Map(),storage=new Map(),out=[];const get=id=>{if(!dom.has(id))dom.set(id,{style:{},value:'',checked:true,textContent:'',classList:{toggle(){},add(){},remove(){}},addEventListener(){},setAttribute(){},removeAttribute(){},replaceChildren(){},append(){},pause(){},load(){},readyState:0,buffered:{length:0}});return dom.get(id);};const location=new URL(roomAddress(origin,link,'duo'));const window={addEventListener(){}};
 const ctx=vm.createContext({window,location,URL,URLSearchParams,Date,JSON,Math,Number,crypto:globalThis.crypto,localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},history:{replaceState(_a,_b,url){location.href=new URL(url,location.href).href;}},document:{body:get('body'),getElementById:get,createElement:()=>get('tmp'),activeElement:null},WebSocket:class{static OPEN=1;constructor(){this.readyState=1;}send(raw){out.push(JSON.parse(raw));}close(){this.closed=true;}},setInterval:()=>0,clearInterval(){},setTimeout:()=>0,clearTimeout(){},console});
 vm.runInContext(code,ctx);vm.runInContext('rememberRoom(d);d.connected=true;',ctx);const old=storage.get('duosync-last-room');const sock=vm.runInContext('d.ws',ctx);
 await window.__duosyncDesktopSetMode('solo');assert.equal(window.__duosyncDesktopRoomStatus().phase,'connected');assert.equal(storage.get('duosync-last-room'),old);assert.equal(location.searchParams.get('desktopMode'),'solo');assert.ok(out.some(m=>m.t==='watch-mode'&&!m.active));const n=out.length;vm.runInContext("send({t:'intent',action:'play'});send({t:'ready',nonce:'test'});send({t:'report'});send({t:'source'});send({t:'chat',text:'bonjour'});",ctx);assert.deepEqual(out.slice(n).map(m=>m.t),['chat']);
 await window.__duosyncDesktopSetMode('duo');assert.equal(location.searchParams.get('desktopMode'),'duo');assert.ok(out.some(m=>m.t==='watch-mode'&&m.active));assert.equal(vm.runInContext('d.ws',ctx),sock);assert.equal(storage.get('duosync-last-room'),old);window.__duosyncDesktopForget();assert.equal(storage.has('duosync-last-room'),false);assert.equal(sock.closed,true);
});

// v3: actual native main process with simulated native windows, connected to the real room worker.
test('v3.0.2: YouTube invitation reaches home, must be accepted before both native shells join, no stale restart',async t=>{
 const svc=service(),dirA=temp(t),dirB=temp(t),pa='1'.repeat(32),pb='2'.repeat(32);let a=await desktopHarness(dirA,svc,pa),b=await desktopHarness(dirB,svc,pb);
 assert.equal((await a.act('create',{origin,pin:'test-pin'})).ok,true);await a.act('copy-invite');const invite=a.clip();await b.act('join',{invite});assert.equal(a.conf().active,'home');assert.equal(b.conf().active,'home');assert.equal(a.conf().url,'');assert.equal(b.conf().url,'');assert.equal(a.conf().chat,false);assert.equal(b.conf().chat,false);
 const id=new URLSearchParams(new URL(invite).hash.slice(1)).get('room'),h=svc.rooms.get(id),url='https://www.youtube.com/watch?v=dQw4w9WgXcQ';
 await a.poll();await a.act('watch-duo');assert.equal(a.conf().active,'choose');assert.equal((await a.act('open-url',{url})).ok,true);assert.equal(h.data.get('room').source,null);await b.poll();assert.equal(b.conf().active,'home');assert.equal(b.conf().invitation.source.url,url);assert.equal(b.conf().invitation.mine,false);assert.equal(h.room.watcherSockets({type:'youtube'}).size,0);
 await b.act('accept-invite');await a.poll();await b.poll();assert.equal(a.conf().active,'room');assert.equal(b.conf().active,'room');assert.equal(h.data.get('room').source.type,'youtube');assert.equal(h.room.watcherSockets(h.data.get('room').source).size,2);assert.equal(h.data.get('room').playback.pending,true);const nonce=h.data.get('room').playback.nonce;await svc.emit(h,a.views[0].webContents.sock,{t:'ready',nonce});assert.equal(h.data.get('room').playback.playing,false);await svc.emit(h,b.views[0].webContents.sock,{t:'ready',nonce});assert.equal(h.data.get('room').playback.playing,true);
 const first=h.data.get('room').playback.selectionRevision;await b.act('home');assert.equal(b.conf().active,'home');assert.equal(b.conf().url,'');await b.restartClose();b=await desktopHarness(dirB,svc,pb);await b.poll();assert.equal(b.conf().active,'home');assert.equal(b.conf().url,'');assert.equal(h.data.get('room').playback.selectionRevision,first);await b.poll();assert.equal(b.conf().active,'home');
 await a.act('open-url',{url});assert.equal(h.data.get('room').playback.selectionRevision,first);await b.poll();assert.ok(b.conf().invitation);await b.act('accept-invite');await a.poll();await b.poll();assert.notEqual(h.data.get('room').playback.selectionRevision,first);assert.equal(b.conf().active,'room');await b.act('watch-solo');assert.equal(b.conf().active,'video');assert.equal(b.conf().selectedMode,'solo');assert.equal(b.views[1].webContents.getURL(),url);assert.equal(b.conf().remembered,true);assert.equal(h.room.watcherSockets(h.data.get('room').source).size,1);
 await b.act('home');await b.act('settings');assert.equal(b.conf().active,'settings');await b.act('settings-section',{section:'advanced'});assert.equal(b.conf().settingsTab,'advanced');await b.act('settings');assert.equal(b.conf().settingsTab,'');await b.act('settings');assert.equal(b.conf().active,'home');await b.act('chat');assert.equal(b.conf().chat,true);await b.act('chat');assert.equal(b.conf().chat,false);assert.equal(b.conf().remembered,true);
});
test('v3.0.1: solo without partner, bare addresses, presence changes, then independent browse and explicit share',async t=>{
 const svc=service(),dir=temp(t),a=await desktopHarness(dir,svc,'3'.repeat(32));await a.act('create',{origin,pin:'test-pin'});
 assert.equal(a.conf().partner,false);assert.equal((await a.act('watch-solo')).ok,true);assert.equal(a.conf().selectedMode,'solo');
 const h=[...svc.rooms.values()][0];for(const [input,url] of [['youtube.com','https://www.youtube.com/'],['crunchyroll.com','https://www.crunchyroll.com/'],['youtube.com/watch?v=dQw4w9WgXcQ','https://youtube.com/watch?v=dQw4w9WgXcQ']]){assert.equal((await a.act('open-url',{url:input})).ok,true);assert.equal(a.views[1].webContents.getURL(),url);assert.equal(h.data.get('room').source,null);}
 await a.act('home');await a.act('watch-duo');assert.equal(a.conf().selectedMode,'solo');assert.equal(a.conf().active,'choose');await a.act('open-url',{url:'crunchyroll.com'});assert.equal(a.conf().canShare,false);assert.equal(a.conf().remembered,true);
 await a.act('copy-invite');const b=await desktopHarness(temp(t),svc,'4'.repeat(32));await b.act('join',{invite:a.clip()});await a.poll();assert.equal(a.conf().partner,true);assert.equal(a.conf().selectedMode,'solo');assert.equal(h.data.get('room').source,null);
 await a.act('watch-duo');assert.equal(a.conf().selectedMode,'duo');assert.equal(a.conf().canShare,false);assert.equal((await a.act('share-current')).ok,false);assert.equal(h.data.get('room').source,null);
 await a.act('open-url',{url:'crunchyroll.com/fr/watch/ABC/demo'});assert.equal(h.data.get('room').source,null);await b.poll();assert.ok(b.conf().invitation);await b.act('accept-invite');await a.poll();await b.poll();assert.equal(h.data.get('room').source.type,'external');assert.equal(a.conf().mode,'duo');assert.equal(a.conf().canShare,false);assert.equal(a.conf().remembered,true);
 await b.restartClose();await a.poll();assert.equal(a.conf().partner,false);await a.act('watch-solo');assert.equal(a.conf().mode,'solo');assert.equal(a.conf().remembered,true);
});

test('v3.0.2: exact reported flow, invitation while remote browses another platform, decline, reverse invitation, external two ACKs',async t=>{
 const svc=service(),a=await desktopHarness(temp(t),svc,'5'.repeat(32)),b=await desktopHarness(temp(t),svc,'6'.repeat(32));
 await a.act('create',{origin,pin:'test-pin'});await a.act('watch-solo');const ep='https://www.crunchyroll.com/fr/watch/ABC/demo';await a.act('open-url',{url:ep});await a.act('copy-invite');await b.act('join',{invite:a.clip()});await a.poll();await b.act('watch-solo');await b.act('open-url',{url:'youtube.com'});await a.act('watch-duo');await b.poll();assert.equal(b.conf().active,'video');assert.equal(b.conf().url,'https://www.youtube.com/');assert.equal(b.conf().invitation.source.url,ep);assert.equal(b.conf().selectedMode,'solo');
 const h=[...svc.rooms.values()][0];assert.equal(h.data.get('room').source,null);await b.act('decline-invite');await a.poll();await b.poll();assert.equal(h.data.get('room').source,null);assert.equal(a.conf().mode,'solo');assert.equal(b.conf().invitation,null);assert.equal(b.conf().url,'https://www.youtube.com/');
 await a.act('watch-duo');await b.poll();await b.act('accept-invite');await a.poll();await b.poll();assert.equal(a.conf().mode,'duo');assert.equal(b.conf().mode,'duo');assert.equal(a.conf().active,'video');assert.equal(b.conf().active,'video');assert.equal(h.data.get('room').source.url,ep);
 // Native sockets represent the two embedded controllers. Their real decoding is separate.
 const roomId=new URLSearchParams(new URL(a.clip()).hash.slice(1)).get('room'),secret=new URLSearchParams(new URL(a.clip()).hash.slice(1)).get('key');const da=await svc.open(roomId,secret,'5'.repeat(32),'desktop'),db=await svc.open(roomId,secret,'6'.repeat(32),'desktop');const n=h.data.get('room').playback.nonce;assert.ok(n);await svc.emit(h,da,{t:'ready',nonce:n});assert.equal(h.data.get('room').playback.playing,false);await svc.emit(h,db,{t:'ready',nonce:n});assert.equal(h.data.get('room').playback.playing,true);
 await b.act('watch-solo');await b.act('open-url',{url:'youtube.com/watch?v=dQw4w9WgXcQ'});await b.act('watch-duo');await a.poll();assert.equal(a.conf().invitation.mine,false);assert.equal(a.conf().invitation.source.type,'youtube');await a.act('accept-invite');await a.poll();await b.poll();assert.equal(a.conf().active,'room');assert.equal(b.conf().active,'room');assert.equal(h.data.get('room').source.type,'youtube');assert.ok(h.data.get('room').playback.pending);
});

// The production main-process navigation action must recover without disconnecting either peer.
test('v3.0.3: ERR_FAILED on native navigation, recover same profile and accept YouTube invitation',async t=>{
 const svc=service(),a=await desktopHarness(temp(t),svc,'a'.repeat(32)),b=await desktopHarness(temp(t),svc,'b'.repeat(32));
 await a.act('create',{origin,pin:'test-pin'});await a.act('copy-invite');await b.act('join',{invite:a.clip()});await a.poll();
 const wc=a.views[1].webContents,roomSocket=a.views[0].webContents.sock,load=wc.loadURL.bind(wc),attempts=[];let fail=true;
 wc.loadURL=async url=>{attempts.push(url);if(fail){fail=false;throw Object.assign(Error('ERR_FAILED (-2)'),{errno:-2});}return load(url);};
 await a.act('watch-solo');assert.equal((await a.act('open-url',{url:'youtube.com'})).ok,true);await a.poll();
 assert.deepEqual(attempts,['https://www.youtube.com/','about:blank','https://www.youtube.com/']);assert.equal(wc.getURL(),'https://www.youtube.com/');assert.equal(a.views[0].webContents.sock,roomSocket);assert.equal(a.conf().partner,true);
 await b.act('watch-duo');const ep='https://www.youtube.com/watch?v=dQw4w9WgXcQ';await b.act('open-url',{url:ep});await a.poll();assert.equal(a.conf().invitation.source.url,ep);await a.act('accept-invite');await a.poll();await b.poll();assert.equal(a.conf().active,'room');assert.equal(b.conf().active,'room');assert.equal(a.views[0].webContents.sock,roomSocket);
 const h=[...svc.rooms.values()][0];assert.equal(h.room.watcherSockets(h.data.get('room').source).size,2);assert.equal(h.data.get('room').playback.pending,true);
});
