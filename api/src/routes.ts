import { Router, Request } from 'express';
import { CommerceService, PaymentStateError } from './services/commerce.service';
import { authenticateToken, requireAdmin, signAccessToken, AuthRequest } from './middleware/auth.middleware';
import multer from 'multer';
import crypto from 'crypto';
import path from 'path';
import fs from 'fs';
import { prisma } from './db';
import bcrypt from 'bcrypt';
import { z } from 'zod';
import { EmailService } from './services/email.service';
import { createClient } from '@supabase/supabase-js';
import { config } from './config';
import { matchTotpStep, claimStepInMemory } from './totp';

const otpCache = new Map<string, { code: string, expiresAt: number }>();

const supabaseUrl = process.env.SUPABASE_URL || '';
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY || '';
const supabaseUrlValid = supabaseUrl.startsWith('http');
const supabase = supabaseUrlValid ? createClient(supabaseUrl, supabaseKey) : null;

const router = Router();

// A UPI UTR is exactly 12 digits; one digit repeated twelve times is a placeholder.
const isValidUtr = (utr: unknown): utr is string =>
  typeof utr === 'string' && /^\d{12}$/.test(utr) && !/^(\d)\1{11}$/.test(utr);

// Payment actions refused because of the payment's status become 409 Conflict.
function sendPaymentError(res: any, error: any) {
  if (error instanceof PaymentStateError) return res.status(409).json({ error: error.message });
  if (error?.message === 'Payment not found') return res.status(404).json({ error: 'Payment not found' });
  console.error('Admin payment action failed:', error);
  return res.status(500).json({ error: 'Internal Server Error' });
}

// User fields that are safe to return to clients (never the password hash).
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

// ---------------------------------------------------------------------------------------
// Mock Portal lookups (server-to-server, read-only). The portal's admin "Details" window shows
// a student's orders, payments and payment screenshot from here. Authenticated by the shared
// INTERNAL_API_SECRET in the x-internal-api-secret header (the same secret this site sends
// when it provisions access on the portal). An unset secret closes these routes.
// ---------------------------------------------------------------------------------------
function portalSecretMatches(provided: unknown): boolean {
  const expected = config.INTERNAL_API_SECRET;
  if (typeof expected !== 'string' || !expected || typeof provided !== 'string' || !provided) return false;
  const a = crypto.createHash('sha256').update(provided).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

function requirePortalSecret(req: Request, res: any, next: any) {
  if (!portalSecretMatches(req.get('x-internal-api-secret'))) {
    return res.status(401).json({ error: 'Unauthorized internal access' });
  }
  return next();
}

const portalEmailSchema = z.object({ email: z.string().trim().toLowerCase().email().max(254) });

async function findPortalCustomer(email: string) {
  return prisma.user.findUnique({ where: { email }, select: { id: true, firstName: true, lastName: true, email: true, phone: true, college: true, year: true, createdAt: true, deletedAt: true } });
}

// Used to keep admin-login timing constant when the account does not exist.
const DUMMY_BCRYPT_HASH = bcrypt.hashSync(crypto.randomBytes(16).toString('hex'), 12);
// Configure multer to use memory storage for Supabase upload
const storage = multer.memoryStorage();

const upload = multer({ 
  storage: storage,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB
  fileFilter: (req, file, cb) => {
    const allowedMimeTypes = ['image/png', 'image/jpeg', 'image/webp', 'application/pdf'];
    if (allowedMimeTypes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Invalid file type'));
    }
  }
});

router.get('/internal/portal/customer', requirePortalSecret, async (req, res) => {
  const parsed = portalEmailSchema.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ error: 'A valid email is required' });
  try {
    const user = await findPortalCustomer(parsed.data.email);
    if (!user) return res.json({ found: false, orders: [] });
    const [orders, entitlements] = await Promise.all([
      prisma.order.findMany({
        where: { userId: user.id },
        orderBy: { createdAt: 'desc' },
        take: 50,
        include: { items: true, payments: true },
      }),
      // Verified purchases (created when an admin verifies a payment): the portal maps
      // configured resource codes to perks such as the mentor's enrolled allowance.
      prisma.entitlement.findMany({ where: { userId: user.id } }),
    ]);
    res.set('Cache-Control', 'no-store');
    return res.json({
      found: true,
      customer: {
        name: [user.firstName, user.lastName].filter(Boolean).join(' '),
        phone: user.phone || '',
        college: user.college || '',
        year: user.year || '',
        createdAt: user.createdAt,
        deleted: Boolean(user.deletedAt),
      },
      orders: orders.map((order: any) => ({
        orderNumber: order.orderNumber,
        status: order.status,
        subtotal: order.subtotal,
        discount: order.discount,
        tax: order.tax,
        total: order.total,
        currency: order.currency,
        createdAt: order.createdAt,
        items: (order.items || []).map((item: any) => ({
          productName: item.productName,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          lineTotal: item.lineTotal,
        })),
        payments: (order.payments || []).map((payment: any) => ({
          id: payment.id,
          method: payment.paymentMethod,
          status: payment.status,
          utr: payment.utr || '',
          amount: payment.amount,
          currency: payment.currency,
          createdAt: payment.createdAt,
          verifiedAt: payment.verifiedAt,
          rejectionReason: payment.rejectionReason || '',
          hasReceipt: Boolean(payment.receiptReference),
          receiptType: payment.receiptReference ? path.extname(String(payment.receiptReference)).replace('.', '').toLowerCase() : '',
        })),
      })),
      entitlements: entitlements.map((entitlement: any) => ({
        resourceCode: entitlement.resourceCode,
        status: entitlement.status,
        createdAt: entitlement.createdAt,
      })),
    });
  } catch (error) {
    console.error('Portal customer lookup failed:', error);
    return res.status(500).json({ error: 'Internal Server Error' });
  }
});

