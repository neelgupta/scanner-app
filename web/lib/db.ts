/**
 * PostgreSQL: user accounts, plans, payments, each user's scan allowance, and usage counts for the dashboard.
 * Connection: DATABASE_URL in .env (postgres://user:password@localhost:5432/dbname).
 * Tables are created (and later changes applied) automatically on first use: see MIGRATIONS.
 * Scanned cards are not stored here; they go to each user's own Google Sheet.
 */
import pg from "pg";

export type Row = Record<string, any>;

/** Runs one query; the stores use this for everything. */
export interface Sql {
  query<T extends Row = Row>(text: string, params?: unknown[]): Promise<T[]>;
}

export interface Db extends Sql {
  /** Runs fn in one transaction: all of it is saved, or none of it (on any error). */
  tx<T>(fn: (q: Sql) => Promise<T>): Promise<T>;
  end(): Promise<void>;
}

/**
 * Schema changes, applied in order, each exactly once (recorded in schema_migrations).
 * Never edit one that has run on a real database: add a new one at the end.
 */
export const MIGRATIONS: string[] = [
  `
  create table users (
    username text primary key,
    name text,
    email text,
    phone text,
    admin boolean not null default false,
    salt text not null,
    hash text not null,
    created timestamptz not null default now(),
    password_changed timestamptz
  );

  create table settings (
    key text primary key,
    value jsonb not null
  );
  insert into settings (key, value) values ('stats_since', to_jsonb(now()));

  create table plans (
    id text primary key,
    name text not null,
    description text,
    price integer not null check (price >= 0),          -- before GST, in paise (₹1 = 100)
    gst_percent double precision not null,
    duration_days integer not null check (duration_days > 0),
    scan_limit integer,                                  -- soft (fair use); null = none
    features jsonb not null default '[]',
    active boolean not null default true,
    created timestamptz not null default now(),
    updated timestamptz not null default now()
  );

  -- Each user's allowance: free scans used, and their plan (plan_id null = none).
  create table accounts (
    username text primary key,
    free_used integer not null default 0,
    plan_id text,
    plan_name text,
    started_at timestamptz,
    expires_at timestamptz,
    scan_limit integer,
    scans_used integer not null default 0,
    source text check (source in ('payment', 'admin'))
  );

  -- Kept when a user or plan is removed, for the accounts.
  create table payments (
    id text primary key,
    username text not null,
    plan_id text not null,
    plan_name text not null,
    amount integer not null,                             -- paise, before GST
    gst integer not null,
    total integer not null,
    status text not null check (status in ('created', 'paid', 'expired', 'failed')),
    provider text not null,
    link_id text,
    link_url text,
    provider_payment_id text,
    created timestamptz not null default now(),
    paid_at timestamptz
  );
  create index payments_by_user on payments (username, created desc);

  create table usage_users (
    username text primary key,
    last_seen timestamptz,
    last_login timestamptz,
    last_scan timestamptz,
    total_scans integer not null default 0
  );

  create table usage_days (
    username text not null,
    day date not null,                                   -- the server's local calendar date
    scans integer not null default 0,
    scan_errors integer not null default 0,
    drafts integer not null default 0,
    logins integer not null default 0,
    requests integer not null default 0,
    primary key (username, day)
  );
  `,
  // 2: GST tax invoices. Numbers run in sequence per financial year (April–March, India time), e.g. NC/26-27/0001,
  // and are given when a payment is confirmed. Payments already paid get theirs now, in the order they were paid.
  `
  alter table payments add column gst_percent double precision;
  alter table payments add column invoice_no text unique;
  -- The seller's and buyer's details as printed, fixed when the invoice is first issued.
  alter table payments add column invoice jsonb;
  update payments set gst_percent = round(gst::numeric * 100 / nullif(amount, 0), 2)::double precision;

  create table invoice_counters (
    fy text primary key,                                 -- "26-27"
    last integer not null
  );

  with p as (
    select id, paid_at, (paid_at at time zone 'UTC') + interval '330 minutes' as ist from payments where status = 'paid'
  ), f as (
    select id, paid_at,
      case when extract(month from ist) >= 4 then extract(year from ist)::int else extract(year from ist)::int - 1 end as s
    from p
  ), n as (
    select id, lpad((s % 100)::text, 2, '0') || '-' || lpad(((s + 1) % 100)::text, 2, '0') as fy,
      row_number() over (partition by s order by paid_at, id) as k
    from f
  )
  update payments set invoice_no = 'NC/' || n.fy || '/' || lpad(n.k::text, 4, '0') from n where payments.id = n.id;

  insert into invoice_counters (fy, last)
    select split_part(invoice_no, '/', 2), count(*) from payments where invoice_no is not null group by 1;
  `,
  // 3: every AI call (OCR, OpenAI, Gemini): who, what for, which model, how much, how long, cost. See lib/aiUsage.ts.
  `
  create table ai_usage (
    id bigserial primary key,
    at timestamptz not null default now(),
    username text,                                       -- null when not from a logged-in request
    purpose text not null,                               -- 'scan' or 'draft'
    provider text not null,                              -- 'azure-ocr', 'openai', 'gemini'
    model text not null,
    pages integer not null default 0,                    -- OCR pages
    images integer not null default 0,                   -- photos sent to the model
    input_tokens integer not null default 0,
    output_tokens integer not null default 0,
    duration_ms integer not null,
    ok boolean not null,
    error text,
    cost_usd double precision                            -- estimate from the price list; null if unknown
  );
  create index ai_usage_at on ai_usage (at);
  create index ai_usage_user on ai_usage (username, at);
  `,
  // 4: which Razorpay key (account) made each payment link, so links from old keys are never reused.
  `
  alter table payments add column provider_key text;
  `,
  // 5: profile photos (256×256 JPEG), kept apart from users so the per-request login check stays small.
  `
  create table user_photos (
    username text primary key references users (username) on delete cascade,
    image bytea not null,
    updated timestamptz not null default now()
  );
  create index users_email on users (lower(email));
  `,
  // 6: "Continue with Google": the Google account (its stable id, "sub") linked to each user.
  `
  alter table users add column google_sub text unique;
  `,
  // 7: a permanent id per user. Payments and AI calls are kept after a user is removed (for the accounts), so they
  // point at the id: a new user who reuses the username doesn't get the old one's history. Existing rows are linked
  // only when made after the user was created (so a removed user's rows stay with nobody).
  `
  alter table users add column id uuid not null default gen_random_uuid();
  create unique index users_id on users (id);

  alter table payments add column user_id uuid;
  update payments p set user_id = u.id from users u where u.username = p.username and p.created >= u.created;
  create index payments_user_id on payments (user_id, created);

  alter table ai_usage add column user_id uuid;
  update ai_usage a set user_id = u.id from users u where u.username = a.username and a.at >= u.created;
  create index ai_usage_user_id on ai_usage (user_id, at);
  `,
  // 8: removing a user is a soft delete: they can't log in, but everything about them stays (usage, AI calls, plan,
  // payments) so totals stay right, and they can be restored. Their username stays reserved.
  `
  alter table users add column removed_at timestamptz;
  alter table users add column removed_email text;
  `,
  // 9: every card a user saves is kept here (details and photos), whether or not they've connected Google Drive.
  // "drive" says whether it's in their Google Sheet yet; the app syncs not_synced cards once Drive is connected.
  // Deleting a card in the app only hides it (deleted_at), so the data stays.
  `
  create table cards (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null,
    created timestamptz not null default now(),
    updated timestamptz not null default now(),
    record jsonb not null,
    front bytea,
    back bytea,
    drive text not null default 'not_synced' check (drive in ('synced', 'not_synced')),
    synced_at timestamptz,
    deleted_at timestamptz
  );
  create index cards_user on cards (user_id, created desc);
  `,
  // 10: every scan is stored as it's read (POST /scan), so cards from every app version reach the database.
  // saved_at: when the user saved it in the app (null: only scanned, e.g. an older app that saves to the Sheet itself,
  // or a scan the user discarded). Cards made before this were all saved in the app.
  `
  alter table cards add column saved_at timestamptz;
  update cards set saved_at = created;
  create index cards_created on cards (created desc);
  `,
  // 11: staff: app users an admin lets into the admin panel to look around (no plans, settings or removing users).
  `
  alter table users add column staff boolean not null default false;
  `,
  // 12: email templates (up to 5 per user) sent from the user's own Gmail when they save a card: right away ("auto")
  // or at a time of day ("scheduled"). gmail_accounts keeps the Gmail sign-in (refresh token, encrypted); email_outbox
  // is every email to send or sent, one per card and template.
  `
  create table email_templates (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null,
    title text not null,
    subject text not null,
    body text not null,
    active boolean not null default true,
    event text,
    mode text not null check (mode in ('auto', 'scheduled')),
    send_time text,
    tz text not null default 'Asia/Kolkata',
    created timestamptz not null default now(),
    updated timestamptz not null default now()
  );
  create index email_templates_user on email_templates (user_id);

  create table email_attachments (
    id uuid primary key default gen_random_uuid(),
    template_id uuid not null references email_templates (id) on delete cascade,
    filename text not null,
    mime text not null,
    size integer not null,
    data bytea not null,
    created timestamptz not null default now()
  );
  create index email_attachments_template on email_attachments (template_id);

  create table gmail_accounts (
    user_id uuid primary key,
    email text not null,
    refresh_token text not null,
    connected_at timestamptz not null default now()
  );

  create table email_outbox (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null,
    template_id uuid references email_templates (id) on delete set null,
    card_id uuid not null,
    to_email text not null,
    to_name text,
    subject text not null,
    body text not null,
    send_at timestamptz not null,
    status text not null check (status in ('waiting_gmail', 'pending', 'sending', 'sent', 'failed', 'cancelled')),
    error text,
    attempts integer not null default 0,
    sent_at timestamptz,
    created timestamptz not null default now(),
    unique (card_id, template_id)
  );
  create index email_outbox_due on email_outbox (status, send_at);
  create index email_outbox_user on email_outbox (user_id, created desc);
  `,
  // 13: a template can be sent to a card more than once (sent again by hand from the chat); the automatic one still
  // goes once per card (checked when it's queued).
  `
  alter table email_outbox drop constraint email_outbox_card_id_template_id_key;
  create index email_outbox_card on email_outbox (card_id, created desc);
  `,
  // 14: what an email actually went out with: the Gmail address it was sent from and the files attached then
  // (the template's files can change later).
  `
  alter table email_outbox add column from_email text;
  alter table email_outbox add column attachments jsonb;
  update email_outbox o set from_email = g.email from gmail_accounts g
   where g.user_id = o.user_id and o.status = 'sent' and o.error is null;
  `,
  // 15: "manual" templates: never sent on their own, only when the user sends one (chat or contact page).
  `
  alter table email_templates drop constraint if exists email_templates_mode_check;
  alter table email_templates add constraint email_templates_mode_check check (mode in ('auto', 'scheduled', 'manual'));
  `,
  // 16: buttons in template emails ({label, url}, up to 3) and who clicked them. Each email keeps its buttons as they
  // were sent and the server address its links point to (link_base); a click goes to /email/click/<email>/<n>, is
  // written to email_clicks, and the person is sent on to the button's link.
  `
  alter table email_templates add column buttons jsonb not null default '[]';
  alter table email_outbox add column buttons jsonb;
  alter table email_outbox add column link_base text;
  create table email_clicks (
    id uuid primary key default gen_random_uuid(),
    outbox_id uuid not null references email_outbox (id) on delete cascade,
    button integer not null,
    clicked_at timestamptz not null default now(),
    user_agent text
  );
  create index email_clicks_outbox on email_clicks (outbox_id, button);
  `,
  // 17: each user's events ("Saving to": the conference or expo new cards are saved under), so the list survives a
  // reinstall and is the same on every phone. Starts with the events of the cards already saved.
  `
  create table events (
    user_id uuid not null,
    name text not null,
    created timestamptz not null default now(),
    last_used timestamptz not null default now(),
    primary key (user_id, name)
  );
  create index events_recent on events (user_id, last_used desc);
  insert into events (user_id, name, created, last_used)
    select user_id, btrim(record->>'Event'), min(created), max(coalesce(saved_at, created))
    from cards
    where deleted_at is null and coalesce(btrim(record->>'Event'), '') <> ''
    group by 1, 2
  on conflict do nothing;
  `,
  // 18: the event new cards are saved under now (at most one per user; none: "No event"), the same on every phone.
  `
  alter table events add column current boolean not null default false;
  create unique index events_one_current on events (user_id) where current;
  `,
  // 19: "My network": where each user who turned it on was last seen (a row = on; turning it off removes the row),
  // so app users near each other can find one another on a map. `phone` is the WhatsApp number they share (their
  // My card number, kept on the phone); without one, their account's mobile number is used.
  `
  create table network (
    user_id uuid primary key,
    lat double precision not null check (lat between -90 and 90),
    lng double precision not null check (lng between -180 and 180),
    phone text,
    updated timestamptz not null default now()
  );
  create index network_lat on network (lat);
  `,
  // 20: system email, set up by the admin (Email in the admin panel; see lib/mailShared.ts and lib/mailSend.ts).
  // mail_accounts: the mailboxes NoKard sends from (SMTP, or Gmail connected with OAuth); secrets are encrypted.
  // mail_templates: what is sent, by category; mail_routing_rules: which mailbox sends a category, and when;
  // mail_scheduled: emails waiting for their time; mail_logs: one row per attempt; mail_triggers: automatic emails
  // already sent (plan ending, plan ended…), so each goes once.
  `
  create table mail_accounts (
    id uuid primary key default gen_random_uuid(),
    auth_type text not null default 'smtp' check (auth_type in ('smtp', 'oauth_google')),
    label text not null,
    from_name text,
    from_email text not null,
    smtp_host text,
    smtp_port integer,
    smtp_user text,
    smtp_pass text,                                      -- encrypted ("iv.tag.data", base64)
    google_refresh_token text,                           -- encrypted
    active boolean not null default true,
    last_used_at timestamptz,
    created_by text,
    created timestamptz not null default now(),
    updated timestamptz not null default now()
  );
  create index mail_accounts_rotation on mail_accounts (active, last_used_at nulls first);
  create unique index mail_accounts_google on mail_accounts (lower(from_email)) where auth_type = 'oauth_google';

  create table mail_templates (
    id uuid primary key default gen_random_uuid(),
    name text not null,
    category text not null,
    subject text not null,
    body text not null,                                  -- built from the blocks on save; used when there are none
    blocks jsonb not null default '[]',
    reply_to text,
    default_cc text,
    default_bcc text,
    footer text,
    attach_invoice boolean not null default false,       -- plan_purchased: attach the payment's GST invoice PDF
    published boolean not null default false,
    created_by text,
    created timestamptz not null default now(),
    updated timestamptz not null default now()
  );
  create index mail_templates_category on mail_templates (category, published, updated desc);

  create table mail_template_files (
    id uuid primary key default gen_random_uuid(),
    template_id uuid not null references mail_templates (id) on delete cascade,
    filename text not null,
    mime text not null,
    size integer not null,
    data bytea not null,
    created timestamptz not null default now()
  );
  create index mail_template_files_template on mail_template_files (template_id);

  -- Pictures for image blocks, served at /mail-image/<id> (emails link to them, so they're public).
  create table mail_images (
    id uuid primary key default gen_random_uuid(),
    template_id uuid references mail_templates (id) on delete set null,
    mime text not null,
    data bytea not null,
    created timestamptz not null default now()
  );

  create table mail_routing_rules (
    id uuid primary key default gen_random_uuid(),
    event_type text not null unique,
    mail_account_id uuid references mail_accounts (id) on delete set null,
    timing jsonb not null default '{"mode":"immediate"}',
    active boolean not null default true,
    created_by text,
    created timestamptz not null default now(),
    updated timestamptz not null default now()
  );

  create table mail_scheduled (
    id uuid primary key default gen_random_uuid(),
    event_type text not null,
    rule_id uuid,
    mail_account_id uuid,
    to_email text not null,
    subject text not null,
    html text not null,
    cc text,
    bcc text,
    reply_to text,
    attachments jsonb not null default '[]',             -- [{filename, contentType, content (base64)}]
    send_at timestamptz not null,
    status text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed')),
    error text,
    username text,
    payment_id text,
    template_id uuid,
    sent_by text,
    created timestamptz not null default now(),
    sent_at timestamptz
  );
  create index mail_scheduled_due on mail_scheduled (status, send_at);

  create table mail_logs (
    id uuid primary key default gen_random_uuid(),
    event_type text not null,
    mail_account_id uuid,
    mail_account_label text,
    mail_account_from_email text,
    to_email text not null,
    subject text not null,
    status text not null check (status in ('sent', 'failed')),
    message_id text,
    error text,
    sent_at timestamptz not null default now(),
    scheduled_email_id uuid,
    sent_by text,
    username text,
    payment_id text,
    template_id uuid,
    resend_payload jsonb,                                -- failed sends only: html, cc, bcc, replyTo, attachments
    has_resend_payload boolean not null default false,
    resent_from_log_id uuid,
    resent_log_id uuid,
    resent_at timestamptz
  );
  create index mail_logs_sent on mail_logs (sent_at desc);
  create index mail_logs_status on mail_logs (status, sent_at desc);

  create table mail_triggers (
    key text primary key,
    at timestamptz not null default now()
  );
  `,
  // 21: Ask Nitya chats, one row per message, by user and card (card_key: the card's id, or for a card not on the
  // server a key the phone makes), so a chat is still there after closing the app or on another phone.
  `
  create table nitya_messages (
    id bigserial primary key,
    user_id uuid not null,
    card_key text not null,
    role text not null check (role in ('user', 'nitya')),
    text text not null,
    sources jsonb not null default '[]',
    searched jsonb not null default '[]',
    off_topic boolean not null default false,
    created timestamptz not null default now()
  );
  create index nitya_messages_chat on nitya_messages (user_id, card_key, id);
  `,
  // 22: web searches per AI call (Ask Nitya), billed per search on top of tokens. Ask calls made with gpt-5.4-mini
  // before it was in the price list are given their token cost (their searches weren't counted). Written to run safely
  // more than once: another branch used number 22 on a shared database, so this may have to run again under a later
  // number when the branches are merged.
  `
  alter table ai_usage add column if not exists searches integer not null default 0;
  update ai_usage set cost_usd = (input_tokens * 0.75 + output_tokens * 4.5) / 1e6
    where cost_usd is null and (model = 'gpt-5.4-mini' or model like 'gpt-5.4-mini-%');
  `,
  // 23: roles for the web panel (see lib/roles.ts): per page View / Create / Edit / Delete, and own or all users' data.
  // "User" is the default role (accounts with no role picked); today's staff move to a "Staff" role with what staff
  // could do. Permissions are stored as a list like ["cards.view", "cards.all"] (lib/permissions.ts toList).
  // The roles-and-user-portal branch shares this database and may already have made the roles table and users.role_id
  // (with a "Staff" role): this works with that table, adds what's missing, and is safe to run more than once. The old
  // staff column is left in place (unused) for the same reason.
  `
  create table if not exists roles (
    id uuid primary key default gen_random_uuid(),
    name text not null,
    description text,
    permissions jsonb not null default '[]',
    created timestamptz not null default now()
  );
  alter table roles add column if not exists is_default boolean not null default false;
  create unique index if not exists roles_name on roles (lower(name));
  create unique index if not exists roles_one_default on roles (is_default) where is_default;

  -- The default role: an existing "User" role becomes it, or one is made.
  update roles set is_default = true
    where lower(name) = 'user' and not exists (select 1 from roles where is_default);
  insert into roles (name, description, permissions, is_default)
    select 'User', 'Every account gets this role unless it is given another one.',
      '["dashboard.view", "cards.view", "ai.view"]', true
    where not exists (select 1 from roles where is_default);

  -- Staff: what staff could do (everyone's data, add and edit users) plus sharing the app. Made if missing, and the
  -- other branch's Staff role (its exact original permissions) is brought to the new meaning.
  insert into roles (name, description, permissions)
    select 'Staff', 'Sees everyone''s data, adds users and edits their details. Shares the app from the mobile app.',
      '["dashboard.view", "dashboard.all", "cards.view", "cards.all", "ai.view", "ai.all", "users.view", "users.create", "users.edit", "shareApp.view"]'
    where not exists (select 1 from roles where lower(name) = 'staff');
  update roles set
      description = 'Sees everyone''s data, adds users and edits their details. Shares the app from the mobile app.',
      permissions = '["dashboard.view", "dashboard.all", "cards.view", "cards.all", "ai.view", "ai.all", "users.view", "users.create", "users.edit", "shareApp.view"]'
    where lower(name) = 'staff'
      and permissions = '["dashboard.view", "users.view", "users.create", "users.edit", "cards.view", "ai.view"]'::jsonb;

  alter table users add column if not exists role_id uuid references roles (id) on delete set null;
  update users set role_id = (select id from roles where lower(name) = 'staff')
    where staff and role_id is null and not admin;
  `,
  // 24: Ask Nitya's research about a card (it opens with it; no chat): the business and the person, as found on the
  // web, one per user and card, replaced on "Research again". "if not exists": safe on a shared database.
  `
  create table if not exists nitya_research (
    user_id uuid not null,
    card_key text not null,
    business jsonb not null,
    person jsonb,
    created timestamptz not null default now(),
    primary key (user_id, card_key)
  );
  `,
  // 25: a user who deleted their own account from the app: their personal data is erased and the account can't be
  // restored (an admin's removal, removed_at alone, can be).
  `
  alter table users add column if not exists self_deleted_at timestamptz;
  `,
  // 26: user activity (admin panel → User activity): each step a user takes, for support to see where people stop.
  // kind: screen (a page opened in the app or web panel), action (something done), note (support's note about the
  // user). No card contents: names and screens only, and small details (e.g. how they logged in).
  `
  create table if not exists user_activity (
    id bigserial primary key,
    user_id uuid not null,
    username text not null,
    at timestamptz not null default now(),
    kind text not null check (kind in ('screen', 'action', 'note')),
    name text not null,
    screen text,
    channel text not null default 'app' check (channel in ('app', 'web', 'support')),
    app_version text,
    detail jsonb
  );
  create index if not exists user_activity_user on user_activity (user_id, at desc);
  create index if not exists user_activity_at on user_activity (at desc);
  `,
  // 27: unlimited accounts (set by an admin): scanning never runs out, and the app and legal pages show nothing about
  // plans or payments to them.
  `
  alter table accounts add column if not exists unlimited boolean not null default false;
  `,
  // 28: push notifications (Firebase Cloud Messaging). push_tokens: the phones to notify, per user. network.km: the
  // distance each user chose, so the server knows who to tell when someone new becomes active nearby. push_log: who
  // was told about whom, so nobody is told about the same person twice in a day or flooded.
  `
  alter table network add column if not exists km integer not null default 5;
  create table if not exists push_tokens (
    token text primary key,
    user_id uuid not null,
    platform text,
    updated timestamptz not null default now()
  );
  create index if not exists push_tokens_user on push_tokens (user_id);
  create table if not exists push_log (
    id bigserial primary key,
    recipient_id uuid not null,
    newcomer_id uuid not null,
    at timestamptz not null default now()
  );
  create index if not exists push_log_recipient on push_log (recipient_id, at desc);
  `,
  // Notification templates (title and text with {{variables}}) the admin sends to chosen users from the Users page.
  `
  create table if not exists push_templates (
    id uuid primary key default gen_random_uuid(),
    name text not null,
    title text not null,
    body text not null,
    created_by text,
    created timestamptz not null default now(),
    updated timestamptz not null default now()
  );
  `,
  // OpenAI input tokens served from its cache (billed at a discount), so the cost estimate is closer to the bill.
  `
  alter table ai_usage add column if not exists cached_tokens integer not null default 0;
  `,
  // Login protection (lib/securityStore.ts): failed tries for the limits, the login log, and admins' two-step login
  // (the authenticator secret encrypted, backup codes hashed).
  `
  create table if not exists login_attempts (
    id bigserial primary key,
    key text not null,
    at timestamptz not null default now()
  );
  create index if not exists login_attempts_key on login_attempts (key, at);
  create table if not exists login_events (
    id bigserial primary key,
    at timestamptz not null default now(),
    username text not null,
    ip text not null,
    ok boolean not null,
    reason text not null
  );
  create index if not exists login_events_user on login_events (username, at desc);
  create table if not exists user_mfa (
    user_id uuid primary key,
    secret text not null,
    enabled boolean not null default false,
    backup_codes jsonb not null default '[]',
    last_step bigint not null default 0,
    created timestamptz not null default now()
  );
  `,
  // Email verification (lib/emailCodes.ts). Accounts already proved by Google, and admins, count as verified.
  `
  alter table users add column if not exists email_verified_at timestamptz;
  update users set email_verified_at = now() where email_verified_at is null and email is not null and (google_sub is not null or admin);
  create table if not exists email_codes (
    purpose text not null,
    email text not null,
    code_hash text not null,
    attempts integer not null default 0,
    expires_at timestamptz not null,
    primary key (purpose, email)
  );
  `,
  // Sign-up with only email and password: username_auto marks a username made from the email, and login_name is the
  // one the user picks later (Complete your profile). The account's own username never changes.
  // Event visitor forms: an event may have a form (form_id is its public link) that visitors fill in.
  `
  alter table users add column if not exists username_auto boolean not null default false;
  alter table users add column if not exists login_name text;
  create unique index if not exists users_login_name on users (login_name);
  alter table events add column if not exists form_id text;
  alter table events add column if not exists fields jsonb;
  create unique index if not exists events_form on events (form_id);
  create table if not exists event_responses (
    id bigserial primary key,
    user_id uuid not null,
    form_id text not null,
    answers jsonb not null,
    created timestamptz not null default now()
  );
  create index if not exists event_responses_form on event_responses (form_id, created desc);
  `,
  // How a payment was made (Razorpay's "upi", "card", "netbanking"…) and whether it was refunded, for the app's
  // Purchase history filters.
  `
  alter table payments add column method text;
  alter table payments add column refunded boolean not null default false;
  `,
  // Whether a visitor's answers have been made into a contact (a card) yet.
  `
  alter table event_responses add column carded boolean not null default false;
  `,
];

