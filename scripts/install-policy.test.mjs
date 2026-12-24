import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const exec = promisify(execFile);
const manifest = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));

async function lockfile() {
	// Parse with Bun's own JSONC reader on both test hosts.
	const path = fileURLToPath(new URL("../bun.lock", import.meta.url));
	const { stdout } = await exec(
		"bun",
		[
			"-e",
			"console.log(JSON.stringify(Bun.JSONC.parse(await Bun.file(process.argv[1]).text())))",
			path,
		],
		{ windowsHide: true },
	);
	return JSON.parse(stdout);
}

async function lockedPackages() {
	return (await lockfile()).packages;
}

test("the lock keeps Linux binary filters and install-script metadata", async () => {
	// An older updater can keep the format number while stripping these fields.
	const packages = await lockedPackages();
	for (const [name, entry] of Object.entries(packages)) {
		if (!name.includes("-linux") || !name.includes("musl")) continue;
		const base = name.replace("-linuxmusl-", "-linux-").replace(/-musl$/, "");
		const other = packages[base] ? base : `${base}-gnu`;
		if (other === name || !packages[other]) continue;
		assert.equal(entry[2].libc, "musl", name);
		assert.equal(packages[other][2].libc, "glibc", other);
	}
	// Two esbuild and two workerd versions are locked. sharp is trusted as pnpm allowed it, but its
	// locked version ships prebuilt binaries and has no install script.
	const withScripts = [
		...new Set(
			Object.values(packages)
				.filter((entry) => entry[2]?.hasInstallScript)
				.map((entry) => entry[0].slice(0, entry[0].lastIndexOf("@"))),
		),
	].sort();
	assert.deepEqual(withScripts, ["esbuild", "fsevents", "workerd"]);
});

async function fixture() {
	const dir = await mkdtemp(join(tmpdir(), "id-install-"));
	await copyFile(new URL("../bunfig.toml", import.meta.url), join(dir, "bunfig.toml"));
	return dir;
}

function install(cwd, registry, args = []) {
	return exec("bun", ["install", "--no-cache", "--registry", registry, ...args], {
		cwd,
		timeout: 10000,
		windowsHide: true,
		env: { ...process.env, BUN_INSTALL_CACHE_DIR: join(cwd, "cache") },
	});
}

test("fresh resolutions accept a mature version and reject one younger than 14 days", async () => {
	const name = "id-age-fixture";
	const server = createServer((request, response) => {
		if (request.url !== `/${name}`) return response.writeHead(404).end();
		const versions = {};
		const time = {};
		for (const [version, days] of [
			["1.0.0", 15],
			["1.0.1", 13],
		]) {
			versions[version] = {
				name,
				version,
				dist: { tarball: `${registry}/${name}-${version}.tgz` },
			};
			time[version] = new Date(Date.now() - days * 86400000).toISOString();
		}
		response.writeHead(200, { "content-type": "application/json" });
		response.end(JSON.stringify({ name, versions, time, "dist-tags": { latest: "1.0.1" } }));
	});
	server.listen(0, "127.0.0.1");
	await once(server, "listening");
	const registry = `http://127.0.0.1:${server.address().port}`;
	try {
		for (const version of ["1.0.0", "1.0.1"]) {
			const dir = await fixture();
			try {
				const pkg = { name: "fixture", dependencies: { [name]: version } };
				await writeFile(join(dir, "package.json"), JSON.stringify(pkg));
				const result = install(dir, registry, ["--lockfile-only", "--ignore-scripts"]);
				if (version === "1.0.0") await result;
				else
					await assert.rejects(result, (error) =>
						error.stderr.includes("minimum-release-age: 1209600"),
					);
			} finally {
				await rm(dir, { recursive: true, force: true });
			}
		}
	} finally {
		server.close();
	}
});

test("only esbuild, sharp and workerd run their install scripts", async () => {
	const { trustedDependencies } = manifest;
	assert.equal(manifest.packageManager, "bun@1.5.0");
	assert.deepEqual(trustedDependencies, ["esbuild", "sharp", "workerd"]);
	const dir = await fixture();
	try {
		// All four are local dummy packages; core-js stands for any package not on the list.
		const dependencies = {};
		for (const name of [...trustedDependencies, "core-js"]) {
			const folder = join(dir, "fixtures", name);
			await mkdir(folder, { recursive: true });
			const pkg = { name, version: "0.0.0", scripts: { postinstall: "node marker.cjs" } };
			await writeFile(join(folder, "package.json"), JSON.stringify(pkg));
			await writeFile(
				join(folder, "marker.cjs"),
				"require('node:fs').writeFileSync('executed','yes')",
			);
			dependencies[name] = `file:./fixtures/${name}`;
		}
		await writeFile(
			join(dir, "package.json"),
			JSON.stringify({ name: "fixture", dependencies, trustedDependencies }),
		);
		await install(dir, "http://127.0.0.1:1");
		const marker = (name) => readFile(join(dir, "node_modules", name, "executed"), "utf8");
		for (const name of trustedDependencies) assert.equal(await marker(name), "yes");
		await readFile(join(dir, "node_modules", "core-js", "package.json"));
		await assert.rejects(marker("core-js"), { code: "ENOENT" });
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});

test("the patch to the OAuth provider is for the version the lock holds", async () => {
	// pnpm stopped an install whose patch named another version than the one it installed. Bun only
	// warns ("no longer applies") and goes on, so an upgrade that forgets the patch must fail here:
	// the provider's checks rely on it (docs/architecture.md, "A patched dependency").
	const entries = Object.entries(manifest.patchedDependencies);
	assert.equal(entries.length, 1);
	const [key, file] = entries[0];
	const name = "@better-auth/oauth-provider";
	assert.ok(key.startsWith(`${name}@`), key);
	assert.equal(file, `patches/${key.replace("/", "__")}.patch`);
	await readFile(new URL(`../${file}`, import.meta.url));
	const lock = await lockfile();
	assert.deepEqual(lock.patchedDependencies, manifest.patchedDependencies);
	const locked = Object.values(lock.packages)
		.map((entry) => entry[0])
		.filter((id) => id.startsWith(`${name}@`));
	assert.deepEqual(locked, [key]);
});
