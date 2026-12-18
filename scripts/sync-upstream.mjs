#!/usr/bin/env node
// Rebuilds sdk/js/packages from the upstream Supabase JS sources.
//
// The Corebase JS SDK is the Supabase JS SDK under Corebase's names: same
// code, same behaviour, so an app moves over by changing its imports. This
// script is the only way the packages are produced, so pulling a new upstream
// release is: run it again with the new sources, review the diff, test.
//
//   node scripts/sync-upstream.mjs <supabase-js checkout> <ssr checkout> <unpacked @supabase/phoenix>
//
// scripts/sync-upstream.sh fetches the three at the versions in UPSTREAM and
// calls this.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { addCorebaseSources } from './corebase-additions.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
const [supabaseJsDir, ssrDir, phoenixDir] = process.argv.slice(2).map((p) => path.resolve(p))
if (!supabaseJsDir || !ssrDir || !phoenixDir) {
  console.error('usage: sync-upstream.mjs <supabase-js dir> <ssr dir> <phoenix package dir>')
  process.exit(2)
}

const upstream = readUpstream()
const VERSION = upstream.corebase
// The npm scope the packages are published under (UPSTREAM: npm-scope).
const SCOPE = `@${upstream['npm-scope']}`

// Upstream package name -> Corebase package name. Only these exact names are
// renamed; anything else under @supabase/ (old auth-helpers the ssr package
// warns about, for example) is left alone.
const NAMES = {
  '@supabase/supabase-js': `${SCOPE}/corebase-js`,
  '@supabase/postgrest-js': `${SCOPE}/postgrest-js`,
  '@supabase/auth-js': `${SCOPE}/auth-js`,
  '@supabase/realtime-js': `${SCOPE}/realtime-js`,
  '@supabase/storage-js': `${SCOPE}/storage-js`,
  '@supabase/tracing': `${SCOPE}/tracing`,
  '@supabase/phoenix': `${SCOPE}/phoenix`,
  '@supabase/ssr': `${SCOPE}/ssr`,
  // Older name of auth-js, still in its log messages.
  '@supabase/gotrue-js': `${SCOPE}/auth-js`,
}

// Where each upstream package lands under sdk/js/packages, and what it is.
const PACKAGES = [
  { from: [supabaseJsDir, 'packages/core/supabase-js'], to: 'core/corebase-js', what: 'Corebase client: database, auth, realtime and storage in one object' },
  { from: [supabaseJsDir, 'packages/core/postgrest-js'], to: 'core/postgrest-js', what: 'Corebase database client (PostgREST protocol)' },
  { from: [supabaseJsDir, 'packages/core/auth-js'], to: 'core/auth-js', what: 'Corebase Auth client' },
  { from: [supabaseJsDir, 'packages/core/realtime-js'], to: 'core/realtime-js', what: 'Corebase Realtime client: database changes, broadcast and presence over WebSocket' },
  { from: [supabaseJsDir, 'packages/core/storage-js'], to: 'core/storage-js', what: 'Corebase Storage client' },
  { from: [supabaseJsDir, 'packages/shared/tracing'], to: 'shared/tracing', what: `Trace context helpers bundled into ${SCOPE}/corebase-js (not published)` },
  { from: [ssrDir, '.'], to: 'ssr', what: 'Corebase client for server-side rendering frameworks (Next.js, SvelteKit, Remix, ...), sessions in cookies' },
]

