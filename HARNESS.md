# VS Code Harness fork notes

Public fork of `microsoft/vscode` (tag `1.151.0`, commit `b0a88f1a`) kept to preserve the Local harness past February 2027 and add multiple skills anywhere in a chat message. GitHub: `Michael-Obele/harness-code`, branch `harness/main`.

## Identity

- Display name: **VS Code Harness** (`nameShort` / `nameLong`)
- `applicationName`: `vs-code-harness` (installs alongside stock VS Code; data dir `.vscode-harness`, desktop entry `com.vscodeharness.VSCodeHarness.desktop`, protocol `vs-code-harness`)
- Deb package: `vs-code-harness_<version>_amd64.deb`
- Release builds are unsigned CI artifacts attached to GitHub Releases (source is MIT; shipped Copilot extension is under the GitHub EULA).


## Model picker height

Setting `chat.modelPicker.height` (number, pixels, default `360`, min `0`, max `1200`) controls the chat model picker list height for both the Copilot and Local harnesses. `0` restores content/sizing-tab based height. Files: `src/vs/workbench/contrib/chat/common/constants.ts`, `src/vs/workbench/contrib/chat/browser/chat.shared.contribution.ts`, `src/vs/workbench/contrib/chat/browser/widget/input/modelPicker/modelPickerTabbedWidget.ts`, `src/vs/platform/actionWidget/browser/tabbedActionListWidget.ts`.

## Guard

`node build/harness/check-local-harness.mjs` fails when the Local harness markers disappear from core or `extensions/copilot`, or when the Microsoft policy / forced Copilot identity prompt files reappear (run before every build and in CI).

## Prompt scrubbing and token cost

Removed `extensions/copilot/src/extension/prompts/node/base/safetyRules.tsx` and `copilotIdentity.tsx`, their registry resolvers and JSX call sites, forced `"GitHub Copilot"` name/model claims, and inline Microsoft content-policy text (including xtab system messages). This removes always-on, user-limiting boilerplate from every prompt, the same on-demand/low-overhead principle OpenCode uses for injected context. Token counts measured with `gpt-4o` (o200k_base) on rendered prompt snapshots: agent default `simple_case` 1440 → 1342 (−98), GPT-5 `simple_case` 4691 → 4621 (−70), `TitlePrompt` 282 → 228 (−54); across all 136 changed `.snap` files 592,287 → 577,013 (−15,274, 2.58%). Existing `@vscode/prompt-tsx` priority pruning, `<cacheBreakpoint>` placement, and frozen customizations index remain intact. Verify with `git grep -i 'safetyRules\|copilotIdentity\|Follow Microsoft content policies\|When asked for your name' -- extensions/copilot` and the Vitest prompt snapshot suites.

## Multi-skill change

Skills and prompt-file slash commands can be inserted anywhere in a message and used multiple times in one message. Built-in slash commands and agent subcommands remain leading-only. Changed files:

- `src/vs/workbench/contrib/chat/common/requestParser/chatRequestParser.ts`
- `src/vs/workbench/contrib/chat/browser/widget/input/editor/chatInputCompletions.ts`
- `src/vs/workbench/contrib/chat/browser/widget/input/editor/chatInputEditorContrib.ts`
- `src/vs/workbench/contrib/chat/browser/widget/chatWidget.ts`
- tests/snapshots under `src/vs/workbench/contrib/chat/test/common/requestParser/`

## Build (Linux x64 .deb only for now)

Toolchain pinned by the repo: Node `24.22.3`. pnpm `12.26.0`.

On a normal CI-like host (apt available): `sudo apt-get install -y libxkbfile-dev libkrb5-dev krb5-multidev comerr-dev` then `pnpm install --frozen-lockfile` and run the gulp tasks below.

On this host (no sudo), native modules were built with extracted headers:

```sh
export PATH="/tmp/opencode/bin:/tmp/opencode/node-v24.22.3/bin:$HOME/.local/share/vite-plus/bin:$PATH"
export npm_config_node_gyp="$HOME/.cache/node/corepack/v1/pnpm/12.26.0/dist/node_modules/node-gyp/bin/node-gyp.js"
export PKG_CONFIG_PATH="/tmp/opencode/xkb/sysroot/usr/lib/x86_64-linux-gnu/pkgconfig"
export CPATH="/tmp/opencode/krb5/sysroot/usr/include:/tmp/opencode/xkb/sysroot/usr/include"
export LIBRARY_PATH="/tmp/opencode/krb5/sysroot/usr/lib/x86_64-linux-gnu:/tmp/opencode/xkb/sysroot/usr/lib/x86_64-linux-gnu"
./scripts/build-linux-deb.sh --skip-install
```

