import { Resend } from 'resend';
import { config } from '../config';
import { parseReceiptPdf } from './receipt-pdf';

const resend = new Resend(process.env.RESEND_API_KEY);
const FROM_SUPPORT = config.EMAIL_FROM_SUPPORT;
const FROM_OTP = config.EMAIL_FROM_OTP;

const DEFAULT_FOOTER = 'This is an automated system message.';

const wrapHtml = (content: string, footerHtml: string = DEFAULT_FOOTER) => `
<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f7f9fc; margin: 0; padding: 40px 0; }
  .container { max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 24px rgba(0,0,0,0.06); }
  .header { background-color: #0f172a; padding: 30px 40px; text-align: center; }
  .logo { font-size: 32px; font-weight: 800; letter-spacing: -0.5px; margin: 0; }
  .logo-ace { color: #ffffff; }
  .logo-iiit { color: #cda852; }
  .content { padding: 40px; color: #334155; line-height: 1.6; font-size: 16px; }
  h2 { color: #0f172a; font-size: 24px; font-weight: 700; margin-top: 0; margin-bottom: 24px; }
  .box { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 24px; margin: 24px 0; }
  .row { display: flex; justify-content: space-between; margin-bottom: 12px; }
  .row:last-child { margin-bottom: 0; }
  .label { color: #64748b; font-size: 14px; font-weight: 500; }
  .value { color: #0f172a; font-size: 15px; font-weight: 600; }
  .btn { display: inline-block; background-color: #cda852; color: #000000; text-decoration: none; padding: 14px 28px; border-radius: 6px; font-weight: 700; font-size: 16px; margin-top: 10px; text-align: center; box-sizing: border-box; }
  .footer { padding: 30px 40px; background: #f8fafc; text-align: center; color: #94a3b8; font-size: 13px; border-top: 1px solid #e2e8f0; }
</style>
</head>
<body>
  <div class="container">
    <div class="header">
      <div class="logo"><span class="logo-ace">Ace</span><span class="logo-iiit">IIIT</span></div>
    </div>
    <div class="content">
      ${content}
    </div>
    <div class="footer">
      &copy; ${new Date().getFullYear()} AceIIIT UGEE Prep. All rights reserved.<br>
      ${footerHtml}
    </div>
  </div>
</body>
</html>
`;

const escapeHtml = (v: string) =>
  String(v).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] as string);

/** Why a lead got the follow-up. Always added; the admin cannot edit or remove it. */
export const LEAD_FOLLOW_UP_FOOTER = 'You started checkout at aceiiit.in. We will not email you about it again.';

/**
 * The lead follow-up email from the admin's plain text. Everything is escaped (no HTML
 * from the admin reaches the email); blank lines become paragraphs, single newlines line
 * breaks, and links to aceiiit.in become clickable. No images, so no tracking pixel.
 */
