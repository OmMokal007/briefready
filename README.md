# ScopeGuard

ScopeGuard is a client-side scope review and scope-creep guard for freelance and agency work. Paste a client message, pick a project type, and get a deterministic rulebook review, project brief, delivery checklist, client questions, India-first effort estimate and a printable Scope Agreement (v1). Later follow-up messages are compared with the approved v1 snapshot and classified as **in scope**, **out of scope** or **unclear**, with extra effort, INR delta and WhatsApp/email reply drafts.

No database, accounts, API keys or server-side persistence are used. Working state and approved snapshots stay in the browser session and can be exported/imported as JSON. Built-in rulebooks and the effort table live as editable JSON under `backend/app/rules/`.

## Pages

| Route | Purpose |
| --- | --- |
| `/` | Intake & Rulebook — paste client message, pick a project type, preview rules |
| `/workspace` | Scope Review & Agreement — Review, Brief, Checklist, Client Questions, Estimate, Changes tabs; Approve Scope (v1); Markdown exports; print/PDF |
| `/changes` | Scope Creep Guard — import/export approved v1 snapshots, check follow-ups, copy replies, change history |
| `/rules` | Rulebooks & Effort Table — inspect/edit JSON rulebook sections, import/export scope packs, reset built-ins |

## API

Existing BriefReady endpoints remain unchanged: `GET /health`, `GET /api/status`, `POST /api/review`, `POST /api/analyze`.

ScopeGuard adds:

- `GET /api/rulebooks` — assembled built-in scope pack.
- `POST /api/scope-review` — deterministic analysis with verbatim quote grounding, 0–100 risk score, timeline realism and indicative effort estimate. Optional `pack`, `timeline_days`, `budget_inr`.
- `POST /api/scope-check` — stateless comparison of a follow-up message against an approved v1 snapshot. Optional `pack`.

New endpoints are rate-limited (10 requests/minute per IP) and validate strictly (422 on invalid/extra fields or packs).

## Run locally

```bash
# Backend (from backend/)
.venv/bin/uvicorn app.main:app --reload --port 8000

# Frontend (from frontend/)
npm run dev -- --port 5173
```

The Vite dev server proxies `/api` to `http://127.0.0.1:8000`. Routes use the browser History API; configure the static host to fall back to `index.html`.

## Verify

```bash
cd backend && .venv/bin/pytest -v
cd frontend && npx tsc --noEmit && npm run build
```
