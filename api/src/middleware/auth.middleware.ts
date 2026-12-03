import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { prisma } from '../db';
import { config } from '../config';


export type TokenScope = 'guest' | 'admin';

export interface AuthRequest extends Request {
  user?: any;
  auth?: { scope: TokenScope };
}

/**
 * Admin tokens carry a fingerprint of the admin's current password hash. Resetting the
 * password (`npm run admin:create`) therefore invalidates every admin session at once.
 */
export const passwordFingerprint = (passwordHash: string | null | undefined): string =>
  crypto.createHmac('sha256', config.JWT_SECRET).update(String(passwordHash ?? '')).digest('base64url').slice(0, 22);

/**
 * The only place access tokens are issued. Tokens carry the user id and the
 * login scope; the user's role is always re-read from the database.
 */
export const signAccessToken = (userId: string, scope: TokenScope, passwordHash?: string | null): string =>
  jwt.sign(scope === 'admin' ? { userId, scope, pwf: passwordFingerprint(passwordHash) } : { userId, scope }, config.JWT_SECRET, {
    algorithm: 'HS256',
    expiresIn: (scope === 'admin' ? config.ADMIN_JWT_EXPIRES_IN : config.JWT_EXPIRES_IN) as jwt.SignOptions['expiresIn'],
  });

export const authenticateToken = async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
  const authHeader = req.headers['authorization'];
  const [kind, token] = (authHeader || '').split(' ');

  if (kind !== 'Bearer' || !token) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  let decoded: jwt.JwtPayload;
  try {
    const payload = jwt.verify(token, config.JWT_SECRET, { algorithms: ['HS256'] });
    if (typeof payload === 'string') throw new Error('Unexpected token payload');
    decoded = payload;
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' });
    return;
  }

  // Every token must expire and must identify a user and a known scope.
  if (
    typeof decoded.exp !== 'number' ||
    typeof decoded.userId !== 'string' ||
    (decoded.scope !== 'guest' && decoded.scope !== 'admin')
  ) {
    res.status(401).json({ error: 'Invalid or expired token' });
    return;
  }

  try {
    const user = await prisma.user.findUnique({
      where: { id: decoded.userId }
    });

    // A deleted (soft-deleted) user's tokens stop working at once, whatever their scope.
    if (!user || user.deletedAt) {
      res.status(401).json({ error: 'Invalid or expired token' });
      return;
    }

    if (decoded.scope === 'admin') {
      const expected = Buffer.from(passwordFingerprint(user.password));
      const given = Buffer.from(typeof decoded.pwf === 'string' ? decoded.pwf : '');
      if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
        res.status(401).json({ error: 'Invalid or expired token' });
        return;
      }
    }

    req.user = user;
    req.auth = { scope: decoded.scope };
    next();
  } catch {
    res.status(500).json({ error: 'Internal server error' });
  }
};

/**
 * Admin access requires BOTH the ADMIN role in the database AND a token that was
 * issued by the admin login. A guest token can never reach admin routes.
 */
export const requireAdmin = (req: AuthRequest, res: Response, next: NextFunction): void => {
  if (req.user?.role !== 'ADMIN' || req.auth?.scope !== 'admin') {
    res.status(403).json({ error: 'Admin access required' });
    return;
  }
  next();
};
