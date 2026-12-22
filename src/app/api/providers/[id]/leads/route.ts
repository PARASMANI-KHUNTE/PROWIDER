import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const providerId = Number(id);

  if (!Number.isInteger(providerId) || providerId < 1 || providerId > 8) {
    return NextResponse.json(
      { error: { code: "INVALID_PROVIDER", message: "Provider ID must be between 1 and 8." } },
      { status: 400 }
    );
  }

  const sp = req.nextUrl.searchParams;
  const search = (sp.get("search") ?? "").trim();
  const serviceIdRaw = sp.get("serviceId");
  const serviceId = serviceIdRaw ? Number(serviceIdRaw) : undefined;
  const page = Math.max(1, Number(sp.get("page") ?? 1) || 1);
  const pageSize = Math.min(50, Math.max(1, Number(sp.get("pageSize") ?? 10) || 10));

  if (serviceIdRaw && (!Number.isInteger(serviceId) || serviceId! < 1 || serviceId! > 3)) {
    return NextResponse.json(
      { error: { code: "INVALID_SERVICE", message: "serviceId must be 1, 2, or 3." } },
      { status: 400 }
    );
  }

  try {
    const provider = await db.provider.findUnique({ where: { id: providerId } });
    if (!provider) {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "Provider not found." } },
        { status: 404 }
      );
    }

    const leadFilter: Prisma.LeadWhereInput = {};
    if (serviceId) {
      leadFilter.serviceId = serviceId;
    }
    if (search) {
      leadFilter.OR = [
        { name: { contains: search, mode: "insensitive" } },
        { phone: { contains: search, mode: "insensitive" } },
        { city: { contains: search, mode: "insensitive" } },
      ];
    }

    const where: Prisma.LeadAssignmentWhereInput = {
      providerId,
      lead: leadFilter,
    };

    const [total, items] = await Promise.all([
      db.leadAssignment.count({ where }),
      db.leadAssignment.findMany({
        where,
        orderBy: { assignedAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          lead: {
            include: { service: true },
          },
          notification: true,
        },
      }),
    ]);

    return NextResponse.json({
      providerId,
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
      items: items.map((a) => ({
        assignmentId: a.id,
        assignedAt: a.assignedAt,
        leadId: a.lead.id,
        name: a.lead.name,
        phone: a.lead.phone,
        city: a.lead.city,
        serviceId: a.lead.serviceId,
        serviceName: a.lead.service.name,
        description: a.lead.description,
        notificationStatus: a.notification?.status ?? "PENDING",
      })),
    });
  } catch (err) {
    console.error("GET /api/providers/[id]/leads error:", err);
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: "Failed to load provider leads." } },
      { status: 500 }
    );
  }
}
