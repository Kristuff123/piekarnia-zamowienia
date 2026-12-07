import { PRODUCTS, SALES_HISTORY, SHOPS } from "./data";

export interface ForecastRow {
  product: string;
  name: string;
  currentQty: number;      // ilość w ostatnim tygodniu
  history: number[];       // ilości tygodniowe (najstarsze → najnowsze)
  forecastQty: number;     // prognoza na kolejny tydzień (szt.)
  forecastRevenue: number; // prognoza przychodu na kolejny tydzień (zł)
  trend: number;           // prognoza / aktualne (1.0 = bez zmian)
  seasonalFactor: number;  // mnożnik sezonowy wyliczony dla miesiąca prognozy
}

/**
 * Prognoza popytu na produkty.
 *
 * Model (prosty, deterministyczny, przeznaczony dla środowiska mock):
 *  1. poziom – wygładzenie wykładnicze (α = 0.5) z tygodniowej serii sprzedaży,
 *  2. trend – nachylenie regresji liniowej na ostatnich 4 punktach,
 *  3. sezonowość – mnożnik miesięczny (np. grudzień–styczeń +10–12%),
 *  4. prognoza = poziom × trend × sezonowość, zaokrącona w górę do 0.
 *
 * Nie dąży do precyzji ekonomicznej; służy jako podpowiedź dla użytkownika
 * sklepu i managera przy układaniu regularnych zamówień hurtowych.
 */

// Miesięczne mnożniki sezonowe (przykładowe heurystyki dla piekarni).
const MONTH_FACTOR: Record<number, number> = {
  1: 1.10, // styczeń – poświąteczny szczyt
  2: 1.08,
  3: 1.02,
  4: 0.98,
  5: 0.95,
  6: 0.95,
  7: 1.05, // lato
  8: 1.06,
  9: 1.00,
  10: 1.02,
  11: 1.08,
  12: 1.12, // grudzień – przedświąteczny wzrost
};

export function forecastRows(shopIds?: string[]): ForecastRow[] {
  const weeks = [...new Set(SALES_HISTORY.map((r) => r.date))].sort();
  const targetShops = shopIds ?? SHOPS.map((s) => s.id);
  const priceByProduct = Object.fromEntries(PRODUCTS.map((p) => [p.id, p.price]));
  const nameByProduct = Object.fromEntries(PRODUCTS.map((p) => [p.id, p.name]));
  const grouped = SALES_HISTORY.filter((r) => targetShops.includes(r.shop));

  const products = [...new Set(grouped.map((r) => r.product))];
  return products.map((product) => {
    const weeklyQty = weeks.map((d) => {
      const row = grouped.find((r) => r.product === product && r.date === d);
      return row ? row.qty : 0;
    });
    const currentQty = weeklyQty[weeklyQty.length - 1] ?? 0;

    // poziom: wygładzenie wykładnicze
    let level = weeklyQty[0] ?? 0;
    for (let k = 1; k < weeklyQty.length; k++) {
      level = 0.5 * weeklyQty[k] + 0.5 * level;
    }

    // trend: nachylenie na ostatnich 4 punktach, znormalizowane do poziomu bieżącego
    const tail = weeklyQty.slice(Math.max(0, weeklyQty.length - 4));
    const trendFactor =
      tail.length > 1
        ? 1 +
          ((tail[tail.length - 1] ?? 0) - (tail[0] ?? 0)) /
            Math.max(1, tail.length - 1) /
            Math.max(1, currentQty)
        : 1;

    const latestDate = weeks[weeks.length - 1] ?? "2026-10-28";
    const nextMonth = new Date(latestDate).getMonth() + 2; // miesiąc prognozy (1-12)
    const seasonalFactor = MONTH_FACTOR[nextMonth] ?? 1;

    const forecastQty = Math.max(0, Math.round(level * trendFactor * seasonalFactor));
    const unitPrice = priceByProduct[product] ?? 0;
    const forecastRevenue = Math.round(forecastQty * unitPrice);
    const trend =
      currentQty > 0 ? forecastQty / currentQty : forecastQty > 0 ? 1 : 0;

    return {
      product,
      name: nameByProduct[product] ?? product,
      currentQty,
      history: weeklyQty,
      forecastQty,
      forecastRevenue,
      trend,
      seasonalFactor,
    };
  });
}

export interface ForecastWeek {
  date: string;
  qty: number;
  revenue: number;
}

/** Prognoza łączna (wszystkie produkty) na kolejne 4 tygodnie dla wskazanych sklepów. */
export function forecastTotalByWeek(shopIds?: string[]): ForecastWeek[] {
  const weeks = [...new Set(SALES_HISTORY.map((r) => r.date))].sort();
  const targetShops = shopIds ?? SHOPS.map((s) => s.id);
  const grouped = SALES_HISTORY.filter((r) => targetShops.includes(r.shop));

  const weeklyQty = weeks.map((d) =>
    grouped.filter((r) => r.date === d).reduce((a, b) => a + b.qty, 0)
  );
  const weeklyRevenue = weeks.map((d) =>
    grouped.filter((r) => r.date === d).reduce((a, b) => a + b.revenue, 0)
  );
  const avgPrice = weeklyQty.reduce((a, b) => a + b, 0) > 0
    ? weeklyRevenue.reduce((a, b) => a + b, 0) / weeklyQty.reduce((a, b) => a + b, 0)
    : 0;

  const lastQty = weeklyQty[weeklyQty.length - 1] ?? 0;
  const tail = weeklyQty.slice(Math.max(0, weeklyQty.length - 5));
  const trend = tail.length > 1 ? (tail[tail.length - 1] - tail[0]) / Math.max(1, tail.length - 1) : 0;

  const rows: ForecastWeek[] = [];
  const latest = new Date(weeks[weeks.length - 1] ?? "2026-10-28");
  for (let w = 1; w <= 4; w++) {
    const d = new Date(latest);
    d.setDate(d.getDate() + 7 * w);
    const qty = Math.max(0, lastQty + trend * w);
    rows.push({
      date: d.toISOString().slice(0, 10),
      qty: Math.round(qty),
      revenue: Math.round(qty * avgPrice),
    });
  }
  return rows;
}

export function forecastForProduct(
  productId: string,
  shopIds?: string[]
): ForecastRow | undefined {
  return forecastRows(shopIds).find((r) => r.product === productId);
}
