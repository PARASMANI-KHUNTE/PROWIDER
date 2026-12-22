import { PrismaClient, RuleType } from "@prisma/client";
import { currentPeriodKey } from "../src/lib/period";

const prisma = new PrismaClient();

const SERVICES = [
  { id: 1, name: "Service 1" },
  { id: 2, name: "Service 2" },
  { id: 3, name: "Service 3" },
];

const PROVIDERS = Array.from({ length: 8 }, (_, i) => ({
  id: i + 1,
  name: `Provider ${i + 1}`,
  monthlyQuota: 10,
}));

const PROVIDER_SERVICES: Array<{ providerId: number; serviceId: number }> = [
  // Providers 1-4 offer services 1, 3
  ...[1, 2, 3, 4].flatMap((providerId) => [
    { providerId, serviceId: 1 },
    { providerId, serviceId: 3 },
  ]),
  // Providers 5-8 offer services 2, 3
  ...[5, 6, 7, 8].flatMap((providerId) => [
    { providerId, serviceId: 2 },
    { providerId, serviceId: 3 },
  ]),
];

const ALLOCATION_RULES: Array<{
  serviceId: number;
  providerId: number;
  type: RuleType;
  position: number;
}> = [
  // Service 1: mandatory P1, pool P2, P3, P4 (pick 2)
  { serviceId: 1, providerId: 1, type: RuleType.MANDATORY, position: 0 },
  { serviceId: 1, providerId: 2, type: RuleType.POOL, position: 0 },
  { serviceId: 1, providerId: 3, type: RuleType.POOL, position: 1 },
  { serviceId: 1, providerId: 4, type: RuleType.POOL, position: 2 },

  // Service 2: mandatory P5, pool P6, P7, P8 (pick 2)
  { serviceId: 2, providerId: 5, type: RuleType.MANDATORY, position: 0 },
  { serviceId: 2, providerId: 6, type: RuleType.POOL, position: 0 },
  { serviceId: 2, providerId: 7, type: RuleType.POOL, position: 1 },
  { serviceId: 2, providerId: 8, type: RuleType.POOL, position: 2 },

  // Service 3: mandatory P1, P4, pool P2, P3, P5, P6, P7, P8 (pick 1)
  { serviceId: 3, providerId: 1, type: RuleType.MANDATORY, position: 0 },
  { serviceId: 3, providerId: 4, type: RuleType.MANDATORY, position: 1 },
  { serviceId: 3, providerId: 2, type: RuleType.POOL, position: 0 },
  { serviceId: 3, providerId: 3, type: RuleType.POOL, position: 1 },
  { serviceId: 3, providerId: 5, type: RuleType.POOL, position: 2 },
  { serviceId: 3, providerId: 6, type: RuleType.POOL, position: 3 },
  { serviceId: 3, providerId: 7, type: RuleType.POOL, position: 4 },
  { serviceId: 3, providerId: 8, type: RuleType.POOL, position: 5 },
];

async function main() {
  const periodKey = currentPeriodKey("Asia/Kolkata");

  for (const service of SERVICES) {
    await prisma.service.upsert({
      where: { id: service.id },
      update: { name: service.name },
      create: service,
    });

    await prisma.rotationState.upsert({
      where: { serviceId: service.id },
      update: {},
      create: { serviceId: service.id, lastPosition: -1 },
    });
  }

  for (const provider of PROVIDERS) {
    await prisma.provider.upsert({
      where: { id: provider.id },
      update: { name: provider.name, monthlyQuota: provider.monthlyQuota },
      create: {
        ...provider,
        usedInPeriod: 0,
        periodKey,
        isActive: true,
      },
    });
  }

  for (const ps of PROVIDER_SERVICES) {
    await prisma.providerService.upsert({
      where: {
        providerId_serviceId: {
          providerId: ps.providerId,
          serviceId: ps.serviceId,
        },
      },
      update: {},
      create: ps,
    });
  }

  for (const rule of ALLOCATION_RULES) {
    await prisma.allocationRule.upsert({
      where: {
        serviceId_providerId: {
          serviceId: rule.serviceId,
          providerId: rule.providerId,
        },
      },
      update: {
        type: rule.type,
        position: rule.position,
      },
      create: rule,
    });
  }

  await prisma.appState.upsert({
    where: { id: 1 },
    update: {},
    create: { id: 1, version: 0, failNotifications: false },
  });

  console.log("Seed completed idempotently.");
}

main()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
