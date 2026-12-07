import test from 'node:test';
import assert from 'node:assert/strict';
import {Room,hashSecret} from '../src/worker.js';
const secret='a'.repeat(48);
class S {constructor(){this.a={authed:false};this.out=[];}serializeAttachment(a){this.a=a;}deserializeAttachment(){return this.a;}send(t){this.out.push(JSON.parse(t));}close(){}}
test('voice: signalling and microphone readiness are delivered to peer',async()=>{
 const store=new Map([['room',{secretHash:await hashSecret(secret),source:null,playback:{position:0,playing:false,pending:false,startedAt:0,revision:0}}]]);
 const a=new S(),b=new S();const ctx={storage:{get:async k=>store.get(k),put:async(k,v)=>store.set(k,v)},getWebSockets:()=>[a,b]};const room=new Room(ctx,{});
 const send=(socket,m)=>room.webSocketMessage(socket,JSON.stringify(m));
 await send(a,{t:'auth',secret,kind:'app',name:'A',peerId:'1'.repeat(16)});
 await send(b,{t:'auth',secret,kind:'app',name:'B',peerId:'2'.repeat(16)});
 await send(a,{t:'voice-ready',ready:true});await send(b,{t:'voice-ready',ready:true});
 assert.equal(a.out.findLast(x=>x.t==='roster').peers.filter(p=>p.voiceReady).length,2);
 await send(a,{t:'signal',to:'2'.repeat(16),signal:{type:'offer',sdp:'fake-but-valid-structure'}});
 assert.equal(b.out.findLast(x=>x.t==='signal').signal.type,'offer');
 await send(b,{t:'signal',to:'1'.repeat(16),signal:{type:'answer',sdp:'fake-but-valid-structure'}});
 assert.equal(a.out.findLast(x=>x.t==='signal').signal.type,'answer');
});
