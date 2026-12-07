import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {Room,hashSecret,cleanSource,cleanChatText} from '../src/worker.js';
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const index=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
function extract(start,end){const i=app.indexOf(start),j=app.indexOf(end,i);assert.ok(i>=0&&j>i);return app.slice(i,j);}
test('liens directs signés sans Desktop : type explicite conservé par le serveur',()=>{
 const ctx={URL};vm.runInNewContext(extract('function identifySource(',"$('setSource').addEventListener"),ctx);
 const url='https://media.example.org/stream?id=9';const source=ctx.identifySource(url,'hls');
 assert.equal(source.type,'direct');assert.equal(source.format,'hls');assert.equal(cleanSource(source).format,'hls');
 assert.equal(ctx.identifySource(url,'auto').type,'external');
 assert.equal(ctx.identifySource('https://vimeo.com/123456789','auto').type,'vimeo');
 assert.equal(cleanSource({type:'vimeo',url:'https://evil.example/123'}),null);
 assert.equal(cleanSource({type:'vimeo',url:'https://vimeo.com/123'}).type,'vimeo');
 assert.throws(()=>ctx.identifySource('http://media.example.org/stream','hls'),/HTTPS/);
});
test('sélecteur de qualité HLS/DASH : niveaux disponibles, Auto et sélection locale',()=>{
 const callbacks={};const select={value:'',options:[],replaceChildren(){this.options=[]},append(el){this.options.push(el)},addEventListener(n,fn){callbacks[n]=fn}};
 const visible=[];const d={hls:{},dash:{updateSettings(settings){this.settings=settings},setQualityFor(...args){this.chosen=args}}};
 const ctx={d,$:()=>select,show:(id,value)=>visible.push([id,value]),document:{createElement:()=>({})}};
 vm.runInNewContext(extract('function setQualityOptions(','function isEmbed()'),ctx);
 ctx.setQualityOptions([{id:0,label:'360p'},{id:1,label:'1080p'}]);assert.equal(select.options.length,3);assert.equal(select.value,'-1');assert.equal(visible.at(-1)[1],true);
 select.value='1';callbacks.change();assert.equal(d.hls.currentLevel,1);assert.equal(d.dash.chosen[1],1);assert.equal(d.dash.settings.streaming.abr.autoSwitchBitrate.video,false);
 select.value='-1';callbacks.change();assert.equal(d.hls.currentLevel,-1);assert.equal(d.dash.settings.streaming.abr.autoSwitchBitrate.video,true);
});
test('YouTube : commandes natives activées, hôte permanent distinct de l’iframe, événement qualité officiel',()=>{
 assert.match(app,/controls:1,disablekb:1,fs:0/);
 assert.match(app,/new window\.YT\.Player\(mount,/);
 assert.match(app,/onPlaybackQualityChange/);assert.doesNotMatch(app,/\.setPlaybackQuality\(/);
 assert.match(index,/id="qualityHelp"/);
});
test('sélecteur emoji : insertion à la position du curseur, conservation du texte et limite de 800',()=>{
 const ctx={};vm.runInNewContext(extract('function insertEmoji(','function toggleEmojiPicker('),ctx);
 const input={value:'Bonjour !',selectionStart:8,selectionEnd:8,focus(){},setRangeText(text,start,end){this.value=this.value.slice(0,start)+text+this.value.slice(end)}};
 assert.equal(ctx.insertEmoji(input,'❤️'),true);assert.equal(input.value,'Bonjour ❤️!');
 input.value='a'.repeat(799);input.selectionStart=input.selectionEnd=799;assert.equal(ctx.insertEmoji(input,'😂'),false);assert.equal(input.value.length,799);
 assert.equal(cleanChatText('🫶 ❤️ 😂'),'🫶 ❤️ 😂');
 assert.match(index,/id="emojiToggle"/);assert.match(index,/id="emojiPicker"/);
});
class Sock{constructor(){this.a={authed:false};this.out=[];this.readyState=1;}serializeAttachment(a){this.a=a;}deserializeAttachment(){return this.a;}send(t){this.out.push(JSON.parse(t))}close(){this.readyState=3;}}
async function room(){const secret='a'.repeat(48),sockets=[],store=new Map([['room',{secretHash:await hashSecret(secret),source:null,playback:{position:0,playing:false,pending:false,revision:0}}]]);const obj=new Room({storage:{get:async k=>store.get(k),put:async(k,v)=>store.set(k,v)},getWebSockets:()=>sockets},{});const send=(s,m)=>obj.webSocketMessage(s,JSON.stringify(m));const join=async id=>{const s=new Sock();sockets.push(s);await send(s,{t:'auth',secret,kind:'app',peerId:id.repeat(32)});return s};const a=await join('1'),b=await join('2');for(const s of [a,b]){await send(s,{t:'voice-ready',ready:true});await send(s,{t:'voice-relay',enabled:true});}return {a,b,send,obj};}
test('micro arrêté : indicateurs de relais et de parole effacés, pas de faux appel actif',async()=>{const {a,b,send,obj}=await room();await send(a,{t:'speaking',active:true});await send(a,{t:'voice-ready',ready:false});const member=obj.members().find(p=>p.peerId==='1'.repeat(32));assert.equal(member.voiceReady,false);assert.equal(member.voiceRelay,false);assert.equal(member.speaking,false);assert.equal(b.out.findLast(x=>x.t==='roster').peers[0].voiceRelay,false);});
test('mode vocal coordonné : reset des deux relais, réactivation puis transport bidirectionnel',async()=>{const {a,b,send,obj}=await room();await send(a,{t:'voice-reset',relay:true});assert.equal(obj.members().filter(p=>p.voiceRelay).length,0);assert.equal(b.out.findLast(x=>x.t==='voice-reset').relay,true);for(const s of [a,b])await send(s,{t:'voice-relay',enabled:true});const data=Buffer.alloc(3200,1).toString('base64');await send(a,{t:'voice-pcm',data});await send(b,{t:'voice-pcm',data});assert.equal(b.out.findLast(x=>x.t==='voice-pcm').data,data);assert.equal(a.out.findLast(x=>x.t==='voice-pcm').data,data);});
test('watchdog vocal : des annonces inchangées reçoivent ACK sans rediffusion de la présence',async()=>{const {a,b,send}=await room();const n=b.out.filter(x=>x.t==='roster').length;for(let i=0;i<5;i++)await send(a,{t:'voice-ready',ready:true});assert.equal(b.out.filter(x=>x.t==='roster').length,n);assert.equal(a.out.findLast(x=>x.t==='voice-ack').ready,true);});
test('Vimeo : partage sans Desktop et deux clients app attendus avant lecture',async()=>{const {a,b,send,obj}=await room();await send(a,{t:'source',source:{type:'vimeo',url:'https://vimeo.com/123456789'}});const prep=a.out.findLast(x=>x.t==='command'&&x.action==='prepare');assert.ok(prep);assert.equal(b.out.findLast(x=>x.t==='state').source.type,'vimeo');assert.equal(obj.watcherSockets({type:'vimeo'}).size,2);await send(a,{t:'ready',nonce:prep.nonce});assert.equal(a.out.filter(x=>x.t==='command'&&x.action==='playAt').length,0);await send(b,{t:'ready',nonce:prep.nonce});assert.ok(a.out.findLast(x=>x.t==='command'&&x.action==='playAt'));assert.ok(b.out.findLast(x=>x.t==='command'&&x.action==='playAt'));});
