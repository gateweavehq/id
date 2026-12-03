export function checkCloudSecrets(options: {
	worker: string;
	requirements: { worker: string; environment: string; requiredSecrets: string[] };
	run: (args: string[]) => { status: number | null; stdout: string | null; error?: Error };
}): string;
