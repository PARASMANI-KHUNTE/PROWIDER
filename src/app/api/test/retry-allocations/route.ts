import { after, NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { retryPendingAllocations } from "@/lib/services/lead";
import { dispatchNotificationsForLead } from "@/lib/services/notification";

export const maxDuration = 30;

export async function POST() {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json(
      { error: { code: "UNAUTHORIZED", message: "Admin authentication required." } },
      { status: 401 }
    );
  }

  const result = await retryPendingAllocations();

  if (result.allocatedIds.length > 0) {
    after(async () => {
      for (const leadId of result.allocatedIds) {
        try {
          await dispatchNotificationsForLead(leadId);
        } catch (err) {
          console.error("Retry notification dispatch error:", err);
        }
      }
    });
  }

  return NextResponse.json(result);
}
