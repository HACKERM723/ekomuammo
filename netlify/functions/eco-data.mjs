
const INDICATORS = {
  "SP.POP.TOTL": {
    label: "Population, total",
    unit: "people",
    labelUz: "Aholi soni",
    labelEn: "Population",
    labelRu: "Численность населения",
    source: "World Bank — World Development Indicators"
  },
  "EN.GHG.CO2.PC.CE.AR5": {
    label: "CO₂ emissions per capita",
    unit: "t CO₂e/person",
    labelUz: "Aholi jon boshiga CO₂ chiqindisi",
    labelEn: "CO₂ emissions per capita",
    labelRu: "Выбросы CO₂ на душу населения",
    source: "World Bank — Climate Change / WDI"
  },
  "AG.LND.FRST.ZS": {
    label: "Forest area (% of land area)",
    unit: "%",
    labelUz: "O‘rmonlar maydoni",
    labelEn: "Forest area",
    labelRu: "Площадь лесов",
    source: "World Bank — World Development Indicators"
  },
  "EN.ATM.PM25.MC.M3": {
    label: "PM2.5 air pollution, mean annual exposure",
    unit: "µg/m³",
    labelUz: "PM2.5 bo‘yicha yillik o‘rtacha ta’sirlanish",
    labelEn: "Annual mean PM2.5 exposure",
    labelRu: "Среднегодовое воздействие PM2.5",
    source: "World Bank WDI (GBD estimates)"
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
    label: "Renewable energy consumption (% of total final energy consumption)",
    unit: "%",
    labelUz: "Qayta tiklanuvchi energiya ulushi",
    labelEn: "Renewable energy consumption",
    labelRu: "Потребление возобновляемой энергии",
    source: "World Bank — World Development Indicators"
  }
};

const WORLD_BANK_BASE = "https://api.worldbank.org/v2";
const PER_PAGE = 20000;
const MAX_PAGES = 10;

function jsonResponse(
  body,
  status = 200,
  cache = "public, max-age=3600, s-maxage=3600"
) {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Cache-Control": cache
    }
  });
}

async function fetchWorldBankPage(indicator, page) {
  const url = new URL(
    `${WORLD_BANK_BASE}/country/all/indicator/${encodeURIComponent(indicator)}`
  );

  url.searchParams.set("format", "json");
  url.searchParams.set("per_page", String(PER_PAGE));
  url.searchParams.set("page", String(page));

  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(30000)
  });

  if (!response.ok) {
    throw new Error(
      `World Bank HTTP ${response.status} for ${indicator}, page ${page}`
    );
  }

  const payload = await response.json();

  if (
    !Array.isArray(payload) ||
    !payload[0] ||
    !Array.isArray(payload[1])
  ) {
    throw new Error(
      `Unexpected World Bank response for ${indicator}, page ${page}`
    );
  }

  return payload;
}

async function fetchIndicator(indicator) {
  const first = await fetchWorldBankPage(indicator, 1);
  const totalPages = Math.max(1, Number(first[0].pages) || 1);

  if (totalPages > MAX_PAGES) {
    throw new Error(
      `World Bank returned ${totalPages} pages for ${indicator}; safety limit is ${MAX_PAGES}`
    );
  }

  const pages = [first];

  if (totalPages > 1) {
    const remaining = await Promise.all(
      Array.from({ length: totalPages - 1 }, (_, i) =>
        fetchWorldBankPage(indicator, i + 2)
      )
    );

    pages.push(...remaining);
  }

  const records = [];

  for (const page of pages) {
    if (Array.isArray(page[1])) {
      records.push(...page[1]);
    }
  }

  return records;
}

function isCountryRecord(record) {
  const iso = record?.countryiso3code;
  const region = record?.country?.region?.value;

  return Boolean(
    iso &&
    iso !== "WLD" &&
    iso !== "INX" &&
    region &&
    region !== "Aggregates"
  );
}

function latestByCountry(records) {
  const latest = {};

  for (const record of records) {
    if (!isCountryRecord(record)) continue;

    if (record.value === null || record.value === undefined) {
      continue;
    }

    const year = Number(record.date);

    if (!Number.isFinite(year)) continue;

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

  return latest;
}

export default async (request) => {
  if (request?.method === "OPTIONS") {
    return jsonResponse({ success: true }, 204, "no-store");
  }

  if (request && request.method && request.method !== "GET") {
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
    const indicatorEntries = Object.entries(INDICATORS);

    const fetched = await Promise.all(
      indicatorEntries.map(async ([code]) => {
        const records = await fetchIndicator(code);

        return [code, latestByCountry(records)];
      })
    );

    const countries = {};

    for (const [indicatorCode, countryValues] of fetched) {
      for (const [iso3, value] of Object.entries(countryValues)) {
        if (!countries[iso3]) {
          countries[iso3] = {};
        }

        countries[iso3][indicatorCode] = {
          value: value.value,
          year: value.year,
          countryName: value.countryName
        };
      }
    }

    const indicatorMetadata = {};

    for (const [code, info] of indicatorEntries) {
      indicatorMetadata[code] = info;
    }

    return jsonResponse({
      success: true,
      source: "World Bank",
      fetchedAt: new Date().toISOString(),
      refreshIntervalSeconds: 3600,
      coverageNote:
        "Latest available observation per country and indicator. The latest year differs by indicator and country. Missing values are not estimated.",
      indicators: indicatorMetadata,
      countryCount: Object.keys(countries).length,
      countries
    });
  } catch (error) {
    console.error("EkoMuammo eco-data error:", error);

    return jsonResponse(
      {
        success: false,
        error:
          "Environmental data could not be loaded from the official data source.",
        detail:
          error instanceof Error ? error.message : "Unknown error"
      },
      502,
      "no-store"
    );
  }
};
