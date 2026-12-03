/**
 * Set up the admin second factor (TOTP authenticator app).
 *
 *   npm run admin:2fa -- admin@example.com
 *
 * Prints a new secret and an otpauth:// link (paste it into a QR generator you trust
 * offline, or type the secret into the app manually). Then:
 *   1. Add the account to Google Authenticator / Microsoft Authenticator / Authy / 1Password.
 *   2. Store the secret as ADMIN_TOTP_SECRET in Vercel (Production) and in api/.env.
 *   3. Redeploy. Admin login and UPI changes now need the 6-digit code.
 *
 * Verify a code against the configured secret:
 *   npm run admin:2fa -- --check 123456
 *
 * Nothing is written anywhere by this script. Treat the secret like a password.
 */
import dotenv from 'dotenv';
import { generateTotpSecret, otpauthUrl, verifyTotp } from '../src/totp';

dotenv.config({ quiet: true });

const args = process.argv.slice(2);

if (args[0] === '--check') {
  const secret = (process.env.ADMIN_TOTP_SECRET || '').replace(/[\s=]/g, '').toUpperCase();
  if (!secret) {
    console.error('ADMIN_TOTP_SECRET is not set in api/.env or the environment.');
    process.exit(1);
  }
  const ok = verifyTotp(secret, String(args[1] || ''));
  console.log(ok ? 'Code is valid for ADMIN_TOTP_SECRET.' : 'Code is NOT valid (check the phone clock and the secret).');
  process.exit(ok ? 0 : 1);
}

const account = (args[0] || 'admin').trim();
const secret = generateTotpSecret();
console.log('\nNew admin 2FA secret (keep it private):\n');
console.log(`  ADMIN_TOTP_SECRET=${secret}\n`);
console.log('Authenticator app link:\n');
console.log(`  ${otpauthUrl(secret, account)}\n`);
console.log('Next: add it to your authenticator app, set ADMIN_TOTP_SECRET on Vercel (Production) and in api/.env, redeploy,');
console.log('then confirm with: npm run admin:2fa -- --check <code from the app>\n');
