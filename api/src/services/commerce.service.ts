import { prisma } from '../db';
import type { Coupon } from '@prisma/client';
import crypto from 'crypto';
import { config } from '../config';
import { EmailService } from './email.service';


/**
 * A payment action that isn't allowed from the payment's current status (or lost
 * a race with another admin). Routes turn it into 409 Conflict.
 */
export class PaymentStateError extends Error {}

const MOCK_PORTAL_TIMEOUT_MS = 10_000;

/**
 * Mock Portal access is granted and revoked through the portal's authenticated internal
 * API (`/api/internal/access/*`). Commerce never writes to the portal's database: the
 * portal records a PaymentRecord → Entitlement → AuditLog on its side.
 */
async function callMockPortal(
  action: 'provision' | 'revoke',
  body: { commerceUserId: string; email: string; resourceCode: string; entitlementId: string; idempotencyKey: string }
): Promise<any> {
  const base = (config.MOCK_PORTAL_URL || '').replace(/\/+$/, '');
  if (!base) throw new Error('MOCK_PORTAL_URL is not configured');
  const res = await fetch(`${base}/api/internal/access/${action}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-internal-api-secret': config.INTERNAL_API_SECRET },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(MOCK_PORTAL_TIMEOUT_MS),
  });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`Mock Portal ${action} failed (${res.status})${data && data.code ? `: ${data.code}` : ''}`);
  }
  return data;
}

// What a product unlocks when its metadata doesn't name a resourceCode. The live products have no
// metadata, so without this every purchase became DEFAULT_ACCESS and opened nothing.
const RESOURCE_BY_PRODUCT_CODE: Record<string, string> = {
  CLASS_NOTES: 'CLASS_NOTES', // class recordings on the Mock Portal
  MOCK_SERIES: 'PAID_MOCK_SERIES', // paid mocks on the Mock Portal
};

export class CommerceService {
  
  static async createOrder(userId: string, items: { productId: string; quantity: number }[], couponCode?: string) {
    if (!items || items.length === 0) throw new Error('Order must contain at least one item');
    for (const item of items) {
      if (!Number.isInteger(item.quantity) || item.quantity < 1) {
        throw new Error('Quantity must be a positive integer');
      }
    }
    // 1. Retrieve products from DB
    const productIds = items.map(i => i.productId);
    const dbProducts = await prisma.product.findMany({
      where: { id: { in: productIds } }
    });

    let subtotal = 0;
    let tax = 0;
    
    const orderItemsData: any[] = [];

    // 2. Verify product availability & 3. Calculate prices/tax
    for (const item of items) {
      const product = dbProducts.find(p => p.id === item.productId);
      
      if (!product) {
        throw new Error(`Product ${item.productId} not found`);
      }
      
      if (product.status !== 'ACTIVE') {
        throw new Error(`Product ${product.name} is not active`);
      }

      const lineSubtotal = product.price * item.quantity;
      // No GST is charged on any course: prices are final. product.taxConfig is ignored.
      const lineTax = 0;
      
      subtotal += lineSubtotal;
      tax += lineTax;

      orderItemsData.push({
        productId: product.id,
        productName: product.name,
        unitPrice: product.price,
        quantity: item.quantity,
        taxSnapshot: 0,
        discountSnapshot: 0, // Simplified: discounts applied at order level here
        lineTotal: lineSubtotal + lineTax
      });
    }

    let discount = 0;
    let appliedCoupon: Coupon | null = null;

    // 4. Validate coupon & calculate discount
    if (couponCode) {
      appliedCoupon = await prisma.coupon.findUnique({
        where: { code: couponCode }
      });

      if (!appliedCoupon || appliedCoupon.status !== 'ACTIVE') {
        throw new Error('Invalid or inactive coupon');
      }

      // Check usage limits
      if (appliedCoupon.usageLimit !== null) {
        const redemptionCount = await prisma.couponRedemption.count({
          where: { couponId: appliedCoupon.id }
        });
        if (redemptionCount >= appliedCoupon.usageLimit) {
          throw new Error('Coupon usage limit reached');
        }
      }

      let eligibleSubtotal = subtotal;

      // Check product restriction
      const restriction = appliedCoupon.productRestriction;
      if (restriction) {
        const restrictedItems = items.filter(i => i.productId === restriction);
        if (restrictedItems.length === 0) {
          throw new Error('Coupon is not valid for the selected products');
        }
        
        eligibleSubtotal = 0;
        for (const item of restrictedItems) {
          const product = dbProducts.find(p => p.id === item.productId);
          if (product) {
            eligibleSubtotal += product.price * item.quantity;
          }
        }
      }

      // Check dates
      const now = new Date();
      if (appliedCoupon.startDate && now < appliedCoupon.startDate) {
        throw new Error('Coupon is not yet active');
      }
      if (appliedCoupon.endDate && now > appliedCoupon.endDate) {
        throw new Error('Coupon has expired');
      }

      // Calculate discount
      if (appliedCoupon.discountType === 'PERCENTAGE') {
        discount = Math.round((eligibleSubtotal * appliedCoupon.discountValue) / 100);
      } else if (appliedCoupon.discountType === 'FLAT') {
        discount = Math.min(appliedCoupon.discountValue, eligibleSubtotal);
      }
    }

    // 5. Calculate final total
    const total = subtotal - discount + tax;

    // 6. Create order with transaction
    const order = await prisma.$transaction(async (tx) => {
      // Create order
      const newOrder = await tx.order.create({
        data: {
          orderNumber: `ACE-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
          userId,
          subtotal,
          discount,
          tax,
          total,
          status: 'PENDING',
          items: {
            create: orderItemsData
          }
        },
        include: { items: true }
      });

      // Record coupon redemption
      if (appliedCoupon) {
        if (appliedCoupon.usageLimit !== null || appliedCoupon.perUserLimit != null) {
          await CommerceService.claimCouponUse(tx, appliedCoupon, userId);
        }
        try {
          await tx.couponRedemption.create({
            data: {
              couponId: appliedCoupon.id,
              userId,
              orderId: newOrder.id
            }
          });
        } catch (e: any) {
          if (e.code === 'P2002') {
             throw new Error('Coupon already redeemed by this user for this order');
          }
          throw e;
        }
      }

      return newOrder;
    });

    return order;
  }

  /**
   * Enforces a coupon's limits inside the order transaction. The first statement is an
   * UPDATE of the coupon row, which locks it until the transaction ends, so concurrent
   * orders for the same coupon run these checks one at a time and see each other's
   * committed redemptions (Postgres READ COMMITTED). Coupons without limits skip this.
   *
   * - usageLimit counts every redemption (as before: one per created order).
   * - perUserLimit counts only this student's orders that have a submitted or verified
   *   payment, so retrying after an order whose payment never went through still works.
   */
  static async claimCouponUse(tx: any, coupon: Coupon, userId: string) {
    const locked = await tx.coupon.updateMany({
      where: { id: coupon.id, status: 'ACTIVE' },
      data: { updatedAt: new Date() },
    });
    if (locked.count === 0) throw new Error('Invalid or inactive coupon');
    if (coupon.usageLimit !== null) {
      const used = await tx.couponRedemption.count({ where: { couponId: coupon.id } });
      if (used >= coupon.usageLimit) throw new Error('Coupon usage limit reached');
    }
    if (coupon.perUserLimit != null) {
      const usedByUser = await tx.couponRedemption.count({
        where: {
          couponId: coupon.id,
          userId,
          order: { payments: { some: { status: { in: ['PENDING_VERIFICATION', 'VERIFIED'] } } } },
        },
      });
      if (usedByUser >= coupon.perUserLimit) throw new Error('You have already used this coupon');
    }
  }

  static async submitPayment(userId: string, orderId: string, utr: string, receiptReference: string, idempotencyKey: string, receiptPdfBase64?: string) {
    // Prevent duplicate payments via idempotency key
    const existingPayment = await prisma.payment.findUnique({
      where: { idempotencyKey },
      include: { order: { select: { userId: true } } }
    });

    if (existingPayment) {
      // Never hand back another user's payment through a reused key
      if (existingPayment.order.userId !== userId) {
        throw new Error('Order not found');
      }
      const { order: _order, ...payment } = existingPayment;
      return payment;
    }

    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: { user: true }
    });

    // Students may only pay for their own orders
    if (!order || order.userId !== userId) {
      throw new Error('Order not found');
    }

    if (order.status === 'PAID') {
      throw new Error('Order is already paid');
    }

    const payment = await prisma.$transaction(async (tx) => {
      // Check for UTR uniqueness inside transaction
      if (utr) {
        const utrExists = await tx.payment.findUnique({
          where: { utr }
        });
        if (utrExists) {
          throw new Error('Payment with this UTR already submitted');
        }
      }

      return await tx.payment.create({
        data: {
          orderId,
          paymentMethod: 'MANUAL_UPI',
          status: 'PENDING_VERIFICATION',
          utr,
          amount: order.total,
          currency: order.currency,
          receiptReference,
          idempotencyKey
        }
      });
    });

    await EmailService.sendOrderPendingEmail(order.user.email, order.user.firstName, order.orderNumber, payment.amount, receiptPdfBase64).catch(console.error);

    return payment;
  }

  static async verifyPayment(paymentId: string, adminId: string) {
    const payment = await prisma.payment.findUnique({
      where: { id: paymentId },
      include: { order: { include: { items: true, user: true } } }
    });

    if (!payment) throw new Error('Payment not found');
    if (payment.status !== 'PENDING_VERIFICATION' && payment.status !== 'REJECTED') {
      throw new PaymentStateError(`Only pending or rejected payments can be approved (this one is ${payment.status}).`);
    }
    if (payment.order.status === 'PAID') {
      throw new PaymentStateError('This order is already paid through another payment.');
    }

    const updatedPayment = await prisma.$transaction(async (tx) => {
      // Conditional updates: if another admin acted first, nothing matches and the
      // whole approval (entitlements included) is rolled back instead of duplicated.
      const claimed = await tx.payment.updateMany({
        where: { id: paymentId, status: payment.status },
        data: { status: 'VERIFIED', verifiedBy: adminId, verifiedAt: new Date() }
      });
      if (claimed.count === 0) {
        throw new PaymentStateError('This payment was just updated by someone else. Refresh and try again.');
      }
      const paid = await tx.order.updateMany({
        where: { id: payment.orderId, status: { not: 'PAID' } },
        data: { status: 'PAID' }
      });
      if (paid.count === 0) {
        throw new PaymentStateError('This order is already paid through another payment.');
      }
      const p = (await tx.payment.findUnique({ where: { id: paymentId } }))!;

      // Generate entitlements based on order items
      for (const item of payment.order.items) {
        // Read resourceCode from product metadata
        const product = await tx.product.findUnique({ where: { id: item.productId } });
        let resourceCode = (product && RESOURCE_BY_PRODUCT_CODE[product.code]) || 'DEFAULT_ACCESS';
        if (product && product.metadata) {
          try {
            const meta = JSON.parse(product.metadata);
            if (meta.resourceCode) {
              resourceCode = meta.resourceCode;
            } else if (meta.mockResourceCode) {
              resourceCode = meta.mockResourceCode;
            }
          } catch (e) {
            console.error('Failed to parse product metadata for resourceCode', e);
          }
        }

        await tx.entitlement.create({
          data: {
            userId: payment.order.userId,
            orderId: payment.orderId,
            resourceCode: resourceCode,
            status: 'ACTIVE',
            provisioningStatus: 'PENDING_PROVISIONING'
          }
        });
        
        await tx.courseEnrollment.create({
          data: {
            userId: payment.order.userId,
            orderId: payment.orderId,
            courseCode: item.productName
          }
        });
      }

      await tx.auditLog.create({
        data: {
          actorId: adminId,
          paymentId: p.id,
          orderId: p.orderId,
          action: 'APPROVE_PAYMENT',
          previousState: payment.status,
          newState: 'VERIFIED'
        }
      });

      return p;
    });

    // Fire provisioning (await to prevent serverless termination)
    await this.provisionEntitlements(updatedPayment.orderId).catch(console.error);

    const hasMock = payment.order.items.some(item => item.productId === 'mock');
    await EmailService.sendPaymentVerifiedEmail(payment.order.user.email, payment.order.user.firstName, payment.order.orderNumber, hasMock).catch(console.error);

    return updatedPayment;
  }

  static async provisionEntitlements(orderId: string) {
    const entitlements = await prisma.entitlement.findMany({
      where: { orderId, provisioningStatus: 'PENDING_PROVISIONING' },
      include: { user: true }
    });

    for (const ent of entitlements) {
      if (ent.resourceCode === 'PAID_MOCK_SERIES') {
        try {
          const provisioned = await callMockPortal('provision', {
            commerceUserId: ent.userId,
            email: ent.user.email,
            resourceCode: ent.resourceCode,
            entitlementId: ent.id,
            // Stable per entitlement, so retries are idempotent on the portal.
            idempotencyKey: `provision-${ent.id}`,
          });

          // Link identity if not exists
          let identity = await prisma.studentIdentity.findFirst({
            where: { commerceUserId: ent.userId }
          });

          if (!identity) {
            identity = await prisma.studentIdentity.create({
              data: {
                commerceUserId: ent.userId,
                mockUserId: String(provisioned.mockUserId || ''),
                email: ent.user.email
              }
            });
          }

          await prisma.entitlement.update({
            where: { id: ent.id },
            data: { provisioningStatus: 'PROVISIONED' }
          });
          
        } catch (error) {
          console.error(`Provisioning failed for entitlement ${ent.id}:`, error);
          await prisma.entitlement.update({
            where: { id: ent.id },
            data: { provisioningStatus: 'PROVISIONING_FAILED' }
          });
        }
      }
    }
  }

  /**
   * Called after a verified payment is revoked: the order's entitlements are gone,
   * so take Mock Portal access away too — unless another paid order still grants it.
   */
  static async deprovisionMock(userId: string, email: string) {
    const stillEntitled = await prisma.entitlement.findFirst({
      where: { userId, resourceCode: 'PAID_MOCK_SERIES', status: 'ACTIVE' }
    });
    if (stillEntitled) return;
    try {
      await callMockPortal('revoke', {
        commerceUserId: userId,
        email,
        resourceCode: 'PAID_MOCK_SERIES',
        entitlementId: `revoke-${userId}`,
        idempotencyKey: `revoke-${userId}-${Date.now()}`,
      });
    } catch (error) {
      console.error(`Mock Portal access could not be revoked for ${email}:`, error);
    }
  }
}
