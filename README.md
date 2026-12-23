# BriefReady

BriefReady is a stateless, India-first scope-review and scope-creep guard for freelancers and small agencies. Paste a client message, pick a project type, and get a deterministic rulebook review, editable project brief, delivery checklist, client questions, INR/effort estimate, and a printable Scope Agreement (v1). Later follow-up messages are compared against the approved v1 snapshot and classified as **in scope**, **out of scope**, or **unclear**, complete with extra effort, INR delta, and WhatsApp/email reply drafts.

No database, user accounts, API keys on the client, or server-side persistence are used. Working state and approved snapshots stay in the browser session (`sessionStorage`) and can be exported/imported as JSON. Built-in rulebooks (`common.json`, `ecommerce.json`, `landing_page.json`, `mobile_app.json`) and the effort table (`effort_table.json`) live as editable JSON under `backend/app/rules/`.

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

## Run Locally

### 1. Prerequisites
- Python 3.13+ with a virtual environment in `backend/.venv`
- Node.js + npm for `frontend/`
- [Ollama](https://ollama.com/) running locally with `qwen3.5:9b` pulled (`ollama pull qwen3.5:9b`) for local LLM-assisted extraction

### 2. Backend (FastAPI + Uvicorn)
```bash
cd backend
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
cp .env.example .env   # if present; configure OLLAMA_BASE_URL / OLLAMA_MODEL if needed
.venv/bin/uvicorn app.main:app --reload --host 127.0.0.1 --port 8000