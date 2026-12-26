import { useEffect, useState } from "react";
import { call, jbody } from "./api.js";
import PasswordInput from "./PasswordInput.jsx";

// Sign-in page for both portals. Superadmin portal also offers "Create account" until the first superadmin has signed in.
export default function AuthPage({ portal, onSignedIn, notice }) {
  const isSuper = portal === "superadmin";
  const [step, setStep] = useState("login");           // login | setup | otp
  const [needsSetup, setNeedsSetup] = useState(false); const [setupReady, setSetupReady] = useState(true); const [mfaOn, setMfaOn] = useState(false);
  const [f, setF] = useState({ email: "", password: "", confirm: "", setupCode: "", code: "" });
  const [challenge, setChallenge] = useState(""); const [hint, setHint] = useState("");
  const [msg, setMsg] = useState(notice ? { text: notice } : null); const [busy, setBusy] = useState(false); const [wait, setWait] = useState(0);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  useEffect(() => {
    if (!isSuper) return;
    call("", "/auth/status").then((s) => { setNeedsSetup(s.needs_setup); setSetupReady(s.setup_code_set !== false); setMfaOn(!!s.mfa_enabled); if (s.needs_setup) setStep("setup"); })
      .catch((e) => setMsg({ bad: true, text: e.message }));
  }, [isSuper]);
  useEffect(() => { if (wait <= 0) return; const t = setTimeout(() => setWait(wait - 1), 1000); return () => clearTimeout(t); }, [wait]);

  const run = (fn) => async (e) => {
    e?.preventDefault(); setBusy(true); setMsg(null);
    try { await fn(); } catch (er) { setMsg({ bad: true, text: er.message }); }
    setBusy(false);
  };
  const login = run(async () => {
    const r = await call("", "/auth/login", jbody({ email: f.email, password: f.password, portal }));
    if (!r.mfa_required) return onSignedIn(r.token, r.user);          // email + password only (the default)
    setChallenge(r.challenge); setHint(r.email_hint); setStep("otp"); setWait(30); setF({ ...f, password: "", code: "" });
  });
  const verify = run(async () => {
    const r = await call("", "/auth/verify", jbody({ challenge, code: f.code }));
    onSignedIn(r.token, r.user);
  });
  const resend = run(async () => { await call("", "/auth/resend", jbody({ challenge })); setWait(30); setMsg({ text: "A new code is on its way." }); });
  const setup = run(async () => {
    if (f.password !== f.confirm) throw new Error("The two passwords do not match");
    await call("", "/auth/setup", jbody({ email: f.email, password: f.password, setup_code: f.setupCode }));
    setStep("login"); setF({ ...f, password: "", confirm: "", setupCode: "" });
    setMsg({ text: "Account created. Sign in below." + (mfaOn ? " A code will be emailed to confirm your address." : "") });
  });

  const title = step === "otp" ? "Check your email" : step === "setup" ? "Create the superadmin account" : isSuper ? "Superadmin sign in" : "Admin sign in";
  return (
    <div className="auth-wrap">
      <div className="auth-card card">
        <p className="crumb">{isSuper ? "Superadmin" : "Admin"} portal</p>
        <h1>{title}</h1>
        {isSuper && needsSetup && step !== "otp" && (
          <div className="seg2" role="group" aria-label="Superadmin">
            <button className={step === "setup" ? "on" : ""} onClick={() => { setStep("setup"); setMsg(null); }}>Create account</button>
            <button className={step === "login" ? "on" : ""} onClick={() => { setStep("login"); setMsg(null); }}>Sign in</button>
          </div>
        )}
        {msg && <div className={"inline " + (msg.bad ? "bad" : "ok")} role="alert">{msg.text}</div>}

        {step === "login" && (
          <form className="form" onSubmit={login}>
            <label>Email<input type="email" autoComplete="username" value={f.email} onChange={set("email")} required autoFocus /></label>
            <label>Password<PasswordInput autoComplete="current-password" value={f.password} onChange={set("password")} required /></label>
            <button className="primary" disabled={busy}>{busy ? "Checking..." : "Continue"}</button>
          </form>
        )}
        {step === "setup" && !setupReady && <div className="inline bad" role="alert">This server has no SETUP_CODE yet. Add SETUP_CODE to the server settings, restart or redeploy it, then reload this page.</div>}
        {step === "setup" && (
          <form className="form" onSubmit={setup}>
            <label>Email<input type="email" autoComplete="username" value={f.email} onChange={set("email")} required autoFocus /></label>
            <label>Password <span className="hint">(10+ characters, letters and numbers)</span><PasswordInput autoComplete="new-password" value={f.password} onChange={set("password")} required /></label>
            <label>Confirm password<PasswordInput autoComplete="new-password" value={f.confirm} onChange={set("confirm")} required /></label>
            <label>Setup code <span className="hint">(SETUP_CODE from your server settings)</span><PasswordInput autoComplete="off" value={f.setupCode} onChange={set("setupCode")} required /></label>
            <button className="primary" disabled={busy}>{busy ? "Creating..." : "Create account"}</button>
          </form>
        )}
        {step === "otp" && (
          <form className="form" onSubmit={verify}>
            <p className="muted">We sent a 6-digit code to <b>{hint}</b>. It expires in 10 minutes.</p>
            <label>Code<input className="otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="\d{6}" value={f.code}
              onChange={(e) => setF({ ...f, code: e.target.value.replace(/\D/g, "") })} required autoFocus /></label>
            <button className="primary" disabled={busy || f.code.length !== 6}>{busy ? "Checking..." : "Verify and sign in"}</button>
            <div className="row2">
              <button type="button" className="linkbtn" onClick={resend} disabled={busy || wait > 0}>{wait > 0 ? `Send a new code in ${wait}s` : "Send a new code"}</button>
              <button type="button" className="linkbtn" onClick={() => { setStep("login"); setMsg(null); }}>Back</button>
            </div>
          </form>
        )}
        {isSuper && <p className="muted switch"><a href="#/admin">Admin sign in</a></p>}
      </div>
    </div>
  );
}