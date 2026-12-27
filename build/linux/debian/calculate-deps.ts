/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { spawnSync } from 'child_process';
import { createHash } from 'crypto';
import { constants, mkdtempSync, readFileSync, statSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { downloadChromiumFile } from '../../lib/chromiumSource.ts';
import { additionalDeps } from './dep-lists.ts';
import type { DebianArchString } from './types.ts';

export function generatePackageDeps(files: string[], arch: DebianArchString, chromiumSysroot: string, vscodeSysroot: string): Set<string>[] {
	const dependencies: Set<string>[] = files.map(file => calculatePackageDeps(file, arch, chromiumSysroot, vscodeSysroot));
	const additionalDepsSet = new Set(additionalDeps);
	dependencies.push(additionalDepsSet);
	return dependencies;
}

let dpkgShlibdepsScript: string | undefined;

// Get the Chromium dpkg-shlibdeps file once per process.
function getDpkgShlibdepsScript(): string {
	if (!dpkgShlibdepsScript) {
		const location = path.join(mkdtempSync(path.join(tmpdir(), 'dpkg-shlibdeps-')), 'dpkg-shlibdeps.pl');
		downloadChromiumFile('third_party/dpkg-shlibdeps/dpkg-shlibdeps.pl', location);
		dpkgShlibdepsScript = location;
	}
	return dpkgShlibdepsScript;
}

let dpkgPerlLib: string | undefined;

// The Chromium dpkg-shlibdeps script is written against the libdpkg-perl API of
// its era and crashes on newer hosts ("Can't use an undefined value as a HASH
// reference" in Dpkg::Shlibs::SymbolFile on dpkg 1.22+, see
// https://issues.chromium.org/issues/483655379). Pin the matching Perl modules
// (Bookworm's libdpkg-perl 1.21.23) so the calculation no longer depends on the
// host's dpkg version, mirroring how the sysroots pin the rest of the toolchain.
const DPKG_PERL_DEB_URL = 'https://deb.debian.org/debian/pool/main/d/dpkg/libdpkg-perl_1.21.23_all.deb';
const DPKG_PERL_DEB_SHA256 = '3f817fd9266ce2638c64b5df77da11f98f5df4f3301e1c04140be16790f72112';

function getDpkgPerlLib(): string {
	if (!dpkgPerlLib) {
		const dir = mkdtempSync(path.join(tmpdir(), 'dpkg-perl-'));
		const debPath = path.join(dir, 'libdpkg-perl.deb');
		const download = spawnSync('curl', ['-fSL', '--retry', '3', DPKG_PERL_DEB_URL, '-o', debPath], { encoding: 'utf8' });
		if (download.status !== 0) {
			throw new Error(`Failed to download ${DPKG_PERL_DEB_URL}: ${download.stderr}`);
		}
		const sha256 = createHash('sha256').update(readFileSync(debPath)).digest('hex');
		if (sha256 !== DPKG_PERL_DEB_SHA256) {
			throw new Error(`Checksum mismatch for ${DPKG_PERL_DEB_URL}. Expected ${DPKG_PERL_DEB_SHA256}, actual ${sha256}`);
		}
		const ar = spawnSync('ar', ['x', debPath], { cwd: dir, encoding: 'utf8' });
		if (ar.status !== 0) {
			throw new Error(`Failed to extract ${debPath} with ar: ${ar.stderr}`);
		}
		const tar = spawnSync('tar', ['-xf', path.join(dir, 'data.tar.xz'), '-C', dir], { encoding: 'utf8' });
		if (tar.status !== 0) {
			throw new Error(`Failed to extract data.tar.xz from ${debPath}: ${tar.stderr}`);
		}
		dpkgPerlLib = path.join(dir, 'usr', 'share', 'perl5');
	}
	return dpkgPerlLib;
}

// Based on https://source.chromium.org/chromium/chromium/src/+/main:chrome/installer/linux/debian/calculate_package_deps.py.
function calculatePackageDeps(binaryPath: string, arch: DebianArchString, chromiumSysroot: string, vscodeSysroot: string): Set<string> {
	try {
		if (!(statSync(binaryPath).mode & constants.S_IXUSR)) {
			throw new Error(`Binary ${binaryPath} needs to have an executable bit set.`);
		}
	} catch (e) {
		// The package might not exist. Don't re-throw the error here.
		console.error('Tried to stat ' + binaryPath + ' but failed.');
	}

	const dpkgShlibdepsScriptLocation = getDpkgShlibdepsScript();
	const cmd = [dpkgShlibdepsScriptLocation, '--ignore-weak-undefined', '--ignore-missing-info'];
	switch (arch) {
		case 'amd64':
			cmd.push(`-l${chromiumSysroot}/usr/lib/x86_64-linux-gnu`,
				`-l${chromiumSysroot}/lib/x86_64-linux-gnu`,
				`-l${vscodeSysroot}/usr/lib/x86_64-linux-gnu`,
				`-l${vscodeSysroot}/lib/x86_64-linux-gnu`);
			break;
		case 'armhf':
			cmd.push(`-l${chromiumSysroot}/usr/lib/arm-linux-gnueabihf`,
				`-l${chromiumSysroot}/lib/arm-linux-gnueabihf`,
				`-l${vscodeSysroot}/usr/lib/arm-linux-gnueabihf`,
				`-l${vscodeSysroot}/lib/arm-linux-gnueabihf`);
			break;
		case 'arm64':
			cmd.push(`-l${chromiumSysroot}/usr/lib/aarch64-linux-gnu`,
				`-l${chromiumSysroot}/lib/aarch64-linux-gnu`,
				`-l${vscodeSysroot}/usr/lib/aarch64-linux-gnu`,
				`-l${vscodeSysroot}/lib/aarch64-linux-gnu`);
			break;
	}
	cmd.push(`-l${chromiumSysroot}/usr/lib`);
	cmd.push(`-l${path.dirname(path.resolve(binaryPath))}`);
	cmd.push(`-L${vscodeSysroot}/debian/libxkbfile1/DEBIAN/shlibs`);
	cmd.push('-O', '-e', path.resolve(binaryPath));

	const perlLib = getDpkgPerlLib();
	const dpkgShlibdepsResult = spawnSync('perl', cmd, {
		cwd: chromiumSysroot,
		env: { ...process.env, PERL5LIB: perlLib + (process.env.PERL5LIB ? `:${process.env.PERL5LIB}` : '') },
	});
	if (dpkgShlibdepsResult.status !== 0) {
		throw new Error(`dpkg-shlibdeps failed with exit code ${dpkgShlibdepsResult.status}. stderr:\n${dpkgShlibdepsResult.stderr} `);
	}

	const shlibsDependsPrefix = 'shlibs:Depends=';
	const requiresList = dpkgShlibdepsResult.stdout.toString('utf-8').trimEnd().split('\n');
	let depsStr = '';
	for (const line of requiresList) {
		if (line.startsWith(shlibsDependsPrefix)) {
			depsStr = line.substring(shlibsDependsPrefix.length);
		}
	}
	// Refs https://chromium-review.googlesource.com/c/chromium/src/+/3572926
	// Chromium depends on libgcc_s, is from the package libgcc1.  However, in
	// Bullseye, the package was renamed to libgcc-s1.  To avoid adding a dep
	// on the newer package, this hack skips the dep.  This is safe because
	// libgcc-s1 is a dependency of libc6.  This hack can be removed once
	// support for Debian Buster and Ubuntu Bionic are dropped.
	//
	// Remove kerberos native module related dependencies as the versions
	// computed from sysroot will not satisfy the minimum supported distros
	// Refs https://github.com/microsoft/vscode/issues/188881.
	// TODO(deepak1556): remove this workaround in favor of computing the
	// versions from build container for native modules.
	const filteredDeps = depsStr.split(', ').filter(dependency => {
		return !dependency.startsWith('libgcc-s1');
	}).sort();
	const requires = new Set(filteredDeps);
	return requires;
}
