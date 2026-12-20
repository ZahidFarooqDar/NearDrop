import { Injectable, signal } from '@angular/core';
import * as Trystero from 'trystero';
import { joinRoom } from 'trystero';

export type Kind = 'phone' | 'tablet' | 'laptop';
export interface Peer { id: string; name: string; kind: Kind; }
export interface Offer { id: string; peerId: string; peerName: string; name: string; size: number; type: string; }
export interface Transfer {
  id: string; peerId: string; peerName: string; name: string; size: number;
  dir: 'send' | 'receive'; progress: number;
  state: 'waiting' | 'active' | 'done' | 'declined' | 'failed'; url?: string;
}
export interface ChatMessage {
  id: string;
  peerId: string;
  peerName: string;
  text: string;
  time: string;
  mine: boolean;
}
export interface RelayStats { open: number; total: number; }

export const MAX_SIZE = 100 * 1024 * 1024;
export const MAX_RECENT_FILES = 5;
export const MAX_CHAT_MESSAGES = 10;

const NAME_STORAGE_KEY = 'neardrop_device_name';
const ADJ = ['Blue', 'Red', 'Green', 'Golden', 'Silver', 'Coral', 'Amber', 'Violet'];
const ANIMAL = ['Fox', 'Owl', 'Panda', 'Otter', 'Falcon', 'Lynx', 'Heron', 'Koala'];
const pick = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)];

// Fast, high-uptime Nostr relays for rapid WebRTC signaling
const NOSTR_RELAYS = [
  'wss://relay.damus.io',
  'wss://nos.lol',
  'wss://relay.primal.net',
  'wss://nostr.wine',
  'wss://relay.nostr.band',
];

const TRACKERS = [
  'wss://tracker.openwebtorrent.com',
  'wss://tracker.webtorrent.dev',
  'wss://tracker.btorrent.xyz',
];

// Multi-port STUN + TCP/UDP TURN fallback for Laptop <-> Phone NAT & Firewall traversal
const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
  {
    urls: [
      'turn:openrelay.metered.ca:80',
      'turn:openrelay.metered.ca:443',
      'turn:openrelay.metered.ca:443?transport=tcp',
      'turns:openrelay.metered.ca:443?transport=tcp',
    ],
    username: 'openrelayproject',
    credential: 'openrelayproject',
  },
  {
    urls: [
      'turn:a.relay.metered.ca:80',
      'turn:a.relay.metered.ca:80?transport=tcp',
      'turn:a.relay.metered.ca:443',
      'turns:a.relay.metered.ca:443?transport=tcp',
    ],
    username: 'openrelayproject',
    credential: 'openrelayproject',
  },
];

function detectKind(): Kind {
  const ua = navigator.userAgent;
  if (/iPad|Tablet/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1)) return 'tablet';
  if (/Mobi|Android|iPhone/i.test(ua)) return 'phone';
  return 'laptop';
}

function loadInitialName(): string {
  try {
    const saved = localStorage.getItem(NAME_STORAGE_KEY)?.replace(/\s+/g, ' ').trim();
    if (saved) return saved.slice(0, 24);
  } catch { /* ignore storage restrictions */ }
  return `${pick(ADJ)} ${pick(ANIMAL)}`;
}

function newTid() {
  const r = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(r, b => b.toString(16).padStart(2, '0')).join('');
}

async function hash(text: string): Promise<string> {
  if (globalThis.crypto?.subtle) {
    const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(d), b => b.toString(16).padStart(2, '0')).join('');
  }
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0') + '0000';
}

function relayStats(): RelayStats | null {
  const T: any = Trystero;
  const fn = T.getRelaySockets ?? T.getTrackerSockets;
  if (typeof fn !== 'function') return null;
  try {
    const socks = Object.values(fn() ?? {}) as WebSocket[];
    return { open: socks.filter(s => s.readyState === 1).length, total: socks.length };
  } catch { return null; }
}

