import test from 'node:test';
import assert from 'node:assert/strict';
import {Room,hashSecret} from '../src/worker.js';
const secret='a'.repeat(48);
class S {
 constructor(){this.a={authed:false};this.out=[];}
 serializeAttachment(a){this.a=a;}
 deserializeAttachment(){return this.a;}
 send(t){this.out.push(JSON.parse(t));}
 close(){}
}
function setup(){
 const sockets=[new S(),new S()], store=new Map();
 const ctx={storage:{get:async k=>store.get(k),put:async(k,v)=>store.set(k,v)},getWebSockets:()=>sockets};
 const room=new Room(ctx,{});
 return {sockets,store,room,send:(s,m)=>room.webSocketMessage(s,JSON.stringify(m))};
}
test('relais audio 1.2.2 : les deux participants peuvent échanger des paquets PCM sans TURN, mais jamais vers l’Desktop',async()=>{
 const h=setup();h.store.set('room',{secretHash:await hashSecret(secret),source:null,playback:{position:0,playing:false,pending:false,revision:0}});
 const [a,b]=h.sockets;
 await h.send(a,{t:'auth',secret,kind:'app',peerId:'1'.repeat(32)});
 await h.send(b,{t:'auth',secret,kind:'app',peerId:'2'.repeat(32)});
 await h.send(a,{t:'voice-ready',ready:true}); await h.send(b,{t:'voice-ready',ready:true});
 await h.send(a,{t:'voice-relay',enabled:true});
 const data=Buffer.alloc(3200,1).toString('base64');
 await h.send(a,{t:'voice-pcm',data});
 assert.equal(b.out.filter(x=>x.t==='voice-pcm').length,0,'audio not delivered until both relay participants ready');
 await h.send(b,{t:'voice-relay',enabled:true});
 await h.send(a,{t:'voice-pcm',data});
 const packets=b.out.filter(x=>x.t==='voice-pcm');
 assert.equal(packets.length,1);assert.equal(packets[0].data,data);
 assert.equal(a.out.filter(x=>x.t==='voice-pcm').length,0,'should not echo own packet');
 await h.send(b,{t:'voice-relay',enabled:false});
 await h.send(a,{t:'voice-pcm',data});
 assert.equal(b.out.filter(x=>x.t==='voice-pcm').length,1,'stop relay when recipient opts out');
});
test('serveur : SDP >12ko accepté et destinataire reçoit offre et confirmation',async()=>{
 const h=setup();h.store.set('room',{secretHash:await hashSecret(secret),source:null,playback:{position:0,playing:false,pending:false,revision:0}});
 const [a,b]=h.sockets;
 await h.send(a,{t:'auth',secret,kind:'app',peerId:'1'.repeat(32)});
 await h.send(b,{t:'auth',secret,kind:'app',peerId:'2'.repeat(32)});
 const sdp='v=0\r\n'+'a='.repeat(8000);
 await h.send(a,{t:'signal',to:'2'.repeat(32),signal:{type:'offer',sdp}});
 assert.equal(b.out.findLast(x=>x.t==='signal').signal.sdp,sdp);
 assert.equal(a.out.findLast(x=>x.t==='signal-ack').delivered,true);
});
test('serveur : source-ack confirme la prise en compte effective du lien',async()=>{
 const h=setup();h.store.set('room',{secretHash:await hashSecret(secret),source:null,playback:{position:0,playing:false,pending:false,revision:0}});
 const [a]=h.sockets;
 await h.send(a,{t:'auth',secret,kind:'app',peerId:'1'.repeat(32)});
 await h.send(a,{t:'source',requestId:'check-source',source:{type:'external',url:'https://www.crunchyroll.com/watch/EPISODE123'}});
 const ack=a.out.find(x=>x.t==='source-ack');
 assert.equal(ack?.accepted,true);assert.equal(ack.requestId,'check-source');
});
