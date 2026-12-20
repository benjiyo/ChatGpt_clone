import AppError from '../utils/AppError.js';
import { verifyAppToken } from '../services/auth.service.js';

export function optionalAuth(req, res, next) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    req.user = null;
    return next();
  }

  const token = header.slice(7).trim();
  if (!token) {
    req.user = null;
    return next();
  }

  try {
    const payload = verifyAppToken(token);
    req.user = {
      id: payload.userId,
      email: payload.email,
      name: payload.name,
      avatarUrl: payload.avatarUrl || null,
    };
    return next();
  } catch {
    return next(new AppError('Invalid or expired session.', 401));
  }
}

export function requireAuth(req, res, next) {
  if (!req.user) {
    return next(new AppError('Authentication required.', 401));
  }
  return next();
}
