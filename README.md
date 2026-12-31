# WasteToWatt

WasteToWatt routes citizen waste reports to the right material recovery partner and records verified collection and processing outcomes. This repository contains the backend API for the frontend to be built by the team.

## Backend scope

- Public waste report submission with a JPEG, PNG, or WebP photo and GPS coordinates
- Gemini image classification into wet, dry combustible, recyclable, e-waste, mixed, or hazardous
- Duplicate detection for open reports of the same category within 50 metres
- PIN-protected partner queue and status transitions: `reported` -> `accepted` -> `collected` -> `processed`
- Partner-entered collected kg, processed kg, and kWh; processed weight cannot exceed collected weight
- Public summary, category totals, and map points without exposing report photos or notes
- SQLite for local development and PostgreSQL for hosted deployment

## Run locally (Windows PowerShell)

```powershell
py -3.14 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
Copy-Item .env.example .env
```

Set `SECRET_KEY` and `PARTNER_PIN` in `.env`. For AI classification, also set `GEMINI_API_KEY` and a current `GEMINI_MODEL` from Google AI Studio. Without Gemini credentials, the API records the report as `mixed` and logs that fallback; it does not claim an AI classification was performed.

```powershell
flask --app app run --debug
```

The API is at `http://127.0.0.1:5000/api/v1`. OpenAPI documentation is available at `/api/v1/openapi.json`; `/health` reports service readiness. The app creates tables on startup for the hackathon MVP. For an existing deployed database, back it up before changing schema; production migrations are a follow-up before the schema evolves.

## Run the frontend locally

The dependency-free frontend in `frontend/` is served by Flask at `/`. Start the API as above and open `http://127.0.0.1:5000`. Since the frontend and API share an origin, this path does not need CORS configuration.

To serve the frontend separately for static development, allow its exact origin in `.env`:

```dotenv
CORS_ORIGINS=http://127.0.0.1:5173
```

Restart Flask after changing `.env`. In a second PowerShell window, from the repository root run:

```powershell
py -m http.server 5173 --directory frontend
```

Open `http://127.0.0.1:5173`. The page loads public impact totals, lets people submit a geotagged photo report and look up its status, and provides the partner PIN login and report workflow. Browser location access requires localhost or HTTPS. Partner login and updates use the API session cookie and CSRF token; use the configured `PARTNER_PIN` from `.env`.

When Flask serves the page, the frontend uses the same-origin `/api/v1`. With the separate local static server on port `5173`, it uses port `5000` for the API. To point it at another API, set `localStorage.setItem('w2w-api-base', 'https://your-api.example/api/v1')` in that browser's developer console and reload. The API must allow the exact frontend origin in `CORS_ORIGINS` and support credentialed requests.

## Share a pull request preview

Flask serves both the frontend and API from the same origin, so the existing Render web service can host the app without a separate static-site service. Connect the GitHub repository to a Render web service using the settings in [Deploy to Render](#deploy-to-render), and set `SECRET_KEY`, `PARTNER_PIN`, and `COOKIE_SECURE=true` in the service environment. CORS is not needed for the same-origin frontend.

In the Render service dashboard, open **Previews** and enable automatic pull request previews. Render creates a temporary HTTPS URL for a pull request and refreshes it after pushes to that pull request's branch. For this PR, the preview will follow `akash/frontend-mvp`; share the preview URL Render posts to the PR. Render removes the preview when the pull request is closed or merged.

Preview services initially copy the base service's environment. Before sharing a preview, give it its own `SECRET_KEY`, `PARTNER_PIN`, and non-production `DATABASE_URL` so preview submissions and partner updates do not use the main service's data. Preview instances are billed at the same rate as the base service. See [Render service previews](https://render.com/docs/service-previews) for preview behavior and billing.

## Frontend contract

All JSON responses use `{"data": ...}` or `{"error": {"code": ..., "message": ...}}`. Report submission uses `multipart/form-data` fields `photo`, `lat`, `lng`, and optional `note`. Partner login uses JSON `{ "pin": "..." }`; it returns a CSRF token. Send that token as `X-CSRF-Token` on partner state-changing requests and keep the session cookie. Configure `CORS_ORIGINS` with the exact frontend origin(s) if frontend and API are hosted separately.

### Routes

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/health` | Public | Liveness and database readiness |
| GET | `/api/v1/categories` | Public | Waste category labels and routing partner |
| POST | `/api/v1/reports` | Public | Submit photo and coordinates |
| GET | `/api/v1/reports/{id}` | Public | Read a report without its photo |
| GET | `/api/v1/reports/{id}/photo` | Partner | View original uploaded photo |
| POST | `/api/v1/partner/login` | Public | Start partner session and obtain CSRF token |
| POST | `/api/v1/partner/logout` | Partner | End partner session |
| GET | `/api/v1/partner/reports` | Partner | List reports in the partner queue |
| PATCH | `/api/v1/partner/reports/{id}` | Partner | Accept, collect, or process a report |
| GET | `/api/v1/dashboard` | Public | Totals, category kg, and map points |

Partner updates accept one transition at a time: `{ "status": "accepted" }`, `{ "status": "collected", "collected_kg": 12.5 }`, or `{ "status": "processed", "processed_kg": 12, "energy_kwh": 8 }`. All weights are entered by the partner, not estimated from an image.

## Configuration

See `.env.example`. `DATABASE_URL` defaults to local SQLite at `instance/waste.db`; set a Neon PostgreSQL connection URL in Render. Production requires a persistent `SECRET_KEY`, a strong `PARTNER_PIN`, and HTTPS. Set `COOKIE_SECURE=true` when HTTPS is enabled. Upload size is capped at 3 MB.

## Deploy to Render

Create a web service from this repository. Build command: `pip install -r requirements.txt`. Start command: `gunicorn app:app`. Add `SECRET_KEY`, `PARTNER_PIN`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `DATABASE_URL`, and `COOKIE_SECURE=true` under the service's environment settings. Never commit `.env` or API keys.

## GitHub readiness

The repository includes `.gitignore` and `.env.example`; `.env` is ignored. Before pushing, check `git status` and make sure no real secrets, database files, or uploaded photos are staged. Connect the GitHub remote and push using your own account credentials.

## Known MVP limits

- The guide has no real partner integrations; one shared PIN represents the demo partner role.
- If Gemini is not configured or fails, the report is explicitly routed as `mixed` for manual sorting.
- Photo-only classification cannot inspect the contents beneath a pile.
- This MVP has no user accounts, rate limiting, live-photo proof, or audit log.
- Schema creation is automatic for a fresh database; use database migrations before future schema changes to an established deployment.
