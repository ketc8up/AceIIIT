// Catch-all for paths that match no file, clean URL or API route (see the last rewrite in
// vercel.json). Serves the branded 404.html with a real 404 status; a rewrite straight to the
// static page would answer 200.
import { readFileSync } from 'fs';
import { join } from 'path';
import type { IncomingMessage, ServerResponse } from 'http';

const FALLBACK =
  '<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="robots" content="noindex">' +
  '<title>Page not found | ACEIIIT</title></head><body style="font-family:sans-serif;text-align:center;padding:80px 20px">' +
  '<h1>404</h1><p>This page is not on record.</p><p><a href="/">Back to home</a></p></body></html>';

let cached: string | null = null;

function page(): string {
  if (cached) return cached;
  // 404.html is bundled with this function via "includeFiles" in vercel.json.
  for (const p of [join(process.cwd(), '404.html'), join(__dirname, '..', '404.html')]) {
    try {
      cached = readFileSync(p, 'utf8');
      return cached;
    } catch {
      // try the next location
    }
  }
  return FALLBACK;
}

export default function handler(_req: IncomingMessage, res: ServerResponse): void {
  res.statusCode = 404;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
  res.setHeader('X-Robots-Tag', 'noindex');
  res.end(page());
}
