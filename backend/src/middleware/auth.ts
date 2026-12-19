import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config';
import { one } from '../db';
import { ah, forbidden, unauthorized } from '../lib/errors';
import { ROLE_LABEL, type AuthUser, type Role } from '../lib/roles';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export function signToken(user: Pick<AuthUser, 'id' | 'role'>): string {
  return jwt.sign({ sub: user.id, role: user.role }, config.jwtSecret, {
    expiresIn: config.jwtExpiresIn as jwt.SignOptions['expiresIn'],
  });
}

/**
 * Verifies the bearer token, then reloads the user from the database on every
 * request so that deactivation and role changes take effect immediately.
 */
export const authenticate = ah(async (req, _res, next) => {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) throw unauthorized();
  const token = header.slice(7).trim();

  let payload: jwt.JwtPayload;
  try {
    payload = jwt.verify(token, config.jwtSecret) as jwt.JwtPayload;
  } catch {
    throw unauthorized('Session expired or invalid, please sign in again');
  }
  if (typeof payload.sub !== 'string') throw unauthorized('Invalid token');

  const user = await one<AuthUser>(
    `select id, full_name, email, role, department_id, line_name, supervisor_id, shift_name, is_active
       from users where id = $1`,
    [payload.sub],
  );
  if (!user || !user.is_active) throw unauthorized('Account is inactive or no longer exists');
  req.user = user;
  next();
});

/** Allow only the listed roles; everyone else gets 403 Forbidden. */
export function requireRole(...roles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const user = req.user;
    if (!user) return next(unauthorized());
    if (!roles.includes(user.role)) {
      return next(
        forbidden(
          `Your role (${ROLE_LABEL[user.role]}) cannot access this resource. Allowed: ${roles
            .map((r) => ROLE_LABEL[r])
            .join(', ')}`,
        ),
      );
    }
    next();
  };
}

/** Narrow helper for handlers that run after `authenticate`. */
export function currentUser(req: Request): AuthUser {
  if (!req.user) throw unauthorized();
  return req.user;
}
