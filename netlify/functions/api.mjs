// 0930 Coffee Co. - shop API as a Netlify Function. Orders are stored in Netlify Blobs (no database to set up).
import { getStore } from "@netlify/blobs";
import crypto from "node:crypto";

export const config = { path: "/api/*" };

// Optional settings in Netlify > Site configuration > Environment variables:
//   TOKEN_SECRET (any long random text), ADMIN_PASSWORD, STAFF_PASSWORD,
//   RECOVERY_CODE (secret code the owner uses on the "Forgot password" screen)
const SECRET = process.env.TOKEN_SECRET || "change-this-secret-0930";
const ACCOUNTS = {
  admin: { password: process.env.ADMIN_PASSWORD || "1234", role: "Admin" },
  staff: { password: process.env.STAFF_PASSWORD || "staff123", role: "Staff" }
};
const RECOVERY_CODE = process.env.RECOVERY_CODE || "";
const ORDER_START = 1001;
const STATUSES = ["Pending", "Preparing", "Ready", "Completed"];
const PAYMENT_STATUSES = ["Unpaid", "Paid", "Refunded"];

// ---- menu (0930 Coffee Co. printed menu; keep in sync with public/script.js) ----
const same = (price, ...opts) => (opts.length ? opts : [""]).map((o) => [o, price]);
const grp = (c, list) => list.map(([n, o]) => [c, n, o]);
const MENU = [
  ...grp("COFFEE BASED", [
    ["Americano", same(110, "Hot", "Iced")],
    ["Latte", same(130, "Hot", "Iced")],
    ["Flavored Latte", same(150, "Vanilla, Hot", "Vanilla, Iced", "Caramel, Hot", "Caramel, Iced", "Salted Caramel, Hot", "Salted Caramel, Iced", "Butterscotch, Hot", "Butterscotch, Iced")],
    ["Spanish Latte", same(150, "Hot", "Iced")],
    ["Seasalt Spanish Latte", same(160, "Iced")],
    ["Caramel Macchiato", same(150, "Hot", "Iced")]]),
  ...grp("0930 SIGNATURE DRINKS", [
    ["Matcha Ube Latte", same(150)],
    ["Butterscotch Latte", same(150)],
    ["Seasalt Latte", same(160)],
    ["Barista Drink", same(170)],
    ["Biscoff Latte", same(170)],
    ["Einspanner Latte", same(160)],
    ["Salted Honey Latte", same(150)]]),
  ...grp("MATCHA SERIES", [
    ["Matcha Latte", same(150)],
    ["Dirty Matcha", same(160)],
    ["Seasalt Matcha Latte", same(160)],
    ["Strawberry Matcha Latte", same(160)]]),
  ...grp("UBE SERIES", [
    ["Ube Latte", same(150)],
    ["Seasalt Ube Latte", same(160)],
    ["Dirty Ube", same(160)]]),
  ...grp("FRAPPE", [
    ["Caramel Frappe", [["Without Coffee", 150], ["With Coffee", 160]]],
    ["Mocha Frappe", same(160)],
    ["Matcha Frappe", same(160)],
    ["Ube Frappe", same(160)],
    ["Chocolate Frappe", same(160)],
    ["Java Chip Frappe", same(160)],
    ["Strawberries & Cream Frappe", same(170)]]),
  ...grp("NON-COFFEE", [
    ["Oreo Milk", same(140)],
    ["Biscoff Milk", same(160)],
    ["Strawberry Milk", same(160)],
    ["Chocolate", same(150, "Hot", "Iced")],
    ["Milo Dinosaur", same(150)],
    ["Hot Tea", same(100)],
    ["Lemonade", same(120)],
    ["Soda in Can", same(65)],
    ["Water", same(30)]]),
  ...grp("PICA-PICA", [
    ["Potato Chips", same(55, "Cheese", "Garlic")],
    ["Flavored Fries", same(90, "BBQ", "Cheese", "Sour Cream")],
    ["Cheesy Fries", same(95)],
    ["Cheesy Nachos", same(120)],
    ["Cheesy Nachos w/ Pico de Gallo", same(140)],
    ["Chicken Nuggets with Fries", same(175)]]),
  ...grp("CROFFLES", [
    ["Chocolate Croffle", same(130)],
    ["Caramel Croffle", same(130)],
    ["Strawberry Croffle", same(130)],
    ["Oreo Croffle", same(140)],
    ["Biscoff Croffle", same(150)]]),
  ...grp("SANDWICH", [
    ["Grilled Cheese", same(110)],
    ["Tuna", same(120)],
    ["Cheesy Tuna", same(130)],
    ["Ham", same(120)],
    ["Ham & Cheese", same(130)],
    ["Ham & Egg", same(140)],
    ["Cheesy Corned Beef Sandwich", same(175)],
    ["Spam", same(170)],
    ["Spam & Cheese", same(180)],
    ["Spam & Egg", same(190)]]),
  ...grp("PASTA", [
    ["Mac & Cheese", same(110)],
    ["Baked Mac", same(110)],
    ["Aglio Olio", same(130)],
    ["Carbonara", same(160)],
    ["Pesto", same(170)]])
];
const ITEMS = MENU.flatMap(([, name, opts]) => opts.map(([option, price]) => ({
  key: option ? `${name} (${option})` : name, name, option, price })));