`scripts/build-linux-deb.sh` runs, in order: guard, `pnpm run gulp vscode-linux-x64`, `cargo build --release` in `cli/` + copy to `../VSCode-linux-x64/bin/vs-code-harness-tunnel`, `pnpm run gulp vscode-linux-x64-prepare-deb`, `pnpm run gulp vscode-linux-x64-build-deb`. Output: `.build/linux/deb/amd64/deb/vs-code-harness_<version>_amd64.deb` + `SHA256SUMS`.

CI: `.github/workflows/vs-code-harness-linux-deb.yml` (artifact only, no publish).

Releases: `.github/workflows/release.yml` builds unsigned artifacts for win32 x64/arm64, darwin x64/arm64 and linux x64/arm64 (linux armhf excluded: no native runner) and publishes them to the GitHub Release for a `v*` tag. Trigger by pushing a tag such as `v1.151.0-harness.1`, or dispatch manually with a tag input.

Versioning: `package.json` always carries the upstream VS Code version and only changes on upstream merges. After every push to `harness/main`, `.github/workflows/harness-version-bump.yml` creates the next `v<upstream>-harness.<N>` tag and dispatches the release workflow; `build/harness/stamp-harness-version.mjs` stamps `<upstream>-harness.<N>` into `package.json` inside CI builds only (never committed), so asset names and the in-app version carry the counter.

Notes: `kerberos@2.1.1: false` in `pnpm-workspace.yaml` allowBuilds (module unused); `build/linux/debian/dep-lists.ts` amd64 reference deps updated because the locally built Rust CLI links `libssl3t64`, `zlib1g`, `libstdc++6`.

## Tests

```sh
pnpm run compile
xvfb-run -a ./scripts/test.sh --run src/vs/workbench/contrib/chat/test/common/requestParser/chatRequestParser.test.ts
```

Parser suite: 50 passing; related completions/editor suites: 113 passing.

## Upstream merges (automated)

`.github/workflows/upstream-watch.yml` runs daily (cron `17 6 * * *`) and on manual dispatch. It takes the newest `microsoft/vscode` stable tag (`X.Y.Z`, no prereleases); when newer than `package.json`, it merges the tag into `harness/main` in CI:

1. Conflicts limited to binary icons (`resources/**`) or media SVGs resolve to ours; any other conflict aborts the merge, opens an issue naming the conflicted files, and fails the run. Nothing is force-pushed.
2. A clean merge must pass `node build/harness/check-local-harness.mjs` (Local harness + multi-skill + model-picker-height + product identity markers) and the chat parser / action-widget unit tests before pushing.
3. On success it pushes `harness/main`, mirrors the upstream tag to the fork, and dispatches `harness-version-bump.yml`, which tags `v<new-version>-harness.1` and starts that release. `dry_run` dispatch stops after merge + guard.

Manual fallback: fetch the upstream tag, merge it into `harness/main`, resolve keeping harness features, run guard + compile + parser tests, then push (the version bump follows automatically).

### Clash surface (keep this small)

Harness-owned files (new, never conflict): `.github/workflows/{release,harness-version-bump,upstream-watch,vs-code-harness-linux-deb}.yml`, `build/harness/*`, `scripts/build-linux-deb.sh`, `HARNESS.md`.

Upstream files with harness edits (the whole clash surface): chat multi-skill in `chatRequestParser.ts`, `chatWidget.ts`, `chatInputEditorContrib.ts`, `chatInputCompletions.ts` plus their tests/snapshots; model-picker height in `constants.ts`, `chat.shared.contribution.ts`, `modelPickerTabbedWidget.ts`, `tabbedActionListWidget.ts` plus its test, and separator `className` rendering in `actionList.ts` (for the pinned-group demarcation header); identity in `product.json`; `build/linux/debian/dep-lists.ts` + `build/linux/rpm/dep-lists.ts` (Rust CLI built on Ubuntu 24.04 links newer glibc/OpenSSL/libstdc++ symbols than upstream's sysroot CLI; lists updated to the measured generator output), `build/linux/debian/calculate-deps.ts` (pins Bookworm libdpkg-perl 1.21.23 modules via PERL5LIB; Chromium's dpkg-shlibdeps script crashes on host dpkg 1.22+ SymbolFile API) and one line in `build/gulpfile.vscode.linux.ts` (RPM `Version:` cannot contain `-`); `pnpm-workspace.yaml` (kerberos build off); logo binaries under `resources/` and `src/vs/**/media/*.svg`.

Upstream `extensions/copilot` prompt files also carry the prompt scrub (see above); on upstream merges, keep our deletions of policy/identity prompt text and re-run the prompt snapshot suites.

New harness logic goes in new files behind the smallest possible call-site change. The guard fails when any harness marker disappears, so a textually clean merge that drops a feature fails loudly instead of shipping featureless.
