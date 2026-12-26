import { z } from "zod";
import { CLIENT_AUTH_METHODS } from "../../server/auth/app-row";
import { INVITED_ROLES, WORKSPACE_ROLES } from "../workspace";
import { allowEntry, allowNote } from "./allow-entry";
import { appName, groupName, workspaceName, workspaceSlug } from "./workspace";

// The request bodies of server/auth as they were in zod before the move to Valibot, one of each
// shape. Only schema-parity.test.ts reads them; it builds the same bodies with lib/schema.

const id = z.string().min(1).max(100);
const address = z.email("Enter an email address.").max(254);
const personName = z
	.string()
	.trim()
	.min(1, "Enter a name.")
	.max(100, "Enter a name of at most 100 characters.");

const audience = z
	.string()
	.min(1, "Enter an audience.")
	.max(2000, "That audience is too long.")
	.refine((value) => value === value.trim(), "An audience cannot start or end with a space.")
	.refine((value) => {
		try {
			const url = new URL(value);
			return Boolean(url.protocol) && !url.hash;
		} catch {
			return false;
		}
	}, "An audience has to be an absolute URI without a fragment.");
const scope = z
	.string()
	.min(1, "Enter a scope.")
	.max(100, "That scope is too long.")
	.refine((value) => !/[\s"\\]/.test(value), "A scope cannot hold space, a quote or a backslash.");

export const bodies = {
	createWorkspace: z.strictObject({ name: workspaceName, slug: workspaceSlug }),
	renameWorkspace: z.strictObject({
		organizationId: id,
		data: z.strictObject({ name: workspaceName }),
	}),
	invite: z.strictObject({
		organizationId: id,
		email: address,
		role: z.enum(INVITED_ROLES),
	}),
	changeRole: z.strictObject({ organizationId: id, memberId: id, role: z.enum(WORKSPACE_ROLES) }),
	createGroup: z.strictObject({ organizationId: id, name: groupName }),
	appGroups: z.strictObject({
		organizationId: id,
		clientId: id,
		groups: z.array(id).max(50),
		was: z.array(id).max(50),
	}),
	createApp: z.strictObject({
		organizationId: id,
		name: appName,
		redirectUris: z
			.array(z.string().max(2000, "That redirect URI is too long."))
			.min(1, "Enter where the app sends people back to.")
			.max(5, "An app can have at most 5 redirect URIs."),
		clientAuth: z.enum(CLIENT_AUTH_METHODS).optional(),
		requirePkce: z.boolean().optional(),
	}),
	createMachineClient: z.strictObject({
		organizationId: id,
		name: appName,
		ownerId: id,
		audiences: z
			.array(audience)
			.min(1, "Enter at least one audience.")
			.max(10, "A machine client can have at most 10 audiences."),
		scopes: z
			.array(scope)
			.min(1, "Enter at least one scope.")
			.max(20, "A machine client can have at most 20 scopes."),
		jwks: z.unknown(),
	}),
	allow: z.strictObject({ entry: allowEntry, note: allowNote }),
	signUp: z.strictObject({ signUp: z.enum(["closed", "open"]) }),
	search: z.strictObject({ search: z.string().trim().max(254).optional() }),
	addOwner: z.strictObject({
		email: address,
		password: z.string().max(128, "That password is not right.").optional(),
	}),
	setUp: z.strictObject({ email: address, name: personName, newPassword: z.string() }),
	workspaceTwoFactor: z.strictObject({
		organizationId: z.string().min(1).max(100),
		required: z.boolean(),
	}),
	// Read by better-call, which joins every problem with its place.
	query: z.object({ slug: z.string() }),
	confirm: z.object({ response: z.record(z.any(), z.any()) }),
};
