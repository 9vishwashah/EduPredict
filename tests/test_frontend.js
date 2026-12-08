// Run from the EduPredict folder:  node tests/test_frontend.js
// Loads frontend/assets/js/app.js with a tiny fake browser and checks the
// login handling, API calls and HTML escaping against a fake backend.
const fs = require("fs"), path = require("path");
const store = {};
global.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => (store[k] = String(v)), removeItem: (k) => delete store[k] };
global.location = { port: "5000", pathname: "/students.html", search: "", href: "" };
global.document = { readyState: "complete", body: { dataset: { page: "students" } }, documentElement: { getAttribute: () => "light", setAttribute() {} }, querySelector: () => null, querySelectorAll: () => [], addEventListener() {} };
global.window = { EP_NO_INIT: true };
let calls = [];
global.fetch = async (url, opts = {}) => {
  calls.push({ url, opts });
  const ok = (d, s = 200) => ({ ok: s < 400, status: s, json: async () => d });
  if (url === "/api/auth/login") {
    const b = JSON.parse(opts.body);
    return b.password === "demo1234" ? ok({ token: "T1", user: { id: 1, name: "Demo" } }) : ok({ error: "Wrong email or password" }, 401);
  }
  if (url === "/api/students") return opts.headers.Authorization === "Bearer T1" ? ok([{ id: 1 }]) : ok({ error: "Please log in to continue", auth_required: true }, 401);
  return ok({ error: "Not found" }, 404);
};
eval(fs.readFileSync(path.join(__dirname, "..", "frontend", "assets", "js", "app.js"), "utf8"));
const EP = window.EP;
let n = 0;
const eq = (a, b, label) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) { console.log("FAIL", label, JSON.stringify(a), "!=", JSON.stringify(b)); process.exit(1); }
  console.log("PASS", label); n++;
};
(async () => {
  eq(EP.esc('<img src=x onerror="a">'), "&lt;img src=x onerror=&quot;a&quot;&gt;", "HTML is escaped");
  eq([EP.riskFromScore(72), EP.riskFromScore(67), EP.riskFromScore(63), EP.riskFromScore(62.9)], ["Excellent", "Good", "Average", "At Risk"], "risk bands match the backend");
  eq(EP.fmt1(66.66), "66.7", "scores shown with 1 decimal");
  let err = null; try { await EP.API.post("/auth/login", { email: "a", password: "bad" }); } catch (e) { err = e; }
  eq([err.message, err.status, location.href], ["Wrong email or password", 401, ""], "wrong password shows error, no redirect");
  const r = await EP.API.post("/auth/login", { email: "demo@edupredict.local", password: "demo1234" });
  EP.Auth.save(r.token, r.user);
  eq(EP.Auth.loggedIn(), true, "token saved after login");
  eq(await EP.API.get("/students"), [{ id: 1 }], "token sent as Authorization header");
  EP.Auth.save("EXPIRED", r.user);
  try { await EP.API.get("/students"); } catch (e) { err = e; }
  eq([EP.Auth.loggedIn(), location.href.startsWith("login.html?next=students.html")], [false, true], "expired token -> back to login with next page");
  global.fetch = async () => { throw new Error("down"); };
  try { await EP.API.get("/model-info"); } catch (e) { err = e; }
  eq(err.offline, true, "backend down is reported as offline");
  console.log(`\nAll ${n} frontend tests passed.`);
})();
