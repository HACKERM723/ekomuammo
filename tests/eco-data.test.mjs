import test from "node:test";
import assert from "node:assert/strict";

// Faqat test uchun sun’iy javoblar. Ishlab chiqarish ma’lumotlariga qo‘shilmaydi.
function fixtureFetch({ failedIndicator = null } = {}) {
  const calls = [];
  const fetch = async input => {
    const url = new URL(input);
    calls.push(url);
    if (url.hostname.includes("census.gov")) {
      return Response.json({ world: {
        population: 1000, last_updated: 1700000000,
        population_rate: 1, rate_interval: "second"
      } });
    }
    if (url.pathname.endsWith("/country")) {
      return Response.json([{}, [{
        id: "TST", iso2Code: "TS", name: "Test country",
        region: { value: "Test region" }
      }]]);
    }
    const code = url.pathname.split("/").at(-1);
    if (code === failedIndicator) throw new Error("Test upstream unavailable");
    assert.equal(url.searchParams.get("mrnev"), "1");
    return Response.json([{ pages: 1 }, [
      { countryiso3code: "TST", date: "2022", value: 12, country: { value: "Test country" } },
      { countryiso3code: "TST", date: "2020", value: 9 },
      { countryiso3code: "WLD", date: "2022", value: 100 }
    ]]);
  };
  return { fetch, calls };
}

test("qisman natija va issiq kesh", async () => {
  const original = globalThis.fetch;
  const fixture = fixtureFetch({ failedIndicator: "AG.LND.FRST.ZS" });
  globalThis.fetch = fixture.fetch;
  try {
    const { default: handler } = await import("../netlify/functions/eco-data.mjs?partial");
    const response = await handler(new Request("https://example.test/"));
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.sourceStatus["AG.LND.FRST.ZS"].state, "unavailable");
    assert.equal(body.countries.TST["SP.POP.TOTL"].year, "2022");
    assert.equal(body.countries.WLD, undefined);
    assert.equal(body.populationClock.population, 1000);
    const count = fixture.calls.length;
    await handler(new Request("https://example.test/"));
    assert.equal(fixture.calls.length, count + 1);
  } finally {
    globalThis.fetch = original;
  }
});

test("parallel so‘rovlar va vaqtincha eskirgan kesh", async () => {
  const originalFetch = globalThis.fetch;
  const originalNow = Date.now;
  const fixture = fixtureFetch();
  let now = originalNow();
  Date.now = () => now;
  globalThis.fetch = fixture.fetch;
  try {
    const { default: handler } = await import("../netlify/functions/eco-data.mjs?stale");
    const request = () => new Request("https://example.test/");
    const responses = await Promise.all([handler(request()), handler(request())]);
    assert.equal(responses[0].status, 200);
    assert.equal(responses[1].status, 200);
    assert.equal(fixture.calls.length, 9); // katalog, 7 indikator, hisoblagich
    now += 61 * 60 * 1000;
    globalThis.fetch = async () => { throw new Error("Test upstream unavailable"); };
    const body = await (await handler(request())).json();
    assert.equal(body.catalogStale, true);
    assert.equal(body.sourceStatus["SP.POP.TOTL"].state, "stale");
    assert.equal(body.countries.TST["SP.POP.TOTL"].value, 12);
    now += 24 * 60 * 60 * 1000;
    const expired = await (await handler(request())).json();
    assert.equal(expired.catalogUnavailable, true);
    assert.deepEqual(expired.countries, {});
  } finally {
    globalThis.fetch = originalFetch;
    Date.now = originalNow;
  }
});
