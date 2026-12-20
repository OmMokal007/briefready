# BriefReady

Stateless client-request review app that turns vague project notes into a structured review, editable brief, checklist, and client questions—without persisting user data or inventing facts.

## What It Does
- **Quote-grounded review:** Separates `Confirmed`, `Unclear`, and `Missing` scope items and checks quotes against the pasted text.
- **Deterministic question fallback:** `backend/app/review_fallback.py` fills in up to 5 plain-language questions for `Missing`/`Unclear` categories when the model returns fewer than 3.
- **Guided intake & exports:** `frontend/src/intakeHelper.ts` and `frontend/src/intake.css` add starter packs (*Goods marketplace*, *B2B wholesale catalog*, *Service / slot booking*, *Launch / lead site*), `[Client answer]`-tagged follow-ups, a client follow-up message, and a builder handoff prompt.
- **Strict privacy boundaries:** No database or user accounts; starter packs are explicitly labeled as unconfirmed suggestions, not quotes.

## Stack
- **Frontend:** React, TypeScript, Vite (`frontend/`)
- **Backend:** FastAPI, Pydantic v2 (`backend/`), 72 pytest tests passing
- **Local runtime LLM:** Ollama (`qwen3.5:9b`) with thinking-field fallback

## Run Locally

### 1. Backend
```bash
cd backend
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/uvicorn app.main:app --reload --port 8000
