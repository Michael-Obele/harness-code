#!/usr/bin/env bash
# Build the Linux x64 .deb locally, mirroring .github/workflows/vs-code-harness-linux-deb.yml.
# Usage: ./scripts/build-linux-deb.sh [--guard-only] [--skip-install]
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

if [[ -n "${NODE_BIN_DIR:-}" ]]; then
  export PATH="$NODE_BIN_DIR:$PATH"
fi

# Local quirk: use the helper node-gyp when it is not on PATH and no override is set.
if ! command -v node-gyp >/dev/null 2>&1 && [[ -x /tmp/opencode/bin/node-gyp ]]; then
  export PATH="/tmp/opencode/bin:$PATH"
fi
if [[ -z "${npm_config_node_gyp:-}" ]]; then
  for candidate in "$HOME/.cache/node/corepack/v1/pnpm/12.26.0/dist/node_modules/node-gyp/bin/node-gyp.js" /tmp/opencode/node-gyp/bin/node-gyp.js; do
    if [[ -f "$candidate" ]]; then
      export npm_config_node_gyp="$candidate"
      break
    fi
  done
fi

SKIP_INSTALL=0
GUARD_ONLY=0
for arg in "$@"; do
  case "$arg" in
    --skip-install) SKIP_INSTALL=1 ;;
    --guard-only) GUARD_ONLY=1 ;;
    *)
      echo "Unknown argument: $arg" >&2
      exit 2
      ;;
  esac
done

node build/harness/check-local-harness.mjs

if [[ "$GUARD_ONLY" -eq 1 ]]; then
  exit 0
fi

if [[ "$SKIP_INSTALL" -eq 0 ]]; then
  pnpm install --frozen-lockfile
fi

pnpm run gulp vscode-linux-x64
if [[ ! -x ../VSCode-linux-x64/bin/$(node -p "require('./product.json').tunnelApplicationName") ]]; then
  echo "Building CLI tunnel binary..."
  (cd cli && cargo build --release)
  tunnel_name="$(node -p "require('./product.json').tunnelApplicationName")"
  mkdir -p ../VSCode-linux-x64/bin
  cp cli/target/release/code "../VSCode-linux-x64/bin/$tunnel_name"
  chmod +x "../VSCode-linux-x64/bin/$tunnel_name"
fi
pnpm run gulp vscode-linux-x64-prepare-deb
pnpm run gulp vscode-linux-x64-build-deb

DEB_DIR=".build/linux/deb/amd64"
mapfile -t DEBS < <(find "$DEB_DIR" -type f -name '*.deb' | sort)
if [[ "${#DEBS[@]}" -eq 0 ]]; then
  echo "No .deb found under $DEB_DIR" >&2
  exit 1
fi

echo "Built .deb file(s):"
printf '%s\n' "${DEBS[@]}"

echo "Checksums:"
while IFS= read -r dir; do
  (
    cd "$dir"
    : > SHA256SUMS
    for f in *.deb; do
      [ -f "$f" ] || continue
      sha256sum "$f" >> SHA256SUMS
    done
    cat SHA256SUMS
  )
done < <(printf '%s\n' "${DEBS[@]}" | xargs -n1 dirname | sort -u)
