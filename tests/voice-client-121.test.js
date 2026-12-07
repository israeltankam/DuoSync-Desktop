import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
const script=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const room='a'.repeat(24),secret='b'.repeat(48);
const peers=[],messages=[];
function elem(){const handlers={};return {style:{},handlers,value:'',checked:true,textContent:'',innerHTML:'',
  classList:{toggle(){},add(){},remove(){}},addEventListener:(type,fn)=>handlers[type]=fn,
  append(){},replaceChildren(){},setAttribute(){},removeAttribute(){},load(){},pause(){},
  get paused(){return true;},get readyState(){return 0;},get buffered(){return {length:0}},
};}
function makeClient(id){
  const dom=new Map();const get=id=>{if(!dom.has(id))dom.set(id,elem());return dom.get(id);};
  const wsList=[];
  class WS {static OPEN=1;
    constructor(){this.readyState=0;wsList.push(this);}
    send(payload){const m=JSON.parse(payload);messages.push({id,type:m.t,...m});
      if(m.t==='auth'){this.peerId=m.peerId;this.kind=m.kind;this.voiceReady=false;peers.push(this);
        this.receive({t:'welcome',source:null,playback:{position:0,playing:false,pending:false},peers:roster(),serverNow:Date.now()});broadcastRoster();}
      if(m.t==='voice-ready'){this.voiceReady=m.ready;this.receive({t:'voice-ack',ready:m.ready});broadcastRoster();}
      if(m.t==='signal'){const other=peers.find(p=>p.peerId===m.to);other?.receive({t:'signal',from:this.peerId,signal:m.signal});}
      if(m.t==='ping')this.receive({t:'pong',sent:m.sent,serverNow:Date.now(),peers:roster()});
    }
    receive(m){this.onmessage?.({data:JSON.stringify(m)});}close(){this.readyState=3;this.onclose?.();}
  }
  class FakePeerConnection {constructor(config){this.connectionState='new';this.remoteDescription=null;this.localDescription=null;this.iceConnectionState='new';}
    addTrack(){} async createOffer(){return {type:'offer',sdp:'fake-offer'}}
    async createAnswer(){return {type:'answer',sdp:'fake-answer'}}
    async setLocalDescription(v){this.localDescription=v;}
    async setRemoteDescription(v){this.remoteDescription=v;}
    async addIceCandidate(){} close(){this.connectionState='closed';}
  }
  const ctx={URL,URLSearchParams,Date,Math,Number,JSON,crypto:webcrypto,
   navigator:{mediaDevices:{getUserMedia:async()=>({getTracks:()=>[{stop(){}}],getAudioTracks:()=>[{stop(){}}]})}},
   localStorage:{getItem:k=>k==='duosync-peer-id'?id:null,setItem(){}},
   location:{hash:'#room='+room+'&key='+secret,origin:'https://example.com',protocol:'https:',host:'example.com',pathname:'/',search:''},
   history:{replaceState(){}},
   window:{addEventListener(){},YT:null},
   document:{getElementById:get,createElement:()=>elem(),activeElement:null},
   WebSocket:WS,RTCPeerConnection:FakePeerConnection,
   AudioContext:class{
     constructor(){this.currentTime=0;}
     createMediaStreamSource(){return {connect(){}}}
     createBiquadFilter(){return {type:'',frequency:{value:0},connect(){}}}
     createDynamicsCompressor(){return {threshold:{value:0},knee:{value:0},ratio:{value:0},attack:{value:0},release:{value:0},connect(){}}}
     createGain(){return {gain:{value:0,setTargetAtTime(){}},connect(){}}}
     createMediaStreamDestination(){return {stream:{getAudioTracks:()=>[{}],getTracks:()=>[{}]}}}
     createAnalyser(){return {fftSize:1024,smoothingTimeConstant:0.45,getFloatTimeDomainData(){},connect(){}}}
     async resume(){}async close(){}
   },
   fetch:async()=>({ok:true,json:async()=>({iceServers:[{urls:'stun:example.com:3478'}],turnConfigured:false})}),
   setTimeout,clearTimeout,setInterval:()=>0,clearInterval(){},console,
  };
  vm.runInNewContext(script,ctx);
  const sock=wsList[0];sock.readyState=1;sock.onopen();
  return {get,sock,async activate(){await get('micButton').handlers.click();}};
}
function roster(){return peers.map(s=>({peerId:s.peerId,app:true,Desktop:false,voiceReady:s.voiceReady}));}
function broadcastRoster(){for(const s of peers)s.receive({t:'roster',peers:roster()});}
const delay=()=>new Promise(resolve=>setTimeout(resolve,40));
test('navigateur: les deux micros confirmés déclenchent offre et réponse, pas une attente infinie',async()=>{
  peers.length=0;messages.length=0;
  const a=makeClient('1'.repeat(32)),b=makeClient('2'.repeat(32));
  await a.activate();await b.activate();await delay();
  assert.ok(messages.some(m=>m.type==='signal'&&m.signal?.type==='offer'),'offer not sent');
  assert.ok(messages.some(m=>m.type==='signal'&&m.signal?.type==='answer'),'answer not sent');
  assert.match(a.get('voiceDetails').textContent,/Micros signalés : 2\/2/);
  assert.match(b.get('voiceDetails').textContent,/Micros signalés : 2\/2/);
  assert.doesNotMatch(a.get('voiceStatus').textContent,/En attente de l’autre microphone/);
});