@Injectable({ providedIn: 'root' })
export class TransferService {
  readonly me = signal<{ name: string; kind: Kind }>({ name: loadInitialName(), kind: detectKind() });
  readonly peers = signal<Peer[]>([]);
  readonly offers = signal<Offer[]>([]);
  readonly transfers = signal<Transfer[]>([]);
  readonly messages = signal<ChatMessage[]>([]);
  readonly status = signal<'idle' | 'connecting' | 'ready' | 'error'>('idle');
  readonly roomName = signal('');
  readonly message = signal('');
  readonly slow = signal(false);
  readonly relays = signal<RelayStats | null>(null);
  readonly log = signal<string[]>([]);

  private room: any;
  private sendHelloAction: any;
  private sendOffer: any;
  private sendReply: any;
  private sendChatAction: any;
  private token = 0;
  private slowTimer?: any;
  private pollTimer?: any;
  private helloTimer?: any;
  private msgTimer?: any;
  private wakeLock: any;
  private outgoing = new Map<string, { file: File; peerId: string }>();
  private incoming = new Map<string, string>();

  setDeviceName(rawName: string) {
    const cleaned = rawName.replace(/\s+/g, ' ').trim().slice(0, 24);
    if (!cleaned) return;
    this.me.update(curr => ({ ...curr, name: cleaned }));
    try {
      localStorage.setItem(NAME_STORAGE_KEY, cleaned);
    } catch { /* ignore */ }
    this.note(`Display name updated to ${cleaned}`);
    if (this.room && this.sendHelloAction) {
      try { this.sendHelloAction(this.me()); } catch { /* ignore */ }
    }
  }

  notify(text: string) {
    this.message.set(text);
    clearTimeout(this.msgTimer);
    this.msgTimer = setTimeout(() => this.message.set(''), 4500);
  }

  private note(text: string) {
    console.log('[NearDrop]', text);
    const t = new Date().toLocaleTimeString();
    this.log.update(l => [...l.slice(-24), `${t}  ${text}`]);
  }

  // ---------- discovery ----------

  async joinNearby() {
    const token = ++this.token;
    this.teardown();
    this.status.set('connecting');
    this.roomName.set('');
    let hex: string;
    try {
      const ip = await this.publicIp();
      if (token !== this.token) return;
      hex = await hash('neardrop:' + ip);
      if (token !== this.token) return;
      this.note('Same Wi-Fi mode, public IPv4 detected');
    } catch {
      if (token !== this.token) return;
      this.status.set('error');
      this.note('Could not detect public IPv4');
      this.notify("Couldn't detect your network. Use a room code instead.");
      return;
    }
    this.connect('wifi-' + hex.slice(0, 20));
  }

  join(roomId: string) {
    if (this.room && this.roomName() === roomId) return;
    this.token++;
    this.teardown();
    this.connect(roomId);
  }

  leave() {
    this.token++;
    this.teardown();
    this.status.set('idle');
    this.roomName.set('');
  }

