# AFTERGLOW ARENA

A colourful third-person 3v3 hero shooter set in **The Last Lido**, a faded seaside swimming complex at blue hour.
Three.js + TypeScript client, small authoritative Node.js server, bots fill empty slots.

- **Mode:** Capture the Point — own the ring in the drained wave pool to score. Equal presence pauses the capture. First to 100.
- **Operators:** RIPTIDE (rescue skater: water slugs, Slipstream, Breaker wave) and CLANK (change-machine robot: ricochet tokens, pinball Bumper, Multiball).
- **Route to try:** a Slipstream that feeds into a Bumper throws anyone onto the diving balcony.

## Run it on one computer

Needs Node.js 20 or newer.

```bash
cd afterglow-arena
npm install
npm run build
npm start
```

Open <http://localhost:8080>. Choose **Create Room**. To try both seats yourself, open a second browser window and join with the room code.

For development with hot reload use `npm run dev` instead of build + start (same port).

## Play on the same Wi-Fi / LAN

1. On the host computer run the three commands above. The terminal prints lines like `same network : http://192.168.1.23:8080`.
2. On the host, open the game and **Create Room**. The lobby shows a 4-letter room code and an invite link.
   If you opened the game as `localhost`, the lobby automatically builds the link from the computer's network address so it is reachable by the other computer.
3. Your brother opens the invite link (or opens `http://<host-ip>:8080` and types the code), picks a team and an operator.
4. Anyone presses **Start Match**. Bots fill both teams to three.

If the other computer cannot connect, allow Node.js through the host's firewall for port 8080 (Windows asks on first run; macOS: System Settings → Network → Firewall).

## Play from different houses

The server must be reachable on the internet over HTTPS so the browser can use secure WebSockets (`wss://`). The client always connects back to the host that served the page, so the invite link is correct on any host with no extra settings.

Pick one:

- **Render** (`render.yaml` in this folder): on render.com choose *New → Blueprint*, select this repository, deploy. You get `https://<name>.onrender.com`.
- **Fly.io** (`fly.toml` + `Dockerfile`): `fly launch --copy-config --now` from this folder.
- **Any Docker host:** `docker build -t afterglow . && docker run -p 8080:8080 afterglow`, behind a TLS-terminating proxy that forwards WebSocket upgrades on `/ws`.
- **Quick tunnel from your own computer:** run `npm start`, then `npx cloudflared tunnel --url http://localhost:8080` and start the server with `PUBLIC_URL=https://<the-tunnel-url> npm start` so the lobby shows that address in the invite link.

Environment variables: `PORT` (default 8080), `PUBLIC_URL` (optional; overrides the address used in invite links).

One server process holds all rooms in memory, so run a single instance (no horizontal scaling).

## Controls

| | |
|---|---|
| Move / jump | WASD / Space |
| Aim / fire | Mouse / left button |
| Signature | **E** — Riptide: press to start skating a path, press again to release the current. Clank: hold to preview the bumper, mouse wheel turns the launch arrow, release to place, right-click cancels |
| Ultimate | **Q** when the meter is full |
| Menu / settings | Esc (sensitivity, volume, camera shake, quality, change operator, spectate) |
| Spectator | click: next player · F: free camera · N: bot paths and navigation failures · G: collision view |

## What is authoritative

The server owns movement validation, damage, cooldowns, scoring, respawns, abilities and bots (`server/`).
Clients predict their own movement with the same shared step function and reconcile against snapshots, interpolate everyone else, and play effects and sound (`client/`).
`shared/arena.ts` is the single collision definition used by player movement, projectiles, bots, the camera and the map art.

If a player drops, a bot holds their slot and score; reopening the invite link in the same tab or window puts them back in it. Rooms survive five minutes with nobody connected.

## Checks

```bash
npm run test:nav     # walks every bot route with the real mover; prints spawn-to-point travel times per team
npm run test:sim     # Slipstream -> Bumper -> balcony, wave carry/push, pinball hit cap, balcony drop
npm run test:match   # headless all-bot match, reports route usage and navigation failures
npm run dev          # then, in another terminal:
node scripts/e2e.mjs # two separate browser sessions create/join/play (FULL=1 also finishes, rematches, reconnects)
```
