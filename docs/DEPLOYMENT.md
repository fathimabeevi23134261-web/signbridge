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
| `CRON_SECRET` | Scheduled tasks on the live site |
| `CRON_STORAGE_CHECK`, `CRON_RUN_CLEANUP` | Optional: change a schedule (formats in the README) |

A new Supabase project also needs `supabase/schema.sql` run once in its SQL Editor.

## Scheduled tasks on the live site

Vercel has no server that stays on, so Vercel Cron calls `/api/cron` once a day (`vercel.json`) and the app runs every task that is due. Set it up once:

1. Run `supabase/schema.sql` again in the Supabase SQL Editor. It adds the `job_runs` table and keeps the existing data.
2. Add `CRON_SECRET` in Vercel: a random text of at least 16 letters and numbers. Without it, `/api/cron` refuses every request.
3. Push to `main`. The job then appears in the project's Cron Jobs tab.

To test it, call the address yourself. The reply lists what ran and the latest 20 runs; a second call runs nothing, because every task has already run for its time slot:

```
curl -H "Authorization: Bearer YOUR_CRON_SECRET" https://signbridgee.vercel.app/api/cron
```

- Times are in UTC. On Vercel's free plan the call comes at any minute of the hour from 03:00, and only once a day, so `every 6h` still runs once a day there. On a paid plan, change `schedule` in `vercel.json`, for example to `*/15 * * * *`.
- Vercel does not repeat a failed call. A task that was missed runs with the next call.

## Differences on the live site

- Vercel's disk is read-only, so the vocabulary is built in memory (`src/lib/db.ts`).
- Sign reviews cannot be saved there. Record them in the app on your computer.
