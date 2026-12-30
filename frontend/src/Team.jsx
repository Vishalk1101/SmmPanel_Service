import { useEffect, useState, useCallback } from "react";
import { jbody, fmtFullIST } from "./api.js";
import ConfirmDialog from "./ConfirmDialog.jsx";

// Superadmin only: create admins (temporary password shown once), reset passwords, switch accounts on or off.
export default function Team({ request, me }) {
  const [users, setUsers] = useState([]); const [email, setEmail] = useState("");
  const [msg, setMsg] = useState(null); const [creds, setCreds] = useState(null); const [busy, setBusy] = useState(false);
  const [mfaOn, setMfaOn] = useState(false);
  const [ask, setAsk] = useState(null); const [askErr, setAskErr] = useState("");
  const load = useCallback(() => request("/auth/users").then(setUsers).catch((e) => setMsg({ bad: true, text: e.message })), [request]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { request("/auth/status").then((s) => setMfaOn(!!s.mfa_enabled)).catch(() => {}); }, [request]);

  const create = async (e) => {
    e.preventDefault(); setBusy(true); setMsg(null);
    try { const r = await request("/auth/users", jbody({ email })); setCreds({ email: r.user.email, pw: r.temp_password, what: "created" }); setEmail(""); await load(); }
    catch (er) { setMsg({ bad: true, text: er.message }); }
    setBusy(false);
  };
  const confirm = async () => {
    setBusy(true); setAskErr("");
    try {
      if (ask.kind === "reset") { const r = await request(`/auth/users/${ask.user.id}/reset-password`, jbody({})); setCreds({ email: r.user.email, pw: r.temp_password, what: "reset" }); }
      else if (ask.kind === "delete") await request(`/auth/users/${ask.user.id}`, { method: "DELETE" });
      else if (ask.kind === "role") await request(`/auth/users/${ask.user.id}/role`, jbody({ role: ask.user.role === "admin" ? "superadmin" : "admin" }));
      else await request(`/auth/users/${ask.user.id}/active`, jbody({ active: !ask.user.is_active }));
      setAsk(null); await load();
    } catch (er) { setAskErr(er.message); }
    setBusy(false);
  };
  const ownerId = users.length ? Math.min(...users.map((u) => u.id)) : null;   // the first account: protected from changes by other superadmins
  const dlg = ask && ({
    reset: { title: `Reset password for ${ask.user.email}?`, ok: "Reset password", danger: true, text: "They are signed out everywhere and must use a new temporary password." },
    toggle: { title: `${ask.user.is_active ? "Disable" : "Enable"} ${ask.user.email}?`, ok: ask.user.is_active ? "Disable account" : "Enable account", danger: ask.user.is_active,
      text: ask.user.is_active ? "They are signed out and cannot sign in until you enable the account again." : "They will be able to sign in again." },
    delete: { title: `Delete ${ask.user.email}?`, ok: "Delete admin", danger: true, text: "This permanently removes the account and signs them out. Orders are not affected. To block access but keep the account, use Disable instead." },
    role: ask.user.role === "admin"
      ? { title: `Make ${ask.user.email} a superadmin?`, ok: "Make superadmin", danger: false, text: "A superadmin can open Configuration, add and disable admins, and make other superadmins. Only do this for someone you fully trust." }
      : { title: `Make ${ask.user.email} an admin?`, ok: "Make admin", danger: false, text: "They lose Configuration and Team access straight away and keep normal admin access." },
  }[ask.kind]);
  return (
    <div className="page">
      <header className="ph"><div><p className="crumb">Superadmin</p><h1>Team and admins</h1></div></header>
      <form className="card form team-new" onSubmit={create}>
        <h3>Add an admin</h3>
        <label>Email<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" required /></label>
        <button className="primary" disabled={busy}>Create admin</button>
        <p className="muted">A temporary password is shown once. The admin must replace it when they first sign in.{mfaOn && " Each sign-in is also confirmed with an emailed code."}</p>
      </form>
      {msg && <div className={"inline " + (msg.bad ? "bad" : "ok")} role="alert">{msg.text}</div>}
      {creds && (
        <div className="card creds" role="status">
          <b>Temporary password {creds.what} for {creds.email}</b>
          <code>{creds.pw}</code>
          <div><button className="tool" onClick={() => navigator.clipboard?.writeText(creds.pw)}>Copy</button> <button className="linkbtn" onClick={() => setCreds(null)}>Hide</button></div>
          <p className="muted">Share it securely. It will not be shown again.</p>
        </div>
      )}
      <div className="wrap">
        <table><thead><tr><th>Email</th><th>Role</th><th>Status</th><th>Last sign-in</th><th></th></tr></thead>
          <tbody>{users.map((u) => (
            <tr key={u.id}>
              <td>{u.email}</td><td>{u.role}</td>
              <td><span className={"src " + (u.is_active ? "api" : "manual")}>{!u.is_active ? "Disabled" : u.must_change ? "Password pending" : u.last_login_at ? "Active" : "Not signed in yet"}</span></td>
              <td>{u.last_login_at ? fmtFullIST(u.last_login_at) : "-"}</td>
              <td>{u.id === me.id ? <span className="muted">You</span> : u.id === ownerId ? <span className="muted">Owner</span> : <>
                {u.role === "admin" && <><button className="ghost" onClick={() => setAsk({ kind: "reset", user: u })}>Reset password</button>{" "}
                  <button className="ghost" onClick={() => setAsk({ kind: "toggle", user: u })}>{u.is_active ? "Disable" : "Enable"}</button>{" "}
                  <button className="ghost" onClick={() => setAsk({ kind: "delete", user: u })}>Delete</button>{" "}</>}
                <button className="ghost" onClick={() => setAsk({ kind: "role", user: u })}>{u.role === "admin" ? "Make superadmin" : "Make admin"}</button></>}</td>
            </tr>))}</tbody></table>
      </div>
      {ask && (
        <ConfirmDialog danger={dlg.danger} busy={busy} error={askErr} onCancel={() => { setAsk(null); setAskErr(""); }} onConfirm={confirm} cancelLabel="Cancel"
          title={dlg.title} confirmLabel={dlg.ok}>
          <p>{dlg.text}</p>
        </ConfirmDialog>
      )}
    </div>
  );
}