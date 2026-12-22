import { NextResponse } from "next/server";
import { processWebhookRequest } from "@/lib/services/payment";

export const maxDuration = 30;

export async function POST(req: Request) {
  const rawBody = await req.text();
  const timestamp = req.headers.get("x-webhook-timestamp");
  const signature = req.headers.get("x-webhook-signature");

  const result = await processWebhookRequest({ rawBody, timestamp, signature });
  return NextResponse.json(result.body, { status: result.status });
}
