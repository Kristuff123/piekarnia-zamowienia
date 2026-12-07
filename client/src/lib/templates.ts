import type { OrderTemplate } from "./data";

const STORAGE_KEY = "order_templates";

/**
 * Szablony zamówień zapisane w localStorage (dane mockowe, bez API).
 * Dzięki temu przetrwają odświeżenie strony i zamknięcie przeglądarki.
 * Dostęp sąsiedzki: szablony są współdzielone w ramach sklepu (pole `shop`).
 */

const DEMO_TEMPLATES: OrderTemplate[] = [
  {
    id: "t-demo-1",
    shop: "s1",
    user: "u1",
    name: "Tygodniowe pieczywo i pączki",
    createdAt: "2026-10-28 08:00",
    lines: [
      { kind: "product", ref: "p1", label: "Chleb pszenny 500g", qty: 120, unitPrice: 4.5 },
      { kind: "product", ref: "p6", label: "Pączek z różą", qty: 90, unitPrice: 3.5 },
      { kind: "product", ref: "p4", label: "Ciasto szarlotka", qty: 8, unitPrice: 38 },
    ],
  },
  {
    id: "t-demo-2",
    shop: "s2",
    user: "u2",
    name: "Bułki na weekend",
    createdAt: "2026-10-28 09:15",
    lines: [
      { kind: "product", ref: "p3", label: "Bułka kajzerka", qty: 200, unitPrice: 0.9 },
      { kind: "product", ref: "p1", label: "Chleb pszenny 500g", qty: 60, unitPrice: 4.5 },
    ],
  },
  {
    id: "t-demo-3",
    shop: "s3",
    user: "u3",
    name: "Kawa i chleb dla kawiarni",
    createdAt: "2026-10-28 10:30",
    lines: [
      { kind: "product", ref: "p1", label: "Chleb pszenny 500g", qty: 150, unitPrice: 4.5 },
      { kind: "product", ref: "p8", label: "Kawa ziarnista 1kg", qty: 12, unitPrice: 52 },
    ],
  },
];

const cloneTemplates = (list: OrderTemplate[]): OrderTemplate[] =>
  list.map((t) => ({ ...t, lines: t.lines.map((l) => ({ ...l })) }));

/** Wczytuje szablony z localStorage; przy braku zapisu zwraca szablony demo. */
export function loadTemplates(): OrderTemplate[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return cloneTemplates(DEMO_TEMPLATES);
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return cloneTemplates(DEMO_TEMPLATES);
    return parsed.filter(
      (t): t is OrderTemplate =>
        !!t && typeof t.id === "string" && typeof t.shop === "string" && typeof t.name === "string" && Array.isArray(t.lines)
    );
  } catch {
    return cloneTemplates(DEMO_TEMPLATES);
  }
}

/** Zapisuje listę szablonów; zwraca false, gdy localStorage jest niedostępne. */
export function persistTemplates(list: OrderTemplate[]): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}
