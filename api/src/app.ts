import express, { NextFunction, Request, Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { config } from './config';
import routes from './routes';
import publicFiles from './static';
import { pyqAdminRouter, pyqPublicRouter } from './pyq/routes';
import { financeAdminRouter } from './finance/routes';
import { followUpAdminRouter } from './followups/routes';

const app = express();

// On Vercel the client address arrives in X-Forwarded-For, set by Vercel's edge (it
// overwrites any value the client sends). Trust exactly that one hop so rate limits key
// on the real client IP. Elsewhere (local HTTPS server) no proxy header is trusted.
if (process.env.VERCEL) app.set('trust proxy', 1);

// CSP stays off for now: the existing pages rely on inline scripts and CDN assets.
app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false }));

// The frontend is served from this same origin; cross-origin callers must be allowlisted.
app.use(cors({ origin: config.CORS_ORIGINS.length > 0 ? config.CORS_ORIGINS : false }));
// JSON body size. Every API call sends a few KB except the payment submit, which carries
// the PDF receipt the checkout builds in the browser (measured 170-345 KB as base64), so
// only that route gets 2 MB. Receipt screenshots are multipart (multer, 5 MB), not JSON.
// The first parser to read a body wins; the global one then skips it.
app.use('/api/payments', express.json({ limit: '2mb' }));
// PYQ Builder saves a whole paper (up to 200 questions with solutions) in one request.
app.use('/api/admin/pyq', express.json({ limit: '2mb' }));
// Finance saves the whole company ledger (all years, 300 history rows) in one request.
app.use('/api/admin/finance', express.json({ limit: '1mb' }));
app.use(express.json({ limit: '100kb' }));

const limiterOptions = {
  windowMs: 60 * 1000,
  standardHeaders: 'draft-8' as const,
  legacyHeaders: false,
  message: { error: 'Too many requests, please try again later' },
};
app.use('/api/auth', rateLimit({ ...limiterOptions, limit: config.AUTH_RATE_LIMIT_PER_MIN }));
// Admin password guessing: a few failures per IP per 15 minutes. Successful logins don't
// count. Also covers the password + 2FA step-up for changing payment settings.
const adminGuard = rateLimit({
  ...limiterOptions,
  windowMs: 15 * 60 * 1000,
  limit: config.ADMIN_LOGIN_LIMIT_PER_15MIN,
  skipSuccessfulRequests: true,
  message: { error: 'Too many failed attempts. Try again in 15 minutes.' },
});
app.use('/api/auth/admin', adminGuard);
app.post('/api/admin/settings/payment', adminGuard);

// Admin data and auth responses must never be stored by the browser or any cache.
app.use(['/api/admin', '/api/auth'], (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
app.use('/api/receipts/upload', rateLimit({ ...limiterOptions, limit: 10 }));
// Public coupon lookup (checkout "Apply"): stops guessing codes. Per IP and per instance;
// generous because students on one campus network can share an IP.
app.use('/api/coupons', rateLimit({ ...limiterOptions, limit: config.COUPON_LOOKUP_LIMIT_PER_MIN }));
app.use('/api/internal', rateLimit({ ...limiterOptions, limit: 120 }));

app.use('/api/admin/pyq', rateLimit({ ...limiterOptions, limit: 300 }), pyqAdminRouter);
app.use('/api/admin/finance', rateLimit({ ...limiterOptions, limit: 120 }), financeAdminRouter);
// Users tab status, CSV and the one follow-up to people who verified at checkout but
// never paid (admin only, followups/routes.ts).
app.use(
  ['/api/admin/users/status', '/api/admin/users.csv', '/api/admin/users/:id/follow-up'],
  rateLimit({ ...limiterOptions, limit: 120 })
);
app.use('/api', followUpAdminRouter);
app.use('/api', routes);
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// PYQ Practice pages (server-rendered from the database). Public, cached at the edge.
app.use('/pyq', rateLimit({ ...limiterOptions, limit: 240 }), pyqPublicRouter);

// Only explicitly allowlisted frontend files are public (see static.ts).
app.use(publicFiles);

app.use((req, res) => {
  res.status(404).send('Not found');
});

// eslint-disable-next-line @typescript-eslint/no-unused-vars
app.use((err: any, req: Request, res: Response, next: NextFunction) => {
  if (err?.type === 'entity.too.large') {
    res.status(413).json({ error: 'Request body too large' });
    return;
  }
  if (err?.type === 'entity.parse.failed') {
    res.status(400).json({ error: 'Malformed JSON body' });
    return;
  }
  console.error('Unhandled error:', err);
  res.status(500).json({ error: 'Internal server error' });
});

export default app;
