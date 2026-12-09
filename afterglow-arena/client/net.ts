import type { ClientMsg, ServerMsg } from '../shared/protocol';

export class Net {
  ws: WebSocket | null = null;
  onMsg: (m: ServerMsg) => void = () => {};
  onClose: () => void = () => {};
  rtt = 0;
  private pingT = 0;

  connect(): Promise<void> {
    return new Promise((res, rej) => {
      // same host that served the page, so invite links work on localhost, LAN and https hosts alike
      const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
      this.ws = ws;
      ws.onopen = () => res();
      ws.onerror = () => rej(new Error('Could not reach the game server'));
      ws.onclose = () => { if (this.ws === ws) { this.ws = null; this.onClose(); } };
      ws.onmessage = (e) => {
        const m = JSON.parse(e.data) as ServerMsg;
        if (m.t === 'pong') { this.rtt = this.rtt * 0.8 + (performance.now() - m.c) * 0.2; return; }
        this.onMsg(m);
      };
      clearInterval(this.pingT);
      this.pingT = window.setInterval(() => this.send({ t: 'ping', c: performance.now() }), 2000);
    });
  }
  get open() { return !!this.ws && this.ws.readyState === 1; }
  send(m: ClientMsg) { if (this.open) this.ws!.send(JSON.stringify(m)); }
  close() { const w = this.ws; this.ws = null; w?.close(); }
}
