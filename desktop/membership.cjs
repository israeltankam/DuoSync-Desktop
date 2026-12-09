// Local membership is independent of playback mode. Persist only server-accepted rooms.
const fs=require('node:fs');
const {publicUrl,roomFromUrl}=require('./controller.cjs');
function invitation(value){
  const u=publicUrl(value);const p=new URLSearchParams(u.hash.slice(1));
  const room=p.get('room'),key=p.get('key');
  if(!/^[a-f0-9]{24}$/.test(room||'')||!/^[a-f0-9]{48}$/.test(key||''))throw Error('Lien d’invitation DuoSync invalide.');
  return u.origin+'/#'+new URLSearchParams({room,key});
}
function roomAddress(origin,link,mode='duo',restore=false){
  const u=new URL(link?invitation(link):publicUrl(origin).origin+'/');
  if(u.origin!==origin)throw Error('Adresse de salle différente du serveur.');
  u.searchParams.set('desktop','1');u.searchParams.set('desktopVersion',require('./package.json').version);u.searchParams.set('desktopMode',mode==='solo'?'solo':'duo');
  if(restore&&!link)u.searchParams.set('restore','1');
  return u.href;
}
class Membership {
  constructor(file){this.file=file;this.data={origin:'',invite:'',signedOut:false,mode:'duo'};try{const p=JSON.parse(fs.readFileSync(file,'utf8'));const origin=publicUrl(p.origin).origin;const invite=p.invite?invitation(p.invite):'';if(invite&&new URL(invite).origin!==origin)throw Error();this.data={origin,invite:p.signedOut?'':invite,signedOut:!!p.signedOut,mode:p.mode==='solo'?'solo':'duo'};}catch{}}
  write(){const tmp=this.file+'.tmp';fs.writeFileSync(tmp,JSON.stringify(this.data),{mode:0o600});fs.renameSync(tmp,this.file);}
  accept(url,origin,mode){if(!roomFromUrl(url,origin))throw Error('Identité de salle non confirmée.');const next={origin,invite:invitation(url),signedOut:false,mode:mode==='solo'?'solo':'duo'};if(JSON.stringify(next)!==JSON.stringify(this.data)){this.data=next;this.write();}return next.invite;}
  setMode(mode){if(!['solo','duo'].includes(mode))throw Error('Mode invalide.');if(this.data.mode!==mode&&this.data.invite){this.data.mode=mode;this.write();}}
  forget(origin=this.data.origin){this.data={origin,invite:'',signedOut:true,mode:'duo'};this.write();}
}
module.exports={Membership,invitation,roomAddress};
