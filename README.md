# ClinicNotes

ClinicNotes is an offline-first patient visit-notes demo for clinic staff working with unreliable internet. Notes are edited locally, then Yjs synchronizes changes between connected devices when a connection is available.

> **Demo/MVP only. Use fake patient data.** The server has no staff authentication and stores plaintext Yjs updates. This project is not suitable for real patient information or clinical production use.

## What it includes

- Patient visit notes with search, add, edit, and delete.
- Notes/Search/Settings bottom navigation, reversible for left-handed use; register filters, local pinning, swipe actions, loading skeleton rows, and an eight-second Undo window after deletion.
- Local-first Yjs documents persisted in IndexedDB and encrypted with AES-GCM.
- A staff PIN screen that unlocks the local encryption key.
- A three-screen first-run guide explaining local saves, working offline, and syncing after reconnecting.
- Light, night, sunlight, and automatic themes, plus per-device display, language, and auto-lock settings; preferences are stored in browser local storage and are not synchronized.
- Automatic WebSocket synchronization and online/offline and sync status.
- An installable PWA with a cached app shell for offline startup after the first visit.
- A `/demo` page that illustrates two devices making offline edits and merging.
- A small WebSocket relay with `/health` and a local update-log file.

The Settings screen supports English and Hindi, normal/large/extra-large text, left-handed layout, and reduced motion. Reduced motion follows the device preference by default. Auto-lock defaults to five minutes and returns to the PIN screen after inactivity; change or disable it in Settings. Pins and preferences are stored per device and are not synchronized. Storage usage is an estimate for the whole site origin, including offline app files. Exported note backups are readable, unencrypted JSON; keep them secure and use fake patient data only.

## Architecture

```mermaid
flowchart LR
  subgraph Device["Each clinic device (browser/PWA)"]
    UI["React notes UI"]
    DOC["Yjs document and CRUD store"]
    ENC["AES-GCM update encryption"]
    IDB[("IndexedDB via y-indexeddb")]
    PWA["Service worker: cached app shell"]
    UI <--> DOC
    DOC --> ENC --> IDB
    PWA -. serves app offline .-> UI
  end

  DOC <-->|"Yjs sync over WSS when online"| RELAY
  subgraph Server["Node.js sync server"]
    RELAY["WebSocket relay (/sync)"]
    HEALTH["HTTP health endpoint (/health)"]
    LOG[("Yjs update log file")]
    RELAY --> LOG
  end
  RELAY -. forwards updates; clients merge .-> DOC
```

