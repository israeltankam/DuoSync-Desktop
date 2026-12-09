import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const html=readFileSync(new URL('../desktop/launcher.html',import.meta.url),'utf8'),js=readFileSync(new URL('../desktop/launcher.js',import.meta.url),'utf8');
function shell(){
 const ids=new Map(),storage=new Map(),actions=[];let eventHandler;
 for(const match of html.matchAll(/<[^>]+\bid="([^"]+)"[^>]*>/g)){
  const id=match[1],classes=new Set((match[0].match(/class="([^"]*)"/)?.[1]||'').split(' '));assert.ok(!ids.has(id),'duplicate ID '+id);
  ids.set(id,{value:'',classList:{toggle:(c,on)=>on?classes.add(c):classes.delete(c),contains:c=>classes.has(c)},dataset:{},style:{setProperty(){}},attrs:{},setAttribute(k,v){this.attrs[k]=v;},addEventListener(k,f){this[k]=f;},lastElementChild:{},focus(){doc.activeElement=this;},select(){this.selected=true;}});
 }
 const doc={getElementById:id=>ids.get(id),querySelectorAll:()=>[],body:ids.get('body')||{classList:{toggle(){}},style:{setProperty(){}},dataset:{}},addEventListener(){},activeElement:null};
 const window={duoLocal:{config:async()=>({active:'auth',phase:'signedOut',remembered:false}),action:async m=>{actions.push(m);return {ok:true};},status(){},viewState:f=>eventHandler=f,focusAddress(){}}};
 const ctx=vm.createContext({window,document:doc,localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)},setTimeout:()=>0,clearTimeout(){},confirm:()=>true});vm.runInContext(js,ctx);return {ids,doc,actions,emit:s=>eventHandler(s),hidden:id=>ids.get(id).classList.contains('hidden')};
}
test('v3 launcher: home, empty address, no duplicate invitation, chat closed and settings-only logout',async()=>{
 const s=shell();await Promise.resolve();s.emit({active:'home',phase:'connected',remembered:true,partner:true,chat:false,mode:'solo',selectedMode:'duo',url:'https://old.example/watch'});assert.equal(s.hidden('lounge'),false);assert.equal(s.hidden('videoNav'),true);assert.equal(s.ids.get('url').value,'');assert.equal(s.hidden('preferences'),true);
 s.emit({active:'choose',url:''});assert.equal(s.hidden('chooser'),false);assert.equal(s.hidden('videoNav'),false);assert.equal(s.ids.get('url').value,'');s.ids.get('url').value='https://www.youtube.com/watch?v=dQw4w9WgXc';await s.ids.get('addressForm').submit({preventDefault(){}});assert.ok(s.actions.some(x=>x.action==='open-url'&&x.url.includes('youtube')));
 s.emit({active:'video',url:'https://www.crunchyroll.com/',browsing:true,canShare:true});assert.equal(s.hidden('share'),true);assert.equal(s.ids.get('duo').textContent,'Regarder ensemble');s.emit({active:'video',browsing:false,canShare:false});assert.equal(s.hidden('share'),true);s.emit({active:'settings',settingsTab:'membership'});assert.equal(s.hidden('preferences'),false);assert.equal(s.hidden('membership'),false);assert.equal(s.hidden('videoNav'),true);
 s.emit({active:'home',url:''});assert.equal(s.ids.get('url').value,'');assert.equal(s.hidden('preferences'),true);assert.equal(s.hidden('lounge'),false);
});
test('v3 web: developer diagnostics and source selector kept, normal desktop views hide them; YouTube integration retained',()=>{
 const page=readFileSync(new URL('../public/index.html',import.meta.url),'utf8'),css=readFileSync(new URL('../public/style.css',import.meta.url),'utf8'),app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 for(const id of ['copyDiagnostics','developerMode','developerJson','testMic','testReplay','sourceFormat','chatPanel','emojiToggle','streamQuality','youtube'])assert.ok(page.includes(`id="${id}"`),id);
 assert.match(css,/\.desktop-ui3[^{}]*\.source-card[^{}]*\{display:none!important\}/);assert.match(css,/\.desktop-ui3\[data-duo-view=advanced\][^{}]*:has\(#developerMode:checked\)/);
 assert.ok(app.includes('playerVars:{controls:1'));assert.ok(app.includes('onPlaybackQualityChange'));assert.ok(app.includes('requestId:id'));assert.ok(app.includes('d.uiShare.ack&&d.playback.selectionRevision!==oldSelection'));assert.ok(app.includes('sourceType:source.type'));
 assert.ok(app.includes('new MediaRecorder(dest.stream)'));assert.ok(app.includes('URL.createObjectURL(new Blob(chunks'));assert.ok(html.includes('id="other">Autre'));
});

test('v3.0.1 native UI: solo button available when partner absent, presence stays distinct from playback',async()=>{
 const s=shell();await Promise.resolve();s.emit({active:'home',phase:'connected',remembered:true,partner:false,mode:'solo',selectedMode:'duo'});assert.equal(s.hidden('watchAlone'),false);assert.equal(s.hidden('partnerStatus'),true);await s.ids.get('watchAlone').click({preventDefault(){}});assert.equal(s.actions.at(-1).action,'watch-solo');
 s.emit({active:'video',selectedMode:'solo',browsing:true,partner:false,url:'https://youtube.com/'});assert.equal(s.hidden('partnerStatus'),false);assert.match(s.ids.get('partnerStatus').textContent,/🔴/);s.emit({partner:true,playbackLabel:'Préparation'});assert.match(s.ids.get('partnerStatus').textContent,/🟢/);assert.equal(s.ids.get('solo').attrs['aria-pressed'],'true');s.emit({partner:true,phase:'offline'});assert.match(s.ids.get('partnerStatus').textContent,/indisponible/);
});

test('v3.0.2 UI: one invitation banner in every view, accept/decline and no persistent duplicate share button',async()=>{const s=shell();await Promise.resolve();for(const active of ['home','choose','video','room','settings']){s.emit({active,phase:'connected',remembered:true,partner:true,mode:'solo',selectedMode:'solo',invitation:{id:'a',mine:false,host:'www.youtube.com'}});assert.equal(s.hidden('watchInvite'),false);assert.equal(s.hidden('acceptInvite'),false);assert.match(s.ids.get('watchInviteText').textContent,/youtube/);}await s.ids.get('acceptInvite').click({preventDefault(){}});await Promise.resolve();assert.equal(s.actions.at(-1).action,'accept-invite');s.emit({invitation:{id:'a',mine:true,host:'www.youtube.com'}});assert.equal(s.hidden('acceptInvite'),true);assert.equal(s.ids.get('declineInvite').textContent,'Annuler');await s.ids.get('declineInvite').click({preventDefault(){}});await Promise.resolve();assert.equal(s.actions.at(-1).action,'decline-invite');s.emit({invitation:null});assert.equal(s.hidden('watchInvite'),true);});
