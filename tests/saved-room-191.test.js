import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const src=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const code=src.slice(src.indexOf('const lastRoomKey='),src.indexOf('const savedRoom=readLastRoom()'));
const room={roomId:'a'.repeat(24),secret:'b'.repeat(48),creatorPin:'must-not-store'};
test('last authenticated room is recoverable without retaining creator PIN or local peer ID',()=>{
 const store=new Map();const localStorage={getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};
 const ctx={localStorage};vm.runInNewContext(code,ctx);
 assert.equal(ctx.readLastRoom(),null);ctx.rememberRoom(room);
 assert.equal(ctx.readLastRoom().roomId,room.roomId);assert.equal(ctx.readLastRoom().secret,room.secret);
 assert.ok(!JSON.stringify([...store]).includes('must-not-store'));ctx.forgetLastRoom();assert.equal(ctx.readLastRoom(),null);
 ctx.rememberRoom({roomId:'bad',secret:'bad'});assert.equal(store.size,0);
 store.set('duosync-last-room','{invalid');assert.equal(ctx.readLastRoom(),null);
});
test('room stored only after welcome; existing invitation remains independent of creator PIN',()=>{
 assert.match(src,/case 'welcome':\s*rememberRoom\(d\)/);
 assert.match(src,/function openRoom\(roomId, secret\).*location\.hash/);
});
