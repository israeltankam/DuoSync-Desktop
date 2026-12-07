// Real Electron UI smoke. IPC replies use a fixture; actual room lifecycle is tested separately in membership-211.test.js.
const {app,BrowserWindow,WebContentsView,ipcMain,session}=require('electron');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {layout}=require('../desktop/embedded.cjs');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'duosync-ui-211-'));app.setPath('userData',profile);
const delay=ms=>new Promise(r=>setTimeout(r,ms));const deadline=setTimeout(()=>{console.error('Timeout du smoke test UI');app.exit(1);},45000);
const origin='https://duosync.example.workers.dev',invite=origin+'/#room='+'a'.repeat(24)+'&key='+'b'.repeat(48);
let state={origin:'',mode:'duo',phase:'signedOut',active:'auth',remembered:false},win,room,video;const calls=[];
function emit(){win.webContents.send('view-state',state);}
async function waitFor(fn){for(let i=0;i<100;i++){if(await fn())return;await delay(100);}throw Error('État UI attendu non atteint.');}
app.whenReady().then(async()=>{try{
 win=new BrowserWindow({width:1440,height:940,show:false,webPreferences:{preload:path.resolve(__dirname,'../desktop/preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true}});
 ipcMain.handle('get-config',()=>state);
 ipcMain.handle('action',(_event,m)=>{calls.push(m);if(m.action==='join'){assert.equal(m.invite,invite);state={...state,origin,phase:'connected',active:'room',remembered:true};}else if(m.action==='solo'){state={...state,mode:'solo',active:'video'};}else if(m.action==='duo'){state={...state,mode:'duo',active:'room'};}else if(m.action==='logout'){state={...state,phase:'signedOut',active:'auth',remembered:false};}emit();return {ok:true};});
 const evalUi=code=>win.webContents.executeJavaScript(code);const visible=id=>evalUi(`!document.getElementById(${JSON.stringify(id)}).closest('.hidden')`);const click=id=>evalUi(`document.getElementById(${JSON.stringify(id)}).click()`);
 await win.loadFile(path.resolve(__dirname,'../desktop/launcher.html'));await waitFor(()=>visible('onboarding'));assert.ok(await visible('createForm'));assert.ok(await visible('joinForm'));assert.ok(!(await visible('sessionButtons')));
 await evalUi(`document.getElementById('invite').value=${JSON.stringify(invite)};document.getElementById('joinForm').requestSubmit()`);await waitFor(()=>visible('sessionButtons'));assert.equal(calls[0].action,'join');assert.ok(!(await visible('onboarding')));assert.ok(await visible('copy-invite'));assert.ok(await visible('logout'));
 await waitFor(()=>evalUi("!document.getElementById('solo').disabled"));await click('solo');await waitFor(()=>evalUi("document.getElementById('solo').getAttribute('aria-pressed')==='true'"));assert.equal(state.phase,'connected');assert.ok(await evalUi("document.getElementById('share').disabled"));
 await waitFor(()=>evalUi("!document.getElementById('duo').disabled"));await click('duo');await waitFor(()=>evalUi("document.getElementById('duo').getAttribute('aria-pressed')==='true'"));assert.equal(state.remembered,true);
 await waitFor(()=>evalUi("!document.getElementById('logout').disabled"));await evalUi("window.confirm=()=>true;document.getElementById('logout').click()");await waitFor(()=>visible('onboarding'));assert.equal(calls.at(-1).action,'logout');
 // Real isolated Chromium views; no connection to an outside service is made.
 room=new WebContentsView({webPreferences:{partition:'persist:duosync-room-smoke',sandbox:true,contextIsolation:true,nodeIntegration:false}});video=new WebContentsView({webPreferences:{partition:'persist:duosync-media-smoke',sandbox:true,contextIsolation:true,nodeIntegration:false}});win.contentView.addChildView(room);win.contentView.addChildView(video);assert.notEqual(room.webContents.session,video.webContents.session);
 const bounds=layout({width:1440,height:940,active:'video',mode:'duo'});room.setBounds(bounds.room);video.setBounds(bounds.video);assert.equal(video.getBounds().width+room.getBounds().width,1440);
 await video.webContents.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent('<h1>DuoSync test</h1>'));assert.equal(await video.webContents.executeJavaScript("document.querySelector('h1').textContent"),'DuoSync test');
 console.log('PASS Electron real: onboarding, invitation, IPC, solo/duo, explicit logout, isolated native views.');clearTimeout(deadline);app.exit(0);
 }catch(e){console.error(e);clearTimeout(deadline);app.exit(1);}});
