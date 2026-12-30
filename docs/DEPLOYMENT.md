# Deployment and pushing

| What | Where |
|---|---|
| Live site | https://signbridgee.vercel.app |
| Hosting | Vercel, project `signbridgee` |
| Code | https://github.com/fathimabeevi23134261-web/signbridge |
| Live branch | `main`: every push to it deploys to the live site |
| User data | Supabase (history, samples, AI signs) |

## Push a change

Run these in the `signbridge` folder, in this order:

```
npm test
npm run build
git status
git add -A
git commit -m "describe the change"
git push origin main
```

Check the `git status` list before `git add -A`: it must not show `.env.local`, `data/*.db` or `datasets/` (all are in `.gitignore`).

If the app is running from this folder, stop it before `npm run build` and run `npm start` again afterwards.

## Check the deployment

1. Wait a minute or two, then open https://signbridgee.vercel.app/api/health. It should show `{"db":"ok","store":"supabase"}`.
2. If it does not, open the project on vercel.com > Deployments > the latest one, and read its log.
3. To go back, open an earlier working deployment there and choose Instant Rollback (or Promote to Production).

## Settings (environment variables)

Set in `.env.local` on this computer, and in Vercel > Settings > Environment Variables for the live site. Redeploy after changing them in Vercel. Never commit the values.

| Name | Needed for |
|---|---|
| `GEMINI_API_KEY` | AI features |
| `GEMINI_MODEL`, `GEMINI_FALLBACK_MODELS` | Optional: which models to use |
| `SUPABASE_URL`, `SUPABASE_SECRET_KEY` | Saving user data |

A new Supabase project also needs `supabase/schema.sql` run once in its SQL Editor.

## Differences on the live site

- Vercel's disk is read-only, so the vocabulary is built in memory (`src/lib/db.ts`).
- Sign reviews cannot be saved there. Record them in the app on your computer.
