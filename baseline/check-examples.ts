#!/usr/bin/env node
// Typechecks the TypeScript examples in the standards, so a `good` example that
// doesn't compile fails the pull request.
//
// Each ```ts and ```ts good block becomes its own module, checked under the
// strict config this repository ships. Blocks lean on names the prose assumes
// (a `db`, an `Order`), which are declared per standard in examples/<name>.d.ts.
// The testing standard is left out: its examples are mostly test-runner calls,
// which would only be checked against stubs written here. `bad` blocks are
// skipped: many of them are bad because they don't compile.
//
//   node baseline/check-examples.ts
//
// Exits 1 with file:line for every error.

import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const STANDARDS = ['design', 'typescript', 'error-handling'] as const;

type Example = { readonly line: number; readonly code: string };

function examplesIn(markdown: string): readonly Example[] {
  const out: Example[] = [];
  let open: { readonly checked: boolean; readonly line: number; readonly code: string[] } | undefined;
  for (const [i, line] of markdown.split('\n').entries()) {
    if (open === undefined) {
      const fence = line.match(/^```(.*)$/);
      if (fence !== null) open = { checked: /^ts( good)?$/.test((fence[1] ?? '').trim()), line: i + 2, code: [] };
    } else if (line === '```') {
      if (open.checked) out.push({ line: open.line, code: open.code.join('\n') });
      open = undefined;
    } else {
      open.code.push(line);
    }
  }
  return out;
}

// Inside the repository, so the modules resolve its node_modules and config.
await mkdir(join(root, 'node_modules'), { recursive: true });
const work = await mkdtemp(join(root, 'node_modules', '.examples-'));
let count = 0;
const problems: string[] = [];

try {
  for (const name of STANDARDS) {
    const dir = join(work, name);
    await mkdir(dir);
    await writeFile(join(dir, 'package.json'), '{ "type": "module" }');
    await writeFile(
      join(dir, 'tsconfig.json'),
      JSON.stringify({
        extends: join(root, 'skills/typescript-strict/references/tsconfig.strict.json'),
        compilerOptions: {
          noEmit: true,
          skipLibCheck: false, // the assumed names must be sound too
          target: 'es2024',
          lib: ['es2024'],
          types: ['node'],
          // An example often declares something only to show it.
          noUnusedLocals: false,
          noUnusedParameters: false,
        },
        files: [join(root, 'examples', `${name}.d.ts`)],
        include: ['*.ts'],
      }),
    );
    const examples = examplesIn(await readFile(join(root, `${name}.md`), 'utf8'));
    count += examples.length;
    for (const { line, code } of examples) {
      await writeFile(join(dir, `L${line}.ts`), `${code}\nexport {};\n`);
    }
    const tsc = spawnSync(join(root, 'node_modules/.bin/tsc'), ['-p', dir, '--pretty', 'false'], { cwd: dir, encoding: 'utf8' });
    if (tsc.error !== undefined) throw tsc.error;
    if (tsc.status === 0) continue;
    for (const line of tsc.stdout.split('\n').filter((l) => l !== '')) {
      const at = line.match(/^L(\d+)\.ts\((\d+),\d+\): (.*)$/);
      problems.push(at === null ? `${name}: ${line}` : `${name}.md:${Number(at[1]) + Number(at[2]) - 1}: ${at[3]}`);
    }
  }
} finally {
  await rm(work, { recursive: true, force: true });
}

if (problems.length > 0) {
  console.error(problems.join('\n'));
  process.exitCode = 1;
} else {
  console.log(`OK: ${count} examples compile.`);
}
