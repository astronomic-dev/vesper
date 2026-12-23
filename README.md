# Astronomic Vesper

[![The Vesper demo home page for Rowan Ellery: a large headline about chasing light above treeline, a short bio, the Now line, social links and the top of a band of cut-corner photos](.github/hero.webp)](https://astronomic.dev/themes/vesper)

Screenshots, docs and the live demo at [astronomic.dev/themes/vesper](https://astronomic.dev/themes/vesper).

A free Astro theme for a personal site: a blog and a portfolio in one. The demo is a fictional designer and developer who writes, ships projects, gives talks and takes film photos outdoors. It has a home page with a photo collage, articles (with categories, tags and series), projects, speaking, uses, a Now page, an about page with a work history, search and a privacy page.

Content comes from Markdown files in `content/` by default. EmDash, a CMS with an admin, is the second source. It runs on Cloudflare Workers, or on a Node server.

```sh
pnpm install
pnpm dev            # Markdown source, at http://localhost:4321
pnpm build          # a static site in dist/
pnpm check          # type-check
pnpm test:units     # the theme's unit tests
```

Use pnpm. It is the only supported installer.

## Shared code

The shared code is in `packages/`. It is part of this repo, so you can change it as you need:

- `@astronomic-dev/ui`: the components and design tokens.
- `@astronomic/content`: the content sources and their contract.
- `@astronomic/theme-core`: the theme plumbing (routes, meta tags, feeds, share images, search parts and the test runners).

## Site URL

Set your site's public address before you build. The feed, the sitemap, robots.txt, the share images and the newsletter form's hidden links need it. Set the `SITE_URL` environment variable (for example `SITE_URL=https://www.example.com pnpm build`, with your own address in place of `https://www.example.com`, here and in the commands below), or edit the `site` line in `astro.config.mjs`. Until you set it, a static build's links point at `https://example.com`.

With EmDash, the build keeps this address for links, share images and the admin sign-in. Set the final address before you build, and before you open the admin for the first time: your passkey works only on that address. To change it later, see [Change the address](https://astronomic.dev/docs/vesper/deploy#change-the-address).

## Sources

- **Markdown (the default).** Posts, projects, talks, uses items, jobs, collage photos and pages are files in `content/` (one folder each). Images are in `content/media/`. Categories, tags and series are in `content/taxonomies.json`, the menus in `content/menus.json` and your settings in `content/site.json`. `pnpm build` makes a static site.
- **EmDash.** You edit the content in EmDash's admin, and pages read it on each visit. EmDash builds a server site. The site title and tagline are EmDash's site settings. The rest of the settings are in the one-entry "Profile" collection.

To use EmDash for one command, put `CONTENT_SOURCE=emdash` before it. To switch the site for good, change `"markdown"` to `"emdash"` in the `contentSource(...)` line of `astro.config.mjs`.

### EmDash on Cloudflare (the default)

```sh
CONTENT_SOURCE=emdash pnpm dev    # EmDash on this computer, at http://localhost:4321
```

This needs no Cloudflare account. The admin is at `/_emdash/admin`. The content stays on this computer, in `.wrangler/state`. A new site is empty, and the admin starts with a setup page. To load the demo content, choose **Import an existing EmDash site** there and pick `seed/demo.emdash`. An import needs a site with no entries, and you cannot undo it. After setup, the import is under **Settings → Transfer**.

To put the site online, follow [EmDash on Cloudflare](https://astronomic.dev/docs/vesper/deploy#emdash-on-cloudflare).

### EmDash on Node

Set `EMDASH_HOST=node`, or change `"cloudflare"` to `"node"` in `src/content/sources/emdash.setup.mjs`. Two commands are for Node only: `pnpm seed:emdash` and `pnpm start`.

```sh
pnpm seed:emdash    # Node only: load the demo content into ./data.db and its images into uploads/
SITE_URL=https://www.example.com CONTENT_SOURCE=emdash EMDASH_HOST=node pnpm build
SITE_URL=https://www.example.com pnpm start    # Node only: run the built server
```

Run `pnpm seed:emdash` before the first start. To start over, add `--reset`: it deletes the database's content. See [EmDash on Node](https://astronomic.dev/docs/vesper/deploy#emdash-on-node).

## Deploy

Two Cloudflare config files are in the repo, one for each source. You do not add one of your own.

| Source | Config file | What it deploys |
| --- | --- | --- |
| Markdown | `wrangler.static.jsonc` | The files in `dist/`. No server and no database. |
| EmDash | `wrangler.jsonc` | A Worker, with a D1 database, an R2 bucket and a KV store. |

**Markdown.** Build, then deploy the files. Always name the config file: without it, wrangler reads `wrangler.jsonc`, which is for EmDash.

```sh
SITE_URL=https://www.example.com pnpm build
pnpm exec wrangler deploy --config wrangler.static.jsonc
```

Any other static host works too: `dist/` is plain files.

**EmDash.** You need Cloudflare's [Workers Paid plan](https://developers.cloudflare.com/workers/platform/pricing/). The first visitor to the setup page of a new site can become its owner, so lock the address before the first deploy. The steps are in [the deploy guide](https://astronomic.dev/docs/vesper/deploy#emdash-on-cloudflare).

## The look

Pick the look in `src/theme.config.ts`. It applies to both sources. `pnpm check`, `pnpm dev` and every build (EmDash's too) stop on an unknown id. A live EmDash site never fails on it: a bad value there falls back to the default and is logged.

- `look`: colors, fonts and the photo treatment. `"clear"` (cool neutral gray, Host Grotesk over Onest; the default), `"field"` (Field notes: warm paper, Vollkorn over Commissioner; photos become prints with a one-line caption) or `"trail"` (Trail map: cool gray with a fine grain and contour lines behind the intro, Sora over Public Sans; photos sit in an even mat inside a thin line).
- `accent`: links, buttons, the focus ring and small accent text. `"glacier"` (lake blue, the default), `"moss"` (green), `"alpenglow"` (warm red) or `"dusk"` (violet). Each passes 4.5:1 as text in every look, light and dark.
- `collage`: the photo band on the home page. `"mosaic"` (a wide grid past the text column, the default), `"row"` (one full-width row; two offset rows on smaller screens) or `"sheet"` (Contact sheet: an even sheet of frames). Each layout fills its rectangle exactly for 4, 5 or 6 photos and sets the cut corners itself.
- `articleList`: the article lists (`/articles`, each category and each tag). `"grid"` (cards in two columns, one on phones, the default; a post with no photo gets a tile in the accent with its category) or `"rows"` (the home page's rows: a square photo beside the text).
- `thumbnails`: the photo on each post in a list. Off: the same rows and cards, text only.
- `nowLine`: the Now line under the intro on the home page. Off: no line.
- `pages`: `projects`, `speaking`, `uses` and `now`, each on by default. Off leaves a page out everywhere: its address answers 404, and the nav, the footer, the sitemap, search, the feed and the home page drop it.
- `builtWith`: the "Built with Astronomic" link in the footer. Off by default. Turn it on to credit the theme.

Light and dark mode follow the visitor's system, and the switch in the nav lets them pick. Under reduced motion, nothing moves.

The theme's own words (button labels, empty states, the list pages' default titles) are in `src/theme.strings.ts`.

## Settings

In `content/site.json` (EmDash: the Profile entry, with the title and tagline under **Settings → General**). An empty setting gives a plain fallback, never a broken link or form.

| Setting | What it does | Empty |
| --- | --- | --- |
| `title`, `tagline` | The site's name (each page's browser title, the feed and the share cards) and a one-line description (the home page's and the feed's description, and the line in the author box under each post). | `title` is required. No tagline: the home page's description is your `bio`, the author box shows your role. |
| `name`, `role` | Your name (the nav, the author box, the footer) and your role. | "Your Name"; no role. |
| `avatar`, `avatarAlt` | Your photo, in the intro, the about page and the author box. `avatarAlt` describes it on the about page (Markdown only; see Alt text below). | Your initials. |
| `headline`, `bio` | The intro's heading and paragraph. Mark one phrase in the heading with asterisks (`chase light *above treeline*`) to set it apart. | A placeholder heading; no paragraph. |
| `socials` | Your profile links: a `label`, an `href` and an `icon` id (`bluesky`, `email`, `github`, `instagram`, `linkedin`, `mastodon`, `rss`, `website`, `youtube`). | No links. An unknown icon id shows the Website icon, and the build prints a warning. |
| `nowLabel` | The Now page's name ("Status"): the nav, phone menu and footer links to `/now`, the chip on the home page's Now line, and the page's title when there is no `now` page entry. The address stays `/now`. | "Now". |
| `nowStatus`, `nowUpdated`, `nowPlace` | The Now line under the intro, and the Now page's "Updated" date and place. | No Now line. |
| `newsletterAction` | Where the newsletter form posts (your newsletter tool's form address). | The card becomes "Follow by RSS", a link to `/rss.xml`. |
| `newsletterOptions` | The form's options: `emailName` (the email field's name), `honeypot` (your tool's spam trap name, such as `_hp`), `nameField` and `nameName` (a name field), and `hiddenFields`. A hidden field whose value is a site path (`/thanks`) becomes a full URL on your `SITE_URL`. | The tool's defaults. |
| `newsletterNote` | A short line under the form ("Join 2,140 readers."). | No line. |
| `cvFile` | The Download CV link: a file in `public/` (`/files/cv.pdf`) or an `https:` URL. | No Download CV. |
| `sampleContent` | The demo's flag. It shows the "Sample content" note in the footer. While the name and the site title are the demo's (Rowan Ellery), it also turns `[[fill in: …]]` markers into warnings, and placeholder addresses too while `SITE_URL` is not your real address. Once you change either one, what is left stops the build. | Markers and placeholder addresses stop the build. |

In EmDash the setting names are in snake case (`now_label`, `now_status`, `cv_file`, `sample_content`), and the newsletter options are flat fields (`newsletter_email_name`, `newsletter_honeypot`, `newsletter_name_field`, `newsletter_name_name` and the `newsletter_hidden` list). To add an icon, put `<name>.svg` in `src/icons/` (see `src/icons/CREDITS.md`).

**Set a real newsletter address before you launch.** The demo's form has a placeholder address on `example.com`. What it does depends on the site:

- On a site that is not live (your own machine, or a static build with no real `SITE_URL`), a form on an `example.com` address sends nothing and shows "This is a demo, so nothing was sent."
- With a real `SITE_URL`, a static build stops and lists the address, even with `sampleContent` on.
- A live EmDash site, on Cloudflare or on Node, counts as live whatever its address, and it runs no check. A form on an `example.com` address does not show at all: the card becomes "Follow by RSS", and the site's log names the setting (on Cloudflare, the Worker's logs), so a visitor's email never goes there.

### Alt text

Each content photo is described for screen readers on its own page. Where the description lives depends on the source:

- **Markdown:** a key beside the photo's key. `thumbnailAlt` (a post), `imageAlt` (a project or a page), `groupImageAlt` (a uses item's `groupImage`) and `alt` (a collage photo) are required whenever their photo is set, and the build stops on an empty one. `avatarAlt` in `content/site.json` is optional: with none, the about page uses your name. `logoAlt` is optional: logos are decorative.
- **EmDash:** the media item's own alt text. Set it when you upload the photo, or edit it in the media library. A collage photo has its own Alt text field in its entry, which is required and wins over the media item's. Logos are decorative here too.

### Pages and lists

- **The collage.** The home page's band shows the photos in the collage collection (`content/collage/`): 0, 4, 5 or 6. With none there is no band. Each photo needs alt text. `place` and `year` are Field notes' caption, `geo` is Trail map's label, and a `link` makes the photo a link; without one it opens large.
- **Projects, Speaking and Uses.** A pages entry with the slug `projects`, `speaking` or `uses` sets that page's title and lead line (its `summary`). With none, the page uses the theme's words.
- **Uses items.** Each item sits under its `group`. `groupImage` (with `groupImageAlt`; EmDash `group_image`, described by the media item's alt text) gives the group a photo; the group takes the first one its items have. `linkButton` shows the item's link as a button, in the words of `linkLabel` (EmDash `link_button`, `link_label`); with no label, the link says "Visit the site".
- **The Now and about pages.** The `now` and `about` pages entries hold their text. `image` and `imageCaption` (EmDash `image_caption`) give the Now page its photo and caption. The about page lists the work history from the jobs collection.
- **Photos open large.** A click on a photo opens it full screen, with previous and next for the other photos on the page. This works for a post's or project's main photo, photos in the text, collage photos with no `link`, the Now photo, and the about photo only when it is 1000px wide or more (an EmDash about photo with no known width does not open). With JavaScript off, the photo is a link to its large file. A photo in the text gets a caption from its title in Markdown (`![A tent in the snow](../media/tent.webp "Stevens Pass, 2025.")`) and from the image block's Caption field in EmDash. A photo that is a link stays a link, and a photo with empty alt text stays as it is; both keep their caption.

### Search and share fields

A post, a project or a page can set its own title, description, share image and canonical address for search engines and link previews. Each one is optional; a field you leave out falls back to the entry's own.

- **Markdown:** an `seo:` block in the frontmatter, with `noindex` beside it as before.

  ```yaml
  seo:
    title: "Title for search results and shares"      # else the entry's title
    description: "One or two sentences."              # else its summary
    image: ../media/share.webp                        # a local image, like the entry's other photos; else its photo
  noindex: true                                       # hide from search engines
  ```

  When a post first ran somewhere else, add `canonical` to the block with the full address of the original. The build stops on an empty title or description, a canonical that is not a full `http://` or `https://` address, or an unknown key in the block.
- **EmDash:** the entry's SEO panel (title, description, image, canonical and "Hide from search engines").

`seed/seo.json` holds the EmDash demo's SEO panel values, so the demo matches the Markdown files. They are in `seed/demo.emdash` too.

### The setup check

`pnpm build` (Markdown) and `pnpm dev` check the settings and stop with a list of problems:

- a collage with a count other than 0, 4, 5 or 6;
- a `newsletterAction`, `cvFile` or hidden field link that is neither an `https:` URL nor a site path, or a `cvFile` path that is not a file in `public/`;
- a honeypot name that browsers fill in (`email`, `name`, `url`, `phone`);
- a content link that is not an `https:` URL, a site path, a `#` link, `mailto:` or `tel:` (the menus, the socials, and a project's, talk's, uses item's, job's or collage photo's link);
- placeholder addresses, unless `sampleContent` allows them (see [Settings](#settings)): a newsletter action, hidden field, CV address, social link, menu link, Markdown `seo.canonical`, or the link of a project, talk, uses item, job or collage photo, on `example.com` (or a subdomain of it, or `.example`), and a social link to a profile site's home page with no username (the demo's are, such as `https://github.com`). A real `SITE_URL` stops on these even with `sampleContent` on, because a form on a placeholder address takes no signups;
- `[[fill in: …]]` markers in the text of your pages, posts, projects, talks, uses items, jobs and collage photos, unless `sampleContent` allows them. The list names each entry. Fill each one in.

With EmDash, the check runs in `pnpm dev` only. A live site, on Cloudflare or on Node, never checks and never shows a problem on a page; a bad value there gives the fallback (no band, "Follow by RSS", no Download CV, or the link left out). A `[[fill in: …]]` marker has no fallback: an EmDash build renders no page, so a marker in published content shows on the live site. Replace each one before you publish.

## Privacy page

The privacy page (`content/pages/privacy.md`; EmDash: the `privacy` entry in **Pages**) is a template. The theme has no backend and runs no analytics: the visitor's browser sends the newsletter form straight to your newsletter tool. Each `[[fill in: …]]` marker asks for one fact: your name and a contact email, your newsletter tool and what it stores, your host and its logs, and the privacy laws that apply to you (such as the CCPA in California). A Markdown build of your own site stops until every marker is gone. A live EmDash site shows a marker that is left.

## Search, feed and share images

Vesper uses [Astronomic Search](https://astronomic.dev/docs/search). The Search link in the footer, the form on `/articles`, Cmd+K or Ctrl+K, and `/` open the search dialog; `/search` is the results page. A static build indexes the built pages (posts, projects, `/speaking`, `/uses` and the other pages) into `dist/_search/`, so there is no index in `pnpm dev`: try it with `pnpm build`, then `pnpm preview`. With EmDash, the search plugin builds the index from your published content and keeps it fresh. On Cloudflare, the Cron Trigger in `wrangler.jsonc` runs that work, so keep it. With JavaScript off, a static `/search` shows links to browse, and with EmDash it lists the results from the server. A page hidden from search engines is not in the index.

The feed is at `/rss.xml`, the sitemap at `/sitemap.xml` and robots.txt at `/robots.txt` (all in `src/pages/`). Every public page gets a 1200 x 630 share image at `/og/…/card.png`; an entry with an SEO image uses it, and a post or project with its own photo uses that photo. The card's font and colors are in `src/share-card.ts`.

## Tests

```sh
pnpm test:units      # the unit tests
pnpm test:adapter    # build the selected source and check its content and pages
pnpm test:parity     # build every source and compare content and pages
pnpm test:no-emdash  # prove a Markdown build needs no EmDash package
pnpm test:cloudflare # run the EmDash site as a Worker on this computer, with the demo content
pnpm test:system     # check the design system pages: off by default, on with the flag
pnpm test:skins      # check each accent's values and contrast in every look
```

The EmDash runs seed a fresh demo database for the run; they never read your own content. `pnpm test:cloudflare` needs no Cloudflare account. It looks for the demo's pages, so change the lists in `scripts/test-cloudflare.mjs` when you replace the content in `seed/`. The pages and page checks the tests use are in `scripts/theme-tests.mjs` and `scripts/lib/`.

## Design system

Run `pnpm dev`, then open `/system`. It shows the colors, type, components and sections. A build adds it only with `ASTRONOMIC_SYSTEM=1`.

## Licenses

- The theme: MIT (`LICENSE`).
- Fonts: Host Grotesk, Onest, Vollkorn, Commissioner, Sora, Public Sans, Vesper Mono and Overpass Mono, under the SIL Open Font License (`src/assets/fonts/OFL.txt`).
- Demo photos: CC0; replace them with your own. Their sources are in `content/media/CREDITS.md`.
- Icons: the social icons are from Simple Icons (CC0) or drawn for the theme (MIT). The LinkedIn logo is a trademark of LinkedIn Corporation, used only to link to a LinkedIn profile. See `src/icons/CREDITS.md`. Brand marks belong to their owners.
- Parts of the EmDash setup come from the EmDash starter template, under the MIT License (`LICENSE-EMDASH`).

## More from Astronomic

- [Astronomic UI](https://astronomic.dev/ui): free Astro components and sections on one set of tokens.
- [Astronomic Search](https://astronomic.dev/plugins/search): free, typo-tolerant site search for Astro.
- [Astronomic Starter](https://astronomic.dev/themes/starter): a free Astro starter for a small product site, with a blog and guides.
- [wp-esc](https://astronomic.dev/learn/wordpress): plan a move from WordPress to Astro or EmDash.
- [All Astronomic themes](https://astronomic.dev/themes)
