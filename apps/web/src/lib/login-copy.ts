import { createServerFn } from "@tanstack/react-start";
import { getRequestHeaders, setResponseHeader } from "@tanstack/react-start/server";

export const getLoginCopy = createServerFn({ method: "GET" }).handler(async () => {
	const { loginCopy } = await import("#/server/login-copy");
	setResponseHeader("Cache-Control", "private, no-store");
	return loginCopy(getRequestHeaders().get("accept-language"));
});
