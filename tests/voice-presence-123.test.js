import test from 'node:test';
import assert from 'node:assert/strict';
import { Room, hashSecret } from '../src/worker.js';
const secret='a'.repeat(48), A='1'.repeat(32), B='2'.repeat(32);
class Sock {
  constructor(){this.a={authed:false};this.out=[];this.readyState=1;this.closed=null;}
  serializeAttachment(a){this.a=a;}
  deserializeAttachment(){return this.a;}
  send(t){this.out.push(JSON.parse(t));}
  close(code,reason){this.closed={code,reason};this.readyState=3;}
}
async function make(){
 const sockets=[];
 const stored=new Map([['room',{secretHash:await hashSecret(secret),source:null,playback:{position:0,playing:false,pending:false,revision:0}}]]);
 const room=new Room({storage:{get:async k=>stored.get(k),put:async(k,v)=>stored.set(k,v)},getWebSockets:()=>sockets},{});
 const send=(s,o)=>room.webSocketMessage(s,JSON.stringify(o));
 const add=async peerId=>{const s=new Sock();sockets.push(s);await send(s,{t:'auth',secret,peerId,kind:'app'});return s;};
 return {sockets,room,send,add};
}
test('fermeture: présence 2/2 devient 1/2 sans socket fantôme (même si getWebSockets retourne encore la socket)',async()=>{
 const {room,send,add}=await make();const a=await add(A),b=await add(B);
 await send(a,{t:'voice-ready',ready:true});await send(b,{t:'voice-ready',ready:true});
 assert.equal(room.members().length,2);
 // Simulate the close callback while the runtime may still expose the socket.
 await room.webSocketClose(b);
 assert.equal(room.members().length,1);
 assert.equal(room.members()[0].peerId,A);
 assert.equal(a.out.findLast(x=>x.t==='roster').peers.length,1);
 assert.equal(b.closed.code,1000);
});
test('socket en fermeture ne compte pas comme deuxième personne',async()=>{
 const {room,add}=await make();await add(A);const b=await add(B);
 b.readyState=2;
 assert.equal(room.members().length,1);
});
test('reconnexion du même navigateur remplace l ancienne socket, sans livrer offre WebRTC à l ancienne page',async()=>{
 const {room,send,add}=await make();const old=await add(A),b=await add(B);
 const fresh=await add(A);
 assert.equal(old.closed?.code,4009);
 assert.equal(room.members().length,2);
 await send(b,{t:'signal',to:A,signal:{type:'offer',sdp:'v=0\n'}});
 assert.equal(fresh.out.findLast(x=>x.t==='signal').signal.type,'offer');
 assert.equal(old.out.filter(x=>x.t==='signal').length,0);
 // An obsolete closing connection must not remove the new one from the roster.
 await room.webSocketClose(old);
 assert.equal(room.members().length,2);
});
test('Desktop et onglet web d un même utilisateur restent deux sockets autorisées',async()=>{
 const {room,send,add,sockets}=await make(); const a=await add(A);await add(B);
 const ext=new Sock();sockets.push(ext);
 await send(ext,{t:'auth',secret,peerId:A,kind:'desktop'});
 assert.equal(room.members().length,2);
 assert.equal(room.members().find(p=>p.peerId===A).app,true);
 assert.equal(room.members().find(p=>p.peerId===A).desktop,true);
 assert.equal(a.closed,null);
});
