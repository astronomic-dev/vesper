# Astronomic Vesper

This file tells a coding agent (Claude Code, Cursor, or another coding agent) how this project works. Read it before you change anything. `README.md` has the full setup notes, and the online docs are at https://astronomic.dev/docs/vesper.

Claude Code reads this file when the project has no `CLAUDE.md`. If you also want a `CLAUDE.md`, make its first line `@AGENTS.md` so this file still loads.

## What this is

A free (MIT) Astro 7 theme for a personal site: a blog and a portfolio in one. It has a home page with a photo collage, articles (with categories, tags and series), projects, speaking, uses, a Now page, an about page with a work history, search and a privacy page. Styling is Tailwind CSS v4. Content comes from Markdown files by default, or from EmDash (a CMS built on Astro, with an admin UI). Pages read content only through one content model, so both sources give the same site. The theme has no backend and runs no analytics.

## Commands

Use pnpm. Node version: `.nvmrc`.

```sh
pnpm install
pnpm dev             # dev server at http://localhost:4321 (Markdown source)
pnpm build           # Markdown: a static site in dist/ with the search index in dist/_search/
pnpm preview         # serve the build (Markdown: site search works here; it is empty in dev)
pnpm check           # astro check: type-check
CONTENT_SOURCE=emdash pnpm dev   # EmDash on Cloudflare, run on this computer (no account; data in .wrangler/state)
pnpm seed:emdash     # EmDash on Node only: load the demo content into ./data.db and uploads/ (--reset starts over)
pnpm start           # EmDash on Node only: run the server build (node ./dist/server/entry.mjs)
pnpm test:units      # the theme's unit tests
pnpm test:adapter    # build the selected source and check its content and pages
pnpm test:parity     # build every source and compare content and pages
pnpm test:no-emdash  # a Markdown build needs no EmDash package
pnpm test:cloudflare # run the EmDash site as a Worker on this computer with the demo content (no account)
pnpm test:skins      # each accent's values and contrast in every look
pnpm test:system     # the /system pages: off in a build by default, on with ASTRONOMIC_SYSTEM=1
```

## Folder map

Most of the layout you can read from the project. These are the parts that are easy to get wrong:

| Path | What it holds |
| --- | --- |
| `content/site.json` | Your profile and settings in the Markdown source: name, role, avatar, socials, Now line, newsletter form, `cvFile`, `sampleContent`. The look is in `src/theme.config.ts` |
| `wrangler.jsonc`, `src/worker.ts` | EmDash on Cloudflare: the Worker, its bindings (`DB`, `MEDIA`, `SESSION`, `IMAGES`) and its Cron Trigger. Keep the binding names. Never put a static-files config in `wrangler.jsonc` |
| `wrangler.static.jsonc` | A Markdown build on Cloudflare: only the files in `dist/` |
| `src/content/sources/emdash.setup.mjs` | EmDash's setup, with the host choice: `"cloudflare"` (the default) or `"node"` |
| `seed/` | EmDash's schema and demo content. `seed.json` and `seo.json` are for `pnpm seed:emdash` (Node) and the tests. `structure.json` is what EmDash's setup page loads. `demo.emdash` is the demo content for the admin's import. The folder shares only the images in `content/media/` with `content/`: a text change in one does not reach the other |
| `src/theme.strings.ts` | Every word the theme writes itself |
| `src/search/` | Site search, one folder per kind of build (`static`: Markdown, `emdash`, `request`: any other server source). `src/search/setup.mjs` picks the folder, and pages import its parts as `astronomic:search/*` |

`packages/ui`, `packages/content` and `packages/theme-core` are part of this repo. You may change them, but prefer changes in the theme's own files. Site search is the npm package `@astronomic-dev/search`; its docs are at https://astronomic.dev/docs/search.

## Content: Markdown or EmDash

