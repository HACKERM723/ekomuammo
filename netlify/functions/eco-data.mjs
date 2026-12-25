
const INDICATORS = {
  "SP.POP.TOTL": {
    label: "Population, total",
    unit: "people",
    labelUz: "Aholi soni",
    labelEn: "Population",
    labelRu: "Численность населения",
    source: "World Bank — World Development Indicators"
  },

  "AG.SRF.TOTL.K2": {
    label: "Surface area (sq. km)",
    unit: "km²",
    labelUz: "Umumiy sirt maydoni",
    labelEn: "Surface area",
    labelRu: "Общая площадь поверхности",
    source: "FAO data via World Bank — World Development Indicators"
  },

  "EN.GHG.CO2.PC.CE.AR5": {
    label: "CO2 emissions per capita",
    unit: "t CO2e/person",
    labelUz: "Aholi jon boshiga CO2 chiqindisi",
    labelEn: "CO2 emissions per capita",
    labelRu: "Выбросы CO2 на душу населения",
    source: "World Bank — Climate Change / WDI"
  },

  "AG.LND.FRST.ZS": {
    label: "Forest area (% of land area)",
    unit: "%",
    labelUz: "O'rmonlar maydoni",
    labelEn: "Forest area",
    labelRu: "Площадь лесов",
    source: "World Bank — World Development Indicators"
  },

  "EN.ATM.PM25.MC.M3": {
    label: "PM2.5 annual mean exposure",
    unit: "µg/m³",
    labelUz: "PM2.5 bo'yicha yillik o'rtacha ta'sirlanish",
    labelEn: "Annual mean PM2.5 exposure",
    labelRu: "Среднегодовое воздействие PM2.5",
    source: "World Bank WDI"
  },

  "ER.H2O.FWST.ZS": {
    label: "Level of water stress",
    unit: "%",
    labelUz: "Suv stressi darajasi",
    labelEn: "Level of water stress",
    labelRu: "Уровень водного стресса",
    source: "World Bank WDI — SDG 6.4.2"
  },

  "EG.FEC.RNEW.ZS": {
    label: "Renewable energy consumption",
    unit: "%",
    labelUz: "Qayta tiklanuvchi energiya ulushi",
    labelEn: "Renewable energy consumption",
    labelRu: "Потребление возобновляемой энергии",
    source: "World Bank — World Development Indicators"
  }
};

const WORLD_BANK_BASE = "https://api.worldbank.org/v2";
const PER_PAGE = 1000;
const MAX_PAGES = 10;
const FRESH_MS = 60 * 60 * 1000;
const STALE_MS = 24 * FRESH_MS;
// Netlify instansiyasi qayta ishlatilganda kesh ham saqlanadi.
const resourceCache = new Map();
const pendingResources = new Map();

async function cachedResource(key, load) {
  const previous = resourceCache.get(key);
  const now = Date.now();
  if (previous && now - previous.updatedAt < FRESH_MS) {
    return { data: previous.data, updatedAt: previous.updatedAt, stale: false };
  }
  if (pendingResources.has(key)) return pendingResources.get(key);
  const pending = (async () => {
    try {
      const data = await load();
      const entry = { data, updatedAt: Date.now() };
      resourceCache.set(key, entry);
      return { ...entry, stale: false };
    } catch (error) {
      if (previous && now - previous.updatedAt < STALE_MS) {
        return { ...previous, stale: true };
      }
      throw error;
    }
  })();
  pendingResources.set(key, pending);
  try {
    return await pending;
  } finally {
    pendingResources.delete(key);
  }
}

function jsonResponse(
  body,
  status = 200,
  cache = "public, max-age=3600, s-maxage=3600"
) {
  return new Response(
    status === 204 ? null : JSON.stringify(body),
    {
      status,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
        "Cache-Control": cache
      }
    }
  );
}

