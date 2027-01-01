import { type FormEvent, useEffect, useRef, useState } from "react";
import { useFocusBack } from "#/components/account-section";
import { LiveButton } from "#/components/live-button";
import { useLocale } from "#/components/translated";
import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { useCopy } from "#/components/use-copy";
import { authClient } from "#/lib/auth-client";
import { formatDay } from "#/lib/dates";
import { inEnglish, type Phrase } from "#/lib/phrase";
import { usePhrase } from "#/lib/say";
import {
	sayFailure,
	type WorkspaceApp,
	type WorkspaceDetails,
	type WorkspaceGroup,
	workspaceFailure,
} from "#/lib/workspace";

const GUIDE = "https://github.com/gateweavehq/id/blob/main/docs/connect-an-app.md";

const TEXTAREA =
	"block min-h-20 w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-base shadow-sm focus-visible:ring-1 md:text-sm focus-visible:ring-ring focus-visible:outline-none";

const ADDED_BEFORE =
	'That app was added already. Its secret was shown only once, so make a new one with "Replace secret".';

/** What was asked for, or what went wrong. */
async function post<Answer>(
	path: string,
	body: object,
): Promise<{ ok: true; data: Answer } | { ok: false; failure: string }> {
	try {
		const result = await authClient.$fetch<Answer>(path, { method: "POST", body });
		if (result.error) return { ok: false, failure: workspaceFailure(result.error) };
		return { ok: true, data: result.data as Answer };
	} catch (caught) {
		return {
			ok: false,
			failure: caught instanceof Error ? caught.message : "Something went wrong",
		};
	}
}

/** One to a line, as the field asks. */
function urisIn(text: string): string[] {
	return text
		.split("\n")
		.map((line) => line.trim())
		.filter(Boolean);
}

function hostOf(app: WorkspaceApp): string {
	const [first] = app.redirectUris;
	return first && URL.canParse(first) ? new URL(first).host : "";
}

interface Revealed {
	name: string;
	clientId: string;
	clientSecret: string;
	issuer: string;
}

/**
 * `field` is its English name, which its translation is found by and its id is made from, and `called`
 * the same in the middle of a sentence.
 */
function ReadOnly({ field, called, value }: { field: string; called: string; value: string }) {
	const t = usePhrase();
	const id = `reveal-${field.toLowerCase().replaceAll(" ", "-")}`;
	const shown = t(field);
	const name = t(called);
	const { state, copy } = useCopy(value, 2000);
	return (
		<div className="space-y-1">
			<div className="flex flex-wrap items-baseline justify-between gap-x-2">
				<Label htmlFor={id}>{shown}</Label>
				<span role="status" className="text-xs text-muted-foreground">
					{state === "yes" && t("{label} copied.", { label: shown })}
				</span>
			</div>
			<div className="flex items-center gap-2">
				<Input
					id={id}
					readOnly
					value={value}
					autoComplete="off"
					className="min-w-0 font-mono text-base md:text-sm"
					onFocus={(event) => event.currentTarget.select()}
				/>
				<Button type="button" variant="outline" size="sm" onClick={copy}>
					{t("Copy")}
					<span className="sr-only"> {name}</span>
				</Button>
			</div>
			{state === "failed" && (
				<p role="alert" className="text-sm text-destructive">
					{t("Your browser could not copy the {name}. Select it and copy it manually.", { name })}
				</p>
			)}
		</div>
	);
}

