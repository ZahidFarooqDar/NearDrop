import { Component, ElementRef, OnDestroy, OnInit, ViewChild, computed, effect, inject, signal } from '@angular/core';
import { Offer, Peer, Transfer, TransferService } from './transfer.service';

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

        <div class="hdr-right">
          @if (!editingName()) {
            <button type="button" class="me me-btn" (click)="startEditName()" title="Click to edit your display name">
              <span class="me-lbl">You are</span>
              <b>{{ svc.me().name }}</b>
              <span class="edit-pen" aria-hidden="true">✎</span>
            </button>
          } @else {
            <div class="me-edit">
              <input #nameInput maxlength="24" placeholder="Your display name"
                     [value]="nameDraft()" (input)="onNameInput($event)"
                     (keyup.enter)="saveDeviceName()" (keyup.escape)="cancelEditName()">
              <button type="button" class="pri mini-save" [disabled]="!nameDraft().trim()" (click)="saveDeviceName()">Save</button>
              <button type="button" class="mini" (click)="cancelEditName()" aria-label="Cancel">✕</button>
            </div>
          }
          <button class="menu-btn" (click)="menuOpen.set(true)" aria-label="Open menu" title="Menu">
            ☰
          </button>
        </div>
      </header>

      <section class="hero">
        <h1>Send files to devices around you</h1>
        <p>Open NearDrop on two devices, tap one to send files or chat directly, up to 100 MB.</p>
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
            <button class="pri" (click)="acceptOffer(o)">Accept</button>
          </div>
        </div>
      }

      <div class="card stage">
        <div class="radar">
          <div class="ring r1"></div><div class="ring r2"></div><div class="ring r3"></div>
          <div class="sweep"></div>
          <div class="you">{{ icon(svc.me().kind) }}</div>
          @for (p of svc.peers(); track p.id; let i = $index) {
            <button class="peer" [style.left]="pos(i).x" [style.top]="pos(i).y" [style.--h]="hue(p.name)"
                    (click)="openPeerModal(p, 'files')" (dragover)="$event.preventDefault()" (drop)="drop($event, p)">
              <span class="av">{{ icon(p.kind) }}</span>
              <span class="pn">{{ p.name }}</span>
            </button>
          }
        </div>
        <p class="hint">
          @if (svc.peers().length) { Tap a device to open file sharing &amp; chat, or drop a file directly onto it. }
          @else if (svc.status() === 'connecting') { Connecting… }
          @else if (svc.status() === 'idle') { Enter a room code and tap Join room. }
          @else if (svc.status() === 'error') { Couldn’t connect. Try a room code instead. }
          @else { Looking for devices. Open NearDrop on another device{{ mode() === 'code' ? ' and join the same code' : ' on this Wi-Fi' }}. }
        </p>
      </div>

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

      <!-- Main Page Quick Chat -->
      @if (svc.peers().length || svc.messages().length) {
        <div class="card main-chat">
          <div class="main-chat-hd">
            <div>
              <h3>Quick Chat</h3>
              <span>Direct P2P · Keeps last 10 messages</span>
            </div>
            <div class="btns">
              @if (svc.peers().length) {
                <button class="mini" (click)="openPeerModal(svc.peers()[0], 'chat')">Maximize ⤢</button>
              }
              @if (svc.messages().length) {
                <button class="mini" (click)="svc.clearChat()">Clear</button>
              }
            </div>
          </div>

          @if (svc.messages().length) {
            <div #mainChatScroll class="main-chat-feed">
              @for (m of svc.messages(); track m.id) {
                <div class="msg" [class.mine]="m.mine">
                  <div class="msg-meta">{{ m.mine ? 'You' : m.peerName }} · {{ m.time }}</div>
                  <div class="msg-bubble">{{ m.text }}</div>
                </div>
              }
            </div>
          }

          <div class="chat-bar">
            <input maxlength="500" placeholder="Send a quick message to connected devices…"
                   [value]="mainChatDraft()" (input)="onMainChatInput($event)" (keyup.enter)="submitMainChat()">
            <button class="pri" [disabled]="!mainChatDraft().trim() || !svc.peers().length" (click)="submitMainChat()">Send</button>
          </div>
        </div>
      }

      @if (svc.transfers().length) {
        <div class="card list">
          <h3>Recent Transfers (Last 5 per device)</h3>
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

      <p class="foot">
        Encrypted in transit. Files are sent directly between devices whenever the network allows it ·
        Private chat is also enabled ·
        <a href="https://corevision.netlify.app/" target="_blank" rel="noopener noreferrer">Built by Core Vision Services</a>
      </p>
    </main>

    <!-- Slide-out Hamburger Drawer -->
    @if (menuOpen()) {
      <div class="drawer-backdrop" (click)="menuOpen.set(false)">
        <aside class="drawer" (click)="$event.stopPropagation()">
          <div class="drawer-hd">
            <div class="logo">
              <span>NearDrop Menu</span>
            </div>
            <button class="close-btn" (click)="menuOpen.set(false)" aria-label="Close menu">✕</button>
          </div>

          <!-- Drawer Navigation Links -->
          <nav class="drawer-nav">
            <button [class.active]="drawerTab() === 'faq'" (click)="drawerTab.set('faq')">
              ❓ How to Use &amp; FAQ
            </button>
            <button [class.active]="drawerTab() === 'diag'" (click)="drawerTab.set('diag')">
              📡 Connection Details
            </button>
            <button [class.active]="drawerTab() === 'services'" (click)="drawerTab.set('services')">
              🚀 Build a Custom Website
            </button>
            <a href="https://zahidfarooq.netlify.app/" target="_blank" rel="noopener noreferrer">
              👨‍💻 Developer Portfolio ↗
            </a>
          </nav>

          <!-- Drawer Dynamic Content Area -->
          <div class="drawer-body">
            @if (drawerTab() === 'faq') {
              <div class="faq-list">
                <div class="faq-item">
                  <b>How do I send a file or chat?</b>
                  <p>Open NearDrop on two devices on <b>Same Wi-Fi</b> or join the same <b>Room code</b>. Tap any device on the radar to send/accept files (up to 100 MB) or open the maximized Chat window.</p>
                </div>
                <div class="faq-item">
                  <b>Are files or chats saved on a server?</b>
                  <p>No. Everything transfers directly browser-to-browser via encrypted WebRTC. Only the last 5 files and last 10 messages are kept in memory.</p>
                </div>
                <div class="faq-item">
                  <b>Why don’t devices appear on Same Wi-Fi?</b>
                  <p>Public or office Wi-Fi networks often isolate devices. Switch to <b>Room code</b> and enter the same code on both devices.</p>
                </div>
              </div>
            }

            @if (drawerTab() === 'diag') {
              <div class="diag-box">
                <div class="kv"><span>Your Device</span><b>{{ svc.me().name }} ({{ svc.me().kind }})</b></div>
                <div class="kv"><span>Room</span><b>{{ svc.roomName() || 'none' }}</b></div>
                <div class="kv"><span>Signaling servers</span>
                  <b>@if (svc.relays(); as r) { {{ r.open }} of {{ r.total }} connected } @else { unknown }</b></div>
                <div class="kv"><span>Devices found</span><b>{{ svc.peers().length }}</b></div>
                <div class="log">
                  @for (l of svc.log(); track $index) { <div>{{ l }}</div> }
                </div>
              </div>
            }

            @if (drawerTab() === 'services') {
              <div class="service-box">
                <span class="badge">Core Vision Software Development</span>
                <h4>Want a custom website or web app?</h4>
                <p>Built by <b>Core Vision Services</b>. Need a custom business website, SaaS product, API backend, or real-time web application?</p>
                <a class="pri full-btn" href="https://corevision.netlify.app/" target="_blank" rel="noopener noreferrer">
                  Visit Core Vision Services ↗
                </a>
              </div>
            }
          </div>
        </aside>
      </div>
    }

    <!-- Device Popup Modal (Files View <-> Maximized Chat View) -->
    @if (activePeer(); as peer) {
      <div class="modal-backdrop" (click)="closeModal()">
        <div class="modal-card" [class.chat-max]="modalTab() === 'chat'" (click)="$event.stopPropagation()">
          <div class="modal-hd">
            <button class="back-btn" (click)="closeModal()" title="Return to main radar screen">
              ← Back
            </button>
            <div class="peer-title">
              <span class="peer-badge" [style.--h]="hue(peer.name)">{{ icon(peer.kind) }}</span>
              <div>
                <b>{{ peer.name }}</b>
                <span>Connected · Direct P2P</span>
              </div>
            </div>
            <div class="view-switch">
              @if (modalTab() === 'files') {
                <button class="pri switch-btn" (click)="switchModalTab('chat')">
                  💬 Chat @if (activePeerMessages().length) { ({{ activePeerMessages().length }}) }
                </button>
              } @else {
                <button class="pri switch-btn" (click)="switchModalTab('files')">
                  📁 Files
                  @if (activePeerOffers().length) {
                    <span class="pill-alert">+{{ activePeerOffers().length }}</span>
                  } @else if (activePeerTransfers().length) {
                    ({{ activePeerTransfers().length }})
                  }
                </button>
              }
            </div>
          </div>

          @if (modalTab() === 'files') {
            <div class="modal-body files-body" (dragover)="$event.preventDefault()" (drop)="drop($event, peer)">
              @for (o of activePeerOffers(); track o.id) {
                <div class="modal-offer">
                  <div class="mo-info">
                    <span class="mo-tag">Incoming file</span>
                    <b>{{ o.name }}</b>
                    <span>{{ fmt(o.size) }}</span>
                  </div>
                  <div class="btns">
                    <button class="mini" (click)="svc.respond(o, false)">Decline</button>
                    <button class="pri mini-save" (click)="svc.respond(o, true)">Accept</button>
                  </div>
                </div>
              }

              <div class="drop-zone" (click)="choose(peer)">
                <div class="dz-icon">📤</div>
                <b>Tap to select a file or drop it here</b>
                <span>Direct transfer up to 100 MB · Keeps latest 5 files</span>
              </div>

              <div class="recent-box">
                <div class="recent-hd">
                  <h4>Recent Files ({{ activePeerTransfers().length }}/5)</h4>
                  <span>Oldest auto-removes after 5 files</span>
                </div>

                @if (activePeerTransfers().length) {
                  <div class="recent-list">
                    @for (t of activePeerTransfers(); track t.id) {
                      <div class="tr">
                        <div class="ti">{{ t.dir === 'send' ? '↑' : '↓' }}</div>
                        <div class="tm">
                          <div class="tn">{{ t.name }}</div>
                          <div class="ts">{{ t.dir === 'send' ? 'Sent' : 'Received' }} · {{ fmt(t.size) }} · {{ label(t) }}</div>
                          <div class="bar"><i [style.width.%]="t.progress * 100"></i></div>
                        </div>
                        @if (t.url) { <a class="pri mini-save" [href]="t.url" [download]="t.name">Save</a> }
                      </div>
                    }
                  </div>
                } @else {
                  <div class="empty-state">No files shared with {{ peer.name }} yet.</div>
                }
              </div>
            </div>
          }

          @if (modalTab() === 'chat') {
            <div class="modal-body chat-body">
              <div class="chat-subbar">
                <span>Ephemeral chat · Keeps last 10 messages only</span>
                @if (activePeerMessages().length) {
                  <button class="mini" (click)="svc.clearChat(peer.id)">Clear</button>
                }
              </div>

              @for (o of activePeerOffers(); track o.id) {
                <div class="modal-offer chat-offer-banner">
                  <div class="mo-info">
                    <b>Incoming: {{ o.name }}</b>
                    <span>{{ fmt(o.size) }}</span>
                  </div>
                  <div class="btns">
                    <button class="mini" (click)="svc.respond(o, false)">Decline</button>
                    <button class="pri mini-save" (click)="acceptOfferInModal(o)">Accept</button>
                  </div>
                </div>
              }

              <div #chatScroll class="chat-stream">
                @if (activePeerMessages().length) {
                  <div class="chat-stream-inner">
                    @for (m of activePeerMessages(); track m.id) {
                      <div class="msg" [class.mine]="m.mine">
                        <div class="msg-meta">{{ m.mine ? 'You' : m.peerName }} · {{ m.time }}</div>
                        <div class="msg-bubble">{{ m.text }}</div>
                      </div>
                    }
                  </div>
                } @else {
                  <div class="chat-empty">
                    <p>No messages with <b>{{ peer.name }}</b> yet.</p>
                    <span>Messages are peer-to-peer and automatically delete older entries after 10 messages.</span>
                  </div>
                }
              </div>

              <div class="chat-composer">
                <input maxlength="500" placeholder="Type a message to {{ peer.name }}…"
                       [value]="chatDraft()" (input)="onChatInput($event)" (focus)="onChatFocus()" (keyup.enter)="submitChat()">
                <button class="pri" [disabled]="!chatDraft().trim()" (click)="submitChat()">Send</button>
              </div>
            </div>
          }
        </div>
      </div>
    }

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
    header { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
    .logo { display: flex; align-items: center; gap: 10px; font-weight: 700; font-size: 20px; letter-spacing: -.3px; }
    .brand-icon { width: 32px; height: 32px; flex: none; filter: drop-shadow(0 4px 12px rgba(124,92,255,.35)); }
    .hdr-right { display: flex; align-items: center; gap: 8px; min-width: 0; }
    .me { font-size: 13px; padding: 6px 12px; border-radius: 99px; background: rgba(255,255,255,.09); }
    .me-btn { border-color: rgba(124,92,255,.4); gap: 5px; max-width: 210px; }
    .me-btn:hover { border-color: #22d3ee; background: rgba(255,255,255,.14); }
    .me-btn b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .me-lbl { opacity: .8; flex: none; }
    .edit-pen { color: #22d3ee; font-size: 12px; flex: none; }
    .me-edit { display: flex; align-items: center; gap: 5px; }
    .me-edit input { width: 135px; font: inherit; font-size: 14px; padding: 5px 10px; border-radius: 10px; border: 1px solid #7c5cff; background: rgba(0,0,0,.35); color: inherit; }
    .menu-btn { width: 38px; height: 38px; padding: 0; font-size: 18px; border-radius: 11px; flex: none; }
    .hero { text-align: center; margin: 30px 0 18px; }
    h1 { font-size: clamp(28px, 6vw, 44px); line-height: 1.1; margin: 0 0 12px; letter-spacing: -.5px; }
    .hero p { margin: 0 auto; max-width: 480px; color: #bcc1e4; line-height: 1.5; }
    .tabs { display: flex; gap: 8px; justify-content: center; margin: 18px 0; }
    button, .pri { font: inherit; cursor: pointer; border: 1px solid rgba(255,255,255,.16); background: rgba(255,255,255,.08); color: inherit; padding: 9px 16px; border-radius: 12px; text-decoration: none; transition: background .15s, filter .15s; display: inline-flex; align-items: center; justify-content: center; gap: 6px; }
    button:hover { background: rgba(255,255,255,.16); }
    button.mini, .mini-save { padding: 5px 11px; font-size: 12px; border-radius: 9px; }
    .tabs .on, .pri { background: linear-gradient(135deg, #7c5cff, #1fb6e0); border-color: transparent; font-weight: 600; }
    .pri:hover, .tabs .on:hover { filter: brightness(1.12); background: linear-gradient(135deg, #7c5cff, #1fb6e0); }
    button:disabled { cursor: not-allowed; opacity: .55; filter: none; }
    button:disabled:hover { filter: none; }
    button:focus-visible, a:focus-visible, input:focus-visible { outline: 2px solid #22d3ee; outline-offset: 2px; }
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
    .pn { font-size: 12px; background: rgba(0,0,0,.45); padding: 3px 9px; border-radius: 99px; white-space: nowrap; }
    .hint { text-align: center; color: #bcc1e4; margin: 12px 0 4px; font-size: 14px; }

    /* Slide-out Hamburger Drawer */
    .drawer-backdrop { position: fixed; inset: 0; background: rgba(6, 8, 22, 0.72); backdrop-filter: blur(8px); z-index: 55; display: flex; justify-content: flex-end; overscroll-behavior: contain; }
    .drawer { width: min(360px, 90vw); height: 100%; height: 100dvh; background: #12152e; border-left: 1px solid rgba(124, 92, 255, 0.35); display: flex; flex-direction: column; box-shadow: -16px 0 48px rgba(0,0,0,.6); animation: slideLeft .18s ease-out; }
    @keyframes slideLeft { from { transform: translateX(100%); } to { transform: translateX(0); } }
    .drawer-hd { display: flex; justify-content: space-between; align-items: center; padding: 16px; border-bottom: 1px solid rgba(255,255,255,.1); flex: none; }
    .close-btn { width: 34px; height: 34px; padding: 0; border-radius: 10px; font-size: 15px; }
    .drawer-nav { display: flex; flex-direction: column; gap: 6px; padding: 12px; border-bottom: 1px solid rgba(255,255,255,.08); flex: none; }
    .drawer-nav button, .drawer-nav a { justify-content: flex-start; text-align: left; padding: 10px 14px; font-size: 14px; border-radius: 12px; background: rgba(255,255,255,.04); border: 1px solid transparent; color: #eef0ff; text-decoration: none; display: flex; align-items: center; gap: 8px; }
    .drawer-nav button:hover, .drawer-nav a:hover { background: rgba(255,255,255,.1); }
    .drawer-nav button.active { background: rgba(124, 92, 255, 0.22); border-color: rgba(124, 92, 255, 0.55); font-weight: 600; }
    .drawer-body { flex: 1; min-height: 0; overflow-y: auto; padding: 16px; font-size: 13px; overscroll-behavior: contain; }
    .faq-list { display: flex; flex-direction: column; gap: 12px; }
    .faq-item { padding-bottom: 12px; border-bottom: 1px solid rgba(255,255,255,.08); }
    .faq-item b { display: block; color: #eef0ff; margin-bottom: 4px; font-size: 14px; }
    .faq-item p { margin: 0; color: #bcc1e4; line-height: 1.5; }
    .kv { display: flex; justify-content: space-between; gap: 12px; padding: 7px 0; border-bottom: 1px solid rgba(255,255,255,.07); }
    .kv span { color: #bcc1e4; }
    .kv b { font-weight: 600; text-align: right; word-break: break-all; }
    .log { margin-top: 10px; max-height: 220px; overflow: auto; font: 11px/1.5 ui-monospace, Consolas, monospace; color: #bcc1e4; background: rgba(0,0,0,.25); padding: 8px; border-radius: 10px; }
    .service-box { display: flex; flex-direction: column; gap: 10px; }
    .badge { align-self: flex-start; font-size: 11px; font-weight: 600; color: #22d3ee; background: rgba(34,211,238,.12); padding: 3px 9px; border-radius: 99px; }
    .service-box h4 { margin: 0; font-size: 16px; }
    .service-box p { margin: 0; color: #bcc1e4; line-height: 1.5; }
    .full-btn { width: 100%; margin-top: 6px; }

    /* Main Page Quick Chat Card */
    .main-chat-hd { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 10px; flex-wrap: wrap; }
    .main-chat-hd h3 { margin: 0; font-size: 16px; }
    .main-chat-hd span { font-size: 12px; color: #bcc1e4; }
    .main-chat-feed { display: flex; flex-direction: column; gap: 8px; max-height: 220px; overflow-y: auto; padding: 4px 2px 10px; overscroll-behavior: contain; }
    .chat-bar { display: flex; gap: 8px; }
    .chat-bar input { flex: 1; min-width: 0; font: inherit; font-size: 16px; padding: 9px 12px; border-radius: 12px; border: 1px solid rgba(255,255,255,.2); background: rgba(0,0,0,.25); color: inherit; }

    /* Popup Modal (Files & Maximized Chat — Stabilized for Mobile) */
    .modal-backdrop { position: fixed; inset: 0; background: rgba(6, 8, 22, 0.82); backdrop-filter: blur(8px); z-index: 50; display: flex; align-items: center; justify-content: center; padding: 14px; overscroll-behavior: contain; touch-action: none; }
    .modal-card { width: 100%; max-width: 560px; max-height: 86dvh; background: #131631; border: 1px solid rgba(124, 92, 255, 0.45); border-radius: 22px; box-shadow: 0 24px 64px rgba(0, 0, 0, 0.65); display: flex; flex-direction: column; overflow: hidden; touch-action: auto; }
    .modal-card.chat-max { max-width: 680px; height: 82dvh; }
    .modal-hd { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 12px 14px; background: rgba(255, 255, 255, 0.04); border-bottom: 1px solid rgba(255, 255, 255, 0.1); flex: none; }
    .back-btn { padding: 7px 12px; font-size: 13px; border-radius: 10px; background: rgba(255,255,255,.08); flex: none; }
    .peer-title { display: flex; align-items: center; gap: 10px; flex: 1; min-width: 0; }
    .peer-title div { display: flex; flex-direction: column; min-width: 0; }
    .peer-title b { font-size: 15px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .peer-title span { font-size: 12px; color: #35d07f; }
    .peer-badge { width: 36px; height: 36px; border-radius: 50%; display: grid; place-items: center; font-size: 18px; background: hsl(var(--h), 70%, 52%); flex: none; }
    .switch-btn { padding: 7px 13px; font-size: 13px; border-radius: 10px; white-space: nowrap; flex: none; }
    .pill-alert { background: #eef0ff; color: #131631; font-size: 11px; font-weight: 700; padding: 1px 6px; border-radius: 99px; }

    .modal-offer { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; background: rgba(124, 92, 255, 0.18); border: 1px solid #7c5cff; border-radius: 14px; padding: 12px 14px; margin-bottom: 14px; flex: none; }
    .modal-offer.chat-offer-banner { margin: 8px 12px 0; padding: 8px 12px; }
    .mo-info { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1; }
    .mo-tag { font-size: 11px; font-weight: 600; color: #22d3ee; text-transform: uppercase; letter-spacing: .4px; }
    .mo-info b { font-size: 14px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .mo-info span { font-size: 12px; color: #bcc1e4; }

    .modal-body { flex: 1; min-height: 0; overflow-y: auto; padding: 16px; overscroll-behavior: contain; }
    .drop-zone { border: 1.5px dashed rgba(34, 211, 238, 0.5); background: rgba(34, 211, 238, 0.06); border-radius: 16px; padding: 22px 16px; text-align: center; cursor: pointer; display: flex; flex-direction: column; align-items: center; gap: 6px; transition: background .15s, border-color .15s; }
    .drop-zone:hover { background: rgba(34, 211, 238, 0.12); border-color: #22d3ee; }
    .dz-icon { font-size: 28px; }
    .drop-zone b { font-size: 15px; }
    .drop-zone span { font-size: 12px; color: #bcc1e4; }

    .recent-box { margin-top: 16px; }
    .recent-hd { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; margin-bottom: 8px; flex-wrap: wrap; }
    .recent-hd h4 { margin: 0; font-size: 14px; }
    .recent-hd span { font-size: 11px; color: #9ea5cf; }
    .empty-state { text-align: center; padding: 22px 12px; font-size: 13px; color: #9ea5cf; background: rgba(255,255,255,.03); border-radius: 12px; }

    /* Chat Stream — Renders First Message Immediately & Prevents Shaking */
    .chat-body { display: flex; flex-direction: column; padding: 0; overflow: hidden; min-height: 0; }
    .chat-subbar { display: flex; justify-content: space-between; align-items: center; padding: 7px 14px; background: rgba(0, 0, 0, 0.25); border-bottom: 1px solid rgba(255,255,255,.06); font-size: 12px; color: #9ea5cf; flex: none; }
    .chat-stream { flex: 1; min-height: 0; overflow-y: auto; padding: 14px; overscroll-behavior: contain; -webkit-overflow-scrolling: touch; }
    .chat-stream-inner { display: flex; flex-direction: column; justify-content: flex-end; min-height: 100%; gap: 10px; }
    .chat-empty { height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; max-width: 300px; margin: 0 auto; color: #bcc1e4; }
    .chat-empty p { margin: 0 0 6px; font-size: 15px; }
    .chat-empty span { font-size: 12px; color: #8d92b8; line-height: 1.4; display: block; }
    .msg { display: flex; flex-direction: column; align-items: flex-start; max-width: 84%; flex: none; }
    .msg.mine { align-self: flex-end; align-items: flex-end; }
    .msg-meta { font-size: 11px; color: #9ea5cf; margin-bottom: 3px; padding: 0 4px; }
    .msg-bubble { background: rgba(255,255,255,.1); border: 1px solid rgba(255,255,255,.12); padding: 9px 13px; border-radius: 16px 16px 16px 4px; font-size: 14px; line-height: 1.45; word-break: break-word; }
    .msg.mine .msg-bubble { background: linear-gradient(135deg, rgba(124,92,255,.55), rgba(31,182,224,.5)); border-color: rgba(124,92,255,.65); border-radius: 16px 16px 4px 16px; }
    .chat-composer { display: flex; gap: 8px; padding: 10px 12px calc(10px + env(safe-area-inset-bottom, 0px)); background: #161938; border-top: 1px solid rgba(255,255,255,.1); flex: none; }
    .chat-composer input { flex: 1; min-width: 0; font: inherit; font-size: 16px; padding: 10px 12px; border-radius: 12px; border: 1px solid rgba(255,255,255,.2); background: rgba(0,0,0,.35); color: inherit; }

    /* Mobile Full-Screen Lock — Eliminates Shaking & Keyboard Overlap */
    @media (max-width: 640px) {
      .modal-backdrop { padding: 0; align-items: stretch; }
      .modal-card, .modal-card.chat-max {
        max-width: 100%;
        width: 100%;
        height: 100dvh;
        max-height: 100dvh;
        border-radius: 0;
        border: 0;
      }
      .me-btn { max-width: 165px; }
      .me-lbl { display: none; }
      .me-edit input { width: 115px; }
    }

    .help h3, .list h3 { margin: 0 0 10px; font-size: 16px; }
    .help { border-color: #e0a526; }
    .why { margin: 0 0 8px; font-weight: 600; font-size: 14px; }
    .help ul { margin: 0; padding-left: 18px; color: #d6d9f2; font-size: 14px; line-height: 1.6; }
    .tr { display: flex; align-items: center; gap: 12px; padding: 10px 0; border-top: 1px solid rgba(255,255,255,.08); }
    .ti { width: 34px; height: 34px; border-radius: 10px; display: grid; place-items: center; background: rgba(124,92,255,.3); font-weight: 700; flex: none; }
    .tm { flex: 1; min-width: 0; }
    .tn { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 14px; }
    .ts { font-size: 12px; color: #bcc1e4; margin: 2px 0 6px; }
    .bar { height: 6px; border-radius: 3px; background: rgba(255,255,255,.12); overflow: hidden; }
    .bar i { display: block; height: 100%; background: linear-gradient(90deg, #7c5cff, #22d3ee); transition: width .2s; }

    .foot { text-align: center; color: #8d92b8; font-size: 13px; margin-top: 22px; line-height: 1.5; }
    .foot a { color: #bcc1e4; text-decoration: underline; }
    .foot a:hover { color: #22d3ee; }
    .toast {
      position: fixed;
      left: 50%;
      bottom: 22px;
      transform: translateX(-50%);
      background: #1b1f3d;
      border: 1px solid #7c5cff;
      padding: 12px 18px;
      border-radius: 14px;
      max-width: min(440px, 92%);
      text-align: center;
      font-size: 14px;
      line-height: 1.45;
      box-shadow: 0 12px 32px rgba(0, 0, 0, .45);
      z-index: 60;
    }
    @media (prefers-reduced-motion: reduce) { .sweep, .you, .drawer { animation: none; } }
  `]
})
export class AppComponent implements OnInit, OnDestroy {
  svc = inject(TransferService);
  mode = signal<'nearby' | 'code'>('nearby');
  code = '';
  chatDraft = signal('');
  mainChatDraft = signal('');

  // Editable display name state
  editingName = signal(false);
  nameDraft = signal('');

  // Hamburger drawer state
  menuOpen = signal(false);
  drawerTab = signal<'faq' | 'diag' | 'services'>('faq');

  // Popup modal state
  selectedPeerId = signal<string | null>(null);
  modalTab = signal<'files' | 'chat'>('files');

  activePeer = computed(() => {
    const id = this.selectedPeerId();
    if (!id) return null;
    return this.svc.peers().find(p => p.id === id) ?? null;
  });

  activePeerOffers = computed(() => {
    const id = this.selectedPeerId();
    if (!id) return [];
    return this.svc.offers().filter(o => o.peerId === id);
  });

  activePeerTransfers = computed(() => {
    const id = this.selectedPeerId();
    if (!id) return [];
    return this.svc.transfers().filter(t => t.peerId === id).slice(0, 5);
  });

  activePeerMessages = computed(() => {
    const id = this.selectedPeerId();
    if (!id) return [];
    return this.svc.messages().filter(m => m.peerId === id);
  });

  private target?: Peer;
  private monetagTimer?: ReturnType<typeof setTimeout>;
  private onViewportResize = () => {
    this.scrollChatToBottom();
  };

  @ViewChild('fi') fi!: ElementRef<HTMLInputElement>;
  @ViewChild('nameInput') nameInput?: ElementRef<HTMLInputElement>;
  @ViewChild('chatScroll') chatScroll?: ElementRef<HTMLDivElement>;
  @ViewChild('mainChatScroll') mainChatScroll?: ElementRef<HTMLDivElement>;

  constructor() {
    effect(() => {
      const allMsgs = this.svc.messages();
      const peerMsgs = this.activePeerMessages();
      const tab = this.modalTab();
      const peer = this.activePeer();
      if (allMsgs.length >= 0) {
        requestAnimationFrame(() => {
          this.scrollMainChatToBottom();
          if (peer && tab === 'chat' && peerMsgs.length >= 0) {
            this.scrollChatToBottom();
          }
        });
      }
    });
  }

  ngOnInit() {
    window.visualViewport?.addEventListener('resize', this.onViewportResize);
    const room = new URLSearchParams(location.search).get('room');
    if (room) {
      this.mode.set('code');
      this.code = room.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
      this.joinCode();
    } else {
      this.svc.joinNearby();
    }

    // Load Monetag Vignette Banner 10 seconds after launch or refresh
    this.monetagTimer = setTimeout(() => {
      if (!this.activePeer() && !this.menuOpen() && !document.getElementById('monetag-vignette')) {
        const s = document.createElement('script');
        s.id = 'monetag-vignette';
        s.dataset['zone'] = '12476200';
        s.src = 'https://n6wxm.com/vignette.min.js';
        ([document.documentElement, document.body].filter(Boolean).pop() as HTMLElement).appendChild(s);
      }
    }, 10000);
  }

  ngOnDestroy() {
    clearTimeout(this.monetagTimer);
    window.visualViewport?.removeEventListener('resize', this.onViewportResize);
    this.svc.leave();
  }

  startEditName() {
    this.nameDraft.set(this.svc.me().name);
    this.editingName.set(true);
    requestAnimationFrame(() => {
      this.nameInput?.nativeElement.focus();
      this.nameInput?.nativeElement.select();
    });
  }

  onNameInput(e: Event) {
    this.nameDraft.set((e.target as HTMLInputElement).value);
  }

  saveDeviceName() {
    const trimmed = this.nameDraft().trim();
    if (trimmed) {
      this.svc.setDeviceName(trimmed);
    }
    this.editingName.set(false);
  }

  cancelEditName() {
    this.editingName.set(false);
  }

  openPeerModal(p: Peer, tab: 'files' | 'chat' = 'files') {
    this.selectedPeerId.set(p.id);
    this.modalTab.set(tab);
    if (tab === 'chat') {
      requestAnimationFrame(() => this.scrollChatToBottom());
    }
  }

  switchModalTab(tab: 'files' | 'chat') {
    this.modalTab.set(tab);
    if (tab === 'chat') {
      requestAnimationFrame(() => this.scrollChatToBottom());
    }
  }

  closeModal() {
    this.selectedPeerId.set(null);
  }

  onChatFocus() {
    setTimeout(() => this.scrollChatToBottom(), 120);
  }

  private scrollChatToBottom() {
    const el = this.chatScroll?.nativeElement;
    if (el) el.scrollTop = el.scrollHeight;
  }

  private scrollMainChatToBottom() {
    const el = this.mainChatScroll?.nativeElement;
    if (el) el.scrollTop = el.scrollHeight;
  }

  acceptOffer(o: Offer) {
    this.svc.respond(o, true);
    this.selectedPeerId.set(o.peerId);
    this.modalTab.set('files');
  }

  acceptOfferInModal(o: Offer) {
    this.svc.respond(o, true);
    this.modalTab.set('files');
  }

  setMode(m: 'nearby' | 'code') {
    if (m === this.mode()) return;
    this.mode.set(m);
    this.selectedPeerId.set(null);
    if (m === 'nearby') {
      this.syncUrl(null);
      this.svc.joinNearby();
    } else if (this.code.length >= 4) {
      this.joinCode();
    } else {
      this.svc.leave();
    }
  }

  onCodeInput(e: Event) {
    this.code = (e.target as HTMLInputElement).value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  }

  onChatInput(e: Event) {
    this.chatDraft.set((e.target as HTMLInputElement).value);
  }

  onMainChatInput(e: Event) {
    this.mainChatDraft.set((e.target as HTMLInputElement).value);
  }

  submitChat() {
    const peer = this.activePeer();
    const text = this.chatDraft().trim();
    if (!peer || !text) return;
    this.svc.sendMessage(text, peer.id);
    this.chatDraft.set('');
    requestAnimationFrame(() => this.scrollChatToBottom());
  }

  submitMainChat() {
    const text = this.mainChatDraft().trim();
    if (!text) return;
    const peers = this.svc.peers();
    if (peers.length === 1) {
      this.svc.sendMessage(text, peers[0].id);
    } else {
      this.svc.sendMessage(text);
    }
    this.mainChatDraft.set('');
    requestAnimationFrame(() => this.scrollMainChatToBottom());
  }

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
    this.syncUrl(c);
  }

  newCode() {
    const r = crypto.getRandomValues(new Uint8Array(6));
    this.code = Array.from(r, b => CODE_CHARS[b % CODE_CHARS.length]).join('');
    this.joinCode();
  }

  leaveRoom() {
    this.selectedPeerId.set(null);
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
    if (file) {
      this.svc.send(p, file);
      this.openPeerModal(p, 'files');
    }
  }

  roomLabel() {
    const r = this.svc.roomName();
    return r.startsWith('code-') ? 'room ' + r.slice(5) : 'Same Wi-Fi';
  }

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