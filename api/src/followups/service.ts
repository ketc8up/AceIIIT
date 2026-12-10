// Users tab of the admin panel: a computed purchase status for every student, and the ONE
// personal follow-up an admin may send to someone who verified their email at checkout
// (which creates their User row) but never paid. See docs/admin/follow-ups.md.
import { prisma } from '../db';

export const SITE = 'https://www.aceiiit.in';

/** No follow-up until an hour after the person's last activity: they may still be paying. */
export const FRESH_MS = 60 * 60 * 1000;
/** Rows per list request (the same cap as the dashboard lists). */
export const USER_LIST_LIMIT = 500;

export const USER_FILTERS = ['all', 'paid', 'not_paid', 'contacted', 'deleted', 'admin', 'student'] as const;
export type UserFilter = (typeof USER_FILTERS)[number];

/**
 * ADMIN: an admin account (no purchase status).
 * PAID: a PAID order or an ACTIVE entitlement.
 * PAYMENT_PENDING: a UPI payment proof is waiting for verification (they may have paid).
 * CONTACTED: not paid, already followed up once.
 * NOT_PAID: verified at checkout, never paid, not followed up yet.
 */
export type FollowUpStatus = 'ADMIN' | 'PAID' | 'PAYMENT_PENDING' | 'CONTACTED' | 'NOT_PAID';

export class FollowUpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

// User fields that are safe to return to the admin panel: the same as safeUserSelect in
// routes.ts (never the password hash).
const safeUserSelect = {
  id: true,
  firstName: true,
  lastName: true,
  email: true,
  phone: true,
  college: true,
  year: true,
  role: true,
  createdAt: true,
  updatedAt: true,
  deletedAt: true,
} as const;

const statusSelect = {
  ...safeUserSelect,
  orders: {
    orderBy: { createdAt: 'desc' as const },
    select: {
      id: true,
      orderNumber: true,
      status: true,
      total: true,
      currency: true,
      createdAt: true,
      items: { select: { productId: true, productName: true } },
      payments: { orderBy: { createdAt: 'desc' as const }, select: { status: true, createdAt: true } },
    },
  },
  entitlements: { where: { status: 'ACTIVE' as const }, select: { orderId: true } },
  leadFollowUp: true,
};

const PAID_WHERE = {
  OR: [{ orders: { some: { status: 'PAID' as const } } }, { entitlements: { some: { status: 'ACTIVE' as const } } }],
};
const CAN_FOLLOW_UP_WHERE = {
  role: 'STUDENT' as const,
  deletedAt: null,
  orders: { none: { OR: [{ status: 'PAID' as const }, { payments: { some: { status: 'PENDING_VERIFICATION' as const } } }] } },
  entitlements: { none: { status: 'ACTIVE' as const } },
};

export const FILTER_WHERE: Record<UserFilter, object> = {
  all: {},
  paid: { role: 'STUDENT', deletedAt: null, ...PAID_WHERE },
  not_paid: { ...CAN_FOLLOW_UP_WHERE, leadFollowUp: { is: null } },
  contacted: { role: 'STUDENT', deletedAt: null, leadFollowUp: { isNot: null } },
  deleted: { deletedAt: { not: null } },
  admin: { role: 'ADMIN' },
  student: { role: 'STUDENT' },
};

/**
 * WhatsApp number for wa.me: digits only with the 91 country code. A 10-digit Indian
 * mobile gets 91 in front; "+91 98765 43210" and "919876543210" are kept. Anything else
 * (landlines, other countries, typos) returns null and the WhatsApp button is disabled.
 */
export function normaliseIndianPhone(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const digits = raw.replace(/[\s()+-]/g, '');
  if (/^[6-9]\d{9}$/.test(digits)) return '91' + digits;
  if (/^91[6-9]\d{9}$/.test(digits)) return digits;
  return null;
}

/** Resume link: the checkout with the same courses selected, or the plain checkout. */
export function resumeUrl(productIds: string[]): string {
  const ids = [...new Set(productIds)].filter((id) => /^[a-z0-9_-]{1,32}$/.test(id));
  return ids.length ? `${SITE}/checkout?courses=${ids.join(',')}` : `${SITE}/checkout`;
}

function listWords(words: string[]): string {
  if (words.length <= 1) return words[0] || '';
  return words.slice(0, -1).join(', ') + ' and ' + words[words.length - 1];
}

/**
 * The prefilled messages the admin can edit before sending. Plain, short and personal:
 * no offers, no marketing. The email footer (why they got it) is added by EmailService
 * and cannot be removed.
 */
