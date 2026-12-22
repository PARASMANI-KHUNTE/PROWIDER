import { LeadStatus, Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { CreateLeadInput } from "@/lib/validation";
import {
  acquireAllocationLock,
  allocateLeadInTx,
  bumpAppVersion,
} from "@/lib/services/allocation";

export class DuplicateLeadError extends Error {
  constructor(message = "A lead with this mobile number already exists for this service.") {
    super(message);
    this.name = "DuplicateLeadError";
  }
}

export async function createLead(input: CreateLeadInput) {
  try {
    return await db.$transaction(
      async (tx) => {
        await acquireAllocationLock(tx);

        const lead = await tx.lead.create({
          data: {
            name: input.name,
            phone: input.phone,
            city: input.city,
            serviceId: input.serviceId,
            description: input.description,
            status: LeadStatus.PENDING,
          },
        });

        const allocation = await allocateLeadInTx(tx, lead.id);
        await bumpAppVersion(tx);

        return {
          id: lead.id,
          name: lead.name,
          phone: lead.phone,
          city: lead.city,
          serviceId: lead.serviceId,
          description: lead.description,
          status: allocation.status,
          pendingReason: allocation.pendingReason,
          providerIds: allocation.providerIds,
          createdAt: lead.createdAt,
        };
      },
      { maxWait: 15_000, timeout: 15_000 }
    );
  } catch (err) {
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === "P2002"
    ) {
      throw new DuplicateLeadError();
    }
    throw err;
  }
}

export async function retryPendingAllocations() {
  const pendingLeads = await db.lead.findMany({
    where: { status: LeadStatus.PENDING },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });

  const allocatedIds: string[] = [];
  let stillPending = 0;

  for (const item of pendingLeads) {
    const result = await db.$transaction(
      async (tx) => {
        await acquireAllocationLock(tx);
        const allocation = await allocateLeadInTx(tx, item.id);
        if (allocation.status === LeadStatus.ALLOCATED) {
          await bumpAppVersion(tx);
        }
        return allocation;
      },
      { maxWait: 15_000, timeout: 15_000 }
    );

    if (result.status === LeadStatus.ALLOCATED) {
      allocatedIds.push(item.id);
    } else {
      stillPending++;
    }
  }

  return {
    checked: pendingLeads.length,
    allocated: allocatedIds.length,
    stillPending,
    allocatedIds,
  };
}
