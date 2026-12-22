import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { retryUnsentNotifications } from "@/lib/services/notification";

export const maxDuration = 30;

export async function POST() {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json(
      { error: { code: "UNAUTHORIZED", message: "Admin authentication required." } },
      { status: 401 }
    );
  }

  const result = await retryUnsentNotifications();
  return NextResponse.json(result);
}
