const test = require("node:test");
const assert = require("node:assert/strict");
const axios = require("axios");
const { geocodePolishAddress } = require("./geocode");

// What ORS gave in production on 28.12.2026, with the fields it was built from. For a text with the town
// at the front it gives nothing, and the tests rely on that.
const ORS = {
  krak: [
    ["locality", "Kraków", "", 50.05265, 19.98735], ["county", "Krakowski", "", 50.14347, 19.91409],
    ["localadmin", "Krakowski Obszar Metropolitalny", "", 50.06586, 20.31203],
    ["venue", "Rejon ulicy Krakowskiej", "Wrocław", 51.08998, 17.06945],
    ["address", "Plac Wszystkich Świętych 5", "Kraków", 50.05916, 19.93562],
  ],
  tarn: [
    ["county", "Tarnowski", "", 50.05449, 20.90527], ["county", "Tarnogórski", "", 50.47264, 18.86265],
    ["locality", "Tarnów", "", 50.01234, 20.98527],
  ],
  łódź: [["region", "Województwo Łódzkie", "", 51.75, 19.5], ["county", "Łódzki Wschodni", "", 51.68616, 19.70098]],
  warszwa: [
    ["venue", "8a.pl Warszwa - Burakowska", "Warszawa", 52.25527, 20.98079],
    ["venue", "Gromada Warszwa Centrum", "Warszawa", 52.23434, 21.01441],
  ],
  "rynek kraków": [
    ["venue", "Rynek Główny", "Kraków", 50.06142, 19.9374], ["venue", "Mały Rynek", "Kraków", 50.06073, 19.93994],
    ["venue", "Rynek Kleparski", "Kraków", 50.06728, 19.94099], ["street", "Rynek", "Mogilany", 49.94279, 19.88563],
  ],
  "krupówki zakopane": [
    ["address", "Krupówki 40", "Zakopane", 49.29285, 19.95621], ["street", "Krupówki", "Zakopane", 49.29604, 19.94971],
  ],
  "krupówki 12 zakopane": [
    ["street", "Krupówki", "Zakopane", 49.29604, 19.94971],
    ["address", "Krupówki 12", "Zakopane", 49.29497, 19.95036],
  ],
  "floriańska kraków": [
    ["venue", "Hostel Residence Floriańska", "Kraków", 50.06266, 19.93936],
    ["street", "Floriańska", "Kraków", 50.06359, 19.94041],
  ],
  "floriańska 5 kraków": [["address", "Floriańska 5", "Kraków", 50.0624, 19.9392]],
  "morskie oko": [
    ["venue", "Schronisko PTTK Morskie Oko", "Bukowina Tatrzańska", 49.20147, 20.07131],
    ["address", "Promenada 4", "Warszawa", 52.2035, 21.03177],
    ["address", "Krupówki 30", "Zakopane", 49.29344, 19.95446],
  ],
  "jezioro solińskie": [["venue", "Jezioro Solińskie", "Solina", 49.37993, 22.46203]],
};

const feature = ([layer, name, locality, lat, lon]) => {
  const [, street, housenumber] = name.match(/^(.*) (\d+\w?)$/) || [];
  return {
    geometry: { coordinates: [lon, lat] },
    properties: {
      layer, name, ...(locality && { locality }),
      ...(layer === "street" && { street: name }), ...(layer === "address" && { street, housenumber }),
    },
  };
};

function mockOrs(t, answer = (text) => (ORS[text] || []).map(feature)) {
  const texts = [];
  t.mock.method(axios, "get", async (url, { params }) => {
    assert.ok(url.endsWith("/autocomplete"), `suggestions must not ask ${url}`);
    texts.push(params.text);
    return { data: { features: await answer(params.text.toLowerCase()) } };
  });
  return texts;
}

const suggest = (address) => geocodePolishAddress({ address, autocomplete: true, orsApiKey: "test-placeholder" });

function metersBetween(a, [lat, lon]) {
  const north = (a.lat - lat) * 111200;
  const east = (a.lon - lon) * 111200 * Math.cos((lat * Math.PI) / 180);
  return Math.hypot(north, east);
}

