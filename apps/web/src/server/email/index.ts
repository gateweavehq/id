import { env } from "cloudflare:workers";
import { createDb } from "../db";
import { CODE_MAIL, recordRun } from "../jobs";
import { limitRecipients } from "../rate-limit";
import { createMailer } from "./mailer";

/** Undefined when email is not configured. */
export const mailer = limitRecipients(
	createMailer(env.EMAIL, env.EMAIL_FROM || undefined),
	(accepted) => recordRun(createDb(env.DB), CODE_MAIL, accepted),
);
