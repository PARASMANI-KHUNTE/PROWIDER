import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { currentPeriodKey } from "@/lib/period";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const period = currentPeriodKey("Asia/Kolkata");

    const [providers, appState] = await Promise.all([
      db.provider.findMany({
        orderBy: { id: "asc" },
        include: {
          offers: {
            include: { service: true },
            orderBy: { serviceId: "asc" },
          },
          _count: {
            select: { assignments: true },
          },
        },
      }),
      db.appState.findUnique({ where: { id: 1 } }),
    ]);

    const data = providers.map((p) => {
      const usedInPeriod = p.periodKey === period ? p.usedInPeriod : 0;
      const remaining = Math.max(0, p.monthlyQuota - usedInPeriod);
      return {
        id: p.id,
        name: p.name,
        services: p.offers.map((o) => ({ id: o.service.id, name: o.service.name })),
        monthlyQuota: p.monthlyQuota,
        usedInPeriod,
        remaining,
        totalReceived: p._count.assignments,
        isActive: p.isActive,
        subscription: p.subscription,
      };
    });

    return NextResponse.json({
      period,
      version: appState?.version ?? 0,
      providers: data,
    });
  } catch (err) {
    console.error("GET /api/dashboard error:", err);
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: "Failed to load dashboard." } },
      { status: 500 }
    );
  }
}
