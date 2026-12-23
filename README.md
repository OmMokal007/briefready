# BriefReady

BriefReady is a stateless, India-first scope-review and scope-creep guard for freelancers and small agencies. Paste a client message, pick a project type, and get a deterministic rulebook review, editable project brief, delivery checklist, client questions, INR/effort estimate, and a printable Scope Agreement (v1). Later follow-up messages are compared against the approved v1 snapshot and classified as **in scope**, **out of scope**, or **unclear**, complete with extra effort, INR delta, and WhatsApp/email reply drafts.

No database, user accounts, API keys on the client, or server-side persistence are used. Working state and approved snapshots stay in the browser session (`sessionStorage`) and can be exported/imported as JSON. Built-in rulebooks (`common.json`, `ecommerce.json`, `landing_page.json`, `mobile_app.json`) and the effort table (`effort_table.json`) live as editable JSON under `backend/app/rules/`.

The scope-review and scope-check endpoints are deterministic and never call an LLM. The backend also keeps LLM-assisted brief-extraction routes (`POST /api/analyze`, `POST /api/review`) powered by [Requesty.ai](https://requesty.ai) (OpenAI-compatible router, free models available). A `REQUESTY_API_KEY` is required to start the backend.

## Pages

| Route | Purpose |
| --- | --- |
| `/` | Intake & Rulebook — paste client message (up to 8,000 chars), pick a project type, preview rules |
| `/workspace` | Scope Review & Agreement — Review, Brief, Checklist, Client Questions, Estimate, and Changes tabs; Approve Scope (v1); Markdown exports; print/PDF |
| `/changes` | Scope Creep Guard — import/export approved v1 snapshots, check follow-ups, copy replies, change history |
| `/rules` | Rulebooks & Effort Table — inspect/edit JSON rulebook sections, import/export scope packs, reset built-ins |

## API

Core endpoints: `GET /health`, `GET /api/status`, `POST /api/review`, `POST /api/analyze`.

Scope review & guard endpoints:

- `GET /api/rulebooks` — assembled built-in scope pack.
- `POST /api/scope-review` — deterministic analysis with verbatim quote grounding, 0–100 risk score, timeline realism, and indicative effort estimate. Optional `pack`, `timeline_days`, `budget_inr`.
- `POST /api/scope-check` — stateless comparison of a follow-up message against an approved v1 snapshot. Optional `pack`.

Scope endpoints are rate-limited (10 requests/minute per IP) and validate strictly (422 on invalid/extra fields or packs).

## LLM provider: Requesty.ai

LLM-assisted routes call Requesty.ai's OpenAI-compatible Chat Completions endpoint:

- Base URL: `https://router.requesty.ai/v1` (`REQUESTY_BASE_URL`)
- Model: `google/gemma-4-31b-it` by default (`REQUESTY_MODEL`) — a free model that works with a zero balance
- Auth: `Authorization: Bearer <REQUESTY_API_KEY>` (header injected server-side; the key never reaches the browser)

1. Sign up at [app.requesty.ai](https://app.requesty.ai) (no credit card needed).
2. Create an inference API key on the API Keys page.
3. Set `REQUESTY_API_KEY` in `backend/.env` locally, or in the backend host's environment variables.

The server refuses to start without `REQUESTY_API_KEY` and fails with a clear message. Free models have per-organization rate limits (currently 200 requests/day, 20 requests/minute on new accounts); see the [free models docs](https://docs.requesty.ai/features/free-models) for the current list and limits. Keep `ENABLE_FALLBACK=false` for strict 503s, or `true` to return a graceful fallback payload when the provider is unavailable.

## Run Locally

### 1. Prerequisites

- Python 3.13+ (a virtual environment in `backend/.venv` is recommended)
- Node.js + npm for `frontend/`
- A free Requesty.ai API key

### 2. Backend (FastAPI + Uvicorn)

```bash
cd backend
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
cp .env.example .env   # then set REQUESTY_API_KEY (and optionally REQUESTY_MODEL)
.venv/bin/uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

On Windows (PowerShell):

```powershell
cd backend
py -m venv .venv
.venv\Scripts\pip install -r requirements.txt
Copy-Item .env.example .env   # then set REQUESTY_API_KEY
.venv\Scripts\uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

### 3. Frontend (Vite + React)

```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:5173. Vite proxies `/api` to `http://127.0.0.1:8000` in development, so no frontend env var is needed locally.

### 4. Tests

```bash
cd backend
.venv/bin/pytest
```

## Deploy

### Frontend on Vercel

1. Import the repository in Vercel and set **Root Directory** to `frontend` (Vite is auto-detected).
2. Add the environment variable `VITE_API_BASE_URL` = your backend origin (e.g. `https://briefready-api.onrender.com`) for Production and Preview.
3. Deploy. `frontend/vercel.json` adds SPA rewrites so `/workspace`, `/changes`, and `/rules` resolve to `index.html`.

### Backend on Render (Free Web Service)

1. Create a **Web Service** from the repository with **Root Directory** `backend`.
2. Build command: `pip install -r requirements.txt`
3. Start command: `uvicorn app.main:app --host 0.0.0.0 --port $PORT`
4. Health check path: `/health`
5. Environment variables:
   - `REQUESTY_API_KEY` = your Requesty.ai key (required)
   - `REQUESTY_MODEL` = `google/gemma-4-31b-it` (optional)
   - `CORS_ORIGINS` = your Vercel URL(s), comma-separated (e.g. `https://briefready.vercel.app`)
   - `CORS_ORIGIN_REGEX` = `https://.*\.vercel\.app` (optional, for preview deployments)
6. Deploy. The free instance spins down after inactivity, so the first request may take ~30–60 seconds.
