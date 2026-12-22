import { Prisma, LeadStatus, RuleType, NotifStatus } from "@prisma/client";
import { currentPeriodKey } from "@/lib/period";

export const ALLOCATION_LOCK_ID = 727001;

export async function acquireAllocationLock(
  tx: Prisma.TransactionClient
): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${ALLOCATION_LOCK_ID})`;
}

export async function bumpAppVersion(
  tx: Prisma.TransactionClient
): Promise<void> {
  await tx.appState.upsert({
    where: { id: 1 },
    update: { version: { increment: 1 } },
    create: { id: 1, version: 1, failNotifications: false },
  });
}

export interface AllocationResult {
  status: LeadStatus;
  pendingReason: string | null;
  providerIds: number[];
}

export async function allocateLeadInTx(
  tx: Prisma.TransactionClient,
  leadId: string
): Promise<AllocationResult> {
  const lead = await tx.lead.findUnique({ where: { id: leadId } });
  if (!lead) {
    throw new Error(`Lead ${leadId} not found`);
  }
  if (lead.status !== LeadStatus.PENDING) {
    const existing = await tx.leadAssignment.findMany({
      where: { leadId },
      select: { providerId: true },
      orderBy: { providerId: "asc" },
    });
    return {
      status: lead.status,
      pendingReason: lead.pendingReason,
      providerIds: existing.map((a) => a.providerId),
    };
  }

  const period = currentPeriodKey("Asia/Kolkata");

  const rules = await tx.allocationRule.findMany({
    where: { serviceId: lead.serviceId },
    include: { provider: true },
    orderBy: { position: "asc" },
  });

  const mandatoryRules = rules.filter((r) => r.type === RuleType.MANDATORY);
  const poolRules = rules.filter((r) => r.type === RuleType.POOL);

  const effectiveUsed = (p: { periodKey: string; usedInPeriod: number }) =>
    p.periodKey === period ? p.usedInPeriod : 0;

  const isEligible = (p: {
    isActive: boolean;
    periodKey: string;
    usedInPeriod: number;
    monthlyQuota: number;
  }) => p.isActive && effectiveUsed(p) < p.monthlyQuota;

  for (const rule of mandatoryRules) {
    const p = rule.provider;
    if (!p.isActive) {
      const reason = `Provider ${p.id} inactive`;
      await tx.lead.update({
        where: { id: lead.id },
        data: { status: LeadStatus.PENDING, pendingReason: reason },
      });
      return { status: LeadStatus.PENDING, pendingReason: reason, providerIds: [] };
    }
    if (effectiveUsed(p) >= p.monthlyQuota) {
      const reason = `Provider ${p.id} quota exhausted`;
      await tx.lead.update({
        where: { id: lead.id },
        data: { status: LeadStatus.PENDING, pendingReason: reason },
      });
      return { status: LeadStatus.PENDING, pendingReason: reason, providerIds: [] };
    }
  }

  const needed = 3 - mandatoryRules.length;
  const rotation = await tx.rotationState.findUnique({
    where: { serviceId: lead.serviceId },
  });
  const lastPosition = rotation?.lastPosition ?? -1;

  const chosenPool: typeof poolRules = [];
  if (poolRules.length > 0 && needed > 0) {
    const startIdx =
      lastPosition >= 0
        ? (poolRules.findIndex((r) => r.position === lastPosition) + 1) %
          poolRules.length
        : 0;

    for (let i = 0; i < poolRules.length && chosenPool.length < needed; i++) {
      const candidate = poolRules[(startIdx + i) % poolRules.length];
      if (isEligible(candidate.provider)) {
        chosenPool.push(candidate);
      }
    }
  }

  if (chosenPool.length < needed) {
    const reason = "Not enough eligible pool providers";
    await tx.lead.update({
      where: { id: lead.id },
      data: { status: LeadStatus.PENDING, pendingReason: reason },
    });
    return { status: LeadStatus.PENDING, pendingReason: reason, providerIds: [] };
  }

  const selected = [...mandatoryRules, ...chosenPool];

  for (const rule of selected) {
    const p = rule.provider;
    const assignment = await tx.leadAssignment.create({
      data: {
        leadId: lead.id,
        providerId: p.id,
      },
    });

    await tx.notification.create({
      data: {
        assignmentId: assignment.id,
        status: NotifStatus.PENDING,
      },
    });

    await tx.provider.update({
      where: { id: p.id },
      data: {
        usedInPeriod: effectiveUsed(p) + 1,
        periodKey: period,
      },
    });
  }

  if (chosenPool.length > 0) {
    const newLastPos = chosenPool[chosenPool.length - 1].position;
    await tx.rotationState.upsert({
      where: { serviceId: lead.serviceId },
      update: { lastPosition: newLastPos },
      create: { serviceId: lead.serviceId, lastPosition: newLastPos },
    });
  }

  await tx.lead.update({
    where: { id: lead.id },
    data: { status: LeadStatus.ALLOCATED, pendingReason: null },
  });

  return {
    status: LeadStatus.ALLOCATED,
    pendingReason: null,
    providerIds: selected.map((r) => r.providerId),
  };
}