// World Bank'dan haqiqiy mamlakatlar ro'yxati va rasmiy metama'lumotlarni olish.
async function fetchCountryCatalog() {
  const url = new URL(`${WORLD_BANK_BASE}/country`);
  url.searchParams.set("format", "json");
  url.searchParams.set("per_page", "400");

  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(30000)
  });

  if (!response.ok) {
    throw new Error(`World Bank country list error: ${response.status}`);
  }

  const data = await response.json();
  if (!Array.isArray(data) || !Array.isArray(data[1])) {
    throw new Error("Invalid World Bank country list response");
  }

  const countryInfo = {};
  for (const country of data[1]) {
    const code = country.id;
    const region = country.region?.value;

    if (
      !code ||
      !/^[A-Z]{3}$/.test(code) ||
      !region ||
      region === "Aggregates"
    ) continue;

    countryInfo[code] = {
      iso2Code: country.iso2Code || null,
      name: country.name || null,
      capitalCity: country.capitalCity || null,
      region,
      incomeLevel: country.incomeLevel?.value || null,
      latitude: country.latitude !== null && country.latitude !== undefined && String(country.latitude).trim() !== "" && Number.isFinite(Number(country.latitude)) ? Number(country.latitude) : null,
      longitude: country.longitude !== null && country.longitude !== undefined && String(country.longitude).trim() !== "" && Number.isFinite(Number(country.longitude)) ? Number(country.longitude) : null
    };
  }

  if (Object.keys(countryInfo).length === 0) {
    throw new Error("No valid country metadata received from World Bank");
  }

  return countryInfo;
}

// Census Bureau World Population Clock. This is an estimate, not a live count.
async function fetchWorldPopulationClock() {
  const url = "https://www.census.gov/popclock/data/population.php";

  try {
    const response = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(5000)
    });

    if (!response.ok) {
      throw new Error(`Census Bureau clock HTTP ${response.status}`);
    }

    const payload = await response.json();
    const world = payload?.world;
    const population = Number(world?.population);
    const lastUpdated = Number(world?.last_updated);
    const rawRate = Number(world?.population_rate);
    const interval = String(world?.rate_interval || "second").toLowerCase();

    if (
      !Number.isFinite(population) || population <= 0 ||
      !Number.isFinite(lastUpdated) || lastUpdated <= 0 ||
      !Number.isFinite(rawRate)
    ) {
      throw new Error("Census Bureau clock returned incomplete world data");
    }

    const divisor = interval.startsWith("minute") ? 60 :
      interval.startsWith("hour") ? 3600 :
      interval.startsWith("day") ? 86400 : 1;

    return {
      population: Math.round(population),
      ratePerSecond: rawRate / divisor,
      lastUpdated,
      sourceDate: world.date || null,
      source: "U.S. Census Bureau — World Population Clock",
      sourceUrl: "https://www.census.gov/popclock/world",
      methodologyUrl: "https://www.census.gov/data/data-tools/population-clock/world-notes.html"
    };
  } catch (error) {
    console.warn("Census Bureau world population clock unavailable:", error);
    return null;
  }
}

// Census ishlamasa, World Bank yillik dunyo qiymatlaridan taxmin olinadi.
async function fetchWorldBankPopulationClock() {
  const url = new URL(`${WORLD_BANK_BASE}/country/WLD/indicator/SP.POP.TOTL`);
  url.searchParams.set("format", "json");
  url.searchParams.set("mrnev", "2");
  url.searchParams.set("per_page", "10");
  const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error("World population data unavailable");
  const payload = await response.json();
  if (!Array.isArray(payload?.[1])) throw new Error("Invalid population data");
  const observations = payload[1]
    .filter(row => row.value != null && Number.isFinite(Number(row.value)) &&
      Number(row.value) > 0 && /^\d{4}$/.test(String(row.date)))
    .sort((a, b) => Number(b.date) - Number(a.date));
  const [latest, previous] = observations;
  if (!latest || !previous || Number(latest.date) <= Number(previous.date)) {
    throw new Error("Two population observations required");
  }
  const timestamp = year => Date.UTC(Number(year), 6, 1) / 1000;
  const lastUpdated = timestamp(latest.date);
  return {
    population: Number(latest.value),
    ratePerSecond: (Number(latest.value) - Number(previous.value)) /
      (lastUpdated - timestamp(previous.date)),
    lastUpdated,
    sourceDate: String(latest.date),
    source: "World Bank — World Development Indicators",
    sourceUrl: "https://data.worldbank.org/indicator/SP.POP.TOTL",
    methodologyUrl: "https://data.worldbank.org/indicator/SP.POP.TOTL",
    mode: "annual-extrapolation"
  };
}

