# Local sign-in and AI setup

## Local student and teacher sign-in

The sign-in page accepts a user ID and password. Configure both accounts in `backend/.env`:

- `STUDENT_LOGIN_USER_ID` and `STUDENT_LOGIN_PASSWORD`
- `TEACHER_LOGIN_USER_ID` and `TEACHER_LOGIN_PASSWORD`

The requested account IDs are set in the local backend environment. Keep passwords in `.env`, never in frontend code or committed files. The credential endpoint is available only when `APP_ENV=development`, `DEMO_MODE=true`, and the request is from loopback. Do not expose these shared demo credentials on a public server; use a production identity provider and unique passwords there.

`frontend/.env.local` should point its API proxy to the backend (`VITE_API_BASE_URL=http://127.0.0.1:8000`). `VITE_LOCAL_DEMO_ENABLED=true` is optional and enables the separate sample-data demo flow; it is not required for the configured user-ID logins.

## Open-ended AI answers

Mitra uses the Gemini API from the backend for questions beyond the built-in lesson library. Add a valid `GEMINI_API_KEY` to `backend/.env`; keep it server-side and never add it to `frontend/.env.local`. `GEMINI_MODEL` may be set to choose a model and defaults to `gemini-2.5-flash`. Restart the backend after changing the environment.

Without a Gemini key, the chatbot can still answer supported questions from its local Class 9 curriculum, but cannot provide general answers to arbitrary questions. AI replies are saved on this device only when the learner selects **Save answer**.

## Run locally

Install dependencies from `frontend/package-lock.json` and `backend/requirements.txt`, then start the services from their respective directories:

- Frontend: `npm run dev` (port 4173)
- Backend: `python -m uvicorn app.main:app --host 127.0.0.1 --port 8000`

Copy `.env.example` files to `frontend/.env.local` and `backend/.env`, fill in local settings, and restart both services. These environment files are Git-ignored; do not share or commit them.

## Optional Supabase bearer-token validation

The backend can also validate Supabase bearer tokens for clients that already have a valid session. Set `SUPABASE_URL` in `backend/.env`; legacy HS256 tokens additionally require `SUPABASE_JWT_SECRET`, while asymmetric keys are verified against Supabase JWKS. The current sign-in page uses the local user-ID flow above and does not send email OTPs.

Student API requests are restricted to the authenticated profile. Teacher endpoints require trusted `app_metadata.role` and only return students assigned to that teacher. The application database is SQLite, not Supabase Postgres, so API authorization is enforced by FastAPI rather than Supabase RLS.