// The payment screenshot, only for a payment on that student's own order.
router.get('/internal/portal/payments/:id/receipt', requirePortalSecret, async (req, res) => {
  const parsed = portalEmailSchema.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ error: 'A valid email is required' });
  try {
    const [user, payment] = await Promise.all([
      findPortalCustomer(parsed.data.email),
      prisma.payment.findUnique({ where: { id: String(req.params.id) }, include: { order: { select: { userId: true } } } }),
    ]);
    const ref = payment && (payment as any).receiptReference;
    if (!user || !payment || (payment as any).order?.userId !== user.id || !ref) {
      return res.status(404).json({ error: 'Receipt not found' });
    }
    if (typeof ref !== 'string' || !ref.startsWith('receipts/') || ref.includes('..')) {
      return res.status(404).json({ error: 'Receipt not found' });
    }
    if (!supabase) return res.status(503).json({ error: 'Supabase storage is not configured' });
    const { data, error } = await supabase.storage.from('private_uploads').download(ref);
    if (error || !data) return res.status(404).json({ error: 'Receipt not found' });
    res.set('Cache-Control', 'no-store');
    res.set('Content-Type', data.type || 'application/octet-stream');
    res.set('Content-Disposition', `inline; filename="${path.basename(ref)}"`);
    return res.send(Buffer.from(await data.arrayBuffer()));
  } catch (error) {
    console.error('Portal receipt lookup failed:', error);
    return res.status(500).json({ error: 'Internal Server Error' });
  }
});

router.post('/receipts/upload', authenticateToken, (req: AuthRequest, res) => {
  upload.single('receipt')(req, res, async (err) => {
    if (err) {
      return res.status(400).json({ error: err.message });
    }
    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded' });
    }
    if (!supabase) {
      return res.status(500).json({ error: 'Supabase storage is not configured' });
    }
    
    try {
      const ext = path.extname(req.file.originalname).toLowerCase();
      const uuid = crypto.randomUUID();
      const internalPath = `receipts/${uuid}${ext}`;

      const { data, error } = await supabase
        .storage
        .from('private_uploads')
        .upload(internalPath, req.file.buffer, {
          contentType: req.file.mimetype,
          upsert: false
        });

      if (error) {
        throw error;
      }

      res.json({ receiptReference: internalPath });
    } catch (uploadError: any) {
      console.error('Supabase upload error:', uploadError);
      res.status(500).json({ error: 'Failed to upload file to storage' });
    }
  });
});