- **Markdown (default).** Edit the files in `content/`. Images go in `content/media/`. The build is a static site.
- **EmDash.** Change `"markdown"` to `"emdash"` in the `contentSource(...)` line of `astro.config.mjs` (or use `CONTENT_SOURCE=emdash` for one run), then `pnpm dev`. The admin is at `http://localhost:4321/_emdash/admin`. The site title and tagline are under **Settings → General**; the rest are in the one-entry "Profile" collection. Setting names there are snake case (`now_status`, `cv_file`).
- **EmDash on Cloudflare (the default host).** Content is in D1, uploads in R2, sign-ins in KV. `pnpm dev` keeps local copies in `.wrangler/state`. A new site is empty, and the admin starts with a setup page. For the demo content, choose **Import an existing EmDash site** there, or **Settings → Transfer** later, and pick `seed/demo.emdash`. The import needs a site with no entries and cannot be undone.
- **EmDash on Node.** Set `EMDASH_HOST=node`, or change the default in `src/content/sources/emdash.setup.mjs`. Run `pnpm seed:emdash` before the first start. Content is in `data.db`, uploads in `uploads/`. Build, then run it with `pnpm start`.
- To add a field, change `src/content/model.ts` first, then map it in every source in `src/content/sources/`, then run `pnpm test:adapter` and `pnpm test:parity`.

Set the public URL with `SITE_URL` (or the `site` line in `astro.config.mjs`) before a real build. The feed, sitemap, robots.txt, share images and the newsletter form's hidden links use it. On EmDash, the build keeps this address for links, share images and the admin sign-in, so set the final address before the build and before the owner's first sign-in. The owner's passkey works only on that address: before a change, read https://astronomic.dev/docs/vesper/deploy#change-the-address. On Node, also set it when the server runs (`SITE_URL=https://www.example.com pnpm start`, with the owner's address).

## Deploy

- **Markdown:** `pnpm build`, then `pnpm exec wrangler deploy --config wrangler.static.jsonc`. Always pass `--config`: `wrangler.jsonc` is for EmDash. Any static host works too.
- **EmDash on Cloudflare** needs the Workers Paid plan. Follow https://astronomic.dev/docs/vesper/deploy#emdash-on-cloudflare. Until the first admin exists, any visitor to the setup page can become the owner, so lock the address with Cloudflare Access before the first deploy, as the guide shows. Use Worker, database and bucket names that are new in the account: a deploy replaces or connects to what already has the name. In `wrangler.jsonc`, add `routes` with the owner's domain. Leave `workers_dev` and `preview_urls` at `false`: they keep the Worker's other addresses off. For a second site or a new address, work in a copy and delete `database_id` and the KV `id`, or it uses the first site's database.
- **EmDash on Node:** https://astronomic.dev/docs/vesper/deploy#emdash-on-node. Keep strangers off the address until the first admin exists.
- A deploy changes the owner's live site. Ask before you run one.

## Search

- **Opens from** the footer's Search link, the form on `/articles`, mod+K and `/`. The footer link also loads the dialog in a Markdown build, so keep it on every page. `/search` is the results page; keep it working with JavaScript off.
- **Markdown.** The build reads the built pages into `dist/_search/`. `src/search/static/integration.mjs` sets which pages. Draft and `noindex` entries and pages that are off are left out.
- **EmDash.** `src/content/sources/emdash.setup.mjs` sets up the search plugin (there is nothing to install), with the options `searchPluginOptions` in `src/content/search-scope.ts` makes from `src/theme.config.ts`. They must be plain JSON. To search a collection you add, add it to `SEARCH_COLLECTIONS` and `SEARCH_ROUTES` there and to `searched` in `src/content/sources/emdash.ts`. `HIT_LIST_FIELDS` there names the talk and uses fields that find `/speaking` and `/uses`, and `KEYWORD_TAXONOMIES` the taxonomies that find a post. The rest of the settings are on the admin's **Search** page. A change to the options reaches the index at the next content change, at the nightly build or with **Rebuild now** there, after a deploy.
- **EmDash results.** A talk's title finds `/speaking`, and a uses item's name finds `/uses`. The result is the page, not the talk or the item. With JavaScript off, `/search` does not find a post by its category or tags.
- **EmDash on Cloudflare.** The index is built on the Cron Trigger in `wrangler.jsonc`, through `src/worker.ts`. Keep both. It needs the Workers Paid plan.

