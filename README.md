# Tesky SMM Services

FastAPI backend + React admin dashboard. Receives orders from an external panel and reports
status back every 30 seconds. No Docker needed for testing (SQLite by default).

## Run in VS Code (two terminals)
**Backend**
    cd backend
    python -m venv .venv
    .venv\Scripts\activate          # Windows   (macOS/Linux: source .venv/bin/activate)
    pip install -r requirements.txt
    copy .env.example .env          # macOS/Linux: cp .env.example .env
    uvicorn app.main:app --reload   # API docs: http://localhost:8000/docs

**Frontend**
    cd frontend
    npm install
    npm run dev                     # http://localhost:5173

Switching to Postgres later = change `DATABASE_URL` in `.env`. (`docker-compose.yml` is optional.)
After pulling this update, delete `backend/dev.db` once (orders now store a service ID). If you change the models, delete `dev.db` while testing (tables are recreated on start).

## Panel API  (POST /api/v2, form-encoded)
- `action=add`    key, **service**, link, quantity -> `{order, start_count}` or `{error}`
- `action=status` key, order -> `{status, start_count, remains}`
- `action=cancel` key, order

## Service IDs
Every service has a fixed ID, defined in `backend/app/providers.py` (`SERVICES`). The panel must send it as `service`.
| ID | Network | Service |
|------|-----------|-----------|
| 0001 | Instagram | Followers |

To add a service: give it the next ID, register its provider, and it appears in the sidebar automatically.
Facebook and YouTube are already listed in `NETWORKS` with no services yet.

## Flow
add -> create order -> validate link -> invalid: Canceled + reason sent to panel
                                      -> valid: fetch start count once, status In progress
Worker (5s) advances orders. Notifier (30s) POSTs `{order, status, remains}` to PANEL_CALLBACK_URL.
The start count is sent once (in the `add` reply, or the first callback) and never repeated.
Final statuses are retried until the panel acknowledges them.

## Extending
Add a `Provider` subclass in `backend/app/providers.py` and register it as `(network, service)`.

## Deploy (GitHub + Render)
1. Push this folder to a **private** GitHub repository. `.env`, `*.db`, `.venv` and `node_modules` are git-ignored.
2. Render: New > Blueprint > pick the repo. `render.yaml` creates the database, the API (`tesky-api`) and the dashboard (`tesky-dashboard`).
3. When asked, enter temporary values for `ALLOWED_ORIGINS` and `VITE_API_URL`. After the first deploy, set:
   - `tesky-api` > Environment > `ALLOWED_ORIGINS` = the dashboard address
   - `tesky-dashboard` > Environment > `VITE_API_URL` = the API address, then redeploy the dashboard (it is read at build time)
4. Read `PANEL_API_KEY` and `SETUP_CODE` from `tesky-api` > Environment, and add `EMAIL_PROVIDER`, `EMAIL_FROM` and `EMAIL_API_KEY` (see Sign-in below).
5. Check: `curl.exe -X POST https://YOUR-API.onrender.com/api/v2 -d "key=YOUR_KEY" -d "action=balance"`
6. PerfectPanel provider API URL: `https://YOUR-API.onrender.com/api/v2`

Free plans: the API sleeps after 15 minutes idle (about a minute to wake) and the free database expires after 30 days. Use paid plans for real use.

## Sign-in (accounts + email code)
- Superadmin page: `/#/superadmin`. The first time, choose **Create account**. It needs the server's `SETUP_CODE`. After the first successful sign-in that option disappears.
- Admin page: `/#/admin` (the default). Superadmins create admins under **Team and admins** and give them a temporary password. Admins must change it at the first sign-in.
- Every sign-in: email + password, then a 6-digit code sent by email (valid 10 minutes, 5 tries). Five wrong passwords lock the account for 15 minutes.
- Email: set `EMAIL_PROVIDER` (`brevo` or `resend`), `EMAIL_FROM` and `EMAIL_API_KEY`. Render's free plan blocks SMTP, so use a web API provider there. `console` only prints codes in the log (local testing).