/** The one time a secret can be seen. Only its hash is kept, so nothing can show it again. */
function SecretOnce({ revealed, onDone }: { revealed: Revealed; onDone: () => void }) {
	const t = usePhrase();
	const heading = useRef<HTMLHeadingElement>(null);
	// It opens above the list, so replacing the secret of an app further down would leave it out of
	// sight, and this is the only look anyone gets.
	useEffect(() => heading.current?.focus(), []);
	return (
		<section
			aria-labelledby="secret-heading"
			className="space-y-4 rounded-lg border border-foreground/30 p-4"
		>
			<div className="space-y-1">
				<h3
					id="secret-heading"
					ref={heading}
					tabIndex={-1}
					className="text-sm font-semibold break-words outline-none"
				>
					{t("Save the secret for {name} now", { name: revealed.name })}
				</h3>
				<p className="text-sm text-muted-foreground">
					{t("It is not kept, so it cannot be shown again. If it is lost, replace it.")}
				</p>
			</div>
			<ReadOnly field="Issuer" called="issuer" value={revealed.issuer} />
			<ReadOnly field="Client ID" called="client ID" value={revealed.clientId} />
			<ReadOnly field="Client secret" called="client secret" value={revealed.clientSecret} />
			<Button variant="outline" size="sm" onClick={onDone}>
				{t("I have saved it")}
			</Button>
		</section>
	);
}

/**
 * What an app's library can do. Most need none of it, so it stays folded until an app is already set
 * differently. Unfolded or not, the fields go with the form.
 */
function AppLibrary({ app }: { app?: Pick<WorkspaceApp, "clientAuth" | "requirePkce"> }) {
	const clientAuth = app?.clientAuth ?? "client_secret_basic";
	const requirePkce = app?.requirePkce ?? true;
	const t = usePhrase();
	return (
		<details className="text-sm" open={clientAuth !== "client_secret_basic" || !requirePkce}>
			<summary className="cursor-pointer text-muted-foreground">
				{t("If your app's library needs something else")}
			</summary>
			<div className="mt-3 space-y-3">
				<fieldset className="min-w-0 space-y-2">
					<legend className="font-medium">{t("How the app sends its secret")}</legend>
					<label className="flex items-center gap-2">
						<input
							type="radio"
							name="clientAuth"
							value="client_secret_basic"
							defaultChecked={clientAuth === "client_secret_basic"}
						/>
						{t("In an HTTP Basic header (client_secret_basic)")}
					</label>
					<label className="flex items-center gap-2">
						<input
							type="radio"
							name="clientAuth"
							value="client_secret_post"
							defaultChecked={clientAuth === "client_secret_post"}
						/>
						{t("In the body of the request (client_secret_post)")}
					</label>
				</fieldset>
				<div className="space-y-1">
					<label className="flex items-center gap-2 font-medium">
						<input type="checkbox" name="requirePkce" defaultChecked={requirePkce} />
						{t("Require PKCE")}
					</label>
					<p className="text-xs text-muted-foreground">
						{t(
							"Leave this on unless the library cannot do PKCE. Without it, the app has to send a nonce and check it, or a code that goes astray can sign someone in. Turning it off asks for a recent sign-in.",
						)}
					</p>
				</div>
			</div>
		</details>
	);
}

/** Who can use it, in words, so an admin need not open anything to find out. */
export function whoCanUse(
	app: Pick<WorkspaceApp, "groups">,
	groups: WorkspaceGroup[],
	workspaceName: string,
	t: Phrase = inEnglish,
): string {
	if (app.groups.length === 0)
		return t("Everyone in {workspace} can use it.", { workspace: workspaceName });
	const named = groups.filter(({ id }) => app.groups.includes(id));
	const values = { groups: named.map(({ name }) => name).join(", ") };
	if (named.every(({ members }) => members.length === 0)) {
		return named.length === 1
			? t("Only {groups} can use it, and nobody is in it yet.", values)
			: t("Only {groups} can use it, and nobody is in them yet.", values);
	}
	return t("Only {groups} can use it.", values);
}

