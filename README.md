# wp-redirect-map

Turn a WordPress URL inventory into redirect rules for **Netlify**, **Cloudflare Pages** and **Astro**, and catch redirect chains, loops, duplicates and homepage redirects before you launch.

Built by [WPAgency](https://wpagency.xyz) for moving WordPress sites to Astro without losing a URL. No dependencies, Node 18+.

## Why

A WordPress site that has been live for years has links and rankings on specific URLs, including ones its sitemap leaves out: date archives, `?p=123` short links, feeds, old category paths. The safest migration lists every one of them in a spreadsheet, decides each URL's fate, and generates the redirect file from that spreadsheet instead of typing it by hand.

## Usage

Export your redirect map as CSV with an `old`, `new` and optional `status` column:

```csv
old,new,status
/2019/05/spring-mulch-guide/,/guides/mulch/,301
/?p=123,/guides/mulch/,301
/old-promo/,,410
/feed/,/feed.xml,200
```

Then run:

```sh
npx github:wpagency/wp-redirect-map map.csv --format check
npx github:wpagency/wp-redirect-map map.csv --format netlify --out public/_redirects
```

| Format | Output |
| --- | --- |
| `netlify` (default) | `public/_redirects` lines, including query-string rules for `?p=123` short links and 410s |
| `cloudflare` | Cloudflare Pages `_redirects`; notes the rules it cannot express |
| `astro` | A `redirects` object for `astro.config.mjs` |
| `check` | Chains, loops, duplicate sources and redirects to the homepage; exits 2 if it finds any |

Full URLs in either column are reduced to paths, so you can paste straight from a crawler or Search Console export. A row with no `new` value defaults to `410`.

## Notes

- On a fully static Astro build, the `redirects` config produces meta-refresh pages, not server 301s. Prefer the host file for anything search engines should see as a permanent move.
- Run `--format check` in CI so a new chain fails the build.

## The full process

The tool covers step 5 of our guide to moving WordPress to Astro: inventory, decisions, content, templates, redirects, launch checks and monitoring. See [wpagency.xyz/insights](https://wpagency.xyz/insights/).

## License

MIT © WPAgency
