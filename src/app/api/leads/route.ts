import { after, NextResponse } from "next/server";
import { createLeadSchema } from "@/lib/validation";
import { createLead, DuplicateLeadError } from "@/lib/services/lead";
import { dispatchNotificationsForLead } from "@/lib/services/notification";

export const maxDuration = 30;

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: { code: "INVALID_JSON", message: "Request body must be valid JSON." } },
      { status: 400 }
    );
  }

  const parsed = createLeadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
        },
      },
      { status: 400 }
    );
  }

  try {
    const lead = await createLead(parsed.data);

    if (lead.status === "ALLOCATED") {
      after(async () => {
        try {
          await dispatchNotificationsForLead(lead.id);
        } catch (err) {
          console.error("Background notification dispatch error:", err);
        }
      });
    }

    return NextResponse.json(lead, { status: 201 });
  } catch (err) {
    if (err instanceof DuplicateLeadError) {
      return NextResponse.json(
        { error: { code: "DUPLICATE_LEAD", message: err.message } },
        { status: 409 }
      );
    }

    const message = err instanceof Error ? err.message : "";
    if (message.includes("timeout") || message.includes("P2024") || message.includes("P2028")) {
      return NextResponse.json(
        {
          error: {
            code: "DB_TIMEOUT",
            message: "Database is busy. Please retry in a moment.",
          },
        },
        { status: 503 }
      );
    }

    console.error("POST /api/leads error:", err);
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: "Failed to process lead." } },
      { status: 500 }
    );
  }
}
