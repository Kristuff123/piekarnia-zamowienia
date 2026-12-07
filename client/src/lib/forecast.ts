import { MIN_QTY, PRODUCTS, SALES_HISTORY, SHOPS } from "./data";
import {
  DEFAULT_CONFIG,
  backtest,
  decompose,
  type ForecastConfig,
  type ForecastComponents,
} from "./forecastMath";

export interface ForecastRow {
  product: string;
  name: string;
  currentQty: number;      // ilość w ostatnim tygodniu
  history: number[];       // ilości tygodniowe (najstarsze → najnowsze)
  forecastQty: number;     // prognoza punktowa (szt.)
  forecastRevenue: number; // prognozowany przychód (zł)
  trend: number;           // prognoza / aktualne (1.0 = bez zmian)
  seasonalFactor: number;  // mnożnik sezonowy miesiąca
  lower: number;           // dolna granica przedziału 95%
  upper: number;           // górna granica przedziału 95% (używana jako rekomendacja)
  buffer: number;          // bufor bezpieczeństwa ze zmienności błędów
  coldStart: boolean;      // brak historii – prognoza ze średniej kategorii
}

/**
 * Prognoza popytu – warstwa danych.
 *
 * Model matematyczny (EMA + tłumiony trend z regresji + sezonowość + bufor
 * ze zmienności błędów) mieszka w `forecastMath.ts`. Tutaj tylko agregujemy
 * tygodniową historię sprzedaży per sklep/produkt i dobieramy parametry
 * do kategorii produktu.
 */

// Miesięczne mnożniki sezonowe – heurystyka dla piekarni (przy braku danych rocznych).
const MONTH_FACTOR: Record<number, number> = {
  1: 1.10, 2: 1.08, 3: 1.02, 4: 0.98, 5: 0.95, 6: 0.95,
  7: 1.05, 8: 1.06, 9: 1.00, 10: 1.02, 11: 1.08, 12: 1.12,
};

// Różne kategorie → różna zmienność i waga ostatnich obserwacji.
const CATEGORY_CONFIG: Record<string, ForecastConfig> = {
  Pieczywo: { ...DEFAULT_CONFIG, alpha: 0.25, damping: 0.90, maxTrendPct: 0.15, z: 1.645 },
  Cukiernia: { ...DEFAULT_CONFIG, alpha: 0.45, damping: 0.80, maxTrendPct: 0.30, z: 1.96 },
  Napoje: { ...DEFAULT_CONFIG, alpha: 0.35, damping: 0.85, maxTrendPct: 0.25, z: 1.645 },
  Bistro: { ...DEFAULT_CONFIG, alpha: 0.35 },
};

function configFor(productId: string): ForecastConfig {
  const category = PRODUCTS.find((p) => p.id === productId)?.category ?? "";
  return CATEGORY_CONFIG[category] ?? DEFAULT_CONFIG;
}

function seasonalFactorFor(date: string): number {
  const month = new Date(date).getMonth() + 2;
  return MONTH_FACTOR[month > 12 ? month - 12 : month] ?? 1;
}

function weeklySeries(product: string, shops: string[], weeks: string[]): number[] {
  return weeks.map((d) =>
    SALES_HISTORY.filter((r) => r.product === product && r.date === d && shops.includes(r.shop))
      .reduce((a, r) => a + r.qty, 0)
  );
}

function priceOf(product: string): number {
  return PRODUCTS.find((p) => p.id === product)?.price ?? 0;
}

function nameOf(product: string): string {
  return PRODUCTS.find((p) => p.id === product)?.name ?? product;
}

function rowFromComponents(
  product: string,
  currentQty: number,
  history: number[],
  comp: ForecastComponents,
  coldStart: boolean
): ForecastRow {
  const qty = Math.max(0, Math.round(comp.point));
  return {
    product,
    name: nameOf(product),
    currentQty,
    history,
    forecastQty: qty,
    forecastRevenue: Math.round(qty * priceOf(product)),
    trend: currentQty > 0 ? qty / currentQty : qty > 0 ? 1 : 0,
    seasonalFactor: comp.seasonalFactor,
    lower: Math.max(0, Math.round(comp.lower)),
    upper: Math.max(0, Math.round(comp.upper)),
    buffer: Math.round(comp.buffer),
    coldStart,
  };
}

