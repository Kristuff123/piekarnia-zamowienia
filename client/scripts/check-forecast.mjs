// Testy czystej matematyki prognozy (bez zależności od UI).
// Uruchom: node --experimental-strip-types scripts/check-forecast.mjs
import assert from "node:assert/strict";
import {
  DEFAULT_CONFIG,
  backtest,
  decompose,
  ema,
  linearSlope,
  recommendQty,
  residualSigma,
} from "../src/lib/forecastMath.ts";

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`  ok  ${name}`);
}

// Szereg podobny do mockowego: trend + deterministyczny szum.
const series = [100, 108, 103, 118, 112, 125, 120];
const flat = [50, 50, 50, 50, 50];
const spiky = [10, 10, 10, 10, 10, 500, 10];

console.log("forecastMath");

test("EMA jest średnią ważoną z wagami α(1-α)^n", () => {
  const actual = ema([10, 20, 30], 0.5);
  // 0.5*30 + 0.25*20 + 0.25*10 = 22.5
  assert.equal(actual, 22.5);
});

test("regresja wykrywa trend rosnący i malejący", () => {
  assert.ok(linearSlope([10, 12, 14, 16, 18]) > 1.9);
  assert.ok(linearSlope([18, 16, 14, 12, 10]) < -1.9);
  assert.equal(linearSlope([7, 7, 7, 7]), 0);
});

test("tłumienie + clamp chronią przed pojedynczym skokiem", () => {
  const comp = decompose(spiky, 1, DEFAULT_CONFIG);
  // trend (zmiana na krok) nie może przekroczyć 25% poziomu
  assert.ok(Math.abs(comp.trend) <= comp.level * DEFAULT_CONFIG.maxTrendPct + 1e-9);
  // bufor bezpieczeństwa rośnie przy dużej zmienności
  assert.ok(comp.buffer > decompose(flat, 1, DEFAULT_CONFIG).buffer);
});

test("odchylenie błędu jest dodatnie i rośnie wraz z szumem", () => {
  assert.ok(residualSigma(flat, DEFAULT_CONFIG) >= 0);
  assert.ok(residualSigma(spiky, DEFAULT_CONFIG) > residualSigma(flat, DEFAULT_CONFIG));
});

test("przedział ufności obejmuje prognozę punktową", () => {
  const comp = decompose(series, 1.1, DEFAULT_CONFIG);
  assert.ok(comp.lower <= comp.point && comp.point <= comp.upper);
  assert.ok(comp.upper > comp.lower);
});

test("backtest zwraca metryki modelu i baseline'ów", () => {
  const r = backtest(series, DEFAULT_CONFIG, 3);
  assert.equal(r.n, 4);
  for (const key of ["model", "naive", "average"]) {
    assert.ok(r[key].mape >= 0 && Number.isFinite(r[key].mape));
    assert.ok(r[key].wape >= 0 && Number.isFinite(r[key].wape));
  }
});

test("model pokonuje naiwne baseline'y na danych z trendem", () => {
  const r = backtest(series, DEFAULT_CONFIG, 3);
  assert.ok(r.model.wape <= r.naive.wape, `model ${r.model.wape} > naive ${r.naive.wape}`);
  assert.ok(r.model.wape <= r.average.wape, `model ${r.model.wape} > avg ${r.average.wape}`);
});

test("rekomendacja szanuje stan magazynu i ilość minimalną", () => {
  const comp = decompose(series, 1, DEFAULT_CONFIG);
  assert.ok(recommendQty(comp) > 0);
  assert.equal(recommendQty(comp, 10, 5), 10);
  assert.equal(recommendQty(comp, 1, 5), 5);
  assert.equal(recommendQty(comp, 1000, 0), Math.ceil((comp.point + comp.upper) / 2));
});

console.log(`\n${passed} testów prognozy – OK`);
