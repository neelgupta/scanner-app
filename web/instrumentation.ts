/** Runs once when the Next.js server starts. */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { printBanner } = await import("./lib/banner");
    await printBanner();
    // Template emails: sends the ones that are due, every 30 seconds.
    const { deps, syncApiKeys } = await import("./lib/http");
    const { startEmailWorker } = await import("./lib/email");
    startEmailWorker(deps.email, () => syncApiKeys());
    // System email (admin panel → Email): scheduled sends and date-based emails, every minute.
    const { ensureMailWorker } = await import("./lib/mailSend");
    ensureMailWorker(deps.mail, () => syncApiKeys(), () => deps.mailTriggers.checkDates());
  }
}
