# Yarn stash

A one-page app for keeping track of yarns and works in progress. The page is
`index.html` and has no build step. GitHub Pages serves it from `main` at
https://zkaralee.github.io/yarn-stash/.

`sync.js` and the Worker in `src/server/` keep the lists in a shared database.
[docs/api.md](docs/api.md) explains how to run, test and deploy them.