  private async publicIp(): Promise<string> {
    // Strictly query IPv4-only endpoints so phones (IPv6-preferred) and laptops (IPv4-preferred)
    // always compute the exact same 'wifi-<hash>' room ID on the same network.
    const ipv4Sources: [string, 'json' | 'text'][] = [
      ['https://api4.ipify.org?format=json', 'json'],
      ['https://ipv4.icanhazip.com', 'text'],
      ['https://v4.ident.me', 'text'],
      ['https://api.ipify.org?format=json', 'json'],
    ];
    for (const [url, kind] of ipv4Sources) {
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(4500), cache: 'no-store' });
        if (!res.ok) continue;
        const ip = kind === 'json' ? String((await res.json()).ip ?? '').trim() : (await res.text()).trim();
        if (/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) return ip;
      } catch { /* try next IPv4 source */ }
    }
    throw new Error('no ipv4');
  }

  private teardown() {
    try { this.room?.leave(); } catch { /* ignore */ }
    this.room = undefined;
    this.sendHelloAction = undefined;
    this.sendChatAction = undefined;
    clearTimeout(this.slowTimer);
    clearInterval(this.pollTimer);
    clearInterval(this.helloTimer);
    this.slow.set(false);
    this.relays.set(null);
    this.peers.set([]);
    this.offers.set([]);
    this.messages.set([]);
    for (const t of this.transfers()) {
      if (t.url) URL.revokeObjectURL(t.url);
    }
    this.transfers.set([]);
    this.outgoing.clear();
    this.incoming.clear();
    this.updateWakeLock();
  }

  private connect(roomId: string) {
    try {
      this.connectInner(roomId);
    } catch (e) {
      console.error('[NearDrop] connect failed', e);
      this.status.set('error');
      this.note('Setup error: ' + e + '. If it mentions "not iterable", run: npm i trystero@0.24.0 --save-exact');
      this.notify('Connection setup failed. See Connection details.');
    }
  }

  private connectInner(roomId: string) {
    this.roomName.set(roomId);
    this.status.set('connecting');

    const config: any = {
      appId: 'neardrop-app-2026',
      rtcConfig: {
        iceServers: ICE_SERVERS,
        iceCandidatePoolSize: 6,
      },
      relayUrls: NOSTR_RELAYS,
      relayRedundancy: NOSTR_RELAYS.length,
      trackerUrls: TRACKERS,
    };

    let room: any;
    try {
      room = joinRoom(config, roomId);
    } catch (e) {
      console.error('[NearDrop] joinRoom failed', e);
      this.status.set('error');
      this.note('joinRoom failed: ' + e);
      this.notify("Couldn't connect to the signaling service.");
      return;
    }
    this.room = room;
    this.note(`Joined room ${roomId} as ${this.me().name} (${this.me().kind})`);

    if (!Array.isArray(room.makeAction('hello'))) {
      try { room.leave(); } catch { /* ignore */ }
      this.room = undefined;
      this.status.set('error');
      this.note('Wrong Trystero version installed. Run: npm i trystero@0.24.0 --save-exact');
      this.notify('Incompatible Trystero version. See Connection details.');
      return;
    }

    const [sendHello, onHello] = room.makeAction('hello');
    const [sendOffer, onOffer] = room.makeAction('offer');
    const [sendReply, onReply] = room.makeAction('reply');
    const [sendFile, onFile, onProgress] = room.makeAction('file');
    const [sendChat, onChat] = room.makeAction('chat');
    this.sendHelloAction = sendHello;
    this.sendOffer = sendOffer;
    this.sendReply = sendReply;
    this.sendChatAction = sendChat;

    const poll = () => {
      const s = relayStats();
      this.relays.set(s);
      if (this.status() === 'connecting' && (!s || s.open > 0)) {
        this.status.set('ready');
        this.note(s ? `Signaling connected (${s.open}/${s.total} servers)` : 'Signaling started');
      }
    };
    poll();
    this.pollTimer = setInterval(poll, 1200);

    // Broadcast presence every 3 seconds so laptop/phone never miss each other
    this.helloTimer = setInterval(() => {
      try { sendHello(this.me()); } catch { /* ignore */ }
    }, 3000);

    clearTimeout(this.slowTimer);
    this.slowTimer = setTimeout(() => {
      if (!this.peers().length) {
        this.slow.set(true);
        this.note('No devices found after 15 seconds');
      }
    }, 15000);

    room.onPeerJoin((id: string) => {
      this.note('WebRTC peer channel opened with ' + id.slice(0, 6));
      // Multi-burst hello handshake ensures slow-opening desktop channels receive identity
      const greet = () => { try { sendHello(this.me(), id); } catch { /* ignore */ } };
      greet();
      setTimeout(greet, 600);
      setTimeout(greet, 1800);
    });

    room.onPeerLeave((id: string) => {
      this.note('Device left: ' + id.slice(0, 6));
      this.peers.update(l => l.filter(p => p.id !== id));
      this.offers.update(l => l.filter(o => o.peerId !== id));
      this.transfers.update(l => l.map(t =>
        t.peerId === id && (t.state === 'waiting' || t.state === 'active') ? { ...t, state: 'failed' } : t));
      this.updateWakeLock();
    });

    onHello((d: any, id: string) => {
      const name = String(d?.name ?? 'Unknown').slice(0, 40);
      const kind: Kind = d?.kind === 'phone' || d?.kind === 'tablet' ? d.kind : 'laptop';
      const isNew = !this.peers().some(p => p.id === id);
      if (isNew) {
        this.note(`Found ${kind}: ${name}`);
        // Immediately reply so the sender discovers us without waiting for the interval
        try { sendHello(this.me(), id); } catch { /* ignore */ }
      }
      this.peers.update(l => [...l.filter(p => p.id !== id), { id, name, kind }]);
      this.slow.set(false);
    });

    onChat((payload: any, id: string) => {
      const rawText = String(payload?.text ?? '').trim();
      if (!rawText) return;
      const peer = this.peers().find(p => p.id === id);
      const senderName = String(payload?.senderName ?? peer?.name ?? 'Peer').slice(0, 40);
      this.appendChat({
        id: String(payload?.id ?? newTid()),
        peerId: id,
        peerName: senderName,
        text: rawText.slice(0, 500),
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        mine: false,
      });
    });

    onOffer((o: any, id: string) => {
      const peer = this.peers().find(p => p.id === id);
      const size = Number(o?.size);
      if (!o?.id || !Number.isFinite(size) || size < 0) return;
      if (size > MAX_SIZE) { sendReply({ id: o.id, ok: false }, id); return; }
      this.offers.update(l => [...l, {
        id: String(o.id), peerId: id, peerName: peer?.name ?? 'Someone',
        name: String(o.name ?? 'file').slice(0, 200), size, type: String(o.type ?? ''),
      }]);
    });

    onReply(async (r: any, id: string) => {
      const entry = this.outgoing.get(r?.id);
      if (!entry || entry.peerId !== id) return;
      if (!r.ok) { this.patch(r.id, { state: 'declined' }); this.outgoing.delete(r.id); return; }
      this.patch(r.id, { state: 'active', progress: 0 });
      this.updateWakeLock();
      try {
        await sendFile(
          await entry.file.arrayBuffer(), id,
          { tid: r.id, name: entry.file.name, type: entry.file.type },
          (pct: number) => this.patch(r.id, { progress: pct }),
        );
        this.patch(r.id, { state: 'done', progress: 1 });
        this.note('Sent ' + entry.file.name);
      } catch (e) {
        console.error('[NearDrop] send failed', e);
        this.patch(r.id, { state: 'failed' });
        this.note('Send failed');
      }
      this.outgoing.delete(r.id);
      this.updateWakeLock();
    });

    onProgress((pct: number, id: string, meta: any) => {
      const tid = meta?.tid;
      if (!tid || this.incoming.get(tid) !== id) return;
      const t = this.transfers().find(x => x.id === tid);
      if (t && t.state !== 'done') this.patch(tid, { state: 'active', progress: pct });
    });

    onFile((data: ArrayBuffer | Uint8Array, id: string, meta: any) => {
      const tid = meta?.tid;
      if (!tid || this.incoming.get(tid) !== id) return;
      const url = URL.createObjectURL(new Blob([data as BlobPart], { type: String(meta.type || '') }));
      this.patch(tid, { state: 'done', progress: 1, url });
      this.incoming.delete(tid);
      this.note('Received ' + String(meta.name ?? 'file'));
      this.updateWakeLock();
    });
  }

  // ---------- ephemeral chat (keeps last 10 messages per peer) ----------

  sendMessage(rawText: string, targetPeerId?: string) {
    const text = rawText.trim().slice(0, 500);
    if (!text) return;
    if (!this.room || !this.sendChatAction) {
      this.notify('Connect to a room first to send messages.');
      return;
    }
    const id = newTid();
    const myName = this.me().name;
    try {
      if (targetPeerId) {
        this.sendChatAction({ id, senderName: myName, text }, targetPeerId);
      } else {
        this.sendChatAction({ id, senderName: myName, text });
      }
      this.appendChat({
        id,
        peerId: targetPeerId ?? 'all',
        peerName: myName,
        text,
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        mine: true,
      });
    } catch {
      this.notify('Could not send message.');
    }
  }

  clearChat(peerId?: string) {
    if (!peerId) {
      this.messages.set([]);
      return;
    }
    this.messages.update(list => list.filter(m => m.peerId !== peerId));
  }

  private appendChat(msg: ChatMessage) {
    this.messages.update(list => {
      const peerMessages = [...list.filter(m => m.peerId === msg.peerId), msg].slice(-MAX_CHAT_MESSAGES);
      const otherMessages = list.filter(m => m.peerId !== msg.peerId);
      return [...otherMessages, ...peerMessages];
    });
  }

  // ---------- transfers (keeps up to 5 recent files per peer; oldest auto-removed) ----------

  send(peer: Peer, file: File) {
    if (!this.room) { this.notify('Not connected yet.'); return; }
    if (file.size > MAX_SIZE) {
      const mb = (file.size / (1024 * 1024)).toFixed(1);
      this.notify(`⚠️ "${file.name}" is ${mb} MB. NearDrop supports files up to 100 MB—please choose a smaller file or compress it first.`);
      return;
    }
    if (file.size === 0) {
      this.notify(`⚠️ "${file.name}" is empty (0 KB) and can't be sent.`);
      return;
    }
    const id = newTid();
    this.outgoing.set(id, { file, peerId: peer.id });
    this.pushTransfer({
      id, peerId: peer.id, peerName: peer.name, name: file.name, size: file.size,
      dir: 'send', progress: 0, state: 'waiting',
    });
    this.sendOffer({ id, name: file.name, size: file.size, type: file.type }, peer.id);
  }

  respond(o: Offer, ok: boolean) {
    this.offers.update(l => l.filter(x => x.id !== o.id));
    this.sendReply({ id: o.id, ok }, o.peerId);
    if (ok) {
      this.incoming.set(o.id, o.peerId);
      this.pushTransfer({
        id: o.id, peerId: o.peerId, peerName: o.peerName, name: o.name, size: o.size,
        dir: 'receive', progress: 0, state: 'waiting',
      });
    }
  }

  private pushTransfer(item: Transfer) {
    this.transfers.update(list => {
      const forPeer = [item, ...list.filter(t => t.peerId === item.peerId)];
      const keptForPeer = forPeer.slice(0, MAX_RECENT_FILES);
      const evicted = forPeer.slice(MAX_RECENT_FILES);
      for (const old of evicted) {
        if (old.url) URL.revokeObjectURL(old.url);
        this.outgoing.delete(old.id);
        this.incoming.delete(old.id);
      }
      const others = list.filter(t => t.peerId !== item.peerId);
      return [...keptForPeer, ...others];
    });
  }

  private patch(id: string, changes: Partial<Transfer>) {
    this.transfers.update(l => l.map(t => (t.id === id ? { ...t, ...changes } : t)));
  }

  private async updateWakeLock() {
    const busy = this.transfers().some(t => t.state === 'active');
    try {
      if (busy && !this.wakeLock && 'wakeLock' in navigator) {
        this.wakeLock = await (navigator as any).wakeLock.request('screen');
        this.wakeLock.addEventListener?.('release', () => (this.wakeLock = undefined));
      } else if (!busy && this.wakeLock) {
        await this.wakeLock.release();
        this.wakeLock = undefined;
      }
    } catch { /* not supported or denied */ }
  }
}