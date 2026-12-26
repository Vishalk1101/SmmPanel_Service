import { useState, useEffect } from "react";

const Icon = {
  instagram: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.2" cy="6.8" r="1" fill="currentColor" /></svg>,
  facebook: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="12" cy="12" r="9" /><path d="M13.5 20v-7h2.3l.4-2.7h-2.7V8.6c0-.8.3-1.3 1.4-1.3h1.4V5a15 15 0 0 0-2-.1c-2.1 0-3.5 1.3-3.5 3.6v1.8H8.5V13h2.3v7" /></svg>,
  youtube: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="2.5" y="5.5" width="19" height="13" rx="4" /><path d="m10 9.2 5 2.8-5 2.8z" fill="currentColor" /></svg>,
};

export default function Sidebar({ catalog, overview, route, user, open, close }) {
  const [openNet, setOpenNet] = useState({});  // all networks start closed
  // Opening a service (e.g. from a Home card) expands its network. Closing it by hand still works.
  const netKey = catalog.find((n) => n.services.some((s) => s.id === route.id))?.key;
  useEffect(() => { if (netKey) setOpenNet((o) => ({ ...o, [netKey]: true })); }, [netKey, route.id]);
  const running = (id) => overview[id]?.statuses?.in_progress || 0;
  return (
    <>
      {open && <div className="scrim" onClick={close} />}
      <aside className={open ? "side open" : "side"}>
        <nav aria-label="Main">
          <a className={"item" + (route.page === "home" ? " on" : "")} href="#/">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M4 11 12 4l8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z" /></svg>Home
          </a>
          <div className="group-title">Social Media Services</div>
          {catalog.map((n) => (
            <div key={n.key}>
              <button className="item net" aria-expanded={!!openNet[n.key]} onClick={() => setOpenNet({ ...openNet, [n.key]: !openNet[n.key] })}>
                {Icon[n.key]}<span>{n.name}</span>
                <svg className={"chev" + (openNet[n.key] ? " down" : "")} width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2"><path d="m7 4 6 6-6 6" /></svg>
              </button>
              {openNet[n.key] && (
                <div className="sub">
                  {n.services.length === 0 && <div className="none">No services yet</div>}
                  {n.services.map((s) => (
                    <a key={s.id} href={`#/service/${s.id}`} className={"item subitem" + (route.id === s.id ? " on" : "")}>
                      <span>{s.name}</span><code>{s.id}</code>
                      {running(s.id) > 0 && <span className="live" title={`${running(s.id)} running`}>{running(s.id)}</span>}
                    </a>
                  ))}
                </div>
              )}
            </div>
          ))}
        </nav>
        <div className="foot">
          <div className="tok"><span><i className="dot ok" />Signed in</span><small>{user?.email}</small></div>
        </div>
      </aside>
    </>
  );
}