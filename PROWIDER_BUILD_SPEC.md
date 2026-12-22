# Prowider Mini: Lead Generation and Automatic Distribution
## Build Specification (SRS + HLD + LLD + Phase Plan)

---

## 0. Instructions to the coding agent

Read this whole file before writing code. It is the source of truth. If it conflicts with the assignment PDF, the PDF wins and you must report the conflict.

**Rules**
1. Build in the phase order of section 5. Do not start a phase until the previous phase's exit gate passes.
2. After each phase: run the verification, show the real command output, commit (`feat(phase-N): ...`), then report in 5 lines or fewer.
3. Never claim something works without having run it. If you cannot run it, say so.
4. Never weaken a test, constraint or business rule to make something pass.
5. No in-memory storage, JSON-file storage or SQLite for application data. No process-level variables for rotation, locks, quotas or idempotency.
6. No extra features. Plain, clean UI. Backend correctness comes first.
7. No secrets in code or git. Provide `.env.example`.
8. TypeScript strict mode. Validate every API input with Zod. Business logic lives in `src/lib/services`, never in route handlers or components.
9. When you need something only the human can do (create a database, set env vars, deploy), stop and give exact steps.

---

## 1. SRS

### 1.1 Purpose
Customers submit service enquiries. Each enquiry is automatically assigned to exactly three of eight providers under fixed rules, safely under concurrent load, with live dashboard updates and simulated subscription payments.

### 1.2 Seed data

Services: 1, 2, 3. Providers: 1 to 8, monthly quota 10 each.

| Providers | Services offered |
|---|---|
| 1, 2, 3, 4 | 1, 3 |
| 5, 6, 7, 8 | 2, 3 |

| Service | Mandatory | Fair-rotation pool | Picks from pool |
|---|---|---|---|
| 1 | P1 | P2, P3, P4 | 2 |
| 2 | P5 | P6, P7, P8 | 2 |
| 3 | P1, P4 | P2, P3, P5, P6, P7, P8 | 1 |

### 1.3 Functional requirements

| ID | Requirement |
|---|---|
| FR-01 | `/request-service`: public form with name, mobile, city, service type, description |
| FR-02 | Server-side validation; a valid lead is saved and distribution starts automatically |
| FR-03 | Same mobile + same service is rejected, enforced by a database unique constraint |
| FR-04 | Same mobile + different service is allowed |
| FR-05 | Each allocated lead has exactly 3 distinct providers |
| FR-06 | Mandatory providers per the table above |
| FR-07 | Remaining providers chosen by persistent round-robin |
| FR-08 | No provider exceeds 10 leads per quota period |
| FR-09 | Inactive providers receive no new leads |
| FR-10 | If rules cannot be met, save the lead as `PENDING` with a reason; assign nobody |
| FR-11 | Allocation rules and rotation position persist in the database |
| FR-12 | `/dashboard`: all 8 providers with name, services, quota, total received, remaining, lead list |
| FR-13 | Each lead shows name, mobile, city, service, description, date received |
| FR-14 | Search, service filter, pagination |
| FR-15 | Dashboard updates without refresh, including counts and remaining quota |
| FR-16 | `POST /api/subscribe` creates a `PENDING` payment |
| FR-17 | `POST /api/webhook/payment-success` verifies an HMAC signature, then activates the subscription and resets quota |
| FR-18 | Each payment event is processed once; failures handled; event history kept |
| FR-19 | Notification failure never loses a lead or assignment; it is recorded and retryable |
| FR-20 | Retry never duplicates assignments |
| FR-21 | Protected `/test-tools`: 1 / 10 / 20 test leads, payment success / failure / duplicate / bad signature, quotas, pending leads, retry, clear results |

### 1.4 Non-functional requirements
- **Consistency:** no partial allocations, under any level of concurrency.
- **Durability:** all state survives restart and redeploy.
- **Security:** server-only secrets, constant-time signature comparison, protected test tools.
- **Performance:** 20 simultaneous submissions all succeed with no 5xx.

