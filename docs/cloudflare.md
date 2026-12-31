# Yarn stash on Cloudflare

One Cloudflare Worker serves the page and its API. The yarns and WIPs are stored in
a D1 database. There is no login: whoever has the private link
`https://yarn-stash.jl147.workers.dev/#key=KEY` can read and change the lists.

- `index.html` and `sync.js`: the page.
- `src/server/index.ts`: `GET /list` and `POST /changes`.
- `migrations/`: the database table. A deleted item is kept, marked `deleted`.
- `scripts/deploy.mjs`: creates the database if needed, applies migrations, deploys.

Run the commands below in the repository root. You need Node 22.19+, 24.11+ or 26+.

## Run locally

```sh
npm install
cp .dev.vars.example .dev.vars
npm run dev
```

Open `http://localhost:8787/#key=local-dev-key&move=1`. The database is local too.

`npm test` runs the tests and `npm run check` checks formatting, lint and types.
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

A push to `main` runs the checks, then deploys production. It needs three
repository secrets:

- `CLOUDFLARE_ACCOUNT_ID`
- `CLOUDFLARE_API_TOKEN`, with the account permissions Workers Scripts Edit and D1
  Edit. Review apps use it too.
- `ACCESS_KEY`, the key in the private link. To make one:

  ```sh
  node -e "console.log(require('node:crypto').randomBytes(24).toString('base64url'))"
  ```

To deploy by hand, run `node scripts/deploy.mjs production` with `ACCESS_KEY` set.

## Move the lists from the old site

The old site, `https://zkaralee.github.io/yarn-stash/`, keeps its lists in the
browser. The new address can't read them, so the old page uploads them.

1. Deploy production, and wait for GitHub Pages to publish the same commit.
2. On the browser that has her yarns, open
   `https://zkaralee.github.io/yarn-stash/#key=<KEY>&move=1` once. It uploads the
   lists, then opens the new site. Do this before anyone adds yarns there.
3. Check that everything is on the new site. From then on, the old address sends
   that browser to the new one.
4. Send everyone else the private link.
5. Turn GitHub Pages off in the repository settings. Then remove `isOldSite` from
   `sync.js`, and `ALLOWED_ORIGIN` and `corsHeaders` from the Worker.

The upload does not delete anything. The old site's lists stay in that browser, with
a copy under `yarnStashBackupV1` and `yarnWipsBackupV1`.

## If you upload a new index.html

It must keep the sync lines, or the page goes back to saving only in the browser:
the `<script src="sync.js">` tag, the `synced` check around the starter items, and
the `window.yarnSync?.` calls in `save`, `saveWips` and after `render()`.

Run `npm run fix` on it too. Production does not deploy a page that fails the checks.

Once a browser is synced, starter items written in the page are ignored. Add new
yarns with "+ Add Yarn".

## Change the key

Change the `ACCESS_KEY` repository secret, then run the latest `main` workflow again.

Old links stop working. Send out the new one.

## Back up and restore

Back up to a file (in PowerShell, type `curl.exe`):

```sh
curl --fail -H "Authorization: Bearer <KEY>" https://yarn-stash.jl147.workers.dev/list -o backup.json
```

Restore from that file (in PowerShell, set `$env:ACCESS_KEY="<KEY>"` first and
leave it off the front):

```sh
ACCESS_KEY=<KEY> node scripts/restore.mjs https://yarn-stash.jl147.workers.dev backup.json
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
3. Change `HOME` in `sync.js` and the addresses in this file, then merge to deploy.
4. Restore the file into the new address, then send out the new link.
