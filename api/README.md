# Yarn stash API

The page stays on GitHub Pages. Its yarns and WIPs are stored in a Cloudflare D1
database, reached through the small Worker in this folder. There is no login:
whoever has the private link `https://zkaralee.github.io/yarn-stash/#key=KEY`
can read and change the lists.

- `../sync.js`: the page's side. `API_URL` at the top turns sync on.
- `src/index.ts`: `GET /list` and `POST /changes`.
- `migrations/`: the database table. A deleted item is kept, marked `deleted`.

Run the commands below in this folder. You need Node 22.19+, 24.11+ or 26+.

## Run locally

```sh
npm install
cp .dev.vars.example .dev.vars
npm run dev
```

The API is now on `http://localhost:8787`, with a local database. Serve the page
from the repository root, for example with `python -m http.server 8000`, and open
`http://localhost:8000/#key=local-dev-key&move=1`.

`npm test` runs the tests and `npm run check` checks formatting, lint and types.

## First deploy

1. Sign in, then create the database. Note the ID it prints.

   ```sh
   npx cf auth login
   npx cf d1 create --name yarn-stash
   npx cf d1 migrations apply <DATABASE_ID>
   ```

2. Make a key:

   ```sh
   node -e "console.log(require('node:crypto').randomBytes(24).toString('base64url'))"
   ```

3. Put it in a file named `.env.deploy` (git ignores it) as `ACCESS_KEY=<KEY>`,
   then deploy. The first deploy fails without the key.

   ```sh
   npx cf deploy --secrets-file .env.deploy
   ```

4. Put the address it prints (`https://yarn-stash-api.<something>.workers.dev`)
   in `API_URL` in `../sync.js`, then commit and push.

5. On the browser that already has her yarns, open the link with `&move=1` once:
   `https://zkaralee.github.io/yarn-stash/#key=<KEY>&move=1`. This uploads them.
   Do this before anyone else opens the link. Every other device gets the link
   without `&move=1`.

A copy of what that browser had is kept in its local storage, under
`yarnStashBackupV1` and `yarnWipsBackupV1`.

## If you upload a new index.html

It must keep the sync lines, or the page goes back to saving only in the browser:
the `<script src="sync.js">` tag, the `synced` check around the starter items, and
the `window.yarnSync?.` calls in `save`, `saveWips` and after `render()`.

Once a browser is synced, starter items written in the page are ignored. Add new
yarns with "+ Add Yarn".

## Change the key

```sh
npx cf workers secrets update ACCESS_KEY --worker yarn-stash-api --type secret_text --text <NEW_KEY>
```

Old links stop working. Send out the new one.

## Back up and restore

Back up to a file (in PowerShell, type `curl.exe`):

```sh
curl --fail -H "Authorization: Bearer <KEY>" <API_URL>/list -o backup.json
```

Restore from that file (in PowerShell, set `$env:ACCESS_KEY="<KEY>"` first and
leave it off the front):

```sh
ACCESS_KEY=<KEY> node restore.mjs <API_URL> backup.json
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
2. `npx cf auth logout`, then follow "First deploy" steps 1 to 3 with the new
   account.
3. Restore the file into the new address.
4. Only then change `API_URL` in `../sync.js` and push. Browsers copy what the
   database holds, so pointing them at an empty one empties their lists.
