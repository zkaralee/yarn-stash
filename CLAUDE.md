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
- Run `npm run check`, `npm test` and, with `npm run dev` running, `npm run test:browser`
  before you push. The unit tests cover the Worker, the store and the files. Only the
  browser test covers the screens, so extend it when you change one.

## How it fits together

- `web/` is the page: React and TypeScript, built by Vite. `web/model.ts` has the shapes of
  a yarn and a project, and parses everything that comes from outside.
- `web/store.ts` holds the lists. It uploads whatever differs from its last known server
  state, then takes the server's copy. It knows nothing about React.
- `web/router.ts` keeps the open page and sheet in the address, so Back and links work.
- `index.html` and `sync.js` in the root are the old site. Only GitHub Pages serves them.
- `src/server/index.ts` is a Cloudflare Worker with `GET /list` and
  `POST /changes`, backed by the D1 table in `migrations/`.
- The Worker also serves the page, in production, review apps and local dev.
- GitHub Pages still serves the old site from the repository root. There, `sync.js`
  uploads that browser's lists once and redirects.

`docs/cloudflare.md` covers running, deploying, review apps, moving the old lists and
backup.

## Design decisions to keep

- Everything runs in one Cloudflare Worker, with one D1 database per deployment.
- The root `index.html` and `sync.js` stay exactly as they are until GitHub Pages is off.
  Changing them strands any lists that are still in the old site's browser storage.
- React rather than Vue: `vue-tsc` does not run on TypeScript 7, so `npm run check` could
  not type-check Vue templates.
- No component library. The browser's own dialog, popover and form controls cover it.
- A yarn ball naps until an unfinished project uses the yarn. Its strands get thicker with
  the yarn weight. A project's swatch has 100 stitches, one per percent.
- The users love two things: sliding the progress and watching the stitches fill up, and picking
  a yarn's details from pills. Keep both when changing the forms.
- There is no login and no key. The user chose this, knowing that anyone with the
  address can change or delete the lists. D1 time travel is the way back.
- An item is stored as the page's own JSON, so a new field needs no migration.
- A photo is shrunk in the browser and kept in the `photos` table under the hash of its
  bytes. The yarn holds only its address, so the lists stay small enough for
  `localStorage`. Photos are never deleted. Older yarns can hold a link or a `data:` image.
- Deletes are kept as rows marked `deleted`, so an old browser cannot bring an item
  back while it joins.
- The last browser to save an item wins. There is no merging within an item.

## Traps

- One line of the root `index.html` holds a 409,000-character photo. Never read the file
  whole. Use this instead:
  `sed -E 's/(data:image[^,]*,)[A-Za-z0-9+/=]+/\1.../g' index.html`
- The `localStorage` names in `web/store.ts` hold people's real data. Renaming one loses it.
- A new item field needs a default in the parser in `web/model.ts`. The stored snapshot goes
  through the same parser, or every old browser would upload its stale copy as an edit.
- Anyone can write to the API. React escapes text, so never use `dangerouslySetInnerHTML`,
  and pass colors through `colorOf` before they reach a style.
- The repository and its pull requests are public. Never commit a backup
  file or an API token.
