/**
 * Subscription plans, each user's scan allowance, and payments.
 *
 * - The admin creates plans (price + GST, validity, scan limit, features) in the admin panel.
 * - Every new user gets `settings.freeScans` free scans (10 by default).
 * - After that they need a plan: buying one (or the admin giving one) starts it at once. Buying again while a plan
 *   is still running adds its days and scans on top.
 * - A plan's scan limit is soft (fair use): scanning never stops while the plan runs; users past it are flagged
 *   (`limitReached`) in the admin panel.
 *
 * Stored in PostgreSQL (plans, accounts, payments, settings). Money is in paise (₹1 = 100) so there's no rounding
 * drift. Taking a scan and confirming a payment lock the user's row in a transaction, so parallel requests can't
 * double-count or start a plan twice.
 */
import { randomBytes } from "node:crypto";
import { type Db, type Row, type Sql, iso } from "./db";
import { DEFAULT_PREFIX, type InvoiceDetails, type Seller, financialYear, formatInvoiceNo, sellerReady } from "./invoice";

export type Plan = {
  id: string;
  name: string;
  description?: string;
  /** Price before GST, in paise. */
  price: number;
  gstPercent: number;
  durationDays: number;
  /** Fair-use scans for the whole period (soft: scanning doesn't stop there, the user is flagged); null = none. */
  scanLimit: number | null;
  features: string[];
  /** Only active plans are offered in the app. */
  active: boolean;
  created: string;
  updated: string;
};

export type Subscription = {
  planId: string;
  planName: string;
  startedAt: string;
  expiresAt: string;
  scanLimit: number | null;
  scansUsed: number;
  /** "payment" (bought in the app) or "admin" (given in the admin panel). */
  source: "payment" | "admin";
};

/** unlimited: an admin made this an unlimited account (no plans, no limits, nothing about payments). */
export type Account = { freeUsed: number; subscription?: Subscription; unlimited?: boolean };

export type PaymentStatus = "created" | "paid" | "expired" | "failed";
export type Payment = {
  /** Our reference, also sent to Razorpay as reference_id. */
  id: string;
  username: string;
  /** The user's permanent id (null for payments of users removed before ids existed). */
  userId?: string | null;
  planId: string;
  planName: string;
  amount: number;
  gst: number;
  /** The GST rate charged (older payments may not have it; it's worked out from gst / amount then). */
  gstPercent?: number;
  total: number;
  status: PaymentStatus;
  provider: "razorpay";
  linkId?: string;
  linkUrl?: string;
  providerPaymentId?: string;
  created: string;
  paidAt?: string;
  /** GST invoice number, given when the payment is confirmed (e.g. NC/26-27/0001). */
  invoiceNo?: string;
  /** The Razorpay key ID that made the link (links from other keys are never reused). */
  providerKey?: string;
  /** How they paid, as Razorpay names it ("upi", "card", "netbanking"…); unset until it's been asked. */
  method?: string;
  /** All or part of it was given back. */
  refunded?: boolean;
};

export type Settings = { freeScans: number };

/** What the app and the admin panel show about a user's allowance. */
export type PlanStatus = {
  /** free: on the free scans. active: on a plan. none: no scans left (free used up, or plan expired). */
  state: "free" | "active" | "none";
  /** Why there are no scans left (state "none"). */
  reason?: "free_used" | "expired";
  canScan: boolean;
  /** Scans left (on a plan: before its fair-use limit, then 0); null = no limit. */
  scansLeft: number | null;
  /** On a plan: has used its whole fair-use limit. Scanning still works; the admin panel flags it. */
  limitReached: boolean;
  scansUsed: number;
  scanLimit: number | null;
  planName: string | null;
  expiresAt: string | null;
  freeScans: number;
  /** An unlimited account: scanning never runs out, and the app hides everything about plans and payments. */
  unlimited?: boolean;
};

export const DEFAULT_SETTINGS: Settings = { freeScans: 10 };

