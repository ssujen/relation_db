# RelationDB — Graph-Relational AI PWA Dashboard

A mobile-first Progressive Web App (PWA) and desktop dashboard that maps human connections in **FalkorDB** and explores or updates them using an autonomous AI Agent built on the **Google Antigravity SDK**.

## Architecture

- **Frontend (PWA)**: Vite + React + TypeScript (`frontend/`) compiled to static assets and served by FastAPI, with a Web App Manifest, adaptive icons, and Service Worker for standalone installation on Android (Pixel 9 Pro) and desktop browsers, plus read-only offline caching of the last loaded graph.
- **Backend API**: FastAPI + Uvicorn (`src/app.py`) exposing REST endpoints for People, Relationships, Graph snapshots, and AI Agent chat.
- **Graph Database**: FalkorDB (`src/database.py`), storing `Person {name, location}` nodes and directed `RELATES_TO {type, sentiment}` edges (supports preset and custom relationship types).
- **AI Agent**: Google Antigravity SDK (`src/agent.py`) with full CRUD tools (`run_cypher_query`, `upsert_person`, `upsert_relationship`, `delete_relationship`, `delete_person`) and persisted conversation history in `.chats/`.

## Local Development

### 1. Backend
```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
# Edit .env and set GOOGLE_API_KEY
```

### 2. Frontend PWA Build
```bash
npm --prefix frontend install
npm --prefix frontend run build
```

### 3. Run Locally
```bash
uvicorn src.app:app --host 127.0.0.1 --port 8085 --reload
```
For frontend hot-reload during development, also run:
```bash
npm --prefix frontend run dev
```

### 4. Tests & Agent CLI
```bash
pytest -v
python src/agent.py --query "Who is in my network?"
```

## Production Deployment (`ssujen-dev-vm` + Caddy)

Deployment templates live in `deploy/`:
- `deploy/relationdb.service` — `systemd` unit running Uvicorn on `127.0.0.1:8085` with `EnvironmentFile` pointing to a `chmod 600` `.env`.
- `deploy/Caddyfile.snippet` — HTTPS reverse proxy for `https://relation.ssujen.ai` with Caddy Basic Auth (keeping `/manifest.webmanifest` and `/icons/*` readable so Android Chrome installs the standalone WebAPK cleanly).