/** Prognoza popytu dla wszystkich produktów z historią (+ zimny start dla produktów z minimum). */
export function forecastRows(shopIds?: string[]): ForecastRow[] {
  const weeks = [...new Set(SALES_HISTORY.map((r) => r.date))].sort();
  const shops = shopIds ?? SHOPS.map((s) => s.id);
  const latest = weeks[weeks.length - 1] ?? "2026-10-28";
  const seasonal = seasonalFactorFor(latest);
  const grouped = SALES_HISTORY.filter((r) => shops.includes(r.shop));
  const withHistory = [...new Set(grouped.map((r) => r.product))];

  const rows = withHistory.map((product) => {
    const history = weeklySeries(product, shops, weeks);
    const comp = decompose(history, seasonal, configFor(product));
    return rowFromComponents(product, history[history.length - 1] ?? 0, history, comp, false);
  });

  // Zimny start: produkty bez sprzedaży, ale z ustawionym minimum w którejś z tych sklepów.
  const minimums = new Set(
    shops.flatMap((shop) => Object.keys(MIN_QTY[shop] ?? {}))
  );
  const missing = [...minimums].filter((id) => !withHistory.includes(id) && PRODUCTS.some((p) => p.id === id));
  if (missing.length) {
    const avgByCategory = new Map<string, number[]>();
    rows.forEach((r) => {
      const cat = PRODUCTS.find((p) => p.id === r.product)?.category ?? "";
      const list = avgByCategory.get(cat) ?? [];
      list.push(r.forecastQty);
      avgByCategory.set(cat, list);
    });
    const allShops = SHOPS.map((x) => x.id);
    const globalQty = (product: string) =>
      weeks.reduce((sum, d) => sum + SALES_HISTORY
        .filter((r) => r.product === product && r.date === d && allShops.includes(r.shop))
        .reduce((a, r) => a + r.qty, 0), 0);
    const totalGlobal = SALES_HISTORY.reduce((a, r) => a + r.qty, 0);
    const totalLocal = SALES_HISTORY.filter((r) => shops.includes(r.shop)).reduce((a, r) => a + r.qty, 0);
    const shopShare = totalGlobal > 0 ? totalLocal / totalGlobal : 0;

    missing.forEach((product) => {
      const cat = PRODUCTS.find((p) => p.id === product)?.category ?? "";
      const values = avgByCategory.get(cat) ?? [];
      const avg = values.length ? values.reduce((a, b) => a + b, 0) / values.length : 1;
      const globalForecast = decompose(
        weeks.map((d) => SALES_HISTORY.filter((r) => r.product === product && r.date === d).reduce((a, r) => a + r.qty, 0)),
        seasonal,
        configFor(product)
      ).point;
      // Jeśli produkt sprzedaje się w innych sklepach – skaluj prognozę udziałem tego sklepu.
      // Jeśli nigdzie go nie ma (nowość) – zimny start ze średniej kategorii.
      const qty = globalQty(product) > 0
        ? Math.max(1, Math.round(globalForecast * shopShare))
        : Math.max(1, Math.round(avg * 0.3));
      const history = weeks.map(() => 0);
      rows.push({
        product,
        name: nameOf(product),
        currentQty: 0,
        history,
        forecastQty: qty,
        forecastRevenue: Math.round(qty * priceOf(product)),
        trend: 1,
        seasonalFactor: seasonal,
        lower: qty,
        upper: qty,
        buffer: 0,
        coldStart: true,
      });
    });
  }

  return rows.sort((a, b) => b.forecastQty - a.forecastQty);
}

export interface ForecastWeek {
  date: string;
  qty: number;
  revenue: number;
  lower: number;
  upper: number;
}

