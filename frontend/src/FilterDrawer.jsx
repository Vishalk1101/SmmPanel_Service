import { useEffect, useRef } from "react";

// Filters panel that slides in from the right. Source and date are stacked. Changes apply as you make them.
export default function FilterDrawer({ onClose, source, onSource, mode, onMode, d1, d2, onD1, onD2, onPreset, onClear, active, shown }) {
  const closeBtn = useRef(null); const closeFn = useRef(onClose); closeFn.current = onClose;  // ref: the page re-renders every few seconds and must not steal focus
  useEffect(() => {
    const prev = document.activeElement; closeBtn.current?.focus();
    const key = (e) => e.key === "Escape" && closeFn.current();
    addEventListener("keydown", key);
    return () => { removeEventListener("keydown", key); prev?.focus?.(); };
  }, []);
  return (
    <>
      <div className="drawer-scrim" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-modal="true" aria-label="Filters">
        <header>
          <h2>Filters</h2>
          <button className="icon-btn" ref={closeBtn} onClick={onClose} aria-label="Close filters">
            <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2"><path d="m5 5 10 10M15 5 5 15" /></svg>
          </button>
        </header>
        <div className="drawer-body">
          <label>Source
            <select value={source} onChange={(e) => onSource(e.target.value)}>
              <option value="">All sources</option><option value="manual">Manual (this dashboard)</option><option value="api">API (PerfectPanel)</option>
            </select>
          </label>
          <div className="field">
            <span className="lbl">Date</span>
            <div className="seg2" role="group" aria-label="Date filter type">
              <button className={mode === "single" ? "on" : ""} onClick={() => onMode("single")}>Single date</button>
              <button className={mode === "range" ? "on" : ""} onClick={() => onMode("range")}>Date range</button>
            </div>
            {mode === "single"
              ? <label>Date<input type="date" value={d1} onChange={(e) => onD1(e.target.value)} /></label>
              : <><label>From<input type="date" value={d1} onChange={(e) => onD1(e.target.value)} /></label>
                  <label>To<input type="date" value={d2} onChange={(e) => onD2(e.target.value)} /></label></>}
            <div className="presets"><button onClick={() => onPreset("today")}>Today</button><button onClick={() => onPreset("yesterday")}>Yesterday</button><button onClick={() => onPreset("week")}>Last 7 days</button></div>
          </div>
          <p className="muted">Dates are IST. Source and date work together or on their own, and also apply to the status filters, search, page numbers and Excel export.</p>
        </div>
        <footer>
          <button className="linkbtn" onClick={onClear} disabled={!active}>Clear filters</button>
          <button className="primary" onClick={onClose}>Show {shown} {shown === 1 ? "order" : "orders"}</button>
        </footer>
      </aside>
    </>
  );
}