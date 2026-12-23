# Orbit AI — GitHub + Render deployment

This is a standalone migration of Orbit from AppDeploy to a conventional React + Express stack.

## What is included

- React/Vite frontend with Orbit's dark green visual design
- Google sign-in through Supabase Auth
- Per-user saved conversations in Supabase Postgres
- OpenAI chat responses (default: `gpt-4.1-mini`)
- OpenAI image generation (default: `gpt-image-1`)
- Private Supabase Storage bucket for generated images
- Express API with server-side authentication checks
- Render deployment blueprint and health check

> This is a migration starter, not a claim that your external accounts are already configured. You must create and configure Supabase and OpenAI credentials before it can work online. OpenAI API usage may incur charges and is separate from a ChatGPT subscription.

## 1. Create Supabase

1. Create a project at https://supabase.com/.
2. Open **Project Settings → API** and copy the Project URL, anon/public key and service_role key.
3. Open **SQL Editor**, create a new query, paste all of `supabase/schema.sql`, and run it.
4. Open **Authentication → Providers → Google** and enable Google.
5. In Google Cloud Console, configure an OAuth client. Use the callback URL shown by Supabase under its Google provider settings as the Google OAuth redirect URI.
6. In Supabase **Authentication → URL Configuration**, set the Site URL to your future Render URL, for example `https://orbit-ai.onrender.com`. Add that URL to Redirect URLs. During local testing, also add `http://localhost:5173`.

Keep the service_role key private. It bypasses Row Level Security and belongs only in Render environment variables.

## 2. Create an OpenAI API key

1. Visit https://platform.openai.com/api-keys and create an API key.
2. Make sure API billing/credits and access to the selected models are configured.
3. Do not paste the key into frontend code or commit it to GitHub.

A ChatGPT subscription does not automatically include API usage.

## 3. Run locally (optional)

Requirements: Node.js 20 or newer.

```bash
npm install
cp .env.example .env
```

Fill `.env` with the Supabase and OpenAI values. Also create `.env.local` for the Vite frontend with:

```env
VITE_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY
```

Then run the API and frontend in separate terminals:

```bash
npm start
```

```bash
npm run dev
```

The frontend runs at `http://localhost:5173`. For local dev, Vite needs an API proxy; easiest is to use the Render-style single-server deployment after `npm run build`, or add a Vite proxy if developing the API and frontend simultaneously. The production Render service serves both from one origin.

## 4. Upload to GitHub

1. Create a new GitHub repository named `orbit-ai`.
2. Keep it private if you prefer.
3. Extract this ZIP and upload the files/folders to the repository root. Ensure `package.json`, `server/`, `src/`, `supabase/`, and `render.yaml` are at the root.
4. Never upload `.env`, `.env.local`, API keys, or the Supabase service_role key.

You can also use Git:

```bash
git init
git add .
git commit -m "Prepare Orbit for Render"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/orbit-ai.git
git push -u origin main
```

## 5. Deploy on Render

1. Sign in at https://render.com/ and choose **New → Blueprint** (or create a Web Service).
2. Connect GitHub and select `orbit-ai`.
3. Render detects `render.yaml`. Confirm the service settings.
4. In the service's **Environment** page, add these values:
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `OPENAI_API_KEY`
   - `OPENAI_CHAT_MODEL` = `gpt-4.1-mini`
   - `OPENAI_IMAGE_MODEL` = `gpt-image-1`
   - `VITE_SUPABASE_URL` = same Supabase project URL
   - `VITE_SUPABASE_ANON_KEY` = same public anon key
5. Deploy. Render will provide an `https://...onrender.com` URL.
6. Copy that exact URL into Supabase **Authentication → URL Configuration** as the Site URL and an allowed Redirect URL.
7. Test Google sign-in, a normal chat, refresh/history, image creation, and sign-out.

## Environment variables

### Render (server-side)
| Name | Purpose |
|---|---|
| `SUPABASE_URL` | Supabase project URL |
| `SUPABASE_ANON_KEY` | Public anon key used by server auth verification |
| `SUPABASE_SERVICE_ROLE_KEY` | Private server-only database/storage access |
| `OPENAI_API_KEY` | Private OpenAI API key |
| `OPENAI_CHAT_MODEL` | Chat model; default `gpt-4.1-mini` |
| `OPENAI_IMAGE_MODEL` | Image model; default `gpt-image-1` |
| `PORT` | Set automatically by Render |
| `NODE_ENV` | `production` |

### Frontend build-time variables
The included single-service Render build serves the frontend and API from the same origin. For this deployment, the browser Supabase client also needs:
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`

Add both to Render Environment as well. They are public project configuration, not secrets. Then trigger a new deploy so Vite embeds them during the build.

## Notes / limitations

- Render's free web services may sleep when idle and can take a little while to wake. Paid hosting may be needed for always-on usage.
- OpenAI API usage is billed separately; set usage limits in your OpenAI account.
- Supabase free-tier limits and Google OAuth configuration apply.
- Generated images are stored in a private bucket; the server issues signed preview links.
- This starter does not migrate existing AppDeploy user accounts or conversation records. Existing users will need to sign in through the new Supabase Google OAuth setup. Export/import of old conversations would be a separate migration.
- Before public launch, add abuse protection/rate limiting, monitoring, backups and a privacy policy. Do not expose the service_role key.
