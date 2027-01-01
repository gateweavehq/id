import { env } from "cloudflare:workers";
import { createDb } from "../db";
import { CODE_MAIL, recordRun } from "../jobs";
import { limitRecipients } from "../rate-limit";
import { createMailer, parseSender } from "./mailer";

/** A sender is set and cannot be read: someone meant to send mail, and none goes. */
export const senderUnreadable = Boolean(env.EMAIL_FROM) && !parseSender(env.EMAIL_FROM ?? "");

/** Undefined when email is not configured. */
export const mailer = limitRecipients(
	createMailer(env.EMAIL, env.EMAIL_FROM || undefined),
	(accepted) => recordRun(createDb(env.DB), CODE_MAIL, accepted),
);
