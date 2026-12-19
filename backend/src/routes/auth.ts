import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { one, pool } from '../db';
import { ah, unauthorized } from '../lib/errors';
import { audit } from '../lib/util';
import { authenticate, currentUser, signToken } from '../middleware/auth';

export const authRouter = Router();

// Compared against when the email is unknown, so response time does not reveal which emails exist.
const DUMMY_HASH = bcrypt.hashSync('factoryos-timing-guard', 10);

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many sign-in attempts. Please wait a few minutes and try again.' },
});

const loginSchema = z
  .object({
    email: z.email({ error: 'Enter a valid email address' }).max(200),
    password: z.string().min(1, 'Password is required').max(200),
  })
  .strict();

export const PROFILE_SQL = `
  select u.id, u.full_name, u.email, u.role, u.department_id, d.name as department_name,
         u.line_name, u.supervisor_id, s.full_name as supervisor_name, u.shift_name,
         u.employee_code, u.is_active, u.last_login_at, u.created_at
    from users u
    left join departments d on d.id = u.department_id
    left join users s on s.id = u.supervisor_id
   where u.id = $1`;

authRouter.post(
  '/login',
  loginLimiter,
  ah(async (req, res) => {
    const { email, password } = loginSchema.parse(req.body);
    const user = await one<{ id: string; role: any; password_hash: string; is_active: boolean }>(
      'select id, role, password_hash, is_active from users where lower(email) = lower($1)',
      [email],
    );
    // Same error for unknown email and wrong password (no account enumeration).
    const ok = await bcrypt.compare(password, user?.password_hash ?? DUMMY_HASH);
    if (!user || !ok) throw unauthorized('Invalid email or password');
    if (!user.is_active) throw unauthorized('This account has been deactivated. Contact your administrator.');

    await pool.query('update users set last_login_at = now() where id = $1', [user.id]);
    req.user = { id: user.id } as any;
    await audit(pool, req, 'auth.login', 'users', user.id);

    const profile = await one(PROFILE_SQL, [user.id]);
    res.json({ token: signToken({ id: user.id, role: user.role }), user: profile });
  }),
);

authRouter.get(
  '/me',
  authenticate,
  ah(async (req, res) => {
    const profile = await one(PROFILE_SQL, [currentUser(req).id]);
    res.json({ user: profile });
  }),
);

const changePasswordSchema = z
  .object({
    current_password: z.string().min(1).max(200),
    new_password: z
      .string()
      .min(8, 'New password must be at least 8 characters')
      .max(200)
      .regex(/[A-Za-z]/, 'Include at least one letter')
      .regex(/\d/, 'Include at least one number'),
  })
  .strict();

authRouter.post(
  '/change-password',
  authenticate,
  ah(async (req, res) => {
    const body = changePasswordSchema.parse(req.body);
    const me = currentUser(req);
    const row = await one<{ password_hash: string }>('select password_hash from users where id = $1', [me.id]);
    if (!row || !(await bcrypt.compare(body.current_password, row.password_hash))) {
      throw unauthorized('Current password is incorrect');
    }
    const hash = await bcrypt.hash(body.new_password, 10);
    await pool.query('update users set password_hash = $1 where id = $2', [hash, me.id]);
    await audit(pool, req, 'auth.change_password', 'users', me.id);
    res.json({ ok: true });
  }),
);
