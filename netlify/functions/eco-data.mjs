
const indicators = [
  "SP.POP.TOTL",
  "EN.GHG.CO2.PC.CE.AR5",
  "AG.LND.FRST.ZS"
];

export default async () => {
  try {
    const results = await Promise.all(
      indicators.map(async (indicator) => {
        const url =
          `https://api.worldbank.org/v2/country/all/indicator/${indicator}?format=json&per_page=20000`;

        const response = await fetch(url);

        if (!response.ok) {
          throw new Error(`World Bank error: ${indicator}`);
        }

        const data = await response.json();

        return {
          indicator,
          records: data[1] || []
        };
      })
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
    return new Response(
      JSON.stringify({
        success: false,
        error: "Environmental data could not be loaded"
      }),
      {
        status: 500,
        headers: {
          "Content-Type": "application/json"
        }
      }
    );
  }
};