router.get('/coupons/:code', async (req, res) => {
  try {
    const coupon = await prisma.coupon.findUnique({
      where: { code: req.params.code.toUpperCase() }
    });
    if (!coupon || coupon.status !== 'ACTIVE') {
      return res.status(404).json({ error: 'Coupon not found or inactive' });
    }
    res.json({
      code: coupon.code,
      type: coupon.discountType,
      value: coupon.discountValue,
      productRestriction: coupon.productRestriction
    });
  } catch (error: any) {
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

router.post('/orders', authenticateToken, async (req: AuthRequest, res) => {
  try {
    const { items, couponCode } = req.body;
    
    if (!items || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Items are required' });
    }

    const order = await CommerceService.createOrder(req.user.id, items, couponCode);
    res.status(201).json(order);
  } catch (error: any) {
    // Only send safe error messages to client
    const safeError = error.message || 'An error occurred during order creation';
    res.status(400).json({ error: safeError });
  }
});

router.post('/payments', authenticateToken, async (req: AuthRequest, res) => {
  try {
    const { orderId, utr, receiptReference, idempotencyKey, receiptPdfBase64 } = req.body;

    if (!orderId || !idempotencyKey) {
      return res.status(400).json({ error: 'orderId and idempotencyKey are required' });
    }
    if (!isValidUtr(utr)) {
      return res.status(400).json({ error: 'Enter the 12-digit UTR number from your payment app.' });
    }

    // Validate receipt path
    if (receiptReference && !receiptReference.startsWith('receipts/')) {
       return res.status(400).json({ error: 'Invalid receipt reference' });
    }
    if (receiptReference && receiptReference.includes('..')) {
       return res.status(400).json({ error: 'Invalid receipt reference format' });
    }

    const payment = await CommerceService.submitPayment(req.user.id, orderId, utr, receiptReference, idempotencyKey, receiptPdfBase64);
    res.status(201).json(payment);
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'An error occurred during payment submission' });
  }
});

router.get('/orders/:id', authenticateToken, async (req: AuthRequest, res) => {
  try {
    const order = await prisma.order.findUnique({
      where: { id: req.params.id as string }
    });

    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }

    // Unauthorized user cannot access another user's order
    if (order.userId !== req.user.id && req.user.role !== 'ADMIN') {
      return res.status(403).json({ error: 'Unauthorized to access this order' });
    }

    res.json(order);
  } catch (error) {
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

// Admin endpoints

router.get('/admin/receipts/view', authenticateToken, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const { ref } = req.query;
    if (!ref || typeof ref !== 'string' || !ref.startsWith('receipts/') || ref.includes('..')) {
      return res.status(400).json({ error: 'Invalid receipt reference' });
    }
    if (!supabase) {
      return res.status(500).json({ error: 'Supabase storage is not configured' });
    }
    
    const { data, error } = await supabase.storage.from('private_uploads').download(ref);
    
    if (error || !data) {
      return res.status(404).send('File not found');
    }
    
    // Most secure: send the file directly over the authenticated connection
    // The frontend must fetch this with Bearer token header and convert to Blob
    const buffer = await data.arrayBuffer();
    res.setHeader('Content-Type', data.type || 'application/octet-stream');
    res.send(Buffer.from(buffer));
  } catch (err) {
    res.status(500).json({ error: 'Internal server error' });
  }
});
// Everything the admin dashboard shows, in ONE request: one token check, all queries in
// parallel, totals computed by the database. (The panel used to make five requests one
// after another, each repeating the auth lookup.) Lists are capped at the newest rows.
const DASHBOARD_LIST_LIMIT = 500;
router.get('/admin/dashboard', authenticateToken, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const [payments, users, coupons, auditLogs, products, pending, totalPayments, revenue, students, paymentSettings] = await Promise.all([
      prisma.payment.findMany({
        orderBy: { createdAt: 'desc' },
        take: DASHBOARD_LIST_LIMIT,
        include: { order: { include: { user: { select: safeUserSelect } } } },
      }),
      prisma.user.findMany({ orderBy: { createdAt: 'desc' }, take: DASHBOARD_LIST_LIMIT, select: safeUserSelect }),
      prisma.coupon.findMany({ orderBy: { createdAt: 'desc' }, include: { _count: { select: { redemptions: true } } } }),
      prisma.auditLog.findMany({ orderBy: { createdAt: 'desc' }, take: 50, include: { actor: { select: safeUserSelect } } }),
      prisma.product.findMany({ where: { status: 'ACTIVE' } }),
      prisma.payment.count({ where: { status: 'PENDING_VERIFICATION' } }),
      prisma.payment.count(),
      prisma.payment.aggregate({ where: { status: 'VERIFIED' }, _sum: { amount: true } }),
      prisma.user.count({ where: { role: { not: 'ADMIN' } } }),
      getPaymentSettings(),
    ]);
    res.json({
      payments,
      users,
      coupons,
      auditLogs,
      products,
      paymentSettings: { ...paymentSettings, twoFactorRequired: Boolean(config.ADMIN_TOTP_SECRET) || config.NODE_ENV === 'production' },
      stats: {
        pending,
        totalPayments,
        verifiedRevenue: revenue._sum.amount ?? 0,
        students,
      },
      limits: { list: DASHBOARD_LIST_LIMIT },
    });
  } catch (error) {
    console.error('Admin dashboard load failed:', error);
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

router.get('/admin/payments', authenticateToken, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const payments = await prisma.payment.findMany({
      orderBy: { createdAt: 'desc' },
      include: { order: { include: { user: { select: safeUserSelect } } } }
    });
    res.json(payments);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Internal Server Error' });
  }
});

router.get('/admin/users', authenticateToken, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const users = await prisma.user.findMany({
      orderBy: { createdAt: 'desc' },
      select: safeUserSelect
    });
    res.json(users);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Internal Server Error' });
  }
});

router.post('/admin/users/:id/delete', authenticateToken, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.params.id as string } });
    if (!user) return res.status(404).json({ error: 'User not found' });
    if (user.deletedAt) return res.status(400).json({ error: 'User is already deleted' });
    // Admin accounts cannot be deleted from the panel (it would also lock the admin out).
    if (user.role === 'ADMIN') return res.status(400).json({ error: 'Admin accounts cannot be deleted.' });

    // Append a timestamp to the email to free up the original email
    const deletedEmail = `${user.email}_deleted_${Date.now()}`;
    const updatedUser = await prisma.user.update({
      where: { id: user.id },
      data: { deletedAt: new Date(), email: deletedEmail },
      select: safeUserSelect
    });
    res.json(updatedUser);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Internal Server Error' });
  }
});

router.post('/admin/users/:id/restore', authenticateToken, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.params.id as string } });
    if (!user) return res.status(404).json({ error: 'User not found' });
    if (!user.deletedAt) return res.status(400).json({ error: 'User is not deleted' });

    // Try to strip the deleted suffix to restore original email
    const originalEmail = user.email.split('_deleted_')[0];
    
    // Check if the original email is already taken by someone else now
    const existing = await prisma.user.findUnique({ where: { email: originalEmail } });
    if (existing) {
      return res.status(400).json({ error: 'Cannot restore: another active registration is now using this email.' });
    }

    const updatedUser = await prisma.user.update({
      where: { id: user.id },
      data: { deletedAt: null, email: originalEmail },
      select: safeUserSelect
    });
    res.json(updatedUser);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Internal Server Error' });
  }
});

router.get('/admin/audit-logs', authenticateToken, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const logs = await prisma.auditLog.findMany({
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: { actor: { select: safeUserSelect } }
    });
    res.json(logs);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Internal Server Error' });
  }
});

router.get('/admin/coupons', authenticateToken, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const coupons = await prisma.coupon.findMany({
      orderBy: { createdAt: 'desc' }
    });
    res.json(coupons);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Internal Server Error' });
  }
});

function optionalLimit(label: string) {
  return z
    .preprocess(
      (v) => (v === '' || v === null ? undefined : v),
      z.coerce.number(`${label} must be a number`).int(`${label} must be a whole number`).min(1, `${label} must be at least 1`).max(1_000_000, `${label} is too large`).optional()
    )
    .transform((v) => v ?? null);
}

const couponSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{3,32}$/, 'Code must be 3–32 letters, numbers, - or _'),
  discountType: z.enum(['PERCENTAGE', 'FLAT'], 'Discount type must be PERCENTAGE or FLAT'),
  discountValue: z.coerce.number().int('Discount must be a whole number').min(1, 'Discount must be at least 1'),
  productRestriction: z.string().trim().max(64).nullish().transform((v) => v || null),
  // Optional limits; empty or missing means no limit (the same as before).
  usageLimit: optionalLimit('Total uses'),
  perUserLimit: optionalLimit('Uses per student'),
  // Last valid day (YYYY-MM-DD), inclusive, in India time.
  endDate: z
    .preprocess(
      (v) => (v === '' || v === null ? undefined : v),
      z.string('End date must be a date like 2026-12-31').regex(/^\d{4}-\d{2}-\d{2}$/, 'End date must be a date like 2026-12-31').optional()
    )
    .transform((v) => (v ? new Date(`${v}T23:59:59.999+05:30`) : null))
    .refine((d) => d === null || (!Number.isNaN(d.getTime()) && d.getTime() > Date.now()), 'End date must be a valid date, today or later'),
}).refine((c) => c.discountType !== 'PERCENTAGE' || c.discountValue <= 100, {
  message: 'A percentage discount cannot be more than 100%',
  path: ['discountValue'],
});

router.post('/admin/coupons', authenticateToken, requireAdmin, async (req: AuthRequest, res) => {
  const parsed = couponSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid coupon' });
  }
  try {
    const coupon = await prisma.coupon.create({ data: { ...parsed.data, status: 'ACTIVE' } });
    res.json(coupon);
  } catch (error: any) {
    if (error?.code === 'P2002') {
      return res.status(409).json({ error: `Coupon code ${parsed.data.code} already exists` });
    }
    console.error('Coupon creation failed:', error);
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

// A coupon that has been redeemed is referenced by those orders, so it is
// deactivated (no longer accepted at checkout) instead of deleted.
router.post('/admin/coupons/:id/delete', authenticateToken, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const id = String(req.params.id);
    const coupon = await prisma.coupon.findUnique({ where: { id } });
    if (!coupon) return res.status(404).json({ error: 'Coupon not found' });

    const redemptions = await prisma.couponRedemption.count({ where: { couponId: id } });
    if (redemptions > 0) {
      const deactivated = await prisma.coupon.update({ where: { id }, data: { status: 'INACTIVE' } });
      return res.json({ success: true, deactivated: true, coupon: deactivated });
    }
    await prisma.coupon.delete({ where: { id } });
    res.json({ success: true, deactivated: false });
  } catch (error: any) {
    console.error('Coupon deletion failed:', error);
    res.status(500).json({ error: 'Internal Server Error' });
  }
});


router.post('/admin/payments/:id/verify', authenticateToken, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const updatedPayment = await CommerceService.verifyPayment(req.params.id as string, req.user.id);
    res.json(updatedPayment);
  } catch (error: any) {
    sendPaymentError(res, error);
  }
});

router.post('/admin/payments/:id/reject', authenticateToken, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const { reason } = req.body;
    if (!reason) return res.status(400).json({ error: 'Rejection reason is required' });

    const payment = await prisma.payment.findUnique({
      where: { id: req.params.id as string },
      include: { order: { include: { user: true } } }
    });

    if (!payment) return res.status(404).json({ error: 'Payment not found' });
    if (payment.status !== 'PENDING_VERIFICATION' && payment.status !== 'VERIFIED') {
      return res.status(409).json({ error: `Only pending or verified payments can be rejected (this one is ${payment.status}).` });
    }
    const revoking = payment.status === 'VERIFIED';
    const hadMockAccess = revoking && !!(await prisma.entitlement.findFirst({
      where: { orderId: payment.orderId, resourceCode: 'PAID_MOCK_SERIES' }
    }));

    const updatedPayment = await prisma.$transaction(async (tx) => {
      // Claim the payment in its current status first, so a concurrent action can't
      // interleave with the revoke below.
      const claimed = await tx.payment.updateMany({
        where: { id: payment.id, status: payment.status },
        data: { status: 'REJECTED', verifiedBy: req.user.id, verifiedAt: new Date(), rejectionReason: reason }
      });
      if (claimed.count === 0) {
        throw new PaymentStateError('This payment was just updated by someone else. Refresh and try again.');
      }

      // If we are revoking a previously verified payment, undo the provisioning
      if (payment.status === 'VERIFIED') {
        await tx.order.update({
          where: { id: payment.orderId },
          data: { status: 'PENDING' }
        });
        
        await tx.entitlement.deleteMany({
          where: { orderId: payment.orderId }
        });
        
        await tx.courseEnrollment.deleteMany({
          where: { orderId: payment.orderId }
        });
      }

      const p = (await tx.payment.findUnique({ where: { id: payment.id } }))!;

      await tx.auditLog.create({
        data: {
          actorId: req.user.id,
          paymentId: p.id,
          orderId: p.orderId,
          action: payment.status === 'VERIFIED' ? 'REVOKE_PAYMENT' : 'REJECT_PAYMENT',
          previousState: payment.status,
          newState: 'REJECTED',
          rejectionReason: reason
        }
      });

      return p;
    });

    if (hadMockAccess) {
      await CommerceService.deprovisionMock(payment.order.userId, payment.order.user.email);
    }

    EmailService.sendPaymentRejectedEmail(payment.order.user.email, payment.order.user.firstName, payment.order.orderNumber, reason).catch(console.error);

    res.json(updatedPayment);
  } catch (error) {
    sendPaymentError(res, error);
  }
});

