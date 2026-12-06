import { useEffect, useRef, useState } from "react";

export default function Header({ theme, toggleTheme, role, onMenu, onLogout }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const away = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    const esc = (e) => e.key === "Escape" && setOpen(false);
    addEventListener("mousedown", away); addEventListener("keydown", esc);
    return () => { removeEventListener("mousedown", away); removeEventListener("keydown", esc); };
  }, [open]);
  const label = role === "superadmin" ? "Super admin" : role === "admin" ? "Admin" : "Not signed in";
  const initials = role === "superadmin" ? "SA" : role === "admin" ? "AD" : "?";
  return (
    <header className="top">
      <button className="burger" aria-label="Open menu" onClick={onMenu}>
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M3 5h14M3 10h14M3 15h14" /></svg>
      </button>
      {/* plain link: a full page load, so everything refreshes and lands on Home */}
      <a className="brand" href="/" aria-label="Tesky SMM Services - home"><span className="mark">T</span><span className="name">Tesky<small>SMM Services</small></span></a>
      <div className="top-right">
        <button className="icon-btn" onClick={toggleTheme} aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"} title={theme === "dark" ? "Light mode" : "Dark mode"}>
          {theme === "dark"
            ? <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6 19 19M5 19l1.4-1.4M17.6 6.4 19 5" /></svg>
            : <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z" /></svg>}
        </button>
        <div className="profile" ref={ref}>
          <button className="avatar" aria-haspopup="menu" aria-expanded={open} aria-label="Profile menu" onClick={() => setOpen(!open)}>{initials}</button>
          {open && (
            <div className="menu" role="menu">
              <div className="menu-head"><b>{label}</b><small>Signed in with an access token</small></div>
              <button role="menuitem" disabled>Profile details <em>Soon</em></button>
              <button role="menuitem" disabled>Settings <em>Soon</em></button>
              {role && <button role="menuitem" onClick={() => { setOpen(false); onLogout(); }}>Log out</button>}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}