/** GST on a price (paise), rounded to the nearest paisa. */
export function priceWithGst(price: number, gstPercent: number) {
  const gst = Math.round((price * gstPercent) / 100);
  return { amount: price, gst, total: price + gst };
}

/** ₹3,999 or ₹4,718.82 */
export function formatRupees(paise: number): string {
  const r = paise / 100;
  return `₹${r.toLocaleString("en-IN", { minimumFractionDigits: Number.isInteger(r) ? 0 : 2, maximumFractionDigits: 2 })}`;
}

export class BillingError extends Error {}


const DAY_MS = 86400_000;

const PLAN_COLUMNS = {
  name: "name",
  description: "description",
  price: "price",
  gstPercent: "gst_percent",
  durationDays: "duration_days",
  scanLimit: "scan_limit",
  features: "features",
  active: "active",
} as const;

function toPlan(r: Row): Plan {
  return {
    id: r.id,
    name: r.name,
    ...(r.description != null ? { description: r.description } : {}),
    price: r.price,
    gstPercent: Number(r.gst_percent),
    durationDays: r.duration_days,
    scanLimit: r.scan_limit,
    features: r.features ?? [],
    active: r.active,
    created: iso(r.created),
    updated: iso(r.updated),
  };
}

function toAccount(r: Row | undefined): Account {
  if (!r) return { freeUsed: 0 };
  return {
    freeUsed: r.free_used,
    ...(r.unlimited ? { unlimited: true } : {}),
    ...(r.plan_id
      ? {
          subscription: {
            planId: r.plan_id,
            planName: r.plan_name,
            startedAt: iso(r.started_at),
            expiresAt: iso(r.expires_at),
            scanLimit: r.scan_limit,
            scansUsed: r.scans_used,
            source: r.source,
          },
        }
      : {}),
  };
}

function toPayment(r: Row): Payment {
  const p: Payment = {
    id: r.id,
    username: r.username,
    planId: r.plan_id,
    planName: r.plan_name,
    amount: r.amount,
    gst: r.gst,
    total: r.total,
    status: r.status,
    provider: r.provider,
    created: iso(r.created),
    userId: r.user_id ?? null,
  };
  if (r.link_id != null) p.linkId = r.link_id;
  if (r.link_url != null) p.linkUrl = r.link_url;
  if (r.provider_payment_id != null) p.providerPaymentId = r.provider_payment_id;
  if (r.paid_at != null) p.paidAt = iso(r.paid_at);
  if (r.gst_percent != null) p.gstPercent = Number(r.gst_percent);
  if (r.invoice_no != null) p.invoiceNo = r.invoice_no;
  if (r.provider_key != null) p.providerKey = r.provider_key;
  if (r.method != null) p.method = r.method;
  if (r.refunded) p.refunded = true;
  return p;
}

/** The seller's invoice details from the admin panel (prefix always set). */
async function readSeller(q: Sql): Promise<Partial<Seller> & { prefix: string }> {
  const [r] = await q.query("select value from settings where key = 'invoice'");
  return { ...(r?.value ?? {}), prefix: r?.value?.prefix || DEFAULT_PREFIX };
}

/** Fixes what the invoice prints (seller as set now, buyer as their account is now), once. */
async function freezeInvoice(q: Sql, paymentId: string, username: string, seller: Seller): Promise<InvoiceDetails> {
  const [u] = await q.query("select username, name, email, phone from users where username = $1", [username]);
  const buyer = { username, ...(u?.name ? { name: u.name } : {}), ...(u?.email ? { email: u.email } : {}), ...(u?.phone ? { phone: u.phone } : {}) };
  const details: InvoiceDetails = { seller, buyer };
  await q.query("update payments set invoice = $2::jsonb where id = $1 and invoice is null", [paymentId, JSON.stringify(details)]);
  return details;
}

async function readSettings(q: Sql): Promise<Settings> {
  const [r] = await q.query("select value from settings where key = 'billing'");
  return { ...DEFAULT_SETTINGS, ...(r?.value ?? {}) };
}