// Upstream files that are not part of a Corebase package: release tooling,
// lint configs, examples, docs, upstream-only notes.
const SKIP = new Set([
  'node_modules', 'dist', 'docs', 'example', 'infra', 'coverage', '.git', '.github',
  'AGENTS.md', 'CLAUDE.md', 'CHANGELOG.md', 'project.json', 'jsr.json', 'eslint.config.mjs',
  'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'release-please-config.json', '.release-please-manifest.json',
  'typedoc.json', 'migrations', '.prettierrc', '.prettierignore', '.eslintrc.json',
  'README.md', 'LICENSE',
])
// Skipped only at the top of a package: upstream's own test stack (Supabase
// CLI config and its setup scripts) and its notes on running it.
const SKIP_TOP = new Set(['supabase', 'scripts', 'TESTING.md'])
const TEXT = /\.(ts|mts|cts|tsx|js|jsx|mjs|cjs|json|snap|yml|yaml|toml|html|sql|sh|txt|md|css|example)$|^\.(npmrc|gitignore|npmignore|env[\w.]*)$/
const URL_END = "[^\\s)\\]'\"`>,]*"
// The packages are Corebase's throughout: every name, comment, example and
// message says Corebase. Supabase becomes Corebase in identifiers
// (CorebaseClient, corebaseUrl, __InternalCorebase), file names, wire names
// (X-Corebase-Api-Version, the corebase.auth.token storage key, cb-<ref>-auth-token
// cookies) and hosts (*.corebase.so). What stays, because it names something
// real outside Corebase: other npm packages under @supabase/, a few upstream
// links, and the sb_ prefix of API key formats.
const KEEP = [
  /@supabase\/[a-z][a-z-]*/g, // packages that are not part of the SDK (auth-helpers, ...)
  /github\.com\/supabase-community\/[\w./-]*/g,
  /supabase\.github\.io\/[\w./-]*/g,
  /realtime\.supabase\.com\/worker\.js/g,
  /supabase\/supabase-js#\d+/g,
  /supabase\/auth v\d/g,
]

const catalog = readCatalog(path.join(supabaseJsDir, 'pnpm-workspace.yaml'))
const licenses = {
  [supabaseJsDir]: fs.readFileSync(path.join(supabaseJsDir, 'LICENSE'), 'utf8'),
  [ssrDir]: fs.readFileSync(path.join(ssrDir, 'LICENSE'), 'utf8'),
}

fs.rmSync(path.join(root, 'packages'), { recursive: true, force: true })

for (const pkg of PACKAGES) {
  const src = path.join(...pkg.from)
  const dst = path.join(root, 'packages', pkg.to)
  copyTree(src, dst)
  rewritePackageJson(dst, pkg)
  fs.writeFileSync(path.join(dst, 'LICENSE'), withCorebaseCopyright(licenses[pkg.from[0]]))
  writeReadme(dst, pkg)
}

removeEdgeFunctions()
patchVersions()
patchClientInfo()
patchHosts()
patchRealtimeAuthWhileJoining()
patchTestsForCorebaseLinks()
copyPhoenix()
// Corebase's own features (data migration), from corebase/sources/.
addCorebaseSources()
fs.copyFileSync(path.join(supabaseJsDir, 'tsconfig.base.json'), path.join(root, 'tsconfig.base.json'))

console.log(`packages rebuilt at ${VERSION} from supabase-js ${upstream['supabase-js']}, ssr ${upstream.ssr}, phoenix ${upstream.phoenix}`)

// ---------------------------------------------------------------------------

function readUpstream() {
  const out = {}
  for (const line of fs.readFileSync(path.join(root, 'UPSTREAM'), 'utf8').split('\n')) {
    const m = line.match(/^([a-z-]+)\s*=\s*(\S+)/)
    if (m) out[m[1]] = m[2]
  }
  for (const k of ['corebase', 'npm-scope', 'supabase-js', 'ssr', 'phoenix']) {
    if (!out[k]) throw new Error(`UPSTREAM has no ${k}`)
  }
  return out
}

// The catalog: block of pnpm-workspace.yaml, as { name: range }.
function readCatalog(file) {
  const out = {}
  let inCatalog = false
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (/^catalog:\s*$/.test(line)) { inCatalog = true; continue }
    if (inCatalog && /^\S/.test(line)) break
    const m = inCatalog && line.match(/^\s+'?([^':]+)'?:\s*(\S+)/)
    if (m) out[m[1]] = m[2]
  }
  return out
}

function rename(text) {
  // Longest names first is not needed (no name is a prefix of another followed
  // by a non-identifier char), but keep the match anchored on a boundary so
  // that @supabase/supabase-js-foo would not be touched.
  return text.replace(/@supabase\/[a-z-]+/g, (m) => NAMES[m] ?? m)
    .replace(/packages\/core\/supabase-js/g, 'packages/core/corebase-js')
}