// World Bank API'dan bitta sahifani olish
async function fetchWorldBankPage(indicator, page) {
  const url = new URL(
    `${WORLD_BANK_BASE}/country/all/indicator/${encodeURIComponent(indicator)}`
  );

  url.searchParams.set("format", "json");
  url.searchParams.set("per_page", String(PER_PAGE));
  url.searchParams.set("mrnev", indicator === "SP.POP.TOTL" ? "2" : "1");
  url.searchParams.set("page", String(page));

  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(30000)
  });

  if (!response.ok) {
    throw new Error(
      `World Bank HTTP ${response.status}: ${indicator}, page ${page}`
    );
  }

  const payload = await response.json();

  if (!Array.isArray(payload) || !payload[0] || payload[0].message) {
    throw new Error(
      `Unexpected World Bank response: ${indicator}`
    );
  }

  return payload;
}

// Indikatorning barcha sahifalarini olish
async function fetchIndicator(indicator) {
  const firstPage = await fetchWorldBankPage(indicator, 1);

  const totalPages = Math.max(
    1,
    Number(firstPage[0].pages) || 1
  );

  if (totalPages > MAX_PAGES) {
    throw new Error(
      `Too many pages for ${indicator}: ${totalPages}`
    );
  }

  const records = Array.isArray(firstPage[1])
    ? [...firstPage[1]]
    : [];

  if (totalPages > 1) {
    const remainingPages = await Promise.all(
      Array.from(
        { length: totalPages - 1 },
        (_, index) =>
          fetchWorldBankPage(indicator, index + 2)
      )
    );

    for (const page of remainingPages) {
      if (Array.isArray(page[1])) {
        records.push(...page[1]);
      }
    }
  }

  return records;
}

// Faqat haqiqiy davlat kodlarini qabul qilish
function isCountryRecord(record, validCountryCodes) {
  const iso = record?.countryiso3code;
  return Boolean(iso && validCountryCodes.has(iso));
}

// Har bir davlat uchun eng so'nggi mavjud qiymatni tanlash
function latestByCountry(records, validCountryCodes, includePopulationTrend = false) {
  const latest = {};

  for (const record of records) {
    if (!isCountryRecord(record, validCountryCodes)) {
      continue;
    }

    if (
      record.value === null ||
      record.value === undefined
    ) {
      continue;
    }

    const year = Number(record.date);

    if (!Number.isFinite(year)) {
      continue;
    }

    const iso = record.countryiso3code;
    const previous = latest[iso];

    if (!previous || year > Number(previous.year)) {
      latest[iso] = {
        value: Number(record.value),
        year: String(record.date),
        countryName: record.country?.value || null
      };
    }
  }

  if (includePopulationTrend) {
    const previousYears = {};
    for (const record of records) {
      const iso = record?.countryiso3code;
      const year = Number(record?.date);
      const value = Number(record?.value);
      if (!latest[iso] || record.value == null || !/^\d{4}$/.test(String(record.date)) ||
          !Number.isFinite(value) || value <= 0 || year >= Number(latest[iso].year)) continue;
      if (!previousYears[iso] || year > previousYears[iso].year) {
        previousYears[iso] = { year, value };
      }
    }
    for (const [iso, previous] of Object.entries(previousYears)) {
      const current = latest[iso];
      const baseTimestamp = Date.UTC(Number(current.year), 6, 1) / 1000;
      const previousTimestamp = Date.UTC(previous.year, 6, 1) / 1000;
      if (current.value > 0 && baseTimestamp > previousTimestamp) {
        current.populationTrend = {
          baseTimestamp,
          previousYear: String(previous.year),
          ratePerSecond: (current.value - previous.value) / (baseTimestamp - previousTimestamp)
        };
      }
    }
  }
  return latest;
}

