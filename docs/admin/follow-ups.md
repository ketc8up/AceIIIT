# Users tab: purchase status and follow-ups

The admin Users tab shows every account with a computed purchase status. People who
verified their email at checkout but never paid can get one personal follow-up from an
admin. Nothing is sent automatically: every email or WhatsApp message is one admin's click.

Code: `api/src/followups/` (API and rules), `js/admin-users-followup.js` (Users tab),
`EmailService.sendLeadFollowUpEmail` in `api/src/services/email.service.ts`.
Tests: `api/tests/admin-users-followup.test.ts`.

## Status per user

Checkout creates a `User` (role STUDENT) as soon as the person verifies their email
(`/api/auth/send-otp`, then `/api/auth/guest`), before they pay.

| Status | Rule | Follow-up |
| --- | --- | --- |
| Paid | a PAID order or an ACTIVE entitlement | never |
| Payment check pending | a Payment is PENDING_VERIFICATION (UPI proof sent) | never: they may have paid. Verify the payment instead |
| Started checkout | not paid, has a PENDING or CANCELLED order | allowed once |
| Verified, no order | not paid, no order at all | allowed once |
| Followed up | a `LeadFollowUp` record exists | no more; Undo for a mistaken WhatsApp or "contacted" record |

"Not paid" rows show the follow-up buttons only once the person's latest activity (the
user row, an order or a payment they made) is at least one hour old. Before that the row
shows "Too recent": they may still be paying. Admin and deleted accounts never get
follow-up buttons.

Filters: All, Paid, Not paid (to follow up), Contacted, Deleted, Admins, Students.
Export CSV downloads the current filter (formula-looking cells are prefixed with `'`).

## The one-follow-up rule

- Each person gets at most one follow-up, by any channel. `LeadFollowUp.userId` is unique
  and the server answers 409 to a second attempt, and to anyone who is paid, has a payment
  pending verification, or was active in the last hour.
- **Email**: a short personal message from the AceIIIT team, prefilled and editable, with
  a link back to checkout (`/checkout?courses=...` when the order shows what they picked,
  otherwise `/checkout`). Sent from `EMAIL_FROM_SUPPORT` with reply-to support. The text
  is escaped into HTML (no HTML from the admin), there are no images or tracking pixels,
  and the server always adds the footer: "You started checkout at aceiiit.in. We will
  not email you about it again." An email cannot be undone.
- **WhatsApp**: opens `wa.me` with a prefilled message in a new tab and records the
  follow-up. Only Indian mobile numbers (10 digits, or 91 plus 10 digits) are accepted.
- **Mark contacted**: for a call or other contact outside the panel, with an optional note.
- **Undo** removes a WhatsApp or "contacted" record made by mistake.

Every action is in the audit log: `LEAD_EMAIL_SENT`, `LEAD_WHATSAPP`, `LEAD_MARKED`,
`LEAD_UNDO`.

## Not for marketing

This is for following up a purchase the person started themselves, once. It is not a
mailing list. Do not use these addresses or numbers for promotions, offers or
newsletters. Bulk promotional messages need opt-in consent under India's Digital
Personal Data Protection Act 2023, and this site does not collect that consent yet.
Keep Resend open and click tracking off for the sending domain.

## API (admin only, rate-limited 120 requests a minute per IP)

| Method and path | Body | Notes |
| --- | --- | --- |
| `GET /api/admin/users/status?filter=` | | `all` (default), `paid`, `not_paid`, `contacted`, `deleted`, `admin`, `student`. Newest 500 rows plus a count for every filter |
| `GET /api/admin/users.csv?filter=` | | the same rows as CSV |
| `POST /api/admin/users/:id/follow-up/email` | `{ subject, body }` | subject at most 120 characters (one line), body at most 2000, plain text. 201, 409, or 502 if the email provider refused (nothing recorded) |
| `POST /api/admin/users/:id/follow-up/mark` | `{ channel: "WHATSAPP" \| "OTHER", note? }` | note at most 500 characters |
| `DELETE /api/admin/users/:id/follow-up` | | 404 if none, 409 for an email |

Responses use the same safe user fields as the rest of the admin API; password hashes
are never returned.

## Production step

The change adds one table and one enum, and nothing else (no existing column changes):

```sql
CREATE TYPE "LeadChannel" AS ENUM ('EMAIL', 'WHATSAPP', 'OTHER');
CREATE TABLE "LeadFollowUp" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "channel" "LeadChannel" NOT NULL,
    "note" TEXT,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actorId" TEXT NOT NULL,
    "emailMessageId" TEXT,
    CONSTRAINT "LeadFollowUp_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "LeadFollowUp_userId_key" ON "LeadFollowUp"("userId");
ALTER TABLE "LeadFollowUp" ADD CONSTRAINT "LeadFollowUp_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
```

Apply it from `api/` just before deploying (the running code ignores a new table):

```sh
npm run db   # prisma db push
```

Check first with `npx prisma migrate diff --from-url "$DIRECT_URL" --to-schema-datamodel prisma/schema.prisma --script`:
the output must contain only the statements above. If the code is deployed before the
table exists, the Users tab shows "Could not load users"; the rest of the admin panel
keeps working.
