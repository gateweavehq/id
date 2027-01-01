import { createFileRoute } from "@tanstack/react-router";
import { pageReport } from "#/server/page-report";

export const Route = createFileRoute("/health/client")({
	server: { handlers: { POST: ({ request }) => pageReport(request) } },
});