// Asosiy Netlify funksiyasi
export default async (request) => {
  if (request?.method === "OPTIONS") {
    return jsonResponse(null, 204, "no-store");
  }

  if (request?.method && request.method !== "GET") {
    return jsonResponse(
      {
        success: false,
        error: "Method not allowed. Use GET."
      },
      405,
      "no-store"
    );
  }

  try {
    // Rasmiy mamlakat katalogi: poytaxt, mintaqa, daromad toifasi va ISO kodlari.
    const catalog = await cachedResource("catalog", fetchCountryCatalog).catch(() => null);
    const countryInfo = catalog?.data || {};
    const validCountryCodes = new Set(Object.keys(countryInfo));

    const indicatorEntries = Object.entries(INDICATORS);

    // Barcha indikatorlar va Census Bureau global aholi bahosini parallel olish.
    const [results, clockResult] = await Promise.all([
      Promise.allSettled(indicatorEntries.map(async ([code]) => {
        if (!catalog) throw new Error("Country catalog unavailable");
        const result = await cachedResource(code, async () =>
          latestByCountry(await fetchIndicator(code), validCountryCodes, code === "SP.POP.TOTL")
        );
        return [code, result];
      })),
      cachedResource("populationClock", async () => {
        const clock = await fetchWorldPopulationClock();
        return clock || await fetchWorldBankPopulationClock();
      }).catch(() => null)
    ]);

    const fetched = [];
    const sourceStatus = {};
    for (let i = 0; i < results.length; i++) {
      const result = results[i];
      const code = indicatorEntries[i][0];
      if (result.status === "fulfilled") {
        const [, resource] = result.value;
        fetched.push([code, resource.data]);
        sourceStatus[code] = {
          state: resource.stale ? "stale" : "available",
          fetchedAt: new Date(resource.updatedAt).toISOString()
        };
      } else {
        sourceStatus[code] = { state: "unavailable", fetchedAt: null };
      }
    }
    const populationClock = clockResult?.data || null;

    const countries = {};
    for (const [indicatorCode, countryValues] of fetched) {
      for (const [iso3, value] of Object.entries(countryValues)) {
        if (!countries[iso3]) countries[iso3] = {};
        countries[iso3][indicatorCode] = {
          value: value.value,
          year: value.year,
          countryName: value.countryName,
          ...(value.populationTrend ? { populationTrend: value.populationTrend } : {})
        };
      }
    }

    const indicatorMetadata = {};
    for (const [code, info] of indicatorEntries) {
      indicatorMetadata[code] = info;
    }

    const countryCount = Object.keys(countries).length;

    const incomplete = !catalog || catalog.stale || Boolean(clockResult?.stale) ||
      !populationClock || Object.values(sourceStatus).some(s => s.state !== "available");
    return jsonResponse({
      success: true,
      source: "World Bank",
      fetchedAt: new Date().toISOString(),
      refreshIntervalSeconds: 3600,
      sourceStatus,
      catalogStale: Boolean(catalog?.stale),
      catalogUnavailable: !catalog,
      populationClockStale: Boolean(clockResult?.stale),
      coverageNote:
        "Latest available observation per country and indicator. Observation years may differ. Missing values are not estimated.",
      validCountryCount: validCountryCodes.size,
      countryCount,
      indicators: indicatorMetadata,
      countryInfo,
      populationClock,
      countries
    }, 200, incomplete
      ? "public, max-age=60, s-maxage=60"
      : "public, max-age=3600, s-maxage=3600");
  } catch (error) {
    console.error("EcoProblem eco-data error:", error);

    return jsonResponse(
      {
        success: false,
        error: "Environmental data could not be loaded.",
      },
      502,
      "no-store"
    );
  }
};
