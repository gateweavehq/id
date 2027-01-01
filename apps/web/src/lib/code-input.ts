/**
 * For a field that takes a six-digit code. Authenticator apps and mails show one as "123 456", and
 * `maxLength` would cut what is pasted before the space could be taken out, so this does both.
 */
export function keepCodeDigits({ currentTarget }: { currentTarget: { value: string } }): void {
	const code = currentTarget.value.replace(/[\s\p{Pd}]/gu, "").slice(0, 6);
	// Only when it differs: writing a value moves the cursor to the end.
	if (code !== currentTarget.value) currentTarget.value = code;
}
