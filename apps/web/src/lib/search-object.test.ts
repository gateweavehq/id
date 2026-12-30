import { expect, it } from "vitest";
import { Route as consent } from "../routes/consent";
import { Route as forgotPassword } from "../routes/forgot-password";
import { Route as login } from "../routes/login";
import { Route as noAccess } from "../routes/no-access";
import { Route as requestRefused } from "../routes/request-refused";
import { Route as resetPassword } from "../routes/reset-password";
import { Route as secondFactor } from "../routes/second-factor";
import { Route as signup } from "../routes/signup";
import { Route as twoFactor } from "../routes/two-factor";
import { Route as welcome } from "../routes/welcome";

const routes = {
	consent,
	forgotPassword,
	login,
	noAccess,
	requestRefused,
	resetPassword,
	secondFactor,
	signup,
	twoFactor,
	welcome,
};

for (const [name, route] of Object.entries(routes)) {
	it(`rejects an array as the search object on ${name}`, async () => {
		const schema = route.options.validateSearch;
		if (!schema || !("~standard" in schema)) throw new Error("Missing search schema");
		const validate = schema["~standard"].validate;
		expect((await validate([])).issues?.[0]?.message).toContain("received array");
		const input = { email: "hello@example.com", signature: "signed" };
		const parsed = await validate(input);
		if (parsed.issues) throw new Error("Expected a valid search object");
		if (name !== "forgotPassword" && name !== "resetPassword") {
			expect(parsed.value).toMatchObject({ signature: "signed" });
		} else {
			expect(parsed.value).not.toHaveProperty("signature");
		}
	});
}
