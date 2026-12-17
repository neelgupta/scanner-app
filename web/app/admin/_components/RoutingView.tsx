"use client";

/**
 * Email → Routing: "emails of this category go from this mailbox, at this time". Optional: without a rule a category
 * goes right away, from the mailboxes in turn. One rule per category.
 */
import { SearchSelect } from "./SearchSelect";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { CATEGORIES, categoryLabel, isAuto, timingSummary } from "@/lib/mailShared";
import { api } from "./client";
import { Dialog, type DialogSpec } from "./Dialog";
import { EmailHeader, ICON, Modal, type RoutingRule, Svg, Toggle, useEmailPerms, useFail } from "./emailClient";

type Option = { id: string; label: string; fromEmail: string; authType: string };

export default function RoutingView() {
  const fail = useFail();
  const perm = useEmailPerms();
  const [rules, setRules] = useState<RoutingRule[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<RoutingRule | "new" | null>(null);
  const [dialog, setDialog] = useState<DialogSpec | null>(null);

  const load = useCallback(async () => {
    try {
      setRules((await api<{ rules: RoutingRule[] }>("GET", "/admin/api/email-routing-rules")).rules);
      setError(null);
    } catch (e) {
      setError(fail(e));
    }
  }, [fail]);

  useEffect(() => {
    void load();
  }, [load]);

  async function setActive(r: RoutingRule, active: boolean) {
    setRules((rs) => rs && rs.map((x) => (x.id === r.id ? { ...x, active } : x)));
    try {
      await api("PATCH", `/admin/api/email-routing-rules/${r.id}/active`, { active });
    } catch (e) {
      setError(fail(e));
      void load();
    }
  }

  function remove(r: RoutingRule) {
    setDialog({
      title: `Delete the rule for ${categoryLabel(r.eventType)}?`,
      message: "These emails will go right away, from the mailboxes in turn. Emails already scheduled by it still go at their time.",
      confirmLabel: "Delete",
      danger: true,
      onConfirm: async () => {
        try {
          await api("DELETE", `/admin/api/email-routing-rules/${r.id}`);
          await load();
        } catch (e) {
          return fail(e);
        }
      },
    });
  }

  const count = rules ? `${rules.length} rule${rules.length === 1 ? "" : "s"}` : "Rules";

  return (
    <>
      <EmailHeader
        title="Email routing"
        sub={`${count}: decide which account sends each category, and when. Without a rule, emails go right away from the active mailboxes in turn.`}
        action={
          perm.create && (
            <button className="primary btn-icon" onClick={() => setEditing("new")}>
              <Svg d={ICON.plus} /> Add rule
            </button>
          )
        }
      />
      {error && <p className="error">{error}</p>}
      {!rules && !error && <p className="center">Loading…</p>}
      {rules && !rules.length && (
        <div className="acct-empty">
          <span className="acct-icon big">
            <Svg d={ICON.send} size={22} />
          </span>
          <strong>No routing rules yet</strong>
          <span className="muted">Every email goes right away, from the active mailboxes in turn.</span>
          {perm.create && (
            <button className="primary btn-icon" onClick={() => setEditing("new")}>
              <Svg d={ICON.plus} /> Add rule
            </button>
          )}
        </div>
      )}
      <div className="acct-list">
        {rules?.map((r) => {
          const a = r.mailAccount;
          const warn = !a ? "Mailbox deleted: these emails use the others in turn." : !a.active ? "This mailbox is off: these emails use the others in turn." : null;
          return (
            <article key={r.id} className={r.active ? "acct" : "acct off"}>
              <span className="acct-icon green">
                <Svg d={ICON.send} size={18} />
              </span>
              <div className="acct-main">
                <div className="acct-title">
                  {isAuto(r.eventType) && (
                    <span className="bolt" title="Sent automatically">
                      ⚡
                    </span>
                  )}
                  <strong>{categoryLabel(r.eventType)}</strong>
                  {r.active ? (
                    <span className="pill green">
                      <Svg d={ICON.check} size={13} /> Active
                    </span>
                  ) : (
                    <span className="pill">
                      <Svg d={ICON.circle} size={13} /> Disabled
                    </span>
                  )}
                </div>
                <div className="acct-sub with-icons">
                  {a ? (a.label || a.fromEmail) : "No mailbox"} · <Svg d={ICON.clock} size={13} /> {timingSummary(r.timing)}
                </div>
                {warn && <div className="acct-test bad">{warn}</div>}
              </div>
              <div className="acct-actions">
                <Toggle on={r.active} label={`Rule for ${categoryLabel(r.eventType)} active`} disabled={!perm.edit} onChange={(on) => setActive(r, on)} />
                {perm.edit && (
                  <button className="icon-btn ghost" title="Edit" aria-label={`Edit the rule for ${categoryLabel(r.eventType)}`} onClick={() => setEditing(r)}>
                    <Svg d={ICON.pencil} />
                  </button>
                )}
                {perm.del && (
                  <button className="icon-btn ghost danger" title="Delete" aria-label={`Delete the rule for ${categoryLabel(r.eventType)}`} onClick={() => remove(r)}>
                    <Svg d={ICON.trash} />
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>
      <p className="muted small-line">
        Who sends, in order: the mailbox a feature asks for, then this rule&apos;s, then the active mailboxes in turn, then the server default in web/.env.
      </p>
      {editing && (
        <RuleForm
          rule={editing === "new" ? null : editing}
          taken={(rules ?? []).filter((r) => editing === "new" || r.id !== editing.id).map((r) => r.eventType)}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void load();
          }}
        />
      )}
      {dialog && <Dialog spec={dialog} onClose={() => setDialog(null)} />}
    </>
  );
}

function RuleForm({ rule, taken, onClose, onSaved }: { rule: RoutingRule | null; taken: string[]; onClose: () => void; onSaved: () => void }) {
  const fail = useFail();
  const free = CATEGORIES.filter((c) => !taken.includes(c.value));
  const [eventType, setEventType] = useState<string>(rule?.eventType ?? "");
  const [accountId, setAccountId] = useState(rule?.mailAccountId ?? "");
  const [options, setOptions] = useState<Option[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<{ accounts: Option[] }>("GET", "/admin/api/email-routing-rules/sender-options").then(
      (r) => {
        setOptions(r.accounts);
        setAccountId((id) => (r.accounts.some((a) => a.id === id) ? id : ""));
      },
      (e) => setError(fail(e)),
    );
  }, [fail]);

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body = { eventType, mailAccountId: accountId, timing: rule?.timing ?? { mode: "immediate" }, active: rule?.active ?? true };
      if (rule) await api("PUT", `/admin/api/email-routing-rules/${rule.id}`, body);
      else await api("POST", "/admin/api/email-routing-rules", body);
      onSaved();
    } catch (err) {
      setError(fail(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={rule ? `Edit rule: ${categoryLabel(rule.eventType)}` : "Add routing rule"}
      sub="When an email of this category goes out, it's sent from the chosen account."
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <button type="button" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" form="rule-form" className="primary" disabled={busy || !eventType || !accountId}>
            {busy ? "Saving…" : rule ? "Save" : "Add rule"}
          </button>
        </>
      }
    >
      <form id="rule-form" className="modal-body" onSubmit={save}>
        <div className="field-block">
          <span className="field-label">Category</span>
          <SearchSelect
            block
            label="Category"
            emptyText={free.length ? "Select a category" : "Every category has a rule"}
            placeholder="Search categories…"
            noOptions="Every category already has a rule"
            value={eventType}
            options={free.map((c) => ({ value: c.value, label: `${c.group === "auto" ? "⚡ " : ""}${c.label}`, sub: c.group === "auto" ? "Automatic" : "Sent by hand" }))}
            onChange={setEventType}
          />
          <span className="hint">
            Same categories as Email templates. Every email NoKard sends is tagged with one before it goes out, so a rule here applies to every email in that category.
          </span>
        </div>
        <div className="field-block">
          <span className="field-label">Send from</span>
          <SearchSelect
            block
            label="Send from"
            emptyText={!options ? "Loading accounts…" : options.length ? "Select a connected account" : "No active mailbox"}
            placeholder="Search accounts…"
            noOptions="No active mailbox: add or turn one on in Mail accounts"
            value={accountId}
            options={(options ?? []).map((a) => ({ value: a.id, label: a.label, sub: a.fromEmail }))}
            onChange={setAccountId}
          />
        </div>
        {error && <p className="error">{error}</p>}
      </form>
    </Modal>
  );
}