## Settings, looks and colors

- **The look** is `src/theme.config.ts`, for both sources. An unknown id stops `pnpm check`, `pnpm dev` and every build.
- **Look** (colors, fonts and photo treatment): `clear`, `field`, `trail`, each in `src/styles/looks/`. **Accent** (links, buttons, focus ring, small accent text): `glacier`, `moss`, `alpenglow`, `dusk`, each in `src/styles/accents/`. Run `pnpm test:skins` after any change there.
- **Pages:** `pages` turns `projects`, `speaking`, `uses` and `now` on or off everywhere (nav, footer, sitemap, search, feed).
- **The setup check** runs on `pnpm build` (Markdown) and `pnpm dev`. It stops on a collage of the wrong size (0, 4, 5 or 6 photos), bad links, unsafe form fields, an empty alt text, placeholder addresses unless `sampleContent` is on and `SITE_URL` is not a real address, and `[[fill in: …]]` markers in the text of a page, post, project, talk, uses item, job or collage photo unless `sampleContent` is on. The next point limits what `sampleContent` allows. Placeholder addresses are an address on `example.com`, its subdomains or `.example` (settings, menus, and the links of projects, talks, uses items, jobs and collage photos), and a profile site's home page as a social link (`https://github.com`, with no username). Fix the setting; do not turn the check off.
- **Own name, sample addresses.** Once `name` or `title` in `content/site.json` (EmDash: the Profile name or the Site Title) is no longer the sample's (Rowan Ellery), a static build or `astro dev` stops on any placeholder address or `[[fill in: …]]` marker left, even with `sampleContent` on, with or without `SITE_URL`. `ASTRONOMIC_ALLOW_PLACEHOLDERS=1` lets a private preview build (with `sampleContent` on and no real `SITE_URL`), with a warning that the newsletter form and email reach no one. Never set it for a live build or as a default. A live EmDash site, on Cloudflare or on Node, runs no check: it hides the form and email on placeholder addresses instead.
- **The newsletter form.** A `newsletterAction` on a placeholder address sends nothing on a site that is not live: it says "This is a demo, so nothing was sent." A real `SITE_URL` stops a static build on that address. A live EmDash site counts as live whatever its address, so that form does not show: the card becomes "Follow by RSS", and the site's log names the setting. Set a real address before launch.

## Rules to keep

- Keep the site accessible: real headings in order, a visible focus ring, labels on form fields and buttons, and the skip link. Every accent must pass 4.5:1 as text in every look, light and dark. Under reduced motion, nothing moves.
- Every content photo needs alt text. In Markdown that is the key beside the photo (`thumbnailAlt`, `imageAlt`, `groupImageAlt`, `alt` on a collage photo); in EmDash it is the media item's alt text. Logos are decorative.
- Style with the design tokens (`--ui-*` and the theme's `--v-*` variables) and token-based classes. Do not hard-code colors, and do not use Tailwind's `dark:` variant: dark mode swaps the token values.
- Use the components in `packages/ui` and `src/components/` before writing new markup. Components take plain props, never CMS objects.
- Pages read content only through `src/content/`. Never import EmDash in pages or components, so the Markdown build keeps working.
- Links in settings and content must be `https:` URLs or site paths (`#`, `mailto:` and `tel:` also work in content links).
- The privacy page (`content/pages/privacy.md`; EmDash: the `privacy` entry in Pages) is a template. Fill each `[[fill in: …]]` marker with the owner's real facts; never invent them.

## Check your work

1. `pnpm check`, `pnpm test:units` and `pnpm build` pass.
2. After content or model changes: `pnpm test:adapter` and `pnpm test:parity`.
3. After look or color changes: `pnpm test:skins`.
4. After changes to the EmDash setup, `wrangler.jsonc` or packages: `pnpm test:cloudflare`. It looks for the demo's pages; the lists are in `scripts/test-cloudflare.mjs`.
5. Open the changed pages in `pnpm dev` in light and dark mode, at phone width, and with reduced motion on.
