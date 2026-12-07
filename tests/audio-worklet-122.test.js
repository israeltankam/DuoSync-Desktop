import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const script=readFileSync(new URL('../public/voice-worklet.js',import.meta.url),'utf8');
test('AudioWorklet : 0,1 s de parole @48 kHz devient un paquet PCM mono @16 kHz',()=>{
 let Klass,packet;
 class Base {constructor(){this.port={postMessage:(data,transfer)=>{packet=data;assert.equal(transfer[0],data);}};}}
 const context={AudioWorkletProcessor:Base,sampleRate:48000,Int16Array,Math,
   registerProcessor:(name,c)=>{assert.equal(name,'duosync-pcm');Klass=c;}};
 vm.runInNewContext(script,context);
 const p=new Klass();const audio=new Float32Array(4800).fill(0.3);
 for(let i=0;i<audio.length;i+=128)p.process([[audio.slice(i,i+128)]],[],{});
 assert.equal(packet.byteLength,3200);
 const values=new Int16Array(packet);
 assert.ok(values.every(x=>x>9000&&x<10500));
});