const ITEM = new Map(ITEMS.map((i) => [i.key, i]));

// ---- helpers ----
const fail = (status, error) => Object.assign(new Error(error), { status });
const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

const sign = (text) => crypto.createHmac("sha256", SECRET).update(text).digest("base64url");
function makeToken(user, role) {
  const body = Buffer.from(JSON.stringify({ user, role, exp: Date.now() + 12 * 3600e3 })).toString("base64url");
  return body + "." + sign(body);
}
function readToken(req) {
  const [body, sig] = (req.headers.get("x-token") || "").split(".");
  if (!body || !sig) return null;
  const good = Buffer.from(sign(body));
  const given = Buffer.from(sig);
  if (good.length !== given.length || !crypto.timingSafeEqual(good, given)) return null;
  try {
    const t = JSON.parse(Buffer.from(body, "base64url").toString());
    return t.exp > Date.now() ? t : null;
  } catch (e) { return null; }
}
function auth(req, admin = false) {
  const t = readToken(req);
  if (!t) throw fail(401, "Please log in again.");
  if (admin && t.role !== "Admin") throw fail(403, "Only an admin can do this.");
  return t;
}

// ---- storage: one JSON document, saved only if nobody else changed it meanwhile ----
const store = () => getStore({ name: "coffee", consistency: "strong" });
const blank = () => ({ nextOrder: ORDER_START, orders: [], menu: {} });
async function readDb() {
  return (await store().get("db", { type: "json" })) || blank();
}
async function mutate(change) {
  const s = store();
  for (let i = 0; i < 8; i++) {
    const cur = await s.getWithMetadata("db", { type: "json" });
    const db = cur && cur.data ? cur.data : blank();
    const out = change(db);
    const res = await s.setJSON("db", db, cur ? { onlyIfMatch: cur.etag } : { onlyIfNew: true });
    if (!res || res.modified !== false) return out;
  }
  throw fail(503, "The shop is busy. Please try again.");
}

// ---- accounts: first the env/default password; once changed, a salted hash is kept in storage ----
const sha = (x) => crypto.createHash("sha256").update(String(x)).digest();
const safeEq = (a, b) => crypto.timingSafeEqual(sha(a), sha(b));
const hashPw = (pw, salt) => crypto.scryptSync(String(pw), salt, 32).toString("hex");
const okPw = (p) => typeof p === "string" && p.length >= 6 && p.length <= 100;
async function checkPassword(user, pw) {
  const acct = Object.prototype.hasOwnProperty.call(ACCOUNTS, user) ? ACCOUNTS[user] : null;
  if (!acct) return false;
  const stored = ((await store().get("accounts", { type: "json" })) || {})[user];
  if (stored) return safeEq(hashPw(pw, stored.salt), stored.hash);
  return safeEq(pw, acct.password);
}
async function setPassword(user, pw) {
  if (!okPw(pw)) throw fail(400, "The new password must be at least 6 characters.");
  const s = store();
  for (let i = 0; i < 8; i++) {
    const cur = await s.getWithMetadata("accounts", { type: "json" });
    const all = cur && cur.data ? cur.data : {};
    const salt = crypto.randomBytes(16).toString("hex");
    all[user] = { salt, hash: hashPw(pw, salt) };
    const res = await s.setJSON("accounts", all, cur ? { onlyIfMatch: cur.etag } : { onlyIfNew: true });
    if (!res || res.modified !== false) return;
  }
  throw fail(503, "The shop is busy. Please try again.");
}

const priceOf = (db, i) => (db.menu[i.key] && db.menu[i.key].price) || i.price;
const offOf = (db, i) => !!(db.menu[i.key] && db.menu[i.key].off);

