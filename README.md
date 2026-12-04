# TruckFlow — Truck Dispatching System

A full-stack truck dispatching platform with a premium black & purple UI.

| Layer    | Tech |
|----------|------|
| Frontend | React 18 (Vite), React Router, Recharts, Leaflet / React-Leaflet, Axios, Lucide icons |
| Backend  | **Python only** — FastAPI, PyMongo, bcrypt, PyJWT, ReportLab (PDF) |
| Database | MongoDB |
| API      | REST (JSON), JWT bearer auth, interactive docs at `/docs` |

Two separate interfaces with role-based access control (RBAC):

- **Dispatcher dashboard** (`/app`, login at `/login`): daily operations.
- **Admin Panel** (`/admin`, login at `/admin/login`): full system authority — users, roles, finances, activity logs and settings.

All permissions are enforced on the Python backend; the UI just hides what a role can't use.

---

## 1. Folder structure

```
truck-dispatch/
├── backend/
│   ├── app/
│   │   ├── main.py            # FastAPI app, CORS, startup (indexes, super admin, demo data)
│   │   ├── config.py          # environment variables
│   │   ├── db.py              # MongoDB connection + collections + sequential IDs
│   │   ├── security.py        # bcrypt hashing, JWT, RBAC (roles + permissions)
│   │   ├── services.py        # dispatch workflow rules, status transitions, system alerts
│   │   ├── geo.py             # city list, geocoding, OSRM routing, route interpolation
│   │   ├── sysconfig.py       # system settings document
│   │   ├── utils.py           # serialisation, activity log, notifications
│   │   ├── seed.py            # Super Admin bootstrap + demo data
│   │   └── routers/
│   │       ├── auth.py        # signup, login (user/admin portal), profile, passwords
│   │       ├── users.py       # ADMIN: users, roles, permissions, password resets
│   │       ├── fleet.py       # trucks, drivers, driver↔truck assignment, options
│   │       ├── operations.py  # customers, loads, dispatches
│   │       ├── maps.py        # simulated live tracking, route calculation, saved routes
│   │       ├── finance.py     # payments, invoices (PDF), revenue, user-wise revenue
│   │       ├── reports.py     # history & reports, CSV/PDF export, delete history
│   │       └── system.py      # dashboards, notifications, activity logs, settings
│   ├── tests/test_api.py      # API + RBAC + workflow tests
│   ├── requirements.txt
│   └── .env.example
└── frontend/
    ├── public/logo.svg
    ├── src/
    │   ├── api/client.js            # Axios instance, token storage, file downloads
    │   ├── context/                 # AuthContext (user, can(perm)), UIContext (toasts, confirm)
    │   ├── components/              # Layout (sidebar/topbar), Footer, Logo, UI kit, Charts, maps
    │   ├── pages/                   # Dashboard, Trucks, Drivers, Loads, Dispatch, Tracking,
    │   │   │                        # Routes, Customers, Payments, Reports, Profile, Notifications
    │   │   ├── auth/                # Login (user + admin), Signup, Forgot/Reset password
    │   │   └── admin/               # Admin dashboard, User/Admin management, Activity logs, Settings
    │   ├── App.jsx                  # routes + guards
    │   └── index.css                # theme
    ├── package.json
    └── .env.example
```

## 2. Requirements

- Python **3.10+**
- Node.js **18+** and npm
- MongoDB **6+**: local install, Docker, or a free MongoDB Atlas cluster

Start MongoDB locally with Docker if you don't have it installed:

```bash
docker run -d --name truckflow-mongo -p 27017:27017 mongo:7
```

## 3. Backend setup (FastAPI)

```bash
cd backend
python -m venv venv
# Windows: venv\Scripts\activate     macOS/Linux: source venv/bin/activate
pip install -r requirements.txt
cp .env.example .env        # Windows: copy .env.example .env  — then edit values
uvicorn app.main:app --reload --port 8000
```

- API: http://localhost:8000 · Swagger docs: http://localhost:8000/docs
- On first start the backend creates indexes, the **Super Admin**, and (if the DB has no trucks) **demo data**.

### Backend environment variables (`backend/.env`)