router.post('/admin/payments/:id/cancel', authenticateToken, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const payment = await prisma.payment.findUnique({
      where: { id: req.params.id as string }
    });

    if (!payment) return res.status(404).json({ error: 'Payment not found' });

    const updatedPayment = await prisma.$transaction(async (tx) => {
      // Only an unreviewed payment can be deleted; a verified one must be revoked.
      const claimed = await tx.payment.updateMany({
        where: { id: payment.id, status: 'PENDING_VERIFICATION' },
        data: { status: 'CANCELLED' }
      });
      if (claimed.count === 0) {
        throw new PaymentStateError(`Only payments pending verification can be deleted (this one is ${payment.status}).`);
      }
      const p = (await tx.payment.findUnique({ where: { id: payment.id } }))!;
      await tx.auditLog.create({
        data: {
          actorId: req.user.id,
          paymentId: p.id,
          orderId: p.orderId,
          action: 'CANCEL_PAYMENT',
          previousState: payment.status,
          newState: 'CANCELLED'
        }
      });
      return p;
    });

    res.json(updatedPayment);
  } catch (error) {
    sendPaymentError(res, error);
  }
});

router.post('/admin/payments/:id/restore', authenticateToken, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const payment = await prisma.payment.findUnique({
      where: { id: req.params.id as string }
    });

    if (!payment) return res.status(404).json({ error: 'Payment not found' });

    const updatedPayment = await prisma.$transaction(async (tx) => {
      const claimed = await tx.payment.updateMany({
        where: { id: payment.id, status: 'CANCELLED' },
        data: { status: 'PENDING_VERIFICATION' }
      });
      if (claimed.count === 0) {
        throw new PaymentStateError(`Only deleted payments can be restored (this one is ${payment.status}).`);
      }
      const p = (await tx.payment.findUnique({ where: { id: payment.id } }))!;
      await tx.auditLog.create({
        data: {
          actorId: req.user.id,
          paymentId: p.id,
          orderId: p.orderId,
          action: 'RESTORE_PAYMENT',
          previousState: payment.status,
          newState: 'PENDING_VERIFICATION'
        }
      });
      return p;
    });

    res.json(updatedPayment);
  } catch (error) {
    sendPaymentError(res, error);
  }
});

router.post('/admin/entitlements/:id/retry', authenticateToken, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const entitlement = await prisma.entitlement.findUnique({
      where: { id: req.params.id as string }
    });

    if (!entitlement) return res.status(404).json({ error: 'Entitlement not found' });
    if (entitlement.provisioningStatus !== 'PROVISIONING_FAILED') {
      return res.status(400).json({ error: 'Only failed provisionings can be retried' });
    }

    // Set to PENDING and retry
    await prisma.entitlement.update({
      where: { id: entitlement.id },
      data: { provisioningStatus: 'PENDING_PROVISIONING' }
    });

    CommerceService.provisionEntitlements(entitlement.orderId).catch(console.error);

    res.json({ success: true, message: 'Retry initiated' });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Internal Server Error' });
  }
});
const guestSchema = z.object({
  email: z.string().trim().pipe(z.email().max(254)),
  firstName: z.string().trim().max(100).regex(/^[^<>]*$/, 'Names cannot contain < or >').optional(),
  lastName: z.string().trim().max(100).regex(/^[^<>]*$/, 'Names cannot contain < or >').optional(),
  phone: z.string().trim().max(20).optional(),
  college: z.string().trim().max(200).optional(),
  year: z.string().trim().max(20).optional(),
  otp: z.string().length(6)
});

const OTP_MAX_ATTEMPTS = 5;
const OTP_TTL_MS = 10 * 60 * 1000;
// Matches the checkout's own 30-second wait before "Resend Code" can be pressed again.
const OTP_RESEND_COOLDOWN_MS = 30 * 1000;
const OTP_DAILY_CAP = 10;
const OTP_CAP_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * Counts one OTP email against the address's 24-hour cap, atomically across server
 * instances (conditional UPDATEs on OtpSendLog). Returns false when the cap is reached.
 * If the table is missing (schema not pushed yet), sends are allowed as before.
 */
async function reserveOtpSend(email: string): Promise<boolean> {
  const now = new Date();
  const windowOpen = new Date(now.getTime() - OTP_CAP_WINDOW_MS);
  try {
    for (let tries = 0; tries < 2; tries++) {
      const counted = await prisma.otpSendLog.updateMany({
        where: { email, windowStart: { gt: windowOpen }, count: { lt: OTP_DAILY_CAP } },
        data: { count: { increment: 1 } },
      });
      if (counted.count === 1) return true;
      const restarted = await prisma.otpSendLog.updateMany({
        where: { email, windowStart: { lte: windowOpen } },
        data: { count: 1, windowStart: now },
      });
      if (restarted.count === 1) return true;
      // Neither matched: the row is at the cap for this window, or there is no row yet.
      if (await prisma.otpSendLog.findUnique({ where: { email } })) return false;
      try {
        await prisma.otpSendLog.create({ data: { email, count: 1, windowStart: now } });
        return true;
      } catch (error: any) {
        if (error?.code !== 'P2002') throw error; // a parallel request created it: count again
      }
    }
    return false;
  } catch (error: any) {
    console.error('OTP send cap unavailable, allowing the send:', error?.message || error);
    return true;
  }
}