function WhoCanUse({
	app,
	groups,
	workspaceName,
	you,
	pending,
	onSave,
	onCancel,
}: {
	app: WorkspaceApp;
	groups: WorkspaceGroup[];
	workspaceName: string;
	you: string;
	pending: boolean;
	onSave: (groups: string[]) => void;
	onCancel: () => void;
}) {
	const t = usePhrase();
	const [narrowed, setNarrowed] = useState(app.groups.length > 0);
	const [chosen, setChosen] = useState(app.groups);
	const name = `who-${app.clientId}`;
	// A group someone else deleted while this was open is no longer a choice.
	const picked = groups.filter(({ id }) => chosen.includes(id));
	const nobody = picked.every(({ members }) => members.length === 0);
	const youStay = picked.some(({ members }) => members.includes(you));

	function toggle(id: string, on: boolean) {
		setChosen((held) => (on ? [...held, id] : held.filter((other) => other !== id)));
	}

	return (
		<form
			className="space-y-3"
			onSubmit={(event) => {
				event.preventDefault();
				onSave(narrowed ? picked.map(({ id }) => id) : []);
			}}
		>
			<fieldset className="min-w-0 space-y-2">
				<legend className="max-w-full font-medium wrap-anywhere">
					{t("Who can use {name}", { name: app.name })}
				</legend>
				<label className="flex items-center gap-2 wrap-anywhere">
					<input type="radio" name={name} checked={!narrowed} onChange={() => setNarrowed(false)} />
					{t("Everyone in {workspace}", { workspace: workspaceName })}
				</label>
				<label className="flex items-center gap-2">
					<input
						type="radio"
						name={name}
						checked={narrowed}
						disabled={groups.length === 0}
						onChange={() => setNarrowed(true)}
					/>
					{t("Only people in these groups")}
				</label>
				{groups.length === 0 && (
					<p className="text-muted-foreground">{t("Make a group first, under Groups.")}</p>
				)}
				{narrowed && (
					<ul
						aria-label={t("Groups that can use {name}", { name: app.name })}
						className="space-y-1 pl-6"
					>
						{groups.map((group) => (
							<li key={group.id}>
								<label className="flex items-center gap-2 wrap-anywhere">
									<input
										type="checkbox"
										checked={chosen.includes(group.id)}
										onChange={(event) => toggle(group.id, event.target.checked)}
									/>
									{group.name}
								</label>
							</li>
						))}
					</ul>
				)}
			</fieldset>
			{narrowed && picked.length > 0 && (
				<p className="text-muted-foreground">
					{nobody
						? t("Nobody is in these groups yet, so nobody could use it.")
						: `${t("Anyone outside these groups loses the app at once, and is asked again if they come back.")}${youStay ? "" : ` ${t("That includes you.")}`}`}
				</p>
			)}
			<div className="flex flex-wrap gap-2">
				<LiveButton
					type="submit"
					size="sm"
					pending={pending}
					disabled={narrowed && picked.length === 0}
					aria-label={t("Save who can use {name}", { name: app.name })}
				>
					{t("Save")}
				</LiveButton>
				<Button type="button" variant="ghost" size="sm" onClick={onCancel}>
					{t("Cancel")}
				</Button>
			</div>
		</form>
	);
}