### 1.5 Assumptions (copy into README)
1. The quota period is a calendar month in `Asia/Kolkata`. A successful payment also resets usage to 0 within the current month, as the assignment requires. So "max 10 per month" means max 10 per quota period.
2. `/api/webhook/payment-success` handles both `payment.success` and `payment.failed`, distinguished by the `type` field.
3. An inactive subscription does not block lead delivery. Only `isActive = false` and exhausted quota do.
4. The dashboard is public because the assignment asks for a common testing dashboard. Use fake data only. A real product needs provider authentication.
5. Email is simulated by a mock sender with a failure switch.
6. Pending leads are retried manually from `/test-tools`.

---

## 2. HLD

### 2.1 Stack
- Next.js (App Router, current stable) with TypeScript; route handlers as the backend
- PostgreSQL on Neon
- Prisma **6.x** (pin it; do not upgrade to 7 during this build)
- Zod, Tailwind CSS, Vitest
- Deployment: Vercel. Put the function region next to the database region (Singapore, `sin1`)

### 2.2 Architecture

```mermaid
flowchart LR
  C[/request-service/] --> API
  D[/dashboard/] --> API
  T[/test-tools/] --> API
  API[Route handlers] --> S[Service layer]
  S --> DB[(PostgreSQL)]
  S --> N[Notification outbox + mock mailer]
  DB -->|version check| SSE[/api/stream SSE/]
  SSE --> D
```

### 2.3 Key decisions

| Concern | Decision | Why |
|---|---|---|
| Concurrency | One transaction-scoped advisory lock around every change to quota, rotation or assignments | Services share providers. One lock removes deadlocks and races, and is fast enough at this scale |
| Safety net | `UNIQUE` and `CHECK` constraints | The database rejects bad data even if code has a bug |
| Atomicity | Lead insert, assignments, quota, rotation, outbox rows in one transaction | No half-allocated leads |
| Notifications | Outbox table, sent after commit | An email failure cannot roll back a lead |
| Real time | SSE stream that checks a `version` number in the database every 2 s | Works across serverless instances. An in-memory event emitter would not |
| Webhook idempotency | Unique `eventId` plus a payment status guard | Duplicates and replays cannot reset quota twice |

Trade-off to document: the global lock serialises allocation. At higher scale, replace it with per-provider row locks taken in ID order.

### 2.4 Lead flow
1. Validate and normalise input.
2. Begin transaction, take the lock.
3. Insert lead (duplicate raises a unique violation, return 409).
4. Select providers. If impossible, mark `PENDING` with a reason and commit.
5. Otherwise insert 3 assignments, increment usage, advance rotation, create 3 notification rows.
6. Bump `version`, commit.
7. After the response, send notifications.

---

## 3. LLD

### 3.1 Structure
```
prisma/            schema.prisma, migrations/, seed.ts
src/app/           request-service/, dashboard/, test-tools/
src/app/api/       leads/, dashboard/, providers/[id]/leads/, stream/,
                   subscribe/, webhook/payment-success/, admin/login/, test/*
src/lib/           db.ts, env.ts, auth.ts, signature.ts, validation.ts, period.ts
src/lib/services/  lead.ts, allocation.ts, notification.ts, payment.ts
src/components/
scripts/           concurrency-test.ts
tests/
```

### 3.2 Schema

