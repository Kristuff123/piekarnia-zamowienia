import { useEffect, useState } from "react";
import { useAuth } from "../lib/auth";
import { useT } from "../lib/i18n";
import { SHOPS, PRODUCTS, SALES, ORDERS, STOCK, SUPPLIERS, SHOP_SETTINGS } from "../lib/data";
import type { StockItem, Supplier, ShopSettings } from "../lib/data";
import { apiFetch } from "../lib/api";
import { forecastTotalByWeek, forecastQuality } from "../lib/forecast";
import { abcRows, costRevenueRows, weeklyRevenue } from "../lib/reports";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, LineChart, Line, Legend, ComposedChart } from "recharts";

export default function ManagerDashboard() {
  const { user } = useAuth();
  const { t } = useT();
  const shops = SHOPS.filter((s) => user?.shops.includes(s.id));

  // Korekta magazynu: admin lub rola z uprawnieniem "approve" (zgodnie z API).
  const canAdjustStock = !!user && (user.role === "admin" || user.permissions.includes("approve"));
  const canManageSuppliers = !!user && (user.role === "admin" || user.permissions.includes("manage_suppliers"));
  const canManageSettings = !!user && (user.role === "admin" || user.permissions.includes("manage_settings"));
  const [stock, setStock] = useState<StockItem[]>(STOCK);
  const [adjProduct, setAdjProduct] = useState(PRODUCTS[0]?.id ?? "");
  const [adjDelta, setAdjDelta] = useState("");
  const [adjReason, setAdjReason] = useState("");
  const [adjSaving, setAdjSaving] = useState(false);
  const [adjState, setAdjState] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const [suppliers, setSuppliers] = useState<Supplier[]>(SUPPLIERS);
  const [supName, setSupName] = useState("");
  const [supContact, setSupContact] = useState("");
  const [supEmail, setSupEmail] = useState("");
  const [supLeadDays, setSupLeadDays] = useState("2");
  const [supState, setSupState] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const [settingsShop, setSettingsShop] = useState(shops[0]?.id ?? "s1");
  const [settings, setSettings] = useState<ShopSettings>(SHOP_SETTINGS.find((x) => x.shopId === settingsShop) ?? SHOP_SETTINGS[0]);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsState, setSettingsState] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  useEffect(() => {
    if (!canManageSuppliers) return;
    apiFetch<Supplier[]>("/suppliers").then((d) => { if (d) setSuppliers(d); });
  }, [canManageSuppliers]);

  useEffect(() => {
    if (!canManageSettings) return;
    apiFetch<ShopSettings>(`/shop-settings/${settingsShop}`).then((d) => { if (d) setSettings(d); });
  }, [canManageSettings, settingsShop]);

  const addSupplier = async () => {
    if (!supName.trim() || !supContact.trim() || !supEmail.trim()) {
      setSupState({ kind: "error", text: t("manager.supplier_validate") });
      return;
    }
    const res = await apiFetch<Supplier>("/suppliers", {
      method: "POST",
      body: JSON.stringify({ name: supName.trim(), contact: supContact.trim(), email: supEmail.trim(), products: [], leadDays: Number(supLeadDays) }),
    });
    if (!res) {
      setSupState({ kind: "error", text: t("manager.supplier_error") });
      return;
    }
    setSuppliers((prev) => [...prev, res]);
    setSupName(""); setSupContact(""); setSupEmail(""); setSupLeadDays("2");
    setSupState({ kind: "ok", text: t("manager.supplier_saved", { name: res.name }) });
  };

  const saveSettings = async () => {
    setSettingsSaving(true);
    const res = await apiFetch<ShopSettings>(`/shop-settings/${settingsShop}`, {
      method: "PATCH",
      body: JSON.stringify({
        cutoffHour: settings.cutoffHour,
        deliveryDays: settings.deliveryDays,
        minOrderValue: Number(settings.minOrderValue),
        emailAlerts: settings.emailAlerts,
      }),
    });
    setSettingsSaving(false);
    if (!res) {
      setSettingsState({ kind: "error", text: t("manager.settings_error") });
      return;
    }
    setSettings(res);
    setSettingsState({ kind: "ok", text: t("manager.settings_saved") });
  };

  useEffect(() => {
    if (!canAdjustStock) return;
    apiFetch<StockItem[]>("/stock").then((d) => { if (d) setStock(d); });
  }, [canAdjustStock]);

  const adjustStock = async () => {
    const delta = Number(adjDelta);
    if (!adjProduct || !Number.isFinite(delta) || delta === 0 || !adjReason.trim()) {
      setAdjState({ kind: "error", text: t("manager.stock_validate") });
      return;
    }
    setAdjSaving(true);
    const res = await apiFetch<{ item: StockItem }>("/stock/adjust", {
      method: "POST",
      body: JSON.stringify({ product: adjProduct, delta, reason: adjReason.trim() }),
    });
    setAdjSaving(false);
    if (!res?.item) {
      setAdjState({ kind: "error", text: t("manager.stock_error") });
      return;
    }
    setStock((prev) => prev.map((s) => (s.product === res.item.product ? res.item : s)));
    const name = PRODUCTS.find((p) => p.id === adjProduct)?.name ?? adjProduct;
    setAdjState({ kind: "ok", text: t("manager.stock_saved", { product: name, delta: delta > 0 ? `+${delta}` : String(delta) }) });
    setAdjDelta("");
    setAdjReason("");
  };

  const byShop = shops.map((s) => {
    const sales = SALES.filter((x) => x.shop === s.id);
    return { name: s.name, przychód: sales.reduce((a, b) => a + b.revenue, 0), ilość: sales.reduce((a, b) => a + b.qty, 0), zamówienia: ORDERS.filter((o) => o.shop === s.id).length };
  });

  const totalRev = byShop.reduce((a, b) => a + b.przychód, 0);
  const totalQty = byShop.reduce((a, b) => a + b.ilość, 0);
  const totalOrders = byShop.reduce((a, b) => a + b.zamówienia, 0);

  const byProduct = PRODUCTS.map((p) => {
    const qty = SALES.filter((s) => shops.map((x) => x.id).includes(s.shop) && s.product === p.id).reduce((a, b) => a + b.qty, 0);
    return { name: p.name, ilość: qty };
  }).filter((x) => x.ilość > 0).sort((a, b) => b.ilość - a.ilość).slice(0, 8);

  const shopIds = shops.map((s) => s.id);
  const abc = abcRows(shopIds);
  const costRows = costRevenueRows(shopIds);
  const weekly = weeklyRevenue(shopIds);
  const abcSummary = (["A", "B", "C"] as const).map((cls) => {
    const group = abc.filter((r) => r.class === cls);
    const revenue = group.reduce((a, b) => a + b.revenue, 0);
    return { cls, count: group.length, revenue, share: abc.length ? (revenue / abc.reduce((a, b) => a + b.revenue, 0)) * 100 : 0 };
  });
  const paretoData = abc.map((r) => ({ name: r.name.split(" ")[0], przychód: r.revenue, udział: r.cumulative }));
  const quality = forecastQuality(shopIds);

  const trendData = [
    { d: "Pn", obecny: totalRev * 0.85, poprzedni: totalRev * 0.78 },
    { d: "Wt", obecny: totalRev * 0.92, poprzedni: totalRev * 0.83 },
    { d: "Śr", obecny: totalRev * 0.97, poprzedni: totalRev * 0.88 },
    { d: "Cz", obecny: totalRev * 1.0, poprzedni: totalRev * 0.9 },
    { d: "Pt", obecny: totalRev * 1.08, poprzedni: totalRev * 0.95 },
    { d: "Sb", obecny: totalRev * 1.15, poprzedni: totalRev * 1.02 },
    { d: "Nd", obecny: totalRev * 0.72, poprzedni: totalRev * 0.65 },
  ];

  return (
    <div className="stack">
      <div>
        <h1 className="title">{t("manager.title")}</h1>
        <p className="muted">{t("manager.subtitle", { count: shops.length })}</p>
      </div>

      <div className="grid-3" style={{ gridTemplateColumns: "repeat(4, 1fr)" }}>
        <div className="card">
          <div className="kpi-label">{t("manager.kpi_total_revenue")}</div>
          <div className="kpi" style={{ marginTop: 6 }}>{totalRev.toFixed(0)} zł</div>
          <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>+12% vs poprzedni tydzień</div>
        </div>
        <div className="card">
          <div className="kpi-label">{t("manager.kpi_units_sold")}</div>
          <div className="kpi" style={{ marginTop: 6 }}>{totalQty}</div>
          <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>{byShop.length} sklepów</div>
        </div>
        <div className="card">
          <div className="kpi-label">{t("manager.kpi_orders")}</div>
          <div className="kpi" style={{ marginTop: 6 }}>{totalOrders}</div>
          <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>{t("manager.kpi_this_week")}</div>
        </div>
        <div className="card">
          <div className="kpi-label">{t("manager.kpi_best_shop")}</div>
          <div style={{ marginTop: 6, fontSize: 16, fontWeight: 600 }}>{byShop.slice().sort((a, b) => b.przychód - a.przychód)[0]?.name ?? "-"}</div>
          <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>{t("manager.kpi_by_revenue")}</div>
        </div>
      </div>

      {canAdjustStock && (
        <div className="card">
          <h2 className="section">{t("manager.section_stock")}</h2>
          <div className="row" style={{ gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
            <select
              className="input"
              style={{ width: 240 }}
              value={adjProduct}
              onChange={(e) => setAdjProduct(e.target.value)}
              aria-label={t("manager.stock_product")}
            >
              {PRODUCTS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <input
              className="input"
              type="number"
              step="1"
              placeholder={t("manager.stock_delta")}
              value={adjDelta}
              onChange={(e) => setAdjDelta(e.target.value)}
              style={{ width: 130 }}
              aria-label={t("manager.stock_delta")}
            />
            <input
              className="input"
              placeholder={t("manager.stock_reason")}
              value={adjReason}
              onChange={(e) => setAdjReason(e.target.value)}
              style={{ flex: 1, minWidth: 200 }}
              aria-label={t("manager.stock_reason")}
            />
            <button className="btn btn-primary" onClick={adjustStock} disabled={adjSaving}>
              {adjSaving ? t("manager.stock_saving") : t("manager.stock_apply")}
            </button>
          </div>
          {adjState && (
            <p
              role="status"
              style={{ fontSize: 12, marginTop: 0, marginBottom: 8, color: adjState.kind === "ok" ? "var(--accent)" : "var(--negative)" }}
            >
              {adjState.text}
            </p>
          )}
          <div style={{ overflowX: "auto" }}>
            <table className="table">
              <thead>
                <tr>
                  <th>{t("manager.stock_product")}</th>
                  <th className="num">{t("manager.stock_qty")}</th>
                  <th className="num">{t("manager.stock_min")}</th>
                  <th>{t("manager.stock_location")}</th>
                  <th>{t("manager.stock_expiry")}</th>
                  <th>{t("manager.stock_status")}</th>
                </tr>
              </thead>
              <tbody>
                {stock.map((s) => {
                  const low = s.qty < s.min;
                  return (
                    <tr key={s.product}>
                      <td style={{ fontWeight: 500 }}>{PRODUCTS.find((p) => p.id === s.product)?.name ?? s.product}</td>
                      <td className="num">{s.qty}</td>
                      <td className="num">{s.min}</td>
                      <td>{s.location}</td>
                      <td>{s.expiry ?? "—"}</td>
                      <td style={{ color: low ? "var(--negative)" : "var(--muted)" }}>{low ? t("manager.stock_low") : t("manager.stock_ok")}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="muted" style={{ fontSize: 12, marginTop: 8 }}>{t("manager.stock_hint")}</p>
        </div>
      )}

      {canManageSuppliers && (
        <div className="card">
          <h2 className="section">{t("manager.section_suppliers")}</h2>
          <div className="row" style={{ gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
            <input className="input" placeholder={t("manager.supplier_name")} value={supName} onChange={(e) => setSupName(e.target.value)} style={{ flex: 1, minWidth: 140 }} aria-label={t("manager.supplier_name")} />
            <input className="input" placeholder={t("manager.supplier_contact")} value={supContact} onChange={(e) => setSupContact(e.target.value)} style={{ flex: 1, minWidth: 140 }} aria-label={t("manager.supplier_contact")} />
            <input className="input" type="email" placeholder={t("manager.supplier_email")} value={supEmail} onChange={(e) => setSupEmail(e.target.value)} style={{ flex: 1, minWidth: 180 }} aria-label={t("manager.supplier_email")} />
            <input className="input" type="number" min={0} max={90} placeholder={t("manager.supplier_lead")} value={supLeadDays} onChange={(e) => setSupLeadDays(e.target.value)} style={{ width: 110 }} aria-label={t("manager.supplier_lead")} />
            <button className="btn btn-primary" onClick={addSupplier}>{t("manager.supplier_add")}</button>
          </div>
          {supState && (
            <p role="status" style={{ fontSize: 12, marginTop: 0, marginBottom: 8, color: supState.kind === "ok" ? "var(--accent)" : "var(--negative)" }}>{supState.text}</p>
          )}
          <div style={{ overflowX: "auto" }}>
            <table className="table">
              <thead><tr><th>{t("manager.supplier_name")}</th><th>{t("manager.supplier_contact")}</th><th>{t("manager.supplier_email")}</th><th>{t("manager.supplier_products")}</th><th className="num">{t("manager.supplier_lead")}</th></tr></thead>
              <tbody>
                {suppliers.map((s) => (
                  <tr key={s.id}>
                    <td style={{ fontWeight: 500 }}>{s.name}</td>
                    <td>{s.contact}</td>
                    <td>{s.email}</td>
                    <td>{s.products.map((id) => PRODUCTS.find((p) => p.id === id)?.name ?? id).join(", ") || "—"}</td>
                    <td className="num">{s.leadDays}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {canManageSettings && (
        <div className="card">
          <h2 className="section">{t("manager.section_settings")}</h2>
          <div className="row" style={{ gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
            <select className="input" style={{ width: 220 }} value={settingsShop} onChange={(e) => setSettingsShop(e.target.value)} aria-label={t("manager.settings_shop")}>
              {shops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <input className="input" type="time" value={settings.cutoffHour} onChange={(e) => setSettings({ ...settings, cutoffHour: e.target.value })} aria-label={t("manager.settings_cutoff")} />
            <input className="input" placeholder={t("manager.settings_days")} value={settings.deliveryDays} onChange={(e) => setSettings({ ...settings, deliveryDays: e.target.value })} style={{ flex: 1, minWidth: 160 }} aria-label={t("manager.settings_days")} />
            <input className="input" type="number" min={0} placeholder={t("manager.settings_min")} value={settings.minOrderValue} onChange={(e) => setSettings({ ...settings, minOrderValue: Number(e.target.value) })} style={{ width: 120 }} aria-label={t("manager.settings_min")} />
            <label className="row" style={{ gap: 6, alignItems: "center" }}>
              <input type="checkbox" checked={settings.emailAlerts} onChange={(e) => setSettings({ ...settings, emailAlerts: e.target.checked })} />
              {t("manager.settings_alerts")}
            </label>
            <button className="btn btn-primary" onClick={saveSettings} disabled={settingsSaving}>{settingsSaving ? t("generic.save") + "…" : t("manager.settings_save")}</button>
          </div>
          {settingsState && (
            <p role="status" style={{ fontSize: 12, marginTop: 0, marginBottom: 8, color: settingsState.kind === "ok" ? "var(--accent)" : "var(--negative)" }}>{settingsState.text}</p>
          )}
        </div>
      )}

      <div className="grid-2">
        <div className="card">
          <h2 className="section">{t("manager.section_revenue_by_shop")}</h2>
          <div style={{ height: 260 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={byShop}>
                <CartesianGrid stroke="#f0f1f2" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: "#5d5f60" }} />
                <YAxis tick={{ fontSize: 11, fill: "#5d5f60" }} />
                <Tooltip />
                <Legend />
                <Bar dataKey="przychód" fill="#1b6c80" radius={[4, 4, 0, 0]} />
                <Bar dataKey="ilość" fill="#2f70bb" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div className="card">
          <h2 className="section">{t("manager.section_top_products")}</h2>
          <div style={{ height: 260 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={byProduct} layout="vertical">
                <CartesianGrid stroke="#f0f1f2" horizontal={false} />
                <XAxis type="number" tick={{ fontSize: 11, fill: "#5d5f60" }} />
                <YAxis dataKey="name" type="category" tick={{ fontSize: 10, fill: "#5d5f60" }} width={150} />
                <Tooltip />
                <Bar dataKey="ilość" fill="#a86f0c" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <div className="card">
        <h2 className="section">{t("manager.section_abc")}</h2>
        <div style={{ overflowX: "auto" }}>
          <table className="table">
            <thead><tr><th>{t("manager.abc_class")}</th><th>{t("manager.abc_products")}</th><th className="num">{t("manager.abc_revenue")}</th><th className="num">{t("manager.abc_share")}</th></tr></thead>
            <tbody>
              {abcSummary.map((r) => (
                <tr key={r.cls}>
                  <td style={{ fontWeight: 600 }}>{r.cls}</td>
                  <td>{r.count}</td>
                  <td className="num">{r.revenue.toFixed(0)} zł</td>
                  <td className="num">{r.share.toFixed(1)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="muted" style={{ fontSize: 12, marginTop: 8 }}>{t("manager.abc_hint")}</p>
      </div>

      <div className="card">
        <h2 className="section">{t("manager.section_pareto")}</h2>
        <div style={{ height: 260 }}>
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={paretoData}>
              <CartesianGrid stroke="#f0f1f2" vertical={false} />
              <XAxis dataKey="name" tick={{ fontSize: 10, fill: "#5d5f60" }} />
              <YAxis yAxisId="rev" tick={{ fontSize: 11, fill: "#5d5f60" }} />
              <YAxis yAxisId="pct" orientation="right" domain={[0, 100]} tick={{ fontSize: 11, fill: "#5d5f60" }} />
              <Tooltip />
              <Legend />
              <Bar yAxisId="rev" dataKey="przychód" fill="#1b6c80" radius={[4, 4, 0, 0]} />
              <Line yAxisId="pct" type="monotone" dataKey="udział" stroke="#a86f0c" strokeWidth={2} dot={{ r: 3 }} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
        <p className="muted" style={{ fontSize: 12, marginTop: 8 }}>{t("manager.pareto_hint")}</p>
      </div>

      <div className="card">
        <h2 className="section">{t("manager.section_cost_revenue")}</h2>
        <div style={{ overflowX: "auto" }}>
          <table className="table">
            <thead><tr><th>{t("manager.abc_products")}</th><th className="num">{t("manager.compare_revenue")}</th><th className="num">{t("manager.cost")}</th><th className="num">{t("manager.margin")}</th><th className="num">{t("manager.margin_pct")}</th></tr></thead>
            <tbody>
              {costRows.map((r) => (
                <tr key={r.product}>
                  <td style={{ fontWeight: 500 }}>{r.name}</td>
                  <td className="num">{r.revenue.toFixed(0)} zł</td>
                  <td className="num">{r.cost.toFixed(0)} zł</td>
                  <td className="num">{r.margin.toFixed(0)} zł</td>
                  <td className="num">{r.marginPct.toFixed(1)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="muted" style={{ fontSize: 12, marginTop: 8 }}>{t("manager.cost_hint")}</p>
      </div>

      <div className="card">
        <h2 className="section">{t("manager.section_weekly_revenue")}</h2>
        <div style={{ height: 220 }}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={weekly}>
              <CartesianGrid stroke="#f0f1f2" vertical={false} />
              <XAxis dataKey="date" tick={{ fontSize: 11, fill: "#5d5f60" }} />
              <YAxis tick={{ fontSize: 11, fill: "#5d5f60" }} />
              <Tooltip />
              <Legend />
              <Line type="monotone" dataKey="przychód" stroke="#1b6c80" strokeWidth={2} dot={{ r: 3 }} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="card">
        <h2 className="section">{t("manager.section_period_compare")}</h2>
        <div style={{ height: 220 }}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={trendData}>
              <CartesianGrid stroke="#f0f1f2" vertical={false} />
              <XAxis dataKey="d" tick={{ fontSize: 11, fill: "#5d5f60" }} />
              <YAxis tick={{ fontSize: 11, fill: "#5d5f60" }} />
              <Tooltip />
              <Legend />
              <Line type="monotone" dataKey="obecny" stroke="#1b6c80" strokeWidth={2} dot={{ r: 3 }} />
              <Line type="monotone" dataKey="poprzedni" stroke="#cdced1" strokeWidth={2} strokeDasharray="4 4" dot={{ r: 3 }} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="card">
        <h2 className="section">{t("manager.section_forecast_quality")}</h2>
        <div style={{ overflowX: "auto" }}>
          <table className="table">
            <thead><tr><th>{t("manager.quality_col")}</th><th className="num">MAPE</th><th className="num">WAPE</th></tr></thead>
            <tbody>
              {(() => {
                const q = quality;
                return [
                  { label: t("manager.quality_model"), m: q.model },
                  { label: t("manager.quality_naive"), m: q.naive },
                  { label: t("manager.quality_average"), m: q.average },
                ].map((row) => (
                  <tr key={row.label} style={{ fontWeight: row.label === t("manager.quality_model") ? 600 : 400 }}>
                    <td>{row.label}</td>
                    <td className="num">{row.m.mape.toFixed(1)}%</td>
                    <td className="num">{row.m.wape.toFixed(1)}%</td>
                  </tr>
                ));
              })()}
            </tbody>
          </table>
        </div>
        <p className="muted" style={{ fontSize: 12, marginTop: 8 }}>
          {t("manager.quality_hint", { products: quality.products, periods: quality.periods, verdict: quality.beatsBaseline ? t("manager.quality_better") : t("manager.quality_worse") })}
        </p>
      </div>

      <div className="card">
        <h2 className="section">{t("manager.section_forecast")}</h2>
        <div style={{ height: 220 }}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={forecastTotalByWeek(shops.map((s) => s.id))}>
              <CartesianGrid stroke="#f0f1f2" vertical={false} />
              <XAxis dataKey="date" tick={{ fontSize: 11, fill: "#5d5f60" }} />
              <YAxis yAxisId="qty" tick={{ fontSize: 11, fill: "#5d5f60" }} />
              <YAxis yAxisId="rev" orientation="right" tick={{ fontSize: 11, fill: "#5d5f60" }} />
              <Tooltip />
              <Legend />
              <Line yAxisId="qty" type="monotone" dataKey="qty" name={t("shop.col_qty")} stroke="#1b6c80" strokeWidth={2} dot={{ r: 3 }} />
              <Line yAxisId="rev" type="monotone" dataKey="revenue" name={t("manager.compare_revenue")} stroke="#a86f0c" strokeWidth={2} dot={{ r: 3 }} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="card">
        <h2 className="section">{t("manager.section_shop_compare")}</h2>
        <div style={{ overflowX: "auto" }}>
          <table className="table">
            <thead>
              <tr><th>{t("manager.compare_shop")}</th><th>{t("manager.compare_city")}</th><th className="num">{t("manager.compare_revenue")}</th><th className="num">{t("manager.compare_units")}</th><th className="num">{t("manager.compare_orders")}</th><th className="num">{t("manager.compare_items")}</th></tr>
            </thead>
            <tbody>
              {byShop.map((s) => {
                const sh = shops.find((x) => x.name === s.name)!;
                const items = new Set(SALES.filter((x) => x.shop === sh.id).map((x) => x.product)).size;
                return (
                  <tr key={sh.id}>
                    <td style={{ fontWeight: 500 }}>{sh.name}</td>
                    <td>{sh.city}</td>
                    <td className="num">{s.przychód.toFixed(0)} zł</td>
                    <td className="num">{s.ilość}</td>
                    <td className="num">{s.zamówienia}</td>
                    <td className="num">{items}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