/** Applies the migrations that haven't run yet. Safe if two servers start at once (advisory lock). */
async function migrate(db: Omit<Db, "end">) {
  await db.tx(async (q) => {
    await q.query("select pg_advisory_xact_lock(727274)");
    await q.query("create table if not exists schema_migrations (version integer primary key, applied timestamptz not null default now())");
    const [{ v }] = await q.query<{ v: number }>("select coalesce(max(version), 0)::int as v from schema_migrations");
    for (let i = v; i < MIGRATIONS.length; i++) {
      await q.query(MIGRATIONS[i]);
      await q.query("insert into schema_migrations (version) values ($1)", [i + 1]);
    }
  });
}

/** Wraps a raw connection so the first query brings the tables up to date. */
export function withMigrations(raw: Db): Db {
  let ready: Promise<void> | null = null;
  const ensure = () =>
    (ready ??= migrate(raw).catch((e) => {
      ready = null; // try again on the next request (e.g. Postgres wasn't up yet)
      throw e;
    }));
  return {
    async query(text, params) {
      await ensure();
      return raw.query(text, params);
    },
    async tx(fn) {
      await ensure();
      return raw.tx(fn);
    },
    end: () => raw.end(),
  };
}

/** A connection pool to DATABASE_URL, with the tables brought up to date on the first query. */
export function postgres(url: string): Db {
  return withMigrations(postgresPool(url));
}

