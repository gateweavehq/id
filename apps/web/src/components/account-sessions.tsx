import { useEffect, useRef, useState } from "react";
import {
	AccountCard,
	CARD_ACTION_ROW,
	CARD_ROW,
	LoadFailure,
	ROW_BUTTON,
	useLoaded,
} from "#/components/account-section";
import { useLocale } from "#/components/translated";
import { Button } from "#/components/ui/button";
import { authClient } from "#/lib/auth-client";
import { formatDay, formatMoment } from "#/lib/dates";
import { describeBrowser } from "#/lib/device";
import type { Phrase } from "#/lib/phrase";
import { usePhrase } from "#/lib/say";
import { signedInWith } from "#/lib/sign-in-method";

interface ActiveSession {
	id: string;
	token: string;
	createdAt: Date | string;
	updatedAt?: Date | string | null;
	ipAddress?: string | null;
	userAgent?: string | null;
	/** How it was made, which only the server writes. */
	signInMethod?: string | null;
}

const NOT_LOADED = "Your sessions could not be loaded";
const NOT_DONE = "That did not work. Please try again.";

/** This browser first, then the most recent. */
function inOrder(sessions: ActiveSession[], currentId: string): ActiveSession[] {
	return [...sessions].sort((a, b) => {
		if (a.id === currentId) return -1;
		if (b.id === currentId) return 1;
		return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
	});
}

/** "Chrome on Windows · with a passkey". A session is a browser's, whatever device it is on. */
function nameOf(session: ActiveSession, t: Phrase): string {
	const how = signedInWith(session.signInMethod);
	const browser = describeBrowser(session.userAgent, t);
	return how ? `${browser} · ${t(how)}` : browser;
}

const listSessions = () => authClient.listSessions();

/**
 * Everywhere the person is signed in, where they can end any of it. It loads in the browser, not
 * with the page: dates read in the person's own time zone and language, which a server cannot know,
 * and a page that was open a while still shows what is true.
 *
 * Signing out other browsers keeps this session, so a stolen copy of this browser's cookie survives
 * it, and nobody can tell which of their sessions was copied. Signing out of everything ends that
 * too. It asks for no password, since whoever holds the cookie can use up the tries at one.
 *
 * The two that end more than one session ask first, here on the page, and then make the same
 * request they always made.
 */
