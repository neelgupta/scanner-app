/**
 * Manage user accounts from the command line (also possible in the admin panel; users can sign up in the app).
 *
 *   npm run users -- add <username> [--name "Full Name"] [--password "secret"]   create (password generated unless given)
 *   npm run users -- reset-password <username> [--password "secret"]   new password (generated unless given)
 *   npm run users -- remove <username>                      locks them out immediately
 *   npm run users -- reset-2fa <username>                   lost phone: the next admin panel login sets two-step login up again
 *   npm run users -- list
 */
import { config } from "../lib/config";
import { postgres } from "../lib/db";
import { SecurityStore } from "../lib/securityStore";
import { UserStore } from "../lib/users";

const db = postgres(config.databaseUrl);
const store = new UserStore(db);
const [cmd, username, ...rest] = process.argv.slice(2);
const nameIdx = rest.indexOf("--name");
const name = nameIdx >= 0 ? rest[nameIdx + 1] : undefined;
const pwIdx = rest.indexOf("--password");
const customPassword = pwIdx >= 0 ? rest[pwIdx + 1] : undefined;

function printCredentials(user: string, password: string) {
  console.log(`\n  Username: ${user}\n  Password: ${password}\n`);
  console.log("  Give these to the user. The password is shown only now.\n");
}

try {
  switch (cmd) {
    case "add": {
      if (!username) throw new Error("Usage: npm run users -- add <username> [--name \"Full Name\"]");
      const password = await store.setPassword(username, { name, create: true, password: customPassword });
      console.log(`✓ Created user ${username.toLowerCase()}`);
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
    case "remove": {
      if (!username) throw new Error("Usage: npm run users -- remove <username>");
      if (!(await store.remove(username))) throw new Error(`No user "${username}".`);
      console.log(`✓ Removed ${username.toLowerCase()}.`);
      break;
    }
    case "reset-2fa": {
      if (!username) throw new Error("Usage: npm run users -- reset-2fa <username>");
      const user = await store.find(username);
      if (!user) throw new Error(`No user "${username}".`);
      await new SecurityStore(db).resetMfa(user.id);
      console.log(`✓ Two-step login reset for ${user.username}. Log in to /admin now to set it up again.`);
      break;
    }
    case "list": {
      const users = await store.list();
      if (!users.length) console.log("No users yet. Add one with: npm run users -- add <username>");
      for (const u of users)
        console.log(`  ${u.username.padEnd(30)} ${(u.name ?? "").padEnd(24)} ${u.admin ? "admin" : "     "}  created ${u.created.slice(0, 10)}`);
      break;
    }
    default:
      console.log(
        'Commands: add <username> [--name "Full Name"] [--password "secret"] | reset-password <username> [--password "secret"] | remove <username> | reset-2fa <username> | list',
      );
      process.exitCode = cmd ? 1 : 0;
  }
} catch (e) {
  console.error(`✗ ${(e as Error).message}`);
  process.exitCode = 1;
} finally {
  await db.end();
}