// Centres are the main squares; elsewhere a point in the middle of the place.
const KRAKOW = [50.0617, 19.9373];
const TARNOW = [50.0128, 20.9882];
const ZAKOPANE = [49.296, 19.9497];
const NOWY_SACZ = [49.6246, 20.6918];
const WARSZAWA = [52.2319, 21.0067];
const EXPECTED = [
  ["krak", "Kraków, woj. małopolskie", KRAKOW],
  ["Kraków", "Kraków, woj. małopolskie", KRAKOW],
  ["krakow", "Kraków, woj. małopolskie", KRAKOW],
  ["Kraku", "Kraków, woj. małopolskie", KRAKOW],
  ["krakuw", "Kraków, woj. małopolskie", KRAKOW],
  ["tarn", "Tarnów, woj. małopolskie", TARNOW],
  ["tarnow", "Tarnów, woj. małopolskie", TARNOW],
  ["Tarnów", "Tarnów, woj. małopolskie", TARNOW],
  ["zak", "Zakopane, powiat tatrzański", ZAKOPANE],
  ["zako", "Zakopane, powiat tatrzański", ZAKOPANE],
  ["Zakopane", "Zakopane, powiat tatrzański", ZAKOPANE],
  ["zakopnae", "Zakopane, powiat tatrzański", ZAKOPANE],
  ["nowy s", "Nowy Sącz, woj. małopolskie", NOWY_SACZ],
  ["nowy sacz", "Nowy Sącz, woj. małopolskie", NOWY_SACZ],
  ["Nowy Sącz", "Nowy Sącz, woj. małopolskie", NOWY_SACZ],
  ["warsz", "Warszawa, woj. mazowieckie", WARSZAWA, 3000],
  ["warszwa", "Warszawa, woj. mazowieckie", WARSZAWA, 3000],
  ["gdań", "Gdańsk, woj. pomorskie", [54.3487, 18.6533], 3000],
  ["wroc", "Wrocław, woj. dolnośląskie", [51.1096, 17.0326], 3000],
  ["pozn", "Poznań, woj. wielkopolskie", [52.4082, 16.9335], 3000],
  ["łódź", "Łódź, woj. łódzkie", [51.7687, 19.4569], 3000],
  ["lodz", "Łódź, woj. łódzkie", [51.7687, 19.4569], 3000],
  ["biel", "Bielsko-Biała, woj. śląskie", [49.8225, 19.0444], 3000],
  ["rzesz", "Rzeszów, woj. podkarpackie", [50.0374, 22.0047], 3000],
  ["Jasło", "Jasło, powiat jasielski", [49.7447, 21.4727], 2000],
  ["krosno", "Krosno, woj. podkarpackie", [49.6937, 21.7655], 2000],
  ["poronin", "Poronin, powiat tatrzański", [49.339, 20.0041], 2000],
  ["bukowina tatrzańska", "Bukowina Tatrzańska, powiat tatrzański", [49.3312, 20.0957], 2000],
  ["białka tatrzańska", "Białka Tatrzańska, powiat tatrzański", [49.3942, 20.105], 2000],
  ["białka suski", "Białka, powiat suski", [49.6938, 19.6717], 2000],
  ["dębno brzeski", "Dębno, powiat brzeski", [49.9613, 20.717], 2000],
  ["Dębno podkarpackie", "Dębno, powiat leżajski", [50.2019, 22.5157], 2000],
  ["nowa wieś szlachecka", "Nowa Wieś Szlachecka, powiat krakowski", [50.027, 19.6973], 2000],
  ["kraków rynek", "Rynek Główny, Kraków", KRAKOW, 200],
  ["rynek kraków", "Rynek Główny, Kraków", KRAKOW, 200],
  ["tarnów rynek", "Rynek, Tarnów", TARNOW, 200],
  ["krupówki zakopane", "Krupówki, Zakopane", ZAKOPANE],
  ["Zakopane Krupówki", "Krupówki, Zakopane", ZAKOPANE],
  ["krupówki 12 zakopane", "Krupówki 12, Zakopane", [49.29497, 19.95036], 50],
  ["zakopane krupówki 12", "Krupówki 12, Zakopane", [49.29497, 19.95036], 50],
  ["Floriańska Kraków", "Floriańska, Kraków", [50.0636, 19.9404]],
  ["kraków floriańska 5", "Floriańska 5, Kraków", [50.0624, 19.9392], 50],
  ["morskie oko", "Morskie Oko (jezioro), powiat tatrzański", [49.1971, 20.0704]],
  ["wawel", "Wawel (szczyt), Kraków", [50.0541, 19.9354]],
  ["giewont", "Wielki Giewont (szczyt), powiat tatrzański", [49.251, 19.9341]],
  ["kraków główny", "Kraków Główny (stacja kolejowa)", [50.0687, 19.9478]],
  ["nowa huta", "Nowa Huta (dzielnica), Kraków", [50.0722, 20.0377], 2000],
  ["przełęcz salmopolska", "Przełęcz Salmopolska", [49.6648, 18.9605]],
  ["jezioro solińskie", "Jezioro Solińskie, Solina", [49.3799, 22.462], 50],
];

for (const [text, name, centre, meters = 500] of EXPECTED) {
  test(`"${text}" gives ${name}`, async (t) => {
    mockOrs(t);
    const results = await suggest(text);
    assert.ok(results[0]?.name.startsWith(name), `first: ${results[0]?.name}`);
    assert.ok(metersBetween(results[0], centre) <= meters, `${Math.round(metersBetween(results[0], centre))} m away`);
    assert.ok(results.every((item) => !/metropolital|^(powiat|gmina|województwo) |^\S+(ski|cki),/i.test(item.name)));
    assert.equal(new Set(results.map((item) => item.name)).size, results.length, "labels differ");
    // Enter without a choice asks without "autocomplete" and with limit 1.
    const [entered] = await geocodePolishAddress({ address: text, limit: 1, orsApiKey: "test-placeholder" });
    assert.deepEqual(entered, results[0]);
  });
}

