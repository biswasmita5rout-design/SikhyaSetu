# Supabase email OTP setup

## Supabase dashboard

1. Create a Supabase project and copy its **Project URL** and **publishable key** from **Project Settings → API Keys**. A legacy `anon`/public key is also supported. Never use a `secret` or `service_role` key in the frontend.
2. In **Authentication → Sign In / Providers → Email**, enable email sign-in and email OTP. Use an email template that includes `{{ .Token }}` so the user receives a code for the app's code-entry form.
3. Configure custom SMTP under **Project Settings → Authentication → SMTP Settings** for dependable delivery. Confirm the sender/domain with your provider and test its delivery limits.
4. Set the Site URL to the frontend URL (local development: `http://localhost:5173`) and add the actual deployed frontend origins to the redirect allow list when deploying.
5. Create or promote teacher accounts only via a trusted Supabase server/admin process by setting `app_metadata.role` to `teacher`. Never use editable `user_metadata` or frontend state as the authorization source.

## Local environment

- Frontend file: `frontend/.env.local`
  - `VITE_SUPABASE_URL` — the Supabase Project URL.
  - `VITE_SUPABASE_ANON_KEY` — the project's publishable key, or legacy anon/public key.
  - `VITE_API_BASE_URL` — optional; defaults to `http://localhost:8000`.
- Backend file: `backend/.env`
  - `SUPABASE_URL` — the same Supabase Project URL.
  - `SUPABASE_JWT_SECRET` — only for projects still signing access tokens with legacy HS256. Prefer asymmetric signing keys; leave this unset otherwise.
  - `APP_ENV` — defaults to `production`; set to `development` only on a local development server.
  - `DEMO_MODE` — defaults to `false`; set to `true` only when explicitly enabling the local demo.
- Frontend `frontend/.env.local` may set `VITE_LOCAL_DEMO_ENABLED=true` to show separate local student and teacher demo actions. It is read only by the Vite development server; production builds never enable demo actions.

Copy the placeholder files `frontend/.env.example` and `backend/.env.example` to those local paths, then replace the placeholders. `.env` files are Git-ignored. Restart the frontend and backend after editing them. Do not share or commit either local file.

The frontend validates the URL and rejects Supabase secret/service-role keys before creating its single Supabase client. It uses Supabase `signInWithOtp` to request the email code and `verifyOtp` to exchange the submitted code for a session. Session persistence and token refresh are enabled by the SDK.

The FastAPI service validates bearer JWT signature, issuer, audience, and expiry. Asymmetric JWTs are checked against the project's JWKS; legacy HS256 requires `SUPABASE_JWT_SECRET`. Student endpoints verify the authenticated subject owns the profile. Teacher endpoints require trusted `app_metadata.role` and only return students assigned to that teacher. The application database is SQLite, not Supabase Postgres, so Supabase RLS policies are not used; authorization is enforced by the API.

The API verifies access-token signatures, issuer, audience, and expiry against the project's signing keys. Do not enable demo-profile seeding for real learners. Without valid provider settings, the sign-in page explains which configuration item is missing or invalid and does not claim an OTP was sent.

## Isolated local demos

For a local walkthrough without email delivery, set `VITE_LOCAL_DEMO_ENABLED=true` in `frontend/.env.local` and set `APP_ENV=development` plus `DEMO_MODE=true` in `backend/.env`. Restart both development servers. The sign-in page offers role-specific demo actions; these do not use or change the OTP login form. The backend accepts demo tokens only while both backend flags are enabled and the request comes from loopback. Demo tokens are short-lived and held in backend memory. The student demo uses the reserved `local-demo-student` identity. The teacher demo uses a separate reserved teacher identity and two clearly named sample learners, one configured for Odia and one for English; these records are assigned only to the demo teacher. Demo data is isolated from Supabase users. Leave both demo flags disabled in production; the Vite production build suppresses demo actions regardless of the frontend flag.
