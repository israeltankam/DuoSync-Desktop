import test from 'node:test';
import assert from 'node:assert/strict';
import {Room,hashSecret} from '../src/worker.js';
const secret='f'.repeat(48);
class Sock {constructor(){this.a={authed:false};this.messages=[];}deserializeAttachment(){return this.a;}serializeAttachment(a){this.a=a;}send(s){this.messages.push(JSON.parse(s));}close(){this.closed=true;}}
function setup(){const m=new Map(),clients=[];const storage={get:async k=>m.get(k),put:async(k,v)=>m.set(k,v),setAlarm:async t=>storage.alarm=t,deleteAlarm:async()=>{storage.alarm=null;}};
 const room=new Room({storage,getWebSockets:()=>clients.filter(s=>!s.closed)},{});
 const emit=(s,o)=>room.webSocketMessage(s,JSON.stringify(o));
 const init=async()=>m.set('room',{secretHash:await hashSecret(secret),source:null,playback:{position:0,playing:false,pending:false,startedAt:0,revision:0}});
 const join=async(id,kind)=>{const s=new Sock();clients.push(s);await emit(s,{t:'auth',kind,secret,peerId:id});return s;};
 return {room,m,clients,storage,emit,init,join};}
const ida='aaaaaaaaaaaaaaaa',idb='bbbbbbbbbbbbbbbb';
test('Partager une URL Crunchyroll depuis une Desktop déclenche une préparation sans clic Play ni saisie sur le second appareil',async()=>{
 const h=setup();await h.init();const a=await h.join(ida,'desktop'),b=await h.join(idb,'desktop');
 await h.emit(a,{t:'source',source:{type:'external',url:'https://www.crunchyroll.com/watch/EXAMPLE/anime'}});
 const p=h.m.get('room').playback;
 assert.equal(p.pending,true);assert.equal(p.playing,false);assert.ok(p.nonce);
 assert.ok(b.messages.some(x=>x.t==='state'&&x.source?.url.includes('/watch/EXAMPLE')));
 assert.ok(b.messages.some(x=>x.t==='command'&&x.action==='prepare'&&x.nonce===p.nonce));
 await h.emit(a,{t:'ready',nonce:p.nonce});await h.emit(b,{t:'ready',nonce:p.nonce});
 assert.ok(b.messages.some(x=>x.t==='command'&&x.action==='playAt'));
});
test('Le partage attend automatiquement la connexion tardive du deuxième lecteur intégré',async()=>{
 const h=setup();await h.init();const a=await h.join(ida,'app');
 await h.emit(a,{t:'source',source:{type:'direct',url:'https://cdn.example.org/episode.mp4'}});
 assert.equal(h.m.get('room').playback.autostart,true);assert.equal(h.m.get('room').playback.pending,false);
 const b=await h.join(idb,'app');assert.equal(h.m.get('room').playback.pending,true);
 assert.ok(b.messages.some(x=>x.t==='command'&&x.action==='prepare'));
});
test('Une pause annule le lancement automatique alors que l’autre appareil est absent',async()=>{
 const h=setup();await h.init();const a=await h.join(ida,'app');
 await h.emit(a,{t:'source',source:{type:'direct',url:'https://cdn.example.org/episode.mp4'}});
 await h.emit(a,{t:'intent',action:'pause'});
 assert.equal(h.m.get('room').playback.autostart,false);
 const b=await h.join(idb,'app');assert.equal(h.m.get('room').playback.pending,false);
 assert.ok(!b.messages.some(x=>x.t==='command'&&x.action==='prepare'));
});
