#!/usr/bin/env node
/**
 * Madrosc CRM Permanent Pre-Push Security, Data & Build Guardrail Scanner
 * Run via: npm run check:guardrails
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const esbuild = require('esbuild');

const failures = [];

function walk(dir, acc = []) {
  if (!fs.existsSync(dir)) return acc;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'dist') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, acc);
    else acc.push(full);
  }
  return acc;
}

const srcFiles = walk('src').filter((f) => /\.(ts|tsx|js|jsx|mjs)$/.test(f));
const fnFiles = walk('supabase/functions').filter((f) => /\.(ts|js|mjs)$/.test(f));
const newMigrationFiles = walk('supabase/migrations').filter(
  (f) => /migration_phase1[1-9]|migration_phase[2-9]\d/.test(path.basename(f)) && f.endsWith('.sql'),
);

// 1. Block frontend API keys / direct browser Gemini SDK / hardcoded keys
for (const file of srcFiles) {
  const text = fs.readFileSync(file, 'utf8');
  if (/VITE_GOOGLE_AI_KEY|GoogleGenerativeAI|@google\/genai|\bnew GoogleGenAI\b/.test(text)) {
    failures.push(`[KEY-LEAK] Forbidden browser AI key/SDK reference in ${file}`);
  }
  if (/AIza[0-9A-Za-z_-]{20,}/.test(text)) {
    failures.push(`[HARDCODED-KEY] Possible hardcoded Google API key in ${file}`);
  }
  if (/sessionStorage\.setItem\(.*CREDENTIAL|localStorage\.setItem\(.*CREDENTIAL/i.test(text)) {
    failures.push(`[PASSWORD-CACHE] Browser storage credential write in ${file}`);
  }
  if (/â‚¹|ðŸ“„|ðŸ’°|Â·/.test(text)) {
    failures.push(`[MOJIBAKE] Corrupted UTF-8 sequence detected in ${file}`);
  }
}

// 2. Block ?key= query params in Supabase Edge Functions
for (const file of fnFiles) {
  const text = fs.readFileSync(file, 'utf8');
  if (/\?key=/.test(text)) {
    failures.push(`[EDGE-FN-KEY] Gemini ?key= query param found in ${file} — use 'x-goog-api-key' header`);
  }
}

// 3. Block PTS/PTR leaks in customer-facing template & print files
for (const file of ['src/lib/templateEngine.ts', 'src/lib/proformaPrint.ts', 'src/components/leads/SaltProductQuickSearch.tsx']) {
  if (!fs.existsSync(file)) continue;
  const text = fs.readFileSync(file, 'utf8');
  if (/\bPTR\s*(&|\/|and)\s*MRP\b|\bPTS\s*\/\s*PTR\b|<th>\s*(PTS|PTR)\s*<\/th>/i.test(text)) {
    failures.push(`[PRICING-RULE] Forbidden PTS/PTR display label in ${file} — use Rate & MRP only`);
  }
}

// 4. Block destructive SQL in new additive migrations (ignoring comment lines)
for (const file of newMigrationFiles) {
  const code = fs
    .readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .filter((line) => !/^\s*--/.test(line))
    .join('\n');
  for (const token of ['DROP TABLE', 'TRUNCATE ', 'DELETE FROM']) {
    if (new RegExp(token, 'i').test(code)) {
      failures.push(`[SQL-SAFETY] Destructive token "${token.trim()}" found in ${file}`);
    }
  }
}

// 5. Block unauthenticated webhook fallback token
if (fs.existsSync('supabase/functions/meta-lead-webhook/index.ts')) {
  const wh = fs.readFileSync('supabase/functions/meta-lead-webhook/index.ts', 'utf8');
  if (/madrosc_meta_verify_2026/.test(wh)) {
    failures.push('[WEBHOOK-AUTH] Hardcoded verify token fallback detected in meta-lead-webhook');
  }
}

// 6. Full OneDrive-safe esbuild bundle check
try {
  const res = esbuild.buildSync({
    entryPoints: ['src/index.tsx'],
    bundle: true,
    format: 'esm',
    packages: 'external',
    write: false,
    platform: 'browser',
    jsx: 'automatic',
    loader: { '.css': 'empty', '.svg': 'empty', '.png': 'empty', '.jpg': 'empty', '.woff2': 'empty' },
    logLevel: 'silent',
  });
  if (res.errors.length > 0) {
    failures.push(`[BUILD] esbuild reported ${res.errors.length} error(s)`);
  }
} catch (err) {
  failures.push(`[BUILD] esbuild failed: ${err?.message || err}`);
}

if (failures.length > 0) {
  console.error('GUARDRAIL CHECK FAILED:');
  for (const f of failures) console.error('  -', f);
  process.exit(1);
}

console.log(
  `GUARDRAIL CHECK PASS (${srcFiles.length} src files, ${fnFiles.length} edge functions, ${newMigrationFiles.length} phase11+ migrations, esbuild 0 errors)`,
);
