# Clover

A private planner for recurring payments: what is coming, and what to set aside each month. Everything stays on your own devices.

Made for an Android phone, in Chrome.

## Where your data is

Only in the phone's browser. Clearing Chrome's site data, or losing the phone, loses it. Export an
encrypted backup regularly (in Settings) and keep it somewhere else, such as a cloud drive. Importing
a backup merges it with what is there, and the newest edit of each entry wins.

## Develop

    pnpm install
    pnpm dev      # http://127.0.0.1:5180, with made-up data only
    pnpm preview  # http://127.0.0.1:5181, the built app, which also works offline
    pnpm check    # formatting, lint, tests, builds and browser tests

## Try it on the phone

Each `feature/*` branch pushed to GitHub becomes a dev app of its own. `pnpm check` runs beside it, not before it.
`feature/goals` is at `https://goals-clover.<account>.workers.dev`, and stays there as commits are
added. Open it in Chrome on the phone, and choose Add to home screen from the menu. It has its own
name, icon colour and data, apart from the real app. Keep branch names short, as they go under the icon.

- **What changed:** the run's page under Actions > Dev app on GitHub has the address and the commits
  since the last time.
- **Test data, a new version now, or a clean start:** the Developer section at the end of Settings.
- **Backups:** a dev app opens those of the real app, but not the other way round.
- **After the merge:** deleting the branch takes its dev app offline. Uninstall it from the phone
  yourself, where it would still open.

## Put it online

Cloudflare serves the built files (`wrangler.jsonc`), with headers that stop the app from connecting
anywhere else (`public/_headers`). It never sees your entries, which stay in the phone's browser.

Merging into `main` updates the real app, after `pnpm check` passes on GitHub. There are no version
numbers or tags: the build gives the service worker a version made from the files themselves, so a change
that leaves the app the same, such as to a document, does not reach the phone.

The phone fetches a new version when the app is opened online, and shows it the next time it opens.
If a release is bad, fix it in a new change. Do not go back to an older one once the database
has changed, because it cannot read newer data.

If Cloudflare is ever down or gone, the app on the phone still opens, and still exports a backup. The
built app can be served from the root of any other HTTPS address, or with `pnpm preview`, and the
backup imported there.

## Set up once

One Cloudflare Worker holds the real app and the dev apps.

1. Create a Cloudflare account, and choose its `workers.dev` name under Workers.
2. Create a Worker there with exactly the `name` in `wrangler.jsonc`. Any content will do. Without it a
   run fails with "No access to the specified resource". The name is part of the address, and entries
   belong to the address, so changing it later means exporting a backup and importing it there.
3. On its Domains tab, under Worker URL, turn on Preview, or the dev apps have no address.
4. Create an account API token there, limited to that Worker, with the role Editor.
5. In the GitHub repository, under Settings > Secrets and variables > Actions, add the token as
   `CLOUDFLARE_API_TOKEN` and the account's ID as `CLOUDFLARE_ACCOUNT_ID`.

The token can also replace the real app, so only people you trust should be able to push here.

See `AGENTS.md` for the rules and `docs/plan.md` for what comes next.

## Questions and problems

Open an issue. Clover has one maintainer, and takes no pull requests.

## Licence

[MIT](LICENSE)
