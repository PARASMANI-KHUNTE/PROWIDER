import crypto from "crypto";
import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { getEnv } from "@/lib/env";
import { testPaymentSchema } from "@/lib/validation";
import { signWebhookPayload } from "@/lib/signature";
import { createPendingPayment, processWebhookRequest } from "@/lib/services/payment";

export const maxDuration = 30;

export async function POST(req: Request) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json(
      { error: { code: "UNAUTHORIZED", message: "Admin authentication required." } },
      { status: 401 }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: { code: "INVALID_JSON", message: "Request body must be valid JSON." } },
      { status: 400 }
    );
  }

  const parsed = testPaymentSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: { code: "VALIDATION_ERROR", message: "Invalid payment test scenario." } },
      { status: 400 }
    );
  }

  const { providerId, scenario } = parsed.data;
  const payment = await createPendingPayment(providerId);
  if (!payment) {
    return NextResponse.json(
      { error: { code: "NOT_FOUND", message: "Provider not found." } },
      { status: 404 }
    );
  }

  const { WEBHOOK_SECRET } = getEnv();
  const timestamp = String(Math.floor(Date.now() / 1000));
  const eventId = `evt_${crypto.randomBytes(8).toString("hex")}`;
  const type = scenario === "failure" ? "payment.failed" : "payment.success";
  const rawBody = JSON.stringify({ eventId, paymentId: payment.id, type });

  if (scenario === "bad-signature") {
    const res = await processWebhookRequest({
      rawBody,
      timestamp,
      signature: "0".repeat(64),
    });
    return NextResponse.json({
      scenario,
      paymentId: payment.id,
      webhookStatus: res.status,
      webhookBody: res.body,
    });
  }

  const signature = signWebhookPayload(WEBHOOK_SECRET, timestamp, rawBody);
  const first = await processWebhookRequest({ rawBody, timestamp, signature });

  if (scenario === "duplicate") {
    const second = await processWebhookRequest({ rawBody, timestamp, signature });
    return NextResponse.json({
      scenario,
      paymentId: payment.id,
      eventId,
      first,
      second,
    });
  }

  return NextResponse.json({
    scenario,
    paymentId: payment.id,
    eventId,
    webhookStatus: first.status,
    webhookBody: first.body,
  });
}
