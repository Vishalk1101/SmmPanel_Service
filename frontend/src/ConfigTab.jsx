import { useEffect, useState } from "react";

const digits = (v) => /^\d+$/.test(String(v).trim());

// Superadmin only. Min/max quantity for THIS service; saving needs the secret key (stored hashed on the server).
export default function ConfigTab({ service, request, onSaved }) {
  const [cfg, setCfg] = useState(null);
  const [min, setMin] = useState(""); const [max, setMax] = useState(""); const [rate, setRate] = useState(""); const [enabled, setEnabled] = useState(false); const [secret, setSecret] = useState("");
  const [msg, setMsg] = useState(null); const [busy, setBusy] = useState(false);
  const [newSecret, setNewSecret] = useState(""); const [smsg, setSmsg] = useState(null);

  const load = async () => {
    try { const c = await request(`/admin/config/${service.id}`); setCfg(c); setMin(String(c.min_quantity)); setMax(String(c.max_quantity)); setRate(c.rate); setEnabled(c.enabled); }
    catch (e) { setMsg({ bad: true, text: e.message }); }
  };
  useEffect(() => { load(); }, [service.id]);

  const save = async (e) => {
    e.preventDefault(); setMsg(null);
    if (!digits(min) || !digits(max)) return setMsg({ bad: true, text: "Minimum and maximum must be whole numbers (digits only)." });
    if (Number(min) < 1) return setMsg({ bad: true, text: "Minimum must be at least 1." });
    if (Number(max) < Number(min)) return setMsg({ bad: true, text: "Maximum cannot be less than the minimum." });
    if (rate.trim() && !/^\d+(\.\d{1,4})?$/.test(rate.trim())) return setMsg({ bad: true, text: "Rate must be a number like 0.50 (up to 4 decimals)." });
    if (!secret) return setMsg({ bad: true, text: "Enter the secret key to apply changes." });
    setBusy(true);
    try {
      const f = new FormData(); f.append("min_quantity", min); f.append("max_quantity", max); f.append("rate", rate); f.append("enabled", enabled ? "1" : "0"); f.append("secret", secret);
      await request(`/admin/config/${service.id}`, { method: "POST", body: f });
      setSecret(""); setMsg({ text: `Saved. ${service.name} orders now accept ${Number(min).toLocaleString()} to ${Number(max).toLocaleString()}.` });
      await load(); onSaved();
    } catch (er) { setMsg({ bad: true, text: er.message }); }
    setBusy(false);
  };

  const saveSecret = async (e) => {
    e.preventDefault(); setSmsg(null);
    try {
      const f = new FormData(); f.append("new_secret", newSecret);
      await request("/admin/secret", { method: "POST", body: f });
      setNewSecret(""); setSmsg({ text: "Secret key saved (stored hashed)." }); await load();
    } catch (er) { setSmsg({ bad: true, text: er.message }); }
  };

  return (
    <div className="cfg">
      {cfg && !cfg.secret_set && <div className="inline bad">No secret key is set yet. Set one below before you can save limits.</div>}
      <form className="card form" noValidate onSubmit={save}>
        <h3>Quantity limits for {service.name} <code>{service.id}</code></h3>
        <div className="two">
          <label>Minimum quantity<input inputMode="numeric" value={min} onChange={(e) => setMin(e.target.value)} /></label>
          <label>Maximum quantity<input inputMode="numeric" value={max} onChange={(e) => setMax(e.target.value)} /></label>
        </div>
        <label>Rate per 1,000 units <span className="hint">(optional for now)</span><input inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} /></label>
        <label className="check"><input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />Offer this service to PerfectPanel</label>
        {cfg && <p className={"muted " + (cfg.offered ? "ok-text" : "")}>{cfg.offered ? "Currently offered to PerfectPanel." : `Not offered to PerfectPanel${cfg.missing.length ? ` (missing: ${cfg.missing.join(", ")})` : cfg.enabled ? "" : " (switch is off)"}. It needs min and max saved.`}</p>}
        <label>Secret key<input type="password" autoComplete="new-password" value={secret} onChange={(e) => setSecret(e.target.value)} placeholder="Required to apply changes" /></label>
        {msg && <div className={"inline " + (msg.bad ? "bad" : "ok")} role="alert">{msg.text}</div>}
        <button className="primary" disabled={busy}>{busy ? "Saving..." : "Save configuration"}</button>
        <p className="muted">Applies to this service only. Orders outside the range are refused with a minimum or maximum error, and no order is created.</p>
      </form>
      <form className="card form" noValidate onSubmit={saveSecret}>
        <h3>{cfg?.secret_set ? "Reset secret key" : "Set secret key"}</h3>
        <label>New secret key<input type="password" autoComplete="new-password" value={newSecret} onChange={(e) => setNewSecret(e.target.value)} placeholder="At least 6 characters" /></label>
        {smsg && <div className={"inline " + (smsg.bad ? "bad" : "ok")} role="alert">{smsg.text}</div>}
        <button className="primary">{cfg?.secret_set ? "Reset secret key" : "Set secret key"}</button>
        <p className="muted">Only a superadmin can set or reset this key. It is stored as a salted hash and cannot be read back.</p>
      </form>
    </div>
  );
}