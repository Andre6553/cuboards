// Regenerate AI_CONTEXT.json — a compact, deterministic "repo map" so a fast
// model (e.g. V4.1 Flash) can orient without reading the whole codebase.
//
// Run manually:  node scripts/generate-context.mjs   (or `npm run map`)
// On every commit via the installed pre-commit hook: node scripts/install-hooks.mjs
//
// Output is stable: it only rewrites AI_CONTEXT.json when a module's content
// actually changed (keyed on a content digest), so it won't create commit noise.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, relative, resolve, sep } from 'node:path';
import ts from 'typescript';

const ROOT = resolve(import.meta.dirname, '..');
const SOURCE_ROOTS = ['src', 'api'];
const OUT_FILE = join(ROOT, 'AI_CONTEXT.json');
const SUMMARIES_FILE = join(import.meta.dirname, 'context-summaries.json');

const CODE_EXTS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.mts', '.cts']);
const IGNORE_DIRS = new Set(['node_modules', 'dist', 'dev-dist', '.git', 'build']);

const sha256 = (s) => createHash('sha256').update(s).digest('hex');

function toRel(p) {
  return relative(ROOT, p).split(sep).join('/');
}

function walk(dir, acc) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return acc;
  }
  for (const entry of entries) {
    if (entry.name.startsWith('.') || IGNORE_DIRS.has(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, acc);
    } else if (entry.isFile()) {
      const ext = extname(entry.name);
      if (CODE_EXTS.has(ext) && !entry.name.endsWith('.d.ts')) acc.push(full);
    }
  }
  return acc;
}

// Pull the top-of-file JSDoc summary (works for src files and api handlers).
function leadingSummary(text) {
  const m = text.match(/^\s*\/\*\*([\s\S]*?)\*\//);
  if (!m) return '';
  return m[1]
    .split('\n')
    .map((l) => l.replace(/^\s*\*?\s?/, '').trim())
    .filter((l) => l && !l.startsWith('@'))
    .join(' ')
    .slice(0, 240);
}

function isLocalSpecifier(spec) {
  return spec.startsWith('.');
}

function declaredNames(node) {
  if (!node) return null;
  if (
    ts.isFunctionDeclaration(node) ||
    ts.isClassDeclaration(node) ||
    ts.isInterfaceDeclaration(node) ||
    ts.isTypeAliasDeclaration(node) ||
    ts.isEnumDeclaration(node) ||
    ts.isModuleDeclaration(node) ||
    ts.isImportEqualsDeclaration(node)
  ) {
    return node.name && ts.isIdentifier(node.name) ? [node.name.text] : null;
  }
  if (ts.isVariableStatement(node)) {
    const names = node.declarationList.declarations
      .map((d) => (d.name && ts.isIdentifier(d.name) ? d.name.text : null))
      .filter(Boolean);
    return names.length ? names : null;
  }
  return null;
}

function hasModifier(node, kind) {
  return !!(node.modifiers && node.modifiers.some((m) => m.kind === kind));
}

const RESOLVE_SUFFIXES = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.mts', '.cts'];
const RESOLVE_INDEX = ['index.ts', 'index.tsx', 'index.js', 'index.jsx', 'index.mjs'];

function resolveLocal(fromFileAbs, spec) {
  const base = resolve(dirname(fromFileAbs), spec);
  for (const suffix of RESOLVE_SUFFIXES) {
    const cand = base + suffix;
    try {
      if (statSync(cand).isFile()) return toRel(cand);
    } catch {}
  }
  for (const ix of RESOLVE_INDEX) {
    const cand = join(base, ix);
    try {
      if (statSync(cand).isFile()) return toRel(cand);
    } catch {}
  }
  return null;
}

function analyze(fileAbs) {
  const text = readFileSync(fileAbs, 'utf8');
  const rel = toRel(fileAbs);
  const isTsx = rel.endsWith('.tsx') || rel.endsWith('.jsx');
  const sf = ts.createSourceFile(
    rel,
    text,
    ts.ScriptTarget.Latest,
    /* setParentNodes */ true,
    isTsx ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );

  const exports = new Set();
  const imports = new Set();
  let defaultExport = false;

  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt)) {
      const spec = stmt.moduleSpecifier;
      if (spec && ts.isStringLiteral(spec) && isLocalSpecifier(spec.text)) imports.add(spec.text);
    } else if (ts.isExportDeclaration(stmt)) {
      if (stmt.moduleSpecifier && ts.isStringLiteral(stmt.moduleSpecifier) && isLocalSpecifier(stmt.moduleSpecifier.text)) {
        imports.add(stmt.moduleSpecifier.text);
      }
      if (stmt.exportClause) {
        if (ts.isNamedExports(stmt.exportClause)) {
          for (const e of stmt.exportClause.elements) exports.add(e.name.text);
        } else if (ts.isNamespaceExport(stmt.exportClause)) {
          exports.add('* as ' + stmt.exportClause.name.text);
        }
      }
    } else if (ts.isExportAssignment(stmt)) {
      defaultExport = true; // `export default <expr>`
    } else if (hasModifier(stmt, ts.SyntaxKind.ExportKeyword)) {
      if (hasModifier(stmt, ts.SyntaxKind.DefaultKeyword)) {
        defaultExport = true;
      } else {
        const names = declaredNames(stmt);
        if (names) names.forEach((n) => exports.add(n));
      }
    }
  }

  const dependsOn = new Set();
  const unresolved = new Set();
  for (const spec of imports) {
    const resolved = resolveLocal(fileAbs, spec);
    if (resolved) dependsOn.add(resolved);
    else unresolved.add(spec);
  }

  const ext = extname(rel).slice(1) || 'js';
  return {
    path: rel,
    kind: ext,
    summary: leadingSummary(text),
    lines: text.split('\n').length,
    sha256: sha256(text),
    exports: [...exports].sort(),
    default_export: defaultExport,
    imports: [...imports].sort(),
    depends_on: [...dependsOn].sort(),
    imports_unresolved: [...unresolved].sort(),
  };
}

