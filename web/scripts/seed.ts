/**
 * npm run seed: creates the admin account from ADMIN_USERNAME / ADMIN_PASSWORD in .env.
 * Safe to run again: an existing account is made admin and keeps its password,
 * unless you pass --reset-password (then it gets ADMIN_PASSWORD again).
 */
import { config } from "../lib/config";
import { UserStore } from "../lib/users";

const username = process.env.ADMIN_USERNAME?.trim() || "admin";
const password = process.env.ADMIN_PASSWORD ?? "";
const resetPassword = process.argv.includes("--reset-password");
const store = new UserStore(config.usersFile);

try {
  if (password.length < 8) throw new Error("Set ADMIN_PASSWORD (at least 8 characters) in web/.env first.");
  const existing = store.find(username);
  if (!existing) {
    await store.setPassword(username, { name: "Admin", password, create: true, admin: true });
    console.log(`✓ Created admin "${username}" with the password from ADMIN_PASSWORD.`);
  } else {
    store.update(username, { admin: true });
    if (resetPassword) {
      await store.setPassword(username, { password, create: false });
      console.log(`✓ "${username}" is an admin; password reset to ADMIN_PASSWORD.`);
    } else {
      console.log(`✓ "${username}" already exists and is an admin. Password unchanged (use --reset-password to set it again).`);
    }
  }
  console.log(`  Log in at ${process.env.PUBLIC_URL?.replace(/\/+$/, "") || "http://localhost:8000"}/admin`);
} catch (e) {
  console.error(`✗ ${(e as Error).message}`);
  process.exitCode = 1;
}
