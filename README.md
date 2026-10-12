# Dash Cam

A small, fast web app for Garmin dash cams, built by reverse engineering the Garmin Drive Android app.

- **Footage** — browse clips and photos on the camera's card, grouped by day; play, download and delete them; save the current clip; take a photo.
- **Settings** — every setting the camera reports, editable in place.
- **Find cameras** — cameras on your home Wi-Fi are found automatically over mDNS, so you don't have to join the camera's hotspot.
- **Bluetooth** — an explorer for the camera's Bluetooth services. It's being used to map the dash cam's characteristics; once that's done it becomes one-click setup (turn on the camera's Wi-Fi, read its hotspot password).

## Run it

```sh
npm install
npm run dev        # http://localhost:5173
```

Then either:

1. join the camera's Wi-Fi (open **Wi-Fi** / **Share Gallery** on the camera; it shows the network name and password) and press **Connect** — the camera is usually at `192.168.0.1`, or
2. if the camera is already on your network, press **Find cameras**, or
3. press **Demo camera** to try everything without a camera.

Use Chrome or Edge for the Bluetooth tab; footage works in any browser. Browsers only allow Bluetooth on `https://` pages or `localhost`, so to use it from a phone run `npm run dev:lan` and accept the certificate warning once. iPhones have no Web Bluetooth in any browser except third-party ones such as Bluefy.

> The app must be served by its own dev/preview server (`npm run dev` or `npm run build && npm run preview`), because that server also runs the small camera proxy described below. A static host won't work.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server with the camera proxy, on this computer only |
| `npm run dev:lan` | Same, over HTTPS on the local network so phones can use Bluetooth (self-signed certificate) |
| `npm test` | All tests (Vitest) |
| `npm run typecheck` | TypeScript, strict mode |
| `npm run build` / `npm run preview` | Production build, served with the proxy |

## How it fits together

```
browser ──POST /camera/192.168.0.1/virb──▶ server/cameraProxy.ts ──▶ camera (VIRB JSON API)
        ──GET  /camera/discover─────────▶ server/mdns.ts ──multicast──▶ cameras on the LAN
        ──Web Bluetooth─────────────────────────────────────────────▶ camera (GATT)
```

Browsers can't read replies from the camera directly (it sends no CORS headers), so a tiny proxy in the Vite server forwards requests. It only forwards to private-network addresses (`10.*`, `172.16–31.*`, `192.168.*`, `169.254.*`, `*.local`), passes byte ranges through so video seeking works, and nothing else.

```
src/
  camera/          VIRB protocol: command builders, reply parsing, client, simulated camera, media helpers
  bluetooth/       Dash cam UUIDs and the GATT explorer
  ui/              React components (App, camera/*, BluetoothExplorer, shared building blocks)
  util/            Small helpers (timeouts)
server/            Camera proxy and mDNS discovery (Vite plugin, runs in Node)
docs/PROTOCOL.md   What was learned from the APK, with evidence
```

The protocol and server modules start with a comment saying what they do and where their facts come from.

## Tests

`npm test` runs unit tests for the protocol parsing, the proxy (against a real local HTTP server), mDNS packet parsing, and UI tests that drive the whole app against the simulated camera through the DOM.

## Reverse engineering

See [docs/PROTOCOL.md](docs/PROTOCOL.md) for everything recovered so far and what is still unconfirmed. To reproduce the decompiled output (kept out of git, in `decompiled/`):

```sh
unzip <garmin-drive>.apkm -d decompiled/apkm
jadx -d decompiled/jadx decompiled/apkm/base.apk                       # Java side
unzip decompiled/apkm/split_config.arm64_v8a.apk 'lib/*' -d decompiled/native   # native libgecko.so
```

The native library only ships in the **arm64-v8a** APKM variant, not the "noarch" one.