function AppRow({
	app,
	groups,
	workspaceId,
	workspaceName,
	you,
	reload,
	reveal,
}: {
	app: WorkspaceApp;
	groups: WorkspaceGroup[];
	workspaceId: string;
	workspaceName: string;
	you: string;
	reload: () => Promise<void>;
	reveal: (revealed: Revealed) => void;
}) {
	const t = usePhrase();
	const locale = useLocale();
	const [mode, setMode] = useState<"editing" | "who" | "replacing" | "deleting" | null>(null);
	// Each step takes the place of the button that opened it, which gets the focus back after.
	const editButton = useFocusBack<HTMLButtonElement>(mode === "editing");
	const whoButton = useFocusBack<HTMLButtonElement>(mode === "who");
	const replaceButton = useFocusBack<HTMLButtonElement>(mode === "replacing");
	const deleteButton = useFocusBack<HTMLButtonElement>(mode === "deleting");
	const [error, setError] = useState<string | null>(null);
	const [pending, setPending] = useState(false);
	const which = { organizationId: workspaceId, clientId: app.clientId };

	/** What went wrong was about the last thing tried, and would read as being about the next. */
	function turnTo(next: typeof mode) {
		setError(null);
		setMode(next);
	}

	async function onEdit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const form = new FormData(event.currentTarget);
		const clientAuth = form.get("clientAuth");
		const requirePkce = form.has("requirePkce");
		setPending(true);
		setError(null);
		const result = await post("/workspaces/apps/change", {
			...which,
			name: String(form.get("name")).trim(),
			redirectUris: urisIn(String(form.get("redirectUris"))),
			// Only what this form changes, so a page left open cannot undo what someone else has chosen.
			...(clientAuth !== app.clientAuth && { clientAuth }),
			...(requirePkce !== app.requirePkce && { requirePkce }),
		});
		setPending(false);
		if (!result.ok) {
			setError(result.failure);
			return;
		}
		setMode(null);
		await reload();
	}

	async function onSaveWho(chosen: string[]) {
		setPending(true);
		setError(null);
		const result = await post("/workspaces/apps/set-groups", {
			...which,
			groups: chosen,
			was: app.groups,
		});
		setPending(false);
		if (result.ok) setMode(null);
		else setError(result.failure);
		// Refused, this page may be out of date, and the form should open on how things stand.
		await reload();
	}

	async function onReplace() {
		setPending(true);
		setError(null);
		const result = await post<{ clientSecret: string }>("/workspaces/apps/replace-secret", which);
		setPending(false);
		if (!result.ok) {
			setError(result.failure);
			return;
		}
		setMode(null);
		reveal({
			name: app.name,
			clientId: app.clientId,
			clientSecret: result.data.clientSecret,
			issuer: window.location.origin,
		});
	}

	async function onDelete() {
		setPending(true);
		setError(null);
		const result = await post("/workspaces/apps/delete", which);
		setPending(false);
		if (!result.ok) {
			setError(result.failure);
			return;
		}
		await reload();
	}

	return (
		<li className="space-y-3 px-4 py-3 text-sm">
			<div className="min-w-0 space-y-0.5">
				<p className="font-medium break-words">{app.name}</p>
				<p className="break-words text-muted-foreground">{hostOf(app)}</p>
				<p className="font-mono text-xs break-all text-muted-foreground">{app.clientId}</p>
				<p className="break-words text-muted-foreground">
					{whoCanUse(app, groups, workspaceName, t)}
				</p>
				{app.clientAuth === "client_secret_post" && (
					<p className="text-muted-foreground">
						{t("It sends its secret in the body of the request.")}
					</p>
				)}
				{!app.requirePkce && (
					<p className="text-muted-foreground">
						{t("It need not use PKCE, so it has to send a nonce and check it.")}
					</p>
				)}
				{app.addedAt !== null && (
					<p className="break-words text-muted-foreground">
						{addedLine(app.addedAt, app.addedBy, t, locale)}
					</p>
				)}
				{app.addedBy && !app.addedBy.stillMember && (
					<p className="break-words">
						{t(
							"{name} is no longer in this workspace. If they run {host}, the people who allowed the app can still reach it: replace its secret or delete it.",
							{ name: app.addedBy.name ?? t("Whoever added it"), host: hostOf(app) },
						)}
					</p>
				)}
			</div>
			{error && (
				<p role="alert" className="text-destructive">
					{sayFailure(error, t)}
				</p>
			)}
			{mode === "editing" && (
				<form onSubmit={onEdit} className="space-y-3">
					<div className="space-y-2">
						<Label htmlFor={`name-${app.clientId}`}>{t("App name")}</Label>
						<Input id={`name-${app.clientId}`} name="name" defaultValue={app.name} required />
					</div>
					<div className="space-y-2">
						<Label htmlFor={`uris-${app.clientId}`}>{t("Redirect URIs, one to a line")}</Label>
						<textarea
							id={`uris-${app.clientId}`}
							name="redirectUris"
							defaultValue={app.redirectUris.join("\n")}
							required
							wrap="off"
							className={TEXTAREA}
						/>
					</div>
					<AppLibrary app={app} />
					<div className="flex flex-wrap gap-2">
						<LiveButton
							type="submit"
							size="sm"
							pending={pending}
							aria-label={t("Save {name}", { name: app.name })}
						>
							{t("Save")}
						</LiveButton>
						<Button type="button" variant="ghost" size="sm" onClick={() => turnTo(null)}>
							{t("Cancel")}
						</Button>
					</div>
				</form>
			)}
			{mode === "who" && (
				<WhoCanUse
					key={[...app.groups].sort().join()}
					app={app}
					groups={groups}
					workspaceName={workspaceName}
					you={you}
					pending={pending}
					onSave={onSaveWho}
					onCancel={() => turnTo(null)}
				/>
			)}
			{mode === "replacing" && (
				<div className="space-y-2">
					<p className="text-muted-foreground">
						{t("The app stops working until it has the new secret. People stay signed in to it.")}
					</p>
					<div className="flex flex-wrap gap-2">
						<Button
							variant="destructive"
							size="sm"
							pending={pending}
							aria-label={t("Yes, replace the secret of {name}", { name: app.name })}
							onClick={onReplace}
						>
							{t("Yes, replace the secret")}
						</Button>
						<Button variant="ghost" size="sm" autoFocus onClick={() => turnTo(null)}>
							{t("Keep it")}
						</Button>
					</div>
				</div>
			)}
			{mode === "deleting" && (
				<div className="space-y-2">
					<p className="text-muted-foreground">
						{t(
							"This cannot be undone. Nobody can sign in to it through ID any more. Anyone already signed in to the app stays signed in until the app ends it.",
						)}
					</p>
					<div className="flex flex-wrap gap-2">
						<Button
							variant="destructive"
							size="sm"
							pending={pending}
							aria-label={t("Yes, delete {name}", { name: app.name })}
							onClick={onDelete}
						>
							{t("Yes, delete")}
						</Button>
						<Button variant="ghost" size="sm" autoFocus onClick={() => turnTo(null)}>
							{t("Keep it")}
						</Button>
					</div>
				</div>
			)}
			{mode === null && (
				<div className="flex flex-wrap gap-2">
					<Button
						ref={editButton}
						variant="outline"
						size="sm"
						aria-label={t("Edit {name}", { name: app.name })}
						onClick={() => turnTo("editing")}
					>
						{t("Edit")}
					</Button>
					<Button
						ref={whoButton}
						variant="outline"
						size="sm"
						aria-label={t("Change who can use {name}", { name: app.name })}
						onClick={() => turnTo("who")}
					>
						{t("Who can use it")}
					</Button>
					<Button
						ref={replaceButton}
						variant="outline"
						size="sm"
						aria-label={t("Replace the secret of {name}", { name: app.name })}
						onClick={() => turnTo("replacing")}
					>
						{t("Replace secret")}
					</Button>
					<Button
						ref={deleteButton}
						variant="ghost"
						size="sm"
						aria-label={t("Delete {name}", { name: app.name })}
						onClick={() => turnTo("deleting")}
					>
						{t("Delete")}
					</Button>
				</div>
			)}
		</li>
	);
}