router.post('/auth/send-otp', async (req, res) => {
  const { email } = req.body;
  if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Invalid email' });
  }

  // Abuse limits (anyone can ask for a code to any address). A request inside the
  // cooldown, or over the daily cap, never replaces the code already sent: if that code
  // is still usable the request succeeds without a new email, so going Back and
  // continuing again, or an early "Resend", still works with the code in the inbox.
  try {
    const existing = await prisma.otp.findUnique({ where: { email: email.toLowerCase() } });
    const usable = !!existing && Date.now() < existing.expiresAt.getTime() && (existing.attempts ?? 0) < OTP_MAX_ATTEMPTS;
    const sentAt = existing ? existing.expiresAt.getTime() - OTP_TTL_MS : 0;
    if (usable && Date.now() - sentAt < OTP_RESEND_COOLDOWN_MS) {
      return res.json({ success: true });
    }
    if (!(await reserveOtpSend(email.toLowerCase()))) {
      if (usable) return res.json({ success: true });
      return res.status(429).json({ error: 'Too many codes were requested for this email today. Please try again tomorrow or contact support.' });
    }
  } catch (dbErr: any) {
    console.error('Prisma OTP error:', dbErr);
    return res.status(500).json({ error: 'Internal server error' });
  }

  // Cryptographically random 6-digit code (Math.random is predictable).
  const code = crypto.randomInt(0, 1_000_000).toString().padStart(6, '0');
  try {
    await prisma.otp.upsert({
      where: { email: email.toLowerCase() },
      update: { code, attempts: 0, expiresAt: new Date(Date.now() + OTP_TTL_MS) },
      create: { email: email.toLowerCase(), code, expiresAt: new Date(Date.now() + OTP_TTL_MS) }
    });
  } catch (dbErr: any) {
    console.error("Prisma OTP error:", dbErr);
    return res.status(500).json({ error: 'Internal server error' });
  }

  try {
    await EmailService.sendOtpEmail(email, code);
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to send verification email' });
  }
});

// Guest checkout login. Issues a short-lived token with scope "guest" only;
// guest tokens can never pass requireAdmin. Unknown body fields (e.g. "role") are dropped.
router.post('/auth/guest', async (req, res) => {
  const parsed = guestSchema.safeParse(req.body);
  if (!parsed.success) {
    const nameIssue = parsed.error.issues.find((i) => i.path[0] === 'firstName' || i.path[0] === 'lastName');
    return res.status(400).json({ error: nameIssue ? nameIssue.message : 'Valid email and 6-digit OTP are required' });
  }
  const { firstName, lastName, email, phone, college, year, otp } = parsed.data;

  let cached;
  try {
    cached = await prisma.otp.findUnique({ where: { email: email.toLowerCase() } });
  } catch (dbErr: any) {
    console.error('OTP read failed:', dbErr);
    return res.status(500).json({ error: 'Internal server error' });
  }
  
  if (!cached || Date.now() > cached.expiresAt.getTime()) {
    return res.status(400).json({ error: 'Invalid or expired OTP' });
  }

  // At most OTP_MAX_ATTEMPTS guesses per emailed code: the attempt is counted
  // atomically BEFORE comparing, so parallel guesses can't slip past the limit.
  try {
    const counted = await prisma.otp.updateMany({
      where: { email: email.toLowerCase(), attempts: { lt: OTP_MAX_ATTEMPTS } },
      data: { attempts: { increment: 1 } },
    });
    if (counted.count === 0) {
      await prisma.otp.delete({ where: { email: email.toLowerCase() } }).catch(() => {});
      return res.status(429).json({ error: 'Too many wrong codes. Request a new code.' });
    }
  } catch (dbErr: any) {
    console.error('OTP attempt counter failed:', dbErr);
    return res.status(500).json({ error: 'Internal server error' });
  }

  const codeOk = cached.code.length === otp.length && crypto.timingSafeEqual(Buffer.from(cached.code), Buffer.from(otp));
  if (!codeOk) {
    return res.status(400).json({ error: 'Invalid or expired OTP' });
  }
  
  try {
    await prisma.otp.delete({ where: { email: email.toLowerCase() } });
  } catch (e) {
    // ignore
  }

  try {
    let user = await prisma.user.findUnique({ where: { email } });
    if (user && user.role === 'ADMIN') {
      return res.status(403).json({ error: 'This account cannot use guest checkout' });
    }
    if (!user) {
      user = await prisma.user.create({
        data: {
          firstName: firstName || 'Guest',
          lastName: lastName || 'User',
          email,
          phone: phone || '',
          college: college || '',
          year: year || '',
          role: 'STUDENT',
          password: 'dummy-password'
        }
      });
    } else {
      // Update existing user with latest details from checkout
      user = await prisma.user.update({
        where: { id: user.id },
        data: {
          firstName: firstName || user.firstName,
          lastName: lastName || user.lastName,
          phone: phone || user.phone
        }
      });
    }
    const token = signAccessToken(user.id, 'guest');
    res.json({
      token,
      user: { id: user.id, firstName: user.firstName, lastName: user.lastName, email: user.email }
    });
  } catch (error) {
    res.status(500).json({ error: 'Internal server error' });
  }
});

const adminLoginSchema = z.object({
  email: z.email().max(254).transform((e) => e.trim().toLowerCase()),
  password: z.string().min(1).max(200),
  totp: z.string().trim().max(10).optional(),
});

// Same message for a wrong password and a wrong 2FA code, so the response never
// reveals that the password was right.
const ADMIN_LOGIN_FAILED = 'Invalid email, password or 2FA code';

