import { PayStatus, Prisma, SubStatus } from "@prisma/client";
import { db } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { currentPeriodKey } from "@/lib/period";
import { verifyWebhookSignature } from "@/lib/signature";
import { webhookBodySchema } from "@/lib/validation";
import { acquireAllocationLock, bumpAppVersion } from "@/lib/services/allocation";

export class PaymentNotFoundError extends Error {
  constructor(message = "Payment not found.") {
    super(message);
    this.name = "PaymentNotFoundError";
  }
}

export async function createPendingPayment(providerId: number) {
  const provider = await db.provider.findUnique({ where: { id: providerId } });
  if (!provider) {
    return null;
  }
  const payment = await db.payment.create({
    data: {
      providerId,
      status: PayStatus.PENDING,
    },
  });
  return payment;
}

export async function processWebhookRequest(params: {
  rawBody: string;
  timestamp: string | null;
  signature: string | null;
}): Promise<{ status: number; body: Record<string, unknown> }> {
  const { WEBHOOK_SECRET } = getEnv();

  const check = verifyWebhookSignature({
    secret: WEBHOOK_SECRET,
    timestamp: params.timestamp,
    signature: params.signature,
    rawBody: params.rawBody,
  });

  if (!check.ok) {
    await db.webhookRejection.create({
      data: { reason: check.reason ?? "Unauthorized webhook" },
    });
    return {
      status: 401,
      body: {
        error: {
          code: "INVALID_SIGNATURE",
          message: check.reason ?? "Invalid webhook signature.",
        },
      },
    };
  }

  let json: unknown;
  try {
    json = JSON.parse(params.rawBody);
  } catch {
    return {
      status: 400,
      body: { error: { code: "INVALID_JSON", message: "Webhook body must be valid JSON." } },
    };
  }

  const parsed = webhookBodySchema.safeParse(json);
  if (!parsed.success) {
    return {
      status: 400,
      body: {
        error: {
          code: "VALIDATION_ERROR",
          message: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
        },
      },
    };
  }

  const { eventId, paymentId, type } = parsed.data;
  const period = currentPeriodKey("Asia/Kolkata");

  try {
    const result = await db.$transaction(
      async (tx) => {
        await acquireAllocationLock(tx);

        const payment = await tx.payment.findUnique({ where: { id: paymentId } });
        if (!payment) {
          throw new PaymentNotFoundError();
        }

        const inserted = await tx.$executeRaw`
          INSERT INTO "PaymentEvent" ("eventId", "paymentId", "type", "outcome", "payload", "receivedAt")
          VALUES (${eventId}, ${paymentId}, ${type}, 'PENDING', ${JSON.stringify(parsed.data)}::jsonb, NOW())
          ON CONFLICT ("eventId") DO NOTHING
        `;

        if (inserted === 0) {
          return { duplicate: true, outcome: "DUPLICATE" };
        }

        const targetStatus =
          type === "payment.success" ? PayStatus.SUCCEEDED : PayStatus.FAILED;

        const updated = await tx.payment.updateMany({
          where: { id: paymentId, status: PayStatus.PENDING },
          data: { status: targetStatus },
        });

        if (updated.count === 0) {
          await tx.paymentEvent.update({
            where: { eventId },
            data: { outcome: "IGNORED" },
          });
          return { duplicate: false, outcome: "IGNORED" };
        }

        if (type === "payment.success") {
          await tx.provider.update({
            where: { id: payment.providerId },
            data: {
              subscription: SubStatus.ACTIVE,
              usedInPeriod: 0,
              periodKey: period,
            },
          });
        }

        await tx.paymentEvent.update({
          where: { eventId },
          data: { outcome: "APPLIED" },
        });

        await bumpAppVersion(tx);

        return {
          duplicate: false,
          outcome: "APPLIED",
          paymentStatus: targetStatus,
          providerId: payment.providerId,
        };
      },
      { maxWait: 15_000, timeout: 15_000 }
    );

    return { status: 200, body: result };
  } catch (err) {
    if (err instanceof PaymentNotFoundError) {
      return {
        status: 404,
        body: { error: { code: "NOT_FOUND", message: err.message } },
      };
    }
    if (err instanceof Prisma.PrismaClientKnownRequestError) {
      console.error("Webhook Prisma error:", err.code, err.message);
    } else {
      console.error("Webhook error:", err);
    }
    return {
      status: 500,
      body: { error: { code: "INTERNAL_ERROR", message: "Webhook processing failed." } },
    };
  }
}
