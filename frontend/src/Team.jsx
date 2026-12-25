import { useEffect, useState, useCallback } from "react";
import { jbody, fmtFullIST } from "./api.js";
import ConfirmDialog from "./ConfirmDialog.jsx";

// Superadmin only: create admins (temporary password shown once), reset passwords, switch accounts on or off.
export default function Team({ request }) {
  const [users, setUsers] = useState([]); const [email, setEmail] = useState("");
  const [msg, setMsg] = useState(null); const [creds, setCreds] = useState(null); const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState(null); const [askErr, setAskErr] = useState("");
  const load = useCallback(() => request("/auth/users").then(setUsers).catch((e) => setMsg({ bad: true, text: e.message })), [request]);
  useEffect(() => { load(); }, [load]);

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
      else await request(`/auth/users/${ask.user.id}/active`, jbody({ active: !ask.user.is_active }));
      setAsk(null); await load();
    } catch (er) { setAskErr(er.message); }
    setBusy(false);
  };
  return (
    <div className="page">
      <header className="ph"><div><p className="crumb">Superadmin</p><h1>Team and admins</h1></div></header>
      <form className="card form team-new" onSubmit={create}>
        <h3>Add an admin</h3>
        <label>Email<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" required /></label>
        <button className="primary" disabled={busy}>Create admin</button>
        <p className="muted">A temporary password is shown once. The admin must replace it when they first sign in, and confirms each sign-in with an emailed code.</p>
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
              <td><span className={"src " + (u.is_active ? "api" : "manual")}>{!u.is_active ? "Disabled" : u.must_change ? "Password pending" : u.email_verified ? "Active" : "Not signed in yet"}</span></td>
              <td>{u.last_login_at ? fmtFullIST(u.last_login_at) : "-"}</td>
              <td>{u.role === "admin" && <><button className="ghost" onClick={() => setAsk({ kind: "reset", user: u })}>Reset password</button>{" "}
                <button className="ghost" onClick={() => setAsk({ kind: "toggle", user: u })}>{u.is_active ? "Disable" : "Enable"}</button></>}</td>
            </tr>))}</tbody></table>
      </div>
      {ask && (
        <ConfirmDialog danger busy={busy} error={askErr} onCancel={() => { setAsk(null); setAskErr(""); }} onConfirm={confirm} cancelLabel="Cancel"
          title={ask.kind === "reset" ? `Reset password for ${ask.user.email}?` : `${ask.user.is_active ? "Disable" : "Enable"} ${ask.user.email}?`}
          confirmLabel={ask.kind === "reset" ? "Reset password" : ask.user.is_active ? "Disable account" : "Enable account"}>
          <p>{ask.kind === "reset" ? "They are signed out everywhere and must use a new temporary password." : ask.user.is_active ? "They are signed out and cannot sign in until you enable the account again." : "They will be able to sign in again."}</p>
        </ConfirmDialog>
      )}
    </div>
  );
}