import { useEffect, useState, useCallback } from "react";
import { call, download as dl } from "./api.js";
import Header from "./Header.jsx";
import Sidebar from "./Sidebar.jsx";
import Home from "./Home.jsx";
import ServicePage from "./ServicePage.jsx";
import AuthPage from "./Auth.jsx";
import ChangePassword from "./ChangePassword.jsx";
import Team from "./Team.jsx";

// A page refresh lands on Home, except on the sign-in pages (#/admin, #/superadmin), which keep their address.
if (!/^#\/(admin|superadmin)/.test(location.hash)) history.replaceState(null, "", location.pathname + location.search);
const parse = () => {
  const h = location.hash, m = h.match(/^#\/service\/(\d+)/);
  if (m) return { page: "service", id: m[1] };
  if (h.startsWith("#/team")) return { page: "team" };
  if (h.startsWith("#/password")) return { page: "password" };
  if (h.startsWith("#/superadmin")) return { page: "auth", portal: "superadmin" };
  if (h.startsWith("#/admin")) return { page: "auth", portal: "admin" };
  return { page: "home" };
};
const loadSession = () => { try { return JSON.parse(sessionStorage.getItem("sess")); } catch { return null; } };

export default function App() {
  const [sess, setSess] = useState(loadSession);                 // { token, user } while signed in
  const [notice, setNotice] = useState("");
  const [theme, setTheme] = useState(document.documentElement.dataset.theme || "light");
  const [route, setRoute] = useState(parse());
  const [catalog, setCatalog] = useState([]); const [overview, setOverview] = useState({}); const [orders, setOrders] = useState([]);
  const [err, setErr] = useState(""); const [drawer, setDrawer] = useState(false);
  const token = sess?.token, user = sess?.user;

  useEffect(() => { const f = () => { setRoute(parse()); setDrawer(false); }; addEventListener("hashchange", f); return () => removeEventListener("hashchange", f); }, []);
  useEffect(() => { sess ? sessionStorage.setItem("sess", JSON.stringify(sess)) : sessionStorage.removeItem("sess"); }, [sess]);
  useEffect(() => { if (sess && route.page === "auth") location.hash = "#/"; }, [sess, route.page]);

  const request = useCallback((path, opts) => call(token, path, opts), [token]);
  const download = useCallback((path, name) => dl(token, path, name), [token]);

  const signIn = (t, u) => { setNotice(""); setSess({ token: t, user: u }); location.hash = "#/"; };
  const signOut = useCallback(async (why) => {
    try { if (token) await call(token, "/auth/logout", { method: "POST" }); } catch { /* already gone */ }
    setSess(null); setCatalog([]); setOverview({}); setOrders([]); setErr(""); setNotice(typeof why === "string" ? why : ""); location.hash = "#/";
  }, [token]);

  const refresh = useCallback(async () => {
    if (!token) return;
    try {
      const me = await request("/auth/me");
      setSess((s) => (s ? { ...s, user: me } : s));
      if (me.must_change) return;                                // nothing else is allowed until the password is changed
      const [c, o, l] = await Promise.all([request("/admin/catalog"), request("/admin/overview"), request("/admin/orders?limit=500")]);
      setCatalog(c); setOverview(o.services); setOrders(l); setErr("");
    } catch (e) { if (e.status === 401) signOut("Your session ended. Please sign in again."); else setErr(e.message); }
  }, [token, request, signOut]);
  useEffect(() => { refresh(); const t = setInterval(refresh, 5000); return () => clearInterval(t); }, [refresh]);

  const toggleTheme = () => { const n = theme === "dark" ? "light" : "dark"; setTheme(n); document.documentElement.dataset.theme = n; localStorage.setItem("theme", n); };
  const createOrder = async (service_id, link, quantity) => {
    const f = new FormData(); f.append("service_id", service_id); f.append("link", link); f.append("quantity", quantity);
    const o = await request("/admin/create_order", { method: "POST", body: f }); await refresh(); return o;
  };
  const terminate = async (id) => { await request(`/admin/delete_order/${id}/terminate`, { method: "POST" }); await refresh(); };

  const header = <Header theme={theme} toggleTheme={toggleTheme} user={user} onMenu={() => setDrawer(true)} onLogout={() => signOut()} />;

  if (!sess) {
    const portal = route.page === "auth" ? route.portal : "admin";
    return <>{header}<AuthPage key={portal} portal={portal} onSignedIn={signIn} notice={notice} /></>;
  }
  if (user.must_change) return <>{header}<div className="auth-wrap"><ChangePassword forced request={request} onDone={refresh} /></div></>;

  const services = catalog.flatMap((n) => n.services.map((s) => ({ ...s, network: n.name })));
  const current = route.page === "service" ? services.find((s) => s.id === route.id) : null;
  return (
    <>
      {header}
      <div className="shell">
        <Sidebar catalog={catalog} overview={overview} route={route} user={user} open={drawer} close={() => setDrawer(false)} />
        <main>
          {err && <div className="notice bad" role="alert">{err}</div>}
          {route.page === "home" && <Home catalog={catalog} overview={overview} orders={orders} />}
          {route.page === "service" && (current
            ? <ServicePage key={current.id} service={current} orders={orders.filter((o) => o.service_id === current.id)}
                role={user.role} request={request} download={download} onCreate={createOrder} onTerminate={terminate} onConfigSaved={refresh} />
            : !err && <div className="notice"><h2>Service not found</h2><p>No service has the ID {route.id}. <a href="#/">Back to home</a></p></div>)}
          {route.page === "team" && (user.role === "superadmin" ? <Team request={request} me={user} /> : <div className="notice bad">Only a superadmin can open this page.</div>)}
          {route.page === "password" && <div className="page"><ChangePassword request={request} /></div>}
        </main>
      </div>
    </>
  );
}