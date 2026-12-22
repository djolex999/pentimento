// The API routes spend the server's keys and have no login, so a page on
// another site must not be able to call them from the user's browser.
// Requiring JSON makes browsers send a CORS preflight for cross-site calls,
// which these routes never approve; Sec-Fetch-Site is a second, direct signal.
export function rejectForeignRequest(request: Request): Response | null {
  const site = request.headers.get("sec-fetch-site");
  if (site !== null && site !== "same-origin" && site !== "none") {
    return Response.json(
      { error: "Requests from other sites are not allowed" },
      { status: 403 },
    );
  }
  const type = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (type !== "application/json") {
    return Response.json(
      { error: "Content-Type must be application/json" },
      { status: 415 },
    );
  }
  return null;
}
