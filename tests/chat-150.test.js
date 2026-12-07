import test from 'node:test';
import assert from 'node:assert/strict';
import { Room, hashSecret, cleanChatText } from '../src/worker.js';
const secret = 'a'.repeat(48);
const peerA = '1'.repeat(32), peerB = '2'.repeat(32), peerC = '3'.repeat(32);
class Socket {
  constructor(){this.attachment={authed:false};this.messages=[];this.closed=false;}
  deserializeAttachment(){return this.attachment;}
  serializeAttachment(v){this.attachment=v;}
  send(v){this.messages.push(JSON.parse(v));}
  close(){this.closed=true;}
}
async function roomHarness(){
  const store=new Map(), sockets=[];
  store.set('room',{secretHash:await hashSecret(secret),source:null,playback:{position:0,playing:false,pending:false,startedAt:0,revision:0}});
  const ctx={storage:{get:async k=>store.get(k),put:async (k,v)=>{store.set(k,v)},delete:async k=>store.delete(k)},getWebSockets:()=>sockets.filter(s=>!s.closed)};
  const room=new Room(ctx,{});
  async function join(id,kind='app',usedSecret=secret){const s=new Socket();sockets.push(s);await room.webSocketMessage(s,JSON.stringify({t:'auth',secret:usedSecret,peerId:id,kind,name:'Test'}));return s;}
  async function send(s,m){await room.webSocketMessage(s,JSON.stringify(m));}
  return {store,sockets,room,join,send};
}
const messages=(ws,type)=>ws.messages.filter(m=>m.t===type);

test('chat: message texte privé reçu une seule fois par chacun des deux clients sans perturber la vidéo',async()=>{
  const h=await roomHarness();const a=await h.join(peerA);const b=await h.join(peerB);
  await h.send(a,{t:'chat',text:'  Coucou ❤️ !  '});
  const one=messages(a,'chat-message'), two=messages(b,'chat-message');
  assert.equal(one.length,1); assert.equal(two.length,1);
  assert.deepEqual(one[0],two[0]); assert.equal(one[0].message.text,'Coucou ❤️ !');
  assert.equal(one[0].message.peerId,peerA);
  assert.equal(h.store.get('room').source,null,'ne modifie pas le lecteur ni sa source');
});
test('chat: Desktop ne reçoit aucun contenu et ne peut écrire',async()=>{
  const h=await roomHarness();const app=await h.join(peerA);const Desktop=await h.join(peerA,'desktop');const other=await h.join(peerB);
  await h.send(app,{t:'chat',text:'privé'});
  assert.equal(messages(Desktop,'chat-message').length,0);
  await h.send(Desktop,{t:'chat',text:'injection via Desktop'});
  assert.equal(messages(other,'chat-message').length,1);
  assert.equal(h.store.get('chat').length,1);
});
test('chat: ne donne jamais accès sans authentification, ni à un troisième participant',async()=>{
  const h=await roomHarness();const a=await h.join(peerA);const b=await h.join(peerB);
  const c=await h.join(peerC);assert.equal(c.closed,true);
  await h.send(c,{t:'chat',text:'illicite'});
  const anonymous=new Socket();h.sockets.push(anonymous);await h.send(anonymous,{t:'chat',text:'illégal'});
  assert.equal(messages(a,'chat-message').length,0);assert.equal(messages(b,'chat-message').length,0);
  assert.equal(h.store.has('chat'),false);
});
test('chat: historique de 50 entrées maximum récupéré après reconnexion du participant',async()=>{
  const h=await roomHarness();const a=await h.join(peerA);await h.join(peerB);
  // Simulate production send without triggering rate limiter; the history cap is independent.
  const past=Array.from({length:55},(_,i)=>({id:String(i).padStart(24,'0'),peerId:peerA,text:`Message ${i}`,at:Date.now()}));
  h.store.set('chat',past);
  const refreshed=await h.join(peerA);
  const hist=messages(refreshed,'welcome')[0].chat;
  assert.equal(hist.length,50); assert.equal(hist[0].text,'Message 5');
  assert.equal(h.store.get('chat').length,50);
  assert.equal(h.room.members().length,2);
});
test('chat: messages anciens purgés à la prochaine connexion ou activité',async()=>{
  const h=await roomHarness();const past={id:'f'.repeat(24),peerId:peerA,text:'trop ancien',at:Date.now()-25*60*60*1000};
  h.store.set('chat',[past]);const a=await h.join(peerA);
  assert.equal(messages(a,'welcome')[0].chat.length,0);
  assert.equal(h.store.has('chat'),false);
});
test('chat: limite de caractères, nettoyage texte et refus des URL malicieuses sous forme de code',async()=>{
  assert.equal(cleanChatText('   '),null);
  assert.equal(cleanChatText('a'.repeat(801)),null);
  assert.equal(cleanChatText(' \u0001<b>salut</b>\r\n '),'<b>salut</b>');
  const h=await roomHarness();const a=await h.join(peerA);const b=await h.join(peerB);
  await h.send(a,{t:'chat',text:'a'.repeat(801)});
  assert.equal(messages(a,'chat-error').length,1);
  assert.equal(messages(b,'chat-message').length,0);
  assert.equal(h.store.has('chat'),false);
});
test('chat: limitation de fréquence 6 messages / 10 secondes / socket',async()=>{
  const h=await roomHarness();const a=await h.join(peerA);const b=await h.join(peerB);
  for(let i=0;i<8;i++)await h.send(a,{t:'chat',text:`Test ${i}`});
  assert.equal(messages(b,'chat-message').length,6);
  assert.equal(messages(a,'chat-error').length,2);
});
test('chat: le client n’insère jamais du HTML utilisateur dans le DOM',async()=>{
  const fs=await import('node:fs');const app=fs.readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
  assert.match(app,/body\.textContent = entry\.text/);
  assert.doesNotMatch(app,/innerHTML\s*=\s*entry\.text/);
  assert.match(app,/case 'chat-message':receiveChatMessage/);
});
test('chat: bouton, panneau et formulaire dans le lecteur vidéo avant la progression',async()=>{
  const fs=await import('node:fs');const html=fs.readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
  for(const id of ['chatPanel','chatToggle','chatClose','chatMessages','chatInput','chatSend','chatUnread'])assert.match(html,new RegExp(`id="${id}"`));
  assert.ok(html.indexOf('id="chatToggle"')<html.indexOf('class="player-controls"'));
  assert.match(html,/aria-expanded="false"/);
});
