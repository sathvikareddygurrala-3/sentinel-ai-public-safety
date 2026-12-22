import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { get, nowIso, run, uid } from './db.js';

export const JWT_SECRET = process.env.JWT_SECRET || 'sentinel-ai-development-secret-change-me';
export const JWT_EXPIRES_IN = '12h';

export function signToken(user) {
  return jwt.sign({ sub: user.id, role: user.role }, JWT_SECRET, { expiresIn: JWT_EXPIRES_IN });
}

export function verifyToken(token) {
  return jwt.verify(token, JWT_SECRET);
}

export function hashPassword(password) {
  return bcrypt.hashSync(password, 10);
}

export function checkPassword(password, hash) {
  return bcrypt.compareSync(password, hash);
}

export function publicUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    phone: row.phone,
    city: row.city,
    isActive: !!row.is_active,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function auth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Authentication required. Please log in.' });
  try {
    const payload = verifyToken(token);
    const row = get('SELECT * FROM users WHERE id = ?', payload.sub);
    if (!row) return res.status(401).json({ error: 'This account no longer exists.' });
    if (!row.is_active) return res.status(403).json({ error: 'This account is deactivated. Contact an administrator.' });
    req.user = publicUser(row);
    next();
  } catch {
    return res.status(401).json({ error: 'Your session is invalid or has expired. Please log in again.' });
  }
}

export function allow(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Authentication required.' });
    if (!roles.includes(req.user.role)) return res.status(403).json({ error: 'You do not have permission to perform this action.' });
    next();
  };
}

export function audit(req, action, entityType, entityId, details = {}) {
  try {
    run(
      'INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, details_json, ip_address, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      uid('aud'),
      req?.user?.id ?? details.actorId ?? null,
      action,
      entityType ?? null,
      entityId ?? null,
      JSON.stringify(details || {}),
      req?.ip ?? null,
      nowIso(),
    );
  } catch (err) {
    console.error('[audit] failed:', err.message);
  }
}

export function ensureAccountFields(email, password) {
  const errors = [];
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || ''))) errors.push('Enter a valid email address.');
  if (typeof password !== 'string' || password.length < 8) errors.push('Password must be at least 8 characters.');
  else if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) errors.push('Password must contain at least one letter and one number.');
  return errors;
}

export { nowIso };
