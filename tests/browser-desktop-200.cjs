// Real, non-DRM Electron smoke test. Run with desktop's Electron executable.
const {app,BrowserWindow,WebContentsView}=require('electron');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {EmbeddedPage}=require('../desktop/embedded.cjs');const {videoOperation}=require('../desktop/controller.cjs');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const video='data:video/webm;base64,'+fs.readFileSync(path.join(__dirname,'assets/demo.webm')).toString('base64');
let win,view;const watchdog=setTimeout(()=>{console.error('Timeout du test Electron');app.exit(1);},30000);
app.whenReady().then(async()=>{try{
 win=new BrowserWindow({width:900,height:650,show:true,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});
 view=new WebContentsView({webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});win.contentView.addChildView(view);view.setBounds({x:0,y:0,width:900,height:650});
 const frameHtml='<video controls muted preload="auto" width="640" height="360"></video>';
 const fixture=`<iframe sandbox="allow-scripts" width="740" height="440" srcdoc="${frameHtml.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;')}"></iframe>`;
 await view.webContents.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(fixture));const page=new EmbeddedPage(view);let f;
 for(let i=0;i<60&&!f;i++){f=page.frames().find(x=>x.raw!==view.webContents.mainFrame);if(!f)await delay(100);}assert.ok(f,'cadre vidéo absent');
 await f.evaluate(src=>{document.querySelector('video').src=src;},video);
 for(let i=0;i<100;i++){if(await f.evaluate(()=>document.querySelector('video').readyState)>=3)break;await delay(100);}
 assert.equal(await page.evaluate(()=>document.querySelector('iframe').contentDocument===null),true);
 const token='embedded-smoke';await f.evaluate(videoOperation,{action:'prepare',position:1,token});await delay(200);
 let s=await f.evaluate(videoOperation,{action:'sample',token});assert.ok(s.readyState>=2&&s.paused&&Math.abs(s.position-1)<.25);
 assert.equal(await f.evaluate(videoOperation,{action:'play',position:1,token}),true);await delay(500);s=await f.evaluate(videoOperation,{action:'sample',token});assert.ok(!s.paused&&s.position>1.1);
 await f.evaluate(videoOperation,{action:'pause',position:2,token});await delay(200);s=await f.evaluate(videoOperation,{action:'sample',token});assert.ok(s.paused&&Math.abs(s.position-2)<.25);
 await f.evaluate(videoOperation,{action:'volume',volume:.2,token});assert.ok(Math.abs(await f.evaluate(()=>document.querySelector('video').volume)-.2)<.01);
 console.log('PASS: WebContentsView, iframe isolée, lecture/pause/position/volume.');clearTimeout(watchdog);app.exit(0);
 }catch(e){console.error(e);clearTimeout(watchdog);app.exit(1);}});
