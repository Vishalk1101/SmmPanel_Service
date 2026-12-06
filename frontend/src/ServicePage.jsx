import { useState, useEffect } from "react";
import { STATUS_LABEL, fmtIST as fmt, fmtFullIST, istDay, pct } from "./api.js";
import { Badge } from "./Home.jsx";
import ConfirmDialog from "./ConfirmDialog.jsx";
import ConfigTab from "./ConfigTab.jsx";
import FilterDrawer from "./FilterDrawer.jsx";

// Created column: date on one line, time below it (saves width).
const Stamp = ({ d }) => {
  if (!d) return "-";
  const [date, time] = fmtFullIST(d).split(", ");
  return <><span>{date}</span><span>{time}</span></>;
};
const STATUSES = ["pending", "in_progress", "completed", "partial", "canceled", "error"];


export default function ServicePage({ service, orders, role, request, download, onCreate, onTerminate, onConfigSaved }) {
  const [tab, setTab] = useState("track");
  const [filter, setFilter] = useState("");
  const [q, setQ] = useState("");
  const [source, setSource] = useState("");                          // "" = all, "manual", "api"
  const [mode, setMode] = useState("single");                        // date filter: "single" day or "range"
  const [d1, setD1] = useState(""); const [d2, setD2] = useState("");  // YYYY-MM-DD, IST days
  const [showFilters, setShowFilters] = useState(false);
  const [exporting, setExporting] = useState(false); const [exportErr, setExportErr] = useState("");
  const [page, setPage] = useState(1); const [size, setSize] = useState(10);
  const [link, setLink] = useState(""); const [qty, setQty] = useState("100");
  const [formErr, setFormErr] = useState(""); const [errs, setErrs] = useState({}); const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState(null);  // summary popup after an order is created
  const [targetId, setTargetId] = useState(null); const [stopping, setStopping] = useState(false); const [stopErr, setStopErr] = useState("");
  const target = orders.find((o) => o.id === targetId);
  const live = created ? (orders.find((o) => o.id === created.order.id) || created.order) : null;  // popup follows the order as it moves Pending -> In progress / Canceled

  // Source + date + search narrow the list first. The status chips then count within that, so every number on the page agrees.
  let lo = d1, hi = mode === "single" ? d1 : d2;                      // range: either side may be left empty
  if (lo && hi && lo > hi) [lo, hi] = [hi, lo];
  // Search matches order IDs only, several at once, separated by commas, spaces or semicolons: "17, 16 #15"
  const terms = q.split(/[\s,;]+/).map((t) => t.replace(/^#/, "")).filter(Boolean);
  const isId = (t) => /^\d+$/.test(t);
  const hit = (o, t) => String(o.id) === t;
  const notIds = terms.filter((t) => !isId(t));
  const notFound = terms.length > 1 ? terms.filter((t) => isId(t) && !orders.some((o) => hit(o, t))) : [];
  const scoped = orders.filter((o) => (!source || o.source === source)
    && (!lo || istDay(o.created_at) >= lo) && (!hi || istDay(o.created_at) <= hi)
    && (!terms.length || terms.some((t) => hit(o, t))));
  const count = (s) => scoped.filter((o) => o.status === s).length;
  const rows = scoped.filter((o) => !filter || o.status === filter);
  const activeFilters = (source ? 1 : 0) + (lo || hi ? 1 : 0);
  const anyFilter = activeFilters > 0 || !!filter || terms.length > 0;
  const clearFilters = () => { setSource(""); setD1(""); setD2(""); setPage(1); };
  const clearAll = () => { clearFilters(); setFilter(""); setQ(""); };
  const preset = (p) => {
    const day = (n) => istDay(new Date(Date.now() - n * 864e5));
    if (p === "today") { setMode("single"); setD1(day(0)); }
    else if (p === "yesterday") { setMode("single"); setD1(day(1)); }
    else { setMode("range"); setD1(day(6)); setD2(day(0)); }
    setPage(1);
  };
  const exportXlsx = async () => {   // exports whatever the filters select, from the database (not just the rows loaded here)
    setExporting(true); setExportErr("");
    const p = new URLSearchParams({ service_id: service.id });
    if (filter) p.set("status", filter); if (source) p.set("source", source); if (lo) p.set("date_from", lo); if (hi) p.set("date_to", hi); if (q.trim()) p.set("q", q.trim());
    try { await download(`/admin/orders/export?${p}`, `tesky-${service.name.toLowerCase()}-orders-${istDay(new Date())}.xlsx`); }
    catch (er) { setExportErr(er.message); }
    setExporting(false);
  };
  const pages = Math.max(1, Math.ceil(rows.length / size)); const cur = Math.min(page, pages);
  const shown = rows.slice((cur - 1) * size, cur * size);

  // Any input is accepted: the server decides the status and the tracker shows the result.
  const submit = async (e) => {
    e.preventDefault(); setFormErr("");
    const bad = {};
    if (!link.trim()) bad.link = "Enter a profile link.";
    if (!String(qty).trim()) bad.qty = "Enter a quantity.";
    else if (/^-\s*\d+$/.test(String(qty).trim())) bad.qty = "Quantity cannot be negative.";
    else if (!/^\d+$/.test(String(qty).trim())) bad.qty = "Quantity must be a whole number: digits only, no letters or symbols.";
    else if (Number(qty) < service.min_quantity) bad.qty = `Minimum quantity is ${service.min_quantity.toLocaleString()}.`;
    else if (Number(qty) > service.max_quantity) bad.qty = `Maximum quantity is ${service.max_quantity.toLocaleString()}.`;
    setErrs(bad);
    if (Object.keys(bad).length) return;  // nothing is sent, no order is created
    setBusy(true);
    try { setCreated({ order: await onCreate(service.id, link, qty), qty }); }
    catch (er) { setFormErr(er.message); }
    setBusy(false);
  };
  // Show the summary for 8 seconds, then clear the form.
  useEffect(() => {
    if (!created) return;
    const t = setTimeout(() => { setCreated(null); setLink(""); setQty("100"); }, 8000);
    return () => clearTimeout(t);
  }, [created]);
  const closeDialog = () => { setTargetId(null); setStopErr(""); };
  const confirmStop = async () => {
    setStopping(true); setStopErr("");
    try { await onTerminate(targetId); closeDialog(); } catch (er) { setStopErr(er.message); }
    setStopping(false);
  };

  return (
    <div className="page">
      <header className="ph">
        <div><p className="crumb">{service.network}</p><h1>{service.name}</h1></div>
        <span className="chip" title="Send this ID as `service` in panel requests">Service ID <code>{service.id}</code></span>
      </header>
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === "track"} className={tab === "track" ? "on" : ""} onClick={() => setTab("track")}>Track orders <em>{orders.length}</em></button>
        <button role="tab" aria-selected={tab === "create"} className={tab === "create" ? "on" : ""} onClick={() => setTab("create")}>Create order</button>
        {role === "superadmin" && <button role="tab" aria-selected={tab === "config"} className={tab === "config" ? "on" : ""} onClick={() => setTab("config")}>Configuration</button>}
      </div>

      {tab === "create" && (
        <>
        <form className="card form" noValidate onSubmit={submit}>
          <label>Profile link<input value={link} aria-invalid={!!errs.link} onChange={(e) => { setLink(e.target.value); setErrs({ ...errs, link: "" }); }} placeholder="https://instagram.com/username" />{errs.link && <span className="field-err" role="alert">{errs.link}</span>}</label>
          <label>Quantity <span className="hint">(allowed {service.min_quantity?.toLocaleString()} to {service.max_quantity?.toLocaleString()})</span><input type="text" inputMode="numeric" value={qty} aria-invalid={!!errs.qty} onChange={(e) => { setQty(e.target.value); setErrs({ ...errs, qty: "" }); }} />{errs.qty && <span className="field-err" role="alert">{errs.qty}</span>}</label>
          {formErr && <div className="inline bad" role="alert">{formErr}</div>}
          <button className="primary" disabled={busy || !!created}>{busy ? "Creating..." : "Create order"}</button>
          <p className="muted">Link and quantity are required, and quantity must be digits only. A new order is Pending while its link is checked, then moves to In progress, or to Canceled with the reason if the link is not valid. A quantity outside the allowed range, or a link that already has an active order, is refused and no order is created.</p>
        </form>
        {created && (
          <div className="toast" role="status" aria-live="polite">
            <h3>Order #{live.id} created</h3>
            <dl className="facts">
              <div><dt>Order ID</dt><dd>#{live.id}</dd></div>
              <div><dt>Quantity</dt><dd>{created.qty || "(empty)"}</dd></div>
              <div className="wide"><dt>Link</dt><dd>{live.link || "(empty)"}</dd></div>
              <div><dt>Status</dt><dd><Badge s={live.status} /></dd></div>
              {live.start_count != null && <div><dt>Start count</dt><dd>{live.start_count}</dd></div>}
            </dl>
            {live.reason && <p className="why-line bad-text">{live.reason}</p>}
            <i className="timer" />
          </div>
        )}
        </>
      )}

      {tab === "track" && (
        <>
          <div className="bar2">
            <div className="chips">
              <button className={!filter ? "on" : ""} onClick={() => { setFilter(""); setPage(1); }}>All {scoped.length}</button>
              {STATUSES.map((s) => <button key={s} className={filter === s ? "on" : ""} onClick={() => { setFilter(filter === s ? "" : s); setPage(1); }}>{STATUS_LABEL[s]} {count(s)}</button>)}
            </div>
            <input className="search" placeholder="Search order IDs: 17, 16, 15" title="Search several order IDs at once. Separate them with commas or spaces." value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
          </div>
          <div className="tools">
            <button className={"tool" + (showFilters ? " on" : "")} aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)}>Filters{activeFilters > 0 && <em>{activeFilters}</em>}</button>
            <button className="tool" onClick={exportXlsx} disabled={exporting}
              title={anyFilter ? "Download the orders that match the current filters as an Excel file" : "Download all orders as an Excel file"}>
              <svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2"><path d="M10 3v10m0 0-4-4m4 4 4-4M4 17h12" /></svg>{exporting ? "Preparing..." : "Export"}
            </button>
            {activeFilters > 0 && <button className="linkbtn" onClick={clearFilters}>Clear filters</button>}
            <span className="muted count">{rows.length} of {orders.length} orders shown</span>
          </div>
          {exportErr && <div className="inline bad" role="alert">{exportErr}</div>}
          {notIds.length > 0 && <p className="muted notfound">Search works on order IDs only (numbers). Not an order ID: {notIds.join(", ")}</p>}
          {notFound.length > 0 && <p className="muted notfound">No order found for: {notFound.join(", ")}</p>}
          {showFilters && (
            <FilterDrawer onClose={() => setShowFilters(false)} active={activeFilters > 0} shown={rows.length}
              source={source} onSource={(v) => { setSource(v); setPage(1); }}
              mode={mode} onMode={(v) => { setMode(v); setPage(1); }}
              d1={d1} d2={d2} onD1={(v) => { setD1(v); setPage(1); }} onD2={(v) => { setD2(v); setPage(1); }}
              onPreset={preset} onClear={clearFilters} />
          )}
          {orders.length >= 500 && <p className="muted">The table shows the latest 500 orders. The Excel export includes every matching order.</p>}
          <div className="wrap">
            {rows.length === 0 ? (
              <div className="empty">{orders.length ? <>No orders match these filters. <a href="#" onClick={(e) => { e.preventDefault(); clearAll(); }}>Clear all filters</a></> : <>No orders yet. Orders from the panel appear here, or <a href="#" onClick={(e) => { e.preventDefault(); setTab("create"); }}>create one manually</a>.</>}</div>
            ) : (
              <table><thead><tr><th>Order</th><th>Link</th><th>Status</th><th>Source</th><th>Progress</th><th>Start</th><th>Remains</th><th>Created</th><th>Panel last checked</th><th></th></tr></thead>
                <tbody>{shown.map((o) => (
                  <tr key={o.id}>
                    <td>#{o.id}</td>
                    <td className="link">{o.link || "(no link)"}{o.reason && <small className="why">{o.reason}</small>}</td>
                    <td><Badge s={o.status} /></td>
                    <td><span className={"src " + (o.source === "api" ? "api" : "manual")}>{o.source === "api" ? "API" : "Manual"}</span></td>
                    <td><div className="pbar" role="progressbar" aria-valuenow={pct(o)} aria-valuemin="0" aria-valuemax="100"><i className={o.status} style={{ width: `${pct(o)}%` }} /><span>{pct(o)}%</span></div><small>{o.delivered} / {o.quantity}</small></td>
                    <td>{o.start_count ?? "-"}</td><td>{o.remains}</td><td className="stamp"><Stamp d={o.created_at} /></td><td>{fmt(o.last_polled_at)}</td>
                    <td>{["pending", "in_progress"].includes(o.status) && <button className="ghost" onClick={() => setTargetId(o.id)}>Terminate</button>}</td>
                  </tr>))}</tbody></table>)}
          </div>
          {rows.length > 0 && (
            <div className="pager">
              <label className="grp">Rows per page
                <select value={size} onChange={(e) => { setSize(Number(e.target.value)); setPage(1); }}>{[10, 20, 50, 100].map((n) => <option key={n}>{n}</option>)}</select>
              </label>
              <span>{(cur - 1) * size + 1}-{Math.min(cur * size, rows.length)} of {rows.length}</span>
              <div className="grp">
                <button onClick={() => setPage(cur - 1)} disabled={cur <= 1}>Previous</button>
                <span>Page {cur} of {pages}</span>
                <button onClick={() => setPage(cur + 1)} disabled={cur >= pages}>Next</button>
              </div>
            </div>
          )}
        </>
      )}
      {tab === "config" && role === "superadmin" && <ConfigTab service={service} request={request} onSaved={onConfigSaved} />}
      {target && (
        <ConfirmDialog title={`Terminate order #${target.id}?`} confirmLabel="Terminate order" busyLabel="Terminating..." danger
          busy={stopping} error={stopErr} onConfirm={confirmStop} onCancel={closeDialog}>
          <p className="dlg-link">{target.link}</p>
          <dl className="facts">
            <div><dt>Delivered</dt><dd>{target.delivered} of {target.quantity} ({pct(target)}%)</dd></div>
            <div><dt>Remaining</dt><dd>{target.remains}</dd></div>
            <div><dt>Final status</dt><dd>{target.delivered ? "Partial" : "Canceled"}</dd></div>
          </dl>
          <p className="muted">Delivery stops now. The panel is told the final status and the remaining quantity. This cannot be undone.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}