import test from 'node:test';
import assert from 'node:assert/strict';
import app, {Room} from '../src/worker.js';
function fakeEnv(){
  const objects=new Map();
  return { CREATOR_PIN:'code-secret-test', ASSETS:{fetch:async()=>new Response('OK')}, ROOMS:{
    idFromName:s=>s,
    get:id=>{
      if(!objects.has(id)){
        const store=new Map();
        const ctx={storage:{get:async k=>store.get(k),put:async(k,v)=>store.set(k,v)},getWebSockets:()=>[]};
        objects.set(id,new Room(ctx,{}));
      }
      return {fetch: (input,init)=>objects.get(id).fetch(new Request(input,init))};
    }
  }};
}
const req=(path,body)=>new Request(`https://duosync.example${path}`,{method:'POST',headers:{'Content-Type':'application/json','Origin':'https://duosync.example'},body:JSON.stringify(body)});
test('HTTP: salle privée créée uniquement avec le code correct',async()=>{
  const env=fakeEnv();
  assert.equal((await app.fetch(req('/api/create',{creatorPin:'faux'}),env)).status,403);
  const r=await app.fetch(req('/api/create',{creatorPin:'code-secret-test'}),env);
  assert.equal(r.status,200);const data=await r.json();
  assert.match(data.roomId,/^[a-f0-9]{24}$/);assert.match(data.secret,/^[a-f0-9]{48}$/);
  const ice=await app.fetch(req('/api/ice',{roomId:data.roomId,secret:data.secret}),env);
  assert.equal(ice.status,200);assert.equal((await ice.json()).turnConfigured,false);
  assert.equal((await app.fetch(req('/api/ice',{roomId:data.roomId,secret:'faux'}),env)).status,403);
});
test('HTTP: les origines tierces ne peuvent créer de salles',async()=>{
  const env=fakeEnv();const r=new Request('https://duosync.example/api/create',{method:'POST',headers:{Origin:'https://evil.example', 'Content-Type':'application/json'},body:JSON.stringify({creatorPin:'code-secret-test'})});
  assert.equal((await app.fetch(r,env)).status,403);
});
