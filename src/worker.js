/* DuoSync Cloudflare Worker: private room + authoritative synchronisation + WebRTC signalling. */
const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }
});
const random = (bytes = 16) => Array.from(crypto.getRandomValues(new Uint8Array(bytes)), x => x.toString(16).padStart(2, '0')).join('');
export async function hashSecret(secret) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}
export function cleanSource(body) {
  if (!body || !['direct', 'youtube', 'vimeo', 'external', 'iframe'].includes(body.type)) return null;
  if (typeof body.url !== 'string' || body.url.length > 2048) return null;
  try {
    const u = new URL(body.url);
    if (!['https:', 'http:'].includes(u.protocol) || u.username || u.password) return null;
    if (body.type === 'youtube' && !/(^|\.)youtube\.com$|(^|\.)youtu\.be$/.test(u.hostname)) return null;
    if (body.type === 'vimeo' && !['vimeo.com','www.vimeo.com','player.vimeo.com'].includes(u.hostname)) return null;
    const format = body.type === 'direct' && ['file','hls','dash'].includes(body.format) ? body.format : body.type === 'iframe' ? (body.format === 'manual' ? 'manual' : 'playerjs') : body.type === 'external' && body.format === 'embed' ? 'embed' : undefined;
    if (body.type === 'iframe' || format === 'embed') {
      if (u.protocol !== 'https:' || !u.hostname.includes('.') || /^\d|^\[|\.(?:local|internal|localhost)$/i.test(u.hostname) || u.hostname === 'localhost') return null;
    }
    return { type: body.type, url: u.toString(), title: String(body.title || '').slice(0, 120), ...(format ? {format} : {}) };
  } catch { return null; }
}
const parseBody = async req => { try { return await req.json(); } catch { return {}; } };
const peerPattern = /^[a-z0-9_-]{12,64}$/i;
const NATIVE_CONFIG=Object.freeze({warmupDelayMs:1200,warmupMaxMs:3000,seekTolerance:.35,stallGraceMs:2000});
const CHAT_LIMIT = 50;
const CHAT_MAX_LENGTH = 800;
const CHAT_RETENTION_MS = 24 * 60 * 60 * 1000;
export function cleanChatText(input) {
  if (typeof input !== 'string') return null;
  // Text-only: the browser uses textContent, never innerHTML, when rendering messages.
  const text = input.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
  return text.length >= 1 && text.length <= CHAT_MAX_LENGTH ? text : null;
}


export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin');
    if (url.pathname.startsWith('/api/') && request.method !== 'GET' && origin && origin !== url.origin) {
      return json({ error: 'Origine non autorisée.' }, 403);
    }
    if (url.pathname === '/api/health') return json({ ok: true, service: 'DuoSync', version: '3.0.2', webRevision:'2026-12-09-web4' });
    if (url.pathname === '/api/create' && request.method === 'POST') {
      const body = await parseBody(request);
      if (!env.CREATOR_PIN) return json({ error: 'CREATOR_PIN absent. Lancez INSTALLER.bat.' }, 503);
      if (typeof body.creatorPin !== 'string' || body.creatorPin !== env.CREATOR_PIN) {
        return json({ error: 'Code créateur incorrect.' }, 403);
      }
      const roomId = random(12), secret = random(24);
      const stub = env.ROOMS.get(env.ROOMS.idFromName(roomId));
      const result = await stub.fetch('https://room.local/init', {
        method: 'POST', body: JSON.stringify({ secretHash: await hashSecret(secret) })
      });
      if (!result.ok) return json({ error: 'Impossible de créer la salle.' }, 500);
      return json({ roomId, secret });
    }
    const match = url.pathname.match(/^\/api\/room\/([a-f0-9]{24})\/ws$/);
    if (match && request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
      return env.ROOMS.get(env.ROOMS.idFromName(match[1])).fetch(request);
    }
    if (url.pathname === '/api/ice' && request.method === 'POST') {
      const body = await parseBody(request);
      if (!/^[a-f0-9]{24}$/.test(body.roomId || '') || typeof body.secret !== 'string') return json({ error: 'Salle invalide.' }, 400);
      const stub = env.ROOMS.get(env.ROOMS.idFromName(body.roomId));
      const verified = await stub.fetch('https://room.local/verify', { method: 'POST', body: JSON.stringify({ secret: body.secret }) });
      if (!verified.ok) return json({ error: 'Accès refusé.' }, 403);
      const fallback = { iceServers: [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }], turnConfigured: false };
      if (!env.TURN_KEY_ID || !env.TURN_API_TOKEN) return json(fallback);
      try {
        const resp = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${env.TURN_KEY_ID}/credentials/generate-ice-servers`, {
          method: 'POST', headers: { Authorization: `Bearer ${env.TURN_API_TOKEN}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ ttl: 86400 })
        });
        if (!resp.ok) return json({ ...fallback, turnError: `HTTP ${resp.status} depuis Cloudflare TURN (clé absente, révoquée ou service indisponible)` });
        const data = await resp.json();
        const servers = Array.isArray(data?.iceServers) ? data.iceServers.filter(s => s && (typeof s.urls === 'string' || Array.isArray(s.urls))) : [];
        const hasRelay = servers.some(s => {
          const urls = Array.isArray(s.urls) ? s.urls : [s.urls];
          return urls.some(u => typeof u === 'string' && /^turns?:/.test(u)) && !!s.username && !!s.credential;
        });
        if (!hasRelay) return json({ ...fallback, turnError: 'Réponse TURN sans relais et identifiants utilisables' });
        return json({ iceServers: servers, turnConfigured: true });
      } catch { return json({ ...fallback, turnError: 'Service TURN indisponible' }); }
    }
    if (url.pathname.startsWith('/api/')) return json({ error: 'Route inconnue.' }, 404);
    return env.ASSETS.fetch(request);
  }
};

