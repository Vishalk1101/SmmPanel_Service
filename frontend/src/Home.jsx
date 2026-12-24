import { useState, useEffect, useRef } from "react";
import { STATUS_LABEL, istHour, pct } from "./api.js";

// Counts up to the value (and from the old value on later refreshes). Skipped if reduced motion is on.
function useCountUp(target, ms = 800) {
  const [v, setV] = useState(0); const cur = useRef(0);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) { cur.current = target; setV(target); return; }
    const from = cur.current, t0 = performance.now(); let raf;
    const step = (t) => {
      const k = Math.min(1, (t - t0) / ms);
      cur.current = Math.round(from + (target - from) * (1 - Math.pow(1 - k, 3))); setV(cur.current);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return v;
}
const Num = ({ n }) => useCountUp(n).toLocaleString();

const svg = (d) => <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{d}</svg>;
const ICON = {
  total: svg(<><path d="M12 3 3 8l9 5 9-5-9-5z" /><path d="m3 13 9 5 9-5" /><path d="m3 17.5 9 5 9-5" opacity=".5" /></>),
  done: svg(<><circle cx="12" cy="12" r="9" /><path d="m8 12.5 2.7 2.7L16 9.8" /></>),
  run: svg(<path d="M13 3 5 14h6l-1 7 8-11h-6l1-7z" />),
  units: svg(<><path d="M4 19V9M10 19V5M16 19v-7M22 19H2" /></>),
};
const Stat = ({ label, n, sub, icon, tone, wide }) => (
  <div className={"stat-card" + (wide ? " wide" : "")}>
    <span className={"stat-ico " + (tone || "")}>{icon}</span>
    <div><p className="stat-label">{label}</p><b className="stat-val"><Num n={n} /></b><small>{sub}</small></div>
  </div>
);

const ORDER = ["in_progress", "pending", "completed", "partial", "canceled", "error"];
const greet = () => { const h = istHour(); return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening"; };
export const Badge = ({ s }) => <span className={"badge " + s}>{STATUS_LABEL[s]}</span>;

export default function Home({ catalog, overview, orders }) {
  const totals = {};
  Object.values(overview).forEach((e) => Object.entries(e.statuses).forEach(([k, v]) => (totals[k] = (totals[k] || 0) + v)));
  const total = Object.values(totals).reduce((a, b) => a + b, 0);
  const run = orders.filter((o) => o.status === "in_progress");
  const delivered = run.reduce((a, o) => a + o.delivered, 0), wanted = run.reduce((a, o) => a + o.quantity, 0);
  const net = Object.fromEntries(catalog.map((n) => [n.key, n]));
  const sum = (f) => Object.values(overview).reduce((a, e) => a + f(e), 0);
  const unitsDone = sum((e) => e.delivered), unitsAsked = sum((e) => e.ordered);
  const doneCount = totals.completed || 0, running = totals.in_progress || 0;
  const rate = total ? Math.round((doneCount / total) * 100) : 0;
  const svcCount = Object.keys(overview).length;

  return (
    <div className="page">
      <section className="hero">
        <p className="hello">{greet()}</p>
        <h1>{run.length ? `${run.length} ${run.length === 1 ? "order is" : "orders are"} in motion` : "Nothing is running right now"}</h1>
        <div className="big"><b>{delivered.toLocaleString()}</b><span>of {wanted.toLocaleString()} units delivered across running orders{wanted > 0 && ` (${Math.floor((delivered / wanted) * 100)}%)`}</span></div>
        <div className="seg" role="img" aria-label="Orders by status">
          {ORDER.filter((k) => totals[k]).map((k) => <i key={k} className={k} style={{ flex: totals[k] }} title={`${STATUS_LABEL[k]}: ${totals[k]}`} />)}
        </div>
        <div className="legend">
          {ORDER.filter((k) => totals[k]).map((k) => <span key={k}><i className={"sw " + k} />{STATUS_LABEL[k]} {totals[k]}</span>)}
          {!total && <span>Orders sent from your panel will show up here.</span>}
        </div>
      </section>

      <div className="stats">
        <Stat wide label="Total orders till date" n={total} icon={ICON.total}
          sub={total ? `Across ${svcCount} ${svcCount === 1 ? "service" : "services"}, since your first order` : "No orders yet"} />
        <Stat label="Completed" n={doneCount} tone="ok" icon={ICON.done} sub={`${rate}% of all orders`} />
        <Stat label="Running now" n={running} tone="run" icon={ICON.run} sub={running ? "Updating live" : "Nothing in progress"} />
        <Stat label="Units delivered" n={unitsDone} tone="acc" icon={ICON.units} sub={`across Panel`} />
      </div>

      <h2 className="h2">Top Services</h2>
      <div className="cards">
        {catalog.map((n) => (
          <div key={n.key} className="card">
            <h3>{n.name}</h3>
            {n.services.length === 0 && <p className="muted">No services yet. They appear here once added.</p>}
            {n.services.map((s) => {
              const e = overview[s.id]?.statuses || {}; const all = Object.values(e).reduce((a, b) => a + b, 0);
              return (
                <a key={s.id} className="svc" href={`#/service/${s.id}`}>
                  <span><b>{s.name}</b><small>Service {s.id}</small></span>
                  <span className="nums"><b>{e.in_progress || 0}</b> running<small>{all} total</small></span>
                </a>
              );
            })}
          </div>
        ))}
      </div>

      <h2 className="h2">Latest orders</h2>
      <div className="wrap">
        {orders.length === 0 ? <div className="empty">No orders yet.</div> : (
          <table><thead><tr><th>Order</th><th>Service</th><th>Link</th><th>Status</th><th>Progress</th></tr></thead>
            <tbody>{orders.slice(0, 10).map((o) => (
              <tr key={o.id}>
                <td style={{ textAlign: "center" }}>#{o.id}</td>
                <td style={{ textAlign: "center" }}>{o.service_id}</td>
                <td className="link" style={{ textAlign: "center" }}>{o.link}</td>
                <td style={{ textAlign: "center" }}><Badge s={o.status} /></td>
                <td style={{ textAlign: "center" }}>{pct(o)}% · {o.delivered}/{o.quantity}</td>
              </tr>
            ))}</tbody></table>)}
      </div>
    </div>
  );
}