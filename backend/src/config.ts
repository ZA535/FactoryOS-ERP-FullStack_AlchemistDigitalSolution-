import dotenv from 'dotenv';

dotenv.config({ quiet: true });

function required(name: string): string {
  const value = process.env[name];
  if (!value || !value.trim()) {
    throw new Error(`Missing required environment variable ${name}. See backend/.env.example.`);
  }
  return value.trim();
}

function validTimeZone(tz: string): string {
  // also interpolated into SQL as "at time zone '<tz>'", so keep it to safe characters
  if (!/^[A-Za-z0-9_/+-]+$/.test(tz)) throw new Error(`FACTORY_TIMEZONE "${tz}" contains invalid characters`);
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return tz;
  } catch {
    throw new Error(`FACTORY_TIMEZONE "${tz}" is not a valid IANA time zone`);
  }
}

function validDatabaseUrl(url: string): string {
  if (/\[[A-Z-]+\]/.test(url)) {
    throw new Error(
      'DATABASE_URL still contains placeholders such as [YOUR-PASSWORD] or [PROJECT-REF]. ' +
        'In Supabase open your project -> Connect -> "Session pooler", copy that string and put your database password in it.',
    );
  }
  try {
    const host = new URL(url).hostname;
    if (/^db\.[a-z0-9]+\.supabase\.co$/i.test(host)) {
      console.warn(
        '[config] DATABASE_URL uses Supabase\'s direct connection (db.<ref>.supabase.co), which is IPv6-only and fails on ' +
          'most home networks and on Render. Use the "Session pooler" string instead (host ends in pooler.supabase.com).',
      );
    }
  } catch {
    throw new Error(
      'DATABASE_URL is not a valid connection string. If your database password contains special characters ' +
        '(@ # / ? : % or spaces), URL-encode them, or reset the password in Supabase to letters and numbers only.',
    );
  }
  return url;
}

const nodeEnv = process.env.NODE_ENV ?? 'development';
const jwtSecret = required('JWT_SECRET');
if (nodeEnv === 'production' && jwtSecret.length < 32) {
  throw new Error('JWT_SECRET must be at least 32 characters in production');
}

export const config = {
  nodeEnv,
  isProduction: nodeEnv === 'production',
  port: Number(process.env.PORT ?? 4000),
  databaseUrl: validDatabaseUrl(required('DATABASE_URL')),
  databaseSsl: (process.env.DATABASE_SSL ?? 'true').toLowerCase() === 'true',
  jwtSecret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? '12h',
  corsOrigins: (process.env.CORS_ORIGIN ?? 'http://localhost:5173')
    .split(',')
    .map((s) => s.trim().replace(/\/$/, ''))
    .filter(Boolean),
  timezone: validTimeZone(process.env.FACTORY_TIMEZONE ?? 'Asia/Karachi'),
};
