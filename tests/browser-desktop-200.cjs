// Real Chromium media test on an isolated local fixture, no real site navigation.
// Install desktop dependencies and Chrome, then run node tests/browser-desktop-200.cjs.
// Optional PLAYWRIGHT_MODULE and CHROMIUM_EXECUTABLE for local environments.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'../desktop/node_modules/playwright-core');const {DesktopSync,videoOperation}=require('../desktop/controller.cjs');
const delay=ms=>new Promise(r=>setTimeout(r,ms));const video='data:video/webm;base64,'+fs.readFileSync(path.join(__dirname,'assets/demo.webm')).toString('base64');
(async()=>{let browser;const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ds-desktop-'));try{
 const config={headless:true,args:['--autoplay-policy=no-user-gesture-required'],...(process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE,args:['--no-sandbox','--autoplay-policy=no-user-gesture-required']}:{channel:'chrome'})};
 browser=await chromium.launchPersistentContext(dir,config);const page=await browser.newPage();await page.setContent('<iframe sandbox="allow-scripts" width="700" height="400" srcdoc="&lt;video controls muted preload=&quot;auto&quot; width=&quot;640&quot; height=&quot;360&quot;&gt;&lt;/video&gt;"></iframe>');await page.frameLocator('iframe').locator('video').waitFor();const frame=page.frames()[1];assert.ok(frame);await frame.evaluate(data=>{document.querySelector('video').src=data;},video);await frame.waitForFunction(()=>document.querySelector('video').readyState>=3,{},{timeout:10000});
 assert.equal(await page.evaluate(()=>document.querySelector('iframe').contentDocument),null);
 const c=new DesktopSync({context:browser,origin:'https://example.org'});c.source={type:'external',url:page.url()};c.targetPage=page;c.videoPage=page;c.mode='duo';const selected=await c.selectFrame();assert.equal(selected,frame);const token=c.token;
 let v=await frame.evaluate(videoOperation,{action:'prepare',position:1,token});await delay(200);v=await frame.evaluate(videoOperation,{action:'sample',token});assert.ok(Math.abs(v.position-1)<.25);assert.equal(v.paused,true);assert.ok(v.readyState>=2);
 assert.equal(await frame.evaluate(videoOperation,{action:'play',position:1,token}),true);await delay(450);v=await frame.evaluate(videoOperation,{action:'sample',token});assert.ok(!v.paused&&v.position>1.15);
 await frame.evaluate(videoOperation,{action:'pause',position:2,token});await delay(200);v=await frame.evaluate(videoOperation,{action:'sample',token});assert.equal(v.paused,true);assert.ok(Math.abs(v.position-2)<.25);
 await frame.evaluate(videoOperation,{action:'volume',volume:.2,token});assert.ok(Math.abs(await frame.locator('video').evaluate(v=>v.volume)-.2)<.01);
 await c.solo();assert.equal(c.socket,null);assert.equal(page.isClosed(),false);assert.ok(Math.abs(await frame.locator('video').evaluate(v=>v.volume)-.75)<.01);await frame.locator('video').evaluate(v=>v.play());await delay(250);assert.equal(await frame.locator('video').evaluate(v=>v.paused),false);
 console.log('PASS: opaque cross-origin iframe / real HTML5 play / pause / seek / volume / solo without socket.');
 }finally{if(browser)await browser.close().catch(()=>{});fs.rmSync(dir,{recursive:true,force:true});}})().catch(e=>{console.error(e);process.exitCode=1;});
