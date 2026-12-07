const request = require("supertest");
const app = require("../server");

const ANNA = { login: "anna.sklep1", password: "demo" }; // user, view+order
const PIOTR = { login: "piotr.sklep2", password: "demo" }; // user, shop s2
const JAN = { login: "jan.sklep1", password: "demo" }; // view only
const MARIA = { login: "maria.manager", password: "demo" }; // manager, manage_*
const ADMIN = { login: "admin", password: "demo" }; // admin

async function tokenFor(credentials) {
  const res = await request(app).post("/api/auth/login").send(credentials);
  expect(res.status).toBe(200);
  return res.body.token;
}

function auth(req, token) {
  return token ? req.set("Authorization", `Bearer ${token}`) : req;
}

describe("dostawcy: uprawnienia manage_suppliers", () => {
  let maria, anna, jan, admin;

  beforeAll(async () => {
    [maria, anna, jan, admin] = await Promise.all([
      tokenFor(MARIA), tokenFor(ANNA), tokenFor(JAN), tokenFor(ADMIN),
    ]);
  });

  it("wymaga logowania przy odczycie listy", async () => {
    const res = await request(app).get("/api/suppliers");
    expect(res.status).toBe(401);
  });

  it("pozwala managerowi i adminowi na odczyt", async () => {
    const [r1, r2] = await Promise.all([
      auth(request(app).get("/api/suppliers"), maria),
      auth(request(app).get("/api/suppliers"), admin),
    ]);
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(Array.isArray(r1.body)).toBe(true);
    expect(r1.body.length).toBeGreaterThan(0);
  });

  it("odmawia dodania dostawcy użytkownikowi i kontu view-only", async () => {
    const body = { name: "Testowy dostawca", contact: "Jan Test", email: "jan@test.pl", products: ["p1"], leadDays: 2 };
    const [r1, r2] = await Promise.all([
      auth(request(app).post("/api/suppliers").send(body), anna),
      auth(request(app).post("/api/suppliers").send(body), jan),
    ]);
    expect(r1.status).toBe(403);
    expect(r2.status).toBe(403);
  });

  it("pozwala managerowi dodać dostawcę i waliduje dane", async () => {
    const bad = await auth(request(app).post("/api/suppliers").send({ name: "X" }), maria);
    expect(bad.status).toBe(400);

    const good = await auth(request(app).post("/api/suppliers").send({
      name: "Dostawca testowy", contact: "Anna Test", email: "anna@test.pl", products: ["p1"], leadDays: 4,
    }), maria);
    expect(good.status).toBe(201);
    expect(good.body.name).toBe("Dostawca testowy");
    expect(good.body.id).toMatch(/^d/);
  });

  it("pozwala adminowi dodać dostawcę", async () => {
    const res = await auth(request(app).post("/api/suppliers").send({
      name: "Admin Supply", contact: "Admin", email: "admin@test.pl", products: [], leadDays: 1,
    }), admin);
    expect(res.status).toBe(201);
  });
});

describe("ustawienia sklepu: zakres i uprawnienie manage_settings", () => {
  let maria, anna, piotr, admin;

  beforeAll(async () => {
    [maria, anna, piotr, admin] = await Promise.all([
      tokenFor(MARIA), tokenFor(ANNA), tokenFor(PIOTR), tokenFor(ADMIN),
    ]);
  });

  it("wymaga logowania", async () => {
    const res = await request(app).get("/api/shop-settings/s1");
    expect(res.status).toBe(401);
  });

  it("pozwala odczytać tylko własny sklep", async () => {
    const own = await auth(request(app).get("/api/shop-settings/s1"), anna);
    expect(own.status).toBe(200);
    expect(own.body.shopId).toBe("s1");

    const foreign = await auth(request(app).get("/api/shop-settings/s2"), anna);
    expect(foreign.status).toBe(403);
  });

  it("odrzuca nieprawidłowy shopId", async () => {
    const res = await auth(request(app).get("/api/shop-settings/niepoprawny"), anna);
    expect(res.status).toBe(400);
  });

  it("odmawia zapisu użytkownikowi bez uprawnienia", async () => {
    const res = await auth(request(app).patch("/api/shop-settings/s1").send({
      cutoffHour: "18:00", deliveryDays: "wtorek", minOrderValue: 100, emailAlerts: true,
    }), anna);
    expect(res.status).toBe(403);
  });

  it("pozwala managerowi zapisać ustawienia własnego sklepu", async () => {
    const res = await auth(request(app).patch("/api/shop-settings/s1").send({
      cutoffHour: "20:00", deliveryDays: "poniedziałek, czwartek", minOrderValue: 175, emailAlerts: false,
    }), maria);
    expect(res.status).toBe(200);
    expect(res.body.cutoffHour).toBe("20:00");
    expect(res.body.minOrderValue).toBe(175);
  });

  it("odmawia managerowi zapisu cudzego sklepu", async () => {
    const res = await auth(request(app).patch("/api/shop-settings/s4").send({
      cutoffHour: "18:00", deliveryDays: "czwartek", minOrderValue: 100, emailAlerts: true,
    }), maria);
    expect(res.status).toBe(403);
  });

  it("waliduje format godziny", async () => {
    const res = await auth(request(app).patch("/api/shop-settings/s1").send({
      cutoffHour: "25:99", deliveryDays: "wtorek", minOrderValue: 100, emailAlerts: true,
    }), maria);
    expect(res.status).toBe(400);
  });

  it("pozwala adminowi zapisać dowolny sklep", async () => {
    const res = await auth(request(app).patch("/api/shop-settings/s4").send({
      cutoffHour: "19:30", deliveryDays: "piątek", minOrderValue: 300, emailAlerts: true,
    }), admin);
    expect(res.status).toBe(200);
    expect(res.body.cutoffHour).toBe("19:30");
  });
});