export function draftMessage(firstName: string, products: string[], link: string) {
  const name = firstName && firstName !== 'Guest' ? firstName : 'there';
  const picked = listWords([...new Set(products)]);
  const what = picked ? `checking out ${picked}` : 'checking out';
  const subject = picked ? `Your AceIIIT checkout for ${picked}` : 'Your AceIIIT checkout';
  const body = [
    `Hi ${name},`,
    '',
    `You started ${what} on AceIIIT but did not finish. If something went wrong with the payment, or you have a question about the course, just reply to this email and we will help.`,
    '',
    'If you would like to pick up where you left off, here is your checkout link:',
    link,
    '',
    'Thanks,',
    'The AceIIIT team',
  ].join('\n');
  const whatsapp = `Hi ${name}, this is the AceIIIT team. You started ${what} on aceiiit.in but did not finish. Can we help with anything? You can continue here: ${link}`;
  return { subject: subject.slice(0, 120), body, whatsapp };
}

function paymentState(orders: any[]): { code: string; label: string } {
  const payments = orders.flatMap((o) => o.payments || []);
  if (payments.some((p: any) => p.status === 'PENDING_VERIFICATION')) {
    return { code: 'PENDING_VERIFICATION', label: 'UPI proof pending verification' };
  }
  if (orders.length === 0) return { code: 'NO_ORDER', label: 'No order' };
  if (orders.some((o) => o.status === 'PAID')) return { code: 'PAID', label: 'Paid' };
  const latest = orders[0].payments?.[0];
  if (!latest) return { code: 'NOT_PAID', label: 'Not paid' };
  switch (latest.status) {
    case 'REJECTED':
      return { code: 'REJECTED', label: 'Payment rejected' };
    case 'CANCELLED':
      return { code: 'CANCELLED', label: 'Payment deleted by admin' };
    case 'PENDING_PAYMENT':
      return { code: 'PENDING_PAYMENT', label: 'Payment not submitted' };
    default:
      return { code: String(latest.status), label: String(latest.status).replace(/_/g, ' ').toLowerCase() };
  }
}

// The person's own latest activity: verifying at checkout (updates the user row), an
// order or a payment submission. Admin actions on orders and payments do not count.
function latestActivity(user: any): Date {
  let t = Math.max(new Date(user.createdAt).getTime(), new Date(user.updatedAt).getTime());
  for (const o of user.orders || []) {
    t = Math.max(t, new Date(o.createdAt).getTime());
    for (const p of o.payments || []) t = Math.max(t, new Date(p.createdAt).getTime());
  }
  return new Date(t);
}

const CHIP: Record<FollowUpStatus, string> = {
  ADMIN: 'Admin',
  PAID: 'Paid',
  PAYMENT_PENDING: 'Payment check pending',
  CONTACTED: 'Followed up',
  NOT_PAID: 'Not paid',
};

/** One user row for the Users tab: safe user fields plus the computed status. */
function toRow(user: any, actors: Map<string, string>, now: number) {
  const { orders = [], entitlements = [], leadFollowUp: f, ...safe } = user;
  const entitledOrders = new Set(entitlements.map((e: any) => e.orderId));
  const paidOrders = orders.filter((o: any) => o.status === 'PAID' || entitledOrders.has(o.id));
  const pending = orders.some((o: any) => (o.payments || []).some((p: any) => p.status === 'PENDING_VERIFICATION'));

  let status: FollowUpStatus;
  if (user.role === 'ADMIN') status = 'ADMIN';
  else if (paidOrders.length > 0 || entitlements.length > 0) status = 'PAID';
  else if (pending) status = 'PAYMENT_PENDING';
  else if (f) status = 'CONTACTED';
  else status = 'NOT_PAID';

  // What they picked: the paid orders for a paying customer, otherwise the latest order.
  const shown = status === 'PAID' ? paidOrders : orders.slice(0, 1);
  const products = [...new Set(shown.flatMap((o: any) => o.items.map((i: any) => i.productName)))] as string[];
  const latest = orders[0] || null;
  const lastActivityAt = latestActivity(user);
  const readyAt = new Date(lastActivityAt.getTime() + FRESH_MS);
  const link = resumeUrl(latest ? latest.items.map((i: any) => i.productId) : []);

  return {
    ...safe,
    followUpStatus: {
      status,
      label: CHIP[status],
      stage: latest ? 'STARTED_CHECKOUT' : 'VERIFIED_NO_ORDER',
      stageLabel: latest ? 'Started checkout' : 'Verified, no order',
      products,
      total: shown.reduce((sum: number, o: any) => sum + (o.total || 0), 0),
      latestOrder: latest ? { orderNumber: latest.orderNumber, status: latest.status, total: latest.total, createdAt: latest.createdAt } : null,
      payment: paymentState(orders),
      lastActivityAt,
      readyAt,
      tooRecent: status === 'NOT_PAID' && readyAt.getTime() > now,
      canFollowUp: status === 'NOT_PAID' && !user.deletedAt && readyAt.getTime() <= now,
      whatsapp: normaliseIndianPhone(user.phone),
      resumeUrl: link,
      draft: status === 'NOT_PAID' ? draftMessage(user.firstName, products, link) : null,
      followUp: f
        ? {
            channel: f.channel,
            note: f.note || '',
            sentAt: f.sentAt,
            actorName: actors.get(f.actorId) || 'Unknown admin',
            canUndo: f.channel !== 'EMAIL',
          }
        : null,
    },
  };
}

