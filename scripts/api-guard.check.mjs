import assert from "node:assert/strict";
import { rejectForeignRequest } from "../lib/api-guard.ts";

const status = (headers) =>
  rejectForeignRequest(
    new Request("http://localhost:3000/api/nb3", { method: "POST", body: "{}", headers }),
  )?.status ?? null;

// The app itself, and tools without browser headers.
assert.equal(status({ "content-type": "application/json", "sec-fetch-site": "same-origin" }), null);
assert.equal(status({ "content-type": "application/json; charset=utf-8" }), null);
// Another site, with any content type.
assert.equal(status({ "content-type": "application/json", "sec-fetch-site": "cross-site" }), 403);
assert.equal(status({ "content-type": "text/plain", "sec-fetch-site": "same-site" }), 403);
// Types a cross-site form or no-preflight fetch can send.
for (const type of ["text/plain", "application/x-www-form-urlencoded", "text/plain; application/json"]) {
  assert.equal(status({ "content-type": type }), 415, type);
}

console.log("api-guard checks passed");