export default async (req) => {
  try {
    const path = new URL(req.url).pathname.replace(/^\/api/, "").replace(/\/$/, "");
    const m = req.method;
    const body = ["POST", "PATCH"].includes(m) ? await req.json().catch(() => ({})) : {};
    let r;

    if (m === "GET" && path === "/menu") {
      const db = await readDb();
      return json({ items: ITEMS.map((i) => ({ name: i.name, option_name: i.option || null,
        price: priceOf(db, i), is_available: !offOf(db, i) })) });
    }

    if (m === "POST" && path === "/login") {
      const name = String(body.username || "").trim().toLowerCase();
      if (!(await checkPassword(name, String(body.password || "")))) throw fail(401, "Invalid username or password.");
      return json({ token: makeToken(name, ACCOUNTS[name].role), user: name, role: ACCOUNTS[name].role });
    }

    if (m === "POST" && path === "/password") {          // change your own password
      const t = auth(req);
      if (!(await checkPassword(t.user, String(body.current || "")))) throw fail(403, "Your current password is wrong.");
      await setPassword(t.user, body.next);
      return json({ ok: true });
    }

    if (m === "POST" && path === "/accounts/reset") {    // admin sets a new password for staff (or admin)
      auth(req, true);
      const user = String(body.user || "");
      if (!Object.prototype.hasOwnProperty.call(ACCOUNTS, user)) throw fail(400, "Unknown account.");
      await setPassword(user, body.next);
      return json({ ok: true });
    }

    if (m === "POST" && path === "/forgot") {            // owner recovery code from Netlify settings
      if (!RECOVERY_CODE) throw fail(503, "Password recovery is not set up. The owner must add RECOVERY_CODE in Netlify > Environment variables.");
      const user = String(body.username || "").trim().toLowerCase();
      if (!Object.prototype.hasOwnProperty.call(ACCOUNTS, user)) throw fail(400, "Unknown username.");
      const s = store();
      const lock = (await s.get("recovery", { type: "json" })) || { fails: 0, until: 0 };
      if (lock.until > Date.now()) throw fail(429, `Too many wrong codes. Try again in ${Math.ceil((lock.until - Date.now()) / 60000)} minute(s).`);
      if (!safeEq(String(body.code || ""), RECOVERY_CODE)) {
        lock.fails += 1;
        if (lock.fails >= 5) { lock.fails = 0; lock.until = Date.now() + 15 * 60000; }
        await s.setJSON("recovery", lock);
        throw fail(403, "Wrong recovery code.");
      }
      await setPassword(user, body.next);
      await s.setJSON("recovery", { fails: 0, until: 0 });
      return json({ ok: true });
    }

    if (m === "POST" && path === "/orders") {
      const method = body.method;
      if (!["Cash", "GCash", "Card"].includes(method)) throw fail(400, "Please choose a payment method.");
      if (!Array.isArray(body.items) || !body.items.length || body.items.length > 60) throw fail(400, "Your cart is empty.");
      const id = await mutate((db) => {
        const lines = [];
        let total = 0;
        for (const it of body.items) {
          const item = ITEM.get(it.name);
          const qty = Number(it.qty);
          if (!item || !Number.isInteger(qty) || qty < 1 || qty > 99) throw fail(400, "Unknown item in your cart.");
          if (offOf(db, item)) throw fail(409, `${it.name} is sold out.`);
          lines.push({ name: item.key, qty, price: priceOf(db, item) });
          total += priceOf(db, item) * qty;
        }
        const id = db.nextOrder++;
        db.orders.push({ id, paymentId: id - ORDER_START + 1, customer: String(body.customer || "").trim().slice(0, 60) || "Walk-in",
          created: Date.now(), status: "Pending", method, payStatus: method === "GCash" ? "Paid" : "Unpaid", total, items: lines });
        return id;
      });
      return json({ id });
    }

    if (m === "GET" && (r = path.match(/^\/orders\/(\d+)$/))) {
      const order = (await readDb()).orders.find((o) => o.id === Number(r[1]));
      if (!order) throw fail(404, "Order not found.");
      return json({ order });
    }

    if (m === "GET" && path === "/orders") {
      auth(req);
      return json({ orders: (await readDb()).orders });
    }

    if (m === "PATCH" && (r = path.match(/^\/orders\/(\d+)$/))) {
      auth(req);
      if (!STATUSES.includes(body.status)) throw fail(400, "Invalid status.");
      await mutate((db) => {
        const o = db.orders.find((x) => x.id === Number(r[1]));
        if (o) o.status = body.status;
      });
      return json({ ok: true });
    }

    if (m === "PATCH" && (r = path.match(/^\/orders\/(\d+)\/payment$/))) {
      const t = auth(req);
      if (!PAYMENT_STATUSES.includes(body.payStatus)) throw fail(400, "Invalid payment status.");
      if (body.payStatus === "Refunded" && t.role !== "Admin") throw fail(403, "Only an admin can refund.");
      await mutate((db) => {
        const o = db.orders.find((x) => x.id === Number(r[1]));
        if (o) o.payStatus = body.payStatus;
      });
      return json({ ok: true });
    }

    if (m === "PATCH" && path === "/menu") {
      const t = auth(req);
      const key = body.option ? `${body.name} (${body.option})` : body.name;
      if (!ITEM.has(key)) throw fail(400, "Unknown menu item.");
      if (body.price !== undefined) {
        if (t.role !== "Admin") throw fail(403, "Only an admin can change prices.");
        const p = Math.round(Number(body.price));
        if (!(p >= 1 && p <= 9999)) throw fail(400, "Invalid price.");
      }
      await mutate((db) => {
        const cur = db.menu[key] || {};
        if (body.price !== undefined) cur.price = Math.round(Number(body.price));
        if (body.off !== undefined) cur.off = !!body.off;
        db.menu[key] = cur;
      });
      return json({ ok: true });
    }

    if (m === "POST" && path === "/reset") {
      auth(req, true);
      await mutate((db) => { db.orders = []; db.nextOrder = ORDER_START; });
      return json({ ok: true });
    }

    throw fail(404, "Not found.");
  } catch (e) {
    if (!e.status) console.error(e);
    return json({ error: e.status ? e.message : "Server error" }, e.status || 500);
  }
};
