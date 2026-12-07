// Adapter for the existing sync engine. Remote pages never get Node or the local IPC bridge.
const {publicUrl,samePage}=require('./controller.cjs');
function layout({width,height,toolbar=128,mode='solo',active='video',side=true,full=false}){
 const h=Math.max(0,height-(full?0:toolbar)),y=full?0:toolbar;
 const split=!full&&mode==='duo'&&active==='video'&&side&&width>=900;
 const rw=split?Math.min(460,Math.max(340,Math.round(width*.33))):width;
 return {roomVisible:mode==='duo'&&(active==='room'||split),videoVisible:active==='video',room:{x:split?width-rw:0,y,width:rw,height:h},video:{x:0,y,width:split?width-rw:width,height:h}};
}
function frameAdapter(frame,cache){if(!frame)return null;if(cache.has(frame))return cache.get(frame);const adapter={raw:frame,evaluate:(fn,arg)=>frame.executeJavaScript(`(${fn.toString()})(${arg===undefined?'undefined':JSON.stringify(arg)})`),parentFrame:()=>frameAdapter(frame.parent,cache)};cache.set(frame,adapter);return adapter;}
class EmbeddedPage {
 constructor(view,{show=()=>{},hide=()=>{},kind='video',beforeLoad=()=>Promise.resolve()}={}){this.view=view;this.wc=view.webContents;this.show=show;this.hide=hide;this.kind=kind;this.beforeLoad=beforeLoad;this.closed=false;this.cache=new WeakMap();}
 url(){return this.wc.getURL();}
 isClosed(){return this.closed||this.wc.isDestroyed();}
 async goto(url){const href=publicUrl(url).href;this.closed=false;await this.beforeLoad();return this.wc.loadURL(href);}
 async bringToFront(){this.show(this.kind);}
 async close(){this.closed=true;this.hide(this.kind);if(!this.wc.isDestroyed())await this.wc.loadURL('about:blank').catch(()=>{});}
 frames(){try{return this.wc.mainFrame.framesInSubtree.map(f=>frameAdapter(f,this.cache));}catch{return [];}}
 evaluate(fn,arg){return frameAdapter(this.wc.mainFrame,this.cache).evaluate(fn,arg);}
 locator(selector){const self=this;return {first(){return this;},async isVisible(){return self.evaluate(s=>{const el=document.querySelector(s);return !!el&&el.getBoundingClientRect().width>0&&!el.hidden;},selector);},async click(){return self.evaluate(s=>document.querySelector(s)?.click(),selector);},async elementHandle(){const src=await self.evaluate(s=>document.querySelector(s)?.getAttribute('src')||null,selector);if(!src)return null;return {getAttribute:async n=>n==='src'?src:null,contentFrame:async()=>{const href=new URL(src,self.url()).href;return self.frames().find(f=>samePage(f.raw.url,href))||null;}};}};}
}
module.exports={layout,EmbeddedPage,frameAdapter};
