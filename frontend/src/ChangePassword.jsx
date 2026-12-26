import { useState } from "react";
import { jbody } from "./api.js";
import PasswordInput from "./PasswordInput.jsx";

export default function ChangePassword({ request, forced, onDone }) {
  const [f, setF] = useState({ cur: "", next: "", confirm: "" });
  const [msg, setMsg] = useState(null); const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault(); setMsg(null);
    if (f.next !== f.confirm) return setMsg({ bad: true, text: "The two new passwords do not match" });
    setBusy(true);
    try { await request("/auth/change-password", jbody({ current_password: f.cur, new_password: f.next })); setF({ cur: "", next: "", confirm: "" }); setMsg({ text: "Password changed." }); onDone?.(); }
    catch (er) { setMsg({ bad: true, text: er.message }); }
    setBusy(false);
  };
  return (
    <form className={"card form" + (forced ? " auth-card" : "")} onSubmit={submit}>
      <h2>{forced ? "Choose a new password" : "Change password"}</h2>
      {forced && <p className="muted">Your account uses a temporary password. Set your own before you continue.</p>}
      <label>{forced ? "Temporary password" : "Current password"}<PasswordInput autoComplete="current-password" value={f.cur} onChange={set("cur")} required /></label>
      <label>New password <span className="hint">(10+ characters, letters and numbers)</span><PasswordInput autoComplete="new-password" value={f.next} onChange={set("next")} required /></label>
      <label>Confirm new password<PasswordInput autoComplete="new-password" value={f.confirm} onChange={set("confirm")} required /></label>
      {msg && <div className={"inline " + (msg.bad ? "bad" : "ok")} role="alert">{msg.text}</div>}
      <button className="primary" disabled={busy}>{busy ? "Saving..." : "Save password"}</button>
    </form>
  );
}