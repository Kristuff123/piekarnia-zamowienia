import { PRODUCTS, SALES_HISTORY, SHOPS } from "./data";

/**
 * Raporty dla panelu managera – liczone z tygodniowej historii sprzedaży.
 * Wszystkie dane są mockowe i deterministyczne.
 */

export interface AbcRow {
  product: string;
  name: string;
  revenue: number;
  share: number;      // % udziału w przychodzie
  cumulative: number; // % skumulowanego udziału (do wykresu Pareto)
  class: "A" | "B" | "C";
}

export const COST_RATE = 0.6; // koszt = 60% przychodu (zgodnie z panelem admina)

/** Klasy ABC wg skumulowanego przychodu: A ≤ 80%, B ≤ 95%, C > 95%. */
export function abcRows(shopIds?: string[]): AbcRow[] {
  const target = shopIds ?? SHOPS.map((s) => s.id);
  const rows = SALES_HISTORY.filter((r) => target.includes(r.shop));
  const revenueByProduct = new Map<string, number>();
  rows.forEach((r) => revenueByProduct.set(r.product, (revenueByProduct.get(r.product) ?? 0) + r.revenue));

  const sorted = [...revenueByProduct.entries()]
    .map(([product, revenue]) => ({ product, revenue, name: PRODUCTS.find((p) => p.id === product)?.name ?? product }))
    .sort((a, b) => b.revenue - a.revenue);
  const total = sorted.reduce((a, b) => a + b.revenue, 0);

  let cumulative = 0;
  return sorted.map((r) => {
    const share = total > 0 ? (r.revenue / total) * 100 : 0;
    cumulative += share;
    const cls: AbcRow["class"] = cumulative <= 80 ? "A" : cumulative <= 95 ? "B" : "C";
    return { ...r, share, cumulative, class: cls };
  });
}

export interface CostRevenueRow {
  product: string;
  name: string;
  revenue: number;
  cost: number;
  margin: number;
  marginPct: number;
}

/** Raport koszt–przychód (koszt = 60% przychodu, marża = 40%). */
export function costRevenueRows(shopIds?: string[]): CostRevenueRow[] {
  return abcRows(shopIds).map((r) => {
    const cost = r.revenue * COST_RATE;
    const margin = r.revenue - cost;
    return {
      product: r.product,
      name: r.name,
      revenue: r.revenue,
      cost,
      margin,
      marginPct: r.revenue > 0 ? (margin / r.revenue) * 100 : 0,
    };
  });
}

/** Tygodniowy przychód z historii – do wykresu trendu (dane realne z mocka). */
export function weeklyRevenue(shopIds?: string[]): { date: string; przychód: number; ilość: number }[] {
  const target = shopIds ?? SHOPS.map((s) => s.id);
  const dates = [...new Set(SALES_HISTORY.map((r) => r.date))].sort();
  const rows = SALES_HISTORY.filter((r) => target.includes(r.shop));
  return dates.map((date) => {
    const week = rows.filter((r) => r.date === date);
    return {
      date,
      przychód: week.reduce((a, b) => a + b.revenue, 0),
      ilość: week.reduce((a, b) => a + b.qty, 0),
    };
  });
}