export function buildLeadFollowUpEmail(body: string): { html: string; text: string } {
  const paragraphs = body
    .replace(/\r\n?/g, '\n')
    .trim()
    .split(/\n{2,}/)
    .map((para) =>
      escapeHtml(para)
        .replace(/https:\/\/(?:www\.)?aceiiit\.in(?:\/[A-Za-z0-9\-._~/?#=%+,]*)?/g, (match) => {
          const url = match.replace(/[.,?]+$/, ''); // sentence punctuation after the link
          return `<a href="${url}">${url}</a>${match.slice(url.length)}`;
        })
        .replace(/\n/g, '<br>')
    )
    .map((para) => `<p>${para}</p>`)
    .join('\n');
  return {
    html: wrapHtml(paragraphs, escapeHtml(LEAD_FOLLOW_UP_FOOTER)),
    text: `${body.trim()}\n\n--\n${LEAD_FOLLOW_UP_FOOTER}\n`,
  };
}

export class EmailService {
  static async sendOrderPendingEmail(email: string, name: string, orderNumber: string, amount: number, receiptPdfBase64?: string) {
    try {
      const content = `
        <h2>Payment Pending Verification</h2>
        <p>Hi ${name},</p>
        <p>We've successfully received your order and are currently verifying your UTR details. This process usually takes a few hours.</p>
        
        <div class="box">
          <div class="row"><span class="label">Order Reference</span> <span class="value">#${orderNumber}</span></div>
          <div class="row"><span class="label">Amount Paid</span> <span class="value">₹${amount}</span></div>
          <div class="row"><span class="label">Status</span> <span class="value" style="color: #eab308;">Pending Verification ⏳</span></div>
        </div>

        <p>Once verified, you will receive another email unlocking your access. Hang tight!</p>
      `;

      const attachments = [];
      // Only a real PDF of sane size is attached; the file name is always set here.
      const receiptPdf = parseReceiptPdf(receiptPdfBase64);
      if (receiptPdfBase64 && !receiptPdf) console.warn(`Receipt PDF for #${orderNumber} was not a valid PDF; sent without attachment`);
      if (receiptPdf) {
        attachments.push({
          filename: `AceIIIT_Receipt_${orderNumber}.pdf`,
          content: receiptPdf
        });
      }

      await resend.emails.send({
        from: FROM_SUPPORT,
        to: email,
        subject: `Order Received - Pending Verification (#${orderNumber})`,
        html: wrapHtml(content),
        attachments: attachments.length > 0 ? attachments : undefined
      });
    } catch (e) {
      console.error('Failed to send pending email', e);
    }
  }

  static async sendPaymentVerifiedEmail(email: string, name: string, orderNumber: string, hasMock: boolean) {
    try {
      let mockContent = hasMock ? `
        <div class="box" style="border-left: 4px solid #cda852; background: #fffbeb;">
          <h3 style="margin-top:0; color:#b45309;">Mock Portal Provisioned</h3>
          <p style="margin-bottom:0;">Your Mock Portal account is ready! Log in at the mock portal using this email (<strong>${email}</strong>) to access the premium test series.</p>
        </div>
      ` : '';

      let actionButton = hasMock ? `
        <div style="text-align: center; margin-top: 32px;">
          <a href="https://mock.aceiiit.in" class="btn">Go to Mock Portal &rarr;</a>
        </div>
      ` : '';

      const content = `
        <h2>Access Granted! 🎉</h2>
        <p>Hi ${name},</p>
        <p>Great news! We have successfully verified your payment for Order <strong>#${orderNumber}</strong>.</p>
        
        ${mockContent}

        <p>You can now jump right into your preparation!</p>
        
        ${actionButton}
      `;

      await resend.emails.send({
        from: FROM_SUPPORT,
        to: email,
        subject: `Payment Verified! Your Access is Granted 🚀`,
        html: wrapHtml(content)
      });
    } catch (e) {
      console.error('Failed to send verified email', e);
    }
  }

  static async sendPaymentRejectedEmail(email: string, name: string, orderNumber: string, reason: string) {
    try {
      const content = `
        <h2>Payment Action Required ⚠️</h2>
        <p>Hi ${name},</p>
        <p>There was an issue verifying your payment for Order <strong>#${orderNumber}</strong>.</p>
        
        <div class="box" style="border-left: 4px solid #ef4444; background: #fef2f2;">
          <h3 style="margin-top:0; color:#b91c1c;">Rejection Reason</h3>
          <p style="margin-bottom:0; color:#991b1b;">${reason}</p>
        </div>

        <p>If you believe this is a mistake or need help resolving this issue, please reply directly to this email and our support team will assist you.</p>
        
        <div style="text-align: center; margin-top: 32px;">
          <a href="https://aceiiit.in" class="btn" style="background-color: #ef4444; color: white;">Contact Support &rarr;</a>
        </div>
      `;

      await resend.emails.send({
        from: FROM_SUPPORT,
        to: email,
        subject: `Action Required: Payment Rejected (#${orderNumber})`,
        html: wrapHtml(content)
      });
    } catch (e) {
      console.error('Failed to send rejected email', e);
    }
  }

  static async sendOtpEmail(email: string, code: string) {
    try {
      const content = `
        <h2>Checkout Verification</h2>
        <p>Your one-time verification code is:</p>
        
        <div style="text-align: center; margin: 32px 0;">
          <span style="display: inline-block; background: #f8fafc; border: 2px dashed #cbd5e1; border-radius: 8px; padding: 16px 32px; font-size: 32px; font-weight: 800; letter-spacing: 4px; color: #0f172a;">${code}</span>
        </div>

        <p style="color: #64748b; font-size: 14px; text-align: center;">This code will expire in 10 minutes. If you did not request this, you can safely ignore this email.</p>
      `;

      await resend.emails.send({
        from: FROM_OTP,
        to: email,
        subject: `Your AceIIIT Verification Code: ${code}`,
        html: wrapHtml(content)
      });
    } catch (e) {
      console.error('Failed to send OTP email', e);
    }
  }

  /**
   * Security alert to the admins (new admin sign-in, payment UPI ID changed). If an
   * alert arrives that no admin expected, the admin account may be compromised.
   */
  static async sendAdminSecurityAlert(emails: string[], subject: string, rows: [string, string][]) {
    if (emails.length === 0) return;
    const esc = (v: string) =>
      String(v).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] as string);
    try {
      const content = `
        <h2>${esc(subject)}</h2>
        <div class="box">
          ${rows.map(([label, value]) => `<div class="row"><span class="label">${esc(label)}</span> <span class="value">${esc(value)}</span></div>`).join('')}
        </div>
        <p>If this was not you, reset the admin password now with <code>npm run admin:create</code> (this signs out every admin session) and rotate <code>ADMIN_TOTP_SECRET</code>.</p>
      `;
      await resend.emails.send({
        from: FROM_SUPPORT,
        to: emails,
        subject: `[AceIIIT security] ${subject}`,
        html: wrapHtml(content)
      });
    } catch (e) {
      console.error('Failed to send admin security alert', e);
    }
  }

  /**
   * One personal follow-up to a lead (admin Leads tab). Sent from support with replies
   * going to support. Unlike the notices above this throws on failure, so the caller can
   * release the one-follow-up claim, and returns Resend's message id.
   */
  static async sendLeadFollowUpEmail(email: string, subject: string, body: string): Promise<string | null> {
    const { html, text } = buildLeadFollowUpEmail(body);
    const { data, error } = await resend.emails.send({
      from: FROM_SUPPORT,
      to: email,
      replyTo: FROM_SUPPORT,
      subject,
      html,
      text,
    });
    if (error) throw new Error(error.message || 'Email provider refused the message');
    return data?.id ?? null;
  }
}
