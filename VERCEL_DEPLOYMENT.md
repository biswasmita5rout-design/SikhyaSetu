# Deploy SikhyaSetu on Vercel

The repository is configured as one Vercel project: Vercel builds the Vite frontend and serves it with the FastAPI application using its [Python runtime](https://vercel.com/docs/frameworks/backend/fastapi). API requests use the same domain, so `VITE_API_BASE_URL` is not required.

## 1. Import the GitHub repository

In Vercel, create a project from `biswasmita5rout-design/SikhyaSetu`. Use the repository root as the project root and leave the output setting at its default; `index.py` exposes FastAPI, and `vercel.json` builds the frontend and configures the function.

## 2. Create a persistent PostgreSQL database

Create a PostgreSQL database with a pooled connection URL, for example through Neon or Supabase. Add the URL as `DATABASE_URL` in the Vercel project's environment variables. The app deliberately refuses to use its local SQLite file in Vercel production or preview deployments because serverless files are not durable.

The database schema is created when the FastAPI application starts. Keep separate database URLs for Preview and Production if you want to isolate test data.

## 3. Add Vercel environment variables

Add these in **Project Settings → Environment Variables**. Do not commit their values:

| Variable | Required | Notes |
| --- | --- | --- |
| `DATABASE_URL` | Yes | Pooled PostgreSQL connection URL |
| `AUTH_JWT_SECRET` | Yes | Random secret, at least 32 characters |
| `STUDENT_LOGIN_USER_ID` | Yes | Student portal account ID |
| `STUDENT_LOGIN_PASSWORD` | Yes | Use a unique password of at least 12 characters |
| `TEACHER_LOGIN_USER_ID` | Yes | Teacher portal account ID |
| `TEACHER_LOGIN_PASSWORD` | Yes | Use a different unique password of at least 12 characters |
| `GEMINI_API_KEY` | For general AI answers | Keep it in Vercel's backend environment variables only |
| `APP_ENV` | Yes | Set to `production` |
| `DEMO_MODE` | Yes | Set to `false` |
| `CORS_ALLOWED_ORIGINS` | Optional | Comma-separated origins for any separate frontend domains |
| `SARVAM_API_KEY` | Optional | Enables Odia speech synthesis |

Generate a signing secret locally with:

```sh
python -c "import secrets; print(secrets.token_urlsafe(48))"
```

The existing student and teacher accounts are shared demo accounts, not individual user accounts. The student account uses one shared learner profile and the teacher account shows seeded example learners. Do not use these shared accounts for real student records; a public deployment for real learners needs per-user authentication and role assignment.

## 4. Deploy and verify

Redeploy after adding the environment variables. Check `https://<your-domain>/api/health`, then test student sign-in, teacher sign-in, the chatbot, and a page refresh. Learning progress is stored in PostgreSQL. Saved chatbot answers remain in the current browser's IndexedDB and are not synced between devices.

The local development sign-in remains loopback-only. Production credentials are read from Vercel environment variables, and production sessions are signed JWTs that do not depend on server memory.