/**
 * Admin second factor (TOTP from an authenticator app). With ADMIN_TOTP_SECRET set the
 * code is always required. In production an unset secret refuses admin access entirely
 * (fail closed); in development and tests the factor is skipped when unset.
 */
async function checkAdminSecondFactor(code: unknown): Promise<'ok' | 'invalid' | 'unconfigured'> {
  const secret = config.ADMIN_TOTP_SECRET;
  if (!secret) return config.NODE_ENV === 'production' ? 'unconfigured' : 'ok';
  const step = matchTotpStep(secret, code);
  if (step === -1) return 'invalid';
  return (await claimTotpStep(secret, step)) ? 'ok' : 'invalid';
}

/**
 * Each 2FA code may be used once, across every server instance: the newest used time
 * step is kept in the Setting table and only a strictly newer step can claim it
 * (one atomic conditional UPDATE). If the table is unavailable, fall back to the
 * per-instance guard rather than locking admins out.
 */
const TOTP_STEP_KEY = 'security.adminTotpLastStep';
async function claimTotpStep(secret: string, step: number): Promise<boolean> {
  const value = String(step).padStart(12, '0');
  try {
    const claimed = await prisma.setting.updateMany({
      where: { key: TOTP_STEP_KEY, value: { lt: value } },
      data: { value },
    });
    if (claimed.count === 1) return claimStepInMemory(secret, step) || true;
    const existing = await prisma.setting.findUnique({ where: { key: TOTP_STEP_KEY } });
    if (existing) return false; // this code (or a newer one) was already used
    await prisma.setting.create({ data: { key: TOTP_STEP_KEY, value } });
    claimStepInMemory(secret, step);
    return true;
  } catch (error: any) {
    if (error?.code === 'P2002') return false; // a concurrent request claimed it first
    console.error('2FA replay store unavailable, using per-instance guard:', error?.message || error);
    return claimStepInMemory(secret, step);
  }
}

const clientInfo = (req: Request) => ({
  ip: req.ip || 'unknown',
  userAgent: String(req.get('user-agent') || 'unknown').slice(0, 300),
});

async function adminEmails(): Promise<string[]> {
  try {
    const admins = await prisma.user.findMany({ where: { role: 'ADMIN', deletedAt: null }, select: { email: true } });
    return admins.map((a: any) => a.email).filter(Boolean);
  } catch {
    return [];
  }
}

async function writeAudit(data: { actorId: string; action: string; metadata?: Record<string, unknown> }) {
  try {
    await prisma.auditLog.create({
      data: { actorId: data.actorId, action: data.action, metadata: data.metadata ? JSON.stringify(data.metadata) : undefined },
    });
  } catch (error) {
    console.error('Audit log write failed:', error);
  }
}

