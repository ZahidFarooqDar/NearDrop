import { Component, ElementRef, OnDestroy, OnInit, ViewChild, inject, signal } from '@angular/core';
import { Peer, Transfer, TransferService } from './transfer.service';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no look-alike characters

@Component({
  selector: 'app-root',
  standalone: true,
  template: `
    <div class="bg"></div>
    <main>
      <header>
        <div class="logo">
          <svg class="brand-icon" viewBox="0 0 40 40" fill="none" aria-hidden="true">
            <defs>
              <linearGradient id="ndGrad" x1="4" y1="4" x2="36" y2="36" gradientUnits="userSpaceOnUse">
                <stop stop-color="#8b7bff"/>
                <stop offset="1" stop-color="#22d3ee"/>
              </linearGradient>
            </defs>
            <rect width="40" height="40" rx="12" fill="url(#ndGrad)" fill-opacity="0.16"/>
            <rect x="0.75" y="0.75" width="38.5" height="38.5" rx="11.25" stroke="url(#ndGrad)" stroke-opacity="0.5" stroke-width="1.5"/>
            <circle cx="20" cy="20" r="13" stroke="url(#ndGrad)" stroke-width="1.6" stroke-dasharray="4 3" opacity="0.75"/>
            <circle cx="20" cy="20" r="8" stroke="url(#ndGrad)" stroke-width="1.8"/>
            <path d="M16.5 23.5L23.5 16.5M23.5 16.5H17.5M23.5 16.5V22.5" stroke="#eef0ff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
          <span>NearDrop</span>
        </div>
        <div class="me">You are <b>{{ svc.me.name }}</b></div>
      </header>

      <section class="hero">
        <h1>Send files to devices around you</h1>
        <p>Open NearDrop on two devices, tap one, and pick a file. It goes straight from device to device, up to 100 MB.</p>
      </section>

      <div class="tabs">
        <button [class.on]="mode() === 'nearby'" (click)="setMode('nearby')">Same Wi-Fi</button>
        <button [class.on]="mode() === 'code'" (click)="setMode('code')">Room code</button>
      </div>

      @if (mode() === 'code') {
        <div class="card code">
          <input maxlength="8" placeholder="Enter a code" [value]="code" autocapitalize="characters"
                 autocomplete="off" spellcheck="false"
                 (input)="onCodeInput($event)" (keyup.enter)="joinCode()">
          <button class="pri" [disabled]="isJoined()" (click)="joinCode()">{{ isJoined() ? 'Joined' : 'Join room' }}</button>
          <button (click)="newCode()">New code</button>
        </div>
      }

      @if (svc.roomName()) {
        <div class="card conn">
          <span class="dot" [class.on]="svc.status() === 'ready'" [class.found]="svc.peers().length > 0"></span>
          <div class="ct">
            <b>{{ svc.status() === 'ready' ? 'Connected to' : 'Connecting to' }} {{ roomLabel() }}</b>
            <span>{{ svc.peers().length }} {{ svc.peers().length === 1 ? 'device' : 'devices' }} found</span>
          </div>
          @if (isCodeRoom()) {
            <div class="btns">
              <button (click)="copy()">Copy link</button>
              <button (click)="leaveRoom()">Leave</button>
            </div>
          }
        </div>
      }

      @for (o of svc.offers(); track o.id) {
        <div class="card offer">
          <div><b>{{ o.peerName }}</b> wants to send you a file<br><span>{{ o.name }} · {{ fmt(o.size) }}</span></div>
          <div class="btns">
            <button (click)="svc.respond(o, false)">Decline</button>
            <button class="pri" (click)="svc.respond(o, true)">Accept</button>
          </div>
        </div>
      }

      <div class="card stage">
        <div class="radar">
          <div class="ring r1"></div><div class="ring r2"></div><div class="ring r3"></div>
          <div class="sweep"></div>
          <div class="you">{{ icon(svc.me.kind) }}</div>
          @for (p of svc.peers(); track p.id; let i = $index) {
            <button class="peer" [style.left]="pos(i).x" [style.top]="pos(i).y" [style.--h]="hue(p.name)"
                    (click)="choose(p)" (dragover)="$event.preventDefault()" (drop)="drop($event, p)">
              <span class="av">{{ icon(p.kind) }}</span>
              <span class="pn">{{ p.name }}</span>
            </button>
          }
        </div>
        <p class="hint">
          @if (svc.peers().length) { Tap a device to choose a file, or drop a file onto it. }
          @else if (svc.status() === 'connecting') { Connecting… }
          @else if (svc.status() === 'idle') { Enter a room code and tap Join room. }
          @else if (svc.status() === 'error') { Couldn’t connect. Try a room code instead. }
          @else { Looking for devices. Open NearDrop on another device{{ mode() === 'code' ? ' and join the same code' : ' on this Wi-Fi' }}. }
        </p>
      </div>

      <!-- Ephemeral P2P Chat (automatically keeps only the last 10 messages) -->
      @if (svc.peers().length || svc.messages().length) {
        <div class="card chat">
          <div class="chat-hd">
            <div>
              <h3>Quick Chat</h3>
              <span>Peer-to-peer · keeps only last 10 messages</span>
            </div>
            @if (svc.messages().length) {
              <button class="mini" (click)="svc.clearChat()">Clear</button>
            }
          </div>

          @if (svc.messages().length) {
            <div class="chat-feed">
              @for (m of svc.messages(); track m.id) {
                <div class="msg" [class.mine]="m.mine">
                  <div class="msg-meta">{{ m.mine ? 'You' : m.peerName }} · {{ m.time }}</div>
                  <div class="msg-bubble">{{ m.text }}</div>
                </div>
              }
            </div>
          }

          <div class="chat-bar">
            <input maxlength="500" placeholder="Send a quick note or link to connected devices…"
                   [value]="chatDraft" (input)="onChatInput($event)" (keyup.enter)="submitChat()">
            <button class="pri" [disabled]="!chatDraft.trim() || !svc.peers().length" (click)="submitChat()">Send</button>
          </div>
        </div>
      }

      @if (svc.slow() && !svc.peers().length) {
        <div class="card help">
          <h3>Not finding anything?</h3>
          <p class="why">{{ helpText() }}</p>
          <ul>
            <li>Use <b>Room code</b> with the exact same code on both devices.</li>
            <li>Turn off VPNs, ad blockers and privacy extensions on both devices.</li>
            <li>Try a phone hotspot. Some Wi-Fi networks isolate devices from each other.</li>
            <li>Keep this page open and in the foreground on both devices.</li>
          </ul>
        </div>
      }

      @if (svc.transfers().length) {
        <div class="card list">
          <h3>Transfers</h3>
          @for (t of svc.transfers(); track t.id) {
            <div class="tr">
              <div class="ti">{{ t.dir === 'send' ? '↑' : '↓' }}</div>
              <div class="tm">
                <div class="tn">{{ t.name }}</div>
                <div class="ts">{{ t.dir === 'send' ? 'To' : 'From' }} {{ t.peerName }} · {{ fmt(t.size) }} · {{ label(t) }}</div>
                <div class="bar"><i [style.width.%]="t.progress * 100"></i></div>
              </div>
              @if (t.url) { <a class="pri" [href]="t.url" [download]="t.name">Save</a> }
            </div>
          }
        </div>
      }

      <details class="card diag">
        <summary>Connection details</summary>
        <div class="kv"><span>Room</span><b>{{ svc.roomName() || 'none' }}</b></div>
        <div class="kv"><span>Signaling servers</span>
          <b>@if (svc.relays(); as r) { {{ r.open }} of {{ r.total }} connected } @else { unknown }</b></div>
        <div class="kv"><span>Devices found</span><b>{{ svc.peers().length }}</b></div>
        <div class="log">
          @for (l of svc.log(); track $index) { <div>{{ l }}</div> }
        </div>
      </details>

      <!-- How to use & FAQ -->
      <details class="card diag">
        <summary>How to use &amp; FAQ</summary>
        <div class="faq-list">
          <div class="faq-item">
            <b>How do I send a file or message?</b>
            <p>Open NearDrop on both devices. Either stay on <b>Same Wi-Fi</b> or switch to <b>Room code</b> and share the link/code. Tap a radar icon (or drag &amp; drop a file onto it) to send up to 100 MB, or use <b>Quick Chat</b> to share text and links.</p>
          </div>
          <div class="faq-item">
            <b>Are my files and messages stored on a server?</b>
            <p>No. Transfers and chat messages travel directly browser-to-browser via encrypted WebRTC data channels. Chat automatically deletes anything older than the last 10 messages and clears completely when you leave.</p>
          </div>
          <div class="faq-item">
            <b>Why don’t devices appear on Same Wi-Fi?</b>
            <p>Public, office, or hotel Wi-Fi networks often enable client isolation, or devices may use VPNs/Private Relay. Switch to <b>Room code</b> and join the same code to connect across any network.</p>
          </div>
          <div class="faq-item">
            <b>What is the maximum file size?</b>
            <p>Each transfer supports up to <b>100 MB</b> so mobile and desktop browsers stay fast and stable without running out of memory.</p>
          </div>
        </div>
      </details>

      <!-- Developer & Custom Website Contact -->
      <div class="card dev">
        <div class="dev-info">
          <span class="badge">Built by Zahid Farooq</span>
          <h3>Need a custom web app or website?</h3>
          <p>Looking to build a modern website, SaaS product, or real-time web application? Explore my portfolio or reach out directly.</p>
        </div>
        <div class="btns">
          <a class="pri" href="https://zahidfarooq.netlify.app/" target="_blank" rel="noopener noreferrer">Portfolio &amp; Contact</a>
        </div>
      </div>

      <p class="foot">
        Encrypted in transit. Files are sent directly between devices whenever the network allows it ·
        <a href="https://zahidfarooq.netlify.app/" target="_blank" rel="noopener noreferrer">zahidfarooq.netlify.app</a>
      </p>
    </main>

    @if (svc.message()) { <div class="toast" role="status">{{ svc.message() }}</div> }
    <input #fi type="file" hidden (change)="onPick($event)">
  `,
  styles: [`
    :host { display: block; min-height: 100vh; color: #eef0ff; }
    .bg { position: fixed; inset: 0; z-index: -1; background:
      radial-gradient(60% 50% at 12% 8%, #4c2fd6 0, transparent 60%),
      radial-gradient(50% 45% at 92% 18%, #0e9fc4 0, transparent 60%),
      radial-gradient(60% 55% at 50% 105%, #b5238f 0, transparent 58%), #0b0d1f; }
    main { max-width: 720px; margin: 0 auto; padding: 20px 16px 40px; }
    header { display: flex; justify-content: space-between; align-items: center; }
    .logo { display: flex; align-items: center; gap: 10px; font-weight: 700; font-size: 20px; letter-spacing: -.3px; }
    .brand-icon { width: 32px; height: 32px; flex: none; filter: drop-shadow(0 4px 12px rgba(124,92,255,.35)); }
    .me { font-size: 13px; padding: 6px 12px; border-radius: 99px; background: rgba(255,255,255,.09); }
    .hero { text-align: center; margin: 30px 0 18px; }
    h1 { font-size: clamp(28px, 6vw, 44px); line-height: 1.1; margin: 0 0 12px; letter-spacing: -.5px; }
    .hero p { margin: 0 auto; max-width: 480px; color: #bcc1e4; line-height: 1.5; }
    .tabs { display: flex; gap: 8px; justify-content: center; margin: 18px 0; }
    button, .pri { font: inherit; cursor: pointer; border: 1px solid rgba(255,255,255,.16); background: rgba(255,255,255,.08); color: inherit; padding: 9px 16px; border-radius: 12px; text-decoration: none; transition: background .15s, filter .15s; display: inline-flex; align-items: center; justify-content: center; }
    button:hover { background: rgba(255,255,255,.16); }
    button.mini { padding: 4px 10px; font-size: 12px; border-radius: 8px; }
    .tabs .on, .pri { background: linear-gradient(135deg, #7c5cff, #1fb6e0); border-color: transparent; font-weight: 600; }
    .pri:hover, .tabs .on:hover { filter: brightness(1.12); background: linear-gradient(135deg, #7c5cff, #1fb6e0); }
    button:disabled { cursor: not-allowed; opacity: .55; filter: none; }
    button:disabled:hover { filter: none; }
    button:focus-visible, a:focus-visible, input:focus-visible, summary:focus-visible { outline: 2px solid #22d3ee; outline-offset: 2px; }
    .card { background: rgba(255,255,255,.06); border: 1px solid rgba(255,255,255,.11); border-radius: 20px; padding: 16px; backdrop-filter: blur(14px); margin-bottom: 14px; }
    .code { display: flex; gap: 8px; flex-wrap: wrap; }
    .code input { flex: 1; min-width: 130px; font: inherit; letter-spacing: 3px; text-align: center; padding: 9px; border-radius: 12px; border: 1px solid rgba(255,255,255,.2); background: rgba(0,0,0,.25); color: inherit; }
    .conn { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; padding: 12px 16px; }
    .dot { width: 12px; height: 12px; border-radius: 50%; background: #e0a526; flex: none; }
    .dot.on { background: #35d07f; box-shadow: 0 0 0 4px rgba(53,208,127,.2); }
    .dot.found { background: #22d3ee; box-shadow: 0 0 0 4px rgba(34,211,238,.25); }
    .ct { flex: 1; min-width: 150px; display: flex; flex-direction: column; gap: 2px; }
    .ct span { font-size: 13px; color: #bcc1e4; }
    .offer { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; border-color: #7c5cff; }
    .offer span { color: #bcc1e4; font-size: 13px; }
    .btns { display: flex; gap: 8px; }
    .stage { padding: 20px 12px 12px; }
    .radar { position: relative; width: min(100%, 430px); aspect-ratio: 1; margin: 0 auto; }
    .ring { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); border: 1px dashed rgba(255,255,255,.2); border-radius: 50%; }
    .r1 { width: 30%; height: 30%; } .r2 { width: 62%; height: 62%; } .r3 { width: 94%; height: 94%; }
    .sweep { position: absolute; inset: 3%; border-radius: 50%; background: conic-gradient(from 0deg, rgba(34,211,238,.32), transparent 22%); animation: spin 4s linear infinite; }
    @keyframes spin { to { transform: rotate(360deg); } }
    @keyframes pulse { from { box-shadow: 0 0 0 0 rgba(124,92,255,.55); } to { box-shadow: 0 0 0 26px rgba(124,92,255,0); } }
    .you { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); width: 66px; height: 66px; border-radius: 50%; display: grid; place-items: center; font-size: 28px; background: linear-gradient(135deg, #7c5cff, #1fb6e0); animation: pulse 2s ease-out infinite; }
    .peer { position: absolute; transform: translate(-50%, -50%); background: none; border: 0; padding: 0; display: flex; flex-direction: column; align-items: center; gap: 5px; }
    .peer:hover { background: none; }
    .av { width: 58px; height: 58px; border-radius: 50%; display: grid; place-items: center; font-size: 26px; background: hsl(var(--h), 70%, 52%); box-shadow: 0 6px 18px rgba(0,0,0,.35); transition: transform .15s; }
    .peer:hover .av { transform: scale(1.12); }
    .pn { font-size: 12px; background: rgba(0,0,0,.4); padding: 3px 9px; border-radius: 99px; white-space: nowrap; }
    .hint { text-align: center; color: #bcc1e4; margin: 12px 0 4px; font-size: 14px; }

    /* Chat styles */
    .chat-hd { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 10px; }
    .chat-hd h3 { margin: 0; font-size: 16px; }
    .chat-hd span { font-size: 12px; color: #bcc1e4; }
    .chat-feed { display: flex; flex-direction: column; gap: 8px; max-height: 220px; overflow-y: auto; padding: 4px 2px 10px; }
    .msg { display: flex; flex-direction: column; align-items: flex-start; max-width: 85%; }
    .msg.mine { align-self: flex-end; align-items: flex-end; }
    .msg-meta { font-size: 11px; color: #9ea5cf; margin-bottom: 3px; padding: 0 4px; }
    .msg-bubble { background: rgba(255,255,255,.1); border: 1px solid rgba(255,255,255,.12); padding: 8px 12px; border-radius: 14px 14px 14px 4px; font-size: 14px; line-height: 1.4; word-break: break-word; }
    .msg.mine .msg-bubble { background: linear-gradient(135deg, rgba(124,92,255,.45), rgba(31,182,224,.45)); border-color: rgba(124,92,255,.5); border-radius: 14px 14px 4px 14px; }
    .chat-bar { display: flex; gap: 8px; }
    .chat-bar input { flex: 1; min-width: 0; font: inherit; font-size: 14px; padding: 9px 12px; border-radius: 12px; border: 1px solid rgba(255,255,255,.2); background: rgba(0,0,0,.25); color: inherit; }

    .help h3, .list h3 { margin: 0 0 10px; font-size: 16px; }
    .help { border-color: #e0a526; }
    .why { margin: 0 0 8px; font-weight: 600; font-size: 14px; }
    .help ul { margin: 0; padding-left: 18px; color: #d6d9f2; font-size: 14px; line-height: 1.6; }
    .tr { display: flex; align-items: center; gap: 12px; padding: 10px 0; border-top: 1px solid rgba(255,255,255,.08); }
    .ti { width: 34px; height: 34px; border-radius: 10px; display: grid; place-items: center; background: rgba(124,92,255,.3); font-weight: 700; }
    .tm { flex: 1; min-width: 0; }
    .tn { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .ts { font-size: 12px; color: #bcc1e4; margin: 2px 0 6px; }
    .bar { height: 6px; border-radius: 3px; background: rgba(255,255,255,.12); overflow: hidden; }
    .bar i { display: block; height: 100%; background: linear-gradient(90deg, #7c5cff, #22d3ee); transition: width .2s; }
    .diag { font-size: 13px; padding: 12px 16px; }
    .diag summary { cursor: pointer; color: #bcc1e4; font-weight: 600; }
    .kv { display: flex; justify-content: space-between; gap: 12px; padding: 6px 0; border-bottom: 1px solid rgba(255,255,255,.07); }
    .kv span { color: #bcc1e4; }
    .kv b { font-weight: 600; text-align: right; word-break: break-all; }
    .log { margin-top: 8px; max-height: 160px; overflow: auto; font: 12px/1.5 ui-monospace, Consolas, monospace; color: #bcc1e4; }

    /* FAQ & Developer section */
    .faq-list { margin-top: 10px; display: flex; flex-direction: column; gap: 10px; }
    .faq-item { padding-top: 10px; border-top: 1px solid rgba(255,255,255,.08); }
    .faq-item b { display: block; color: #eef0ff; margin-bottom: 4px; font-size: 14px; }
    .faq-item p { margin: 0; color: #bcc1e4; line-height: 1.5; font-size: 13px; }
    .dev { display: flex; justify-content: space-between; align-items: center; gap: 16px; flex-wrap: wrap; border-color: rgba(34,211,238,.28); }
    .dev-info { flex: 1; min-width: 220px; }
    .badge { display: inline-block; font-size: 11px; font-weight: 600; color: #22d3ee; background: rgba(34,211,238,.12); padding: 3px 9px; border-radius: 99px; margin-bottom: 6px; }
    .dev h3 { margin: 0 0 4px; font-size: 16px; }
    .dev p { margin: 0; font-size: 13px; color: #bcc1e4; line-height: 1.45; }

    .foot { text-align: center; color: #8d92b8; font-size: 13px; margin-top: 22px; line-height: 1.5; }
    .foot a { color: #bcc1e4; text-decoration: underline; }
    .foot a:hover { color: #22d3ee; }
    .toast { position: fixed; left: 50%; bottom: 22px; transform: translateX(-50%); background: #1b1f3d; border: 1px solid #7c5cff; padding: 11px 18px; border-radius: 14px; max-width: 90%; z-index: 20; }
    @media (prefers-reduced-motion: reduce) { .sweep, .you { animation: none; } }
  `]
})
export class AppComponent implements OnInit, OnDestroy {
  svc = inject(TransferService);
  mode = signal<'nearby' | 'code'>('nearby');
  code = '';
  chatDraft = '';
  private target?: Peer;
  @ViewChild('fi') fi!: ElementRef<HTMLInputElement>;

