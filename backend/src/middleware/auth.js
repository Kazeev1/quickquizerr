const jwt = require('jsonwebtoken');
const { getDB } = require('../db/init');
const { touchActivity } = require('../services/eventLog');
const { canAny, readPermissions } = require('../services/permissions');

const JWT_SECRET = process.env.JWT_SECRET || 'change-this-secret-in-production';

function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ error: 'Требуется авторизация' });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    const db = getDB();
    const user = db
      .prepare('SELECT id, email, username, role, permissions, is_blocked, email_verified, hide_from_feed FROM users WHERE id = ?')
      .get(decoded.userId);

    if (!user || user.is_blocked) {
      return res.status(401).json({ error: 'Пользователь не найден или заблокирован' });
    }

    req.user = { ...user, permissions: readPermissions(user.permissions) };
    touchActivity(user.id);
    next();
  } catch {
    // Expired or forged token (or JWT_SECRET changed): 401 so the client drops the session and re-logs in.
    return res
      .status(401)
      .json({ error: 'Сессия истекла, войдите снова', code: 'TOKEN_INVALID' });
  }
}

function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Требуются права администратора' });
  }
  next();
}

/** For routes the admin may open to others: one of these rights is enough (services/permissions.js). */
function requirePermission(...keys) {
  return (req, res, next) => {
    if (!canAny(req.user, keys)) return res.status(403).json({ error: 'У вас нет прав на это действие' });
    next();
  };
}

function requireEmailVerified(req, res, next) {
  if (req.user.role === 'admin') return next();
  if (!req.user.email_verified) {
    return res.status(403).json({ error: 'Требуется подтверждение email', code: 'EMAIL_NOT_VERIFIED' });
  }
  next();
}

function optionalAuth(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    req.user = null;
    return next();
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    const db = getDB();
    const user = db
      .prepare('SELECT id, email, username, role, permissions, is_blocked, email_verified, hide_from_feed FROM users WHERE id = ?')
      .get(decoded.userId);
    req.user = user && !user.is_blocked ? { ...user, permissions: readPermissions(user.permissions) } : null;
    if (req.user) touchActivity(req.user.id);
  } catch {
    req.user = null;
  }
  next();
}

module.exports = { authenticateToken, requireAdmin, requirePermission, requireEmailVerified, optionalAuth, JWT_SECRET };
