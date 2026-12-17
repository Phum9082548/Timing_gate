import test from "node:test";
import assert from "node:assert/strict";

const BASE = process.env.TEST_BASE_URL ?? "http://127.0.0.1:3000";

test("TC-HTTP-01: Core routes return HTTP 200 without Next.js error overlay", async () => {
  for (const route of ["/", "/admin", "/join", "/board"]) {
    const res = await fetch(`${BASE}${route}`);
    assert.equal(res.status, 200, `${route} returned ${res.status}`);
    const html = await res.text();
    assert.ok(!html.includes("__next_error__"), `${route} rendered Next.js error`);
  }
});

test("TC-HTTP-02: /api/network returns valid LAN IPv4 candidate", async () => {
  const res = await fetch(`${BASE}/api/network`);
  assert.equal(res.status, 200);
  const body = (await res.json()) as {
    lanIp: string | null;
    candidates: Array<{ name: string; address: string }>;
  };
  assert.ok(Array.isArray(body.candidates));
  assert.match(body.lanIp ?? "", /^\d+\.\d+\.\d+\.\d+$/);
});

test("TC-HTTP-03: Dynamic routes render gracefully with HTTP 200", async () => {
  for (const route of ["/join/TEST00", "/board/TEST00", "/r/invalidtoken"]) {
    const res = await fetch(`${BASE}${route}`);
    assert.equal(res.status, 200, `${route} returned ${res.status}`);
  }
});
