import { WebSocketServer } from 'ws';
import { verifyToken } from './auth.js';
import { get } from './db.js';

let wss = null;
/** @type {Map<import('ws').WebSocket, {userId: string, role: string, name: string}>} */
const clients = new Map();

function send(ws, type, data) {
  if (ws.readyState === 1) {
    try {
      ws.send(JSON.stringify({ type, data, ts: new Date().toISOString() }));
    } catch {
      // Ignore a single failed socket; the close handler removes it.
    }
  }
}

export function initRealtime(server) {
  wss = new WebSocketServer({ server, path: '/ws' });
  wss.on('connection', (ws, req) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      const token = url.searchParams.get('token');
      if (!token) throw new Error('Missing token');
      const payload = verifyToken(token);
      const user = get('SELECT id, role, name, is_active FROM users WHERE id = ?', payload.sub);
      if (!user || !user.is_active) throw new Error('Inactive user');
      clients.set(ws, { userId: user.id, role: user.role, name: user.name });
      ws.isAlive = true;
      ws.on('pong', () => { ws.isAlive = true; });
      ws.on('close', () => clients.delete(ws));
      ws.on('error', () => clients.delete(ws));
      send(ws, 'connected', { userId: user.id, role: user.role, onlineClients: clients.size });
    } catch {
      try { ws.close(1008, 'Unauthorized'); } catch { /* noop */ }
    }
  });

  const heartbeat = setInterval(() => {
    for (const [ws, meta] of clients.entries()) {
      if (ws.isAlive === false) {
        clients.delete(ws);
        try { ws.terminate(); } catch { /* noop */ }
        continue;
      }
      ws.isAlive = false;
      try { ws.ping(); } catch { clients.delete(ws); }
    }
  }, 30000);
  heartbeat.unref?.();
  wss.on('close', () => clearInterval(heartbeat));
  return wss;
}

export function onlineCount() {
  return clients.size;
}

export function sendToUser(userId, type, data) {
  if (!userId) return;
  for (const [ws, meta] of clients.entries()) {
    if (meta.userId === userId) send(ws, type, data);
  }
}

export function sendToRoles(roles, type, data) {
  const set = new Set(Array.isArray(roles) ? roles : [roles]);
  for (const [ws, meta] of clients.entries()) {
    if (set.has(meta.role)) send(ws, type, data);
  }
}

/** Send an incident event to responders, the owner, and all citizens when the incident is public. */
export function sendIncidentEvent(type, incident, meta = {}) {
  const payload = { incident, ...meta };
  const targets = new Set();
  for (const [ws, client] of clients.entries()) {
    const isResponder = ['admin', 'police', 'responder'].includes(client.role);
    const isOwner = incident.ownerId && client.userId === incident.ownerId;
    const isPublicViewer = incident.isPublic && client.role === 'citizen';
    if (isResponder || isOwner || isPublicViewer) targets.add(ws);
  }
  for (const ws of targets) send(ws, type, payload);
}

export function broadcastRolesAll(roles, type, data) {
  sendToRoles(roles, type, data);
}

export function shutdownRealtime() {
  try { wss?.close(); } catch { /* noop */ }
  clients.clear();
}