```prisma
enum LeadStatus   { PENDING ALLOCATED }
enum RuleType     { MANDATORY POOL }
enum NotifStatus  { PENDING SENDING SENT FAILED }
enum PayStatus    { PENDING SUCCEEDED FAILED }
enum SubStatus    { INACTIVE ACTIVE }

model Service {
  id    Int    @id
  name  String
  offers ProviderService[]
  rules  AllocationRule[]
  leads  Lead[]
  rotation RotationState?
}

model Provider {
  id           Int       @id
  name         String
  monthlyQuota Int       @default(10)
  usedInPeriod Int       @default(0)
  periodKey    String                 // "2026-12"
  isActive     Boolean   @default(true)
  subscription SubStatus @default(INACTIVE)
  offers       ProviderService[]
  rules        AllocationRule[]
  assignments  LeadAssignment[]
  payments     Payment[]
}

model ProviderService {
  providerId Int
  serviceId  Int
  provider   Provider @relation(fields: [providerId], references: [id])
  service    Service  @relation(fields: [serviceId], references: [id])
  @@id([providerId, serviceId])
}

model AllocationRule {
  serviceId  Int
  providerId Int
  type       RuleType
  position   Int
  service    Service  @relation(fields: [serviceId], references: [id])
  provider   Provider @relation(fields: [providerId], references: [id])
  @@id([serviceId, providerId])
}

model RotationState {
  serviceId    Int     @id
  lastPosition Int     @default(-1)
  service      Service @relation(fields: [serviceId], references: [id])
}

model Lead {
  id            String     @id @default(cuid())
  name          String
  phone         String
  city          String
  serviceId     Int
  description   String
  status        LeadStatus @default(PENDING)
  pendingReason String?
  createdAt     DateTime   @default(now())
  service       Service    @relation(fields: [serviceId], references: [id])
  assignments   LeadAssignment[]
  @@unique([phone, serviceId])
  @@index([status, createdAt])
}

model LeadAssignment {
  id           String   @id @default(cuid())
  leadId       String
  providerId   Int
  assignedAt   DateTime @default(now())
  lead         Lead     @relation(fields: [leadId], references: [id])
  provider     Provider @relation(fields: [providerId], references: [id])
  notification Notification?
  @@unique([leadId, providerId])
  @@index([providerId, assignedAt])
}

model Notification {
  id           String         @id @default(cuid())
  assignmentId String         @unique
  status       NotifStatus    @default(PENDING)
  attempts     Int            @default(0)
  lastError    String?
  updatedAt    DateTime       @updatedAt
  assignment   LeadAssignment @relation(fields: [assignmentId], references: [id])
}

model Payment {
  id         String    @id @default(cuid())
  providerId Int
  status     PayStatus @default(PENDING)
  createdAt  DateTime  @default(now())
  updatedAt  DateTime  @updatedAt
  provider   Provider  @relation(fields: [providerId], references: [id])
  events     PaymentEvent[]
}

model PaymentEvent {
  eventId    String   @id
  paymentId  String
  type       String
  outcome    String              // APPLIED | IGNORED
  payload    Json
  receivedAt DateTime @default(now())
  payment    Payment  @relation(fields: [paymentId], references: [id])
}

model WebhookRejection {
  id         String   @id @default(cuid())
  reason     String
  receivedAt DateTime @default(now())
}

model AppState {
  id                Int     @id @default(1)
  version           Int     @default(0)
  failNotifications Boolean @default(false)
}
```

Add to the first migration by hand (Prisma does not express CHECK):
```sql
ALTER TABLE "Provider" ADD CONSTRAINT provider_quota_check
  CHECK ("usedInPeriod" >= 0 AND "usedInPeriod" <= "monthlyQuota");
```

The seed must be idempotent (upsert) and must not reset usage, rotation or leads when re-run.

### 3.3 Allocation algorithm