  ngOnInit() {
    const room = new URLSearchParams(location.search).get('room');
    if (room) {
      this.mode.set('code');
      this.code = room.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
      this.joinCode();
    } else {
      this.svc.joinNearby();
    }
  }

  ngOnDestroy() { this.svc.leave(); }

  setMode(m: 'nearby' | 'code') {
    if (m === this.mode()) return;
    this.mode.set(m);
    if (m === 'nearby') {
      this.syncUrl(null);
      this.svc.joinNearby();
    } else if (this.code.length >= 4) {
      this.joinCode();
    } else {
      this.svc.leave(); // wait for the user to enter a code
    }
  }

  onCodeInput(e: Event) {
    this.code = (e.target as HTMLInputElement).value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  }

  onChatInput(e: Event) {
    this.chatDraft = (e.target as HTMLInputElement).value;
  }

  submitChat() {
    if (!this.chatDraft.trim()) return;
    this.svc.sendMessage(this.chatDraft);
    this.chatDraft = '';
  }

  /** True when we are already connected to the code currently typed in the box. */
  isJoined() {
    return this.svc.status() !== 'idle' && this.svc.status() !== 'error'
      && this.svc.roomName() === 'code-' + this.code.trim();
  }

  isCodeRoom() { return this.svc.roomName().startsWith('code-'); }

