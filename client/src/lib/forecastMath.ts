/**
 * Czysta matematyka prognozy – bez zależności od danych, Reacta i API.
 * Dzięki temu można ją testować i backtestować niezależnie od interfejsu.
 *
 * Model: wygładzanie wykładnicze (poziom) + tłumiony trend z regresji
 * liniowej + sezonowość (mnożnik z zewnątrz) + bufor bezpieczeństwa
 * wyliczony z rozkładu błędów jednokrokowych.
 */

export interface ForecastConfig {
  alpha: number;        // waga ostatniego obserwacji w EMA (0-1)
  trendWindow: number;  // liczba punktów do regresji trendu
  damping: number;      // tłumienie trendu φ (0-1); 1 = brak tłumienia
  maxTrendPct: number;  // maksymalny wkład trendu jako % poziomu
  z: number;            // poziom obsługi: 1.645 ≈ 95%, 2.33 ≈ 99%
  alphaVol: number;     // waga starszych błędów przy liczeniu wariancji
}

export const DEFAULT_CONFIG: ForecastConfig = {
  alpha: 0.35,
  trendWindow: 4,
  damping: 0.85,
  maxTrendPct: 0.25,
  z: 1.645,
  alphaVol: 0.8,
};

export interface ForecastComponents {
  level: number;
  slope: number;          // zmiana poziomu na jeden tydzień (regresja)
  trend: number;          // tłumiona, ograniczona zmiana na jeden krok
  seasonalFactor: number; // mnożnik sezonowy (1 = brak)
  buffer: number;         // bufor bezpieczeństwa z błędów historycznych
  point: number;          // prognoza punktowa
  lower: number;          // dolna granica przedziału
  upper: number;          // górna granica przedziału
}

/** Średnia ważona z ostatnich obserwacji (wygładzanie wykładnicze). */
export function ema(values: number[], alpha = DEFAULT_CONFIG.alpha): number {
  if (values.length === 0) return 0;
  let level = values[0];
  for (let i = 1; i < values.length; i++) {
    level = alpha * values[i] + (1 - alpha) * level;
  }
  return level;
}

/** Nachylenie regresji liniowej na ostatnich `window` punktach (na krok). */
export function linearSlope(values: number[], window = DEFAULT_CONFIG.trendWindow): number {
  const tail = values.slice(Math.max(0, values.length - window));
  const n = tail.length;
  if (n < 2) return 0;
  const meanX = (n - 1) / 2;
  const meanY = tail.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (i - meanX) * (tail[i] - meanY);
    den += (i - meanX) ** 2;
  }
  return den > 0 ? num / den : 0;
}

function clampTrend(slope: number, level: number, cfg: ForecastConfig): number {
  const damped = slope * cfg.damping;
  const limit = Math.max(0, level) * cfg.maxTrendPct;
  return Math.max(-limit, Math.min(limit, damped));
}

/**
 * Błędy jednokrokowe „in-sample” (train -> predict next) z wagami rosnącymi
 * w kierunku teraźniejszości. Zwraca odchylenie standardowe błędu.
 */
export function residualSigma(series: number[], cfg: ForecastConfig): number {
  if (series.length < 3) return 0;
  const residuals: { value: number; weight: number }[] = [];
  for (let cut = 1; cut < series.length; cut++) {
    const train = series.slice(0, cut);
    const level = ema(train, cfg.alpha);
    const trend = clampTrend(linearSlope(train, cfg.trendWindow), level, cfg);
    const predicted = Math.max(0, level + trend);
    residuals.push({ value: series[cut] - predicted, weight: cfg.alphaVol ** (series.length - 1 - cut) });
  }
  const totalW = residuals.reduce((a, r) => a + r.weight, 0);
  const mean = residuals.reduce((a, r) => a + r.value * r.weight, 0) / (totalW || 1);
  const variance =
    residuals.reduce((a, r) => a + r.weight * (r.value - mean) ** 2, 0) / (totalW || 1);
  return Math.sqrt(Math.max(0, variance));
}

/** Rozkłada szereg na komponenty i liczy prognozę z przedziałem ufności. */
export function decompose(
  series: number[],
  seasonalFactor = 1,
  cfg: ForecastConfig = DEFAULT_CONFIG,
  sigmaOverride?: number
): ForecastComponents {
  const level = ema(series, cfg.alpha);
  const slope = linearSlope(series, cfg.trendWindow);
  const trend = clampTrend(slope, level, cfg);
  const sigma = sigmaOverride ?? residualSigma(series, cfg);
  const buffer = sigma * cfg.z;
  const base = Math.max(0, level + trend) * seasonalFactor;
  const point = base + buffer;
  return {
    level,
    slope,
    trend,
    seasonalFactor,
    buffer,
    point,
    lower: Math.max(0, (base - buffer) * seasonalFactor),
    upper: (base + buffer) * seasonalFactor,
  };
}

export interface BacktestResult {
  n: number;
  model: { mape: number; wape: number };
  naive: { mape: number; wape: number };
  average: { mape: number; wape: number };
}

function errorMetrics(pairs: { actual: number; predicted: number }[]) {
  const abs = pairs.reduce((a, p) => a + Math.abs(p.actual - p.predicted), 0);
  const total = pairs.reduce((a, p) => a + p.actual, 0);
  const valid = pairs.filter((p) => p.actual > 0);
  return {
    mape: valid.length ? valid.reduce((a, p) => a + Math.abs(p.actual - p.predicted) / p.actual, 0) / valid.length * 100 : 0,
    wape: total > 0 ? abs / total * 100 : 0,
  };
}

/**
 * Backtest z przesuwnym oknem (rolling origin):
 * uczymy na pierwszych `cut` punktach, przewidujemy punkt `cut`.
 * Porównujemy model z dwoma naiwnymi baseline'ami:
 *   naive  = poprzedni tydzień,
 *   average = średnia z ostatnich 4 tygodni.
 */
export function backtest(
  series: number[],
  cfg: ForecastConfig = DEFAULT_CONFIG,
  minTrain = 3
): BacktestResult {
  const model: { actual: number; predicted: number }[] = [];
  const naive: { actual: number; predicted: number }[] = [];
  const average: { actual: number; predicted: number }[] = [];

  for (let cut = minTrain; cut < series.length; cut++) {
    const train = series.slice(0, cut);
    const actual = series[cut];
    const comp = decompose(train, 1, cfg);
    model.push({ actual, predicted: comp.point });
    naive.push({ actual, predicted: train[train.length - 1] ?? 0 });
    const tail = train.slice(-4);
    average.push({ actual, predicted: tail.reduce((a, b) => a + b, 0) / Math.max(1, tail.length) });
  }

  return {
    n: model.length,
    model: errorMetrics(model),
    naive: errorMetrics(naive),
    average: errorMetrics(average),
  };
}

/** Rekomendacja zamówienia: prognoza z przedziałem, zaokrąglona w górę. */
export function recommendQty(comp: ForecastComponents, available?: number, minQty = 0): number {
  const target = Math.ceil(comp.upper > 0 ? (comp.point + comp.upper) / 2 : comp.point);
  const capped = available === undefined ? target : Math.min(target, Math.max(0, available));
  return Math.max(minQty, capped);
}
