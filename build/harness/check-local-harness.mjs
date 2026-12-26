#!/usr/bin/env node
// Guard against upstream removing the Local harness from this fork.
// Run from the repo root: node build/harness/check-local-harness.mjs [--root <dir>]

import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const defaultRoot = path.resolve(here, '..', '..');

function parseArgs(argv) {
	let root = defaultRoot;
	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i];
		if (arg === '--root') {
			const value = argv[++i];
			if (!value) {
				console.log('local harness guard: --root requires a directory');
				process.exit(2);
			}
			root = path.resolve(value);
		} else if (arg.startsWith('--root=')) {
			root = path.resolve(arg.slice('--root='.length));
		} else {
			console.log(`local harness guard: unknown argument: ${arg}`);
			process.exit(2);
		}
	}
	return root;
}

function readText(root, relPath) {
	const full = path.join(root, relPath);
	if (!fs.existsSync(full) || !fs.statSync(full).isFile()) {
		return null;
	}
	return fs.readFileSync(full, 'utf8');
}

function isDir(root, relPath) {
	const full = path.join(root, relPath);
	try {
		return fs.statSync(full).isDirectory();
	} catch {
		return false;
	}
}

function copilotDeclaresLocalSessionTypes(root) {
	const text = readText(root, 'extensions/copilot/package.json');
	if (text === null) {
		return false;
	}
	try {
		const pkg = JSON.parse(text);
		const contributions = pkg.contributes ?? {};
		const sections = [contributions.chatPromptFiles, contributions.chatSkills];
		return sections.every(
			entries =>
				Array.isArray(entries) &&
				entries.some(entry => Array.isArray(entry.sessionTypes) && entry.sessionTypes.includes('local'))
		);
	} catch {
		return false;
	}
}

const root = parseArgs(process.argv.slice(2));

const markers = [
	{
		name: "src/vs/workbench/contrib/chat/common/constants.ts contains EditorLocalAgentEnabled = 'chat.editor.localAgent.enabled'",
		check: () => {
			const text = readText(root, 'src/vs/workbench/contrib/chat/common/constants.ts');
			return text !== null && text.includes("EditorLocalAgentEnabled = 'chat.editor.localAgent.enabled'");
		},
	},
	{
		name: 'src/vs/workbench/contrib/chat/common/constants.ts contains isEditorLocalAgentEnabled',
		check: () => {
			const text = readText(root, 'src/vs/workbench/contrib/chat/common/constants.ts');
			return text !== null && text.includes('isEditorLocalAgentEnabled');
		},
	},
	{
		name: 'src/vs/workbench/contrib/chat/browser/agentSessions/localAgentSessionsController.ts exists',
		check: () => readText(root, 'src/vs/workbench/contrib/chat/browser/agentSessions/localAgentSessionsController.ts') !== null,
	},
	{
		name: 'src/vs/workbench/contrib/chat/browser/aiCustomization/localCustomizationHarness.ts exists',
		check: () => readText(root, 'src/vs/workbench/contrib/chat/browser/aiCustomization/localCustomizationHarness.ts') !== null,
	},
	{
		name: 'src/vs/workbench/contrib/chat/common/localChatAvailability.ts exists',
		check: () => readText(root, 'src/vs/workbench/contrib/chat/common/localChatAvailability.ts') !== null,
	},
	{
		name: 'extensions/copilot/package.json chatPromptFiles/chatSkills declare "sessionTypes" with "local"',
		check: () => copilotDeclaresLocalSessionTypes(root),
	},
	{
		name: 'extensions/copilot/src directory exists',
		check: () => isDir(root, 'extensions/copilot/src'),
	},
];

const missing = markers.filter(marker => !marker.check()).map(marker => marker.name);
if (missing.length > 0) {
	console.log('local harness guard: FAILED — missing markers:');
	for (const name of missing) {
		console.log(`  - ${name}`);
	}
	process.exit(1);
}

console.log('local harness guard: OK');
