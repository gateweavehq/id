import { z } from "zod";

// The validators of lib/oauth-app.ts's server functions as they were in zod before the move to
// Valibot, kept only so that server-function-parity.test.ts can hold the new one to them.

/** An app's client id, as both server functions there read it. */
export const clientId = z.string().max(200);
