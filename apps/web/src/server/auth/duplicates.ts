import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
import type { Database } from "../db";
import { schema } from "../db";
import { DatabaseError } from "../db/query-failure";

// The library reads and then writes, so of two requests at once both find nothing. The unique
// indexes of migrations/0025_one_of_each.sql refuse the second write, and this says what that
// means to the person, in place of a fault of the server.

const REFUSED = [
	{
		model: "account",
		columns: "account.provider_id, account.account_id",
		code: "PASSWORD_ALREADY_SET",
		message:
			"A password was just set, in another tab or by a second press. Reload the page. If you typed two different ones, the first counts.",
	},
	{
		model: "twoFactor",
		columns: "two_factor.user_id",
		code: "TWO_FACTOR_BEING_TURNED_ON",
		message:
			"Two-factor sign-in is already being turned on, in another tab or by a second press. Reload the page and start again.",
	},
	{
		model: "invitation",
		columns: "invitation.organization_id, invitation.email",
		code: "INVITATION_ALREADY_PENDING",
		message: "An invitation to this address was just made. Reload the page to see it.",
	},
] as const;

/** Better Auth's Drizzle adapter, with a refused twin answered as a conflict. */
export function databaseAdapter(db: Database) {
	const adapter = drizzleAdapter(db, { provider: "sqlite", schema });
	return (...options: Parameters<typeof adapter>) => {
		const made = adapter(...options);
		const create: typeof made.create = async (data) => {
			try {
				return await made.create(data);
			} catch (error) {
				const refused =
					error instanceof DatabaseError
						? REFUSED.find(
								({ model, columns }) =>
									model === data.model &&
									error.kind.includes(`UNIQUE constraint failed: ${columns}`),
							)
						: undefined;
				if (!refused) throw error;
				const { code, message } = refused;
				throw APIError.from("CONFLICT", { code, message });
			}
		};
		return { ...made, create };
	};
}
