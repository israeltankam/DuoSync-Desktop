import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
const css=readFileSync(new URL('../public/web-ui.css',import.meta.url),'utf8');
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const desktop=readFileSync(new URL('../public/desktop.html',import.meta.url),'utf8');
test('web3: single IDs, browser-only components, downloads page and separate versioned stylesheet',()=>{
 const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
 assert.equal(new Set(ids).size,ids.length);
 for(const id of ['sourceUrl','setSource','copyInvite','micButton','chatToggle','webLounge','webChooser','webSettingsPanel','webLogout','developerMode','developerJson','copyDiagnostics','testMic','streamQuality'])assert.equal(ids.filter(i=>i===id).length,1,id);
 assert.match(html,/data-web-provider="Autre"/);assert.match(html,/web-ui\.css\?v=3\.0\.2-web4/);
 assert.match(desktop,/class="web-download"/);assert.match(css,/\.web-only\{display:none!important\}/);
 assert.match(app,/const webUI=!desktopShell&&document\.body\?\.dataset\?\.webUi==='3'/);
 assert.match(app,/if\(webUI\)initWebUI\(\)/);assert.match(css,/\.web-settings \.desktop-developer:has\(#developerMode:checked\) #developerContent\{display:block\}/);
});
test('web3: prior episode does not load on welcome; new selection opens once and does not erase typed address',async()=>{
 const elements=new Map();const $=id=>{if(!elements.has(id))elements.set(id,{value:'',textContent:''});return elements.get(id);};
 const loaded=[],views=[];const document={activeElement:null};
 const ctx={d:{source:null,playback:{},desktopSolo:false},webUI:true,webIdle:true,webSeen:false,$,document,URL,show(){},webSetView(v){views.push(v)},webRefresh(){},loadSource(s){loaded.push(s);return Promise.resolve()},notice(){},renderPreparation(){}};
 vm.createContext(ctx);vm.runInContext(app.slice(app.indexOf('function applyState('),app.indexOf('function renderPreparation(')),ctx);
 const source={type:'youtube',url:'https://www.youtube.com/watch?v=dQw4w9WgXc'};
 const state={source,playback:{selectionRevision:1,playing:false,pending:false}};
 ctx.applyState(state);assert.equal(loaded.length,0);assert.equal($('sourceUrl').value,'');assert.equal(ctx.webIdle,true);
 ctx.applyState({...state,playback:{...state.playback,selectionRevision:2}});assert.equal(loaded.length,1);assert.deepEqual(views,['player']);assert.equal(ctx.webIdle,false);
 $('sourceUrl').value='https://example.org/new';document.activeElement=$('sourceUrl');
 ctx.applyState({...state,playback:{...state.playback,selectionRevision:2}});assert.equal(loaded.length,1);assert.equal($('sourceUrl').value,'https://example.org/new');
 ctx.applyState({...state,playback:{...state.playback,selectionRevision:3}});assert.equal(loaded.length,2);assert.equal($('sourceUrl').value,'https://example.org/new');
});
test('web3: browser idle does not execute room playback commands or send readiness reports',async()=>{
 const ctx={webIdle:true,d:{desktopSolo:false,connected:true,source:{type:'youtube'},sourceLoadPromise:Promise.resolve()},send(){throw Error('idle player must not transmit')},pauseLocal(){throw Error('idle player must not execute')},seekLocal(){throw Error('idle player must not execute')}};
 vm.createContext(ctx);vm.runInContext(app.slice(app.indexOf('async function onCommand('),app.indexOf("$('btnPlay').addEventListener")),ctx);
 await ctx.onCommand({action:'prepare',position:0,nonce:'n'});ctx.sendReport(true);
});
test('web3: Desktop view remains on original applyState path',()=>{
 const elements=new Map(),loaded=[];const $=id=>{if(!elements.has(id))elements.set(id,{value:'',textContent:''});return elements.get(id);};
 const ctx={d:{source:null,playback:{},desktopSolo:false},webUI:false,webIdle:false,$,URL,show(){},loadSource(s){loaded.push(s);return Promise.resolve()},notice(){},renderPreparation(){}};
 vm.createContext(ctx);vm.runInContext(app.slice(app.indexOf('function applyState('),app.indexOf('function renderPreparation(')),ctx);
 const source={type:'youtube',url:'https://www.youtube.com/watch?v=dQw4w9WgXc'};ctx.applyState({source,playback:{selectionRevision:1}});assert.equal(loaded.length,1);assert.equal($('sourceUrl').value,source.url);
});