/** The user's account row, created if missing and locked until the transaction ends. */
async function lockAccount(q: Sql, username: string): Promise<Account> {
  await q.query("insert into accounts (username) values ($1) on conflict (username) do nothing", [username]);
  const [r] = await q.query("select * from accounts where username = $1 for update", [username]);
  return toAccount(r);
}

async function saveSubscription(q: Sql, username: string, sub: Subscription) {
  await q.query(
    `update accounts set plan_id = $2, plan_name = $3, started_at = $4, expires_at = $5, scan_limit = $6, scans_used = $7, source = $8
     where username = $1`,
    [username, sub.planId, sub.planName, sub.startedAt, sub.expiresAt, sub.scanLimit, sub.scansUsed, sub.source],
  );
}

export class BillingStore {
  constructor(private readonly db: Db) {}

  // ---------- Settings ----------

  settings(): Promise<Settings> {
    return readSettings(this.db);
  }

  async setSettings(changes: Partial<Settings>): Promise<Settings> {
    const [r] = await this.db.query(
      `insert into settings (key, value) values ('billing', $1::jsonb)
       on conflict (key) do update set value = settings.value || excluded.value returning value`,
      [JSON.stringify(changes)],
    );
    return { ...DEFAULT_SETTINGS, ...r.value };
  }

  // ---------- Plans ----------

  async plans(): Promise<Plan[]> {
    return (await this.db.query("select * from plans order by created, id")).map(toPlan);
  }

  async plan(id: string): Promise<Plan | undefined> {
    const [r] = await this.db.query("select * from plans where id = $1", [id]);
    return r ? toPlan(r) : undefined;
  }

  async createPlan(input: Omit<Plan, "id" | "created" | "updated">, now = new Date()): Promise<Plan> {
    const [r] = await this.db.query(
      `insert into plans (id, name, description, price, gst_percent, duration_days, scan_limit, features, active, created, updated)
       values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $10) returning *`,
      [
        `plan_${randomBytes(6).toString("hex")}`,
        input.name,
        input.description ?? null,
        input.price,
        input.gstPercent,
        input.durationDays,
        input.scanLimit,
        JSON.stringify(input.features),
        input.active,
        now.toISOString(),
      ],
    );
    return toPlan(r);
  }

  /** Changes only the fields given (description: undefined clears it). */
  async updatePlan(id: string, changes: Partial<Omit<Plan, "id" | "created" | "updated">>, now = new Date()): Promise<Plan | undefined> {
    const params: unknown[] = [id, now.toISOString()];
    const sets = ["updated = $2"];
    for (const [key, col] of Object.entries(PLAN_COLUMNS)) {
      if (!Object.prototype.hasOwnProperty.call(changes, key)) continue;
      const v = changes[key as keyof typeof changes];
      params.push(key === "features" ? JSON.stringify(v) : (v ?? null));
      sets.push(`${col} = $${params.length}${key === "features" ? "::jsonb" : ""}`);
    }
    const [r] = await this.db.query(`update plans set ${sets.join(", ")} where id = $1 returning *`, params);
    return r ? toPlan(r) : undefined;
  }

  /** Deletes a plan nobody has bought or been given. Others can only be hidden (active: false). */
  async deletePlan(id: string): Promise<boolean> {
    return this.db.tx(async (q) => {
      const [{ used }] = await q.query(
        `select exists(select 1 from payments where plan_id = $1 and status = 'paid')
             or exists(select 1 from accounts where plan_id = $1) as used`,
        [id],
      );
      if (used) throw new BillingError("Someone has bought or been given this plan, so it can't be deleted. Hide it instead.");
      return (await q.query("delete from plans where id = $1 returning id", [id])).length > 0;
    });
  }

  // ---------- Allowance ----------

  async account(username: string): Promise<Account> {
    const [r] = await this.db.query("select * from accounts where username = $1", [username]);
    return toAccount(r);
  }