```
createLead(input):
  tx(maxWait=15s, timeout=15s):
    SELECT pg_advisory_xact_lock(727001)      -- use $executeRaw
    lead = insert Lead(status=PENDING)        -- unique violation -> 409
    allocate(tx, lead)
    version += 1
  after response: dispatchNotifications(lead.id)

allocate(tx, lead):                           -- caller must hold the lock
  if lead.status != PENDING: return
  period = currentPeriodKey('Asia/Kolkata')
  effectiveUsed(p) = p.periodKey == period ? p.usedInPeriod : 0
  eligible(p) = p.isActive AND effectiveUsed(p) < p.monthlyQuota

  mandatory = MANDATORY rules of lead.serviceId
  if any mandatory not eligible:
     set PENDING, reason = "Provider N inactive" | "Provider N quota exhausted"
     return

  needed = 3 - count(mandatory)
  pool = POOL rules ordered by position
  walk pool circularly once, starting after rotation.lastPosition;
  take eligible providers until `needed` are chosen

  if chosen < needed:
     set PENDING, reason = "Not enough eligible pool providers"
     return                                    -- rotation is NOT advanced

  for p in mandatory + chosen:
     insert LeadAssignment
     insert Notification(PENDING)
     set p.usedInPeriod = effectiveUsed(p) + 1, p.periodKey = period
  rotation.lastPosition = position of last chosen
  lead.status = ALLOCATED, pendingReason = null
```

Retry of pending leads: for each `PENDING` lead, oldest first, open a separate transaction, take the lock, re-read the lead, call `allocate`, bump `version` if it was allocated.

Every writer of `Provider`, `RotationState` or `LeadAssignment` (lead creation, retry, webhook, provider toggle, reset) must take the same lock first.

Database connections: use Neon's pooled URL in `DATABASE_URL` (`pgbouncer=true&connection_limit=5&pool_timeout=20`) and the direct URL in `DIRECT_URL` for migrations. Set `maxDuration = 30` on the write routes. Catch Prisma `P2002` for duplicates and return 503 with a retry message for transaction timeouts.

### 3.4 Validation
| Field | Rule |
|---|---|
| name | trimmed, 2 to 80 chars |
| phone | strip spaces and dashes, strip `+91` or leading `0`, must match `^[6-9]\d{9}$` |
| city | trimmed, 2 to 60 chars |
| serviceId | 1, 2 or 3 |
| description | trimmed, 10 to 1000 chars |

### 3.5 API

| Method and path | Auth | Behaviour | Status codes |
|---|---|---|---|
| POST `/api/leads` | public | Create and allocate | 201, 400, 409, 503 |
| GET `/api/dashboard` | public | 8 provider summaries | 200 |
| GET `/api/providers/:id/leads?search&serviceId&page&pageSize` | public | Paginated leads; search name, phone, city; pageSize max 50 | 200, 400, 404 |
| GET `/api/stream` | public | SSE `change` events | 200 |
| POST `/api/subscribe` `{providerId}` | admin | Pending payment, returns `paymentId` | 201, 400, 401, 404 |
| POST `/api/webhook/payment-success` | HMAC | See 3.6 | 200, 400, 401, 404 |
| POST `/api/admin/login` `{password}` | public | Sets signed httpOnly, secure, sameSite cookie (2 h) | 200, 401 |
| POST `/api/test/leads` `{}` | admin | One random lead | 201 |
| POST `/api/test/payment` `{providerId, scenario}` | admin | `success`, `failure`, `duplicate`, `bad-signature` | 200 |
| GET `/api/test/state` | admin | Quotas, pending leads, failed notifications, payment events | 200 |
| POST `/api/test/retry-allocations` | admin | Retry pending leads | 200 |
| POST `/api/test/retry-notifications` | admin | Retry unsent notifications | 200 |
| POST `/api/test/settings` | admin | Toggle notification failure; toggle provider active | 200 |
| POST `/api/test/reset` `{confirm:"RESET"}` | admin | Delete leads, payments, logs; zero usage and rotation; keep services, providers, rules | 200 |

For the 10 and 20 lead buttons, the browser fires N requests to `POST /api/leads` with `Promise.all`, using random unique phone numbers. This tests real concurrency. Show a table: allocated, pending, failed, and providers per lead.

Error shape: `{ "error": { "code": "DUPLICATE_LEAD", "message": "..." } }`. Never leak stack traces.

### 3.6 Webhook
Headers: `x-webhook-timestamp` (unix seconds), `x-webhook-signature` (hex).
Signature: `HMAC_SHA256(WEBHOOK_SECRET, timestamp + "." + rawBody)`.
Body: `{ "eventId", "paymentId", "type": "payment.success" | "payment.failed" }`

