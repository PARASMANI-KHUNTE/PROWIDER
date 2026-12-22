import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { subscribeSchema } from "@/lib/validation";
import { createPendingPayment } from "@/lib/services/payment";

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

  const parsed = subscribeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: { code: "VALIDATION_ERROR", message: "providerId must be between 1 and 8." } },
      { status: 400 }
    );
  }

  const payment = await createPendingPayment(parsed.data.providerId);
  if (!payment) {
    return NextResponse.json(
      { error: { code: "NOT_FOUND", message: "Provider not found." } },
      { status: 404 }
    );
  }

  return NextResponse.json(
    {
      paymentId: payment.id,
      providerId: payment.providerId,
      status: payment.status,
    },
    { status: 201 }
  );
}