// Admin login. Admin accounts are created only with `npm run admin:create`,
// which stores a bcrypt hash. Nothing here can create or promote an admin.
router.post('/auth/admin', async (req, res) => {
  const parsed = adminLoginSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(401).json({ error: ADMIN_LOGIN_FAILED });
  }
  const { email, password, totp } = parsed.data;

  try {
    const user = await prisma.user.findUnique({ where: { email } });
    const hasHash = !!user && user.role === 'ADMIN' && !user.deletedAt && /^\$2[aby]\$/.test(user.password ?? '');
    const passwordOk = await bcrypt.compare(password, hasHash ? (user!.password as string) : DUMMY_BCRYPT_HASH);

    if (!user || !hasHash || !passwordOk) {
      if (user && user.role === 'ADMIN') {
        await writeAudit({ actorId: user.id, action: 'ADMIN_LOGIN_FAILED', metadata: { reason: 'password', ...clientInfo(req) } });
      }
      return res.status(401).json({ error: ADMIN_LOGIN_FAILED });
    }

    const factor = await checkAdminSecondFactor(totp);
    if (factor === 'unconfigured') {
      console.error('Admin login refused: ADMIN_TOTP_SECRET is not set in production.');
      return res.status(503).json({ error: 'Admin two-factor authentication is not configured on the server.' });
    }
    if (factor === 'invalid') {
      await writeAudit({ actorId: user.id, action: 'ADMIN_LOGIN_FAILED', metadata: { reason: '2fa', ...clientInfo(req) } });
      return res.status(401).json({ error: ADMIN_LOGIN_FAILED });
    }

    await writeAudit({ actorId: user.id, action: 'ADMIN_LOGIN', metadata: clientInfo(req) });
    const info = clientInfo(req);
    adminEmails()
      .then((emails) => EmailService.sendAdminSecurityAlert(emails, 'New admin sign-in', [
        ['Account', user.email],
        ['Time (UTC)', new Date().toISOString()],
        ['IP address', info.ip],
        ['Browser', info.userAgent],
      ]))
      .catch(console.error);

    const token = signAccessToken(user.id, 'admin', user.password);
    res.json({
      token,
      user: { id: user.id, firstName: user.firstName, lastName: user.lastName, email: user.email, role: user.role }
    });
  } catch (error) {
    console.error('Admin login error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});


router.get('/me', authenticateToken, async (req: AuthRequest, res) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user.id },
      select: safeUserSelect
    });
    res.json(user);
  } catch (error) {
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

router.get('/me/orders', authenticateToken, async (req: AuthRequest, res) => {
  try {
    const orders = await prisma.order.findMany({
      where: { userId: req.user.id },
      orderBy: { createdAt: 'desc' },
      include: { items: true, payments: true }
    });
    res.json(orders);
  } catch (error) {
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

router.get('/me/entitlements', authenticateToken, async (req: AuthRequest, res) => {
  try {
    const entitlements = await prisma.entitlement.findMany({
      where: { userId: req.user.id },
      orderBy: { createdAt: 'desc' }
    });
    res.json(entitlements);
  } catch (error) {
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

// ---------------------------------------------------------------------------------------
// Payment settings: the UPI ID (and payee name) every checkout QR and UPI link pays to.
// Changing it redirects all incoming money, so a change needs the admin token PLUS the
// admin password and a fresh 2FA code, is audit-logged, and emails every admin.
// ---------------------------------------------------------------------------------------
const PAYMENT_DEFAULTS = { upiId: 'aceiiit@upi', payeeName: 'AceIIIT' };
const UPI_ID_KEY = 'payment.upiId';
const PAYEE_NAME_KEY = 'payment.payeeName';

const paymentSettingsSchema = z.object({
  upiId: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{1,99}@[a-zA-Z][a-zA-Z0-9]{1,63}$/, 'Enter a valid UPI ID, like name@okaxis'),
  payeeName: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9][A-Za-z0-9 .&'-]{1,49}$/, 'Payee name: 2-50 letters, numbers, spaces or . & \' -'),
  password: z.string().min(1, 'Enter your admin password').max(200),
  totp: z.string().trim().max(10).optional(),
});

async function getPaymentSettings(): Promise<{ upiId: string; payeeName: string; updatedAt: Date | null }> {
  try {
    const rows = await prisma.setting.findMany({ where: { key: { in: [UPI_ID_KEY, PAYEE_NAME_KEY] } } });
    const byKey = new Map(rows.map((r: any) => [r.key, r]));
    const upi: any = byKey.get(UPI_ID_KEY);
    const name: any = byKey.get(PAYEE_NAME_KEY);
    return {
      upiId: upi?.value || PAYMENT_DEFAULTS.upiId,
      payeeName: name?.value || PAYMENT_DEFAULTS.payeeName,
      updatedAt: upi?.updatedAt ?? null,
    };
  } catch (error) {
    // Setting table not created yet (run `npm run db`): checkout keeps the built-in default.
    console.error('Payment settings read failed, using defaults:', error);
    return { ...PAYMENT_DEFAULTS, updatedAt: null };
  }
}

// Public: checkout reads the payee from here. Never cached, so a change applies at once.
router.get('/payment-settings', async (req, res) => {
  const { upiId, payeeName } = await getPaymentSettings();
  res.set('Cache-Control', 'no-store');
  res.json({ upiId, payeeName });
});

router.get('/admin/settings/payment', authenticateToken, requireAdmin, async (req: AuthRequest, res) => {
  const settings = await getPaymentSettings();
  res.json({ ...settings, twoFactorRequired: Boolean(config.ADMIN_TOTP_SECRET) || config.NODE_ENV === 'production' });
});

router.post('/admin/settings/payment', authenticateToken, requireAdmin, async (req: AuthRequest, res) => {
  const parsed = paymentSettingsSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid payment settings' });
  }
  const { upiId, payeeName, password, totp } = parsed.data;

  // Step-up check: a stolen session token alone cannot change where money goes.
  const passwordOk = /^\$2[aby]\$/.test(req.user.password ?? '') && (await bcrypt.compare(password, req.user.password));
  const factor = passwordOk ? await checkAdminSecondFactor(totp) : 'invalid';
  if (factor === 'unconfigured') {
    return res.status(503).json({ error: 'Admin two-factor authentication is not configured on the server.' });
  }
  if (!passwordOk || factor !== 'ok') {
    await writeAudit({ actorId: req.user.id, action: 'PAYMENT_SETTINGS_CHANGE_DENIED', metadata: clientInfo(req) });
    return res.status(401).json({ error: 'Password or 2FA code is wrong' });
  }

  const before = await getPaymentSettings();
  try {
    await prisma.$transaction(async (tx: any) => {
      for (const [key, value] of [[UPI_ID_KEY, upiId], [PAYEE_NAME_KEY, payeeName]] as const) {
        await tx.setting.upsert({
          where: { key },
          update: { value, updatedBy: req.user.id },
          create: { key, value, updatedBy: req.user.id },
        });
      }
      await tx.auditLog.create({
        data: {
          actorId: req.user.id,
          action: 'CHANGE_PAYMENT_UPI',
          previousState: `${before.upiId} (${before.payeeName})`,
          newState: `${upiId} (${payeeName})`,
          metadata: JSON.stringify(clientInfo(req)),
        },
      });
    });
  } catch (error) {
    console.error('Payment settings update failed:', error);
    return res.status(500).json({ error: 'Could not save. If this is the first change, the Setting table may be missing: run `npm run db` in api/.' });
  }

  const info = clientInfo(req);
  adminEmails()
    .then((emails) => EmailService.sendAdminSecurityAlert(emails, 'Checkout UPI ID changed', [
      ['Changed by', req.user.email],
      ['Old UPI ID', `${before.upiId} (${before.payeeName})`],
      ['New UPI ID', `${upiId} (${payeeName})`],
      ['Time (UTC)', new Date().toISOString()],
      ['IP address', info.ip],
    ]))
    .catch(console.error);

  res.json({ upiId, payeeName });
});

router.get('/products', async (req, res) => {
  const products = await prisma.product.findMany({ where: { status: 'ACTIVE' } });
  res.json(products);
});

export default router;