```
raw = await req.text()                        -- verify BEFORE JSON parsing
reject 401 (and log WebhookRejection) if header missing, timestamp older than 5 min,
  length differs, or timingSafeEqual fails
parse + validate (400)
tx:
  take the allocation lock
  payment must exist (404)
  insert PaymentEvent ON CONFLICT DO NOTHING
  if nothing inserted: return 200 {duplicate:true}, change nothing
  updated = update Payment SET status WHERE id AND status = 'PENDING'
  if updated == 0: event.outcome = IGNORED, return 200
  on success: provider.subscription = ACTIVE, usedInPeriod = 0, periodKey = current
  on failure: change nothing on the provider
  event.outcome = APPLIED; version += 1
```
The browser never signs anything. `/api/test/payment` signs on the server and calls the same handler function as the real route.

### 3.7 Notifications
- Claim a row atomically: `UPDATE ... SET status='SENDING', attempts=attempts+1 WHERE id=? AND (status IN ('PENDING','FAILED') OR (status='SENDING' AND updatedAt < now() - interval '1 minute')) RETURNING *`. Send only if a row is returned.
- Mock sender throws when `failNotifications` is true. Record `SENT`, or `FAILED` with `lastError`.
- Dispatch with Next's `after()`. Retry covers `FAILED`, `PENDING` and stale `SENDING`.
- Delivery is at-least-once. State this in the README.

### 3.8 Real time
- `/api/stream`: `dynamic = 'force-dynamic'`, `maxDuration = 60`. Poll `AppState.version` every 2 s, emit `change` when it differs, send a heartbeat comment every 15 s, close at about 55 s. Stop on `request.signal` abort.
- Client: `EventSource` reconnects by itself. Refetch summaries and visible lead lists on `change` and on every `open`.
- Keep search, filter and page state during refetch.

### 3.9 UI
- `/request-service`: labelled fields, inline errors, submit disabled while sending, clear success, duplicate and pending messages.
- `/dashboard`: global search and service filter; 8 provider cards with quota bar, total received (all time), remaining, paginated lead list; connection indicator.
- `/test-tools`: password gate, grouped buttons, result log with status code and response for every action.

### 3.10 Environment
```
DATABASE_URL=
DIRECT_URL=
WEBHOOK_SECRET=        # 32+ random bytes
ADMIN_PASSWORD=
SESSION_SECRET=        # 32+ random bytes
```
Validate at startup in `env.ts`.

---

## 4. Verification

### 4.1 Database invariants
Run after every load test. **All queries must return zero rows.**

```sql
-- allocated leads without exactly 3 providers, or pending leads with any
SELECT l.id, l.status, COUNT(a.id) FROM "Lead" l
LEFT JOIN "LeadAssignment" a ON a."leadId" = l.id
GROUP BY l.id HAVING (l.status='ALLOCATED' AND COUNT(a.id)<>3)
                  OR (l.status='PENDING' AND COUNT(a.id)<>0);

-- duplicates
SELECT phone, "serviceId" FROM "Lead" GROUP BY 1,2 HAVING COUNT(*)>1;
SELECT "leadId","providerId" FROM "LeadAssignment" GROUP BY 1,2 HAVING COUNT(*)>1;

-- quota
SELECT id FROM "Provider" WHERE "usedInPeriod" > "monthlyQuota";

-- mandatory rule broken
SELECT l.id, r."providerId" FROM "Lead" l
JOIN "AllocationRule" r ON r."serviceId"=l."serviceId" AND r.type='MANDATORY'
LEFT JOIN "LeadAssignment" a ON a."leadId"=l.id AND a."providerId"=r."providerId"
WHERE l.status='ALLOCATED' AND a.id IS NULL;

-- provider outside the rules
SELECT a.id FROM "LeadAssignment" a JOIN "Lead" l ON l.id=a."leadId"
LEFT JOIN "AllocationRule" r ON r."serviceId"=l."serviceId" AND r."providerId"=a."providerId"
WHERE r."providerId" IS NULL;
```

