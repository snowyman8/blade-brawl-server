const express = require('express');
const { createServer } = require('http');
const { Server } = require('socket.io');

const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: { origin: '*' },
  pingTimeout: 20000,
  pingInterval: 10000,
});

app.get('/', (_req, res) => res.send('Blade Brawl server running'));

// rooms: code -> { host: socketId, players: Set<socketId> }
const rooms = new Map();

io.on('connection', (socket) => {
  let myCode = null;

  socket.on('host', ({ code }) => {
    if (rooms.has(code)) {
      socket.emit('host_err', { msg: 'Code already in use — try a different one' });
      return;
    }
    myCode = code;
    rooms.set(code, { host: socket.id, players: new Set([socket.id]) });
    socket.join(code);
    socket.emit('hosted', { myId: socket.id });
    console.log(`Room ${code} created by ${socket.id}`);
  });

  socket.on('join', ({ code }) => {
    const room = rooms.get(code);
    if (!room) {
      socket.emit('join_err', { msg: 'Room not found — check the code' });
      return;
    }
    myCode = code;
    room.players.add(socket.id);
    socket.join(code);
    // Tell joiner: their own ID + every existing player's ID (so they can send intros)
    const others = [...room.players].filter(id => id !== socket.id);
    socket.emit('joined', { myId: socket.id, players: others });
    // Tell everyone else a new player arrived
    socket.to(code).emit('peer_join', { id: socket.id });
    console.log(`${socket.id} joined room ${code} (${room.players.size} players)`);
  });

  // Targeted intro — goes to one specific peer
  socket.on('intro', ({ to, ...data }) => {
    if (to) io.to(to).emit('intro', { id: socket.id, ...data });
    else socket.to(myCode).emit('intro', { id: socket.id, ...data });
  });

  // Position/state — broadcast to everyone else in the room
  socket.on('state', (data) => {
    socket.to(myCode).emit('state', { id: socket.id, ...data });
  });

  // Hit — routed to specific target by socket ID
  socket.on('hit', ({ to, ...data }) => {
    io.to(to).emit('hit', { fromId: socket.id, ...data });
  });

  // Death — broadcast to room
  socket.on('death', (data) => {
    socket.to(myCode).emit('death', { id: socket.id, ...data });
  });

  // Ammo crate state — broadcast to room
  socket.on('crate', (data) => {
    socket.to(myCode).emit('crate', data);
  });

  // Host starts match — broadcast to entire room including host
  socket.on('start', (data) => {
    io.to(myCode).emit('start', data);
  });

  // Game over — broadcast to entire room
  socket.on('end', (data) => {
    io.to(myCode).emit('end', data);
  });

  socket.on('disconnect', () => {
    if (!myCode) return;
    const room = rooms.get(myCode);
    if (!room) return;
    room.players.delete(socket.id);
    io.to(myCode).emit('peer_leave', { id: socket.id });
    if (room.players.size === 0) {
      rooms.delete(myCode);
      console.log(`Room ${myCode} closed`);
    }
  });
});

const PORT = process.env.PORT || 3000;
httpServer.listen(PORT, () => console.log(`Blade Brawl server listening on port ${PORT}`));
