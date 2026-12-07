// Run on the native GitHub Actions runner with the verified distribution ZIP, not the npm stub.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'),dist=path.join(root,'desktop','.electron-dist');
const zips=fs.readdirSync(dist).filter(x=>x.endsWith('.zip'));if(zips.length!==1)throw Error('Expected exactly one verified Electron ZIP');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'duosync-electron-'));const zip=path.join(dist,zips[0]);
function run(cmd,args,timeout=90000){const p=spawnSync(cmd,args,{stdio:'inherit',timeout,env:{...process.env,ELECTRON_ENABLE_LOGGING:'1'}});if(p.error||p.status!==0)throw Error(`${path.basename(cmd)} failed: ${p.error?.message||p.status||p.signal}`);}
try{let bin;if(process.platform==='darwin'){run('/usr/bin/ditto',['-x','-k',zip,dir]);bin=path.join(dir,'Electron.app','Contents','MacOS','Electron');}else if(process.platform==='win32'){run('python',['-m','zipfile','-e',zip,dir]);bin=path.join(dir,'electron.exe');}else throw Error('Run this smoke test on Windows or macOS');
 if(!fs.existsSync(bin))throw Error('Verified distribution does not contain expected runtime');run(bin,[path.join(__dirname,'electron-membership-smoke.cjs'),'--disable-gpu'],75000);
}finally{try{fs.rmSync(dir,{recursive:true,force:true});}catch{}}