function detectEntryPoints() {
  const webCandidates = ['src/main.tsx', 'src/main.ts', 'src/index.tsx', 'src/index.ts'];
  const web = webCandidates.find((p) => existsSync(join(ROOT, p))) ?? null;
  const api = [];
  const apiDir = join(ROOT, 'api');
  try {
    for (const entry of readdirSync(apiDir).sort()) {
      const full = join(apiDir, entry);
      if (existsSync(full) && !statSync(full).isDirectory() && CODE_EXTS.has(extname(entry))) {
        api.push('api/' + entry);
      }
    }
  } catch {}
  return { web, api };
}

function loadManualSummaries() {
  try {
    const raw = JSON.parse(readFileSync(SUMMARIES_FILE, 'utf8'));
    return raw && typeof raw === 'object' ? raw : {};
  } catch {
    return {};
  }
}

function main() {
  const manual = loadManualSummaries();
  const files = SOURCE_ROOTS.flatMap((r) => walk(join(ROOT, r), [])).sort();
  const modules = files.map((f) => {
    const m = analyze(f);
    if (manual[m.path]) m.summary = manual[m.path];
    return m;
  });

  const digest = sha256(JSON.stringify(modules));
  const doc = {
    schema_version: 1,
    repo: 'cuboards',
    generated_at: new Date().toISOString(),
    digest,
    source_roots: SOURCE_ROOTS,
    entry_points: detectEntryPoints(),
    module_count: modules.length,
    modules,
  };

  const existing = existsSync(OUT_FILE) ? readFileSync(OUT_FILE, 'utf8') : '';
  let existingDigest = null;
  try {
    existingDigest = JSON.parse(existing).digest;
  } catch {}

  if (existingDigest === digest) {
    console.log('AI_CONTEXT.json is up to date (' + modules.length + ' modules).');
    return;
  }

  writeFileSync(OUT_FILE, JSON.stringify(doc, null, 2) + '\n', 'utf8');
  console.log('Wrote AI_CONTEXT.json (' + modules.length + ' modules, ' + (existingDigest ? 'updated' : 'new') + ').');
}

main();