/**
 * The bare connection pool (no migrations). The server keeps one across dev reloads; it wraps it in
 * withMigrations again each time this file changes, so new migrations run without a restart.
 */
export function postgresPool(url: string): Db {
  let pool: pg.Pool | null = null;
  const get = () => {
    if (!url) throw new Error("DATABASE_URL is not set in web/.env (e.g. postgres://user:password@localhost:5432/nocard).");
    if (!pool) {
      pool = new pg.Pool({ connectionString: url, max: 10 });
      // A dropped idle connection must not crash the server; the pool replaces it.
      pool.on("error", (e) => console.warn(`Database connection lost: ${e.message}`));
    }
    return pool;
  };
  return {
    async query(text, params) {
      return (await get().query(text, params as unknown[])).rows;
    },
    async tx(fn) {
      const client = await get().connect();
      try {
        await client.query("begin");
        const result = await fn({ query: async (text, params) => (await client.query(text, params as unknown[])).rows });
        await client.query("commit");
        return result;
      } catch (e) {
        await client.query("rollback").catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    },
    async end() {
      await pool?.end();
      pool = null;
    },
  };
}

/** Postgres returns timestamps as Date; the app passes ISO strings around. */
export const iso = (v: unknown): string => (v instanceof Date ? v.toISOString() : String(v));
export const isoOrUndef = (v: unknown): string | undefined => (v == null ? undefined : iso(v));

/** Postgres error code for a duplicate key. */
export const isDuplicate = (e: unknown) => (e as { code?: string })?.code === "23505";
