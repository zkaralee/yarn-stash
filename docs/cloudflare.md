# Yarn stash on Cloudflare

One Cloudflare Worker serves the page and its API. The yarns and WIPs are stored in
a D1 database. There is no login: anyone who opens
https://yarn-stash.jl147.workers.dev can read and change the lists.

- `web/`: the page, a React app. `web/store.ts` keeps its lists in step with the database.
- `index.html` and `sync.js` in the root: the old site, which only GitHub Pages serves.
- `src/server/index.ts`: `GET /list`, `POST /changes`, `POST /photos` and `GET /photos/<id>`.
- `migrations/`: the database table. A deleted item is kept, marked `deleted`.
- `scripts/deploy.mjs`: creates the database if needed, applies migrations, deploys.

Run the commands below in the repository root. You need Node 22.19+, 24.11+ or 26+.

## Run locally

```sh
npm install
npm run dev
```

Open `http://localhost:8787/`. The database is local too.

`npm run dev` is Vite. Edits to `web/` show up in the open page without a reload, and
components keep their state. The `cf` command around it is Cloudflare's CLI: it sets up
the local database and runs the real Worker next to the page, so nothing is mocked.

`npm test` runs the tests and `npm run check` checks formatting, lint and types.
`npm run test:browser` clicks through the running local app in Chrome, as two people
sharing the list. CI runs it on every review app too.
`npm run fix` fixes what it can. `npm install` sets up a pre-commit hook that does the
same for the files you commit.

## Review apps

Every pull request from a branch in this repository gets its own copy of the page,
the API and an empty database, named `yarn-stash-pr-<number>`. A comment on the
pull request has the link. Each push updates the app and keeps its data. Closing
the pull request deletes the app and its database.

The link is public, so only put test data in it.

To do the same by hand, after `npx cf auth login`:

```sh
node scripts/deploy.mjs review <PR_NUMBER>
node scripts/deploy.mjs delete-review <PR_NUMBER>
```

## Production

A push to `main` runs the checks, then deploys production. It needs two
repository secrets:

- `CLOUDFLARE_ACCOUNT_ID`
- `CLOUDFLARE_API_TOKEN`, with the account permissions Workers Scripts Edit and D1
  Edit. Review apps use it too.
  To deploy by hand, run `node scripts/deploy.mjs production`.

## Move the lists from the old site

The old site, `https://zkaralee.github.io/yarn-stash/`, keeps its lists in the
browser. The new address can't read them, so the old page uploads them.

1. Deploy production, and wait for GitHub Pages to publish the same commit.
2. On the browser that has her yarns, open
   `https://zkaralee.github.io/yarn-stash/#move=1` once. It uploads the
   lists, then opens the new site. Do this before anyone adds yarns there.
3. Check that everything is on the new site. From then on, the old address sends
   that browser to the new one.
4. Send everyone else the new address.
5. Turn GitHub Pages off in the repository settings. Then delete `index.html` and
   `sync.js` from the root, and `ALLOWED_ORIGIN` and `corsHeaders` from the Worker.

The upload does not delete anything. The old site's lists stay in that browser, with
a copy under `yarnStashBackupV1` and `yarnWipsBackupV1`.

## Back up and restore

In the app, "Save or load" saves a backup file or an Excel file, and loads a backup.
Loading adds what is missing and never changes what is there. The backup file includes the
photos. The one below, made by hand, has only the lists:

Back up to a file (in PowerShell, type `curl.exe`):

```sh
curl --fail https://yarn-stash.jl147.workers.dev/list -o backup.json
```

Restore from that file:

```sh
node scripts/restore.mjs https://yarn-stash.jl147.workers.dev backup.json
```

This brings back everything in the file. It does not remove items added since.

To rewind the whole database instead, D1 keeps history for 7 days on the free
plan and 30 on the paid one:

```sh
npx cf d1 time-travel restore <DATABASE_ID> --timestamp 2027-01-05T12:00:00Z
```

`npx cf d1 list` shows the database ID.

## Move to another Cloudflare account

1. Back up to a file, as above.
2. Change `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` to the new account's.
3. Change `HOME` in `sync.js`, the address in `scripts/browser-test.mjs` and the
   addresses in this file, then merge to deploy.
4. Restore the file into the new address, then send out the new address.
