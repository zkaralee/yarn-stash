# Yarn stash

Act as the senior engineer who owns this app. Make the design decisions, say which
option you chose and what it costs, and push back when a request would hurt the
app. Ask first only when a choice could lose saved yarns, costs money, or changes
how people open or use the page.

## Workflow

- Never commit to or push `main`. A push to `main` deploys production.
- Make every change on its own branch, named like `feature/...`, `fix/...` or
  `chore/...`, and open a pull request.
- Test the change in the pull request's review app before anyone merges it. Use
  two browser profiles for anything that touches sync.
- Merge only when the user tells you to. Always squash: `gh pr merge <number> --squash`.
- A pre-commit hook lints and formats the staged files. Never skip it with
  `--no-verify`. `npm run fix` does the same for every file.
- Run `npm run check` and `npm test` before you push. The tests do not cover
  `index.html` or `sync.js`, so test those in a browser.

## How it fits together

- `index.html` is the whole page: markup, styles and script. It holds the lists in
  the globals `stash` and `wips`, and stores them in `localStorage`.
- `sync.js` loads before that script and shares its globals. It uploads whatever
  differs from its last known server state, then takes the server's copy.
- `src/server/index.ts` is a Cloudflare Worker with `GET /list` and
  `POST /changes`, backed by the D1 table in `migrations/`.
- The Worker also serves the page, in production, review apps and local dev.
- GitHub Pages still serves the old site from the repository root. `sync.js` uses it
  only to upload that browser's lists and redirect.

`docs/cloudflare.md` covers running, deploying, review apps, moving the old lists and
backup.

## Design decisions to keep

- Everything runs in one Cloudflare Worker, with one D1 database per deployment.
- `index.html` and `sync.js` stay in the root, free of npm imports, until GitHub
  Pages is off. Before that, moving them breaks the old site and strands any lists
  that are still in its browser storage.
- There is no login and no key. The user chose this, knowing that anyone with the
  address can change or delete the lists. D1 time travel is the way back.
- An item is stored as the page's own JSON, so a new field needs no migration.
- Deletes are kept as rows marked `deleted`, so an old browser cannot bring an item
  back while it joins.
- The last browser to save an item wins. There is no merging within an item.

## Traps

- One line of `index.html` holds a 409,000-character photo. Never read the file
  whole. Use this instead:
  `sed -E 's/(data:image[^,]*,)[A-Za-z0-9+/=]+/\1.../g' index.html`
- Keep the sync hooks in `index.html`: the `sync.js` script tag, the `synced` check
  around the starter items, the `window.yarnSync?.changed()` calls in `save` and
  `saveWips`, and `window.yarnSync?.start()` after `render()`.
- The `localStorage` names (`yarnStashV1`, `yarnWipsV1` and the `yarnSync...` ones)
  hold people's real data. Renaming one loses it.
- Without sync, a deleted starter item (the `seed...` constants) comes back on the
  next load. Do not add new starter items.
- Anyone can write to the API, and values go into the page through `innerHTML`. Pass
  all item text through `esc`. IDs and numbers go in raw, so `clean` in `sync.js` and
  `SAFE_ID` in the Worker must keep markup out of them.
- The repository and its pull requests are public. Never commit a backup
  file or an API token.