The server relays and records Yjs updates; clients perform the merge. Local notes remain available without a network connection. The PIN and IndexedDB encryption protect only the local browser storage as described in [MVP PIN and encryption](#mvp-pin-and-encryption); server updates are not end-to-end encrypted.

## Requirements and local setup

- Node.js 18 or newer (tested with Node 22)
- npm

From the repository root:

```bash
npm install
npm run dev
```

Open `http://localhost:5173`. On first use, set a 6–12 digit PIN. The five seeded records are fake sample notes. The sync server listens on `http://localhost:3001`; check `http://localhost:3001/health`. Its WebSocket endpoint is `ws://localhost:3001/sync`.

Open `http://localhost:5173/demo` for the two-device merge presentation. The demo uses separate in-memory documents and resets on refresh.

To run either workspace on its own:

```bash
npm run dev -w clinicnotes-client
npm run dev -w clinicnotes-server
```

The client defaults to a WebSocket URL using the current host and port `3001` (secure `wss` on an HTTPS page). Set `VITE_SYNC_URL` at build time to a different WebSocket **base URL**; the client appends `/sync`.

## Automated tests

Run:

```bash
npm test
```

The Vitest suite runs 500 deterministic randomized scenarios with two or three replicas, including offline edits delivered after reconnection, and a live three-client WebSocket relay integration test. The default seed is `20261205`; use `SYNC_TEST_SEED=<integer>` to reproduce a different scenario batch.

Verified default run:

- 500 randomized scenarios passed.
- 1,249 simulated clients, 5,907 local edits, and 1,482 offline edits later synchronized.
- The live WebSocket relay test passed with three clients converging after reconnection.

The randomized test prints its own summary, including the seed, each time it runs.

## Deploy a free demo

This deployment is for presentation/testing with fake data only. Vercel can host the static PWA, and Render can host the WebSocket server. The Render free service's local filesystem is **ephemeral**: its `updates.bin` file can be lost when the service spins down, restarts, or redeploys. Free services can spin down after 15 minutes without inbound traffic and can take about a minute to start again. Therefore, this free setup does **not** provide durable server-side sync history.

### 1. Deploy the sync server to Render

Push the repository to a Git provider, then in Render choose **New → Web Service** and connect the repository. Use the repository root as the service root directory, choose Node, and set:

| Setting | Value |
| --- | --- |
| Build command | `npm install` |
| Start command | `npm run start -w clinicnotes-server` |
| Instance type | Free (for demo/testing only) |

The server reads Render's `PORT` and binds to `0.0.0.0` by default. After deployment, verify `https://<service-name>.onrender.com/health` returns `{"ok":true}`. Its secure WebSocket endpoint is `wss://<service-name>.onrender.com/sync`.

The file path can be configured with `YJS_DATA_FILE`. On a **paid** Render service with a persistent disk, attach a disk mounted at `/var/data` and set `YJS_DATA_FILE=/var/data/updates.bin` to retain the update log across restarts and deploys. Persistent disks are not available to free web services.

### 2. Deploy the client to Vercel

Import the same repository into Vercel. This is an npm-workspaces monorepo, so use the **repository root** as the Root Directory (not `client/`) and configure:

| Setting | Value |
| --- | --- |
| Framework preset | Other (or manually override the detected settings) |
| Install command | `npm install` |
| Build command | `npm run build -w clinicnotes-client` |
| Output directory | `client/dist` |

Add the project environment variable `VITE_SYNC_URL` for the Production environment:

```text
wss://<service-name>.onrender.com
```

Do not add `/sync`; the client appends that path. Vite embeds this value during the build, so redeploy after changing it. The root [`vercel.json`](./vercel.json) rewrites SPA paths such as `/demo` to `index.html`, so refreshing a deep link loads the app shell.

After the Vercel deployment completes, open the deployed URL, complete PIN setup, and check that the status changes to Online when Render is awake. For a first connection after Render has spun down, allow time for its cold start.

### Hosting references

- [Vite on Vercel](https://vercel.com/docs/frameworks/frontend/vite) and [Vercel monorepos](https://vercel.com/docs/monorepos)
- [Render web services](https://render.com/docs/web-services) and [Render WebSockets](https://render.com/docs/websocket)
- [Render free-service limitations](https://render.com/docs/free) and [persistent disks](https://render.com/docs/disks)

Platform plans and limits can change; confirm current terms before deploying.

## MVP PIN and encryption

On first use, set a 6–12 digit staff PIN. The app derives a non-exportable AES-256-GCM key from that PIN with PBKDF2 (SHA-256, 310,000 iterations) and a random salt. Each Yjs update is encrypted before it is written to the `clinicnotes-visit-notes-encrypted` IndexedDB database. The PIN is not saved; a verifier is stored locally so the app can reject incorrect PINs. The key stays in browser memory while unlocked, and Lock closes the note store.

Existing data in the older, unencrypted `clinicnotes-visit-notes` database is imported after unlock and that database is deleted. Close any old ClinicNotes tabs before the first unlock so IndexedDB can remove the old database. If the PIN is forgotten, this device's encrypted data cannot be decrypted; notes already synced to the server can be downloaded again, but offline-only edits cannot be recovered.

To reset a forgotten PIN, clear this app's site data in the browser. This deletes the encrypted local notes; previously synced notes may return from the server after setup, but unsynced edits are lost.

This is an MVP local device gate, not staff accounts or server authentication. At-rest encryption hides plaintext from a simple raw IndexedDB dump. Someone who can copy the browser profile can also copy the PIN verifier and attempt offline PIN guessing; a 6-digit PIN has low entropy. It does **not** protect notes while the app is unlocked, in browser memory, from a guessed PIN, malicious browser extensions, XSS, device malware, or someone with access to the unlocked screen. The server receives normal Yjs updates and stores them in `server/data/updates.bin` as plaintext; this is **not** end-to-end encryption. `/sync` has no authentication or authorization. TLS protects traffic in transit, not data at rest on the server.

For a self-managed deployment, terminate TLS at a trusted reverse proxy and keep the sync server on a private interface. Set `HOST=127.0.0.1` and `PORT=3001` for the server process, then proxy HTTPS and WebSocket traffic to it. Configure the client with the secure WebSocket base URL:

```text
VITE_SYNC_URL=wss://notes.example.org
```

For Nginx, the relevant WebSocket proxy settings are:

```nginx
location /sync {
    proxy_pass http://127.0.0.1:3001/sync;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
}
```

Use valid certificates, restrict access to the proxy and server, and do not expose port 3001 directly to the internet.

## Project layout

| Path | Role |
| --- | --- |
| `client/` | Installable, offline-capable React PWA |
| `client/src/App.jsx` | PIN screen, notes list, search, visit note form, and sync status |
| `client/src/SettingsPage.jsx` | Per-device display, language, security, and data settings |
| `client/src/deviceSettings.js` | Local-only preference persistence, separate from the Yjs document |
| `client/src/DemoModePage.jsx` | Two-device offline merge presentation |
| `client/src/store/` | Yjs CRUD, encrypted IndexedDB, PIN/key management, and sync |
| `client/vite.config.js` | Vite and PWA app-shell precaching configuration |
| `server/index.js` | Health endpoint and Yjs WebSocket update relay |
| `server/data/updates.bin` | Local server update log (created on first update) |
| `tests/sync-convergence.test.js` | Randomized convergence scenarios and live relay test |
