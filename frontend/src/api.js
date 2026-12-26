// One place for all backend calls, with readable errors.
// Empty in development (Vite proxies /admin to localhost:8000). In production set VITE_API_URL to the backend address.
const BASE = (import.meta.env.VITE_API_URL || "").replace(/\/$/, "");

export class ApiError extends Error { constructor(msg, status) { super(msg); this.status = status; } }
const auth = (token) => (token ? { Authorization: `Bearer ${token}` } : {});
const detailText = (d) => (Array.isArray(d) ? d.map((x) => x.msg).join(". ") : d);   // FastAPI sends a list for invalid input

export async function call(token, path, opts = {}) {
  let r;
  try { r = await fetch(BASE + path, { ...opts, headers: { ...(opts.headers || {}), ...auth(token) } }); }
  catch { throw new ApiError("Cannot reach the backend. Check your connection and that the server is running.", 0); }
  const text = await r.text();
  let data = null; try { data = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  if (!r.ok) throw new ApiError(detailText(data?.detail) || (r.status === 401 ? "Session expired. Please sign in again."
    : r.status >= 500 ? "Backend is not responding. Check that it is running." : r.statusText), r.status);
  return data;
}
// JSON body for POST requests: call(token, "/auth/login", jbody({ ... }))
export const jbody = (body) => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
export const STATUS_LABEL = { pending: "Pending", in_progress: "In progress", completed: "Completed",
  partial: "Partial", canceled: "Canceled", error: "Error" };

// All times are shown in Indian Standard Time, whatever timezone the browser is in.
const TZ = "Asia/Kolkata";
const dmy = (x) => x.toLocaleDateString("en-GB", { timeZone: TZ, day: "2-digit", month: "2-digit", year: "2-digit" }); // dd/mm/yy
const dayKey = (x) => x.toLocaleDateString("en-CA", { timeZone: TZ });
export const istHour = () => Number(new Date().toLocaleString("en-US", { timeZone: TZ, hour: "numeric", hour12: false })) % 24;
export const fmtIST = (d) => {
  if (!d) return "-";
  const x = new Date(d);
  const time = x.toLocaleTimeString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit", second: "2-digit", hour12: true });
  if (dayKey(x) === dayKey(new Date())) return time;
  return `${dmy(x)}, ${time}`;
};

// Whole-number progress; rounds down so an unfinished order never reads 100%.
export const pct = (o) => (o.quantity > 0 ? Math.max(0, Math.min(100, Math.floor((o.delivered / o.quantity) * 100))) : 0);

// Always includes the date (used for the Created column), e.g. "13/11/26, 3:02:55 PM".
export const fmtFullIST = (d) => {
  if (!d) return "-";
  const x = new Date(d);
  const time = x.toLocaleTimeString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit", second: "2-digit", hour12: true });
  return `${dmy(x)}, ${time}`;
};

// IST calendar day of a timestamp, as "YYYY-MM-DD" (used by the date filters).
export const istDay = (d) => new Date(d).toLocaleDateString("en-CA", { timeZone: TZ });

// Downloads a file from the backend (needs the token header, so a plain link will not do).
export async function download(token, path, filename) {
  let r;
  try { r = await fetch(BASE + path, { headers: auth(token) }); }
  catch { throw new Error("Cannot reach the backend."); }
  if (!r.ok) {
    let msg = r.statusText; try { msg = (await r.json()).detail || msg; } catch { /* not JSON */ }
    throw new Error(msg);
  }
  const url = URL.createObjectURL(await r.blob());
  const a = document.createElement("a"); a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}