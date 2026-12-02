import { z } from "zod";
import { HttpError, clientIp, deps, json, limits, readJson, route } from "@/lib/http";
import { createSession } from "@/lib/session";
import { validUsername } from "@/lib/users";

const RegisterIn = z.object({
  username: z.string().trim().toLowerCase().min(2).max(64),
  name: z.string().trim().min(2).max(100),
  password: z.string().min(8).max(200),
});

/** Sign-up in the app: username, full name and password (as in the admin panel) → logged in, with the free scans. */
export const POST = route(async (req) => {
  if (!deps.sessionSecret) throw new HttpError(500, "SESSION_SECRET is not set on the server.");
  const parsed = RegisterIn.safeParse(await readJson(req));
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path[0];
    throw new HttpError(
      400,
      field === "username"
        ? "Choose a username of 2–64 characters."
        : field === "password"
          ? "Choose a password of at least 8 characters."
          : "Enter your full name.",
    );
  }
  const { username, name, password } = parsed.data;
  if (!validUsername(username)) throw new HttpError(400, "Choose a username of 2–64 characters: letters, numbers, . _ @ -");
  if (!limits.register(clientIp(req))) throw new HttpError(429, "Too many sign-ups from this network. Try again in an hour.");
  if (await deps.users.find(username)) throw new HttpError(409, "This username is taken. Choose another, or log in.");
  try {
    await deps.users.setPassword(username, { name, password, create: true });
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(400, (e as Error).message);
  }
  await deps.stats.record(username, "login");
  console.log(`new sign-up: ${username}`);
  return json(
    {
      token: createSession(username, deps.sessionSecret),
      user: { username, name, admin: false },
      plan: await deps.billing.status(username),
    },
    201,
  );
});
