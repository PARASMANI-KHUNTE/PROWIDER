import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { db } from "@/lib/db";
import { testSettingsSchema } from "@/lib/validation";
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

  const parsed = testSettingsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: { code: "VALIDATION_ERROR", message: "Invalid settings payload." } },
      { status: 400 }
    );
  }

  const result = await db.$transaction(async (tx) => {
    await acquireAllocationLock(tx);

    if ("failNotifications" in parsed.data) {
      const state = await tx.appState.upsert({
        where: { id: 1 },
        update: { failNotifications: parsed.data.failNotifications },
        create: { id: 1, version: 0, failNotifications: parsed.data.failNotifications },
      });
      await bumpAppVersion(tx);
      return { failNotifications: state.failNotifications };
    }

    const provider = await tx.provider.update({
      where: { id: parsed.data.providerId },
      data: { isActive: parsed.data.isActive },
    });
    await bumpAppVersion(tx);
    return { providerId: provider.id, isActive: provider.isActive };
  });

  return NextResponse.json(result);
}
