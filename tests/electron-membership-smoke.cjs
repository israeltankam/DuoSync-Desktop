// Real Electron UI smoke. IPC replies use a fixture; actual room lifecycle is tested separately in membership-211.test.js.
const {app,BrowserWindow,WebContentsView,ipcMain,session}=require('electron');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {layout,EmbeddedPage}=require('../desktop/embedded.cjs');
const {videoOperation}=require('../desktop/controller.cjs');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'duosync-ui-211-'));app.setPath('userData',profile);
const delay=ms=>new Promise(r=>setTimeout(r,ms));const deadline=setTimeout(()=>{console.error('Timeout du smoke test UI');app.exit(1);},45000);
const origin='https://duosync.example.workers.dev',invite=origin+'/#room='+'a'.repeat(24)+'&key='+'b'.repeat(48);
let state={origin:'',mode:'duo',phase:'signedOut',active:'auth',remembered:false},win,room,video;const calls=[];
function emit(){win.webContents.send('view-state',state);}
async function waitFor(fn){for(let i=0;i<100;i++){if(await fn())return;await delay(100);}throw Error('État UI attendu non atteint.');}
app.whenReady().then(async()=>{try{
 win=new BrowserWindow({width:1440,height:940,show:false,webPreferences:{preload:path.resolve(__dirname,'../desktop/preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true}});
 ipcMain.handle('get-config',()=>state);
 ipcMain.handle('action',(_event,m)=>{calls.push(m);if(m.action==='join'){assert.equal(m.invite,invite);state={...state,origin,phase:'connected',active:'home',remembered:true,partner:false,selectedMode:'duo',mode:'solo',chat:false};}else if(m.action==='watch-duo'){state={...state,selectedMode:'duo',active:'choose',browsing:true,url:''};}else if(m.action==='watch-solo'){state={...state,selectedMode:'solo',mode:'solo',active:'choose',browsing:true,url:''};}else if(m.action==='open-url'){state={...state,active:'video',url:m.url,canShare:state.selectedMode==='duo'};}else if(m.action==='chat'){state={...state,chat:!state.chat};}else if(m.action==='settings'){state=state.active==='settings'?{...state,active:'home',settingsTab:''}:{...state,active:'settings',settingsTab:''};}else if(m.action==='settings-section'){state={...state,settingsTab:m.section};}else if(m.action==='logout'){state={...state,phase:'signedOut',active:'auth',remembered:false};}emit();return {ok:true};});
 const evalUi=code=>win.webContents.executeJavaScript(code);const visible=id=>evalUi(`!!document.getElementById(${JSON.stringify(id)}).getClientRects().length`);const click=id=>evalUi(`document.getElementById(${JSON.stringify(id)}).click()`);
 await win.loadFile(path.resolve(__dirname,'../desktop/launcher.html'));await waitFor(()=>visible('onboarding'));assert.ok(await visible('createForm'));assert.ok(await visible('joinForm'));assert.ok(!(await visible('sessionButtons')));
 await evalUi(`document.getElementById('invite').value=${JSON.stringify(invite)};document.getElementById('joinForm').requestSubmit()`);await waitFor(()=>visible('lounge'));assert.ok(calls.some(m=>m.action==='join'));assert.ok(!(await visible('onboarding')));assert.ok(!(await visible('videoNav')));assert.ok(!(await visible('copy-invite')));assert.ok(!(await visible('logout')));
 assert.ok(await visible('watchAlone'));await click('watchAlone');await waitFor(()=>visible('chooser'));assert.ok((await evalUi("document.getElementById('partnerStatus').textContent")).includes('🔴'));state={...state,partner:true};emit();await waitFor(()=>evalUi("document.getElementById('partnerStatus').textContent.includes('🟢')"));await click('duo');await waitFor(()=>evalUi("document.getElementById('duo').getAttribute('aria-pressed')==='true'"));assert.ok(await visible('other'));assert.ok(await visible('url'));assert.equal(await evalUi("document.getElementById('url').value"),'');
 await click('solo');await waitFor(()=>evalUi("document.getElementById('solo').getAttribute('aria-pressed')==='true'"));assert.equal(state.phase,'connected');assert.ok(!(await visible('share')));
 await click('duo');await waitFor(()=>evalUi("document.getElementById('duo').getAttribute('aria-pressed')==='true'"));assert.equal(state.remembered,true);
 await evalUi("document.getElementById('url').value='https://www.crunchyroll.com/fr/watch/ABC/demo';document.getElementById('addressForm').requestSubmit()");await waitFor(()=>evalUi("document.getElementById('duo').textContent==='Regarder ensemble'"));assert.ok(!(await visible('chooser')));assert.ok(await visible('videoNav'));
 state={...state,invitation:{id:'sample',mine:false,host:'www.youtube.com'}};emit();await waitFor(()=>visible('watchInvite'));assert.ok(await visible('acceptInvite'));await click('acceptInvite');await waitFor(()=>calls.some(c=>c.action==='accept-invite'));state={...state,invitation:null};emit();await waitFor(async()=>!(await visible('watchInvite')));
 await click('chat');await waitFor(()=>evalUi("document.getElementById('chat').getAttribute('aria-pressed')==='true'"));await click('chat');await waitFor(()=>evalUi("document.getElementById('chat').getAttribute('aria-pressed')==='false'"));
 await click('settings');await waitFor(()=>visible('settingsMenu'));assert.ok(!(await visible('copy-invite')));await evalUi("document.querySelector('[data-setting=membership]').click()");await waitFor(()=>visible('copy-invite'));assert.ok(await visible('logout'));
 await evalUi("window.confirm=()=>true;document.getElementById('logout').click()");await waitFor(()=>visible('onboarding'));assert.equal(calls.at(-1).action,'logout');
 // Real isolated Chromium views; no connection to an outside service is made.
 room=new WebContentsView({webPreferences:{partition:'persist:duosync-room-smoke',sandbox:true,contextIsolation:true,nodeIntegration:false}});video=new WebContentsView({webPreferences:{partition:'persist:duosync-media-smoke',sandbox:true,contextIsolation:true,nodeIntegration:false}});win.contentView.addChildView(room);win.contentView.addChildView(video);assert.notEqual(room.webContents.session,video.webContents.session);
 const bounds=layout({width:1440,height:940,active:'video',mode:'duo'});room.setBounds(bounds.room);video.setBounds(bounds.video);assert.equal(video.getBounds().width+room.getBounds().width,1440);
 await video.webContents.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent('<h1>DuoSync test</h1>'));assert.equal(await video.webContents.executeJavaScript("document.querySelector('h1').textContent"),'DuoSync test');
 // Exercise the real Electron navigation path, not the mock IPC response. The
 // session intercepts HTTPS locally: no public provider or credentials needed.
 const {installNavigationPolicy}=require('../desktop/navigation.cjs');
 installNavigationPolicy(video.webContents,{kind:'video'});
 const proto=video.webContents.session.protocol;
 await proto.handle('https',req=>{const u=new URL(req.url);if(u.pathname==='/redirect')return new Response('',{status:302,headers:{location:'https://second.example/episode'}});return new Response('<html><body><h1>'+u.hostname+'</h1><script>window.onbeforeunload=e=>{e.preventDefault();e.returnValue=true;}</script></body></html>',{headers:{'content-type':'text/html'}});});
 const nativePage=new EmbeddedPage(video);
 await nativePage.goto('https://first.example/redirect');
 assert.equal(video.webContents.getURL(),'https://second.example/episode');
 await video.webContents.executeJavaScript('document.body.click()',true);
 await nativePage.goto('https://third.example/episode');
 assert.equal(await video.webContents.executeJavaScript('document.querySelector("h1").textContent'),'third.example');
 await video.webContents.executeJavaScript('window.onbeforeunload=null');
 await proto.unhandle('https');
 console.log('PASS Electron real: cross-origin HTTPS redirect and explicit navigation after beforeunload.');
 // Native regression: a real long video inside a sandboxed subframe, including a zero-layout rectangle.
 const media='data:video/webm;base64,'+fs.readFileSync(path.join(__dirname,'fixtures','episode-125s.webm')).toString('base64');
 const child=`<video id="testvideo" width="320" height="180" preload="auto" src="${media}"></video>`;
 const esc=s=>s.replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
 await video.webContents.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(`<iframe sandbox="allow-scripts" width="400" height="250" srcdoc="${esc(child)}"></iframe>`));
 const page=new EmbeddedPage(video);let selected;
 await waitFor(async()=>{for(const f of page.frames()){try{const p=await f.evaluate(videoOperation,{action:'probe'});if(p?.score>0&&p.duration>=120){selected=f;return true;}}catch{}}return false;});
 await waitFor(async()=>await selected.evaluate(()=>document.querySelector('video').readyState>=2));
 await selected.evaluate(()=>{document.querySelector('video').style.display='none';return true;});
 assert.ok((await selected.evaluate(videoOperation,{action:'probe'})).score>0);
 const prepared=await selected.evaluate(videoOperation,{action:'prepare',token:'smoke',nonce:'test',position:0});assert.equal(prepared.phase,'ready');assert.equal(prepared.paused,true);
 console.log('PASS Electron real: detection and readiness of a decoded video in a hidden sandboxed frame.');
 console.log('PASS Electron real: onboarding, invitation, IPC, solo/duo, explicit logout, isolated native views.');clearTimeout(deadline);app.exit(0);
 }catch(e){console.error(e);clearTimeout(deadline);app.exit(1);}});
