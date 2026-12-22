import crypto from "crypto";

export const WEBHOOK_MAX_AGE_SECONDS = 300; // 5 minutes

export function signWebhookPayload(
  secret: string,
  timestamp: string,
  rawBody: string
): string {
  return crypto
    .createHmac("sha256", secret)
    .update(`${timestamp}.${rawBody}`)
    .digest("hex");
}

export function verifyWebhookSignature(params: {
  secret: string;
  timestamp: string | null;
  signature: string | null;
  rawBody: string;
  nowSeconds?: number;
}): { ok: boolean; reason?: string } {
  const { secret, timestamp, signature, rawBody } = params;
  if (!timestamp || !signature) {
    return { ok: false, reason: "Missing webhook timestamp or signature header" };
  }

  const tsNum = Number(timestamp);
  if (!Number.isFinite(tsNum) || !/^\d+$/.test(timestamp)) {
    return { ok: false, reason: "Invalid webhook timestamp format" };
  }

  const now = params.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (Math.abs(now - tsNum) > WEBHOOK_MAX_AGE_SECONDS) {
    return { ok: false, reason: "Webhook timestamp expired or too far in future" };
  }

  const expected = signWebhookPayload(secret, timestamp, rawBody);
  const sigBuf = Buffer.from(signature, "utf8");
  const expBuf = Buffer.from(expected, "utf8");

  if (sigBuf.length !== expBuf.length) {
    return { ok: false, reason: "Signature length mismatch" };
  }

  if (!crypto.timingSafeEqual(sigBuf, expBuf)) {
    return { ok: false, reason: "Invalid webhook signature" };
  }

  return { ok: true };
}
