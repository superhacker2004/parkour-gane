import express from 'express';
import http from 'http';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

interface PlayerRecord {
  id: string;
  name: string;
  color: string;
  pos: [number, number, number];
  vel: [number, number, number];
  yaw: number;
  pitch: number;
  anim: string;
  flipProgress: number;
  score: number;
  orbs: number;
  lastSeen: number;
}

interface Room {
  code: string;
  players: Map<string, { ws: WebSocket; data: PlayerRecord }>;
  createdAt: number;
}

const rooms = new Map<string, Room>();

function sanitizeRoomCode(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
}

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[crypto.randomInt(0, chars.length)];
  }
  return rooms.has(code) ? generateRoomCode() : code;
}

function sanitizeName(raw: unknown): string {
  if (typeof raw !== 'string') return 'Бегун';
  const cleaned = raw.replace(/[<>]/g, '').trim().slice(0, 18);
  return cleaned || 'Бегун';
}

function sanitizeColor(raw: unknown): string {
  if (typeof raw === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw)) {
    return raw;
  }
  return '#22d3ee';
}

function clampNum(val: unknown, min: number, max: number, fallback = 0): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, val));
}

function sanitizeVec3(raw: unknown, min: number, max: number, def: [number, number, number]): [number, number, number] {
  if (!Array.isArray(raw) || raw.length !== 3) return def;
  return [
    clampNum(raw[0], min, max, def[0]),
    clampNum(raw[1], min, max, def[1]),
    clampNum(raw[2], min, max, def[2])
  ];
}

const ALLOWED_ANIMS = new Set([
  'idle', 'walk', 'sprint', 'jump', 'fall',
  'wallrun', 'climb', 'slide', 'frontflip', 'backflip', 'roll', 'vault', 'crouch'
]);

function broadcastToRoom(room: Room, payload: unknown, excludeId?: string): void {
  const msg = JSON.stringify(payload);
  for (const [pid, client] of room.players.entries()) {
    if (pid === excludeId) continue;
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(msg);
    }
  }
}

async function startServer() {
  const app = express();
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, rooms: rooms.size });
  });

  app.get('/api/rooms/:code', (req, res) => {
    const code = sanitizeRoomCode(req.params.code);
    const room = rooms.get(code);
    if (!room) {
      res.status(404).json({ exists: false, count: 0 });
      return;
    }
    res.json({ exists: true, code: room.code, count: room.players.size });
  });

  const server = http.createServer(app);

  // WebSocket сервер на отдельном пути /ws, чтобы не конфликтовать с Vite
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    maxPayload: 16 * 1024
  });

  wss.on('connection', (ws) => {
    let currentRoom: Room | null = null;
    let currentPlayerId: string | null = null;

    const leaveCurrentRoom = () => {
      if (currentRoom && currentPlayerId) {
        currentRoom.players.delete(currentPlayerId);
        broadcastToRoom(currentRoom, {
          type: 'player_left',
          id: currentPlayerId
        });
        if (currentRoom.players.size === 0) {
          rooms.delete(currentRoom.code);
        }
      }
      currentRoom = null;
      currentPlayerId = null;
    };

    ws.on('message', (rawBuf) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(rawBuf.toString('utf8'));
      } catch {
        return;
      }
      if (!msg || typeof msg.type !== 'string') return;

      if (msg.type === 'create_room' || msg.type === 'join_room') {
        leaveCurrentRoom();

        let code = msg.type === 'create_room'
          ? generateRoomCode()
          : sanitizeRoomCode(msg.roomCode);

        if (!code || code.length < 4) {
          ws.send(JSON.stringify({ type: 'error', message: 'Некорректный код комнаты' }));
          return;
        }

        let room = rooms.get(code);
        if (!room) {
          // Если комната создаётся или друг открыл ссылку, создаём комнату с этим кодом
          room = {
            code,
            players: new Map(),
            createdAt: Date.now()
          };
          rooms.set(code, room);
        }

        if (room.players.size >= 12) {
          ws.send(JSON.stringify({ type: 'error', message: 'Комната переполнена (максимум 12 игроков)' }));
          return;
        }

        const playerId = crypto.randomUUID().slice(0, 12);
        const spawnOffset = (room.players.size % 6) * 2.2 - 4.4;
        const playerRecord: PlayerRecord = {
          id: playerId,
          name: sanitizeName(msg.name),
          color: sanitizeColor(msg.color),
          pos: [spawnOffset, 18.2, 6],
          vel: [0, 0, 0],
          yaw: 0,
          pitch: 0,
          anim: 'idle',
          flipProgress: 0,
          score: 0,
          orbs: 0,
          lastSeen: Date.now()
        };

        currentRoom = room;
        currentPlayerId = playerId;

        const existingPlayers = Array.from(room.players.values()).map((p) => p.data);
        room.players.set(playerId, { ws, data: playerRecord });

        ws.send(JSON.stringify({
          type: 'room_joined',
          roomCode: room.code,
          playerId,
          self: playerRecord,
          players: existingPlayers
        }));

        broadcastToRoom(room, {
          type: 'player_joined',
          player: playerRecord
        }, playerId);
        return;
      }

      if (!currentRoom || !currentPlayerId) return;
      const clientEntry = currentRoom.players.get(currentPlayerId);
      if (!clientEntry) return;

      if (msg.type === 'state') {
        const d = clientEntry.data;
        d.pos = sanitizeVec3(msg.pos, -600, 600, d.pos);
        d.vel = sanitizeVec3(msg.vel, -120, 120, d.vel);
        d.yaw = clampNum(msg.yaw, -100, 100, d.yaw);
        d.pitch = clampNum(msg.pitch, -1.6, 1.6, d.pitch);
        d.anim = typeof msg.anim === 'string' && ALLOWED_ANIMS.has(msg.anim) ? msg.anim : 'idle';
        d.flipProgress = clampNum(msg.flipProgress, -10, 10, 0);
        d.score = Math.floor(clampNum(msg.score, 0, 10000000, d.score));
        d.orbs = Math.floor(clampNum(msg.orbs, 0, 100, d.orbs));
        d.lastSeen = Date.now();

        broadcastToRoom(currentRoom, {
          type: 'player_state',
          id: currentPlayerId,
          pos: d.pos,
          vel: d.vel,
          yaw: d.yaw,
          pitch: d.pitch,
          anim: d.anim,
          flipProgress: d.flipProgress,
          score: d.score,
          orbs: d.orbs
        }, currentPlayerId);
      } else if (msg.type === 'trick_event') {
        const label = typeof msg.label === 'string' ? msg.label.replace(/[<>]/g, '').slice(0, 40) : '';
        if (!label) return;
        broadcastToRoom(currentRoom, {
          type: 'player_trick',
          id: currentPlayerId,
          name: clientEntry.data.name,
          color: clientEntry.data.color,
          label,
          pos: clientEntry.data.pos
        }, currentPlayerId);
      } else if (msg.type === 'beacon_ping') {
        broadcastToRoom(currentRoom, {
          type: 'beacon_ping',
          id: currentPlayerId,
          name: clientEntry.data.name,
          color: clientEntry.data.color,
          pos: clientEntry.data.pos
        }, currentPlayerId);
      }
    });

    ws.on('close', () => {
      leaveCurrentRoom();
    });

    ws.on('error', () => {
      leaveCurrentRoom();
    });
  });

  if (IS_PROD) {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa'
    });
    app.use(vite.middlewares);
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Skyline Stride server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