  async accounts(): Promise<Record<string, Account>> {
    const out: Record<string, Account> = {};
    for (const r of await this.db.query("select * from accounts")) out[r.username] = toAccount(r);
    return out;
  }

  async status(username: string, now = new Date()): Promise<PlanStatus> {
    const [acct, settings] = await Promise.all([this.account(username), this.settings()]);
    return statusOf(acct, settings, now);
  }

  /**
   * Takes one scan from the user's allowance before the card is read. Returns what was charged, so
   * `refundScan` can give it back if reading fails; throws BillingError when there's nothing left.
   */
  async useScan(username: string, now = new Date()): Promise<"free" | "plan" | "unlimited"> {
    return this.db.tx(async (q) => {
      const acct = await lockAccount(q, username);
      if (acct.unlimited) return "unlimited"; // nothing to count
      const s = statusOf(acct, await readSettings(q), now);
      if (!s.canScan) throw new BillingError(noScansMessage(s));
      if (s.state === "active") {
        await q.query("update accounts set scans_used = scans_used + 1 where username = $1", [username]);
        return "plan";
      }
      await q.query("update accounts set free_used = free_used + 1 where username = $1", [username]);
      return "free";
    });
  }

  async refundScan(username: string, charged: "free" | "plan" | "unlimited") {
    if (charged === "unlimited") return;
    const col = charged === "plan" ? "scans_used" : "free_used";
    await this.db.query(`update accounts set ${col} = greatest(0, ${col} - 1) where username = $1`, [username]);
  }

  /**
   * Starts a plan for the user. If a plan is still running, the new one is added on top: its days start
   * when the current one ends and its scans are added to what's left.
   */
  async activate(username: string, planId: string, source: Subscription["source"], now = new Date()): Promise<Subscription> {
    return this.db.tx((q) => activateIn(q, username, planId, source, now));
  }

  /** Makes the user an unlimited account, or a normal one again (their free scans and plan are as they were). */
  async setUnlimited(username: string, unlimited: boolean): Promise<void> {
    await this.db.query(
      `insert into accounts (username, unlimited) values ($1, $2) on conflict (username) do update set unlimited = excluded.unlimited`,
      [username, unlimited],
    );
  }

  /** Ends the user's plan now (admin). They're left with whatever free scans they hadn't used. */
  async endPlan(username: string): Promise<boolean> {
    const rows = await this.db.query(
      `update accounts set plan_id = null, plan_name = null, started_at = null, expires_at = null, scan_limit = null,
         scans_used = 0, source = null
       where username = $1 and plan_id is not null returning username`,
      [username],
    );
    return rows.length > 0;
  }

  /** A removed user's allowance goes too (their payments stay, for the accounts). */
  async forget(username: string) {
    await this.db.query("delete from accounts where username = $1", [username]);
  }

  // ---------- Payments ----------

  /** All payments (or one user's, by their permanent id), oldest first. */
  async payments(userId?: string): Promise<Payment[]> {
    const rows = userId
      ? await this.db.query("select * from payments where user_id = $1 order by created", [userId])
      : await this.db.query("select * from payments order by created");
    return rows.map(toPayment);
  }

  /** Payments still waiting that were started before `before` (oldest first, at most `limit`). */
  async stalePayments(before: Date, limit = 20): Promise<Payment[]> {
    const rows = await this.db.query("select * from payments where status = 'created' and created < $1 order by created limit $2", [
      before.toISOString(),
      limit,
    ]);
    return rows.map(toPayment);
  }

  async payment(id: string): Promise<Payment | undefined> {
    const [r] = await this.db.query("select * from payments where id = $1", [id]);
    return r ? toPayment(r) : undefined;
  }

