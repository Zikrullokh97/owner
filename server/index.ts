import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import cors from 'cors';
import { Server as SocketIOServer } from 'socket.io';
import { CLIENT_DIST_DIR, HOST, PORT, UPLOADS_DIR, ensureDirectories } from './config.js';
import { getDb, logActivity } from './db.js';
import { seedIfNeeded } from './seed.js';
import { loadInitialRealPdfsIfNeeded } from './realDataLoader.js';
import { restoreAudioAndSettingsFromSupabase } from './supabaseSync.js';
import { BellEngine } from './bellEngine.js';
import { createAuthRouter } from './routes/auth.js';
import { createPublicRouter } from './routes/public.js';
import { createAdminRouter } from './routes/admin.js';
import { getBishkekNow } from './timeUtils.js';

export async function createServerApp() {
  ensureDirectories();
  const db = getDb();
  seedIfNeeded(db);
  await loadInitialRealPdfsIfNeeded(db);
  await restoreAudioAndSettingsFromSupabase(db);

  // Reset online statuses on fresh boot
  db.prepare('UPDATE monitors SET online = 0').run();
  db.prepare('UPDATE audio_devices SET online = 0').run();

  const app = express();
  if (process.env.TRUST_PROXY === '1' || process.env.NODE_ENV === 'production') {
    app.set('trust proxy', 1);
  }

  // Optional direct HTTPS (or run behind Nginx/Caddy TLS reverse proxy)
  const certPath = process.env.HTTPS_CERT_PATH;
  const keyPath = process.env.HTTPS_KEY_PATH;
  const useDirectHttps = Boolean(certPath && keyPath && fs.existsSync(certPath) && fs.existsSync(keyPath));
  const httpServer = useDirectHttps
    ? https.createServer({ cert: fs.readFileSync(certPath!), key: fs.readFileSync(keyPath!) }, app)
    : http.createServer(app);

  const io = new SocketIOServer(httpServer, {
    cors: { origin: '*' },
    pingInterval: 10000,
    pingTimeout: 8000
  });

  const bellEngine = new BellEngine(db, io);
  bellEngine.start();

  // Security headers (XSS, Clickjacking, MIME sniffing, Referrer, HSTS)
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('X-XSS-Protection', '1; mode=block');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' data: blob:; media-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self' ws: wss:;"
    );
    if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  const allowedOrigins = process.env.CORS_ORIGIN
    ? process.env.CORS_ORIGIN.split(',').map(o => o.trim()).filter(Boolean)
    : '*';
  app.use(cors({ origin: allowedOrigins }));
  app.use(express.json({ limit: '5mb' }));
  app.use('/uploads', express.static(UPLOADS_DIR));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, time: getBishkekNow().iso, https: useDirectHttps });
  });

  app.use(['/documents', '/attend', '/verify', '/api/admin/attendance', '/api/admin/announcements', '/api/admin/audit-logs', '/api/admin/users', '/api/admin/roles'], (_req, res) => { res.sendStatus(410); });
  app.use('/api/auth', createAuthRouter(db));
  app.use('/api/public', createPublicRouter(db));
  app.use('/api/admin', createAdminRouter(() => getDb(), io, bellEngine));

  // Track socket connections for monitors, audio devices, and admins
  io.on('connection', socket => {
    socket.on('admin:join', () => {
      socket.join('admin');
      socket.join('bell_listeners');
    });

    socket.on('bell:listen', (payload?: { deviceKey?: string }) => {
      socket.join('bell_listeners');
      if (payload?.deviceKey) {
        socket.data.deviceKey = String(payload.deviceKey);
      }
    });

    socket.on('monitor:register', (payload: { monitorNumber?: number }) => {
      const num = Number(payload?.monitorNumber);
      if (!Number.isInteger(num) || num < 1) return;
      socket.data.role = 'monitor';
      socket.data.monitorNumber = num;
      socket.join('displays');
      socket.join(`monitor:${num}`);
      const nowIso = getBishkekNow().iso;
      getDb()
        .prepare('UPDATE monitors SET online = 1, last_seen_at = ? WHERE monitor_number = ?')
        .run(nowIso, num);
      io.to('admin').emit('device:status_changed');
    });

    socket.on('audio:register', (payload: { deviceNumber?: number; audioUnlocked?: boolean }) => {
      const num = Number(payload?.deviceNumber);
      if (!Number.isInteger(num) || num < 1) return;
      socket.data.role = 'audio';
      socket.data.deviceNumber = num;
      socket.join('audio_clients');
      socket.join(`audio:${num}`);
      const nowIso = getBishkekNow().iso;
      getDb()
        .prepare('UPDATE audio_devices SET online = 1, audio_unlocked = ?, last_seen_at = ? WHERE device_number = ?')
        .run(payload?.audioUnlocked ? 1 : 0, nowIso, num);
      io.to('admin').emit('device:status_changed');
    });

    socket.on('audio:heartbeat', (payload: { deviceNumber?: number; audioUnlocked?: boolean }) => {
      const num = Number(payload?.deviceNumber);
      if (!Number.isInteger(num) || num < 1) return;
      const nowIso = getBishkekNow().iso;
      getDb()
        .prepare('UPDATE audio_devices SET online = 1, audio_unlocked = ?, last_seen_at = ? WHERE device_number = ?')
        .run(payload?.audioUnlocked ? 1 : 0, nowIso, num);
    });

    socket.on('audio:played', (payload: { deviceNumber?: number; execKey?: string }) => {
      if (payload?.execKey) {
        getDb()
          .prepare("UPDATE bell_history SET status = 'played' WHERE exec_key = ? AND status = 'sent'")
          .run(payload.execKey);
        io.to('admin').emit('bell:history_updated');
        logActivity(getDb(), 'info', 'audio', `Аудио түзмөк #${payload.deviceNumber} коңгуроону ойнотту`, payload);
      }
    });

    socket.on('admin:mic_broadcast', (payload: { audioBase64?: string; mimeType?: string; seq?: number }) => {
      if (payload?.audioBase64) {
        io.to('audio_clients').emit('audio:live_chunk', payload);
      }
    });

    socket.on('admin:mic_stop', () => {
      io.to('audio_clients').emit('audio:live_stop');
    });

    socket.on('disconnect', () => {
      if (socket.data.role === 'monitor' && socket.data.monitorNumber) {
        const room = io.sockets.adapter.rooms.get(`monitor:${socket.data.monitorNumber}`);
        if (!room || room.size === 0) {
          getDb()
            .prepare('UPDATE monitors SET online = 0 WHERE monitor_number = ?')
            .run(socket.data.monitorNumber);
          io.to('admin').emit('device:status_changed');
        }
      } else if (socket.data.role === 'audio' && socket.data.deviceNumber) {
        const room = io.sockets.adapter.rooms.get(`audio:${socket.data.deviceNumber}`);
        if (!room || room.size === 0) {
          getDb()
            .prepare('UPDATE audio_devices SET online = 0 WHERE device_number = ?')
            .run(socket.data.deviceNumber);
          io.to('admin').emit('device:status_changed');
        }
      }
    });
  });

  // Serve built frontend in production
  if (fs.existsSync(CLIENT_DIST_DIR)) {
    app.use(express.static(CLIENT_DIST_DIR));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/') || req.path.startsWith('/uploads/') || req.path.startsWith('/socket.io/')) {
        next();
        return;
      }
      res.sendFile(path.join(CLIENT_DIST_DIR, 'index.html'));
    });
  }

  return { app, httpServer, io, db: getDb(), bellEngine };
}

// Start server if executed directly
const isMain =
  process.argv[1] &&
  (process.argv[1].endsWith('index.ts') || process.argv[1].endsWith('index.js'));

if (isMain) {
  createServerApp().then(({ httpServer, bellEngine }) => {
    httpServer.listen(PORT, HOST, () => {
      console.log(`\n  EduSphere Smart Display & Smart Bell server running:`);
      console.log(`  Local:   http://localhost:${PORT}/admin`);
      console.log(`  Network: http://0.0.0.0:${PORT}/admin`);
      console.log(`  Displays: /display/1, /display/2, /display/3`);
      console.log(`  Audio:    /audio/1, /audio/2\n`);
    });

    const shutdown = () => {
      bellEngine.stop();
      httpServer.close(() => process.exit(0));
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  });
}
