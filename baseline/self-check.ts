#!/usr/bin/env node
// Checks this repository's own consistency, so a broken link or a bad baseline
// fails the pull request rather than the website build or the weekly run:
//
//   - every relative Markdown link points at a file that exists, and every
//     #fragment at a heading in it (GitHub's slug rules);
//   - every `doc` in baseline.json resolves the same way;
//   - repos.json only uses known tiers and names known checks in exceptions,
//     each with a reason and a valid `until` date;
//   - drift-check.ts implements exactly the automated checks;
//   - every `bad` example block is followed by a `good` one.
//
//   node baseline/self-check.ts
//
// No runtime dependencies: Node 24+ runs this file directly.

import { readFile, readdir } from 'node:fs/promises';
import { join, dirname, normalize } from 'node:path';
import { loadBaseline, loadRegistry } from './config.ts';

const root = new URL('..', import.meta.url).pathname;
const problems: string[] = [];

async function markdownFiles(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(join(root, dir), { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!['.git', 'node_modules'].includes(entry.name)) out.push(...(await markdownFiles(path)));
    } else if (entry.name.endsWith('.md')) {
      out.push(path);
    }
  }
  return out;
}

// GitHub's heading anchors: lowercase, punctuation dropped, spaces to hyphens,
// and -1, -2... appended to repeats. Headings inside code fences don't count.
function anchors(markdown: string): ReadonlySet<string> {
  const seen = new Map<string, number>();
  const out = new Set<string>();
  let fence = false;
  for (const line of markdown.split('\n')) {
    if (/^\s*```/.test(line)) fence = !fence;
    const text = fence ? undefined : line.match(/^#{1,6}\s+(.*)$/)?.[1];
    if (text === undefined) continue;
    const slug = text.trim().toLowerCase().replace(/[^a-z0-9\s_-]/g, '').replace(/\s/g, '-');
    const n = seen.get(slug) ?? 0;
    out.add(n === 0 ? slug : `${slug}-${n}`);
    seen.set(slug, n + 1);
  }
  return out;
}

function links(markdown: string): string[] {
  const out: string[] = [];
  let fence = false;
  for (const line of markdown.split('\n')) {
    if (/^\s*```/.test(line)) fence = !fence;
    if (fence) continue;
    for (const m of line.matchAll(/\]\(([^)\s]+)\)/g)) {
      if (m[1] !== undefined) out.push(m[1]);
    }
  }
  return out;
}

const files = new Map<string, string>();
for (const path of await markdownFiles('.')) files.set(normalize(path), await readFile(join(root, path), 'utf8'));

async function resolve(from: string, target: string, label: string): Promise<void> {
  if (/^(https?:|mailto:)/.test(target)) return;
  const [path = '', fragment] = target.split('#');
  const file = path === '' ? normalize(from) : normalize(join(dirname(from), path));
  if (path !== '' && !path.endsWith('.md') && !files.has(file)) {
    // Non-Markdown targets (baseline/*.json, workflows) only need to exist.
    await readFile(join(root, file)).catch(() => problems.push(`${label}: ${target} does not exist`));
    return;
  }
  const text = files.get(file);
  if (text === undefined) {
    problems.push(`${label}: ${target} does not exist`);
    return;
  }
  if (fragment !== undefined && fragment !== '' && !anchors(text).has(fragment)) {
    problems.push(`${label}: #${fragment} is not a heading in ${file}`);
  }
}

for (const [file, text] of files) {
  for (const target of links(text)) await resolve(file, target, file);
}

// Examples come in pairs: a ```lang bad block, then a ```lang good block with
// only blank lines between, so every reader sees them in the same order and
// the website can set them side by side. The old emoji markers are not used.
function examples(file: string, markdown: string): void {
  let open: { tag: string | undefined; line: number } | undefined;
  let pendingBad: number | undefined; // line of a bad block still waiting for its good block
  for (const [i, line] of markdown.split('\n').entries()) {
    const fence = line.match(/^\s*```(.*)$/);
    if (open === undefined && fence !== null) {
      const [, tag, ...extra] = (fence[1] ?? '').trim().split(/\s+/);
      if (tag !== undefined && tag !== 'bad' && tag !== 'good') problems.push(`${file}:${i + 1}: code block tag "${tag}" is not bad or good`);
      if (extra.length > 0) problems.push(`${file}:${i + 1}: code block has more than a language and a bad/good tag`);
      if (pendingBad !== undefined && tag !== 'good') problems.push(`${file}:${pendingBad}: bad example is not followed by a good one`);
      pendingBad = undefined;
      open = { tag, line: i + 1 };
    } else if (open !== undefined && /^\s*```\s*$/.test(line)) {
      if (open.tag === 'bad') pendingBad = open.line;
      open = undefined;
    } else if (open !== undefined && /^\s*(\/\/|#|<!--)\s*[\u2705\u274C]/u.test(line)) {
      problems.push(`${file}:${i + 1}: mark examples with a bad/good code block tag, not an emoji comment`);
    } else if (open === undefined && pendingBad !== undefined && line.trim() !== '') {
      problems.push(`${file}:${pendingBad}: bad example is not followed by a good one`);
      pendingBad = undefined;
    }
  }
  if (pendingBad !== undefined) problems.push(`${file}:${pendingBad}: bad example is not followed by a good one`);
}
for (const [file, text] of files) examples(file, text);

const baseline = await loadBaseline(new URL('baseline.json', import.meta.url));
const registry = await loadRegistry(new URL('repos.json', import.meta.url));
const checkIds = new Set(baseline.checks.map((c) => c.id));

if (checkIds.size !== baseline.checks.length) problems.push('baseline.json: duplicate check ids');
for (const check of baseline.checks) {
  await resolve('baseline.json', check.doc, `baseline.json ${check.id}`);
  if (check.tiers !== 'all' && !check.tiers.every((t) => baseline.tiers.includes(t))) {
    problems.push(`baseline.json ${check.id}: unknown tier in ${check.tiers.join(', ')}`);
  }
}

for (const [name, entry] of registry) {
  if (!baseline.tiers.includes(entry.tier)) problems.push(`repos.json ${name}: unknown tier "${entry.tier}"`);
  for (const [id, { reason, until }] of entry.exceptions) {
    if (!checkIds.has(id)) problems.push(`repos.json ${name}: exception for unknown check ${id}`);
    if (reason.trim() === '') problems.push(`repos.json ${name} ${id}: no reason`);
    if (until !== undefined && Number.isNaN(Date.parse(until))) problems.push(`repos.json ${name} ${id}: bad until "${until}"`);
  }
}

const script = await readFile(new URL('drift-check.ts', import.meta.url), 'utf8');
const implemented = new Set(
  [...script.matchAll(/^ {2}async '([a-z0-9.-]+)'\(/gm)].flatMap((m) => (m[1] === undefined ? [] : [m[1]])),
);
for (const check of baseline.checks) {
  if (check.automated && check.id !== 'inventory.listed' && !implemented.has(check.id)) {
    problems.push(`drift-check.ts does not implement automated check ${check.id}`);
  }
}
for (const id of implemented) {
  if (!baseline.checks.some((c) => c.id === id && c.automated)) {
    problems.push(`drift-check.ts implements ${id}, which baseline.json does not list as automated`);
  }
}

if (problems.length > 0) {
  console.error(problems.map((p) => `- ${p}`).join('\n'));
  process.exit(1);
}
console.log(`OK: ${files.size} Markdown files, ${baseline.checks.length} checks, ${registry.size} repositories.`);
