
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
const PER_PAGE = 20000;
const MAX_PAGES = 10;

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

// World Bank'dan haqiqiy davlatlar ro'yxatini olish
async function fetchValidCountryCodes() {
  const url = new URL(`${WORLD_BANK_BASE}/country`);

  url.searchParams.set("format", "json");
  url.searchParams.set("per_page", "400");

  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(30000)
  });

  if (!response.ok) {
    throw new Error(
      `World Bank country list error: ${response.status}`
    );
  }

  const data = await response.json();

  if (!Array.isArray(data) || !Array.isArray(data[1])) {
    throw new Error("Invalid World Bank country list response");
  }

  const validCodes = new Set();

  for (const country of data[1]) {
    const code = country.id;
    const region = country.region?.value;

    if (
      code &&
      /^[A-Z]{3}$/.test(code) &&
      region &&
      region !== "Aggregates"
    ) {
      validCodes.add(code);
    }
  }

  if (validCodes.size === 0) {
    throw new Error("No valid country codes received from World Bank");
  }

  return validCodes;
}

// World Bank API'dan bitta sahifani olish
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
      `World Bank HTTP ${response.status}: ${indicator}, page ${page}`
    );
  }

  const payload = await response.json();

  if (!Array.isArray(payload) || !payload[0]) {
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

  return Boolean(
    iso &&
    validCountryCodes.has(iso)
  );
}

// Har bir davlat uchun eng so'nggi mavjud qiymatni tanlash
function latestByCountry(records, validCountryCodes) {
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
    // Haqiqiy davlatlar kodlarini olish
    const validCountryCodes = await fetchValidCountryCodes();

    const indicatorEntries = Object.entries(INDICATORS);

    // 6 ta indikatorni olish
    const fetched = await Promise.all(
      indicatorEntries.map(async ([code]) => {
        const records = await fetchIndicator(code);

        return [
          code,
          latestByCountry(records, validCountryCodes)
        ];
      })
    );

    // Davlatlar bo'yicha umumiy ma'lumotlar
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

    // Indikatorlar haqida ma'lumot
    const indicatorMetadata = {};

    for (const [code, info] of indicatorEntries) {
      indicatorMetadata[code] = info;
    }

    const countryCount = Object.keys(countries).length;

    return jsonResponse({
      success: true,
      source: "World Bank",
      fetchedAt: new Date().toISOString(),
      refreshIntervalSeconds: 3600,

      coverageNote:
        "Latest available observation per country and indicator. Observation years may differ. Missing values are not estimated.",

      validCountryCount: validCountryCodes.size,
      countryCount,

      indicators: indicatorMetadata,
      countries
    });

  } catch (error) {
    console.error("EkoMuammo eco-data error:", error);

    return jsonResponse(
      {
        success: false,
        error: "Environmental data could not be loaded.",
        detail:
          error instanceof Error
            ? error.message
            : "Unknown error"
      },
      502,
      "no-store"
    );
  }
};
