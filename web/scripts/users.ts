/**
 * Manage app user accounts (there is no sign-up in the app).
 *
 *   npm run users -- add <username> [--name "Full Name"] [--admin] [--password "secret"]   create (password generated unless given)
 *   npm run users -- make-admin <username>                  can use the admin panel (/admin)
 *   npm run users -- remove-admin <username>
 *   npm run users -- reset-password <username> [--password "secret"]   new password (generated unless given)
 *   npm run users -- remove <username>                      locks them out immediately
 *   npm run users -- list
 *   npm run users -- push                                   upload users to Cloud Run (Secret Manager)
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { config } from "../lib/config";
import { UserStore } from "../lib/users";

const store = new UserStore(config.usersFile);
const [cmd, username, ...rest] = process.argv.slice(2);
const nameIdx = rest.indexOf("--name");
const name = nameIdx >= 0 ? rest[nameIdx + 1] : undefined;
const pwIdx = rest.indexOf("--password");
const customPassword = pwIdx >= 0 ? rest[pwIdx + 1] : undefined;

function gcloud(): string {
  const local = path.join(os.homedir(), "development/google-cloud-sdk/bin/gcloud");
  return fs.existsSync(local) ? local : "gcloud";
}

function printCredentials(user: string, password: string) {
  console.log(`\n  Username: ${user}\n  Password: ${password}\n`);
  console.log("  Give these to the user. The password is shown only now.");
  console.log("  If the app runs on Cloud Run, also run: npm run users -- push\n");
}

try {
  switch (cmd) {
    case "add": {
      if (!username) throw new Error("Usage: npm run users -- add <username> [--name \"Full Name\"]");
      const admin = rest.includes("--admin");
      const password = await store.setPassword(username, { name, create: true, admin, password: customPassword });
      console.log(`✓ Created ${admin ? "admin" : "user"} ${username.toLowerCase()}`);
      printCredentials(username.toLowerCase(), password);
      break;
    }
    case "reset-password": {
      if (!username) throw new Error("Usage: npm run users -- reset-password <username>");
      const password = await store.setPassword(username, { create: false, password: customPassword });
      console.log(`✓ New password for ${username.toLowerCase()}`);
      printCredentials(username.toLowerCase(), password);
      break;
    }
    case "make-admin":
    case "remove-admin": {
      if (!username) throw new Error(`Usage: npm run users -- ${cmd} <username>`);
      if (!store.update(username, { admin: cmd === "make-admin" })) throw new Error(`No user "${username}".`);
      console.log(`✓ ${username.toLowerCase()} ${cmd === "make-admin" ? "can now use the admin panel (/admin)" : "is no longer an admin"}`);
      break;
    }
    case "remove": {
      if (!username) throw new Error("Usage: npm run users -- remove <username>");
      if (!store.remove(username)) throw new Error(`No user "${username}".`);
      console.log(`✓ Removed ${username.toLowerCase()}. If the app runs on Cloud Run, also run: npm run users -- push`);
      break;
    }
    case "list": {
      const users = store.list();
      if (!users.length) console.log("No users yet. Add one with: npm run users -- add <username>");
      for (const u of users)
        console.log(`  ${u.username.padEnd(30)} ${(u.name ?? "").padEnd(24)} ${u.admin ? "admin" : "     "}  created ${u.created.slice(0, 10)}`);
      break;
    }
    case "push": {
      if (!fs.existsSync(config.usersFile)) throw new Error("No users yet.");
      execFileSync(gcloud(), ["secrets", "versions", "add", "card-scanner-users", `--data-file=${config.usersFile}`, "--quiet"], {
        stdio: "inherit",
      });
      console.log("✓ Users uploaded. Cloud Run reads the new list within a few minutes (or right away after ./deploy.sh).");
      break;
    }
    default:
      console.log(
        'Commands: add <username> [--name "Full Name"] [--admin] [--password "secret"] | make-admin <username> | remove-admin <username> | reset-password <username> [--password "secret"] | remove <username> | list | push',
      );
      process.exitCode = cmd ? 1 : 0;
  }
} catch (e) {
  console.error(`✗ ${(e as Error).message}`);
  process.exitCode = 1;
}
