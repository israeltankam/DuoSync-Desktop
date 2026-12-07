import test from 'node:test';
import assert from 'node:assert/strict';
import { Room,hashSecret } from '../src/worker.js';
class Socket { constructor(){this.a={authed:false};this.out=[];}serializeAttachment(v){this.a=v;}deserializeAttachment(){return this.a;}send(s){this.out.push(JSON.parse(s));}close(){} }
const id1='1'.repeat(32),id2='2'.repeat(32), secret='a'.repeat(48);
test('voix: confirmation des micros, Desktop non comptée comme micro, état régulièrement renvoyé',async()=>{
 const storage=new Map([['room',{secretHash:await hashSecret(secret),source:null,playback:{position:0,playing:false,pending:false,revision:0}}]]);
 const a=new Socket(),b=new Socket(),ext=new Socket();
 const room=new Room({storage:{get:async k=>storage.get(k),put:async(k,v)=>storage.set(k,v)},getWebSockets:()=>[a,b,ext]},{});
 const emit=(sock,msg)=>room.webSocketMessage(sock,JSON.stringify(msg));
 await emit(a,{t:'auth',secret,kind:'app',peerId:id1});
 await emit(b,{t:'auth',secret,kind:'app',peerId:id2});
 await emit(ext,{t:'auth',secret,kind:'desktop',peerId:id1});
 await emit(a,{t:'voice-ready',ready:true});await emit(b,{t:'voice-ready',ready:true});
 assert.equal(a.out.findLast(m=>m.t==='voice-ack').ready,true);
 assert.equal(b.out.findLast(m=>m.t==='voice-ack').ready,true);
 assert.equal(a.out.findLast(m=>m.t==='roster').peers.filter(x=>x.voiceReady).length,2);
 assert.equal(a.out.findLast(m=>m.t==='roster').peers.length,2);
 await emit(a,{t:'ping',sent:12});
 assert.equal(a.out.at(-1).peers.filter(x=>x.voiceReady).length,2);
 await emit(a,{t:'voice-reset'});
 assert.equal(b.out.at(-1).t,'voice-reset');assert.equal(b.out.at(-1).from,id1);
});