function corebaseNames(text) {
  return text.replace(/Supabase/g, 'Corebase').replace(/supabase/g, 'corebase').replace(/SUPABASE/g, 'COREBASE')
}
function corebaseWording(text) {
  const kept = []
  let out = text
    .replace(new RegExp(`https?://(www\\.)?supabase\\.com/docs${URL_END}`, 'g'), 'https://corebase.so/docs')
    .replace(new RegExp(`https?://github\\.com/(orgs/)?supabase/${URL_END}`, 'g'), 'https://corebase.so/docs')
    .replace(new RegExp(`https?://(www\\.)?supabase\\.com${URL_END}`, 'g'), 'https://corebase.so')
    .replace('Update your Supabase CLI to a recent version, or upgrade the Realtime server in your self-hosted setup. ',
      'Upgrade the Realtime server of the Corebase project. ')
  for (const re of KEEP) out = out.replace(re, (m) => `\u0000${kept.push(m) - 1}\u0000`)
  out = corebaseNames(out
    // Project hosts: <ref>.corebase.so, also where code tests for them.
    .replace(/supabase\.(co|in|red)\b/g, 'supabase.so')
    .replace(/supabase\\\.\((co\|in\|red|co\|in)\)/g, 'supabase\\.so')
    // Session storage keys and cookies: cb-<ref>-auth-token.
    .replace(/\bsb-(?=[\w$<{])/g, 'cb-'))
  return out.replace(/\u0000(\d+)\u0000/g, (_, i) => kept[Number(i)])
}

function copyTree(src, dst, top = true) {
  fs.mkdirSync(dst, { recursive: true })
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (SKIP.has(entry.name) || (top && SKIP_TOP.has(entry.name))) continue
    // The ssr repository keeps its sources at the root next to repo files.
    if (src === ssrDir && !['src', 'package.json', 'tsconfig.json', 'tsconfig.main.json', 'vitest.config.ts', '.npmignore'].includes(entry.name)) continue
    const s = path.join(src, entry.name)
    const d = path.join(dst, corebaseNames(entry.name))
    if (entry.isDirectory()) copyTree(s, d, false)
    else if (entry.isFile()) {
      if (TEXT.test(entry.name)) fs.writeFileSync(d, corebaseWording(rename(fs.readFileSync(s, 'utf8'))))
      else fs.copyFileSync(s, d)
    }
  }
}

function rewritePackageJson(dir, pkg) {
  const file = path.join(dir, 'package.json')
  const up = JSON.parse(fs.readFileSync(file, 'utf8')) // names already renamed by copyTree
  const fix = (deps) => {
    if (!deps) return deps
    const out = {}
    for (const [name, range] of Object.entries(deps)) {
      if (range === 'catalog:') out[name] = catalog[name] ?? fail(`no catalog entry for ${name}`)
      else if (range.startsWith('workspace:') || name.startsWith(`${SCOPE}/`)) out[name] = VERSION
      else out[name] = range
    }
    return out
  }
  const out = {
    name: up.name,
    version: VERSION,
    description: `${pkg.what}.`,
    keywords: ['corebase', ...(up.keywords ?? []).filter((k) => k.toLowerCase() !== 'supabase')],
    homepage: 'https://corebase.so',
    license: 'MIT',
    author: 'Corebase',
    ...(up.private ? { private: true } : { publishConfig: { access: 'public' } }),
    ...pick(up, ['type', 'main', 'module', 'types', 'exports', 'sideEffects', 'files', 'engines']),
    scripts: up.scripts,
    dependencies: fix(up.dependencies),
    peerDependencies: up.peerDependencies && Object.fromEntries(
      Object.entries(up.peerDependencies).map(([n, r]) => [n, n.startsWith(`${SCOPE}/`) ? `^${VERSION}` : r])),
    peerDependenciesMeta: up.peerDependenciesMeta,
    devDependencies: fix(up.devDependencies),
  }
  if (out.files && !out.files.includes('LICENSE')) out.files = [...out.files.filter((f) => !['migrations', 'AGENTS.md'].includes(f)), 'LICENSE', 'README.md']
  fs.writeFileSync(file, JSON.stringify(dropUndefined(out), null, 2) + '\n')
}

