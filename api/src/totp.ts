import crypto from 'crypto';

/**
 * Time-based one-time passwords (RFC 6238, the scheme used by Google Authenticator,
 * Microsoft Authenticator, Authy, 1Password ...): HMAC-SHA1, 30-second steps, 6 digits.
 * Implemented on node:crypto so the admin second factor adds no dependency.
 */
const STEP_SECONDS = 30;
const DIGITS = 6;
// Accept the previous and next step too, so a phone clock that is up to ~30s off still works.
const WINDOW = 1;

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Decode(input: string): Buffer {
  const clean = input.replace(/[\s=-]/g, '').toUpperCase();
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) throw new Error('Invalid base32 character');
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

/** 160 random bits, base32 encoded: the size RFC 4226 recommends for HMAC-SHA1. */
export function generateTotpSecret(): string {
  return base32Encode(crypto.randomBytes(20));
}

export function totpAt(secret: string, step: number): string {
  const key = base32Decode(secret);
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hmac = crypto.createHmac('sha1', key).update(counter).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code = (hmac.readUInt32BE(offset) & 0x7fffffff) % 10 ** DIGITS;
  return code.toString().padStart(DIGITS, '0');
}

export const currentStep = (nowMs = Date.now()) => Math.floor(nowMs / 1000 / STEP_SECONDS);

// Last accepted step per secret, so one code can't be replayed inside its validity window.
// Per server instance only; the 30-second steps keep the remaining replay window tiny.
const lastUsedStep = new Map<string, number>();

/**
 * Returns the time step a 6-digit code belongs to (within the allowed clock drift), or -1.
 * Does not record anything: callers must claim the step so the code can't be reused.
 * Comparison is constant-time.
 */
export function matchTotpStep(secret: string, code: unknown, nowMs = Date.now()): number {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) return -1;
  const now = currentStep(nowMs);
  let matched = -1;
  for (let i = -WINDOW; i <= WINDOW; i++) {
    const step = now + i;
    const expected = Buffer.from(totpAt(secret, step));
    if (crypto.timingSafeEqual(expected, Buffer.from(code))) matched = step;
  }
  return matched;
}

/** Process-local replay guard: accepts a step only if it is newer than the last one. */
export function claimStepInMemory(secret: string, step: number): boolean {
  const key = crypto.createHash('sha256').update(secret).digest('hex');
  if (step <= (lastUsedStep.get(key) ?? -1)) return false;
  lastUsedStep.set(key, step);
  return true;
}

/**
 * Checks a 6-digit code against the secret. Each code is accepted at most once
 * (per process; the API also claims the step in the database, see routes.ts).
 */
export function verifyTotp(secret: string, code: unknown, nowMs = Date.now()): boolean {
  const step = matchTotpStep(secret, code, nowMs);
  return step !== -1 && claimStepInMemory(secret, step);
}

export function otpauthUrl(secret: string, account: string, issuer = 'AceIIIT Admin'): string {
  const label = encodeURIComponent(`${issuer}:${account}`);
  const params = new URLSearchParams({ secret, issuer, algorithm: 'SHA1', digits: String(DIGITS), period: String(STEP_SECONDS) });
  return `otpauth://totp/${label}?${params.toString()}`;
}
