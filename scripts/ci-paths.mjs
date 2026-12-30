// Decides which CI jobs a pull request can affect. The rules are deliberately asymmetric:
// a path is skipped only when the job never reads it; every unknown path runs everything.
import { fileURLToPath } from "node:url";

const CI_CONTROLS = new Set([".github/workflows/ci.yml", "scripts/ci-paths.mjs"]);

/**
 * Folders whose files unit tests compare with the code: the recovery statement in
 * docs/self-hosting.md and the policy in .github/dependabot.yml. Whole folders, so a test that
 * starts to read another of their files is covered too.
 */
function testsRead(name) {
	return /(^|\/)docs?\//.test(name) || name.startsWith(".github/");
}

/** Files neither the check nor the browser job reads. */
function affectsNeitherJob(path) {
	const name = path.toLowerCase();
	if (CI_CONTROLS.has(name)) return false;
	if (testsRead(name)) return false;
	if (/\.(md|mdx)$/.test(name)) return true;
	if (name.startsWith(".vscode/") || name.startsWith(".githooks/") || name.startsWith(".devin/"))
		return true;
	// The Conformance workflow has its own path filter and runs this suite when it changes.
	if (name.startsWith("apps/web/conformance/")) return true;
	return [".editorconfig", ".gitattributes", ".gitignore", ".gitleaks.toml", "license"].includes(
		name,
	);
}

/** Files the repository checks read but the browser build and its Playwright tests do not. */
function affectsCheckOnly(path) {
	const name = path.toLowerCase();
	if (CI_CONTROLS.has(name)) return false;
	return (
		testsRead(name) ||
		name === ".env.schema" ||
		name === ".dev.vars.example" ||
		name.startsWith("scripts/") ||
		name.startsWith("apps/web/scripts/") ||
		name.startsWith("apps/web/test/") ||
		/^packages\/[^/]+\/test\//.test(name) ||
		(!name.startsWith("apps/web/e2e/") && /\.(test|spec)\.[cm]?[jt]sx?$/.test(name))
	);
}

/** Which jobs must run for a complete list of changed paths. */
export function jobsFor(paths) {
	const changed = [...new Set(paths.map((path) => path.toLowerCase()))];
	if (!changed.length) return { code: true, e2e: true, complete: false };
	const effects = changed.map((path) => ({
		path,
		code: !affectsNeitherJob(path),
		e2e: !affectsNeitherJob(path) && !affectsCheckOnly(path),
	}));
	return {
		code: effects.some((effect) => effect.code),
		e2e: effects.some((effect) => effect.e2e),
		complete: true,
	};
}

async function github(api, token) {
	const response = await fetch(`https://api.github.com${api}`, {
		headers: {
			accept: "application/vnd.github+json",
			authorization: `Bearer ${token}`,
			"x-github-api-version": "2022-11-28",
		},
	});
	if (!response.ok) throw new Error(`GitHub answered ${response.status} for ${api}.`);
	return response.json();
}

/** The complete changed-path list of a pull request, including both sides of a rename. */
export async function pullRequestPaths(repo, number, token) {
	const pull = await github(`/repos/${repo}/pulls/${number}`, token);
	if (pull.changed_files >= 3000) throw new Error(`pull request has ${pull.changed_files} files`);
	const pages = [];
	for (let page = 1; page <= 30; page += 1) {
		const files = await github(
			`/repos/${repo}/pulls/${number}/files?per_page=100&page=${page}`,
			token,
		);
		pages.push(...files);
		if (files.length < 100) break;
	}
	if (pages.length !== pull.changed_files)
		throw new Error(`read ${pages.length} of ${pull.changed_files} files`);
	return [
		...new Set(pages.flatMap((file) => [file.filename, file.previous_filename].filter(Boolean))),
	];
}

async function main() {
	const [repo, number] = process.argv.slice(2);
	const token = process.env.GH_TOKEN;
	let jobs = { code: true, e2e: true };
	try {
		if (!repo || !number || !token)
			throw new Error("usage: GH_TOKEN=… node scripts/ci-paths.mjs <owner/repo> <number>");
		const paths = await pullRequestPaths(repo, number, token);
		jobs = jobsFor(paths);
		console.error(`ci-paths: ${paths.length} changed paths; code=${jobs.code}, e2e=${jobs.e2e}`);
	} catch (error) {
		// Missing evidence never skips a job: an API or pagination failure runs the full CI.
		console.error(`ci-paths: ${error.message}; running every job`);
	}
	console.log(`code=${jobs.code}`);
	console.log(`e2e=${jobs.e2e}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
