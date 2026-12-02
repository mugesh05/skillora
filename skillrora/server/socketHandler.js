// Socket.IO with JWT auth. Clients connect with: io(url, { auth: { token } })
// Rooms: "user:<id>" (auto-joined) and "conversation:<id>" (participants only).
import { Server as SocketIOServer } from 'socket.io';
import http from 'http';
import { db } from './db.js';
import { verifyToken } from './middleware/auth.js';

export function attachSocketIO(app) {
  const server = http.createServer(app);
  const io = new SocketIOServer(server, {
    cors: { origin: process.env.CORS_ORIGIN || 'http://localhost:5173', credentials: true },
  });

  io.use((socket, next) => {
    try {
      const user = verifyToken(socket.handshake.auth?.token || '');
      if (!user) return next(new Error('Authentication required'));
      socket.data.user = { id: user.id, role: user.role, name: user.name };
      next();
    } catch {
      next(new Error('Invalid or expired session'));
    }
  });

  const canJoin = (user, room) => {
    if (typeof room !== 'string') return false;
    if (room === `user:${user.id}`) return true;
    const m = /^conversation:(\d+)$/.exec(room);
    if (!m) return false;
    const convo = db.prepare('SELECT user1_id, user2_id FROM conversations WHERE id = ?').get(Number(m[1]));
    return !!convo && (convo.user1_id === user.id || convo.user2_id === user.id);
  };

  io.on('connection', (socket) => {
    const { user } = socket.data;
    socket.join(`user:${user.id}`);

    socket.on('joinRoom', (room, ack) => {
      const ok = canJoin(user, room);
      if (ok) socket.join(room);
      if (typeof ack === 'function') ack({ ok });
    });

    socket.on('message', (data) => {
      const room = data?.room;
      if (!canJoin(user, room) || !socket.rooms.has(room)) return; // must be a joined, permitted room
      io.to(room).emit('message', { sender: user.id, message: String(data?.message ?? '').slice(0, 5000) });
    });
  });

  return server;
}