export function AccountSessions({
	currentId,
	onSignedOut,
}: {
	currentId: string;
	onSignedOut: () => void;
}) {
	const t = usePhrase();
	const locale = useLocale();
	const {
		data: sessions,
		failure,
		loading,
		reload,
	} = useLoaded<ActiveSession[]>(listSessions, NOT_LOADED);
	const [error, setError] = useState<string | null>(null);
	/** What is being ended: a session's id, or one of the two that end several. */
	const [ending, setEnding] = useState<string | null>(null);
	const [asking, setAsking] = useState<"others" | "everything" | null>(null);
	const [done, setDone] = useState<string | null>(null);
	const heading = useRef<HTMLHeadingElement>(null);
	// Each question takes the place of the button that asked it, and "Cancel" gives that button the
	// focus back. Only "Cancel": when one question gives way to the other, or a sign-out closes one,
	// the focus belongs to the new question or to the heading, and must not be taken back here.
	const othersButton = useRef<HTMLButtonElement>(null);
	const everythingButton = useRef<HTMLButtonElement>(null);
	const cancelled = useRef<"others" | "everything" | null>(null);

	function cancel() {
		cancelled.current = asking;
		setAsking(null);
	}

	useEffect(() => {
		if (asking !== null) return;
		if (cancelled.current === "others") othersButton.current?.focus();
		if (cancelled.current === "everything") everythingButton.current?.focus();
		cancelled.current = null;
	}, [asking]);

	/**
	 * The sessions the server has said are ended. They leave the list at once, whatever becomes of
	 * the read that follows: a row that stayed with its "Sign out" beside "is signed out" would say
	 * two things.
	 */
	const [ended, setEnded] = useState<ReadonlySet<string>>(new Set());
	/**
	 * Whether a request to end something is on its way. Not state, which a second press in the same
	 * moment would not see yet, and would send the request again.
	 */
	const busy = useRef(false);

	const shown = sessions?.filter((session) => !ended.has(session.id)) ?? null;
	const others = shown?.filter((session) => session.id !== currentId) ?? [];

	/** Ends what `action` ends, then says so where a screen reader hears it and a person sees it. */
	async function end(
		what: string,
		action: () => Promise<{ error: { message?: string | undefined } | null }>,
		sessionIds: string[],
		said: string,
	) {
		if (busy.current) return;
		busy.current = true;
		setError(null);
		setDone(null);
		setEnding(what);
		try {
			const result = await action();
			if (result.error) {
				setError(result.error.message ?? NOT_DONE);
				return;
			}
			setEnded((before) => new Set([...before, ...sessionIds]));
			setAsking(null);
			setDone(said);
			// The button that was pressed went with its row, and the focus must not go with it.
			heading.current?.focus();
			// For what else has changed meanwhile. If it fails, the card says so and offers to try again.
			await reload();
		} catch {
			setError(NOT_DONE);
		} finally {
			busy.current = false;
			setEnding(null);
		}
	}

	async function signOutOfEverything() {
		if (busy.current) return;
		busy.current = true;
		setError(null);
		setEnding("everything");
		try {
			const result = await authClient.revokeSessions();
			if (result.error) {
				setError(result.error.message ?? NOT_DONE);
				return;
			}
			onSignedOut();
		} catch {
			setError(NOT_DONE);
		} finally {
			busy.current = false;
			setEnding(null);
		}
	}

	return (
		<AccountCard
			id="sessions-heading"
			title={t("Where you are signed in")}
			headingRef={heading}
			aside={
				others.length > 0 &&
				asking !== "others" && (
					<Button
						ref={othersButton}
						variant="ghost"
						size="sm"
						disabled={ending !== null}
						onClick={() => setAsking("others")}
					>
						{t("Sign out other browsers")}
					</Button>
				)
			}
		>
			{error && (
				<p role="alert" className={`${CARD_ROW} text-destructive`}>
					{t(error)}
				</p>
			)}
			{/* In the page from the start, or a screen reader would not hear it arrive. */}
			<p aria-live="polite" className={done ? `${CARD_ROW} text-muted-foreground` : "sr-only"}>
				{done}
			</p>
			{failure && (
				<LoadFailure
					message={failure}
					loading={loading}
					onRetry={async () => {
						// The button goes with the failure, and the focus would go with the button.
						if (await reload()) heading.current?.focus();
					}}
				/>
			)}
			{asking === "others" && (
				<div className={CARD_ACTION_ROW}>
					<p id="sign-out-others-means">
						{others.length === 1
							? t("This signs you out in 1 other browser. You stay signed in here.")
							: t("This signs you out in {count} other browsers. You stay signed in here.", {
									count: others.length,
								})}
					</p>
					<div className="flex flex-wrap gap-2">
						<Button
							variant="destructive"
							size="sm"
							aria-describedby="sign-out-others-means"
							disabled={ending !== null}
							onClick={() =>
								end(
									"others",
									() => authClient.revokeOtherSessions(),
									others.map(({ id }) => id),
									t("Your other browsers are signed out."),
								)
							}
						>
							{ending === "others" ? t("Signing out…") : t("Yes, sign out other browsers")}
						</Button>
						<Button
							variant="ghost"
							size="sm"
							disabled={ending !== null}
							// The button that was pressed has gone, and this is the one that changes nothing.
							autoFocus
							onClick={cancel}
						>
							{t("Cancel")}
						</Button>
					</div>
				</div>
			)}
			{shown === null ? (
				!failure && <p className={`${CARD_ROW} text-muted-foreground`}>{t("Loading…")}</p>
			) : (
				<ul className="divide-y">
					{inOrder(shown, currentId).map((session) => (
						<li key={session.id} className="flex items-center justify-between gap-4 px-4 py-3">
							<div className="min-w-0">
								<p className="break-words font-medium">{nameOf(session, t)}</p>
								<p className="break-words text-xs text-muted-foreground">
									{session.ipAddress
										? t("Signed in {when} from {ip}", {
												when: formatMoment(session.createdAt, locale),
												ip: session.ipAddress,
											})
										: t("Signed in {when}", { when: formatMoment(session.createdAt, locale) })}
									{/* Not "last active": this moves about once a day, so a session in use now, a
									    copied one too, can show yesterday. */}
									{session.updatedAt &&
										` · ${t("Last renewed {day}", { day: formatDay(session.updatedAt, locale) })}`}
								</p>
							</div>
							{session.id === currentId ? (
								<span className="shrink-0 text-xs text-muted-foreground">{t("This browser")}</span>
							) : (
								<Button
									variant="ghost"
									size="sm"
									className={`shrink-0 ${ROW_BUTTON}`}
									// Two rows can be the same browser, so the name says when as well.
									aria-label={t("Sign out {browser}, signed in {when}", {
										browser: describeBrowser(session.userAgent, t),
										when: formatMoment(session.createdAt, locale),
									})}
									disabled={ending !== null}
									onClick={() =>
										end(
											session.id,
											() => authClient.revokeSession({ token: session.token }),
											[session.id],
											t("{browser} is signed out.", {
												browser: describeBrowser(session.userAgent, t),
											}),
										)
									}
								>
									{ending === session.id ? t("Signing out…") : t("Sign out")}
								</Button>
							)}
						</li>
					))}
				</ul>
			)}
			{asking === "everything" ? (
				<div className={CARD_ACTION_ROW}>
					<p id="sign-out-everything-means">
						{t("This signs you out everywhere, here too, and you will have to sign in again.")}
					</p>
					<div className="flex flex-wrap gap-2">
						<Button
							variant="destructive"
							size="sm"
							aria-describedby="sign-out-everything-means"
							disabled={ending !== null}
							onClick={signOutOfEverything}
						>
							{ending === "everything" ? t("Signing out…") : t("Yes, sign out of everything")}
						</Button>
						<Button variant="ghost" size="sm" disabled={ending !== null} autoFocus onClick={cancel}>
							{t("Cancel")}
						</Button>
					</div>
				</div>
			) : (
				<div className={CARD_ACTION_ROW}>
					<p className="text-muted-foreground">
						{t("Ends every session, this one too, in case someone has a copy of it.")}
					</p>
					<Button
						ref={everythingButton}
						variant="outline"
						size="sm"
						disabled={ending !== null}
						onClick={() => setAsking("everything")}
					>
						{t("Sign out of everything")}
					</Button>
				</div>
			)}
		</AccountCard>
	);
}
