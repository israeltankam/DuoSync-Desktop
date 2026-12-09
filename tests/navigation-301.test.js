import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
function client(){
 const elements=new Map(),sent=[],loads=[],views=[],browse=[],controls=[];const $=id=>{if(!elements.has(id))elements.set(id,{textContent:'',value:id==='sourceFormat'?'auto':'',focus(){},replaceChildren(){},append(){},setAttribute(){}});return elements.get(id);};
 const d={source:{type:'youtube',url:'https://www.youtube.com/watch?v=dQw4w9WgXcQ'},playback:{playing:false,selectionRevision:1},connected:true,peers:[]};let other=null;
 const ctx=vm.createContext({d,URL,$,webUI:true,webIdle:true,webSeen:true,document:{activeElement:null,createTextNode:s=>s,createElement:()=>({})},location:{origin:'https://duosync.example'},show(){},notice(){},send:m=>sent.push(m),webSetView:v=>views.push(v),webRefresh(){},loadSource:s=>{loads.push(s);return Promise.resolve();},voicePeerSummary:()=>({other}),renderPreparation(){},playLocal:()=>controls.push('play'),pauseLocal:()=>controls.push('pause'),seekLocal:p=>controls.push(p)});
 for(const [a,b] of [['function identifySource(',"$('setSource').addEventListener"],['function youtubeId(','async function loadScript'],['function webAddress(','function webSetView('],['function applyState(','function renderPreparation('],['function videoIntent(',"$('enablePlayback').addEventListener"]]) vm.runInContext(app.slice(app.indexOf(a),app.indexOf(b)),ctx);
 ctx.webBrowseLink=u=>browse.push(u.href);ctx.requestWatch=async source=>sent.push({t:'watch-invite',source});
 return {ctx,d,sent,loads,views,browse,controls,setPartner:v=>other=v};
}
test('web navigation: normalises public site domains, rejects invalid/credentialed/unsafe addresses and never publishes provider homepages',async()=>{
 const c=client();assert.equal(c.ctx.webAddress('youtube.com').href,'https://youtube.com/');assert.equal(c.ctx.webAddress('crunchyroll.com').href,'https://crunchyroll.com/');for(const url of ['','not a url','javascript:alert(1)','http://youtube.com','https://user:pw@example.com','localhost','https://127.0.0.1'])assert.throws(()=>c.ctx.webAddress(url));
 c.setPartner({peerId:'b'});for(const url of ['youtube.com','crunchyroll.com','vimeo.com','crunchyroll.com/fr/series/ABC','youtube.com/results?search_query=test'])await c.ctx.webOpenAddress(url);assert.equal(c.browse.length,5);assert.equal(c.sent.length,0);assert.equal(c.loads.length,0);
});
test('web solo: no partner required; playback controls are local, incoming shared selection never replaces local video',async()=>{
 const c=client();c.ctx.webChoose(false);assert.equal(c.d.webSolo,true);assert.equal(c.sent[0].t,'watch-mode');assert.equal(c.sent[0].active,false);
 await c.ctx.webOpenAddress('youtube.com/watch?v=dQw4w9WgXcQ');assert.equal(c.d.source.type,'youtube');assert.equal(c.views.at(-1),'player');assert.equal(c.sent.length,1);
 c.ctx.videoIntent('play');c.ctx.videoIntent('seek',25);c.ctx.videoIntent('pause');assert.deepEqual(c.controls,['play',25,'pause']);assert.equal(c.sent.length,1);
 const otherSource={type:'youtube',url:'https://www.youtube.com/watch?v=abcdefghijk'};c.setPartner({peerId:'b'});c.ctx.applyState({source:otherSource,playback:{selectionRevision:2,playing:true}});assert.notEqual(c.d.source.url,otherSource.url);assert.equal(c.d.webRoomState.source.url,otherSource.url);assert.equal(c.loads.at(-1).url,'https://youtube.com/watch?v=dQw4w9WgXcQ');
 c.ctx.webLeaveSolo();assert.equal(c.d.webSolo,false);assert.equal(c.d.source.url,otherSource.url);assert.equal(c.sent.at(-1).active,true);assert.equal(c.loads.at(-1),null);
 await c.ctx.webOpenAddress('youtube.com/watch?v=dQw4w9WgXcQ');assert.equal(c.sent.at(-1).t,'watch-invite');assert.equal(c.sent.at(-1).source.type,'youtube');
});
test('web: solo and partner indicator are first-class controls, no new controls inside legacy desktop room',()=>{
 assert.match(html,/id="webSolo"[^>]*>▷ Regarder seul/);assert.match(html,/id="webPartner" role="status"/);assert.match(html,/class="web-only web-actions"/);assert.match(app,/d\.connected\?\(other\?'🟢 Partenaire connecté\(e\)'/);assert.match(app,/if\(webUI&&d\.webSolo\)\{d\.webRoomState=/);assert.match(app,/if\(\(d\.desktopSolo\|\|d\.webSolo\)&&/);
});

test('web solo transport: playback and readiness suppressed, voice and chat unaffected',()=>{
 const sent=[],d={webSolo:true,ws:{readyState:1,send:raw=>sent.push(JSON.parse(raw))}};const ctx=vm.createContext({d,WebSocket:{OPEN:1}});vm.runInContext(app.slice(app.indexOf('function send(msg)'),app.indexOf('function syncClock')),ctx);for(const t of ['source','intent','ready','report','voice-ready','chat','watch-mode','ping'])ctx.send({t});assert.deepEqual(sent.map(x=>x.t),['voice-ready','chat','watch-mode','ping']);d.webSolo=false;ctx.send({t:'source'});assert.equal(sent.at(-1).t,'source');
});
