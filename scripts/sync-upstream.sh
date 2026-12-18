#!/usr/bin/env bash
# Fetches the upstream Supabase JS sources at the versions in UPSTREAM and
# rebuilds packages/ from them (see sync-upstream.mjs).
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
root="$(dirname "$here")"
get() { sed -nE "s/^$1[[:space:]]*=[[:space:]]*([^[:space:]]+).*/\1/p" "$root/UPSTREAM"; }

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

git -c advice.detachedHead=false clone -q --depth 1 --branch "v$(get supabase-js)" https://github.com/supabase/supabase-js.git "$work/supabase-js"
git -c advice.detachedHead=false clone -q --depth 1 --branch "v$(get ssr)" https://github.com/supabase/ssr.git "$work/ssr"
(cd "$work" && npm pack --silent "@supabase/phoenix@$(get phoenix)" >/dev/null && mkdir phoenix && tar xzf supabase-phoenix-*.tgz -C phoenix)

node "$here/sync-upstream.mjs" "$work/supabase-js" "$work/ssr" "$work/phoenix/package"
