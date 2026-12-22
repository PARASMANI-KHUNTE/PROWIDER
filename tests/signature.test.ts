import { describe, it, expect } from "vitest";
import { signWebhookPayload, verifyWebhookSignature } from "@/lib/signature";

describe("webhook signature verification", () => {
  const secret = "test-secret-key-at-least-32-chars-long";
  const now = 1700000000;
  const rawBody = JSON.stringify({
    eventId: "evt_1",
    paymentId: "pay_1",
    type: "payment.success",
  });

  it("accepts a valid recent signature", () => {
    const timestamp = String(now);
    const signature = signWebhookPayload(secret, timestamp, rawBody);
    const res = verifyWebhookSignature({
      secret,
      timestamp,
      signature,
      rawBody,
      nowSeconds: now + 30,
    });
    expect(res.ok).toBe(true);
  });

  it("rejects an expired timestamp", () => {
    const timestamp = String(now - 301);
    const signature = signWebhookPayload(secret, timestamp, rawBody);
    const res = verifyWebhookSignature({
      secret,
      timestamp,
      signature,
      rawBody,
      nowSeconds: now,
    });
    expect(res.ok).toBe(false);
  });

  it("rejects a bad signature", () => {
    const timestamp = String(now);
    const res = verifyWebhookSignature({
      secret,
      timestamp,
      signature: "0".repeat(64),
      rawBody,
      nowSeconds: now,
    });
    expect(res.ok).toBe(false);
  });
});