### 4.2 Exact scenarios (reset before each)

| ID | Action | Expected |
|---|---|---|
| T1 | 12 Service 1 leads at once | 10 allocated, 2 pending; P1=10; P2,P3,P4 = 7,7,6 |
| T2 | 12 Service 2 leads at once | 10 allocated, 2 pending; P5=10; P6,P7,P8 = 7,7,6 |
| T3 | 12 Service 3 leads at once | 10 allocated, 2 pending; P1=P4=10; P2,P3,P5,P6 = 2 each; P7,P8 = 1 each |
| T4 | 20 mixed leads at once | 20 x 201, no 5xx, invariants hold |
| T5 | Same phone + service, 10 parallel requests | exactly one 201, nine 409 |
| T6 | Same phone, services 1, 2, 3 | three 201 |
| T7 | Deactivate P1, submit Service 1 | pending with reason; no usage or rotation change |
| T8 | Exhaust P1, pay for P1, retry pending | P1 resets to 0, then pending leads allocate |
| T9 | Send one success webhook, create leads, resend the same event | duplicate reported; usage not reset |
| T10 | Bad signature; old timestamp | 401; no state change |
| T11 | Failed payment | payment FAILED; quota unchanged |
| T12 | Enable notification failure, submit, disable, retry twice | lead and 3 assignments exist throughout; notifications end SENT; no new assignments |
| T13 | Restart or redeploy | data and rotation unchanged |
| T14 | Dashboard open in one tab, submit in another | updates within about 3 s without refresh; counts change; still works after 2 minutes |
| T15 | Call `/api/test/*` and `/api/subscribe` without login | 401 |

`scripts/concurrency-test.ts` takes `BASE_URL` and `ADMIN_PASSWORD`, runs T1 to T6, prints PASS or FAIL per test, and exits non-zero on failure.

---

## 5. Phase plan (about 7.5 hours)

| Phase | Time | Work | Exit gate |
|---|---|---|---|
| 0 Setup | 30 min | Scaffold, Prisma, env validation, git, Neon database, **deploy the skeleton to Vercel** | Live URL reads from the database |
| 1 Data | 45 min | Schema, migration, CHECK constraint, seed | Seed run twice gives same rows; rules queryable |
| 2 Core | 2 h | Validation, allocation, `POST /api/leads`, retry, tests | T1 to T7 pass locally, invariants clean |
| 3 UI | 1 h 15 | Form, dashboard APIs and page, search, filter, pagination | FR-01 to FR-14 pass manually |
| 4 Real time | 30 min | SSE and client refetch | T14 passes |
| 5 Payments | 1 h | Subscribe, webhook, signature, auth | T8 to T11, T15 pass |
| 6 Recovery and tools | 45 min | Outbox, retry, test tools | T12 and every FR-21 button work |
| 7 Ship | 45 min | Production deploy, run script against live URL, README | All of section 4 passes **on the live site** |

If short on time, cut styling and extra unit tests. Never cut constraints, transactions, webhook checks, deployment or the README.

**Human tasks:** create the Neon project, create the GitHub repo, set Vercel env vars, send the evaluator the URL and admin password.

Production build command: `prisma generate && prisma migrate deploy && next build`. Run the seed once by hand.

---

## 6. Deliverables and definition of done

README must contain:
1. Live URL and how to get test access
2. Local installation
3. Database setup and deployment
4. API documentation
5. Database design with an ER diagram
6. Lead distribution and concurrency explanation
7. Webhook security and duplicate prevention
8. Assumptions (1.5), trade-offs and known limits

Done means:
- [ ] All FRs met
- [ ] T1 to T15 pass on the live deployment
- [ ] Invariant queries return zero rows
- [ ] No secrets in git history
- [ ] Demo data reset before submission
- [ ] Repo and live URL open in a private browser window
