const test = require("node:test");
const assert = require("node:assert/strict");
const { parseQuery, scorePlace, tokenize } = require("./placeMatch");
const { moveTownToEnd, searchPlaces } = require("./places");

const place = (name, town = "", importance = 3) =>
  ({ name: tokenize(name), town: tokenize(town), around: [tokenize("krakowski małopolskie")], importance });
const score = (text, item) => scorePlace(parseQuery(text), item)?.score ?? null;

test("a whole name beats its beginning, and the beginning beats a typo", () => {
  const whole = score("krakow", place("Kraków"));
  const beginning = score("krakow", place("Krakowiec"));
  const typo = score("krakuw", place("Kraków"));
  assert.ok(whole > beginning && beginning > typo && typo !== null);
});

test("one wrong, missing, doubled or swapped letter is forgiven, two are not", () => {
  for (const text of ["warszqwa", "warzawa", "warsszawa", "warszwaa"]) {
    assert.ok(scorePlace(parseQuery(text), place("Warszawa"))?.hasTypo, text);
  }
  assert.equal(score("wqrszqwa", place("Warszawa")), null);
  assert.equal(score("korno", place("Krosno")), null);
});

test("every typed word must fit, but a missing house number only lowers the place", () => {
  assert.equal(score("floriańska gdańsk", place("Floriańska", "Kraków")), null);
  assert.equal(score("kraków", place("Floriańska", "Kraków")), null);
  const exact = score("floriańska 5 kraków", place("Floriańska 5", "Kraków"));
  const street = score("floriańska 5 kraków", place("Floriańska", "Kraków"));
  assert.ok(exact > street && street !== null);
  assert.ok(street > score("floriańska 5 kraków", place("Floriańska 51", "Kraków")));
});

test("postcodes and words like ul. or powiat do not matter", () => {
  assert.deepEqual(parseQuery("ul. Floriańska 5, 31-019 Kraków"), ["florianska", "5", "krakow"]);
  assert.deepEqual(parseQuery("Dębno, powiat brzeski, woj. małopolskie"), ["debno", "brzeski", "malopolskie"]);
});

test("only a town at the front goes to the end of the text for ORS", () => {
  const moved = (text) => moveTownToEnd(text, searchPlaces(text));
  assert.equal(moved("Zakopane Krupówki 12"), "Krupówki 12 Zakopane");
  assert.equal(moved("Nowy Sącz, Długosza 5"), "Długosza 5 Nowy Sącz");
  for (const text of ["Krupówki 12 Zakopane", "rynek kraków", "Zielona Góra", "Kraków Główny", "jezioro solińskie",
    "Tarnów, woj. małopolskie"]) {
    assert.equal(moved(text), text);
  }
});

test("a chosen label finds the same place again", () => {
  const texts = ["krak", "tarn", "białka", "dębno", "nowa wieś", "nowa huta", "zakopane", "morskie oko", "wawel",
    "giewont", "kraków główny", "rynek tarnów", "przełęcz", "schronisko"];
  for (const text of texts) {
    for (const { longName, lat, lon } of searchPlaces(text, 6)) {
      const again = searchPlaces(longName, 10);
      const [first] = again;
      assert.ok(Math.abs(first.lat - lat) < 0.03 && Math.abs(first.lon - lon) < 0.04,
        `${longName} gives ${first.longName}`);
    }
  }
});

test("empty and strange texts give nothing and do not fail", () => {
  for (const text of ["", "   ", "?!", "🚲", "qqqqzzzz", "x".repeat(5000)]) {
    assert.deepEqual(searchPlaces(text), []);
  }
});
