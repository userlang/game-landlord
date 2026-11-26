/**
 * WebSocket 传输层：连接、重连、心跳、事件分发。
 * 后端 1800 秒读空闲即断开，所以心跳是必须的（虽然心跳本身不会有任何回复）。
 */

import { ServerEvent } from '../protocol/codes';
import { clearRepeat, clearTimer, openSocket, setRepeat, setTimer, type TimerHandle } from './timers';

export interface Wire {
  code: string;
  data: string | null;
  info?: string | null;
}

export type ServerHandler = (msg: Wire) => void;
export type StatusHandler = (status: TransportStatus, detail?: string) => void;

export type TransportStatus = 'connecting' | 'open' | 'closed' | 'error';

const HEARTBEAT_MS = 20_000;
const RECONNECT_BASE_MS = 1_000;
const RECONNECT_MAX_MS = 10_000;

export class Transport {
  private ws: WebSocket | null = null;
  private heartbeat: TimerHandle | null = null;
  private reconnectTimer: TimerHandle | null = null;
  private attempts = 0;
  private closedByUser = false;

  private readonly handlers = new Set<ServerHandler>();
  private readonly statuses = new Set<StatusHandler>();

  constructor(private readonly url: string) {}

  onMessage(fn: ServerHandler): () => void {
    this.handlers.add(fn);
    return () => this.handlers.delete(fn);
  }

  onStatus(fn: StatusHandler): () => void {
    this.statuses.add(fn);
    return () => this.statuses.delete(fn);
  }

  get ready(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  connect(): void {
    this.closedByUser = false;
    this.open();
  }

  close(): void {
    this.closedByUser = true;
    this.clearTimers();
    this.ws?.close();
    this.ws = null;
  }

  private open(): void {
    this.emitStatus('connecting');
    let ws: WebSocket;
    try {
      ws = openSocket(this.url);
    } catch (e) {
      this.emitStatus('error', String(e));
      this.scheduleReconnect();
      return;
    }
    this.ws = ws;

    ws.onopen = () => {
      this.attempts = 0;
      this.emitStatus('open');
      this.startHeartbeat();
    };
    ws.onmessage = (ev: MessageEvent<string>) => {
      const msg = decodeWire(ev.data);
      if (!msg) return;
      for (const h of this.handlers) h(msg);
    };
    ws.onerror = () => this.emitStatus('error');
    ws.onclose = () => {
      this.clearTimers();
      this.emitStatus('closed');
      if (!this.closedByUser) this.scheduleReconnect();
    };
  }

  send(code: string, data?: unknown): void {
    if (!this.ready) return;
    const payload: Wire = { code, data: encodeData(data) };
    this.ws!.send(JSON.stringify(payload));
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer !== null) return;
    const delay = Math.min(RECONNECT_BASE_MS * 2 ** this.attempts, RECONNECT_MAX_MS);
    this.attempts++;
    this.reconnectTimer = setTimer(() => {
      this.reconnectTimer = null;
      this.open();
    }, delay);
  }

  private startHeartbeat(): void {
    this.clearTimers();
    this.heartbeat = setRepeat(() => {
      if (this.ready) this.send(ServerEvent.CLIENT_HEAD_BEAT, '');
    }, HEARTBEAT_MS);
  }

  private clearTimers(): void {
    clearRepeat(this.heartbeat);
    clearTimer(this.reconnectTimer);
    this.heartbeat = null;
    this.reconnectTimer = null;
  }

  private emitStatus(status: TransportStatus, detail?: string): void {
    for (const s of this.statuses) s(status, detail);
  }
}

/** 后端 data 一律是字符串：有的事件是 JSON，有的是裸文本（昵称、房间号）。 */
function encodeData(data: unknown): string | null {
  if (data === null || data === undefined) return null;
  if (typeof data === 'string') return data;
  return JSON.stringify(data);
}

function decodeWire(raw: string): Wire | null {
  try {
    const obj = JSON.parse(raw) as Partial<Wire>;
    if (!obj || typeof obj.code !== 'string') return null;
    return { code: obj.code, data: obj.data ?? null, info: obj.info ?? null };
  } catch {
    return null;
  }
}
