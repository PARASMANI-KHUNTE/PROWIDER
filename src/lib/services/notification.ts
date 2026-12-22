import { NotifStatus } from "@prisma/client";
import { db } from "@/lib/db";

interface ClaimedNotification {
  id: string;
  assignmentId: string;
  attempts: number;
}

async function sendMockEmail(assignmentId: string, shouldFail: boolean): Promise<void> {
  if (shouldFail) {
    throw new Error(`Simulated email delivery failure for assignment ${assignmentId}`);
  }
}

async function processNotification(id: string): Promise<"SENT" | "FAILED" | "SKIPPED"> {
  const claimed = await db.$queryRaw<ClaimedNotification[]>`
    UPDATE "Notification"
    SET "status" = ${NotifStatus.SENDING}::"NotifStatus",
        "attempts" = "attempts" + 1,
        "updatedAt" = NOW()
    WHERE "id" = ${id}
      AND (
        "status" IN (${NotifStatus.PENDING}::"NotifStatus", ${NotifStatus.FAILED}::"NotifStatus")
        OR ("status" = ${NotifStatus.SENDING}::"NotifStatus" AND "updatedAt" < NOW() - INTERVAL '1 minute')
      )
    RETURNING "id", "assignmentId", "attempts"
  `;

  if (claimed.length === 0) {
    return "SKIPPED";
  }

  const row = claimed[0];
  const state = await db.appState.findUnique({ where: { id: 1 } });
  const shouldFail = state?.failNotifications ?? false;

  try {
    await sendMockEmail(row.assignmentId, shouldFail);
    await db.notification.update({
      where: { id: row.id },
      data: { status: NotifStatus.SENT, lastError: null },
    });
    return "SENT";
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown notification error";
    await db.notification.update({
      where: { id: row.id },
      data: { status: NotifStatus.FAILED, lastError: message },
    });
    return "FAILED";
  }
}

export async function dispatchNotificationsForLead(leadId: string): Promise<{
  sent: number;
  failed: number;
}> {
  const notifications = await db.notification.findMany({
    where: {
      assignment: { leadId },
      status: { in: [NotifStatus.PENDING, NotifStatus.FAILED] },
    },
    select: { id: true },
  });

  let sent = 0;
  let failed = 0;
  for (const n of notifications) {
    const result = await processNotification(n.id);
    if (result === "SENT") sent++;
    else if (result === "FAILED") failed++;
  }
  return { sent, failed };
}

export async function retryUnsentNotifications(): Promise<{
  attempted: number;
  sent: number;
  failed: number;
}> {
  const staleCutoff = new Date(Date.now() - 60_000);
  const candidates = await db.notification.findMany({
    where: {
      OR: [
        { status: { in: [NotifStatus.PENDING, NotifStatus.FAILED] } },
        { status: NotifStatus.SENDING, updatedAt: { lt: staleCutoff } },
      ],
    },
    select: { id: true },
  });

  let sent = 0;
  let failed = 0;
  for (const n of candidates) {
    const result = await processNotification(n.id);
    if (result === "SENT") sent++;
    else if (result === "FAILED") failed++;
  }

  return { attempted: candidates.length, sent, failed };
}
