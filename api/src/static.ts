import express, { Router } from 'express';
import path from 'path';

/**
 * Explicit allowlist of public frontend files.
 *
 * The frontend still lives at the repository root and calls the API with relative
 * `/api/...` URLs, so Express keeps serving it from the same origin. Only the pages
 * and asset folders listed here are reachable; everything else under the repo root
 * (.env, api/, prisma/, private_uploads/, .certs/, scripts, docs) is never served.
 */
const FRONTEND_ROOT = path.resolve(__dirname, '../..');

const PUBLIC_PAGES = [
  'index',
  'about',
  'checkout',
  'contact',
  'dashboard',
  'privacy',
  'refund',
  'terms',
  'analytics',
  'prepare',
  'interview',
  'guides',
  'analyse',
  'guides/ugee',
  'guides/ugee-syllabus',
  'guides/ugee-exam-pattern',
  'guides/ugee-eligibility',
  'guides/ugee-preparation',
  'guides/ugee-previous-year-papers',
  'guides/ugee-mock-test',
  'guides/ugee/reap',
  'prepare/study-plan',
  'prepare/time-management',
  'interview/ugee-interview',
  'interview/ugee-interview-questions',
  'interview/mock-interview',
  'analyse/performance-intelligence',
  'guides/ugee-important-dates',
  'guides/ugee-admission-process',
  'guides/ugee-books',
  'prepare/30-day-ugee-plan',
  'prepare/60-day-ugee-plan',
  'prepare/90-day-ugee-plan',
  'prepare/weak-topics',
  'prepare/revision-strategy',
  'prepare/question-selection',
  'guides/common-ugee-mistakes',
  'guides/ugee/mathematics',
  'guides/ugee/mathematics/calculus',
  'guides/ugee/mathematics/probability',
  'guides/ugee/physics',
  'guides/ugee/physics/mechanics',
  'guides/ugee/physics/electrodynamics',
  'guides/ugee/chemistry',
  'guides/ugee/chemistry/organic',
  'interview/technical-questions',
  'interview/project-questions',
  'interview/problem-solving',
  'analyse/mock-test-analysis',
  'analyse/accuracy-vs-speed',
  'guides/how-to-use-mock-tests',
  'guides/how-to-track-preparation'
];

const PUBLIC_DIRS = ['css', 'js', 'assets', 'vendor'];

const PUBLIC_FILES = ['saas/logo.js', 'favicon.ico'];

const staticOptions = { dotfiles: 'deny' as const, index: false, redirect: false };

const router = Router();

for (const page of PUBLIC_PAGES) {
  const file = path.join(FRONTEND_ROOT, `${page}.html`);
  const routes = page === 'index' ? ['/', '/index', '/index.html'] : [`/${page}`, `/${page}.html`];
  router.get(routes, (req, res) => res.sendFile(file));
}

for (const dir of PUBLIC_DIRS) {
  router.use(`/${dir}`, express.static(path.join(FRONTEND_ROOT, dir), staticOptions));
}

for (const file of PUBLIC_FILES) {
  const fullPath = path.join(FRONTEND_ROOT, file);
  router.get(`/${file}`, (req, res) => res.sendFile(fullPath));
}

// Obscured Admin Portal path
import { config } from './config';
const adminFile = path.join(FRONTEND_ROOT, 'admin.html');

/**
 * Locked-down headers for the admin page. Keep in sync with the "/admin" entry in
 * vercel.json (production serves admin.html as a static file with those headers).
 * script-src 'self' blocks any injected inline script, so a stored-XSS payload in
 * student data could not run even if escaping were missed somewhere.
 */
export const ADMIN_PAGE_HEADERS: Record<string, string> = {
  'Content-Security-Policy': [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' blob: data:",
    "connect-src 'self'",
    "frame-src blob:",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join('; '),
  'X-Frame-Options': 'DENY',
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
};

router.get(`/${config.ADMIN_PORTAL_PATH}`, (req, res) => {
  res.set(ADMIN_PAGE_HEADERS);
  res.sendFile(adminFile);
});

export default router;
