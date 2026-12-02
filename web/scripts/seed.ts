/**
 * npm run seed: creates the admin account from ADMIN_USERNAME / ADMIN_PASSWORD in .env,
 * and the "Single" plan when there are no plans yet (edit it in the admin panel under Plans).
 * Safe to run again: an existing account is made admin and keeps its password,
 * unless you pass --reset-password (then it gets ADMIN_PASSWORD again).
 */
import { BillingStore } from "../lib/billing";
import { config } from "../lib/config";
import { postgres } from "../lib/db";
import { UserStore } from "../lib/users";

const username = process.env.ADMIN_USERNAME?.trim() || "admin";
const password = process.env.ADMIN_PASSWORD ?? "";
const resetPassword = process.argv.includes("--reset-password");
const db = postgres(config.databaseUrl);
const store = new UserStore(db);

try {
  if (password.length < 8) throw new Error("Set ADMIN_PASSWORD (at least 8 characters) in web/.env first.");
  const existing = await store.find(username);
  if (!existing) {
    await store.setPassword(username, { name: "Admin", password, create: true, admin: true });
    console.log(`✓ Created admin "${username}" with the password from ADMIN_PASSWORD.`);
  } else {
    await store.update(username, { admin: true });
    if (resetPassword) {
      await store.setPassword(username, { password, create: false });
      console.log(`✓ "${username}" is an admin; password reset to ADMIN_PASSWORD.`);
    } else {
      console.log(`✓ "${username}" already exists and is an admin. Password unchanged (use --reset-password to set it again).`);
    }
  }
  const billing = new BillingStore(db);
  if (!(await billing.plans()).length) {
    await billing.createPlan({
      name: "Single",
      description: "For one person",
      price: 3999_00,
      gstPercent: 18,
      durationDays: 365,
      scanLimit: 2000,
      features: [
        "Unlimited Scans (2,000 soft limit; no daily limit)",
        "Single Note",
        "Front and Back Scanning",
        "Google Sheets Sync",
        "Free Digital Business Profile",
      ],
      active: true,
    });
    console.log("✓ Added the Single plan (₹3,999 + 18% GST, 1 year, 2,000 scans). Edit it in the admin panel under Plans.");
  }
  console.log(`  Log in at ${process.env.PUBLIC_URL?.replace(/\/+$/, "") || "http://localhost:8000"}/admin`);
} catch (e) {
  console.error(`✗ ${(e as Error).message}`);
  process.exitCode = 1;
} finally {
  await db.end();
}