| Variable | Default | Purpose |
|---|---|---|
| `MONGO_URI` | `mongodb://localhost:27017` | MongoDB connection string (Atlas `mongodb+srv://…` works) |
| `MONGO_DB` | `truck_dispatch` | Database name |
| `JWT_SECRET` | — | **Change this** to a long random string |
| `TOKEN_HOURS` / `REMEMBER_ME_DAYS` | `12` / `30` | Session length (normal / "Remember me") |
| `SUPERADMIN_NAME/EMAIL/PASSWORD` | `admin@truckflow.com` / `Admin@12345` | Primary Super Admin created on first start |
| `CORS_ORIGINS` | `http://localhost:5173,…` | Allowed frontend origins |
| `FRONTEND_URL` | `http://localhost:5173` | Used to build password-reset links |
| `SEED_DEMO_DATA` | `true` | Insert demo data when the trucks collection is empty |
| `USE_OSRM` / `OSRM_URL` | `true` / public server | Real road routes; falls back to an estimate if unreachable |
| `USE_NOMINATIM` | `true` | Geocode places that aren't in the built-in city list |
| `DEV_SHOW_RESET_LINK` | `true` | No email server is configured, so in dev the reset link is shown on screen. Set `false` in production and send it by email |

Reset the database to fresh demo data at any time:

```bash
python -m app.seed --reset
```

## 4. Frontend setup (React)

```bash
cd frontend
npm install
cp .env.example .env        # VITE_API_URL=http://localhost:8000
npm run dev                 # http://localhost:5173
```

Production build: `npm run build` (output in `frontend/dist/`).

## 4b. Running it in VS Code

The repo ships with a `.vscode/` folder (tasks, debug configs, recommended extensions).

1. **File → Open Folder…** and pick the `truck-dispatch` folder (the one containing `backend/` and `frontend/`).
2. Install the recommended extensions when VS Code asks (Python, ESLint, MongoDB).
3. Make sure MongoDB is running (see section 2), **or** for a quick look without MongoDB, edit `backend/.env` and set
   `MONGO_URI=mongomock://` (in-memory database: demo data is recreated on every start and changes are not saved).
4. **Terminal → Run Task… → `Setup: install everything`** (first time only: creates the Python venv,
   runs `pip install` and `npm install`, and copies both `.env.example` files to `.env`).
5. **Terminal → Run Task… → `Start TruckFlow`** (or `Ctrl+Shift+B`). It starts the API and the web app in two terminals.
6. Open http://localhost:5173. In development the login page shows the demo accounts; click one to fill the form.

Debugging: open **Run and Debug** (`Ctrl+Shift+D`) and choose **Backend: FastAPI (debug)** to stop on breakpoints in
the Python code. (Stop the backend task first, since both use port 8000.) Tests: **Run Task → `Backend: run tests`**.

On Windows, if VS Code does not pick the venv automatically, press `Ctrl+Shift+P → Python: Select Interpreter` and
choose `backend\venv\Scripts\python.exe`.

## 5. Demo accounts

| Role | Login page | Email | Password |
|---|---|---|---|
| Super Admin | `/admin/login` | `admin@truckflow.com` | `Admin@12345` |
| Admin | `/admin/login` | `ayesha.admin@truckflow.com` | `Admin@123` |
| Dispatcher | `/login` | `dispatcher@truckflow.com` | `Dispatch@123` |
| Dispatcher | `/login` | `sana@truckflow.com` | `Dispatch@123` |

New sign-ups become **Dispatchers**. Change these passwords before deploying anywhere public.

## 6. Roles & permissions (RBAC)

**Admin**: everything. Only admins can manage users and admins, change roles and permissions, view activity logs, change system settings, delete history and payment records, and see user-wise revenue. The **Super Admin** (`is_super`) can never be deleted, deactivated or demoted, and only the Super Admin can edit or reset that account.

**Dispatcher**: gets a per-user permission list that admins can change in *User Management → lock icon*. The defaults are:

`trucks.view, drivers.view, loads.view, loads.manage, dispatch.view, dispatch.manage, tracking.view, routes.view, routes.manage, customers.view, reports.view, reports.export`

Admins can also grant `trucks.manage`, `drivers.manage`, `customers.manage`, `payments.view` and `payments.manage`. Dispatchers only see revenue figures if they hold `payments.view`, and their History & Reports show only the records they dispatched.

How it's enforced: every endpoint declares `Depends(require_permission(...))` or `Depends(require_admin)`. The admin login rejects non-admins. Changing a password, role or active status bumps a `token_version`, which signs out existing sessions immediately.