test("Enter does not ask ORS again for the text just suggested", async (t) => {
  const texts = mockOrs(t);
  await suggest("Wadowice");
  await geocodePolishAddress({ address: "Wadowice", limit: 1, orsApiKey: "test-placeholder" });
  assert.deepEqual(texts, ["Wadowice"]);
});

test("without ORS or its key towns are still suggested, and the failure is not remembered", async (t) => {
  let isDown = true;
  t.mock.method(console, "warn", () => {});
  const texts = mockOrs(t, () => {
    if (isDown) throw Object.assign(new Error("down"), { response: { status: 503 } });
    return [feature(["street", "Limanowska", "Kraków", 50.04, 19.95])];
  });
  assert.match((await suggest("limanow"))[0].name, /^Limanowa, powiat limanowski/);
  isDown = false;
  assert.ok((await suggest("limanow")).some(({ name }) => name === "Limanowska, Kraków"));
  assert.equal(texts.length, 2);
  assert.match((await geocodePolishAddress({ address: "limanow", autocomplete: true }))[0].name, /^Limanowa/);
});

test("a text that only ORS could know reports its failure", async (t) => {
  mockOrs(t, () => { throw Object.assign(new Error("down"), { response: { status: 503 } }); });
  await assert.rejects(suggest("qwertyuiop 7"), /down/);
});

// Nominatim rows as [street, number, town]; ORS suggestions know only the street or the square.
function mockExact(t, houses, streets = []) {
  const asked = [];
  t.mock.method(axios, "get", async (url) => {
    asked.push(url);
    if (url.endsWith("/autocomplete")) return { data: { features: streets.map(feature) } };
    if (url.endsWith("/pelias/v1/search")) return { data: { features: [] } };
    if (houses instanceof Error) throw houses;
    return { data: houses.map(([road, number, city], i) => ({
      lat: 50.0616 + i / 100, lon: 19.9384, class: "building", type: "yes",
      address: { road, house_number: number, city, county: "powiat krakowski" },
    })) };
  });
  return asked;
}

const enter = async (address) =>
  (await geocodePolishAddress({ address, limit: 1, orsApiKey: "test-placeholder" }))[0].name;

const HOUSES = [["Rynek Główny", undefined, "Kraków"], ["Rynek Główny", "1", "Kraków"], ["Rynek Główny", "12", "Kraków"],
  ["Rynek Główny", "12A", "Kraków"], ["Rynek Główny", "14/3", "Kraków"], ["Rynek Główny", "3", "Kraków"]];

for (const [number, expected] of [["12", "12"], ["12a", "12A"], ["12/3", "12"], ["14/3", "14/3"]]) {
  for (const text of [`Kraków Rynek Główny ${number}`, `Rynek Główny ${number}, Kraków`,
    `Rynek Główny ${number}, 31-042 Kraków, woj. małopolskie`]) {
    test(`Enter finds the house in "${text}"`, async (t) => {
      mockExact(t, HOUSES);
      assert.equal(await enter(text), `Rynek Główny ${expected}, Kraków, powiat krakowski`);
    });
  }
}

test("the first suggestion stays when the exact search has no such house, another town or an error", async (t) => {
  t.mock.method(console, "warn", () => {});
  const answers = [[], [["Rynek Główny", "1", "Kraków"]], [["Rynek Główny", "77", "Tarnów"]],
    [["Szewska", "77", "Kraków"]], new Error("down")];
  for (const [i, houses] of answers.entries()) {
    mockExact(t, houses);
    // Extra spaces keep the answers of the previous round out of the cache.
    assert.equal(await enter(`Rynek Główny${" ".repeat(i + 1)}77 Kraków`), "Rynek Główny, Kraków, woj. małopolskie");
    t.mock.restoreAll();
    t.mock.method(console, "warn", () => {});
  }
});

test("a number that belongs to the name is not a house number", async (t) => {
  const names = [["Rondo 308 Dywizjonu", ["Rondo 308 Dywizjonu Kraków", "Kraków Rondo 308 Dywizjonu"]],
    ["plac 3 Maja", ["plac 3 Maja Kraków", "Kraków plac 3 Maja", "Kraków, pl. 3 Maja"]]];
  for (const [name, texts] of names) {
    for (const text of texts) {
      const asked = mockExact(t, [["Maja", "3", "Kraków"], ["Dywizjonu", "308", "Kraków"]],
        [["street", name, "Kraków", 50.07, 20.01]]);
      assert.equal(await enter(text), `${name}, Kraków`, text);
      assert.ok(asked.every((url) => url.endsWith("/autocomplete")), "no exact search needed");
      t.mock.restoreAll();
    }
  }
  mockExact(t, [["plac 3 Maja", "3", "Kraków"], ["plac 3 Maja", "5", "Kraków"]],
    [["street", "plac 3 Maja", "Kraków", 50.07, 20.01]]);
  assert.equal(await enter("Kraków plac 3 Maja 5"), "plac 3 Maja 5, Kraków, powiat krakowski");
});
