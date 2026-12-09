// AFTERGLOW ARENA server: static files + authoritative rooms over WebSocket on one port.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import type { ClientMsg, ServerInfo } from '../shared/protocol';
import { Room, type P } from './room';

const DEV = process.argv.includes('--dev');
const PORT = Number(process.env.PORT || 8080);
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/$/, '');
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const dist = path.join(root, 'dist');

function lanIps(): string[] {
  const out: string[] = [];
  for (const list of Object.values(os.networkInterfaces())) for (const i of list ?? []) if (i.family === 'IPv4' && !i.internal) out.push(i.address);
  return out;
}
const info = (): ServerInfo => ({ lan: lanIps(), port: PORT, publicUrl: PUBLIC_URL });

const rooms = new Map<string, Room>();
function newCode(): string {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  for (;;) { let c = ''; for (let i = 0; i < 4; i++) c += A[(Math.random() * A.length) | 0]; if (!rooms.has(c)) return c; }
}

const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };

async function main() {
  let vite: any = null;
  const server = http.createServer((req, res) => {
    const url = (req.url || '/').split('?')[0];
    if (url === '/api/info') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(info())); return; }
    if (url === '/healthz') { res.writeHead(200); res.end(`ok rooms=${rooms.size}`); return; }
    if (vite) { vite.middlewares(req, res); return; }
    let file = path.join(dist, path.normalize(url).replace(/^(\.\.[/\\])+/, ''));
    if (!file.startsWith(dist) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(dist, 'index.html');
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404); res.end('Build the client first: npm run build'); return; }
      const ext = path.extname(file);
      res.writeHead(200, { 'content-type': MIME[ext] || 'application/octet-stream', 'cache-control': ext === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable' });
      res.end(data);
    });
  });
  if (DEV) {
    const { createServer } = await import('vite');
    vite = await createServer({ root, server: { middlewareMode: true, hmr: { server } }, appType: 'spa' });
  }

  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
  server.on('upgrade', (req, sock, head) => {
    if ((req.url || '').split('?')[0] !== '/ws') return; // leave other upgrades (vite hmr) alone
    wss.handleUpgrade(req, sock, head, (ws) => wss.emit('connection', ws, req));
  });
  wss.on('connection', (ws) => {
    let room: Room | null = null, me: P | null = null;
    (ws as any).alive = true;
    ws.on('pong', () => ((ws as any).alive = true));
    ws.on('message', (raw) => {
      let m: ClientMsg;
      try { m = JSON.parse(String(raw)); } catch { return; }
      if (!m || typeof m !== 'object') return;
      if (m.t === 'hello') {
        if (me) return;
        if (m.mode === 'create') { room = new Room(newCode(), info); rooms.set(room.code, room); console.log(`room ${room.code} created (${rooms.size} open)`); }
        else room = rooms.get(String(m.code || '').toUpperCase().trim()) ?? null;
        if (!room) { ws.send(JSON.stringify({ t: 'err', msg: 'No room with that code. Check the code or create a new room.' })); return; }
        const r = room.join(ws, String(m.name || 'Player'), m.token);
        if (typeof r === 'string') { ws.send(JSON.stringify({ t: 'err', msg: r })); room = null; return; }
        me = r;
        return;
      }
      if (room && me && me.ws === ws) { try { room.onMessage(me, m); } catch (e) { console.error('message error', e); } }
    });
    ws.on('close', () => { if (room && me && me.ws === ws) room.disconnect(me); });
    ws.on('error', () => {});
  });

  // heartbeat + room cleanup
  setInterval(() => {
    for (const ws of wss.clients) { if (!(ws as any).alive) { ws.terminate(); continue; } (ws as any).alive = false; ws.ping(); }
    const now = Date.now();
    for (const [code, r] of rooms) {
      const live = r.players.some((p) => p.ws);
      if (live) { r.emptySince = 0; continue; }
      if (!r.emptySince) r.emptySince = now;
      // keep an empty room for five minutes so a dropped player can reconnect to the same score
      if (now - r.emptySince > 5 * 60_000) { r.stopLoop(); rooms.delete(code); console.log(`room ${code} closed`); }
    }
  }, 15_000);

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`\n  AFTERGLOW ARENA ${DEV ? '(dev)' : ''}`);
    console.log(`  this computer : http://localhost:${PORT}`);
    for (const ip of lanIps()) console.log(`  same network  : http://${ip}:${PORT}`);
    if (PUBLIC_URL) console.log(`  public        : ${PUBLIC_URL}`);
    console.log('');
  });
}
main();