  async addPayment(p: Omit<Payment, "id" | "created" | "status">, now = new Date()): Promise<Payment> {
    const [r] = await this.db.query(
      `insert into payments (id, username, plan_id, plan_name, amount, gst, gst_percent, total, status, provider, link_id, link_url, created, provider_key, user_id)
       values ($1, $2, $3, $4, $5, $6, $7, $8, 'created', $9, $10, $11, $12, $13, $14) returning *`,
      [
        `pay_${randomBytes(8).toString("hex")}`,
        p.username,
        p.planId,
        p.planName,
        p.amount,
        p.gst,
        p.gstPercent ?? null,
        p.total,
        p.provider,
        p.linkId ?? null,
        p.linkUrl ?? null,
        now.toISOString(),
        p.providerKey ?? null,
        p.userId ?? null,
      ],
    );
    return toPayment(r);
  }

  /** What Razorpay says about a paid payment now. */
  async setPaymentDetails(id: string, method: string | undefined, refunded: boolean): Promise<void> {
    await this.db.query("update payments set method = coalesce($2, method), refunded = $3 where id = $1", [id, method ?? null, refunded]);
  }

  async updatePayment(id: string, changes: Partial<Pick<Payment, "linkId" | "linkUrl" | "status">>) {
    await this.db.query(
      `update payments set link_id = coalesce($2, link_id), link_url = coalesce($3, link_url), status = coalesce($4, status)
       where id = $1`,
      [id, changes.linkId ?? null, changes.linkUrl ?? null, changes.status ?? null],
    );
  }

  /**
   * Marks a payment paid, starts its plan and gives it the next invoice number, exactly once. Returns true if this
   * call activated it (false if it was already paid).
   */
  async markPaid(id: string, providerPaymentId: string | undefined, now = new Date()): Promise<boolean> {
    return this.db.tx(async (q) => {
      const [r] = await q.query("select * from payments where id = $1 for update", [id]);
      if (!r) throw new BillingError("Unknown payment.");
      if (r.status === "paid") return false;
      await q.query("update payments set status = 'paid', paid_at = $2, provider_payment_id = coalesce($3, provider_payment_id) where id = $1", [
        id,
        now.toISOString(),
        providerPaymentId ?? null,
      ]);
      // The buyer may have been removed meanwhile (and the username reused): only their own account gets the plan.
      const [owner] = await q.query("select id from users where username = $1", [r.username]);
      if (!r.user_id || owner?.id === r.user_id) await activateIn(q, r.username, r.plan_id, "payment", now, r.plan_name);
      // Next number in this financial year; the counter row is locked until commit, so numbers never repeat or skip.
      const seller = await readSeller(q);
      const fy = financialYear(now);
      const [{ last }] = await q.query(
        "insert into invoice_counters (fy, last) values ($1, 1) on conflict (fy) do update set last = invoice_counters.last + 1 returning last",
        [fy],
      );
      await q.query("update payments set invoice_no = $2 where id = $1", [id, formatInvoiceNo(seller.prefix, fy, last)]);
      if (sellerReady(seller)) await freezeInvoice(q, id, r.username, seller);
      return true;
    });
  }

  // ---------- Invoices ----------

  /** The seller's details for invoices (set on the admin Plans page). */
  invoiceSettings(): Promise<Partial<Seller> & { prefix: string }> {
    return readSeller(this.db);
  }

  async setInvoiceSettings(seller: Seller): Promise<void> {
    await this.db.query(
      "insert into settings (key, value) values ('invoice', $1::jsonb) on conflict (key) do update set value = excluded.value",
      [JSON.stringify(seller)],
    );
  }

  /**
   * A paid payment's invoice: its details as fixed when first issued (fixing them now if this is the first time),
   * or details: null while the seller's details aren't set up. Undefined if there's no such paid payment.
   */
  async invoice(paymentId: string): Promise<{ payment: Payment; details: InvoiceDetails | null } | undefined> {
    return this.db.tx(async (q) => {
      const [r] = await q.query("select * from payments where id = $1 and status = 'paid' for update", [paymentId]);
      if (!r?.invoice_no) return undefined;
      if (r.invoice) return { payment: toPayment(r), details: r.invoice as InvoiceDetails };
      const seller = await readSeller(q);
      if (!sellerReady(seller)) return { payment: toPayment(r), details: null };
      return { payment: toPayment(r), details: await freezeInvoice(q, paymentId, r.username, seller) };
    });
  }
}

