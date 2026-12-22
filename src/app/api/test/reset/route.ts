import { NextResponse } from "next/server";
import { SubStatus } from "@prisma/client";
import { isAdminAuthenticated } from "@/lib/auth";
import { db } from "@/lib/db";
import { currentPeriodKey } from "@/lib/period";
import { testResetSchema } from "@/lib/validation";
import { acquireAllocationLock, bumpAppVersion } from "@/lib/services/allocation";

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

  const parsed = testResetSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: { code: "VALIDATION_ERROR", message: 'Confirmation {"confirm":"RESET"} required.' } },
      { status: 400 }
    );
  }

  const period = currentPeriodKey("Asia/Kolkata");

  await db.$transaction(
    async (tx) => {
      await acquireAllocationLock(tx);

      await tx.notification.deleteMany({});
      await tx.leadAssignment.deleteMany({});
      await tx.lead.deleteMany({});
      await tx.paymentEvent.deleteMany({});
      await tx.payment.deleteMany({});
      await tx.webhookRejection.deleteMany({});

      await tx.provider.updateMany({
        data: {
          usedInPeriod: 0,
          periodKey: period,
          isActive: true,
          subscription: SubStatus.INACTIVE,
        },
      });

      await tx.rotationState.updateMany({
        data: { lastPosition: -1 },
      });

      await tx.appState.upsert({
        where: { id: 1 },
        update: { failNotifications: false },
        create: { id: 1, version: 0, failNotifications: false },
      });

      await bumpAppVersion(tx);
    },
    { maxWait: 15_000, timeout: 15_000 }
  );

  return NextResponse.json({ ok: true, resetPeriod: period });
}