export type UserRow = ReturnType<typeof toRow>;

async function actorNames(users: any[]): Promise<Map<string, string>> {
  const ids = [...new Set(users.map((u) => u.leadFollowUp?.actorId).filter(Boolean))] as string[];
  if (ids.length === 0) return new Map();
  const admins = await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, firstName: true, lastName: true } });
  return new Map(admins.map((a: any) => [a.id, [a.firstName, a.lastName].filter(Boolean).join(' ')]));
}

/** The Users tab list for one filter, plus a count for every filter. */
export async function listUsers(filter: UserFilter, now = new Date()) {
  const [users, ...counts] = await Promise.all([
    prisma.user.findMany({
      where: FILTER_WHERE[filter],
      orderBy: filter === 'not_paid' ? { updatedAt: 'desc' } : { createdAt: 'desc' },
      take: USER_LIST_LIMIT,
      select: statusSelect,
    }),
    ...USER_FILTERS.map((f) => prisma.user.count({ where: FILTER_WHERE[f] })),
  ]);
  const actors = await actorNames(users);
  const rows = users.map((u: any) => toRow(u, actors, now.getTime()));
  // People to follow up: the most recent activity first.
  if (filter === 'not_paid') rows.sort((a, b) => b.followUpStatus.lastActivityAt.getTime() - a.followUpStatus.lastActivityAt.getTime());
  if (filter === 'contacted') rows.sort((a, b) => new Date(b.followUpStatus.followUp!.sentAt).getTime() - new Date(a.followUpStatus.followUp!.sentAt).getTime());
  return {
    users: rows,
    counts: Object.fromEntries(USER_FILTERS.map((f, i) => [f, counts[i]])) as Record<UserFilter, number>,
    limit: USER_LIST_LIMIT,
  };
}

function alreadyContacted(f: { channel: string; sentAt: Date | string }) {
  const when = new Date(f.sentAt).toISOString().slice(0, 10);
  return `Already followed up (${String(f.channel).toLowerCase()}, ${when}). Each person gets one follow-up at most.`;
}

/**
 * The user, only if a follow-up may be sent now: a student, not deleted, not paid, no UPI
 * proof waiting, not followed up before and quiet for an hour. Throws FollowUpError
 * (404 or 409) otherwise, so nobody who paid or may have paid is chased.
 */
export async function assertCanFollowUp(userId: string, now = new Date()): Promise<UserRow> {
  const user: any = await prisma.user.findUnique({ where: { id: userId }, select: statusSelect });
  if (!user || user.deletedAt || user.role !== 'STUDENT') throw new FollowUpError(404, 'User not found');
  const row = toRow(user, await actorNames([user]), now.getTime());
  const s = row.followUpStatus;
  if (s.status === 'PAID') throw new FollowUpError(409, 'This person has already paid. No follow-up is needed.');
  if (s.status === 'PAYMENT_PENDING') {
    throw new FollowUpError(409, 'This person sent a UPI payment proof that is waiting for verification. Check the payment instead.');
  }
  if (s.followUp) throw new FollowUpError(409, alreadyContacted(s.followUp));
  if (s.tooRecent) throw new FollowUpError(409, 'This person was active in the last hour and may still be paying. Try again later.');
  return row;
}

export { alreadyContacted };

// ------------------------------------------------------------------------------ CSV

// A cell starting with = + - @ (or a tab/CR) could run as a formula in a spreadsheet,
// so it gets a leading apostrophe.
function csvCell(value: unknown): string {
  let s = value == null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const iso = (d: unknown) => (d ? new Date(d as string).toISOString() : '');

export function usersCsv(rows: UserRow[]): string {
  const header = ['Name', 'Email', 'Phone', 'College', 'Year', 'Role', 'Status', 'Stage', 'Picked', 'Total (INR)', 'Payment state',
    'Last activity (UTC)', 'Follow-up channel', 'Follow-up at (UTC)', 'Follow-up by', 'Note', 'Joined (UTC)', 'Deleted (UTC)'];
  const lines = rows.map((u) => {
    const s = u.followUpStatus;
    const student = u.role !== 'ADMIN';
    return [
      [u.firstName, u.lastName].filter(Boolean).join(' '), u.email, u.phone, u.college, u.year, u.role,
      s.label,
      student ? s.stageLabel : '',
      s.products.join('; '),
      s.products.length ? s.total : '',
      student ? s.payment.label : '',
      student ? iso(s.lastActivityAt) : '',
      s.followUp ? s.followUp.channel : '',
      s.followUp ? iso(s.followUp.sentAt) : '',
      s.followUp ? s.followUp.actorName : '',
      s.followUp ? s.followUp.note : '',
      iso(u.createdAt),
      iso(u.deletedAt),
    ];
  });
  // BOM so Excel reads the file as UTF-8 (names with non-Latin letters).
  return '﻿' + [header, ...lines].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