async function activateIn(q: Sql, username: string, planId: string, source: Subscription["source"], now: Date, fallbackName?: string): Promise<Subscription> {
  const [r] = await q.query("select * from plans where id = $1", [planId]);
  const plan = r ? toPlan(r) : undefined;
  // A paid plan still starts even if the admin deleted it meanwhile (deleting is blocked once bought, but be safe).
  if (!plan && !fallbackName) throw new BillingError("No such plan.");
  const acct = await lockAccount(q, username);
  const sub = nextSubscription(acct.subscription, plan, planId, source, now, fallbackName);
  await saveSubscription(q, username, sub);
  return sub;
}

/** The plan after buying (or being given) `plan` on top of `cur`. */
function nextSubscription(
  cur: Subscription | undefined,
  plan: Plan | undefined,
  planId: string,
  source: Subscription["source"],
  now: Date,
  fallbackName?: string,
): Subscription {
  const durationDays = plan?.durationDays ?? 365;
  const limit = plan ? plan.scanLimit : null;
  const running = cur && Date.parse(cur.expiresAt) > now.getTime();
  const start = running ? Date.parse(cur.expiresAt) : now.getTime();
  return {
    planId,
    planName: plan?.name ?? fallbackName!,
    startedAt: running ? cur.startedAt : now.toISOString(),
    expiresAt: new Date(start + durationDays * DAY_MS).toISOString(),
    // Unused scans carry over; a plan without a limit makes the whole thing unlimited.
    scanLimit: running ? (cur.scanLimit === null || limit === null ? null : cur.scanLimit + limit) : limit,
    scansUsed: running ? cur.scansUsed : 0,
    source,
  };
}

export function statusOf(acct: Account, settings: Settings, now = new Date()): PlanStatus {
  const sub = acct.subscription;
  if (acct.unlimited)
    return {
      state: "active",
      unlimited: true,
      canScan: true,
      limitReached: false,
      scansLeft: null,
      scansUsed: 0,
      scanLimit: null,
      planName: null,
      expiresAt: null,
      freeScans: settings.freeScans,
    };
  const base = { freeScans: settings.freeScans, planName: sub?.planName ?? null, expiresAt: sub?.expiresAt ?? null };
  if (sub && Date.parse(sub.expiresAt) > now.getTime()) {
    // The limit is soft: past it the plan keeps working, and the user is only flagged.
    const left = sub.scanLimit === null ? null : Math.max(0, sub.scanLimit - sub.scansUsed);
    return {
      ...base,
      state: "active",
      canScan: true,
      limitReached: left === 0,
      scansLeft: left,
      scansUsed: sub.scansUsed,
      scanLimit: sub.scanLimit,
    };
  }
  // No plan, or it has ended: free scans that weren't used still count.
  const freeLeft = Math.max(0, settings.freeScans - acct.freeUsed);
  if (freeLeft > 0)
    return { ...base, state: "free", canScan: true, limitReached: false, scansLeft: freeLeft, scansUsed: acct.freeUsed, scanLimit: settings.freeScans };
  return {
    ...base,
    state: "none",
    reason: sub ? "expired" : "free_used",
    canScan: false,
    limitReached: false,
    scansLeft: 0,
    scansUsed: sub ? sub.scansUsed : acct.freeUsed,
    scanLimit: sub ? sub.scanLimit : settings.freeScans,
  };
}

export function noScansMessage(s: PlanStatus): string {
  if (s.reason === "expired") return "Your plan has ended. Buy a plan to keep scanning.";
  return `You've used your ${s.freeScans} free scans. Buy a plan to keep scanning.`;
}
