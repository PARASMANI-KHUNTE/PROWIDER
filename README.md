# Prowider Mini: Lead Generation and Automatic Distribution

Customers submit service enquiries. Each enquiry is automatically assigned to exactly 3 of 8 providers using database-backed mandatory rules, persistent round-robin rotation, monthly quotas, a PostgreSQL advisory lock, an outbox notification table, SSE live dashboard updates, and HMAC-verified subscription payment webhooks.

## 1. Live URL & Test Access
- Live URL: _deploy to Vercel (`sin1`) and add URL here_
- Admin Password for `/test-tools`: set via `ADMIN_PASSWORD` environment variable.

## 2. Local Installation
```bash
npm install
cp .env.example .env
# Fill in DATABASE_URL, DIRECT_URL, WEBHOOK_SECRET, ADMIN_PASSWORD, SESSION_SECRET
npx prisma generate
npx prisma migrate deploy
npm run db:seed
npm run dev
```

Run unit tests:
```bash
npm test
```

Run concurrency tests (T1–T6):
```bash
BASE_URL=http://localhost:3000 ADMIN_PASSWORD=your-password npx tsx scripts/concurrency-test.ts
```

## 3. Database Setup & Deployment
- Create a Neon PostgreSQL database (Singapore `ap-southeast-1`).
- Use Neon's pooled URL in `DATABASE_URL` (`?sslmode=require&pgbouncer=true&connection_limit=5&pool_timeout=20`) and direct URL in `DIRECT_URL`.
- Add the `CHECK` constraint from Section 3.2 of `PROWIDER_BUILD_SPEC.md` in your initial migration:
  ```sql
  ALTER TABLE "Provider" ADD CONSTRAINT provider_quota_check
    CHECK ("usedInPeriod" >= 0 AND "usedInPeriod" <= "monthlyQuota");
  ```
- Vercel build command: `prisma generate && prisma migrate deploy && next build` (run `npm run db:seed` once manually).

## 4. API Documentation
| Method & Path | Auth | Purpose |
|---|---|---|
| `POST /api/leads` | public | Validate, save, and allocate a lead (`201`, `400`, `409`, `503`) |
| `GET /api/dashboard` | public | Return all 8 provider summaries & quota state |
| `GET /api/providers/:id/leads` | public | Paginated leads (`search`, `serviceId`, `page`, `pageSize<=50`) |
| `GET /api/stream` | public | Server-Sent Events (`open`, `change`, heartbeat) |
| `POST /api/admin/login` | public | Set signed httpOnly admin session cookie (2h) |
| `POST /api/subscribe` | admin | Create a `PENDING` payment |
| `POST /api/webhook/payment-success` | HMAC | Verify signature, idempotently apply `payment.success`/`payment.failed` |
| `POST /api/test/leads` | admin | Create one random test lead |
| `POST /api/test/payment` | admin | Run `success`, `failure`, `duplicate`, or `bad-signature` webhook scenario |
| `GET /api/test/state` | admin | Quotas, pending leads, failed notifications, payment events |
| `POST /api/test/retry-allocations` | admin | Retry `PENDING` leads oldest-first |
| `POST /api/test/retry-notifications` | admin | Retry `PENDING`, `FAILED`, and stale `SENDING` notifications |
| `POST /api/test/settings` | admin | Toggle notification failure or provider `isActive` |
| `POST /api/test/reset` | admin | Delete leads/payments/logs and zero usage/rotation (`{"confirm":"RESET"}`) |

## 5. Database Design
```mermaid
erDiagram
  Service ||--o{ ProviderService : offers
  Provider ||--o{ ProviderService : offers
  Service ||--o{ AllocationRule : rules
  Provider ||--o{ AllocationRule : rules
  Service ||--|| RotationState : rotation
  Service ||--o{ Lead : leads
  Lead ||--o{ LeadAssignment : assignments
  Provider ||--o{ LeadAssignment : assignments
  LeadAssignment ||--o| Notification : notification
  Provider ||--o{ Payment : payments
  Payment ||--o{ PaymentEvent : events
```

## 6. Lead Distribution & Concurrency
- All writers of `Provider`, `RotationState`, or `LeadAssignment` acquire a single transaction-scoped PostgreSQL advisory lock (`pg_advisory_xact_lock(727001)`).
- Each lead insert, mandatory-provider check, circular round-robin pool selection, assignment creation, notification outbox insert, quota increment, rotation advance, and `AppState.version` bump happen inside one atomic transaction.
- Notifications are dispatched *after* commit via Next.js `after()` using an atomic claim (`UPDATE ... WHERE status IN ('PENDING','FAILED') OR stale SENDING`). Delivery is **at-least-once**.

## 7. Webhook Security & Duplicate Prevention
- Signature: `HMAC_SHA256(WEBHOOK_SECRET, timestamp + "." + rawBody)` checked against the raw request body before JSON parsing.
- Constant-time comparison (`crypto.timingSafeEqual`) and 5-minute timestamp window (`x-webhook-timestamp`). Rejections are logged in `WebhookRejection`.
- `PaymentEvent.eventId` is a primary key inserted with `ON CONFLICT DO NOTHING`, and `Payment` is updated only when `status = 'PENDING'`.

## 8. Assumptions, Trade-offs & Known Limits
1. The quota period is a calendar month in `Asia/Kolkata`. A successful payment also resets usage to 0 within the current month.
2. `/api/webhook/payment-success` handles both `payment.success` and `payment.failed`, distinguished by the `type` field.
3. An inactive subscription does not block lead delivery. Only `isActive = false` and exhausted quota do.
4. The dashboard is public for testing; use fake data only.
5. Email is simulated by a mock sender with a failure switch.
6. Pending leads are retried manually from `/test-tools`.
7. Trade-off: a single global advisory lock serializes allocation cleanly without deadlocks. At higher scale, replace it with per-provider row locks acquired in ascending ID order.
