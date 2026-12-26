import fs from 'fs';
import path from 'path';

// Stamps the harness counter into package.json for CI release builds.
// Tag form: v<upstreamVersion>-harness.<N> (for example v1.151.0-harness.2)
// becomes package version <upstreamVersion>-harness.<N>. Any other tag leaves
// package.json at the upstream version, which only changes on upstream merges.

const root = path.join(import.meta.dirname, '..', '..');
const packageJsonPath = path.join(root, 'package.json');
const raw = fs.readFileSync(packageJsonPath, 'utf8');
const upstream = JSON.parse(raw).version;

const tag = (process.argv[2] || process.env.GITHUB_REF_NAME || '').trim();
const prefix = `v${upstream}-harness.`;

if (!tag.startsWith(prefix)) {
	console.log(`Tag "${tag}" is not a harness tag for upstream ${upstream}; keeping version ${upstream}`);
	process.exit(0);
}

const counter = tag.slice(prefix.length);
if (!/^\d+$/.test(counter)) {
	console.log(`Tag "${tag}" has a non-numeric harness counter; keeping version ${upstream}`);
	process.exit(0);
}

const harnessVersion = `${upstream}-harness.${counter}`;
const stamped = raw.replace(/"version"\s*:\s*"[^"]*"/, `"version": "${harnessVersion}"`);
if (stamped === raw) {
	console.error('Failed to stamp harness version into package.json');
	process.exit(1);
}

fs.writeFileSync(packageJsonPath, stamped);
console.log(`Stamped package.json version: ${harnessVersion} (from tag ${tag})`);
