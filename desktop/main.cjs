const {app,BrowserWindow,ipcMain,shell}=require('electron');
const {chromium}=require('playwright-core');
const path=require('node:path');const fs=require('node:fs');
const {DesktopSync,publicUrl}=require('./controller.cjs');
let ui,context,controller,origin='',busy=false,closing=false;
const configFile=()=>path.join(app.getPath('userData'),'site.json');
function loadOrigin(){try{return publicUrl(JSON.parse(fs.readFileSync(configFile(),'utf8')).origin).origin;}catch{return '';}}
function report(message){if(ui&&!ui.isDestroyed())ui.webContents.send('status',String(message));}
async function browser(){
 if(context)return context;
 // Branded Chrome for its normal media support; no disabling DRM or browser security.
 const profile=path.join(app.getPath('userData'),'ChromeProfile');
 context=await chromium.launchPersistentContext(profile,{channel:'chrome',headless:false,viewport:null,timeout:30000,ignoreDefaultArgs:['--disable-component-update','--disable-background-networking'],args:['--disable-background-timer-throttling','--disable-renderer-backgrounding']});
 const current=context;context.on('close',()=>{if(context===current){context=null;if(controller){void controller.disconnect();clearInterval(controller.timer);}controller=null;report('Navigateur fermé. Cliquez pour rouvrir votre session.');}});
 return context;
}
async function selectSite(value){const next=publicUrl(value).origin;if(origin&&next!==origin&&controller){await controller.solo();controller=null;}origin=next;fs.writeFileSync(configFile(),JSON.stringify({origin}),{mode:0o600});return origin;}
async function prepareController(value){await selectSite(value);const ctx=await browser();if(!controller)controller=new DesktopSync({context:ctx,origin,status:report});else controller.origin=origin;return controller;}
async function duo(value){const c=await prepareController(value);if(c.mode==='duo'&&c.roomPage&&!c.roomPage.isClosed()){await c.roomPage.bringToFront();return;}const page=await context.newPage();await page.goto(origin+'/',{waitUntil:'domcontentloaded'});await c.duo(page);if(await page.locator('#resumeRoom').isVisible().catch(()=>false))await page.locator('#resumeRoom').click().catch(()=>{});await page.bringToFront();report('Rejoignez votre salle habituelle. Le lecteur se connecte automatiquement.');}
async function solo(value,url){if(value)await selectSite(value);const ctx=await browser();if(!controller)controller=new DesktopSync({context:ctx,origin,status:report});const c=controller;await c.solo();if(!c.videoPage||c.videoPage.isClosed()){c.videoPage=await context.newPage();if(!url)url='https://www.crunchyroll.com/';}if(url){const u=publicUrl(url);await c.videoPage.goto(u.href,{waitUntil:'domcontentloaded'});}await c.videoPage.bringToFront();report('Mode solo : lecture normale, sans salle.');}
function window(){ui=new BrowserWindow({width:560,height:660,minWidth:450,minHeight:590,webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true},title:'DuoSync Desktop'});ui.loadFile(path.join(__dirname,'launcher.html'));ui.webContents.setWindowOpenHandler(()=>({action:'deny'}));ui.webContents.on('will-navigate',e=>e.preventDefault());ui.on('close',e=>{if(!closing&&context){e.preventDefault();app.quit();}});}
if(!app.requestSingleInstanceLock()){app.quit();}else{
 app.on('second-instance',()=>{if(ui){ui.show();ui.focus();}});
 app.whenReady().then(()=>{origin=loadOrigin();window();app.on('activate',()=>{if(ui){ui.show();ui.focus();}else window();});});
 app.on('window-all-closed',()=>{if(!context)app.quit();});
 app.on('before-quit',e=>{if(closing)return;e.preventDefault();closing=true;Promise.resolve(controller?.solo()).catch(()=>{}).then(()=>context?.close()).catch(()=>{}).finally(()=>app.quit());});
}
function guard(event){if(!ui||event.sender!==ui.webContents||event.senderFrame?.url!==ui.webContents.getURL())throw Error('Commande locale invalide.');}
ipcMain.handle('get-config',e=>{guard(e);return {origin,mode:controller?.mode||'solo'};});
ipcMain.handle('action',async(e,data)=>{guard(e);if(busy)return {ok:false,error:'Opération en cours.'};busy=true;try{
 if(data.action==='duo')await duo(data.origin);
 else if(data.action==='solo')await solo(data.origin,data.url);
 else if(data.action==='continue'){if(!controller?.videoPage||controller.videoPage.isClosed())throw Error('Aucun onglet vidéo ouvert.');await controller.videoPage.bringToFront();}
 else if(data.action==='share'){if(!controller)throw Error('Aucun navigateur ouvert.');const pages=context.pages().filter(p=>p!==controller.roomPage&&!p.isClosed());let p=controller.videoPage;for(const candidate of pages){if(await candidate.evaluate(()=>document.visibilityState==='visible').catch(()=>false))p=candidate;}if(!p||p.isClosed())throw Error('Aucun onglet vidéo ouvert.');controller.videoPage=p;await controller.share(p.url());}
 else if(data.action==='quit'){app.quit();}
 else if(data.action==='chrome'){await shell.openExternal('https://www.google.com/chrome/');}
 else throw Error('Commande inconnue.');return {ok:true};
 }catch(err){const message=String(err.message||err);report(message.includes('Executable doesn\'t exist')?'Google Chrome est nécessaire. Installez-le gratuitement, puis réessayez.':message);return {ok:false,error:message};}finally{busy=false;}});
