import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";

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
    assert.equal(url.searchParams.get("mrnev"), code === "SP.POP.TOTL" ? "2" : "1");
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
    assert.equal(body.countries.TST["SP.POP.TOTL"].populationTrend.previousYear, "2020");
    assert.ok(body.countries.TST["SP.POP.TOTL"].populationTrend.ratePerSecond > 0);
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

test("o‘zbekcha mamlakat nomlari brauzer tiliga bog‘liq emas", async () => {
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  const names = html.match(/const UZ_COUNTRY_NAMES = .*?;/)?.[0];
  const otherNames = html.match(/const COUNTRY_NAMES = .*?;/)?.[0];
  const localizer = html.match(/const localizedCountryName = [\s\S]*?\n    };/)?.[0];
  assert.ok(names && otherNames && localizer);
  const result = runInNewContext(`${names}\n${otherNames}\n${localizer}\n[localizedCountryName("UZ"), localizedCountryName("DE"), localizedCountryName("RU")]`, {
    currentLang: "uz"
  });
  assert.deepEqual(Array.from(result), ["O‘zbekiston", "Germaniya", "Rossiya"]);
  for (const [language, expected] of [["en","Uzbekistan"], ["ru","Узбекистан"]]) {
    assert.equal(runInNewContext(`${names}\n${otherNames}\n${localizer}\nlocalizedCountryName("UZ")`, {
      currentLang: language
    }), expected);
  }
});

test("mamlakat paneli barcha indikatorlarni chiqaradi", async () => {
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  const panel = html.match(/function renderCountryPanel\(feature\) \{[\s\S]*?\n    }\n\n    const searchInput/)?.[0];
  assert.ok(panel);
  const ids = new Set(Array.from(html.matchAll(/\bid="([^"]+)"/g), match => match[1]));
  const elements = new Map();
  const get = id => {
    assert.ok(ids.has(id), `HTML elementi topilmadi — ${id}`);
    if (!elements.has(id)) elements.set(id, {});
    return elements.get(id);
  };
  const codes = {
    population:"p", surfaceArea:"a", co2:"c", forest:"f", pm25:"m", water:"w", renewable:"r"
  };
  const indicators = Object.fromEntries(Object.values(codes).map(code => [code, {
    unit:"%", name:{uz:code}
  }]));
  const context = {
    $:get, INDICATOR_CODES:codes, indicatorMeta:indicators, currentLang:"uz", selectedFeature:null,
    ecoData:{countryInfo:{UZB:{iso2Code:"UZ"}}},
    isoCode:()=>"UZB", countryName:()=>"O‘zbekiston", localizeRegion:v=>v,
    localizeCapital:v=>v, localizeIncome:v=>v, tr:v=>v, fmt:String,
    escapeHTML:String, valueFor:()=>({value:12,year:"2022"}),
    updateCountryPopulationCounter:()=>{}
  };
  runInNewContext(panel.replace(/\n    const searchInput$/, "") + "\nrenderCountryPanel({properties:{}});", context);
  assert.equal(get("country-name").textContent, "O‘zbekiston");
  assert.ok(get("country-pm").textContent.includes("12"));
  assert.ok(get("country-renewable").textContent.includes("12"));
});

test("Census mavjud bo‘lmaganda World Bank yillik hisoblagichi", async () => {
  const original = globalThis.fetch;
  const fixture = fixtureFetch();
  globalThis.fetch = async input => {
    const url = new URL(input);
    if (url.hostname.includes("census.gov")) throw new Error("Test unavailable");
    if (url.pathname.includes("/country/WLD/")) {
      return Response.json([{pages:1}, [
        {date:"2024", value:1100}, {date:"2023", value:1000}
      ]]);
    }
    return fixture.fetch(input);
  };
  try {
    const { default: handler } = await import("../netlify/functions/eco-data.mjs?world-clock");
    const body = await (await handler(new Request("https://example.test/"))).json();
    assert.equal(body.populationClock.mode, "annual-extrapolation");
    assert.equal(body.populationClock.population, 1100);
    assert.ok(body.populationClock.ratePerSecond > 0);
    assert.equal(body.populationClock.sourceDate, "2024");
  } finally {
    globalThis.fetch = original;
  }
});

test("mamlakat hisoblagichi kamayishni ham ko‘rsatadi", async () => {
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  const counter = html.match(/function updateCountryPopulationCounter\(\) \{[\s\S]*?\n    }/)?.[0];
  assert.ok(counter);
  const elements = {};
  runInNewContext(counter + "\nupdateCountryPopulationCounter();", {
    selectedFeature:{}, INDICATOR_CODES:{population:"p"}, currentLang:"uz",
    valueFor:()=>({value:100, year:"2022", populationTrend:{
      baseTimestamp:1, previousYear:"2020", ratePerSecond:-1
    }}),
    Date:{now:()=>11000}, fmt:value=>String(value),
    $:id=>elements[id] ||= {}
  });
  assert.equal(elements["country-population"].textContent, "90");
  assert.equal(elements["country-population-year"].textContent, "Taxmin · 2020–2022");
});

test("AI javobi Responses formatidan olinadi", async () => {
  const { default: ai } = await import("../netlify/functions/eco-ai.mjs");
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "test-fixture";
  globalThis.fetch = async (_url, options) => {
    const payload = JSON.parse(options.body);
    assert.ok(payload.instructions.includes("Uzbek in Latin script"));
    return Response.json({output:[{
      type:"message", content:[{type:"output_text", text:"Sinov javobi"}]
    }]});
  };
  try {
    const response = await ai(new Request("https://example.test/", {
      method:"POST", body:JSON.stringify({question:"PM2.5 nima?", language:"uz"})
    }));
    assert.equal(response.status, 200);
    assert.equal((await response.json()).answer, "Sinov javobi");
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = originalKey;
  }
});
