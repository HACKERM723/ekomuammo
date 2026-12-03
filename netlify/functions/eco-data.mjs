
const indicators = [
  "SP.POP.TOTL",
  "EN.GHG.CO2.PC.CE.AR5",
  "AG.LND.FRST.ZS"
];

async function fetchAllRecords(indicator) {
  const baseUrl =
    `https://api.worldbank.org/v2/country/all/indicator/${indicator}`;

  const perPage = 20000;

  async function fetchPage(page) {
    const url =
      `${baseUrl}?format=json&per_page=${perPage}&page=${page}`;

    const response = await fetch(url);

    if (!response.ok) {
      throw new Error(`World Bank error: ${indicator}, page ${page}`);
    }

    const data = await response.json();

    if (!Array.isArray(data) || !data[0]) {
      throw new Error(`Invalid World Bank response: ${indicator}`);
    }

    return data;
  }

  const firstPage = await fetchPage(1);
  const totalPages = Number(firstPage[0].pages) || 1;

  const records = Array.isArray(firstPage[1])
    ? [...firstPage[1]]
    : [];

  if (totalPages > 1) {
    const remainingPages = await Promise.all(
      Array.from(
        { length: totalPages - 1 },
        (_, index) => fetchPage(index + 2)
      )
    );

    for (const pageData of remainingPages) {
      if (Array.isArray(pageData[1])) {
        records.push(...pageData[1]);
      }
    }
  }

  return records;
}

export default async () => {
  try {
    const results = await Promise.all(
      indicators.map(async (indicator) => ({
        indicator,
        records: await fetchAllRecords(indicator)
      }))
    );

    const countries = {};

    for (const result of results) {
      for (const record of result.records) {
        const code = record.countryiso3code;
        const year = Number(record.date);

        if (
          !code ||
          record.value === null ||
          record.value === undefined ||
          !Number.isFinite(year) ||
          record.country?.region?.value === "Aggregates"
        ) {
          continue;
        }

        if (!countries[code]) {
          countries[code] = {};
        }

        const previous = countries[code][result.indicator];

        if (!previous || year > Number(previous.year)) {
          countries[code][result.indicator] = {
            value: record.value,
            year: record.date
          };
        }
      }
    }

    return new Response(
      JSON.stringify({
        success: true,
        source: "World Bank",
        lastFetched: new Date().toISOString(),
        countries
      }),
      {
        headers: {
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": "*",
          "Cache-Control": "public, max-age=3600"
        }
      }
    );

  } catch (error) {
    console.error("Eco data error:", error);

    return new Response(
      JSON.stringify({
        success: false,
        error: "Environmental data could not be loaded"
      }),
      {
        status: 500,
        headers: {
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": "*",
          "Cache-Control": "no-store"
        }
      }
    );
  }
};
