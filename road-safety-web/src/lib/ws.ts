import type { WsClientEvent, WsServerEvent } from '@samplewave-51bit/dispatch-core';

export class DispatchWsClient {
  private ws: WebSocket | null = null;
  private closedManually = false;

  constructor(
    private readonly token: string | undefined,
    private readonly onEvent: (event: WsServerEvent) => void,
    private readonly onOpen?: (client: DispatchWsClient) => void,
  ) {}

  connect(): void {
    this.closedManually = false;
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const base =
      import.meta.env.VITE_WS_URL ?? `${protocol}//${window.location.host}`;
    const url = this.token
      ? `${base}/ws?token=${encodeURIComponent(this.token)}`
      : `${base}/ws`;

    this.ws = new WebSocket(url);
    this.ws.onopen = () => {
      this.onOpen?.(this);
    };
    this.ws.onmessage = (msg) => {
      try {
        const parsed = JSON.parse(String(msg.data)) as WsServerEvent;
        this.onEvent(parsed);
      } catch {
        // ignore malformed frames
      }
    };
    this.ws.onclose = () => {
      if (!this.closedManually) {
        setTimeout(() => this.connect(), 2500);
      }
    };
  }

  send(event: WsClientEvent): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(event));
    }
  }

  close(): void {
    this.closedManually = true;
    this.ws?.close();
    this.ws = null;
  }
}
