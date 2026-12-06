import { useEffect, useState, useCallback } from "react";
import { call, download as dl } from "./api.js";
import Header from "./Header.jsx";
import Sidebar from "./Sidebar.jsx";
import Home from "./Home.jsx";
import ServicePage from "./ServicePage.jsx";

history.replaceState(null, "", location.pathname + location.search); // a page refresh always lands on Home
const parse = () => { const m = location.hash.match(/^#\/service\/(\d+)/); return m ? { page: "service", id: m[1] } : { page: "home" }; };

export default function App() {
  const [token, setToken] = useState(sessionStorage.getItem("tok") || "");
  const [role, setRole] = useState("");
  const [theme, setTheme] = useState(document.documentElement.dataset.theme || "light");
  const [route, setRoute] = useState(parse());
  const [catalog, setCatalog] = useState([]);
  const [overview, setOverview] = useState({});
  const [orders, setOrders] = useState([]);
  const [err, setErr] = useState("");
  const [drawer, setDrawer] = useState(false);

  useEffect(() => { const f = () => { setRoute(parse()); setDrawer(false); }; addEventListener("hashchange", f); return () => removeEventListener("hashchange", f); }, []);

  const request = useCallback((path, opts) => call(token, path, opts), [token]);
  const download = useCallback((path, name) => dl(token, path, name), [token]);
  const refresh = useCallback(async () => {
    if (!token) return;
    try {
      const [me, c, o, l] = await Promise.all([request("/admin/me"), request("/admin/catalog"), request("/admin/overview"), request("/admin/orders?limit=500")]);
      setRole(me.role); setCatalog(c); setOverview(o.services); setOrders(l); setErr("");
    } catch (e) { setErr(e.message); setRole(""); }
  }, [token, request]);
  useEffect(() => { refresh(); const t = setInterval(refresh, 5000); return () => clearInterval(t); }, [refresh]);

  const saveToken = (v) => { setToken(v); sessionStorage.setItem("tok", v); if (!v) { setRole(""); setCatalog([]); setOrders([]); setOverview({}); } };
  const toggleTheme = () => { const n = theme === "dark" ? "light" : "dark"; setTheme(n); document.documentElement.dataset.theme = n; localStorage.setItem("theme", n); };

  const createOrder = async (service_id, link, quantity) => {
    const f = new FormData(); f.append("service_id", service_id); f.append("link", link); f.append("quantity", quantity);
    const o = await request("/admin/create_order", { method: "POST", body: f }); await refresh(); return o;
  };
  const terminate = async (id) => { await request(`/admin/delete_order/${id}/terminate`, { method: "POST" }); await refresh(); };

  const services = catalog.flatMap((n) => n.services.map((s) => ({ ...s, network: n.name })));
  const current = route.page === "service" ? services.find((s) => s.id === route.id) : null;

  return (
    <>
      <Header theme={theme} toggleTheme={toggleTheme} role={role} onMenu={() => setDrawer(true)} onLogout={() => saveToken("")} />
      <div className="shell">
        <Sidebar catalog={catalog} overview={overview} route={route} token={token} setToken={saveToken}
          connected={!!token && !err} open={drawer} close={() => setDrawer(false)} />
        <main>
          {!token ? <div className="notice"><h2>Enter your access token</h2><p>Add your token in the sidebar. Admins use <code>ADMIN_TOKEN</code>, superadmins use <code>SUPERADMIN_TOKEN</code> from <code>backend/.env</code>.</p></div> : (
            <>
              {err && <div className="notice bad" role="alert">{err}</div>}
              {route.page === "home" && <Home catalog={catalog} overview={overview} orders={orders} />}
              {route.page === "service" && (current
                ? <ServicePage key={current.id} service={current} orders={orders.filter((o) => o.service_id === current.id)}
                    role={role} request={request} download={download} onCreate={createOrder} onTerminate={terminate} onConfigSaved={refresh} />
                : !err && <div className="notice"><h2>Service not found</h2><p>No service has the ID {route.id}. <a href="#/">Back to home</a></p></div>)}
            </>
          )}
        </main>
      </div>
    </>
  );
}