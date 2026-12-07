// Castlabs EVS production signing is optional; no credentials included or logged.
const {spawnSync}=require('node:child_process');
module.exports=async function(context){
 const account=process.env.EVS_ACCOUNT_NAME, password=process.env.EVS_PASSWD;
 if(!account&&!password){console.warn('EVS non configure : signature DRM de developpement uniquement. Les services proteges peuvent refuser la lecture.');return;}
 if(!account||!password)throw Error('Configurer les deux secrets EVS_ACCOUNT_NAME et EVS_PASSWD.');
 const r=spawnSync(process.env.EVS_PYTHON||'python',['-m','castlabs_evs.vmp','--no-ask','sign-pkg',context.appOutDir],{stdio:'inherit',env:{...process.env,EVS_NO_ASK:'1'}});
 if(r.error||r.status!==0)throw Error('Signature DRM EVS non reussie. Verifiez le journal et les secrets.');
};