export class Room {
  constructor(ctx, env) { this.ctx = ctx; this.env = env; }
  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === '/init' && request.method === 'POST') {
      if (await this.ctx.storage.get('room')) return json({ error: 'Already exists.' }, 409);
      const body = await parseBody(request);
      if (!/^[a-f0-9]{64}$/.test(body.secretHash || '')) return json({ error: 'Invalid secret.' }, 400);
      await this.ctx.storage.put('room', {
        secretHash: body.secretHash, createdAt: Date.now(),
        source: null,
        playback: { position: 0, playing: false, pending: false, autostart: false, startedAt: 0, revision: 0 }
      });
      return json({ ok: true }, 201);
    }
    if (path === '/verify' && request.method === 'POST') {
      const data = await this.ctx.storage.get('room');
      const body = await parseBody(request);
      return data && typeof body.secret === 'string' && body.secret.length === 48 &&
        (await hashSecret(body.secret)) === data.secretHash ? json({ ok: true }) : json({ error: 'Forbidden.' }, 403);
    }
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return json({ error: 'Upgrade requis.' }, 426);
    if (!await this.ctx.storage.get('room')) return json({ error: 'Salle introuvable.' }, 404);
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ authed: false });
    return new Response(null, { status: 101, webSocket: client });
  }
  // The Cloudflare hibernation API may still return a socket whose readyState is CLOSING.
  // These sockets MUST NOT count as participants or voice destinations.
  sockets() {
    return this.ctx.getWebSockets().filter(ws =>
      ws.deserializeAttachment()?.authed && ['app','desktop'].includes(ws.deserializeAttachment()?.kind) && (ws.readyState === undefined || ws.readyState === 1));
  }
  members() {
    const map = new Map();
    for (const ws of this.sockets()) {
      const a = ws.deserializeAttachment();
      if (!map.has(a.peerId)) map.set(a.peerId, { peerId: a.peerId, name: a.name, app: false, desktop: false, voiceReady: false, voiceRelay: false, speaking: false });
      const p = map.get(a.peerId);
      p[a.kind === 'desktop' ? 'desktop' : 'app'] = true;
      if (a.kind === 'app' && a.voiceReady) p.voiceReady = true;
      if (a.kind === 'app' && a.voiceRelay) p.voiceRelay = true;
      if (a.kind === 'app' && a.speaking) p.speaking = true;
    }
    return Array.from(map.values());
  }
  async chatHistory() {
    const saved = await this.ctx.storage.get('chat');
    const cutoff = Date.now() - CHAT_RETENTION_MS;
    const entries = Array.isArray(saved) ? saved.filter(item =>
      item && Number.isFinite(item.at) && item.at >= cutoff &&
      typeof item.id === 'string' && typeof item.peerId === 'string' &&
      cleanChatText(item.text) !== null).slice(-CHAT_LIMIT) : [];
    if (Array.isArray(saved) && entries.length !== saved.length) {
      if (entries.length) await this.ctx.storage.put('chat', entries);
      else await this.ctx.storage.delete('chat');
    }
    return entries;
  }
  send(ws, message) { try { ws.send(JSON.stringify(message)); } catch {} }
  broadcast(message, except = null) { for (const ws of this.sockets()) if (ws !== except) this.send(ws, message); }
  roster() { this.broadcast({ t: 'roster', peers: this.members(), serverNow: Date.now() }); }
  watcherSockets(source) {
    const kind = source?.type === 'external' ? 'desktop' : 'app';
    const unique = new Map();
    const soloPeers=new Set(this.sockets().map(ws=>ws.deserializeAttachment()).filter(a=>a.kind==='app'&&a.watchActive===false).map(a=>a.peerId));
    for (const ws of this.sockets()) {
      const a = ws.deserializeAttachment();
      if (a.kind === kind && a.watchActive !== false && !soloPeers.has(a.peerId)) unique.set(a.peerId, ws);
    }
    return unique;
  }
  nativeReaders(source,nonce=null) {
    if(source?.type!=='external')return [];
    return [...this.watcherSockets(source)].map(([peerId,ws])=>{
      const a=ws.deserializeAttachment(),r=a.nativeStatus;
      if(!r||Date.now()-r.at>5500)return {peerId,legacy:true,phase:a.readyFor===nonce&&nonce?'ready':'searching'};
      return {peerId,legacy:false,phase:r.phase,readyState:r.readyState,ahead:r.ahead,at:r.at,nativeVersion:r.nativeVersion||null};
    });
  }
  publishNativeStatus(d){if(d?.source?.type==='external')this.broadcast({t:'desktop-status',readers:this.nativeReaders(d.source,d.playback.nonce)});}
  // Data-only configuration, interpreted by compatible native clients; no remotely executable code.
  desktopConfig(ws){this.send(ws,{t:'desktop-config',...NATIVE_CONFIG});}
  nowPosition(data) {
    const p = data.playback;
    return Math.max(0, p.position + (p.playing ? Math.max(0, (Date.now() - p.startedAt) / 1000) : 0));
  }
  async prepareIfPossible() {
    const d = await this.ctx.storage.get('room');
    if (!d?.source || !d.playback.autostart || d.playback.playing || d.playback.pending) return false;
    const watchers = this.watcherSockets(d.source);
    if (watchers.size !== 2) return false;
    const nonce = random(8);
    d.playback = { ...d.playback, pending: true, playing: false, revision: d.playback.revision + 1, nonce, readyCount:0, stopReason:null };
    await this.ctx.storage.put('room', d);
    // Changing a video or loading a streaming site's full page can take longer than resuming a buffered stream.
    if (this.ctx.storage.setAlarm) await this.ctx.storage.setAlarm(Date.now() + 45000);
    this.broadcast({ t: 'command', action: 'prepare', position: d.playback.position, nonce, revision: d.playback.revision });
    this.broadcast({ t: 'state', source: d.source, playback: d.playback, serverNow: Date.now() });
    this.broadcast({t:'prepare-progress',ready:0,total:2});this.publishNativeStatus(d);
    return true;
  }
  async stopPlayback(reason = 'pause') {
    const d = await this.ctx.storage.get('room');
    if (!d || (!d.playback.playing && !d.playback.pending && !d.playback.autostart)) return;
    d.playback = { ...d.playback, position: this.nowPosition(d), playing: false, pending: false, autostart: false, startedAt: 0, revision: d.playback.revision + 1, stopReason:reason, readyCount:0 };
    await this.ctx.storage.put('room', d);
    if (this.ctx.storage.deleteAlarm) await this.ctx.storage.deleteAlarm();
    this.broadcast({ t: 'command', action: 'pause', position: d.playback.position, reason, revision: d.playback.revision });
    this.broadcast({ t: 'state', source: d.source, playback: d.playback, serverNow: Date.now() });
  }
  async commitSource(d,source,ws=null,requestId=null){
      for(const watcher of this.sockets()){const attachment=watcher.deserializeAttachment();if(attachment.kind==='desktop')watcher.serializeAttachment({...attachment,nativeStatus:null});}
      d.source = source;
      d.playback = { position: 0, playing: false, pending: false, autostart: !(source.type === 'iframe' && source.format === 'manual'), startedAt: 0, revision: d.playback.revision + 1, selectionRevision: d.playback.revision + 1 };
      await this.ctx.storage.put('room', d);
      if(ws)this.send(ws,{t:'source-ack',requestId:requestId||null,accepted:true});
      this.broadcast({ t: 'state', source, playback: d.playback, serverNow: Date.now() });
      this.broadcast({ t: 'command', action: 'pause', position: 0, revision: d.playback.revision });
      if(d.watchInvitation?.status==='accepted')this.broadcast({t:'watch-invitation',invitation:d.watchInvitation});
      await this.prepareIfPossible();
      if (d.playback.autostart && this.watcherSockets(d.source).size !== 2) this.broadcast({ t: 'notice', message: 'Vidéo partagée. Démarrage automatique dès que les deux lecteurs sont connectés.' });
  }
  currentInvitation(d){const i=d?.watchInvitation;return i&&i.expiresAt>Date.now()?i:null;}
  async webSocketMessage(ws, payload) {
    if (typeof payload !== 'string') return;
    // Audio-only SDP may exceed 12 KB on modern Chromium releases. Reject oversized packets visibly.
    if (payload.length > 96000) {
      this.send(ws, { t: 'signal-error', code: 'message-too-large', message: 'Signal WebRTC trop volumineux.' });
      return;
    }
    let msg;
    try { msg = JSON.parse(payload); } catch { return; }
    if (!msg || typeof msg.t !== 'string') return;
    const a = ws.deserializeAttachment() || {};
    if (!a.authed) {
      if (msg.t !== 'auth' || typeof msg.secret !== 'string' || msg.secret.length !== 48 || !peerPattern.test(msg.peerId || '') ||
        !['app', 'desktop'].includes(msg.kind)) { ws.close(1008, 'Authentification requise'); return; }
      const d = await this.ctx.storage.get('room');
      if (!d || (await hashSecret(msg.secret)) !== d.secretHash) { ws.close(1008, 'Code invalide'); return; }
      if (!this.members().some(p => p.peerId === msg.peerId) && this.members().length >= 2) {
        this.send(ws, { t: 'error', message: 'La salle est déjà occupée par deux personnes.' });
        ws.close(1008, 'Salle complète'); return;
      }
      // A refresh or a duplicate tab can briefly leave two sockets for the SAME participant.
      // Make the newest app/desktop socket authoritative; otherwise signalling can be sent
      // to the old tab while the new one waits indefinitely.
      for (const old of this.sockets()) {
        const oldMeta = old.deserializeAttachment();
        if (old !== ws && oldMeta.peerId === msg.peerId && oldMeta.kind === msg.kind) {
          old.serializeAttachment({ ...oldMeta, authed: false, voiceReady: false, voiceRelay: false });
          try { old.close(4009, 'Session remplacée'); } catch {}
        }
      }
      ws.serializeAttachment({ authed: true, peerId: msg.peerId, kind: msg.kind, watchActive:msg.kind==='app'?msg.watchActive!==false:true, name: String(msg.name || 'Invité').slice(0, 30), voiceReady: false, report: null, readyFor: null, speaking: false, voiceRelay: false });
      this.send(ws, { t: 'welcome', source: d.source, playback: d.playback, peers: this.members(), chat: msg.kind === 'app' ? await this.chatHistory() : [], watchInvitation:this.currentInvitation(d), serverNow: Date.now() });
      this.roster();
      if(msg.kind==='desktop')this.desktopConfig(ws);
      await this.prepareIfPossible();
      return;
    }
    if(!['app','desktop'].includes(a.kind)){ws.close(1008,'Client obsolète');return;}
    if (msg.t === 'chat' && a.kind === 'app') {
      const text = cleanChatText(msg.text);
      if (!text) {
        this.send(ws, { t: 'chat-error', message: 'Message vide ou trop long (800 caractères maximum).' });
        return;
      }
      const now = Date.now();
      const resetWindow = !a.chatWindowStart || now - a.chatWindowStart >= 10000;
      const windowStart = resetWindow ? now : a.chatWindowStart;
      const count = resetWindow ? 1 : (a.chatCount || 0) + 1;
      if (count > 6) {
        this.send(ws, { t: 'chat-error', message: 'Trop de messages. Réessayez dans quelques secondes.' });
        return;
      }
      ws.serializeAttachment({ ...a, chatWindowStart: windowStart, chatCount: count });
      const entry = { id: random(12), peerId: a.peerId, text, at: now };
      const history = await this.chatHistory();
      history.push(entry);
      await this.ctx.storage.put('chat', history.slice(-CHAT_LIMIT));
      // The sender also receives the server-confirmed message, avoiding duplicates on retries.
      for (const other of this.sockets()) {
        if (other.deserializeAttachment()?.kind === 'app') this.send(other, { t: 'chat-message', message: entry });
      }
      return;
    }
    if (msg.t === 'ping') { const current=a.kind==='app'?await this.ctx.storage.get('room'):null;this.send(ws, { t: 'pong', sent: msg.sent, serverNow: Date.now(), peers: this.members(),...(a.kind==='app'?{watchInvitation:this.currentInvitation(current)}:{}) }); if(current?.source?.type==='external')this.send(ws,{t:'desktop-status',readers:this.nativeReaders(current.source,current.playback.nonce)});return; }
    if (msg.t === 'voice-ready' && a.kind === 'app') {
      const ready = msg.ready === true;
      ws.serializeAttachment({ ...a, voiceReady: ready, ...(ready ? {} : {voiceRelay:false,speaking:false}) });
      this.send(ws,{t:'voice-ack',ready});
      if (ready !== a.voiceReady || (!ready && (a.voiceRelay || a.speaking))) this.roster();
      return;
    }
    if (msg.t === 'duck-settings' && a.kind === 'app') {
      this.broadcast({ t: 'duck-settings', peerId: a.peerId,
        level: Math.max(0, Math.min(100, Number(msg.level) || 25)),
        normal: Math.max(0, Math.min(100, Number(msg.normal) || 75)), enabled: !!msg.enabled }, ws);
      return;
    }
    if (msg.t === 'speaking' && a.kind === 'app') {
      if (typeof msg.active !== 'boolean') return;
      ws.serializeAttachment({ ...a, speaking: msg.active });
      this.broadcast({ t: 'speaking', peerId: a.peerId, active: msg.active }, ws); return;
    }
    if (msg.t === 'voice-reset' && a.kind === 'app') {
      // For a coordinated mode switch, clear both relay flags before either client retries.
      if (typeof msg.relay === 'boolean') {
        for (const other of this.sockets()) {const b=other.deserializeAttachment();if(b.kind==='app')other.serializeAttachment({...b,voiceRelay:false,audioWindowStart:0,audioPackets:0});}
        this.roster();
      }
      this.broadcast({t:'voice-reset',from:a.peerId,relay:msg.relay===true},ws);
      return;
    }
    if (msg.t === 'voice-relay' && a.kind === 'app') {
      const enabled = msg.enabled === true && a.voiceReady === true;
      ws.serializeAttachment({ ...a, voiceRelay: enabled, audioWindowStart: 0, audioPackets: 0 });
      this.send(ws, {t:'voice-relay-ack',enabled});
      this.broadcast({ t: 'voice-relay', from: a.peerId, enabled }, ws);
      this.roster();
      return;
    }
    if (msg.t === 'voice-pcm' && a.kind === 'app' && a.voiceReady && a.voiceRelay) {
      // Telephony PCM, mono 16-bit / 16 kHz; no persistence or recording on the server.
      if (typeof msg.data !== 'string' || msg.data.length > 8500 || msg.data.length < 2 ||
          !/^[A-Za-z0-9+/]+={0,2}$/.test(msg.data)) return;
      const now = Date.now();
      const count = (now - (a.audioWindowStart || 0) >= 1000) ? 1 : (a.audioPackets || 0) + 1;
      if (count > 16) return;
      ws.serializeAttachment({ ...a, audioWindowStart: count === 1 ? now : a.audioWindowStart, audioPackets: count });
      for (const other of this.sockets()) {
        const b = other.deserializeAttachment();
        if (b.kind === 'app' && b.peerId !== a.peerId && b.voiceReady && b.voiceRelay) {
          this.send(other, {t:'voice-pcm',from:a.peerId,data:msg.data});
        }
      }
      return;
    }
    if (msg.t === 'signal' && a.kind === 'app') {
      const kind = msg.signal?.type;
      if (!peerPattern.test(msg.to || '') || !['offer', 'answer', 'ice'].includes(kind)) {
        this.send(ws, {t:'signal-error',code:'invalid-signal',message:'Signal WebRTC invalide.'});
        return;
      }
      if ((kind === 'offer' || kind === 'answer') &&
          (typeof msg.signal.sdp !== 'string' || msg.signal.sdp.length > 82000)) {
        this.send(ws, {t:'signal-error',code:'invalid-sdp',message:'Description WebRTC invalide.'});
        return;
      }
      let sent = 0;
      for (const other of this.sockets()) {
        const b = other.deserializeAttachment();
        if (b.kind === 'app' && b.peerId === msg.to) {
          this.send(other, { t: 'signal', from: a.peerId, signal: msg.signal });
          sent++;
        }
      }
      this.send(ws,{t:'signal-ack',kind,delivered:sent>0});
      if (!sent) this.send(ws,{t:'signal-error',code:'peer-unavailable',message:'Autre navigateur indisponible pour la voix.'});
      return;
    }
    let d = await this.ctx.storage.get('room');
    if (!d) return;
    // An invitation is room-wide and independent of playback participation. Nothing
    // changes in the shared player until the invited person accepts the exact id.
    if(msg.t==='watch-invite'&&a.kind==='app'){
      const source=cleanSource(msg.source),id=msg.id;
      if(!source||!/^https:/.test(source.url)||typeof id!=='string'||!peerPattern.test(id)){this.send(ws,{t:'watch-invite-error',id,message:'Lien vidéo invalide.'});return;}
      const recipient=this.members().find(p=>p.app&&p.peerId!==a.peerId);
      if(!recipient){this.send(ws,{t:'watch-invite-error',id,message:'Votre partenaire n’est pas connecté.'});return;}
      d.watchInvitation={id,from:a.peerId,to:recipient.peerId,source,status:'pending',expiresAt:Date.now()+120000};
      await this.ctx.storage.put('room',d);this.broadcast({t:'watch-invitation',invitation:d.watchInvitation});return;
    }
    if(msg.t==='watch-answer'&&a.kind==='app'){
      const i=this.currentInvitation(d);
      if(!i||i.status!=='pending'||i.id!==msg.id||!(a.peerId===i.to||a.peerId===i.from&&msg.accept===false)||typeof msg.accept!=='boolean'){this.send(ws,{t:'watch-invite-error',id:msg.id,message:'Cette invitation n’est plus disponible.'});return;}
      if(msg.accept&&!this.members().some(p=>p.app&&p.peerId===i.from)){this.send(ws,{t:'watch-invite-error',id:msg.id,message:'Votre partenaire n’est plus connecté.'});return;}
      if(!msg.accept){d.watchInvitation={...i,status:'declined'};await this.ctx.storage.put('room',d);this.broadcast({t:'watch-invitation',invitation:d.watchInvitation});return;}
      d.watchInvitation={...i,status:'accepted',expiresAt:Date.now()+120000};
      await this.commitSource(d,i.source);return;
    }
    // Solo is a playback preference, not a room disconnect. Chat and voice remain authorised.
    if (msg.t === 'watch-mode' && a.kind === 'app' && typeof msg.active === 'boolean') {
      const wasActive=a.watchActive!==false;
      if(wasActive===msg.active)return;
      ws.serializeAttachment({...a,watchActive:msg.active,readyFor:null,report:null});
      if(wasActive&&!msg.active&&(d.playback.playing||d.playback.pending||d.playback.autostart))await this.stopPlayback('mode solo');
      if(msg.active)await this.prepareIfPossible();
      d=await this.ctx.storage.get('room');
      this.send(ws,{t:'state',source:d.source,playback:d.playback,serverNow:Date.now()});
      return;
    }
    if(msg.t==='native-status'&&a.kind==='desktop'&&d.source?.type==='external'){
      if(this.watcherSockets(d.source).get(a.peerId)!==ws)return;
      if(d.playback.pending&&msg.nonce!==d.playback.nonce)return;
      const phases=['searching','loading','metadata','warmup','seeking','ready','playing','paused','blocked','key','error','no_frame','source_mismatch','frame_error','no_video','video_hidden','embed_wait'];
      if(!phases.includes(msg.phase))return;
      const state=Number.isInteger(msg.readyState)&&msg.readyState>=0&&msg.readyState<=4?msg.readyState:null;
      const ahead=Math.max(0,Math.min(120,Number(msg.ahead)||0));
      const nativeVersion=typeof msg.nativeVersion==='string'&&/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(msg.nativeVersion)?msg.nativeVersion:null;
      ws.serializeAttachment({...a,nativeStatus:{phase:msg.phase,readyState:state,ahead,at:Date.now(),nativeVersion}});
      this.publishNativeStatus(d);return;
    }
    if(['source','intent','ready','report'].includes(msg.t)&&(a.watchActive===false||this.sockets().some(other=>{const b=other.deserializeAttachment();return b.kind==='app'&&b.peerId===a.peerId&&b.watchActive===false;})))return;
    if (msg.t === 'source' && ['app', 'desktop'].includes(a.kind)) {
      const source = cleanSource(msg.source);
      if (!source) { this.send(ws, { t: 'source-ack',requestId:msg.requestId||null,accepted:false,error:'Lien vidéo non compatible.' }); return; }
      d.watchInvitation=null;
      await this.commitSource(d,source,ws,msg.requestId);
      return;
    }
    if (msg.t === 'intent' && ['play', 'pause', 'seek'].includes(msg.action)) {
      if(d.source?.type==='iframe' && d.source.format==='manual')return;
      if (msg.action === 'pause') { await this.stopPlayback('pause'); return; }
      if (msg.action === 'seek' && Number.isFinite(msg.position) && msg.position >= 0 && msg.position <= 86400) {
        d.playback = { ...d.playback, position: msg.position, playing: false, pending: false, autostart: false, startedAt: 0, revision: d.playback.revision + 1 };
        await this.ctx.storage.put('room', d);
        this.broadcast({ t: 'command', action: 'seek', position: msg.position, revision: d.playback.revision });
        this.broadcast({ t: 'state', source: d.source, playback: d.playback, serverNow: Date.now() });
        return;
      }
      if (msg.action === 'play' && d.source && !d.playback.playing) {
        d.playback.autostart = true;
        await this.ctx.storage.put('room', d);
        if (!(await this.prepareIfPossible())) this.broadcast({ t: 'notice', message: 'Reprise demandée : attente des deux lecteurs.' });
        return;
      }
    }
    if (msg.t === 'ready' && d.playback.pending && msg.nonce === d.playback.nonce) {
      const needed = this.watcherSockets(d.source);
      if (needed.get(a.peerId) !== ws) return;
      ws.serializeAttachment({ ...a, readyFor: msg.nonce });
      d.playback.readyCount=[...needed.values()].filter(s=>s.deserializeAttachment()?.readyFor===msg.nonce).length;
      this.broadcast({t:'prepare-progress',ready:d.playback.readyCount,total:2});this.publishNativeStatus(d);
      if (needed.size === 2 && d.playback.readyCount===2) {
        const startAt = Date.now() + 550; // short, scheduled start after both confirm readiness
        d.playback = { ...d.playback, pending: false, playing: true, autostart: false, startedAt: startAt };
        await this.ctx.storage.put('room', d);
        if (this.ctx.storage.deleteAlarm) await this.ctx.storage.deleteAlarm();
        this.broadcast({ t: 'command', action: 'playAt', position: d.playback.position, startAt, revision: d.playback.revision });
        this.broadcast({ t: 'state', source: d.source, playback: d.playback, serverNow: Date.now() });
      }else await this.ctx.storage.put('room',d);
      return;
    }
    if (msg.t === 'report') {
      const watchers = this.watcherSockets(d.source);
      if (watchers.get(a.peerId) !== ws) return;
      if (!Number.isFinite(msg.position) || msg.position < 0 || msg.position > 86400) return;
      const r = { position: msg.position, bufferedAhead: Math.max(0, Math.min(120, Number(msg.bufferedAhead) || 0)),
        stalled: !!msg.stalled, ready: !!msg.ready, at: Date.now() };
      ws.serializeAttachment({ ...a, report: r });
      if (d.playback.playing && Date.now() > d.playback.startedAt + (d.source?.type==='external'?NATIVE_CONFIG.stallGraceMs:700) && (r.stalled || (!r.ready && r.bufferedAhead < 0.5))) {
        await this.stopPlayback('buffering'); return;
      }
      if (d.playback.playing && Date.now() > d.playback.startedAt + (d.source?.type==='external'?NATIVE_CONFIG.stallGraceMs+500:1300)) {
        const expected = this.nowPosition(d);
        if (Math.abs(r.position - expected) > 0.65) {
          this.send(ws, { t: 'command', action: 'correct', position: expected, revision: d.playback.revision });
        }
      }
      return;
    }
  }
  async alarm() {
    const d = await this.ctx.storage.get('room');
    if (d?.playback.pending) {
      await this.stopPlayback('préparation expirée');
      this.publishNativeStatus(d);this.broadcast({t:'notice',message:`Préparation annulée après 45 secondes : ${d.playback.readyCount||0}/2 lecteurs prêts. Vérifiez le lecteur et les autorisations de lecture.`});
    }
  }
  async webSocketClose(ws) {
    const a = ws.deserializeAttachment();
    // On compatibility dates before 2026-04-07 the close handshake requires explicit reply.
    // Invalidate the attachment BEFORE broadcasting a roster so no ghost peer is announced.
    if (a?.authed) ws.serializeAttachment({ ...a, authed: false, voiceReady: false, voiceRelay: false });
    try { ws.close(1000, 'Session terminée'); } catch {}
    if (!a?.authed) return;
    const d = await this.ctx.storage.get('room');
    if (d?.playback.playing || d?.playback.pending || d?.playback.autostart) {
      // Only stop shared video when a CURRENT watching socket disappears.
      const watcherKind = d.source?.type === 'external' ? 'desktop' : 'app';
      if (a.kind === watcherKind && a.watchActive!==false && !this.watcherSockets(d.source).has(a.peerId)) await this.stopPlayback('déconnexion');
    }
    this.roster();
  }
  async webSocketError(ws) { await this.webSocketClose(ws); }
}