/** Prognoza łączna na 4 tygodnie – suma komponentów produktów z tłumieniem trendu. */
export function forecastTotalByWeek(shopIds?: string[]): ForecastWeek[] {
  const weeks = [...new Set(SALES_HISTORY.map((r) => r.date))].sort();
  const shops = shopIds ?? SHOPS.map((s) => s.id);
  const latest = new Date(weeks[weeks.length - 1] ?? "2026-10-28");
  const rows = forecastRows(shops);

  const level = rows.reduce((a, r) => a + r.forecastQty, 0);
  const slope = rows.reduce((a, r) => a + r.history[r.history.length - 1] - (r.history[r.history.length - 2] ?? r.history[r.history.length - 1]), 0);
  const damping = DEFAULT_CONFIG.damping;
  const avgPrice = rows.length
    ? rows.reduce((a, r) => a + r.forecastRevenue, 0) / Math.max(1, rows.reduce((a, r) => a + r.forecastQty, 0))
    : 0;
  const bufferPerWeek = rows.reduce((a, r) => a + r.buffer, 0);

  return Array.from({ length: 4 }, (_, i) => {
    const d = new Date(latest);
    d.setDate(d.getDate() + 7 * (i + 1));
    const trendSum = slope * ((1 - damping ** (i + 1)) / (1 - damping));
    const qty = Math.max(0, Math.round(level + trendSum + bufferPerWeek));
    const spread = Math.round(bufferPerWeek * (1 + i * 0.25));
    return {
      date: d.toISOString().slice(0, 10),
      qty,
      revenue: Math.round(qty * avgPrice),
      lower: Math.max(0, qty - spread),
      upper: qty + spread,
    };
  });
}

export interface ForecastQuality {
  products: number;
  periods: number;
  model: { mape: number; wape: number };
  naive: { mape: number; wape: number };
  average: { mape: number; wape: number };
  beatsBaseline: boolean;
}

/**
 * Jakość modelu na danych historycznych (rolling-origin backtest).
 * Agregujemy błędy ważone wielkością prognozy produktu.
 */
export function forecastQuality(shopIds?: string[]): ForecastQuality {
  const weeks = [...new Set(SALES_HISTORY.map((r) => r.date))].sort();
  const shops = shopIds ?? SHOPS.map((s) => s.id);
  const grouped = SALES_HISTORY.filter((r) => shops.includes(r.shop));
  const products = [...new Set(grouped.map((r) => r.product))];

  const acc = {
    model: { abs: 0, total: 0, mapeSum: 0, mapeN: 0 },
    naive: { abs: 0, total: 0, mapeSum: 0, mapeN: 0 },
    average: { abs: 0, total: 0, mapeSum: 0, mapeN: 0 },
  };
  let periods = 0;

  products.forEach((product) => {
    const series = weeklySeries(product, shops, weeks);
    const r = backtest(series, configFor(product), 3);
    periods = Math.max(periods, r.n);
    (["model", "naive", "average"] as const).forEach((key) => {
      const weight = series.reduce((a, b) => a + b, 0);
      const m = acc[key];
      m.abs += r[key].wape / 100 * weight;
      m.total += weight;
      m.mapeSum += r[key].mape;
      m.mapeN += 1;
    });
  });

  const metric = (key: keyof typeof acc) => ({
    mape: acc[key].mapeN ? acc[key].mapeSum / acc[key].mapeN : 0,
    wape: acc[key].total ? (acc[key].abs / acc[key].total) * 100 : 0,
  });

  const model = metric("model");
  const naive = metric("naive");
  const average = metric("average");
  return {
    products: products.length,
    periods,
    model,
    naive,
    average,
    beatsBaseline: model.wape <= Math.min(naive.wape, average.wape),
  };
}

export function forecastForProduct(productId: string, shopIds?: string[]): ForecastRow | undefined {
  return forecastRows(shopIds).find((r) => r.product === productId);
}