  joinCode() {
    const c = this.code.trim();
    if (c.length < 4) { this.svc.notify('Enter a code with at least 4 characters.'); return; }
    if (this.isJoined()) return;
    this.svc.join('code-' + c);
    this.syncUrl(c); // address bar becomes ...?room=CODE so the page can be shared or reloaded
  }

  newCode() {
    const r = crypto.getRandomValues(new Uint8Array(6));
    this.code = Array.from(r, b => CODE_CHARS[b % CODE_CHARS.length]).join('');
    this.joinCode();
  }

  leaveRoom() {
    this.svc.leave();
    this.syncUrl(null);
  }

  copy() {
    const link = `${location.origin}${location.pathname}?room=${this.code}`;
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(link).then(
        () => this.svc.notify('Link copied'),
        () => this.svc.notify('Copy failed. Link: ' + link));
    } else {
      this.svc.notify('Share this link: ' + link);
    }
  }

  private syncUrl(code: string | null) {
    try {
      const u = new URL(location.href);
      if (code) u.searchParams.set('room', code); else u.searchParams.delete('room');
      history.replaceState(null, '', u.toString());
    } catch { /* ignore */ }
  }

  choose(p: Peer) { this.target = p; this.fi.nativeElement.click(); }

  onPick(e: Event) {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (file && this.target) this.svc.send(this.target, file);
    input.value = '';
  }

  drop(e: DragEvent, p: Peer) {
    e.preventDefault();
    const file = e.dataTransfer?.files[0];
    if (file) this.svc.send(p, file);
  }

  roomLabel() {
    const r = this.svc.roomName();
    return r.startsWith('code-') ? 'room ' + r.slice(5) : 'Same Wi-Fi';
  }

  /** Says which stage is failing, based on the signaling server status. */
  helpText() {
    const r = this.svc.relays();
    if (r && r.total > 0 && r.open === 0) {
      return 'This device can’t reach the signaling servers. A VPN, ad blocker, firewall or network filter is probably blocking them.';
    }
    if (r && r.open > 0) {
      return `Signaling works (${r.open} of ${r.total} servers), but the other device hasn’t joined or the direct connection is blocked. Check that both use the same code, or try a hotspot.`;
    }
    return 'No other device has appeared yet. Check that both devices use the same mode and code.';
  }

  pos(i: number) {
    const n = this.svc.peers().length || 1;
    const a = (i / n) * 2 * Math.PI - Math.PI / 2 + 0.6;
    const r = i % 2 ? 28 : 38;
    return { x: 50 + r * Math.cos(a) + '%', y: 50 + r * Math.sin(a) + '%' };
  }

  hue(name: string) { let h = 0; for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 360; return h; }
  icon(k: string) { return k === 'phone' ? '📱' : k === 'tablet' ? '📲' : '💻'; }
  fmt(n: number) { return n < 1048576 ? Math.max(1, Math.round(n / 1024)) + ' KB' : (n / 1048576).toFixed(1) + ' MB'; }

  label(t: Transfer) {
    return { waiting: 'Waiting for reply', active: Math.round(t.progress * 100) + '%', done: 'Done', declined: 'Declined', failed: 'Failed' }[t.state];
  }
}