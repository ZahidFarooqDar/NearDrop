# NearDrop

Angular 18 app for sending files (up to 100 MB) between nearby devices. No backend.

## Run
    npm install
    npm start        # http://localhost:4200
    npm run build    # output in dist/neardrop/browser

Open the page on two devices on the same Wi-Fi, tap a device, pick a file.
Use the "Room code" tab when devices are on different networks.

## How it works
- Transfer: WebRTC data channels via Trystero (peer discovery through public relays, no accounts or keys).
- Same Wi-Fi: devices join a room named from a hash of the public IP (api.ipify.org).
- Room code: both devices join the same code.

## Notes
- Deploy on HTTPS (Netlify, Vercel, Firebase Hosting). To test on a phone over LAN, use an HTTPS tunnel.
- Some mobile or corporate networks need a TURN server. Pass rtcConfig to joinRoom in src/app/transfer.service.ts.
- Keep the tab open on both devices during a transfer.
