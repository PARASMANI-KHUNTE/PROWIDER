import { z } from "zod";

export function normalizePhone(raw: string): string {
  let cleaned = raw.replace(/[\s\-()]/g, "");
  if (cleaned.startsWith("+91")) {
    cleaned = cleaned.slice(3);
  } else if (cleaned.startsWith("91") && cleaned.length === 12) {
    cleaned = cleaned.slice(2);
  } else if (cleaned.startsWith("0") && cleaned.length === 11) {
    cleaned = cleaned.slice(1);
  }
  return cleaned;
}

export const createLeadSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Name must be at least 2 characters")
    .max(80, "Name must be at most 80 characters"),
  phone: z
    .string()
    .transform((v) => normalizePhone(v))
    .refine((v) => /^[6-9]\d{9}$/.test(v), {
      message: "Enter a valid 10-digit Indian mobile number",
    }),
  city: z
    .string()
    .trim()
    .min(2, "City must be at least 2 characters")
    .max(60, "City must be at most 60 characters"),
  serviceId: z.coerce
    .number()
    .int()
    .refine((v) => v === 1 || v === 2 || v === 3, {
      message: "Service must be 1, 2, or 3",
    }),
  description: z
    .string()
    .trim()
    .min(10, "Description must be at least 10 characters")
    .max(1000, "Description must be at most 1000 characters"),
});

export type CreateLeadInput = z.infer<typeof createLeadSchema>;

export const subscribeSchema = z.object({
  providerId: z.coerce.number().int().min(1).max(8),
});

export const webhookBodySchema = z.object({
  eventId: z.string().min(1).max(120),
  paymentId: z.string().min(1).max(120),
  type: z.enum(["payment.success", "payment.failed"]),
});

export const adminLoginSchema = z.object({
  password: z.string().min(1),
});

export const testPaymentSchema = z.object({
  providerId: z.coerce.number().int().min(1).max(8),
  scenario: z.enum(["success", "failure", "duplicate", "bad-signature"]),
});

export const testSettingsSchema = z.union([
  z.object({ failNotifications: z.boolean() }),
  z.object({
    providerId: z.coerce.number().int().min(1).max(8),
    isActive: z.boolean(),
  }),
]);

export const testResetSchema = z.object({
  confirm: z.literal("RESET"),
});
