// Adapter for the existing sync engine. Remote pages never get Node or the local IPC bridge.
const {publicUrl,samePage}=require('./controller.cjs');
const {explicitLoad,loadMedia}=require('./navigation.cjs');
function layout({width,height,toolbar=128,mode='solo',active='video',side=true,full=false,chatOnly=false,settingsView=false}){
 const h=Math.max(0,height-(full?0:toolbar)),y=full?0:toolbar;
 const split=!full&&((mode==='duo'&&active==='video'&&side&&width>=900)||chatOnly);
 const rw=split?(chatOnly?Math.min(360,Math.max(300,Math.round(width*.30))):Math.min(460,Math.max(340,Math.round(width*.33)))):width;
 return {roomVisible:active==='room'||split||settingsView,videoVisible:active==='video',room:{x:split?width-rw:0,y,width:rw,height:h},video:{x:0,y,width:split?width-rw:width,height:h}};
}
function frameAdapter(frame,cache){if(!frame)return null;if(cache.has(frame))return cache.get(frame);const adapter={raw:frame,evaluate:(fn,arg,userGesture=false)=>frame.executeJavaScript(`(${fn.toString()})(${arg===undefined?'undefined':JSON.stringify(arg)})`,userGesture),parentFrame:()=>frameAdapter(frame.parent,cache)};cache.set(frame,adapter);return adapter;}
class EmbeddedPage {
 constructor(view,{show=()=>{},hide=()=>{},kind='video',beforeLoad=()=>Promise.resolve(),onNavigation=()=>{}}={}){this.view=view;this.wc=view.webContents;this.show=show;this.hide=hide;this.kind=kind;this.beforeLoad=beforeLoad;this.closed=false;this.cache=new WeakMap();this.navigationGeneration=0;this.onNavigation=onNavigation;this.requestedUrl='';}
 url(){return this.wc.getURL();}
 isClosed(){return this.closed||this.wc.isDestroyed();}
 async goto(url){const href=publicUrl(url).href;this.requestedUrl=href;this.closed=false;const generation=++this.navigationGeneration;const current=()=>generation===this.navigationGeneration&&!this.closed;await this.beforeLoad();if(this.kind==='video')return loadMedia(this.wc,href,{current,onStatus:(phase,target,error)=>{if(current())this.onNavigation(phase,target,error);}});return explicitLoad(this.wc,href,{current,timeout:25000});}
 async bringToFront(){this.show(this.kind);}
 async close(){this.requestedUrl='';this.closed=true;const generation=++this.navigationGeneration;this.hide(this.kind);if(!this.wc.isDestroyed()){try{this.wc.stop?.();}catch{}await explicitLoad(this.wc,'about:blank',{current:()=>generation===this.navigationGeneration,timeout:5000}).catch(()=>{});}}
 isLoading(){try{return this.wc.isLoadingMainFrame();}catch{return false;}}
 frames(){try{const main=this.wc.mainFrame;if(!main)return [];let frames;try{frames=main.framesInSubtree;}catch{}if(!Array.isArray(frames)||!frames.length){frames=[];const walk=f=>{if(!f||frames.includes(f))return;frames.push(f);try{for(const child of f.frames||[])walk(child);}catch{}};walk(main);}return frames.filter(f=>!f.detached).map(f=>frameAdapter(f,this.cache));}catch{return [];}}
 evaluate(fn,arg,userGesture=false){return frameAdapter(this.wc.mainFrame,this.cache).evaluate(fn,arg,userGesture);}
 locator(selector){const self=this;return {first(){return this;},async isVisible(){return self.evaluate(s=>{const el=document.querySelector(s);return !!el&&el.getBoundingClientRect().width>0&&!el.hidden;},selector);},async click(){return self.evaluate(s=>document.querySelector(s)?.click(),selector);},async elementHandle(){const src=await self.evaluate(s=>document.querySelector(s)?.getAttribute('src')||null,selector);if(!src)return null;return {getAttribute:async n=>n==='src'?src:null,contentFrame:async()=>{const href=new URL(src,self.url()).href;return self.frames().find(f=>samePage(f.raw.url,href))||null;}};}};}
}
module.exports={layout,EmbeddedPage,frameAdapter};
