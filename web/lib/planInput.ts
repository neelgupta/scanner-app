/** What the admin panel sends to create or edit a plan. Prices are in paise. */
import { z } from "zod";

export const PlanIn = z.object({
  name: z.string().trim().min(1).max(60),
  description: z.string().trim().max(200).optional(),
  price: z.number().int().min(100).max(10_000_000_00),
  gstPercent: z.number().min(0).max(50),
  durationDays: z.number().int().min(1).max(3650),
  scanLimit: z.number().int().min(1).max(10_000_000).nullable(),
  features: z.array(z.string().trim().min(1).max(120)).max(20),
  active: z.boolean(),
});

export const PlanPatch = PlanIn.partial();

export const planInError = "Check the plan: a name, a price of at least ₹1, GST 0–50%, validity of 1–3650 days and a fair-use scan limit (or none).";