function writeReadme(dir, pkg) {
  const name = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).name
  const usage = {
    [`${SCOPE}/corebase-js`]: [
      '```js',
      `import { createClient } from '${SCOPE}/corebase-js'`,
      '',
      "const corebase = createClient('https://<ref>.corebase.so', '<anon key>')",
      "const { data, error } = await corebase.from('todos').select('*')",
      '```',
      '',
      '`createClient` returns a `CorebaseClient`; its options type is',
      '`CorebaseClientOptions`.',
    ],
    [`${SCOPE}/ssr`]: [
      '```js',
      `import { createBrowserClient, createServerClient } from '${SCOPE}/ssr'`,
      '```',
      '',
      '`createBrowserClient(url, key)` in the browser,',
      '`createServerClient(url, key, { cookies: { getAll, setAll } })` on the server.',
    ],
  }[name] ?? []
  const lines = [
    `# ${name}`,
    '',
    `${pkg.what}.`,
    '',
    `Part of the Corebase SDK. \`${SCOPE}/corebase-js\` brings the database, auth,`,
    'realtime and storage clients together in one object; most apps',
    `install that one (and \`${SCOPE}/ssr\` for server-side rendering) rather than`,
    'this package on its own. Documentation: https://corebase.so/docs',
    '',
    '```bash',
    `npm install ${name}`,
    '```',
    '',
    ...usage,
    ...(usage.length ? [''] : []),
    '## Licence',
    '',
    'MIT, see `LICENSE`.',
    '',
  ]
  fs.writeFileSync(path.join(dir, 'README.md'), lines.join('\n'))
}

// MIT asks that the upstream copyright notice stay with the code; Corebase's
// own line goes above it.
function withCorebaseCopyright(licence) {
  return mustReplace(licence, /^(Copyright \(c\))/m, `Copyright (c) 2026 Corebase\n$1`, 'LICENSE')
}