/** What a workspace's admins can do about its apps. The server decides again at each of these. */
export function WorkspaceApps({
	details,
	reload,
}: {
	details: WorkspaceDetails;
	reload: () => Promise<void>;
}) {
	const t = usePhrase();
	const [error, setError] = useState<string | null>(null);
	const [pending, setPending] = useState(false);
	const [revealed, setRevealed] = useState<Revealed | null>(null);
	const { id: workspaceId, name: workspaceName } = details.workspace;
	const sent = useRef<{ filled: string; key: string } | null>(null);

	async function onSubmit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const formElement = event.currentTarget;
		const form = new FormData(formElement);
		const name = String(form.get("name")).trim();
		setPending(true);
		setError(null);
		const app = {
			organizationId: workspaceId,
			name,
			redirectUris: urisIn(String(form.get("redirectUris"))),
			clientAuth: form.get("clientAuth"),
			requirePkce: form.has("requirePkce"),
		};
		// One key for one filled form: sent again as it is, it adds nothing.
		const filled = JSON.stringify(app);
		if (sent.current?.filled !== filled) sent.current = { filled, key: crypto.randomUUID() };
		const result = await post<{ clientId: string; clientSecret: string | null }>(
			"/workspaces/apps/add",
			{ ...app, key: sent.current.key },
		);
		setPending(false);
		if (!result.ok) {
			setError(result.failure);
			return;
		}
		sent.current = null;
		formElement.reset();
		const { clientId, clientSecret } = result.data;
		if (clientSecret) {
			setRevealed({ name, clientId, clientSecret, issuer: window.location.origin });
		} else {
			setError(ADDED_BEFORE);
		}
		await reload();
	}

	return (
		<section aria-labelledby="apps-heading" className="space-y-4">
			<div className="space-y-1">
				<h2 id="apps-heading" className="text-sm font-semibold">
					{t("Apps")}
				</h2>
				<p className="text-sm text-muted-foreground">
					{t(
						"Your own apps can sign people in here. Only members of {workspace} can use them, and each person is asked first.",
						{ workspace: workspaceName },
					)}{" "}
					<a
						href={GUIDE}
						className="underline underline-offset-4 hover:text-foreground"
						target="_blank"
						rel="noreferrer"
					>
						{t("How to connect one")}
					</a>
				</p>
			</div>

			{revealed && (
				<SecretOnce
					key={revealed.clientSecret}
					revealed={revealed}
					onDone={() => setRevealed(null)}
				/>
			)}

			{details.apps.length > 0 && (
				<ul aria-label={t("Apps")} className="divide-y rounded-lg border">
					{details.apps.map((app) => (
						<AppRow
							key={app.clientId}
							app={app}
							groups={details.groups}
							workspaceId={workspaceId}
							workspaceName={workspaceName}
							you={details.you.memberId}
							reload={reload}
							reveal={setRevealed}
						/>
					))}
				</ul>
			)}

			<form onSubmit={onSubmit} className="space-y-4 rounded-lg border p-4">
				<div className="space-y-2">
					<Label htmlFor="app-name">{t("App name")}</Label>
					<Input id="app-name" name="name" required autoComplete="off" />
				</div>
				<div className="space-y-2">
					<Label htmlFor="app-uris">{t("Redirect URIs, one to a line")}</Label>
					<textarea
						id="app-uris"
						name="redirectUris"
						required
						wrap="off"
						placeholder={t("https://example.com/callback")}
						className={TEXTAREA}
					/>
					<p className="text-xs text-muted-foreground">
						{t("All on one host, which stays the app's for good.")}
					</p>
				</div>
				<AppLibrary />
				{error && (
					<p role="alert" className="text-sm text-destructive">
						{sayFailure(error, t)}
					</p>
				)}
				<LiveButton type="submit" variant="outline" size="sm" pending={pending}>
					{t("Add app")}
				</LiveButton>
			</form>
		</section>
	);
}

export function addedLine(
	addedAt: number,
	addedBy: WorkspaceApp["addedBy"],
	t: Phrase = inEnglish,
	language?: string,
): string {
	const day = formatDay(addedAt, language);
	if (!addedBy) return t("Added {day}", { day });
	return t("Added {day} by {name}", {
		day,
		name: addedBy.name ?? t("someone whose account is gone"),
	});
}
