#!/usr/bin/env node
// wp-redirect-map: turn a WordPress URL inventory (CSV) into redirect rules
// for Netlify (_redirects), Astro (redirects config) and Cloudflare Pages.
// No dependencies. Node 18+.
//
// CSV columns (header row required): old,new,status
//   old    - old path or full URL, e.g. /2019/05/mulch-guide/ or /?p=123
//   new    - new path (leave empty for "retire" rows)
//   status - 301, 302, 410 or 200 (rewrite). Defaults to 301 when "new" is set.

import { readFileSync, writeFileSync } from 'node:fs';

const HELP = `Usage: wp-redirect-map <map.csv> [--format netlify|astro|cloudflare|check] [--out file]

  --format netlify     public/_redirects lines (default)
  --format astro       a redirects object for astro.config.mjs
  --format cloudflare  Cloudflare Pages _redirects (no query-string rules)
  --format check       report chains, loops, duplicates and homepage redirects
  --out file           write to a file instead of stdout`;

function parseCSV(text) {
  const rows = [];
  let row = [], field = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') q = false;
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((f) => f.trim() !== '')) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((f) => f.trim() !== '')) rows.push(row);
  return rows;
}

export function toPath(u) {
  u = (u || '').trim();
  if (!u) return '';
  try {
    const url = new URL(u, 'https://example.invalid');
    return decodeURI(url.pathname) + url.search;
  } catch {
    return u;
  }
}

export function loadRules(csvText) {
  const [header, ...body] = parseCSV(csvText);
  const idx = (name) => header.findIndex((h) => h.trim().toLowerCase() === name);
  const iOld = idx('old'), iNew = idx('new'), iStatus = idx('status');
  if (iOld < 0) throw new Error('CSV needs an "old" column');
  return body.map((r, n) => {
    const from = toPath(r[iOld]);
    const to = iNew >= 0 ? toPath(r[iNew]) : '';
    let status = iStatus >= 0 ? parseInt(r[iStatus], 10) : NaN;
    if (Number.isNaN(status)) status = to ? 301 : 410;
    return { from, to, status, line: n + 2 };
  }).filter((r) => r.from);
}

function splitQuery(path) {
  const q = path.indexOf('?');
  return q < 0 ? [path, ''] : [path.slice(0, q), path.slice(q + 1)];
}

export function netlify(rules) {
  const w = Math.max(...rules.map((r) => r.from.length), 8) + 2;
  return rules.map((r) => {
    const [p, qs] = splitQuery(r.from);
    // Netlify matches query strings as space-separated key=value after the path.
    const from = qs ? `${p}  ${qs.split('&').join(' ')}` : p;
    // Netlify serves the target's content with the given status; 410 shows your 404 page.
    const to = r.status === 410 ? '/404.html' : r.to;
    return `${from.padEnd(w)}${to.padEnd(w)}${r.status}`;
  }).join('\n') + '\n';
}

export function cloudflare(rules) {
  const skipped = rules.filter((r) => r.from.includes('?') || r.status === 410);
  const out = rules
    .filter((r) => !skipped.includes(r))
    .map((r) => `${r.from} ${r.to} ${r.status}`)
    .join('\n');
  const note = skipped.length
    ? `# ${skipped.length} rule(s) skipped: Cloudflare Pages _redirects cannot match query strings or return 410.\n`
    : '';
  return note + out + '\n';
}

export function astro(rules) {
  const entries = rules
    .filter((r) => r.to && !r.from.includes('?') && (r.status === 301 || r.status === 302))
    .map((r) => `    ${JSON.stringify(r.from)}: { status: ${r.status}, destination: ${JSON.stringify(r.to)} },`);
  return `// Paste into astro.config.mjs. Query-string, 410 and rewrite rules are left out:\n// put those in your host's redirect file.\nexport default {\n  redirects: {\n${entries.join('\n')}\n  },\n};\n`;
}

export function check(rules) {
  const problems = [];
  const byFrom = new Map();
  for (const r of rules) {
    if (byFrom.has(r.from)) problems.push(`line ${r.line}: duplicate source ${r.from} (first on line ${byFrom.get(r.from).line})`);
    else byFrom.set(r.from, r);
  }
  for (const r of rules) {
    if (r.to === '/' && r.from !== '/') problems.push(`line ${r.line}: ${r.from} redirects to the homepage; Google treats this like a 404`);
    if (r.to === r.from) problems.push(`line ${r.line}: ${r.from} redirects to itself`);
    let hop = r, seen = new Set([r.from]), hops = 0;
    while (hop.to && byFrom.has(hop.to) && [301, 302].includes(byFrom.get(hop.to).status)) {
      hop = byFrom.get(hop.to); hops++;
      if (seen.has(hop.from)) { problems.push(`line ${r.line}: loop starting at ${r.from}`); break; }
      seen.add(hop.from);
    }
    if (hops > 0 && !seen.has(hop.to)) problems.push(`line ${r.line}: chain of ${hops + 1} hops from ${r.from}; point it straight at ${hop.to}`);
  }
  return problems.length ? problems.join('\n') + '\n' : `OK: ${rules.length} rules, no chains, loops or duplicates.\n`;
}

function main(argv) {
  const args = argv.slice(2);
  if (!args.length || args.includes('-h') || args.includes('--help')) { console.log(HELP); return 0; }
  const get = (flag, dflt) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : dflt; };
  const file = args.find((a, i) => !a.startsWith('--') && !['--format', '--out'].includes(args[i - 1]));
  const format = get('--format', 'netlify');
  const rules = loadRules(readFileSync(file, 'utf8'));
  const fns = { netlify, astro, cloudflare, check };
  if (!fns[format]) { console.error(`Unknown format: ${format}\n\n${HELP}`); return 1; }
  const out = fns[format](rules);
  const dest = get('--out');
  if (dest) writeFileSync(dest, out); else process.stdout.write(out);
  return format === 'check' && !out.startsWith('OK') ? 2 : 0;
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('wp-redirect-map')) {
  process.exitCode = main(process.argv);
}
