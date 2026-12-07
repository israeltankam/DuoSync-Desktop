import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const worklet=readFileSync(new URL('../public/voice-worklet.js',import.meta.url),'utf8');
const exported={};
vm.runInNewContext(app.slice(0,app.indexOf('/* DuoSync client:'))+ '; globalThis.api={createSpeechDetector,duckingVolume};',exported);
const {createSpeechDetector,duckingVolume}=exported.api;

test('atténuation vidéo : parle = baisse, silence = normal, désactivation = normal, niveau limité au volume normal',()=>{
  assert.equal(duckingVolume(.75,.25,true,true),.25);
  assert.equal(duckingVolume(.75,.25,true,false),.75);
  assert.equal(duckingVolume(.75,.25,false,true),.75);
  assert.equal(duckingVolume(.15,.25,true,true),.15);
});
test('détection adaptative : silence, voix, maintien et retour au silence',()=>{
  const detector=createSpeechDetector();let result;
  for(let i=0;i<30;i++)result=detector.update(.001,i*70);
  assert.equal(result.speaking,false,'pas de fausse parole avec faible bruit');
  for(let i=30;i<37;i++)result=detector.update(.038,i*70);
  assert.equal(result.speaking,true,'parole détectée même avec micro peu fort');
  for(let i=37;i<47;i++)result=detector.update(.001,i*70);
  assert.equal(result.speaking,true,'pauses entre les mots ne font pas pomper le volume');
  for(let i=47;i<68;i++)result=detector.update(.001,i*70);
  assert.equal(result.speaking,false,'le volume revient après une phrase');
});
function encodeAudio(sampleRate, signal){
  const packets=[];let Class;
  class Processor{constructor(){this.port={postMessage:(payload,transfer)=>{assert.equal(transfer[0],payload);packets.push(payload);}};}}
  vm.runInNewContext(worklet,{AudioWorkletProcessor:Processor,sampleRate,Int16Array,Math,
    registerProcessor:(name,klass)=>{assert.equal(name,'duosync-pcm');Class=klass;}});
  const encoder=new Class();
  for(let offset=0;offset<signal.length;offset+=128)encoder.process([[signal.slice(offset,offset+128)]],[],{});
  return packets;
}
test('relais audio : silence ne génère aucun paquet (suppression du grésillement au repos)',()=>{
  assert.equal(encodeAudio(48000,new Float32Array(48000)).length,0);
});
test('relais audio : signal vocal conserve la hauteur et l’amplitude à 44,1 kHz et 48 kHz',()=>{
  for(const rate of [44100,48000]){
    const audio=Float32Array.from({length:rate/10},(_,i)=>.3*Math.sin(i*2*Math.PI*200/rate));
    const packets=encodeAudio(rate,audio);
    assert.equal(packets.length,1);
    assert.equal(packets[0].byteLength,3200);
    const values=new Int16Array(packets[0]);
    const peak=Math.max(...values.map(Math.abs));
    assert.ok(peak>9000&&peak<11000,'audio non saturé');
  }
});
test('plein écran : commande locale sur carte lecteur, sortie et blocage explicite des sources externes',async()=>{
  const start=app.indexOf('// Fullscreen is an individual display preference');
  const end=app.indexOf("$('volume').addEventListener",start);
  assert.ok(start>0&&end>start,'code plein écran effectivement présent');
  const callbacks={};const document={fullscreenElement:null,addEventListener(name,callback){callbacks[name]=callback;},async exitFullscreen(){this.fullscreenElement=null;}};
  const button={textContent:'',setAttribute(){},addEventListener(name,fn){this[name]=fn;}};
  const player={async requestFullscreen(){document.fullscreenElement=this;}};
  const room={classList:{contains:()=>false}};
  const d={playerMode:'direct'};
  const notices=[];
  const env={document,d,notice:msg=>notices.push(msg),$:(key)=>({btnFullscreen:button,videoCard:player,room})[key]};
  vm.runInNewContext(app.slice(start,end),env);
  await button.click();assert.equal(document.fullscreenElement,player);
  await button.click();assert.equal(document.fullscreenElement,null);
  d.playerMode='external';await button.click();assert.equal(document.fullscreenElement,null);
  assert.match(notices.at(-1),/Crunchyroll/);
});