## 7. Dispatch workflow rules

- Only **Pending** loads can be dispatched.
- A truck must be **Available** and a driver **Available** (with an unexpired license). Neither can already be on an active load.
- Cargo weight can't exceed the truck's capacity.
- Status flow: `Assigned → Picked Up → In Transit → Delivered`, and any active status can go to `Cancelled`. Invalid jumps are rejected.
- On assignment, the truck goes **On the Road** and the driver **On Duty**.
- On delivery, both are released, the truck's location moves to the destination, a history record is written, and a **Pending invoice** is created automatically.
- Cancelling a dispatch releases both and either cancels the load or returns it to Pending.

## 8. Live tracking (simulated)

No GPS hardware is connected, so tracking is **simulated** and clearly labelled that way in the UI. Each truck on an active dispatch is placed along its planned route according to the time elapsed between its dispatch date and ETA. The **Demo movement loop** toggle replays each route every 2 minutes for presentations.

To plug in real GPS later, have devices post coordinates to a new endpoint and return them from `GET /api/tracking` instead of the interpolated position.

## 9. Notifications

The system generates notifications for: new load, truck assigned, driver assigned, delivery completed, delayed delivery (past ETA), licenses expiring within N days, trucks due for maintenance, and pending and overdue payments. Payment alerts only go to users with payments access.

Admins can switch notification types on or off globally. Each user can mute types in *Account Settings*.

## 10. Running the tests

```bash
cd backend
MONGO_URI=mongomock:// USE_OSRM=false USE_NOMINATIM=false pytest -q
```

On Windows PowerShell, set the variables first: `$env:MONGO_URI="mongomock://"; $env:USE_OSRM="false"; $env:USE_NOMINATIM="false"; pytest -q`.

The tests use `mongomock`, an in-memory MongoDB emulator, so they need no database server. They cover signup and login, admin-route protection, dispatcher permission limits, Super Admin protection, permission grants, the full dispatch → delivery → payment → invoice flow, double-booking prevention, reports and exports, tracking and routing.

## 11. Main API endpoints

| Area | Endpoints |
|---|---|
| Auth | `POST /api/auth/signup`, `POST /api/auth/login` (`portal: user\|admin`), `GET/PUT /api/auth/me`, `POST /api/auth/change-password`, `/forgot-password`, `/reset-password`, `/logout` |
| Admin users | `GET/POST /api/admin/users`, `PUT/DELETE /api/admin/users/{id}`, `PATCH …/status`, `PATCH …/role`, `PUT …/permissions`, `POST …/reset-password`, `GET …/activity` |
| Fleet | `GET/POST /api/trucks`, `GET/PUT/DELETE /api/trucks/{id}`, `GET/POST /api/drivers`, `…/{id}`, `POST /api/drivers/{id}/assign-truck` |
| Operations | `/api/customers`, `/api/loads` (+ `PATCH /{id}/status`), `/api/dispatches` (+ `POST /check`, `PUT /{id}`, `PATCH /{id}/status`) |
| Maps | `GET /api/tracking`, `POST /api/routes/calculate`, `GET/POST /api/routes`, `DELETE /api/routes/{id}` |
| Finance | `GET /api/payments`, `/summary`, `POST /api/payments`, `POST /{id}/record`, `PUT/DELETE /{id}`, `GET /{id}/invoice` (PDF), `GET /api/admin/finance/user-revenue` |
| Reports | `GET /api/reports?type=…`, `GET /api/reports/export?format=csv\|pdf`, `POST /api/reports/delete` (admin) |
| System | `GET /api/dashboard`, `GET /api/admin/dashboard`, `/api/notifications…`, `GET /api/admin/activity`, `GET/PUT /api/admin/settings`, `GET /api/settings/public` |

## 12. MongoDB collections

`users, trucks, drivers, loads, dispatches, customers, routes, payments, notifications, delivery_history, activity_logs, settings, password_resets, counters`

Records reference each other by ObjectId: `load.customer_id`, `load.truck_id`, `load.driver_id`, `dispatch.load_id/truck_id/driver_id`, `payment.load_id/customer_id`, `truck.assigned_driver_id ↔ driver.assigned_truck_id`, `dispatch.created_by → users`. Human-readable codes (`TRK-0001`, `LD-0042`, `DSP-…`, `PAY-…`) come from the `counters` collection.
