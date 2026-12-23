# BriefReady

A scope review and scope-creep guard for freelance and agency work.

Paste a client's message and BriefReady turns it into a reviewable scope: what is confirmed, unclear or missing, which questions to ask, and roughly what it will cost in INR. Once you approve that scope as v1, later requests are checked against it and marked *in scope, **out of scope* or *unclear*.

The analysis is rule-based. The website needs *no AI model, API key, database or account*.

## Features

- Scope review with quotes taken verbatim from the client's message
- Risk score (0–100), vague-wording detection and timeline check
- Project brief, delivery checklist and client questions
- India-first effort and cost estimate (indicative only)
- Printable Scope Agreement and Markdown export
- Change checking with extra effort, cost difference and WhatsApp/email reply drafts
- Editable rulebooks, with JSON import and export
- Three project types: e-commerce, landing page and mobile app

## Tech stack

| Layer | Tools |
| --- | --- |
| Frontend | React 19, TypeScript, Vite 6 |
| Backend | Python, FastAPI, Pydantic 2 |
| Rules and pricing | JSON files |
| Storage | Browser sessionStorage only |

## Run the website

### Prerequisites

- Python 3.10 or newer
- Node.js 22 (or 20 LTS) with npm

You need *two terminals*: one for the backend and one for the frontend.

### 1. Backend (terminal 1)

macOS or Linux:

bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt httpx
python -m uvicorn app.main:app --reload --port 8000


Windows (PowerShell):

powershell
cd backend
py -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt httpx
python -m uvicorn app.main:app --reload --port 8000


httpx is installed separately because the code imports it but requirements.txt does not list it.

To check the backend, open <http://127.0.0.1:8000/health>. Interactive API docs are at <http://127.0.0.1:8000/docs>.

### 2. Frontend (terminal 2)

bash
cd frontend
rm -rf node_modules      # PowerShell: Remove-Item -Recurse -Force node_modules
npm ci
npm run dev


Open *<http://localhost:5173>*.

Removing node_modules matters if you copied the project from another computer. The packages include files built for one operating system, and a folder installed on a Mac will not run on Windows or Linux.

### Try it

1. On the home page, choose *E-commerce* and paste:
   > I need a simple online store with UPI payments, launch quickly, budget is small.
2. Run the review and look through the workspace tabs.
3. Approve the scope (v1).
4. Go to *Changes* and check a follow-up such as Can you also add a mobile app?

## Pages

| Route | Purpose |
| --- | --- |
| / | Paste the client message, choose a project type, preview rules |
| /workspace | Review, brief, checklist, questions, estimate, approval and export |
| /changes | Check follow-up requests against the approved scope |
| /rules | Edit rulebooks and the effort table, import or export them |

## API

| Method and path | Purpose | Used by the website |
| --- | --- | --- |
| GET /api/rulebooks | Built-in rulebooks and effort table | Yes |
| POST /api/scope-review | Analyse a client message | Yes |
| POST /api/scope-check | Compare a change with the approved scope | Yes |
| GET /health | Health check | No |
| GET /api/status | Processing mode | No (legacy) |
| POST /api/review | Model-based review | No (legacy, needs Ollama) |
| POST /api/analyze | Model-based extraction | No (legacy, needs Ollama) |

All POST endpoints are limited to 10 requests per minute per IP address.

Example:

bash
curl -X POST http://127.0.0.1:8000/api/scope-review \
  -H "Content-Type: application/json" \
  -d '{"text":"I need an online store with UPI payments","project_type":"ecommerce"}'


project_type is ecommerce, landing_page or mobile_app.

## Configuration

Everything has a default, so no configuration is needed to run the website.

| Variable | Default | Purpose |
| --- | --- | --- |
| CORS_ORIGINS | localhost ports 3000 and 5173 | Comma-separated allowed origins |
| OLLAMA_MODEL | qwen3.5:9b | Model for the legacy endpoints |
| OLLAMA_HOST, OLLAMA_PORT | localhost, 11434 | Ollama address |
| OLLAMA_BASE_URL | Built from host and port | Full Ollama URL |
| ENABLE_FALLBACK | false | Return a friendly message from /api/analyze if Ollama is down |
| REVIEW_MODE | Local demo | Mode label for /api/review |

A .env file is not loaded automatically. To use one, copy .env.example to .env and start the backend with:

bash
python -m uvicorn app.main:app --reload --port 8000 --env-file .env


RATE_LIMIT_REQUESTS appears in .env.example but has no effect. The limit is set in app/config.py.

## Tests and production build

With the backend virtual environment active:

bash
cd backend
pytest -v


For the frontend:

bash
cd frontend
npm run build      # type-check and build into dist/
npm run preview    # serve the build at http://localhost:4173


The backend must still be running while you use the preview.

## Deployment notes

The backend does not serve the frontend. To deploy:

1. Host frontend/dist/ on a static host.
2. Make unknown routes fall back to index.html, so that reloading /workspace works.
3. Forward /api requests to the FastAPI server from the same domain. The frontend calls relative /api paths, and the Vite proxy exists only in development and preview.
4. Run uvicorn without --reload.

## Project structure

text
backend/
  app/
    main.py          API routes, validation, CORS
    scopeguard.py    Rule-based review and change checking
    rules/           Rulebooks and effort table (JSON)
    ratelimit.py     In-memory rate limiter
    llm.py           Ollama client (legacy endpoints)
  tests/
frontend/
  src/
    main.tsx         Entry point
    scopeguard/      The active app: pages, components, API client
    Review.tsx       Old interface, not used by the app
  public/            Static assets


## Known limitations

- Data lasts only for the browser tab. Export the approved scope to keep it.
- Results come from keyword rules, so review them before sending anything to a client.
- Estimates are indicative and are not quotes.
- The rate limiter trusts the X-Forwarded-For header, which a client can fake to bypass the limit. Fix this before public deployment by accepting the header only from your own proxy.
- Rate-limit counts are held in memory, so they reset on restart and are not shared between server processes.
-
