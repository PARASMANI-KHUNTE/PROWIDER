import { after, NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { createLead } from "@/lib/services/lead";
import { dispatchNotificationsForLead } from "@/lib/services/notification";

export const maxDuration = 30;

function randomPhone(): string {
  const prefix = ["6", "7", "8", "9"][Math.floor(Math.random() * 4)];
  const rest = Math.floor(100_000_000 + Math.random() * 900_000_000);
  return `${prefix}${rest}`;
}

export async function POST() {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json(
      { error: { code: "UNAUTHORIZED", message: "Admin authentication required." } },
      { status: 401 }
    );
  }

  const serviceId = (Math.floor(Math.random() * 3) + 1) as 1 | 2 | 3;
  const lead = await createLead({
    name: `Test User ${Math.floor(Math.random() * 10000)}`,
    phone: randomPhone(),
    city: "Bengaluru",
    serviceId,
    description: "Automated test lead generated from test tools.",
  });

  if (lead.status === "ALLOCATED") {
    after(async () => {
      try {
        await dispatchNotificationsForLead(lead.id);
      } catch (err) {
        console.error("Background notification error:", err);
      }
    });
  }

  return NextResponse.json(lead, { status: 201 });
}
