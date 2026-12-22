import { NextResponse } from "next/server";
import { LeadStatus, NotifStatus } from "@prisma/client";
import { isAdminAuthenticated } from "@/lib/auth";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json(
      { error: { code: "UNAUTHORIZED", message: "Admin authentication required." } },
      { status: 401 }
    );
  }

  const [providers, pendingLeads, failedNotifications, paymentEvents, appState] =
    await Promise.all([
      db.provider.findMany({ orderBy: { id: "asc" } }),
      db.lead.findMany({
        where: { status: LeadStatus.PENDING },
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          name: true,
          phone: true,
          serviceId: true,
          pendingReason: true,
          createdAt: true,
        },
      }),
      db.notification.findMany({
        where: { status: { in: [NotifStatus.FAILED, NotifStatus.PENDING] } },
        orderBy: { updatedAt: "desc" },
        take: 50,
      }),
      db.paymentEvent.findMany({
        orderBy: { receivedAt: "desc" },
        take: 25,
      }),
      db.appState.findUnique({ where: { id: 1 } }),
    ]);

  return NextResponse.json({
    appState: appState ?? { id: 1, version: 0, failNotifications: false },
    providers,
    pendingLeads,
    failedNotifications,
    paymentEvents,
  });
}
