import test from 'node:test';
import assert from 'node:assert/strict';
import { Room, hashSecret } from '../src/worker.js';
class FakeSocket {
  constructor(){this.attachment={authed:false};this.messages=[];this.closed=false;}
  serializeAttachment(obj){this.attachment=obj;}
  deserializeAttachment(){return this.attachment;}
  send(msg){this.messages.push(JSON.parse(msg));}
  close(){this.closed=true;}
}
function makeRoom(){
  const records=new Map(),sockets=[];
  const ctx={storage:{get:async k=>records.get(k),put:async(k,v)=>records.set(k,v)},getWebSockets:()=>sockets.filter(s=>!s.closed)};
  return {room:new Room(ctx,{}),records,sockets};
}
const secret='a'.repeat(48);
const p1='123456789012aaaa',p2='123456789012bbbb',p3='123456789012cccc';
const auth=(peerId)=>({t:'auth',secret,peerId,kind:'app',name:peerId});
const emit=(room,socket,msg)=>room.webSocketMessage(socket,JSON.stringify(msg));
test('room: accès privé + limite deux personnes',async()=>{
  const {room,records,sockets}=makeRoom();
  records.set('room',{secretHash:await hashSecret(secret),source:null,playback:{position:0,playing:false,pending:false,startedAt:0,revision:0}});
  const a=new FakeSocket(),b=new FakeSocket(),c=new FakeSocket();sockets.push(a,b,c);
  await emit(room,a,auth(p1));await emit(room,b,auth(p2));
  assert.equal(room.members().length,2);
  await emit(room,c,auth(p3));assert.equal(c.closed,true);
  assert.equal(c.messages.at(-1).t,'error');
});
test('room: deux confirmations avant lecture et pause commune si buffering',async()=>{
  const {room,records,sockets}=makeRoom();
  records.set('room',{secretHash:await hashSecret(secret),source:null,playback:{position:0,playing:false,pending:false,startedAt:0,revision:0}});
  const a=new FakeSocket(),b=new FakeSocket();sockets.push(a,b);
  await emit(room,a,auth(p1));await emit(room,b,auth(p2));
  await emit(room,a,{t:'source',source:{type:'direct',url:'https://example.org/demo.mp4'}});
  await emit(room,a,{t:'intent',action:'play'});
  let state=records.get('room');assert.equal(state.playback.pending,true);
  const nonce=state.playback.nonce;
  await emit(room,a,{t:'ready',nonce});assert.equal(records.get('room').playback.playing,false);
  await emit(room,b,{t:'ready',nonce});assert.equal(records.get('room').playback.playing,true);
  assert.ok(a.messages.some(m=>m.t==='command'&&m.action==='playAt'));
  state=records.get('room');state.playback.startedAt=Date.now()-1000;records.set('room',state);
  await emit(room,b,{t:'report',position:1,bufferedAhead:0,stalled:true,ready:false});
  assert.equal(records.get('room').playback.playing,false);
  assert.ok(a.messages.some(m=>m.t==='command'&&m.action==='pause'&&m.reason==='buffering'));
});
