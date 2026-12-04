// Installs the repo's git hooks (the AI-context pre-commit hook) into .git/hooks.
// Run:  node scripts/install-hooks.mjs   (or `npm run hooks:install`)
import { copyFileSync, chmodSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const hooks = [
  ['scripts/hooks/pre-commit', '.git/hooks/pre-commit'],
];

for (const [src, dest] of hooks) {
  copyFileSync(join(ROOT, src), join(ROOT, dest));
  try {
    chmodSync(join(ROOT, dest), 0o755);
  } catch {}
  console.log('Installed ' + dest);
}