function patchVersions() {
  const files = [
    'core/corebase-js/src/lib/version.ts',
    'core/postgrest-js/src/version.ts',
    'core/auth-js/src/lib/version.ts',
    'core/realtime-js/src/lib/version.ts',
    'core/storage-js/src/lib/version.ts',
  ]
  for (const f of files) {
    edit(f, (t) => mustReplace(t, /'0\.0\.0-automated'/, `'${VERSION}'`, f))
  }
  edit('ssr/src/version.ts', (t) => mustReplace(t, /(["'])\d+\.\d+\.\d+[^"']*\1/, `"${VERSION}"`, 'ssr version'))
}

// Corebase does not run edge functions and will not, so the SDK has no client
// for them: no functions-js package, no `client.functions`, no Functions*
// exports, and no `/cors` entry (headers for writing an edge function).
// Upstream's tests of those go too. What is left must not name the package.
function removeEdgeFunctions() {
  const pkg = 'core/corebase-js'
  edit(`${pkg}/src/CorebaseClient.ts`, (t) => {
    const w = 'CorebaseClient.ts'
    t = mustReplace(t, /^import \{ FunctionsClient \} from '[^']+'\n/m, '', w)
    t = mustReplace(t, /^ +protected functionsUrl: URL\n/m, '', w)
    t = mustReplace(t, /^ +protected functionsFetch\?: Fetch\n/m, '', w)
    t = mustReplace(t, /^ +this\.functionsUrl = new URL\('functions\/v1', baseUrl\)\n/m, '', w)
    t = mustReplace(t, /^ +\/\/ Edge Functions use a dedicated fetch[^\n]*\n +\/\/[^\n]*\n +this\.functionsFetch = fetchWithAuth\(\n[\s\S]*?\n +\)\n/m, '', w)
    t = mustReplace(t, /^ +\/\*\*\n +\* Corebase Functions allows[^\n]*\n +\*\/\n +get functions\(\): FunctionsClient \{\n[\s\S]*?\n  \}\n\n/m, '', w)
    return t
  })
  edit(`${pkg}/src/index.ts`, (t) => mustReplace(
    mustReplace(t, /^export type \{ FunctionInvokeOptions \} from '[^']+'\n/m, '', 'index.ts'),
    /^export \{\n(?:  Function\w+,\n)+\} from '[^']+functions-js'\n/m, '', 'index.ts'))
  edit(`${pkg}/tsdown.config.ts`, (t) => mustReplace(
    mustReplace(t, /^ +'[^']+\/functions-js',\n/m, '', 'tsdown.config.ts'),
    "'src/index.ts', 'src/cors.ts', ", "'src/index.ts', ", 'tsdown.config.ts'))
  for (const f of ['tsconfig.json', 'tsconfig.lib.json']) {
    edit(`${pkg}/${f}`, (t) => mustReplace(t, /\n +\{\n +"path": "\.\.\/functions-js"\n +\},/, '', f))
  }
  edit(`${pkg}/package.json`, (t) => {
    const json = JSON.parse(t)
    const dep = '@supabase/functions-js' // not in NAMES any more, so it kept its upstream name
    if (!json.dependencies?.[dep] || !json.exports?.['./cors']) fail('upstream changed: corebase-js package.json has no functions-js dependency or ./cors export')
    delete json.dependencies[dep]
    delete json.exports['./cors']
    json.scripts = withoutEdgeFunctionScripts(json.scripts)
    return JSON.stringify(json, null, 2) + '\n'
  })
  edit(`${pkg}/test/deno/package.json`, (t) => {
    const json = JSON.parse(t)
    json.scripts = withoutEdgeFunctionScripts(json.scripts)
    return JSON.stringify(json, null, 2) + '\n'
  })
  edit(`${pkg}/test/deno/deno.json`, (t) => mustReplace(
    mustReplace(t, /^ +"[^"]+\/cors": "[^"]+",?\n/m, '', 'deno.json'),
    /^ +"[^"]+\/functions-js": "[^"]+",?\n/m, '', 'deno.json'))
  for (const f of [
    'src/cors.ts', 'test/unit/cors.test.ts', 'test/types/cors.test-d.ts',
    'test/module-resolution-cors.test.mjs', 'test/module-resolution-cors.test.cjs',
    'test/deno/cors-errors.test.ts', 'test/deno/cors-http-methods.test.ts', 'test/deno/cors-validation.test.ts',
    'test/deno/edge-functions-integration.test.ts',
  ]) {
    const file = path.join(root, 'packages', pkg, f)
    if (!fs.existsSync(file)) fail(`upstream changed: no ${f} to remove`)
    fs.rmSync(file)
  }
  // Upstream's tests of the client: the ones about functions go, the one that
  // walks every service keeps the others.
  edit(`${pkg}/test/unit/CorebaseClient.test.ts`, (t) => {
    const w = 'CorebaseClient.test.ts'
    t = mustReplace(t, /^ +\/\/ @ts-ignore\n +expect\(client\.functionsUrl\.toString\(\)\)\.toEqual\('[^']+'\)\n/m, '', w)
    t = mustReplace(t, /^ +\/\/ @ts-ignore\n +expect\(client\.functionsUrl\.toString\(\)\)\.toEqual\(\n[^\n]+\n +\)\n/m, '', w)
    t = dropTest(t, 'should initialize functions client', w)
    t = dropTest(t, 'functions omit Authorization for a new-format key without a session, other services do not', w)
    t = mustReplace(t, /\n +\.mockResolvedValueOnce\(\{\n +ok: true,\n +text: \(\) => Promise\.resolve\('\{\}'\),\n +headers: new Map\(\),\n +\}\) \/\/ functions\n/, '\n', w)
    t = mustReplace(t, /^ +await client\.functions\.invoke\('test-function'\)\n\n( +expect\(mockFetch\)\.toHaveBeenCalledTimes\()3\)/m, '\n$12)', w)
    return t
  })
  for (const f of ['test/module-resolution.test.mjs', 'test/module-resolution.test.cjs']) {
    edit(`${pkg}/${f}`, (t) => mustReplace(t, /^\/\/ Test \d+: Functions client exists\n(?:[^\n]+\n)+\n/m, '', f))
  }
  const left = []
  walk(path.join(root, 'packages'), (file) => {
    if (TEXT.test(file) && /@[a-z-]+\/functions-js|client\.functions\b|FunctionsClient/.test(fs.readFileSync(file, 'utf8'))) left.push(path.relative(root, file))
  })
  if (left.length) fail(`edge functions still named in: ${left.join(', ')}`)
}

// package.json scripts without the ones that run edge function or cors tests,
// and without those files in the ones that stay.
function withoutEdgeFunctionScripts(scripts) {
  const out = {}
  for (const [name, cmd] of Object.entries(scripts ?? {})) {
    if (/edge-functions|cors/.test(name)) continue
    out[name] = cmd
      .replace(/ && (?:tsd|node) [^&]*cors[^&]*(?= &&|$)/g, '')
      .replace(/ --entryPoints src\/cors\.ts/g, '')
    if (/cors|edge-functions/.test(out[name])) fail(`upstream changed: script ${name} still names cors or edge functions`)
  }
  return out
}

// Removes one `test('title', ...)` block, up to the line that closes it at
// the same indent, and the blank line before or after it.
function dropTest(text, title, where) {
  const start = text.indexOf(`test('${title}'`)
  if (start < 0) fail(`upstream changed: no test '${title}' in ${where}`)
  const lineStart = text.lastIndexOf('\n', start) + 1
  const indent = text.slice(lineStart, start)
  const close = text.indexOf(`\n${indent}})\n`, start)
  if (close < 0 || indent.trim()) fail(`upstream changed: cannot find the end of test '${title}' in ${where}`)
  let end = close + indent.length + 4
  let from = lineStart
  if (text[end] === '\n') end += 1
  else if (text[from - 2] === '\n') from -= 1
  return text.slice(0, from) + text.slice(end)
}

function walk(dir, fn) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist') continue
    const p = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(p, fn)
    else fn(p)
  }
}

// X-Client-Info and the realtime version string name the client. Corebase
// clients say they are Corebase's, so the server can tell them apart.
function patchClientInfo() {
  const swaps = [
    ['core/auth-js/src/lib/constants.ts', '`gotrue-js/${version}`', '`corebase-auth-js/${version}`'],
    ['core/postgrest-js/src/constants.ts', '`postgrest-js/${version}`', '`corebase-postgrest-js/${version}`'],
    ['core/storage-js/src/lib/constants.ts', '`storage-js/${version}`', '`corebase-storage-js/${version}`'],
    ['core/realtime-js/src/lib/constants.ts', '`realtime-js/${version}`', '`corebase-realtime-js/${version}`'],
  ]
  for (const [f, from, to] of swaps) edit(f, (t) => mustReplace(t, from, to, f))
  // Upstream's own tests check those strings.
  edit('core/postgrest-js/test/version-and-constants.test.ts', (t) => mustReplace(
    mustReplace(t, '`postgrest-js/${version}`', '`corebase-postgrest-js/${version}`', 'version-and-constants.test.ts'),
    "toBe('0.0.0-automated')", `toBe('${VERSION}')`, 'version-and-constants.test.ts'))
}

// corebaseWording turns the two upstream host patterns into the same one.
function patchHosts() {
  edit('shared/tracing/src/defaults.ts', (t) => mustReplace(t,
    "targets.push('*.corebase.so', '*.corebase.so')", "targets.push('*.corebase.so')", 'tracing defaults.ts'))
}

// Fix of an upstream race (realtime-js 2.119.2). A page subscribes before its
// session has been read: the join leaves with only the API key, the token
// arrives while the join is in flight, and setAuth sends it only to joined
// channels; on the join reply setAuth sees the same token and sends nothing.
// The channel stays anonymous and row level security hides every row. On a
// nearby server the join wins that race every time. Sending the token to a
// joining channel too fixes it: Phoenix holds the push until the join is
// answered. Tested by corebase/realtime-js/*.test.ts and by
// test/compat ("a page that subscribes while its session is still loading").
function patchRealtimeAuthWhileJoining() {
  edit('core/realtime-js/src/RealtimeClient.ts', (t) => mustReplace(t,
    'if (channel.joinedOnce && channel.channelAdapter.isJoined()) {',
    '// Corebase: a joining channel gets the token right after its join (see sdk/js/scripts/sync-upstream.mjs).\n' +
    '        if (channel.joinedOnce && (channel.channelAdapter.isJoined() || channel.channelAdapter.isJoining())) {',
    'RealtimeClient.ts'))
  copyCorebaseTests('realtime-js')
}

// corebaseWording points the messages' upstream links at the Corebase docs;
// the upstream test that looks for the link follows.
function patchTestsForCorebaseLinks() {
  edit('core/auth-js/test/GoTrueClient.lockWarning.test.ts', (t) => mustReplace(t,
    "toContain('migrations/lockless-coordination.md')", "toContain('https://corebase.so/docs')", 'GoTrueClient.lockWarning.test.ts'))
  // A fixed token in a test was issued with this claim; its decoded form keeps it.
  edit('core/auth-js/test/helpers.test.ts', (t) => mustReplace(t,
    '"iss": "https://projectref.corebase.so"', '"iss": "https://projectref.supabase.co"', 'helpers.test.ts'))
}

// Corebase's own tests for its patches live in sdk/js/corebase/<package>/ and
// run with the package's upstream tests.
function copyCorebaseTests(pkg) {
  const src = path.join(root, 'corebase', pkg)
  for (const f of fs.readdirSync(src)) {
    fs.copyFileSync(path.join(src, f), path.join(root, 'packages', 'core', pkg, 'test', `corebase.${f.replace(/^[A-Za-z]+\./, '')}`))
  }
}

// @supabase/phoenix ships built files; it is republished as is under the new name.
function copyPhoenix() {
  const dst = path.join(root, 'packages', 'phoenix')
  fs.rmSync(dst, { recursive: true, force: true })
  for (const rel of ['LICENSE.md', 'priv/static', 'assets/js/phoenix']) {
    fs.cpSync(path.join(phoenixDir, rel), path.join(dst, rel), { recursive: true })
  }
  for (const f of ['favicon.ico', 'phoenix-orange.png', 'phoenix.png']) fs.rmSync(path.join(dst, 'priv/static', f), { force: true })
  const up = JSON.parse(fs.readFileSync(path.join(phoenixDir, 'package.json'), 'utf8'))
  if (up.version !== upstream.phoenix) fail(`phoenix package is ${up.version}, UPSTREAM says ${upstream.phoenix}`)
  const out = {
    name: `${SCOPE}/phoenix`,
    version: VERSION,
    description: `Phoenix channels client used by ${SCOPE}/realtime-js.`,
    keywords: ['corebase', 'phoenix', 'websocket'],
    homepage: 'https://corebase.so',
    license: 'MIT',
    author: up.author,
    publishConfig: { access: 'public' },
    ...pick(up, ['module', 'main', 'types', 'unpkg', 'jsdelivr', 'exports']),
    files: ['README.md', 'LICENSE.md', 'package.json', 'priv/static/*', 'priv/static/types/*', 'assets/js/phoenix/*'],
  }
  fs.writeFileSync(path.join(dst, 'package.json'), JSON.stringify(out, null, 2) + '\n')
  fs.writeFileSync(path.join(dst, 'README.md'), [
    `# ${SCOPE}/phoenix`,
    '',
    `The Phoenix channels client that \`${SCOPE}/realtime-js\` speaks to Corebase`,
    'Realtime with. It comes with the Corebase SDK; you do not need to install',
    'it yourself.',
    '',
    'MIT, copyright notice in `LICENSE.md`.',
    '',
  ].join('\n'))
}

function edit(rel, fn) {
  const file = path.join(root, 'packages', rel)
  fs.writeFileSync(file, fn(fs.readFileSync(file, 'utf8')))
}

function mustReplace(text, from, to, where) {
  const next = text.replace(from, to)
  if (next === text) fail(`upstream changed: could not find ${from} in ${where}`)
  return next
}

function pick(obj, keys) {
  return Object.fromEntries(keys.filter((k) => obj[k] !== undefined).map((k) => [k, obj[k]]))
}

function dropUndefined(obj) {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined))
}

function fail(msg) {
  throw new Error(msg)
}
