import { describe, it, expect } from "vitest";
import { createLeadSchema, normalizePhone } from "@/lib/validation";

describe("normalizePhone", () => {
  it("strips spaces, dashes, and +91 prefix", () => {
    expect(normalizePhone("+91 98765-43210")).toBe("9876543210");
    expect(normalizePhone("09876543210")).toBe("9876543210");
    expect(normalizePhone("919876543210")).toBe("9876543210");
  });
});

describe("createLeadSchema", () => {
  it("accepts a valid lead and normalizes fields", () => {
    const res = createLeadSchema.safeParse({
      name: "  Asha Rao  ",
      phone: "+91 98765 43210",
      city: "  Bengaluru ",
      serviceId: 1,
      description: "Need plumbing repair urgently tomorrow morning.",
    });
    expect(res.success).toBe(true);
    if (res.success) {
      expect(res.data.name).toBe("Asha Rao");
      expect(res.data.phone).toBe("9876543210");
      expect(res.data.city).toBe("Bengaluru");
      expect(res.data.serviceId).toBe(1);
    }
  });

  it("rejects invalid phone and serviceId", () => {
    const res = createLeadSchema.safeParse({
      name: "A",
      phone: "12345",
      city: "X",
      serviceId: 4,
      description: "short",
    });
    expect(res.success).toBe(false);
  });
});
