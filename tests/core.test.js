import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanSource, hashSecret } from '../src/worker.js';
test('le secret de salle est haché', async () => {
  assert.equal((await hashSecret('bonjour')).length, 64);
  assert.notEqual(await hashSecret('bonjour'), await hashSecret('bonsoir'));
});
test('les protocoles et identifiants non autorisés sont rejetés', () => {
  assert.equal(cleanSource({type:'direct',url:'javascript:alert(1)'}),null);
  assert.equal(cleanSource({type:'direct',url:'https://user:pw@example.org/v.mp4'}),null);
  assert.equal(cleanSource({type:'youtube',url:'https://attacker.test/watch'}),null);
  assert.equal(cleanSource({type:'direct',url:'file:///c:/private.mp4'}),null);
});
test('une URL vidéo autorisée est normalisée', () => {
  assert.deepEqual(cleanSource({type:'direct',url:'https://example.org/video.mp4', title:'test'}),
    {type:'direct',url:'https://example.org/video.mp4',title:'test'});
});
