/** Parses the dotenv assignments ID's local setup uses, including quoted values and comments. */
export function parseDevVars(text) {
	const values = {};
	for (const line of text.split(/\r?\n/)) {
		const assignment = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
		if (!assignment) continue;
		const [, name, raw] = assignment;
		const value = raw.trimStart();
		if (value.startsWith('"')) {
			const end = value.indexOf('"', 1);
			values[name] = end === -1 ? value.slice(1) : value.slice(1, end);
		} else if (value.startsWith("'")) {
			const end = value.indexOf("'", 1);
			values[name] = end === -1 ? value.slice(1) : value.slice(1, end);
		} else {
			values[name] = value.replace(/\s+#.*$/, "").trim();
		}
	}
	return values;
}
