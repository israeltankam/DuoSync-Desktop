import test from 'node:test';
import assert from 'node:assert/strict';
import { Room, hashSecret } from '../src/worker.js';
const secret='b'.repeat(48);
const peerA='1111111111111111', peerB='2222222222222222';
class Socket {
 constructor(){this.attachment={authed:false};this.messages=[];this.closed=false;}
 deserializeAttachment(){return this.attachment;}
 serializeAttachment(x){this.attachment=x;}
 send(s){this.messages.push(JSON.parse(s));}
 close(){this.closed=true;}
}
function harness(){const store=new Map(),ws=[];
 const storage={get:async k=>store.get(k),put:async(k,v)=>store.set(k,v),setAlarm:async t=>storage.alarm=t,deleteAlarm:async()=>storage.alarm=null};
 const room=new Room({storage,getWebSockets:()=>ws.filter(x=>!x.closed)},{});
 const emit=(s,m)=>room.webSocketMessage(s,JSON.stringify(m));
 return {room,store,ws,storage,emit};
}
test('sync: native command completes in under 1s after both clients are ready',async()=>{
 const h=harness(),a=new Socket(),b=new Socket();h.ws.push(a,b);
 h.store.set('room',{secretHash:await hashSecret(secret),source:null,playback:{position:0,playing:false,pending:false,startedAt:0,revision:0}});
 await h.emit(a,{t:'auth',peerId:peerA,kind:'desktop',secret});
 await h.emit(b,{t:'auth',peerId:peerB,kind:'desktop',secret});
 await h.emit(a,{t:'source',source:{type:'external',url:'https://www.crunchyroll.com/watch/EP123'}}).catch(()=>{});
 // For external source selection, the app kind must set the source.
 const c=new Socket();h.ws.push(c);
 await h.emit(c,{t:'auth',peerId:peerA,kind:'app',secret});
 await h.emit(c,{t:'source',source:{type:'external',url:'https://www.crunchyroll.com/watch/EP123'}});
 await h.emit(a,{t:'intent',action:'play'});
 const pending=h.store.get('room').playback;
 assert.ok(pending.pending);
 assert.ok(h.storage.alarm);
 await h.emit(a,{t:'ready',nonce:pending.nonce});
 await h.emit(b,{t:'ready',nonce:pending.nonce});
 const command=b.messages.findLast(m=>m.t==='command'&&m.action==='playAt');
 assert.ok(command);
 assert.ok(command.startAt-Date.now()<=1000,'Reprise > 1 s non voulue');
 assert.equal(h.storage.alarm,null);
 await h.emit(b,{t:'intent',action:'pause'});
 assert.ok(a.messages.some(m=>m.t==='command'&&m.action==='pause'));
});
test('sync: a missing ready confirmation does not block forever',async()=>{
 const h=harness(),a=new Socket(),b=new Socket();h.ws.push(a,b);
 h.store.set('room',{secretHash:await hashSecret(secret),source:null,playback:{position:0,playing:false,pending:false,startedAt:0,revision:0}});
 await h.emit(a,{t:'auth',peerId:peerA,kind:'app',secret});
 await h.emit(b,{t:'auth',peerId:peerB,kind:'app',secret});
 await h.emit(a,{t:'source',source:{type:'direct',url:'https://example.net/test.mp4'}});
 await h.emit(a,{t:'intent',action:'play'});
 assert.ok(h.store.get('room').playback.pending);
 await h.room.alarm();
 assert.equal(h.store.get('room').playback.pending,false);
 assert.ok(a.messages.some(m=>m.t==='notice' && m.message.includes('45 secondes')));
});
