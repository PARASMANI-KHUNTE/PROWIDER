/**
 * Concurrency & business-rule verification script (T1 - T6).
 * Usage:
 *   BASE_URL=http://localhost:3000 ADMIN_PASSWORD=secret npx tsx scripts/concurrency-test.ts
 */

const BASE_URL = (process.env.BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";

let cookie = "";

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(msg);
}

function phoneFor(prefix: string, i: number): string {
  return `${prefix}${String(i).padStart(9, "0")}`.slice(0, 10);
}

async function login() {
  if (!ADMIN_PASSWORD) {
    throw new Error("ADMIN_PASSWORD env var is required.");
  }
  const res = await fetch(`${BASE_URL}/api/admin/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password: ADMIN_PASSWORD }),
  });
  assert(res.status === 200, `Login failed: ${res.status}`);
  const setCookie = res.headers.get("set-cookie");
  if (setCookie) {
    cookie = setCookie.split(";")[0];
  }
}

async function reset() {
  const res = await fetch(`${BASE_URL}/api/test/reset`, {
    method: "POST",
    headers: { "Content-Type": "application/json", cookie },
    body: JSON.stringify({ confirm: "RESET" }),
  });
  assert(res.status === 200, `Reset failed: ${res.status}`);
}

async function submitLead(phone: string, serviceId: number) {
  const res = await fetch(`${BASE_URL}/api/leads`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: `Test ${phone}`,
      phone,
      city: "Bengaluru",
      serviceId,
      description: "Concurrency verification test lead.",
    }),
  });
  const body = await res.json();
  return { status: res.status, body };
}

async function getState() {
  const res = await fetch(`${BASE_URL}/api/test/state`, {
    headers: { cookie },
  });
  assert(res.status === 200, `State failed: ${res.status}`);
  return res.json();
}

async function runTest(name: string, fn: () => Promise<void>) {
  try {
    await reset();
    await fn();
    console.log(`PASS ${name}`);
  } catch (err) {
    console.error(`FAIL ${name}:`, err instanceof Error ? err.message : err);
    process.exitCode = 1;
  }
}

async function main() {
  await login();

  // T1: 12 Service 1 leads at once -> 10 allocated, 2 pending; P1=10; P2,P3,P4 = 7,7,6
  await runTest("T1: 12 Service 1 leads", async () => {
    const results = await Promise.all(
      Array.from({ length: 12 }, (_, i) => submitLead(phoneFor("9", 100000000 + i), 1))
    );
    const allocated = results.filter((r) => r.body?.status === "ALLOCATED").length;
    const pending = results.filter((r) => r.body?.status === "PENDING").length;
    assert(allocated === 10 && pending === 2, `Expected 10/2, got ${allocated}/${pending}`);
    const state = await getState();
    const used = Object.fromEntries(
      state.providers.map((p: { id: number; usedInPeriod: number }) => [p.id, p.usedInPeriod])
    );
    assert(used[1] === 10, `Expected P1=10, got ${used[1]}`);
    const poolCounts = [used[2], used[3], used[4]].sort((a, b) => b - a);
    assert(
      poolCounts[0] === 7 && poolCounts[1] === 7 && poolCounts[2] === 6,
      `Expected P2,P3,P4 = 7,7,6 got ${poolCounts.join(",")}`
    );
  });

  // T2: 12 Service 2 leads at once -> 10 allocated, 2 pending; P5=10; P6,P7,P8 = 7,7,6
  await runTest("T2: 12 Service 2 leads", async () => {
    const results = await Promise.all(
      Array.from({ length: 12 }, (_, i) => submitLead(phoneFor("8", 200000000 + i), 2))
    );
    const allocated = results.filter((r) => r.body?.status === "ALLOCATED").length;
    const pending = results.filter((r) => r.body?.status === "PENDING").length;
    assert(allocated === 10 && pending === 2, `Expected 10/2, got ${allocated}/${pending}`);
    const state = await getState();
    const used = Object.fromEntries(
      state.providers.map((p: { id: number; usedInPeriod: number }) => [p.id, p.usedInPeriod])
    );
    assert(used[5] === 10, `Expected P5=10, got ${used[5]}`);
    const poolCounts = [used[6], used[7], used[8]].sort((a, b) => b - a);
    assert(
      poolCounts[0] === 7 && poolCounts[1] === 7 && poolCounts[2] === 6,
      `Expected P6,P7,P8 = 7,7,6 got ${poolCounts.join(",")}`
    );
  });

  // T3: 12 Service 3 leads at once -> 10 allocated, 2 pending; P1=P4=10; pool = 2,2,2,2,1,1
  await runTest("T3: 12 Service 3 leads", async () => {
    const results = await Promise.all(
      Array.from({ length: 12 }, (_, i) => submitLead(phoneFor("7", 300000000 + i), 3))
    );
    const allocated = results.filter((r) => r.body?.status === "ALLOCATED").length;
    const pending = results.filter((r) => r.body?.status === "PENDING").length;
    assert(allocated === 10 && pending === 2, `Expected 10/2, got ${allocated}/${pending}`);
    const state = await getState();
    const used = Object.fromEntries(
      state.providers.map((p: { id: number; usedInPeriod: number }) => [p.id, p.usedInPeriod])
    );
    assert(used[1] === 10 && used[4] === 10, `Expected P1=P4=10, got ${used[1]},${used[4]}`);
    const pool = [used[2], used[3], used[5], used[6], used[7], used[8]].sort((a, b) => b - a);
    assert(
      pool.join(",") === "2,2,2,2,1,1",
      `Expected pool 2,2,2,2,1,1 got ${pool.join(",")}`
    );
  });

  // T4: 20 mixed leads at once -> 20 x 201, no 5xx
  await runTest("T4: 20 mixed leads", async () => {
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        submitLead(phoneFor("6", 400000000 + i), (i % 3) + 1)
      )
    );
    const okCount = results.filter((r) => r.status === 201).length;
    const err5xx = results.filter((r) => r.status >= 500).length;
    assert(okCount === 20 && err5xx === 0, `Expected 20x201 and 0x5xx, got ${okCount} / ${err5xx}`);
  });

  // T5: Same phone + service, 10 parallel requests -> 1 x 201, 9 x 409
  await runTest("T5: 10 duplicate parallel requests", async () => {
    const phone = "9876543210";
    const results = await Promise.all(Array.from({ length: 10 }, () => submitLead(phone, 1)));
    const created = results.filter((r) => r.status === 201).length;
    const dupes = results.filter((r) => r.status === 409).length;
    assert(created === 1 && dupes === 9, `Expected 1x201, 9x409 got ${created}, ${dupes}`);
  });

  // T6: Same phone, services 1, 2, 3 -> 3 x 201
  await runTest("T6: Same phone across services 1, 2, 3", async () => {
    const phone = "9876543211";
    const results = await Promise.all([1, 2, 3].map((s) => submitLead(phone, s)));
    const created = results.filter((r) => r.status === 201).length;
    assert(created === 3, `Expected 3x201, got ${created}`);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
