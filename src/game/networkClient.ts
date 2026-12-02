import { PlayerAnimState, RemotePlayerRecord } from './types';

export interface NetworkCallbacks {
  onRoomJoined: (roomCode: string, selfId: string, existingPlayers: RemotePlayerRecord[], selfPos?: [number, number, number]) => void;
  onPlayerJoined: (player: RemotePlayerRecord) => void;
  onPlayerLeft: (id: string) => void;
  onPlayerState: (update: Partial<RemotePlayerRecord> & { id: string }) => void;
  onPlayerTrick: (payload: { id: string; name: string; color: string; label: string; pos: [number, number, number] }) => void;
  onBeaconPing: (payload: { id: string; name: string; color: string; pos: [number, number, number] }) => void;
  onError: (message: string) => void;
  onStatusChange: (connected: boolean) => void;
}

export class NetworkClient {
  private ws: WebSocket | null = null;
  private callbacks: NetworkCallbacks;
  public roomCode: string | null = null;
  public selfId: string | null = null;

  constructor(callbacks: NetworkCallbacks) {
    this.callbacks = callbacks;
  }

  private getWsUrl(): string {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ws`;
  }

  public connectAndSend(initialPayload: Record<string, unknown>): void {
    this.disconnect();
    const ws = new WebSocket(this.getWsUrl());
    this.ws = ws;

    ws.onopen = () => {
      this.callbacks.onStatusChange(true);
      ws.send(JSON.stringify(initialPayload));
    };

    ws.onmessage = (evt) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(evt.data));
      } catch {
        return;
      }
      if (!msg || typeof msg.type !== 'string') return;

      switch (msg.type) {
        case 'room_joined':
          this.roomCode = String(msg.roomCode || '');
          this.selfId = String(msg.playerId || '');
          this.callbacks.onRoomJoined(
            this.roomCode,
            this.selfId,
            Array.isArray(msg.players) ? (msg.players as RemotePlayerRecord[]) : [],
            (msg.self as RemotePlayerRecord | undefined)?.pos
          );
          break;
        case 'player_joined':
          if (msg.player) this.callbacks.onPlayerJoined(msg.player as RemotePlayerRecord);
          break;
        case 'player_left':
          if (typeof msg.id === 'string') this.callbacks.onPlayerLeft(msg.id);
          break;
        case 'player_state':
          if (typeof msg.id === 'string') {
            this.callbacks.onPlayerState(msg as Partial<RemotePlayerRecord> & { id: string });
          }
          break;
        case 'player_trick':
          this.callbacks.onPlayerTrick(msg as { id: string; name: string; color: string; label: string; pos: [number, number, number] });
          break;
        case 'beacon_ping':
          this.callbacks.onBeaconPing(msg as { id: string; name: string; color: string; pos: [number, number, number] });
          break;
        case 'error':
          this.callbacks.onError(String(msg.message || 'Ошибка подключения'));
          break;
      }
    };

    ws.onclose = () => {
      this.callbacks.onStatusChange(false);
    };

    ws.onerror = () => {
      this.callbacks.onError('Не удалось подключиться к серверу комнаты');
    };
  }

  public createRoom(name: string, color: string): void {
    this.connectAndSend({ type: 'create_room', name, color });
  }

  public joinRoom(roomCode: string, name: string, color: string): void {
    this.connectAndSend({ type: 'join_room', roomCode, name, color });
  }

  public sendState(payload: {
    pos: [number, number, number];
    vel: [number, number, number];
    yaw: number;
    pitch: number;
    anim: PlayerAnimState;
    flipProgress: number;
    score: number;
    orbs: number;
  }): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN && this.roomCode) {
      this.ws.send(JSON.stringify({ type: 'state', ...payload }));
    }
  }

  public sendTrick(label: string): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN && this.roomCode) {
      this.ws.send(JSON.stringify({ type: 'trick_event', label }));
    }
  }

  public sendBeaconPing(): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN && this.roomCode) {
      this.ws.send(JSON.stringify({ type: 'beacon_ping' }));
    }
  }

  public disconnect(): void {
    if (this.ws) {
      this.ws.onopen = null;
      this.ws.onmessage = null;
      this.ws.onclose = null;
      this.ws.onerror = null;
      this.ws.close();
      this.ws = null;
    }
    this.roomCode = null;
    this.selfId = null;
  }
}
