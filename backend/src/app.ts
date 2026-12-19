import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { config } from './config';
import { pool } from './db';
import { errorHandler } from './lib/errors';
import { ROLE_LABEL, ROLE_LEVEL, ROLES } from './lib/roles';
import { authenticate } from './middleware/auth';
import { auditRouter } from './routes/audit';
import { authRouter } from './routes/auth';
import { hrRouter } from './routes/hr';
import { inventoryRouter } from './routes/inventory';
import { issuesRouter } from './routes/issues';
import { logsRouter } from './routes/logs';
import { ordersRouter } from './routes/orders';
import { orgRouter } from './routes/org';
import { qcRouter } from './routes/qc';
import { reportsRouter } from './routes/reports';
import { tasksRouter } from './routes/tasks';
import { usersRouter } from './routes/users';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1); // behind Render / Railway / Fly proxies
  app.disable('x-powered-by');

  app.use(helmet());
  app.use(
    cors({
      origin(origin, cb) {
        // allow same-origin / server-to-server (no Origin header) and the configured frontends
        if (!origin || config.corsOrigins.includes(origin.replace(/\/$/, '')) || config.corsOrigins.includes('*')) {
          return cb(null, true);
        }
        cb(null, false);
      },
      methods: ['GET', 'POST', 'PATCH', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
      exposedHeaders: ['Content-Disposition'],
      maxAge: 86_400,
    }),
  );
  app.use(express.json({ limit: '100kb' }));

  if (!config.isProduction && process.env.NODE_ENV !== 'test') {
    app.use((req, res, next) => {
      const start = Date.now();
      res.on('finish', () => console.log(`${req.method} ${req.originalUrl} ${res.statusCode} ${Date.now() - start}ms`));
      next();
    });
  }

  const health = async (_req: express.Request, res: express.Response) => {
    const started = Date.now();
    try {
      await pool.query('select 1');
      res.json({ status: 'ok', database: 'up', db_latency_ms: Date.now() - started, uptime_s: Math.round(process.uptime()), time: new Date().toISOString() });
    } catch {
      res.status(503).json({ status: 'degraded', database: 'down', time: new Date().toISOString() });
    }
  };
  app.get('/health', health);
  app.get('/api/health', health);

  app.get('/', (_req, res) => {
    res.json({ name: 'FactoryOS API', health: '/health', docs: 'See README.md for the endpoint list' });
  });

  app.get('/api/meta/roles', (_req, res) => {
    res.json({ items: ROLES.map((r) => ({ role: r, label: ROLE_LABEL[r], level: ROLE_LEVEL[r] })) });
  });

  app.use('/api/auth', authRouter);

  // everything below requires a valid token
  const api = express.Router();
  api.use(authenticate);
  api.use('/users', usersRouter);
  api.use('/org', orgRouter);
  api.use('/orders', ordersRouter);
  api.use('/tasks', tasksRouter);
  api.use('/logs', logsRouter);
  api.use('/qc', qcRouter);
  api.use('/inventory', inventoryRouter);
  api.use('/issues', issuesRouter);
  api.use('/reports', reportsRouter);
  api.use('/hr', hrRouter);
  api.use('/audit-logs', auditRouter);
  app.use('/api', api);

  app.use((_req, res) => {
    res.status(404).json({ error: 'Route not found' });
  });
  app.use(errorHandler);
  return app;
}
