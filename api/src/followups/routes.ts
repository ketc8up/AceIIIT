// Users tab API (docs/admin/follow-ups.md): every user with a computed purchase status, a
// CSV export, and the ONE personal follow-up an admin may send to someone who verified
// their email at checkout but never paid. Nothing here runs on its own: every email or
// record is an admin's click. Mounted under /api in app.ts, rate-limited there.
import { Router, Response } from 'express';
import { z } from 'zod';
import { authenticateToken, requireAdmin, AuthRequest } from '../middleware/auth.middleware';
import { prisma } from '../db';
import { EmailService } from '../services/email.service';
import { assertCanFollowUp, FollowUpError, listUsers, USER_FILTERS, usersCsv } from './service';

export const followUpAdminRouter = Router();
const adminOnly = [authenticateToken, requireAdmin];

const filterSchema = z.object({ filter: z.enum(USER_FILTERS).default('all') });
const FILTER_ERROR = `Filter must be one of: ${USER_FILTERS.join(', ')}`;
const userIdSchema = z.string().regex(/^[A-Za-z0-9-]{1,64}$/);

const emailSchema = z.object({
  subject: z
    .string('Enter a subject')
    .trim()
    .min(1, 'Enter a subject')
    .max(120, 'The subject can be at most 120 characters')
    .refine((s) => !/[\r\n]/.test(s), 'The subject must be one line'),
  // Plain text only: EmailService escapes it into HTML.
  body: z.string('Write a message').trim().min(1, 'Write a message').max(2000, 'The message can be at most 2000 characters'),
});

const markSchema = z.object({
  channel: z.enum(['WHATSAPP', 'OTHER'], 'Channel must be WHATSAPP or OTHER'),
  note: z
    .string()
    .trim()
    .max(500, 'The note can be at most 500 characters')
    .nullish()
    .transform((v) => v || null),
});

function sendError(res: Response, err: unknown) {
  if (err instanceof FollowUpError) return res.status(err.status).json({ error: err.message });
  console.error('Follow-up admin error:', err);
  return res.status(500).json({ error: 'Internal Server Error' });
}

const isUniqueViolation = (e: any) => e?.code === 'P2002';
const RACE = 'Someone else just followed up with this person.';

function parseUserId(req: AuthRequest, res: Response): string | null {
  const parsed = userIdSchema.safeParse(req.params.id);
  if (!parsed.success) {
    res.status(404).json({ error: 'User not found' });
    return null;
  }
  return parsed.data;
}

followUpAdminRouter.get('/admin/users/status', ...adminOnly, async (req: AuthRequest, res) => {
  const parsed = filterSchema.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ error: FILTER_ERROR });
  try {
    res.json({ filter: parsed.data.filter, ...(await listUsers(parsed.data.filter)) });
  } catch (err) {
    sendError(res, err);
  }
});

followUpAdminRouter.get('/admin/users.csv', ...adminOnly, async (req: AuthRequest, res) => {
  const parsed = filterSchema.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ error: FILTER_ERROR });
  try {
    const { users } = await listUsers(parsed.data.filter);
    const day = new Date().toISOString().slice(0, 10);
    res.set('Content-Type', 'text/csv; charset=utf-8');
    res.set('Content-Disposition', `attachment; filename="aceiiit-users-${parsed.data.filter}-${day}.csv"`);
    res.send(usersCsv(users));
  } catch (err) {
    sendError(res, err);
  }
});

// Sends the follow-up email. The follow-up row is created BEFORE the email goes out: its
// unique userId makes a second (or concurrent) send fail with 409 without emailing. If
// the provider refuses the email, the row is removed again so the admin can retry.
followUpAdminRouter.post('/admin/users/:id/follow-up/email', ...adminOnly, async (req: AuthRequest, res) => {
  const userId = parseUserId(req, res);
  if (!userId) return;
  const parsed = emailSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid email' });
  const { subject, body } = parsed.data;
  try {
    const row = await assertCanFollowUp(userId);

    let claim;
    try {
      claim = await prisma.leadFollowUp.create({ data: { userId, channel: 'EMAIL', note: subject, actorId: req.user.id } });
    } catch (e) {
      if (isUniqueViolation(e)) return res.status(409).json({ error: RACE });
      throw e;
    }

    let messageId: string | null;
    try {
      messageId = await EmailService.sendLeadFollowUpEmail(row.email, subject, body);
    } catch (e: any) {
      await prisma.leadFollowUp.delete({ where: { id: claim.id } }).catch(() => {});
      console.error('Follow-up email failed:', e?.message || e);
      return res.status(502).json({ error: 'The email could not be sent. Nothing was recorded; try again later.' });
    }

    await prisma.$transaction([
      prisma.leadFollowUp.update({ where: { id: claim.id }, data: { emailMessageId: messageId } }),
      prisma.auditLog.create({
        data: {
          actorId: req.user.id,
          action: 'LEAD_EMAIL_SENT',
          newState: 'EMAIL',
          metadata: JSON.stringify({ userId, subject, body, emailMessageId: messageId }),
        },
      }),
    ]);
    res.status(201).json({ ok: true, channel: 'EMAIL', emailMessageId: messageId });
  } catch (err) {
    sendError(res, err);
  }
});

// Records a follow-up made outside this site: WhatsApp (the admin opened wa.me) or
// anything else (a call, a DM), with an optional note.
followUpAdminRouter.post('/admin/users/:id/follow-up/mark', ...adminOnly, async (req: AuthRequest, res) => {
  const userId = parseUserId(req, res);
  if (!userId) return;
  const parsed = markSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid request' });
  const { channel, note } = parsed.data;
  try {
    await assertCanFollowUp(userId);
    try {
      await prisma.$transaction([
        prisma.leadFollowUp.create({ data: { userId, channel, note, actorId: req.user.id } }),
        prisma.auditLog.create({
          data: {
            actorId: req.user.id,
            action: channel === 'WHATSAPP' ? 'LEAD_WHATSAPP' : 'LEAD_MARKED',
            newState: channel,
            metadata: JSON.stringify({ userId, note }),
          },
        }),
      ]);
    } catch (e) {
      if (isUniqueViolation(e)) return res.status(409).json({ error: RACE });
      throw e;
    }
    res.status(201).json({ ok: true, channel });
  } catch (err) {
    sendError(res, err);
  }
});

// Undo a record made by mistake. A sent email cannot be unsent, and its footer promised
// no second email, so an EMAIL follow-up is never removed.
followUpAdminRouter.delete('/admin/users/:id/follow-up', ...adminOnly, async (req: AuthRequest, res) => {
  const userId = parseUserId(req, res);
  if (!userId) return;
  try {
    const existing = await prisma.leadFollowUp.findUnique({ where: { userId } });
    if (!existing) return res.status(404).json({ error: 'There is no follow-up to undo.' });
    if (existing.channel === 'EMAIL') {
      return res.status(409).json({ error: 'An email was already sent and cannot be undone. The person was told they would not be emailed again.' });
    }
    await prisma.$transaction([
      prisma.leadFollowUp.delete({ where: { id: existing.id } }),
      prisma.auditLog.create({
        data: {
          actorId: req.user.id,
          action: 'LEAD_UNDO',
          previousState: existing.channel,
          metadata: JSON.stringify({ userId, note: existing.note, sentAt: existing.sentAt, by: existing.actorId }),
        },
      }),
    ]);
    res.json({ ok: true });
  } catch (err) {
    sendError(res, err);
  }
});
