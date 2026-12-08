/* =========================================================
   EduPredict — shared application script (used by every page)
   Layout, theme, login, API calls and one controller per page.
   Every number shown comes from the Flask backend (database + trained model).
   ========================================================= */

(function () {
  "use strict";

  /* ---------------- helpers ---------------- */
  const $ = (sel, ctx) => (ctx || document).querySelector(sel);
  const $$ = (sel, ctx) => Array.from((ctx || document).querySelectorAll(sel));
  const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
  const esc = (v) =>
    v === null || v === undefined ? "" : String(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const toDate = (d) => new Date(/Z|[+-]\d\d:\d\d$/.test(d) ? d : d + "Z"); // backend sends UTC without "Z"
  const fmtDate = (d) => toDate(d).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
  const fmtDateTime = (d) => toDate(d).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const fmt1 = (n) => (n === null || n === undefined || isNaN(n) ? "–" : (Math.round(n * 10) / 10).toString());
  const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
  const qs = (name) => new URLSearchParams(location.search).get(name);
  const signed = (n) => (n > 0 ? "+" : "") + fmt1(n);

  const SUBJECTS = ["Mathematics", "Physics", "Computer Science", "English", "Chemistry", "Economics"];
  const CLASSES = ["Semester 3 - Section A", "Semester 4 - Section B", "Semester 5 - Section A", "Semester 6 - Section B", "Semester 5 - Section C"];
  const RISK_LEVELS = ["Excellent", "Good", "Average", "At Risk"];
  const INPUT_FIELDS = ["attendance", "previous_score", "study_hours", "tutoring_sessions", "access_to_resources"];

  function riskFromScore(score) {
    if (score >= 72) return "Excellent";
    if (score >= 67) return "Good";
    if (score >= 63) return "Average";
    return "At Risk";
  }
  function riskBadgeClass(risk) {
    return { Excellent: "badge-success", Good: "badge-teal", Average: "badge-warning", "At Risk": "badge-danger" }[risk] || "badge-primary";
  }
  const riskBadge = (risk) => `<span class="badge ${riskBadgeClass(risk)}">${esc(risk || "Unrated")}</span>`;

  /* ---------------- navigation config ---------------- */
  const NAV_ITEMS = [
    { page: "home", href: "index.html", icon: "fa-house", label: "Home" },
    { page: "dashboard", href: "dashboard.html", icon: "fa-gauge-high", label: "Dashboard" },
    { page: "predict", href: "predict.html", icon: "fa-bullseye", label: "Predict Performance" },
    { page: "analytics", href: "analytics.html", icon: "fa-chart-line", label: "Analytics" },
    { page: "students", href: "students.html", icon: "fa-user-graduate", label: "Students" },
    { page: "model-info", href: "model-info.html", icon: "fa-robot", label: "Model Information" },
    { page: "history", href: "history.html", icon: "fa-clock-rotate-left", label: "Prediction History" },
    { page: "settings", href: "settings.html", icon: "fa-gear", label: "Settings" },
    { page: "contact", href: "contact.html", icon: "fa-envelope", label: "Contact" },
  ];
  const PAGE_META = {
    dashboard: { title: "Dashboard", sub: "Live snapshot of students, predictions and risk" },
    predict: { title: "Predict Performance", sub: "Generate an exam score prediction for a student" },
    analytics: { title: "Analytics", sub: "Class-wise comparison, risk patterns and recommendations" },
    students: { title: "Students", sub: "Manage student records used by the model" },
    "model-info": { title: "Model Information", sub: "Details about the trained prediction model" },
    history: { title: "Prediction History", sub: "All predictions saved in the database" },
    settings: { title: "Settings", sub: "Manage your profile and application preferences" },
    contact: { title: "Contact", sub: "Questions, feedback and project information" },
  };
  const PUBLIC_PAGES = ["home", "login", "register"];

  /* ---------------- theme ---------------- */
  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("ep_theme", theme);
    $$(".theme-switch i").forEach((i) => (i.className = theme === "dark" ? "fa-solid fa-moon" : "fa-solid fa-sun"));
  }
  function initTheme() {
    const saved = localStorage.getItem("ep_theme") || (window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
    applyTheme(saved);
  }
  function toggleTheme() {
    applyTheme(document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark");
    Charts.refresh();
  }

  /* ---------------- toast system ---------------- */
  function toast(message, type = "success", title = "") {
    let stack = $(".toast-stack");
    if (!stack) {
      stack = document.createElement("div");
      stack.className = "toast-stack";
      document.body.appendChild(stack);
    }
    const icons = { success: "fa-circle-check", error: "fa-circle-exclamation", warning: "fa-triangle-exclamation" };
    const el = document.createElement("div");
    el.className = "toast " + type;
    el.setAttribute("role", "status");
    el.innerHTML = `<i class="fa-solid ${icons[type] || icons.success}"></i>
      <div><b style="display:block;font-weight:700;">${esc(title || (type === "error" ? "Something went wrong" : type === "warning" ? "Heads up" : "Success"))}</b>${esc(message)}</div>
      <i class="fa-solid fa-xmark t-close"></i>`;
    stack.appendChild(el);
    el.querySelector(".t-close").addEventListener("click", () => removeToast(el));
    setTimeout(() => removeToast(el), type === "error" ? 7000 : 4200);
  }
  function removeToast(el) {
    if (!el || !el.parentNode) return;
    el.classList.add("hide");
    setTimeout(() => el.remove(), 200);
  }

  /* ---------------- modal helpers ---------------- */
  function openModal(id) { document.getElementById(id)?.classList.add("open"); }
  function closeModal(id) { document.getElementById(id)?.classList.remove("open"); }
  let modalKeyBound = false;
  function bindModalDismiss(root) {
    $$(".modal-overlay", root).forEach((ov) => {
      if (ov.dataset.bound) return;
      ov.dataset.bound = "1";
      ov.addEventListener("click", (e) => { if (e.target === ov) ov.classList.remove("open"); });
      $$("[data-modal-close]", ov).forEach((btn) => btn.addEventListener("click", () => closeModal(btn.getAttribute("data-modal-close"))));
    });
    if (!modalKeyBound) {
      modalKeyBound = true;
      document.addEventListener("keydown", (e) => { if (e.key === "Escape") $$(".modal-overlay.open").forEach((m) => m.classList.remove("open")); });
    }
  }
  function confirmAction(message, onConfirm, okLabel = "Confirm") {
    let ov = document.getElementById("ep-confirm-modal");
    if (!ov) {
      ov = document.createElement("div");
      ov.className = "modal-overlay";
      ov.id = "ep-confirm-modal";
      ov.innerHTML = `<div class="modal-box" style="max-width:400px;">
        <div class="modal-head"><h3>Please confirm</h3><button class="icon-btn" data-modal-close="ep-confirm-modal" aria-label="Close"><i class="fa-solid fa-xmark"></i></button></div>
        <div class="modal-body"><p id="ep-confirm-msg" class="small muted"></p></div>
        <div class="modal-foot"><button class="btn btn-outline" data-modal-close="ep-confirm-modal">Cancel</button><button class="btn btn-danger" id="ep-confirm-ok">Confirm</button></div>
      </div>`;
      document.body.appendChild(ov);
      bindModalDismiss();
    }
    $("#ep-confirm-msg").textContent = message;
    const okBtn = $("#ep-confirm-ok");
    const newOk = okBtn.cloneNode(true);
    newOk.textContent = okLabel;
    okBtn.parentNode.replaceChild(newOk, okBtn);
    newOk.addEventListener("click", () => { closeModal("ep-confirm-modal"); onConfirm(); });
    openModal("ep-confirm-modal");
  }

  /* ---------------- dropdown helpers ---------------- */
  function closeAllDropdowns(except) {
    $$(".dropdown-panel.open").forEach((p) => { if (p !== except) p.classList.remove("open"); });
  }
  function bindDropdowns() {
    $$("[data-dropdown-trigger]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const panel = document.getElementById(btn.getAttribute("data-dropdown-trigger"));
        const isOpen = panel.classList.contains("open");
        closeAllDropdowns();
        panel.classList.toggle("open", !isOpen);
        if (!isOpen && panel.id === "notifPanel") loadNotifications();
      });
    });
    $$(".dropdown-panel").forEach((p) => p.addEventListener("click", (e) => e.stopPropagation()));
    document.addEventListener("click", () => closeAllDropdowns());
  }

  /* ---------------- login state ---------------- */
  const Auth = {
    token: () => localStorage.getItem("ep_token"),
    user: () => { try { return JSON.parse(localStorage.getItem("ep_user") || "null"); } catch (e) { return null; } },
    save(token, user) {
      localStorage.setItem("ep_token", token);
      localStorage.setItem("ep_user", JSON.stringify(user));
    },
    setUser(user) { localStorage.setItem("ep_user", JSON.stringify(user)); },
    clear() { localStorage.removeItem("ep_token"); localStorage.removeItem("ep_user"); },
    loggedIn() { return !!this.token(); },
    goToLogin(reason) {
      this.clear();
      const page = location.pathname.split("/").pop() || "dashboard.html";
      location.href = "login.html?next=" + encodeURIComponent(page + location.search) + (reason ? "&reason=" + reason : "");
    },
    logout() { this.clear(); location.href = "login.html?reason=logout"; },
  };

  /* ---------------- local display preferences ---------------- */
  const Prefs = {
    get() {
      let saved = {};
      try { saved = JSON.parse(localStorage.getItem("ep_prefs") || "{}"); } catch (e) { /* ignore */ }
      return Object.assign({ defaultSubject: "Mathematics", showConfidence: true }, saved);
    },
    save(obj) { localStorage.setItem("ep_prefs", JSON.stringify(Object.assign(this.get(), obj))); },
  };

  /* ---------------- backend API ----------------
     When the page is opened from the Flask server (port 5000) the API is on the same address. */
  const API_BASE = (location.port === "5000" ? "" : "http://127.0.0.1:5000") + "/api";
  const OFFLINE_MSG = "Cannot reach the EduPredict backend. Start it (double-click run.bat, or run: cd backend, python app.py) and open http://127.0.0.1:5000";
  const API = {
    async call(path, opts = {}) {
      const headers = { "Content-Type": "application/json" };
      const token = Auth.token();
      if (token) headers.Authorization = "Bearer " + token;
      let res;
      try {
        res = await fetch(API_BASE + path, Object.assign({}, opts, { headers: Object.assign(headers, opts.headers || {}) }));
      } catch (e) {
        const err = new Error(OFFLINE_MSG);
        err.offline = true;
        throw err;
      }
      let data = null;
      try { data = await res.json(); } catch (e) { /* no body */ }
      if (!res.ok) {
        const err = new Error((data && data.error) || "Request failed (" + res.status + ")");
        err.status = res.status;
        if (res.status === 401 && data && data.auth_required && !PUBLIC_PAGES.includes(document.body?.dataset.page)) {
          Auth.goToLogin("expired");
        }
        throw err;
      }
      return data;
    },
    get(path) { return this.call(path); },
    post(path, body) { return this.call(path, { method: "POST", body: JSON.stringify(body || {}) }); },
    put(path, body) { return this.call(path, { method: "PUT", body: JSON.stringify(body || {}) }); },
    del(path) { return this.call(path, { method: "DELETE" }); },
  };

  function showError(err, title) {
    if (err && err.offline) showOfflineBanner();
    toast(err.message || String(err), "error", title || (err && err.offline ? "Backend not running" : "Something went wrong"));
  }
  function showOfflineBanner() {
    if ($("#offlineBanner")) return;
    const mount = $("#pageMount") || document.body;
    mount.insertAdjacentHTML("afterbegin", `<div class="offline-banner" id="offlineBanner"><i class="fa-solid fa-plug-circle-xmark"></i>
      <div><b>The backend is not running.</b> Double-click <code>run.bat</code> (or run <code>cd backend</code> then <code>python app.py</code>), wait for "EduPredict is running", then open <a href="http://127.0.0.1:5000">http://127.0.0.1:5000</a>.</div></div>`);
  }

  /* ---------------- charts ---------------- */
  function chartColors() {
    const dark = document.documentElement.getAttribute("data-theme") === "dark";
    return {
      dark,
      grid: dark ? "rgba(255,255,255,.08)" : "rgba(17,17,17,.08)",
      text: dark ? "#B7B8BB" : "#4A4A4A",
      track: dark ? "#28292D" : "#E9E7E0",
      primary: dark ? "#9CC3EE" : "#2F5C8A",
      accent: dark ? "#EAC58C" : "#BE8E50",
      teal: dark ? "#9ECBD1" : "#4C7E88",
      success: dark ? "#A4D0AC" : "#4C7A58",
      danger: dark ? "#E7A78F" : "#AE5A44",
      warning: dark ? "#EAC581" : "#B98536",
    };
  }
  const riskColors = (c) => [c.success, c.teal, c.warning, c.danger];

  // Every chart is built through Charts.make(id, builder) so it can be rebuilt on theme change.
  const Charts = {
    list: {},
    make(id, builder) {
      const el = document.getElementById(id);
      if (!el) return null;
      if (typeof window.Chart === "undefined") {
        el.parentElement.innerHTML = `<div class="empty-state"><i class="fa-solid fa-chart-simple"></i><p>Charts need an internet connection (Chart.js loads from a CDN).</p></div>`;
        return null;
      }
      this.list[id]?.chart.destroy();
      const chart = new Chart(el, builder(chartColors()));
      this.list[id] = { chart, builder };
      return chart;
    },
    refresh() {
      Object.entries(this.list).forEach(([id, item]) => {
        item.chart.destroy();
        const el = document.getElementById(id);
        if (el) item.chart = new Chart(el, item.builder(chartColors()));
      });
    },
  };
  function baseOptions(c, extra = {}) {
    const o = {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { position: "bottom", labels: { color: c.text, boxWidth: 10, padding: 14, font: { size: 11 } } } },
      scales: {
        x: { grid: { color: c.grid }, ticks: { color: c.text, font: { size: 11 } } },
        y: { grid: { color: c.grid }, ticks: { color: c.text, font: { size: 11 } }, beginAtZero: true },
      },
    };
    if (extra.scoreAxis) Object.assign(o.scales.y, { beginAtZero: false, suggestedMin: 55, suggestedMax: 80, title: { display: true, text: "Score", color: c.text } });
    if (extra.noLegend) o.plugins.legend.display = false;
    return o;
  }
  function doughnutOptions(c) {
    return { responsive: true, maintainAspectRatio: false, cutout: "66%", plugins: { legend: { position: "bottom", labels: { color: c.text, boxWidth: 10, padding: 12, font: { size: 11 } } } } };
  }

  /* ---------------- CSV export ---------------- */
  function downloadCsv(filename, header, rows) {
    const cell = (v) => {
      const s = v === null || v === undefined ? "" : String(v);
      return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    const lines = [header.map(cell).join(",")].concat(rows.map((r) => r.map(cell).join(",")));
    const blob = new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function downloadStudentReport() {
    try {
      const students = await API.get("/students");
      const rows = students.map((s) => [s.roll_no, s.name, s.class_name, s.subject, s.attendance, s.previous_score, s.study_hours, s.tutoring_sessions,
        s.access_to_resources, s.prediction ? s.prediction.predicted_score : "", s.prediction ? s.prediction.grade : "", s.prediction ? s.prediction.risk : "Incomplete record"]);
      downloadCsv("edupredict-student-report.csv",
        ["Roll No", "Name", "Class", "Subject", "Attendance %", "Previous Score", "Weekly Study Hours", "Tutoring / Month", "Access to Resources", "Predicted Score", "Grade", "Risk"], rows);
      toast(`Report with ${rows.length} students downloaded.`, "success", "Report ready");
    } catch (err) { showError(err, "Could not build report"); }
  }

  /* ---------------- layout: sidebar + topbar ---------------- */
  function userInitials(name) {
    return (name || "?").split(" ").filter(Boolean).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  }
  function renderLayout() {
    const page = document.body.dataset.page;
    const meta = PAGE_META[page] || { title: "EduPredict", sub: "" };
    const user = Auth.user() || { name: "Loading…", email: "", role: "" };

    const navHtml = NAV_ITEMS.map((item) => `<a class="nav-link ${item.page === page ? "active" : ""}" href="${item.href}">
        <i class="fa-solid ${item.icon}"></i><span class="nav-label">${item.label}</span></a>`).join("");

    const sidebarHtml = `
      <div class="sidebar-overlay" id="sidebarOverlay"></div>
      <aside class="sidebar" id="sidebar">
        <div class="sidebar-brand"><div class="brand-mark">EP</div><div class="brand-text">EduPredict<small>Exam Performance AI</small></div></div>
        <nav class="sidebar-nav"><div class="sidebar-section-label">Main</div>${navHtml}</nav>
        <div class="sidebar-foot"><button class="sidebar-toggle-btn" id="collapseBtn"><i class="fa-solid fa-angles-left"></i><span>Collapse</span></button></div>
      </aside>`;

    const topbarHtml = `
      <header class="topbar">
        <button class="hamburger-btn" id="hamburgerBtn" aria-label="Open menu"><i class="fa-solid fa-bars"></i></button>
        <div class="topbar-title"><h1>${esc(meta.title)}</h1>${meta.sub ? `<p>${esc(meta.sub)}</p>` : ""}</div>
        <div class="topbar-search">
          <i class="fa-solid fa-magnifying-glass"></i>
          <input type="text" id="globalSearch" placeholder="Search pages or students (press Enter)" autocomplete="off">
        </div>
        <div class="topbar-actions">
          <button class="theme-switch" id="themeSwitch" title="Toggle dark / light mode" aria-label="Toggle dark mode"><span class="knob"><i class="fa-solid fa-sun"></i></span></button>
          <div style="position:relative;">
            <button class="icon-btn" data-dropdown-trigger="notifPanel" title="Alerts" aria-label="Alerts"><i class="fa-solid fa-bell"></i><span class="dot" id="notifDot" style="display:none;"></span></button>
            <div class="dropdown-panel" id="notifPanel">
              <div class="dd-head"><strong>Alerts</strong><span>From your live data</span></div>
              <div id="notifList"><div class="notif-item"><div class="n-text"><span class="muted">Loading…</span></div></div></div>
            </div>
          </div>
          <div style="position:relative;">
            <button class="user-chip" data-dropdown-trigger="userPanel">
              <div class="avatar" id="userAvatar">${esc(userInitials(user.name))}</div>
              <div class="u-text"><div class="u-name" id="userName">${esc(user.name)}</div><div class="u-role" id="userRole">${esc(user.role)}</div></div>
              <i class="fa-solid fa-chevron-down small muted"></i>
            </button>
            <div class="dropdown-panel" id="userPanel">
              <div class="dd-head"><strong id="ddUserName">${esc(user.name)}</strong><span id="ddUserEmail">${esc(user.email)}</span></div>
              <a class="dd-item" href="settings.html"><i class="fa-solid fa-user"></i> My Profile</a>
              <a class="dd-item" href="settings.html#preferences"><i class="fa-solid fa-gear"></i> Settings</a>
              <a class="dd-item" href="contact.html"><i class="fa-solid fa-circle-question"></i> Help &amp; Support</a>
              <div class="dd-item danger" id="logoutBtn"><i class="fa-solid fa-right-from-bracket"></i> Log out</div>
            </div>
          </div>
        </div>
      </header>`;

    document.body.insertAdjacentHTML("afterbegin", `<div class="app-shell">${sidebarHtml}<div class="main-area"><div id="topbarMount"></div><main class="page-content" id="pageMount"></main></div></div>`);
    const pageMount = $("#pageMount");
    const shell = $(".app-shell");
    Array.from(document.body.children).forEach((child) => {
      if (child !== shell && child.tagName !== "SCRIPT") pageMount.appendChild(child);
    });
    $("#topbarMount").outerHTML = topbarHtml;
  }
  function updateUserChip(user) {
    if (!user) return;
    const set = (id, v) => { const n = document.getElementById(id); if (n) n.textContent = v; };
    set("userAvatar", userInitials(user.name));
    set("userName", user.name);
    set("userRole", user.role);
    set("ddUserName", user.name);
    set("ddUserEmail", user.email);
  }

  function bindLayoutEvents() {
    $("#themeSwitch")?.addEventListener("click", toggleTheme);
    $("#hamburgerBtn")?.addEventListener("click", () => document.body.classList.toggle("sidebar-mobile-open"));
    $("#sidebarOverlay")?.addEventListener("click", () => document.body.classList.remove("sidebar-mobile-open"));
    $("#collapseBtn")?.addEventListener("click", () => {
      document.body.classList.toggle("sidebar-collapsed");
      localStorage.setItem("ep_sidebar_collapsed", document.body.classList.contains("sidebar-collapsed") ? "1" : "0");
    });
    $("#logoutBtn")?.addEventListener("click", () => {
      closeAllDropdowns();
      confirmAction("Log out of EduPredict?", () => Auth.logout(), "Log out");
    });
    if (localStorage.getItem("ep_sidebar_collapsed") === "1") document.body.classList.add("sidebar-collapsed");

    // global search: jump to a page, otherwise search students
    const gs = $("#globalSearch");
    gs?.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      const q = gs.value.trim();
      if (!q) return;
      const match = NAV_ITEMS.find((n) => n.label.toLowerCase().includes(q.toLowerCase()));
      location.href = match ? match.href : "students.html?q=" + encodeURIComponent(q);
    });
  }

  let notifLoaded = false;
  async function loadNotifications() {
    if (notifLoaded) return;
    const list = $("#notifList");
    try {
      const d = await API.get("/dashboard");
      notifLoaded = true;
      const items = [];
      if (d.stats.at_risk) items.push({ icon: "fa-triangle-exclamation", title: `${d.stats.at_risk} student${d.stats.at_risk === 1 ? "" : "s"} predicted At Risk`, text: "See recommendations on the Analytics page", href: "analytics.html#recommendations" });
      if (d.recent_predictions[0]) {
        const p = d.recent_predictions[0];
        items.push({ icon: "fa-bullseye", title: "Latest saved prediction", text: `${p.student_name} (${p.roll_no}) · ${fmt1(p.predicted_score)} · ${p.risk}`, time: fmtDateTime(p.created_at), href: "history.html" });
      }
      items.push({ icon: "fa-robot", title: "Model in use", text: `${d.model.name} · ${(100 * d.model.within_3_marks).toFixed(1)}% within ±3 marks`, href: "model-info.html" });
      list.innerHTML = items.map((n) => `<a class="notif-item" href="${n.href}"><div class="n-ic"><i class="fa-solid ${n.icon}"></i></div><div class="n-text"><b>${esc(n.title)}</b><span class="muted">${esc(n.text)}</span>${n.time ? `<div class="n-time">${esc(n.time)}</div>` : ""}</div></a>`).join("");
    } catch (err) {
      list.innerHTML = `<div class="notif-item"><div class="n-text"><span class="muted">${esc(err.message)}</span></div></div>`;
    }
  }
  async function refreshAlertDot() {
    try {
      const d = await API.get("/dashboard");
      if (d.stats.at_risk) $("#notifDot") && ($("#notifDot").style.display = "");
    } catch (e) { /* ignore */ }
  }

  /* =========================================================
     PAGE CONTROLLERS
     ========================================================= */

  /* ---------- Home ---------- */
  function animateCounter(el, target, decimals = 0, suffix = "") {
    let cur = 0;
    const inc = target / 40;
    const timer = setInterval(() => {
      cur += inc;
      if (cur >= target) { cur = target; clearInterval(timer); }
      el.textContent = cur.toFixed(decimals).replace(/\B(?=(\d{3})+(?!\d))/g, ",") + suffix;
    }, 25);
  }
  async function initHome() {
    $$(".js-counter").forEach((el) => animateCounter(el, parseFloat(el.dataset.target), el.dataset.decimals ? parseInt(el.dataset.decimals) : 0, el.dataset.suffix || ""));
    // a real sample prediction from the trained model
    const sample = { attendance: 85, previous_score: 75, study_hours: 18, tutoring_sessions: 2, access_to_resources: "High" };
    try {
      const [p, info] = await Promise.all([API.post("/predict", sample), API.get("/model-info")]);
      $("#hfScore").textContent = fmt1(p.predicted_score);
      $("#hfGrade").textContent = "Grade " + p.grade;
      $("#hfRisk").textContent = p.risk;
      $("#hfConfidence").textContent = "Confidence " + p.confidence + "%";
      const rec = $("[data-counter='records']");
      if (rec) animateCounter(rec, info.training_records);
      const w3 = $("[data-counter='within3']");
      if (w3) animateCounter(w3, 100 * info.within_3_marks, 1, "%");
    } catch (err) {
      $("#hfSub").textContent = err.offline ? "Start the backend to see a live prediction." : err.message;
    }
  }
  function renderHomeLayout() {
    const loggedIn = Auth.loggedIn();
    const navHtml = `
      <header class="home-nav" id="homeNav">
        <div class="container home-nav-inner">
          <a href="index.html" class="home-brand"><span class="brand-mark-sm">EP</span><span>EduPredict</span></a>
          <nav class="home-nav-links">
            <a href="index.html" class="active">Home</a>
            <a href="#features">Features</a>
            <a href="#how">How it works</a>
            <a href="model-info.html">Model Info</a>
          </nav>
          <div class="home-nav-actions">
            <button class="theme-switch" id="themeSwitch" title="Toggle dark / light mode" aria-label="Toggle dark mode"><span class="knob"><i class="fa-solid fa-sun"></i></span></button>
            ${loggedIn ? `<a href="dashboard.html" class="btn btn-primary btn-sm">Open Dashboard</a>` : `<a href="login.html" class="btn btn-outline btn-sm">Log in</a><a href="register.html" class="btn btn-primary btn-sm">Sign up</a>`}
            <button class="hamburger-btn" id="homeHamburgerBtn" aria-label="Open menu"><i class="fa-solid fa-bars"></i></button>
          </div>
        </div>
        <div class="home-mobile-menu" id="homeMobileMenu">
          <a href="index.html">Home</a>
          ${loggedIn ? NAV_ITEMS.slice(1).map((n) => `<a href="${n.href}">${n.label}</a>`).join("") : `<a href="login.html">Log in</a><a href="register.html">Create account</a><a href="model-info.html">Model Information</a>`}
        </div>
      </header>`;
    document.body.insertAdjacentHTML("afterbegin", navHtml);
    $$("[data-auth-cta]").forEach((a) => { if (!loggedIn) a.href = "login.html?next=" + encodeURIComponent(a.getAttribute("href")); });
  }
  function bindHomeNavEvents() {
    $("#themeSwitch")?.addEventListener("click", toggleTheme);
    $("#homeHamburgerBtn")?.addEventListener("click", () => $("#homeMobileMenu").classList.toggle("open"));
  }

  /* ---------- Login / Register ---------- */
  function afterLoginTarget() {
    const next = qs("next") || "";
    return /^[a-z-]+\.html([?#].*)?$/i.test(next) && !next.startsWith("login") ? next : "dashboard.html";
  }
  function initLogin() {
    if (Auth.loggedIn() && !qs("reason")) { location.href = afterLoginTarget(); return; }
    const reason = qs("reason");
    const note = { logout: "You have been logged out.", expired: "Your session has ended. Please log in again.", deleted: "Your account was deleted." }[reason];
    if (note) $("#authNote").innerHTML = `<div class="auth-note">${esc(note)}</div>`;
    if (qs("next")) $("#registerLink").href = "register.html?next=" + encodeURIComponent(qs("next"));
    $("#fillDemo")?.addEventListener("click", () => { $("#loginEmail").value = "demo@edupredict.local"; $("#loginPassword").value = "demo1234"; });
    $("#loginForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = $("#loginForm button[type=submit]");
      const email = $("#loginEmail").value.trim(), password = $("#loginPassword").value;
      if (!email || !password) { toast("Enter your email and password.", "error", "Missing details"); return; }
      btn.disabled = true;
      try {
        const r = await API.post("/auth/login", { email, password });
        Auth.save(r.token, r.user);
        location.href = afterLoginTarget();
      } catch (err) { showError(err, "Login failed"); }
      btn.disabled = false;
    });
  }
  function initRegister() {
    if (qs("next")) $("#loginLink").href = "login.html?next=" + encodeURIComponent(qs("next"));
    $("#registerForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const name = $("#regName").value.trim(), email = $("#regEmail").value.trim(), role = $("#regRole").value.trim();
      const p1 = $("#regPassword").value, p2 = $("#regPassword2").value;
      if (!name || !email || !p1) { toast("Name, email and password are required.", "error", "Missing details"); return; }
      if (p1.length < 6) { toast("Password must be at least 6 characters.", "error", "Weak password"); return; }
      if (p1 !== p2) { toast("The two passwords do not match.", "error", "Check password"); return; }
      const btn = $("#registerForm button[type=submit]");
      btn.disabled = true;
      try {
        const r = await API.post("/auth/register", { name, email, password: p1, role: role || "Teacher" });
        Auth.save(r.token, r.user);
        location.href = afterLoginTarget();
      } catch (err) { showError(err, "Could not create account"); }
      btn.disabled = false;
    });
  }

  /* ---------- Dashboard ---------- */
  async function initDashboard() {
    let d;
    try { d = await API.get("/dashboard"); } catch (err) { showError(err, "Could not load dashboard"); return; }
    const s = d.stats;
    $("#statTotalStudents").textContent = s.students;
    $("#statPredictions").textContent = s.predictions_saved;
    $("#statPredictionsSub").textContent = s.predictions_today + " saved today";
    $("#statAvgScore").textContent = fmt1(s.avg_predicted);
    $("#statAtRisk").textContent = s.at_risk;
    $("#statAtRiskSub").textContent = s.at_risk_pct + "% of students";
    $("#modelLine").textContent = `${d.model.name} · ${(100 * d.model.within_3_marks).toFixed(1)}% of test predictions within ±3 marks · average error ${d.model.mae.toFixed(2)} marks`;

    Charts.make("activityChart", (c) => ({
      data: {
        labels: d.activity.labels,
        datasets: [
          { type: "bar", label: "Predictions saved", data: d.activity.counts, backgroundColor: c.primary, borderRadius: 5, maxBarThickness: 26, yAxisID: "y" },
          { type: "line", label: "Average predicted score", data: d.activity.avg_score, borderColor: c.accent, backgroundColor: c.accent, tension: 0.3, spanGaps: true, pointRadius: 3, yAxisID: "y1" },
        ],
      },
      options: Object.assign(baseOptions(c), {
        scales: {
          x: { grid: { color: c.grid }, ticks: { color: c.text, font: { size: 10 } } },
          y: { beginAtZero: true, grid: { color: c.grid }, ticks: { color: c.text, precision: 0 }, title: { display: true, text: "Predictions", color: c.text } },
          y1: { position: "right", suggestedMin: 55, suggestedMax: 80, grid: { display: false }, ticks: { color: c.text }, title: { display: true, text: "Avg score", color: c.text } },
        },
      }),
    }));

    Charts.make("distChart", (c) => ({
      type: "doughnut",
      data: { labels: RISK_LEVELS, datasets: [{ data: RISK_LEVELS.map((k) => d.risk_distribution[k]), backgroundColor: riskColors(c), borderWidth: 0 }] },
      options: doughnutOptions(c),
    }));

    const cls = d.class_comparison.filter((x) => x.avg_predicted !== null);
    Charts.make("classChart", (c) => ({
      type: "bar",
      data: { labels: cls.map((x) => x.name), datasets: [{ label: "Average predicted score", data: cls.map((x) => x.avg_predicted), backgroundColor: c.teal, borderRadius: 6, maxBarThickness: 40 }] },
      options: baseOptions(c, { scoreAxis: true, noLegend: true }),
    }));

    $("#atRiskList").innerHTML = d.at_risk_students.length
      ? d.at_risk_students.map((st) => `<a class="risk-row" href="students.html?view=${st.id}">
          <div><b>${esc(st.name)}</b><span class="small muted">${esc(st.roll_no)} · ${esc(st.class_name || "-")}</span></div>
          <div class="text-right"><span class="badge badge-danger">${fmt1(st.predicted_score)}</span><div class="small muted">${fmt1(st.attendance)}% attendance</div></div></a>`).join("")
      : `<div class="empty-state"><i class="fa-solid fa-face-smile"></i><p>No student is predicted At Risk.</p></div>`;

    $("#recentPredictionsBody").innerHTML = d.recent_predictions.length
      ? d.recent_predictions.map((r) => `<tr><td class="cell-name">${esc(r.student_name)}</td><td>${esc(r.subject || "-")}</td><td>${fmt1(r.predicted_score)}</td><td>${riskBadge(r.risk)}</td><td class="muted">${fmtDateTime(r.created_at)}</td></tr>`).join("")
      : `<tr><td colspan="5"><div class="empty-state"><i class="fa-solid fa-inbox"></i><p>No predictions saved yet. <a href="predict.html">Make one</a>.</p></div></td></tr>`;

    $$("[data-quick-action]").forEach((btn) => btn.addEventListener("click", () => {
      const action = btn.getAttribute("data-quick-action");
      if (action === "new-prediction") location.href = "predict.html";
      else if (action === "add-student") location.href = "students.html?add=1";
      else if (action === "analytics") location.href = "analytics.html";
      else downloadStudentReport();
    }));
  }

  /* ---------- Predict page (with what-if panel) ---------- */
  function initPredict() {
    const form = $("#predictForm");
    if (!form) return;
    const fields = ["studentName", "rollNo", "className", "subject", "attendance", "previousScore", "studyHours", "tutoringSessions", "accessResources"];
    const prefs = Prefs.get();
    $("#subject").value = prefs.defaultSubject;
    if (!prefs.showConfidence) $("#confidenceBlock").style.display = "none";

    function validateField(id) {
      const el = $("#" + id), err = $("#err-" + id);
      let valid = true, msg = "";
      const v = el.value.trim();
      if (el.hasAttribute("required") && !v) { valid = false; msg = "This field is required."; }
      else if (el.type === "number" && v !== "") {
        const num = parseFloat(v), min = parseFloat(el.min), max = parseFloat(el.max);
        if (isNaN(num)) { valid = false; msg = "Enter a valid number."; }
        else if (!isNaN(min) && num < min) { valid = false; msg = `Minimum allowed value is ${min}.`; }
        else if (!isNaN(max) && num > max) { valid = false; msg = `Maximum allowed value is ${max}.`; }
      }
      el.classList.toggle("invalid", !valid);
      if (err) { err.textContent = msg; err.classList.toggle("show", !valid); }
      return valid;
    }
    fields.forEach((id) => {
      const el = $("#" + id);
      el?.addEventListener("input", () => validateField(id));
      el?.addEventListener("blur", () => validateField(id));
    });

    // load an existing student into the form
    let students = [];
    API.get("/students").then((list) => {
      students = list;
      const sel = $("#loadStudent");
      sel.innerHTML = `<option value="">— New student / type manually —</option>` + list.map((s) => `<option value="${s.id}">${esc(s.roll_no)} · ${esc(s.name)}</option>`).join("");
      const pre = qs("student");
      if (pre) { sel.value = pre; fillFromStudent(pre); }
    }).catch((err) => showError(err, "Could not load students"));
    function fillFromStudent(id) {
      const s = students.find((x) => String(x.id) === String(id));
      if (!s) return;
      $("#studentName").value = s.name;
      $("#rollNo").value = s.roll_no;
      if (s.class_name) {
        if (!Array.from($("#className").options).some((o) => o.value === s.class_name)) $("#className").insertAdjacentHTML("beforeend", `<option>${esc(s.class_name)}</option>`);
        $("#className").value = s.class_name;
      }
      if (s.subject) $("#subject").value = s.subject;
      $("#attendance").value = s.attendance ?? "";
      $("#previousScore").value = s.previous_score ?? "";
      $("#studyHours").value = s.study_hours ?? "";
      $("#tutoringSessions").value = s.tutoring_sessions ?? "";
      $("#accessResources").value = s.access_to_resources || "";
      fields.forEach((f) => { $("#" + f).classList.remove("invalid"); $("#err-" + f)?.classList.remove("show"); });
    }
    $("#loadStudent").addEventListener("change", (e) => { if (e.target.value) fillFromStudent(e.target.value); });

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      if (!fields.map(validateField).every(Boolean)) { toast("Please fix the highlighted fields before predicting.", "error", "Check the form"); return; }
      runPrediction();
    });
    $("#resetFormBtn").addEventListener("click", () => {
      form.reset();
      $("#subject").value = prefs.defaultSubject;
      fields.forEach((id) => { $("#" + id)?.classList.remove("invalid"); $("#err-" + id)?.classList.remove("show"); });
      showResult(false);
    });

    let last = null;
    function showResult(on) {
      $("#resultPanel").classList.toggle("show", on);
      $("#placeholderPanel").style.display = on ? "none" : "block";
      $("#whatIfCard").style.display = on ? "block" : "none";
    }

    async function runPrediction() {
      const inputs = {
        attendance: parseFloat($("#attendance").value),
        previous_score: parseFloat($("#previousScore").value),
        study_hours: parseFloat($("#studyHours").value),
        tutoring_sessions: parseFloat($("#tutoringSessions").value),
        access_to_resources: $("#accessResources").value,
      };
      const name = $("#studentName").value.trim(), roll = $("#rollNo").value.trim(), subject = $("#subject").value, className = $("#className").value;
      const btn = $("#predictForm button[type=submit]");
      btn.disabled = true;
      let p, rec;
      try {
        [p, rec] = await Promise.all([API.post("/predict", inputs), API.post("/recommendations", inputs)]);
      } catch (err) { btn.disabled = false; showError(err, "Prediction failed"); return; }
      btn.disabled = false;
      last = { inputs, name, roll, subject, className, result: p, saved: false };

      $("#resPredictedScore").textContent = fmt1(p.predicted_score);
      $("#resGrade").textContent = p.grade;
      $("#resRiskBadge").innerHTML = riskBadge(p.risk);
      $("#resStudentLine").textContent = `${name} · ${roll} · ${subject}`;
      $("#gaugeValue").textContent = p.confidence + "%";
      Charts.make("gaugeChart", (c) => ({
        type: "doughnut",
        data: { datasets: [{ data: [p.confidence, 100 - p.confidence], backgroundColor: [c.accent, c.track], borderWidth: 0 }] },
        options: { responsive: true, maintainAspectRatio: false, cutout: "78%", rotation: -90, circumference: 180, plugins: { legend: { display: false }, tooltip: { enabled: false } } },
      }));
      renderRecommendations(rec);
      $("#saveHistoryBtn").disabled = false;
      $("#saveHistoryBtn").innerHTML = `<i class="fa-solid fa-floppy-disk"></i> Save to History`;
      setupWhatIf(inputs, p);
      showResult(true);
      $("#resultPanel").scrollIntoView({ behavior: "smooth", block: "nearest" });
      toast(`Predicted ${fmt1(p.predicted_score)} for ${name}.`, "success", "Prediction ready");
    }

    function renderRecommendations(rec) {
      const list = $("#suggestionList");
      if (!rec.recommendations.length) {
        list.innerHTML = `<div class="suggestion-item"><i class="fa-solid fa-circle-check"></i><span>All changeable factors are already at their best levels. Keep up the current routine.</span></div>`;
        return;
      }
      list.innerHTML = rec.recommendations.map((r, i) => `<div class="suggestion-item rec-item">
          <i class="fa-solid fa-arrow-trend-up"></i>
          <span>${esc(r.action)} <b class="gain">${signed(r.gain)} marks</b>
          <button type="button" class="link-btn" data-try="${i}">Try in what-if</button></span></div>`).join("") +
        `<div class="small muted mt-8">All changes together: <b>${fmt1(rec.combined.new_score)}</b> (${signed(rec.combined.gain)}, ${esc(rec.combined.new_risk)}). Gains are calculated by the trained model.</div>`;
      $$("[data-try]", list).forEach((b) => b.addEventListener("click", () => {
        const r = rec.recommendations[+b.dataset.try];
        const map = { attendance: "wiAttendance", study_hours: "wiStudy", tutoring_sessions: "wiTutoring", access_to_resources: "wiAccess" };
        $("#" + map[r.field]).value = r.new_value;
        updateWhatIfLabels();
        runWhatIf();
        $("#whatIfCard").scrollIntoView({ behavior: "smooth", block: "nearest" });
      }));
    }

    // ----- what-if simulator
    let wiBase = null;
    function setupWhatIf(inputs, p) {
      wiBase = inputs;
      $("#wiAttendance").value = inputs.attendance;
      $("#wiStudy").value = Math.min(inputs.study_hours, 80);
      $("#wiTutoring").value = Math.min(inputs.tutoring_sessions, 30);
      $("#wiAccess").value = inputs.access_to_resources;
      $("#wiBaseScore").textContent = fmt1(p.predicted_score);
      $("#wiNewScore").textContent = fmt1(p.predicted_score);
      $("#wiChange").textContent = "±0";
      $("#wiChange").className = "wi-change";
      $("#wiRisk").innerHTML = riskBadge(p.risk);
      updateWhatIfLabels();
    }
    function updateWhatIfLabels() {
      $("#wiAttendanceVal").textContent = $("#wiAttendance").value + "%";
      $("#wiStudyVal").textContent = $("#wiStudy").value + " h";
      $("#wiTutoringVal").textContent = $("#wiTutoring").value;
    }
    const runWhatIf = debounce(async () => {
      if (!wiBase) return;
      const changes = {
        attendance: parseFloat($("#wiAttendance").value),
        study_hours: parseFloat($("#wiStudy").value),
        tutoring_sessions: parseFloat($("#wiTutoring").value),
        access_to_resources: $("#wiAccess").value,
      };
      try {
        const r = await API.post("/what-if", { current: wiBase, changes });
        $("#wiNewScore").textContent = fmt1(r.improved.predicted_score);
        $("#wiChange").textContent = r.score_change === 0 ? "±0" : signed(r.score_change);
        $("#wiChange").className = "wi-change " + (r.score_change > 0 ? "up" : r.score_change < 0 ? "down" : "");
        $("#wiRisk").innerHTML = riskBadge(r.improved.risk);
      } catch (err) { showError(err, "What-if failed"); }
    }, 180);
    ["wiAttendance", "wiStudy", "wiTutoring", "wiAccess"].forEach((id) => $("#" + id).addEventListener("input", () => { updateWhatIfLabels(); runWhatIf(); }));
    $("#wiReset").addEventListener("click", () => { if (last) setupWhatIf(last.inputs, last.result); });

    $("#saveHistoryBtn").addEventListener("click", async () => {
      if (!last || last.saved) return;
      const btn = $("#saveHistoryBtn");
      btn.disabled = true;
      try {
        await API.post("/predict", Object.assign({}, last.inputs, { save: true, roll_no: last.roll, name: last.name, subject: last.subject, class_name: last.className }));
        last.saved = true;
        btn.innerHTML = `<i class="fa-solid fa-check"></i> Saved to History`;
        toast(`Saved. ${last.name} (${last.roll}) is now in Students and Prediction History.`, "success", "Saved");
      } catch (err) { btn.disabled = false; showError(err, "Could not save"); }
    });
  }

  /* ---------- Analytics page ---------- */
  async function initAnalytics() {
    const classSel = $("#analyticsClass"), subjSel = $("#analyticsSubject");
    async function load() {
      const params = new URLSearchParams();
      if (classSel.value) params.set("class_name", classSel.value);
      if (subjSel.value) params.set("subject", subjSel.value);
      let a;
      try { a = await API.get("/analytics" + (params.toString() ? "?" + params : "")); } catch (err) { showError(err, "Could not load analytics"); return; }
      fillFilters(a.filters);
      render(a);
    }
    function fillFilters(f) {
      const keep = (sel, items, label) => {
        const cur = sel.value;
        sel.innerHTML = `<option value="">${label}</option>` + items.map((x) => `<option>${esc(x)}</option>`).join("");
        sel.value = items.includes(cur) ? cur : "";
      };
      keep(classSel, f.classes, "All classes");
      keep(subjSel, f.subjects, "All subjects");
    }
    function render(a) {
      const s = a.summary;
      $("#anStudents").textContent = s.students;
      $("#anAvg").textContent = fmt1(s.avg_predicted);
      $("#anAtRisk").textContent = s.at_risk;
      $("#anAttendance").textContent = s.avg_attendance === null ? "–" : fmt1(s.avg_attendance) + "%";
      $("#anFilterNote").textContent = [a.filters.class_name, a.filters.subject].filter(Boolean).join(" · ") || "All students";

      const cls = a.class_comparison;
      Charts.make("classCompareChart", (c) => ({
        type: "bar",
        data: { labels: cls.map((x) => x.name), datasets: [
          { label: "Avg predicted score", data: cls.map((x) => x.avg_predicted), backgroundColor: c.primary, borderRadius: 6, maxBarThickness: 36 },
          { label: "Avg previous score", data: cls.map((x) => x.avg_previous_score), backgroundColor: c.accent, borderRadius: 6, maxBarThickness: 36 },
        ] },
        options: baseOptions(c, { scoreAxis: true }),
      }));
      Charts.make("classRiskChart", (c) => ({
        type: "bar",
        data: { labels: cls.map((x) => x.name), datasets: RISK_LEVELS.map((lvl, i) => ({ label: lvl, data: cls.map((x) => x.risk_counts[lvl]), backgroundColor: riskColors(c)[i], maxBarThickness: 36 })) },
        options: Object.assign(baseOptions(c), { scales: { x: { stacked: true, grid: { display: false }, ticks: { color: c.text, font: { size: 10 } } }, y: { stacked: true, beginAtZero: true, ticks: { color: c.text, precision: 0 }, grid: { color: c.grid }, title: { display: true, text: "Students", color: c.text } } } }),
      }));
      $("#classTableBody").innerHTML = cls.length ? cls.map((x) => `<tr><td class="cell-name">${esc(x.name)}</td><td>${x.students}</td><td>${fmt1(x.avg_predicted)}</td><td>${fmt1(x.avg_attendance)}%</td><td>${fmt1(x.avg_study_hours)} h</td>
          <td>${RISK_LEVELS.map((l) => x.risk_counts[l] ? `<span class="badge ${riskBadgeClass(l)}" title="${l}">${x.risk_counts[l]}</span>` : "").join(" ")}</td><td>${x.at_risk_pct}%</td></tr>`).join("")
        : `<tr><td colspan="7" class="muted small">No students for this filter.</td></tr>`;

      Charts.make("riskDoughnut", (c) => ({
        type: "doughnut",
        data: { labels: RISK_LEVELS, datasets: [{ data: RISK_LEVELS.map((k) => a.risk_distribution[k]), backgroundColor: riskColors(c), borderWidth: 0 }] },
        options: doughnutOptions(c),
      }));
      const subj = a.subject_comparison;
      Charts.make("subjectChart", (c) => ({
        type: "bar",
        data: { labels: subj.map((x) => x.name), datasets: [{ label: "Avg predicted score", data: subj.map((x) => x.avg_predicted), backgroundColor: c.teal, borderRadius: 6, maxBarThickness: 36 }] },
        options: baseOptions(c, { scoreAxis: true, noLegend: true }),
      }));
      Charts.make("histChart", (c) => ({
        type: "bar",
        data: { labels: a.score_histogram.labels, datasets: [{ label: "Students", data: a.score_histogram.counts, backgroundColor: a.score_histogram.labels.map((l, i) => (i <= 1 ? c.danger : i === 2 ? c.warning : i === 3 ? c.teal : c.success)), borderRadius: 5 }] },
        options: Object.assign(baseOptions(c, { noLegend: true }), { scales: { x: { grid: { display: false }, ticks: { color: c.text }, title: { display: true, text: "Predicted score", color: c.text } }, y: { beginAtZero: true, ticks: { color: c.text, precision: 0 }, grid: { color: c.grid } } } }),
      }));
      const imp = a.feature_importance;
      Charts.make("importanceChart", (c) => ({
        type: "bar",
        data: { labels: imp.labels, datasets: [{ data: imp.values, backgroundColor: imp.values.map((v, i) => (i < 2 ? c.primary : c.teal)), borderRadius: 6 }] },
        options: { indexAxis: "y", responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: (t) => t.parsed.x + "% of the model's accuracy" } } }, scales: { x: { grid: { color: c.grid }, ticks: { color: c.text, callback: (v) => v + "%" } }, y: { grid: { display: false }, ticks: { color: c.text } } } },
      }));

      // what the training data says (real averages from the dataset)
      const di = a.dataset_insights;
      Charts.make("dsAttendanceChart", (c) => ({
        type: "bar",
        data: { labels: di.attendance.labels, datasets: [{ label: "Avg real exam score", data: di.attendance.avg_score, backgroundColor: c.primary, borderRadius: 6, maxBarThickness: 40 }] },
        options: baseOptions(c, { scoreAxis: true, noLegend: true }),
      }));
      Charts.make("dsStudyChart", (c) => ({
        type: "bar",
        data: { labels: di.study_hours.labels, datasets: [{ label: "Avg real exam score", data: di.study_hours.avg_score, backgroundColor: c.teal, borderRadius: 6, maxBarThickness: 40 }] },
        options: baseOptions(c, { scoreAxis: true, noLegend: true }),
      }));
      Charts.make("dsAccessChart", (c) => ({
        type: "bar",
        data: { labels: di.access_to_resources.labels.concat(di.tutoring_sessions.labels.map((l) => l + " tutoring")), datasets: [{ label: "Avg real exam score", data: di.access_to_resources.avg_score.concat(di.tutoring_sessions.avg_score), backgroundColor: di.access_to_resources.labels.map(() => c.accent).concat(di.tutoring_sessions.labels.map(() => c.success)), borderRadius: 6, maxBarThickness: 34 }] },
        options: baseOptions(c, { scoreAxis: true, noLegend: true }),
      }));
      $("#dsNote").textContent = `Average real final exam score of the ${di.records.toLocaleString()} training records (overall average ${di.avg_score}), grouped by each factor.`;

      // factor averages by risk level
      const f = a.factor_by_risk;
      $("#factorBody").innerHTML = RISK_LEVELS.filter((l) => f[l]).map((l) => `<tr><td>${riskBadge(l)}</td><td>${f[l].students}</td><td>${fmt1(f[l].avg_attendance)}%</td><td>${fmt1(f[l].avg_study_hours)} h</td><td>${fmt1(f[l].avg_previous_score)}</td><td>${fmt1(f[l].avg_tutoring)}</td><td>${f[l].low_access_pct}%</td></tr>`).join("")
        || `<tr><td colspan="7" class="muted small">No students for this filter.</td></tr>`;

      // recommendations
      $("#recBody").innerHTML = a.recommendations.length ? a.recommendations.map((r) => `<tr>
          <td class="cell-name"><a href="students.html?view=${r.student_id}">${esc(r.name)}</a><div class="small muted">${esc(r.roll_no)}</div></td>
          <td>${esc(r.class_name || "-")}</td><td>${fmt1(r.predicted_score)} ${riskBadge(r.risk)}</td>
          <td>${r.top_action ? `${esc(r.top_action.action)} <b class="gain">${signed(r.top_action.gain)}</b>` : "<span class='muted'>No change helps further</span>"}</td>
          <td>${fmt1(r.combined.new_score)} ${riskBadge(r.combined.new_risk)}</td></tr>`).join("")
        : `<tr><td colspan="5"><div class="empty-state"><i class="fa-solid fa-face-smile"></i><p>No At Risk or Average students for this filter.</p></div></td></tr>`;

      $("#insightCards").innerHTML = a.insights.map((t) => `<div class="card">
          <div class="stat-icon icon-tint-${t.tone} mb-16" style="width:38px;height:38px;font-size:15px;"><i class="fa-solid ${t.icon}"></i></div>
          <h3 style="font-size:14.5px;margin-bottom:6px;">${esc(t.title)}</h3><p class="small muted">${esc(t.text)}</p></div>`).join("");
    }
    $("#applyFiltersBtn").addEventListener("click", load);
    $("#resetFiltersBtn").addEventListener("click", () => { classSel.value = ""; subjSel.value = ""; load(); });
    $("#exportRecBtn").addEventListener("click", async () => {
      try {
        const params = new URLSearchParams();
        if (classSel.value) params.set("class_name", classSel.value);
        if (subjSel.value) params.set("subject", subjSel.value);
        const a = await API.get("/analytics" + (params.toString() ? "?" + params : ""));
        downloadCsv("edupredict-recommendations.csv", ["Roll No", "Name", "Class", "Subject", "Predicted Score", "Risk", "Top Recommendation", "Expected Gain", "Score With All Changes", "Risk With All Changes"],
          a.recommendations.map((r) => [r.roll_no, r.name, r.class_name, r.subject, r.predicted_score, r.risk, r.top_action ? r.top_action.action : "", r.top_action ? r.top_action.gain : "", r.combined.new_score, r.combined.new_risk]));
      } catch (err) { showError(err, "Export failed"); }
    });
    await load();
    if (location.hash === "#recommendations") $("#recommendations")?.scrollIntoView({ behavior: "smooth" });
  }

  /* ---------- Students page ---------- */
  async function initStudents() {
    const tbody = $("#studentsBody");
    let students = [], filtered = [];
    let sortKey = "name", sortDir = 1, page = 1;
    const perPage = 10;

    const classOptions = (cur) => {
      const all = Array.from(new Set(CLASSES.concat(students.map((s) => s.class_name).filter(Boolean)))).sort();
      return all.map((c) => `<option ${c === cur ? "selected" : ""}>${esc(c)}</option>`).join("");
    };
    async function reload() {
      try { students = await API.get("/students"); } catch (err) { showError(err, "Could not load students"); students = []; }
      students.forEach((s) => {
        s.predicted = s.prediction ? s.prediction.predicted_score : null;
        s.risk = s.prediction ? s.prediction.risk : "Incomplete";
      });
      const cf = $("#classFilter"), cur = cf.value;
      cf.innerHTML = `<option value="all">All classes</option>` + Array.from(new Set(students.map((s) => s.class_name).filter(Boolean))).sort().map((c) => `<option>${esc(c)}</option>`).join("");
      cf.value = Array.from(cf.options).some((o) => o.value === cur) ? cur : "all";
      applyFilters(false);
    }
    function applyFilters(resetPage = true) {
      const q = ($("#studentSearch").value || "").toLowerCase();
      const riskFilter = $("#riskFilter").value, classFilter = $("#classFilter").value;
      filtered = students.filter((s) => {
        const hay = [s.name, s.roll_no, s.class_name, s.subject].join(" ").toLowerCase();
        return hay.includes(q) && (riskFilter === "all" || s.risk === riskFilter) && (classFilter === "all" || s.class_name === classFilter);
      });
      filtered.sort((a, b) => {
        const x = a[sortKey], y = b[sortKey];
        if (x === y) return 0;
        if (x === null || x === undefined) return 1;
        if (y === null || y === undefined) return -1;
        return (typeof x === "number" ? x - y : String(x).localeCompare(String(y))) * sortDir;
      });
      if (resetPage) page = 1;
      page = Math.min(page, Math.max(1, Math.ceil(filtered.length / perPage)));
      render();
    }
    function render() {
      const rows = filtered.slice((page - 1) * perPage, page * perPage);
      tbody.innerHTML = rows.length ? rows.map((s) => `<tr>
          <td>${esc(s.roll_no)}</td><td class="cell-name">${esc(s.name)}</td><td>${esc(s.class_name || "-")}</td><td>${esc(s.subject || "-")}</td>
          <td>${fmt1(s.attendance)}%</td><td>${fmt1(s.previous_score)}</td><td>${s.predicted === null ? "-" : fmt1(s.predicted)}</td><td>${riskBadge(s.risk)}</td>
          <td><div class="row-actions">
            <button class="icon-btn" data-view="${s.id}" title="View details &amp; recommendations" aria-label="View"><i class="fa-solid fa-eye"></i></button>
            <button class="icon-btn" data-edit="${s.id}" title="Edit" aria-label="Edit"><i class="fa-solid fa-pen"></i></button>
            <a class="icon-btn" href="predict.html?student=${s.id}" title="Open in Predict" aria-label="Predict"><i class="fa-solid fa-bullseye"></i></a>
            <button class="icon-btn" data-delete="${s.id}" title="Delete" aria-label="Delete"><i class="fa-solid fa-trash"></i></button>
          </div></td></tr>`).join("")
        : `<tr><td colspan="9"><div class="empty-state"><i class="fa-solid fa-user-slash"></i><p>${students.length ? "No students match your search or filter." : "No students yet. Click Add Student."}</p></div></td></tr>`;
      renderPagination();
      $("#studentsCount").textContent = filtered.length + " student" + (filtered.length === 1 ? "" : "s");
    }
    function renderPagination() {
      const totalPages = Math.max(1, Math.ceil(filtered.length / perPage));
      const wrap = $("#studentsPagination");
      let html = `<button ${page === 1 ? "disabled" : ""} data-page-nav="prev" aria-label="Previous page"><i class="fa-solid fa-chevron-left"></i></button>`;
      for (let i = 1; i <= totalPages; i++) html += `<button class="${i === page ? "active" : ""}" data-page-num="${i}">${i}</button>`;
      html += `<button ${page === totalPages ? "disabled" : ""} data-page-nav="next" aria-label="Next page"><i class="fa-solid fa-chevron-right"></i></button>`;
      wrap.innerHTML = html;
      $$("[data-page-num]", wrap).forEach((b) => b.addEventListener("click", () => { page = parseInt(b.dataset.pageNum); render(); }));
      $('[data-page-nav="prev"]', wrap)?.addEventListener("click", () => { if (page > 1) { page--; render(); } });
      $('[data-page-nav="next"]', wrap)?.addEventListener("click", () => { if (page < totalPages) { page++; render(); } });
    }

    $("#studentSearch").addEventListener("input", () => applyFilters());
    $("#riskFilter").addEventListener("change", () => applyFilters());
    $("#classFilter").addEventListener("change", () => applyFilters());
    $$("[data-sort]").forEach((th) => th.addEventListener("click", () => {
      const key = th.dataset.sort;
      sortDir = sortKey === key ? -sortDir : 1;
      sortKey = key;
      $$("[data-sort] i").forEach((i) => (i.className = "fa-solid fa-sort"));
      $("i", th).className = "fa-solid " + (sortDir === 1 ? "fa-sort-up" : "fa-sort-down");
      applyFilters(false);
    }));

    async function viewStudent(id) {
      const s = students.find((x) => String(x.id) === String(id));
      if (!s) return;
      const p = s.prediction;
      $("#viewStudentBody").innerHTML = `
        <div class="grid grid-2" style="gap:12px;">
          <div><label>Roll No.</label><p>${esc(s.roll_no)}</p></div>
          <div><label>Name</label><p>${esc(s.name)}</p></div>
          <div><label>Class</label><p>${esc(s.class_name || "-")}</p></div>
          <div><label>Subject</label><p>${esc(s.subject || "-")}</p></div>
          <div><label>Attendance</label><p>${fmt1(s.attendance)}%</p></div>
          <div><label>Previous exam score</label><p>${fmt1(s.previous_score)}</p></div>
          <div><label>Weekly study hours</label><p>${fmt1(s.study_hours)}</p></div>
          <div><label>Tutoring sessions / month</label><p>${fmt1(s.tutoring_sessions)}</p></div>
          <div><label>Access to resources</label><p>${esc(s.access_to_resources || "-")}</p></div>
          <div><label>Predicted score (model, now)</label><p>${p ? `<b>${fmt1(p.predicted_score)}</b> · Grade ${esc(p.grade)} · ${riskBadge(p.risk)}` : "Incomplete record"}</p></div>
        </div>
        <div class="small muted mt-8">${s.latest_saved ? `Last saved prediction: ${fmt1(s.latest_saved.predicted_score)} (${esc(s.latest_saved.risk)}) on ${fmtDateTime(s.latest_saved.created_at)}` : "No prediction saved to history yet."}</div>
        <div class="divider"></div>
        <h4 style="font-size:13.5px;margin-bottom:8px;">Recommendations (calculated by the model)</h4>
        <div id="viewRecs" class="small muted">Loading…</div>`;
      $("#viewPredictLink").href = "predict.html?student=" + s.id;
      $("#viewSaveBtn").disabled = !p;
      $("#viewSaveBtn").dataset.id = s.id;
      openModal("viewStudentModal");
      if (!p) { $("#viewRecs").textContent = "Fill in all 5 inputs (edit the student) to get recommendations."; return; }
      try {
        const r = await API.get(`/students/${s.id}/recommendations`);
        $("#viewRecs").innerHTML = r.recommendations.length
          ? r.recommendations.map((x) => `<div class="suggestion-item"><i class="fa-solid fa-arrow-trend-up"></i><span>${esc(x.action)} <b class="gain">${signed(x.gain)}</b> <span class="muted">→ ${fmt1(x.new_score)}</span> <span class="badge ${x.priority === "High" ? "badge-danger" : x.priority === "Medium" ? "badge-warning" : "badge-primary"}">${x.priority} priority</span></span></div>`).join("") +
            `<div class="small muted mt-8">All together: ${fmt1(r.combined.new_score)} (${signed(r.combined.gain)}, ${esc(r.combined.new_risk)})</div>`
          : "All changeable factors are already at their best levels.";
      } catch (err) { $("#viewRecs").textContent = err.message; }
    }
    $("#viewSaveBtn").addEventListener("click", async (e) => {
      const btn = e.currentTarget, id = btn.dataset.id;
      const s = students.find((x) => String(x.id) === id);
      btn.disabled = true;
      try {
        await API.post("/predict", Object.assign({ student_id: +id, subject: s.subject }, Object.fromEntries(INPUT_FIELDS.map((f) => [f, s[f]]))));
        toast("Prediction saved to history.", "success", "Saved");
        closeModal("viewStudentModal");
        reload();
      } catch (err) { btn.disabled = false; showError(err, "Could not save"); }
    });

    function openStudentForm(s) {
      const editing = !!s;
      $("#studentFormTitle").textContent = editing ? "Edit student" : "Add a student";
      $("#studentFormSubmit").textContent = editing ? "Save Changes" : "Add Student";
      $("#studentForm").dataset.id = editing ? s.id : "";
      $("#fStudentClass").innerHTML = classOptions(editing ? s.class_name : CLASSES[0]);
      $("#fStudentSubject").value = editing && s.subject ? s.subject : Prefs.get().defaultSubject;
      $("#fStudentName").value = editing ? s.name : "";
      $("#fStudentRoll").value = editing ? s.roll_no : "";
      $("#fStudentAttendance").value = editing ? s.attendance ?? "" : "";
      $("#fStudentScore").value = editing ? s.previous_score ?? "" : "";
      $("#fStudentStudy").value = editing ? s.study_hours ?? "" : "";
      $("#fStudentTutoring").value = editing ? s.tutoring_sessions ?? "" : "";
      $("#fStudentAccess").value = editing ? s.access_to_resources || "" : "";
      openModal("studentModal");
      setTimeout(() => $("#fStudentName").focus(), 50);
    }
    tbody.addEventListener("click", (e) => {
      const v = e.target.closest("[data-view]"), ed = e.target.closest("[data-edit]"), del = e.target.closest("[data-delete]");
      if (v) viewStudent(v.dataset.view);
      if (ed) openStudentForm(students.find((x) => String(x.id) === ed.dataset.edit));
      if (del) {
        const s = students.find((x) => String(x.id) === del.dataset.delete);
        confirmAction(`Remove ${s.name} (${s.roll_no})? Their saved predictions are deleted too.`, async () => {
          try { await API.del("/students/" + s.id); } catch (err) { showError(err, "Could not remove"); return; }
          toast(`${s.name} was removed.`, "success", "Student removed");
          reload();
        }, "Remove");
      }
    });
    $("#addStudentBtn").addEventListener("click", () => openStudentForm(null));
    $("#exportStudentsBtn").addEventListener("click", downloadStudentReport);
    $("#studentForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const id = $("#studentForm").dataset.id;
      const data = {
        name: $("#fStudentName").value.trim(), roll_no: $("#fStudentRoll").value.trim(),
        class_name: $("#fStudentClass").value, subject: $("#fStudentSubject").value,
        attendance: $("#fStudentAttendance").value, previous_score: $("#fStudentScore").value,
        study_hours: $("#fStudentStudy").value, tutoring_sessions: $("#fStudentTutoring").value,
        access_to_resources: $("#fStudentAccess").value,
      };
      if (!data.name || !data.roll_no) { toast("Name and roll number are required.", "error", "Missing details"); return; }
      if (INPUT_FIELDS.some((f) => data[f] === "")) { toast("Please fill in all 5 academic fields so the model can predict.", "error", "Missing details"); return; }
      const btn = $("#studentFormSubmit");
      btn.disabled = true;
      try {
        const saved = id ? await API.put("/students/" + id, data) : await API.post("/students", data);
        closeModal("studentModal");
        toast(`${saved.name}: predicted ${saved.prediction ? fmt1(saved.prediction.predicted_score) + " (" + saved.prediction.risk + ")" : "-"}.`, "success", id ? "Student updated" : "Student added");
        await reload();
      } catch (err) { showError(err, id ? "Could not update" : "Could not add student"); }
      btn.disabled = false;
    });

    if (qs("q")) $("#studentSearch").value = qs("q");
    await reload();
    if (qs("add")) openStudentForm(null);
    if (qs("view")) viewStudent(qs("view"));
  }

  /* ---------- Model info page ---------- */
  async function initModelInfo() {
    const set = (id, v) => { const n = $("#" + id); if (n) n.textContent = v; };
    let info;
    try { info = await API.get("/model-info"); } catch (err) {
      set("miModel", "Backend offline");
      set("miVersionText", "Start the Flask backend (python app.py) to see the real model details.");
      showError(err, "Could not load model info");
      return;
    }
    const pct = (x) => (100 * x).toFixed(1);
    const niceName = { LinearRegression: "Linear Regression", RandomForest: "Random Forest" };
    set("miModel", niceName[info.model_name] || info.model_name);
    set("miWithin3", pct(info.within_3_marks) + "%");
    set("miRecords", info.training_records.toLocaleString());
    set("miMae", info.mae.toFixed(2));
    set("miVersionText", info.model_version + " · trained " + info.trained_at.replace("T", " "));
    set("miSplit", `${info.train_rows.toLocaleString()} training rows · ${info.test_rows.toLocaleString()} test rows`);
    set("miDataNote", info.data_note);

    const imp = info.feature_importance;
    Charts.make("featureImportanceChart", (c) => ({
      type: "bar",
      data: { labels: imp.labels, datasets: [{ data: imp.values, backgroundColor: imp.values.map((v, i) => (i < 2 ? c.primary : i < 4 ? c.teal : c.accent)), borderRadius: 6 }] },
      options: { indexAxis: "y", responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: (t) => t.parsed.x + "%" } } }, scales: { x: { grid: { color: c.grid }, ticks: { color: c.text, callback: (v) => v + "%" } }, y: { grid: { display: false }, ticks: { color: c.text } } } },
    }));
    const types = { "Attendance %": ["Numeric", "0–100%"], "Previous Exam Score": ["Numeric", "0–100"], "Weekly Study Hours": ["Numeric", "0–80 hrs / week"], "Tutoring Sessions": ["Numeric", "0–30 / month"], "Access to Resources": ["Category", "Low / Medium / High"] };
    $("#miFeatureRows").innerHTML = imp.labels.map((l, i) => {
      const v = imp.values[i];
      const level = v >= 20 ? ["High", "badge-primary"] : v >= 8 ? ["Medium", "badge-teal"] : ["Low", "badge-warning"];
      return `<tr><td class="cell-name">${esc(l)}</td><td>${types[l][0]}</td><td>${types[l][1]}</td><td><span class="badge ${level[1]}">${level[0]} (${v}%)</span></td></tr>`;
    }).join("");

    const metrics = [
      { label: "Within ±3 marks (test set)", value: +pct(info.within_3_marks) },
      { label: "Within ±3 marks (5-fold check)", value: +pct(info.cv_within_3_marks) },
      { label: "R² score (test set)", value: +pct(info.r2_score) },
      { label: "R² score (5-fold check)", value: +pct(info.cv_r2_score) },
    ];
    $("#metricBars").innerHTML = metrics.map((m) => `<div class="progress-row"><div class="pr-top"><span>${m.label}</span><span>${m.value}%</span></div><div class="progress-track"><div class="progress-fill" style="width:${m.value}%"></div></div></div>`).join("") +
      `<p class="small muted" style="margin-top:10px;">Average error (MAE): ${info.mae.toFixed(2)} marks · RMSE: ${info.rmse.toFixed(2)} marks. R² is shown as the percentage of score variation explained. About 30% of the score in this synthetic dataset is random noise, so no model can reach a much higher R².</p>`;

    $("#miCompareBody").innerHTML = Object.entries(info.all_models).map(([name, m]) => `<tr>
        <td class="cell-name">${esc(niceName[name] || name)} ${name === info.model_name ? '<span class="badge badge-success">Selected</span>' : ""}</td>
        <td>${m.mae.toFixed(2)}</td><td>${m.rmse.toFixed(2)}</td><td>${m.r2_score.toFixed(3)}</td><td>${pct(m.within_3_marks)}%</td><td>${m.cv_r2_score.toFixed(3)}</td><td>${pct(m.cv_within_3_marks)}%</td></tr>`).join("");
    $("#miRiskBands").innerHTML = Object.entries(info.risk_bands).map(([k, v]) => `<div class="progress-row"><div class="pr-top">${riskBadge(k)}<span class="small">${esc(v)}</span></div></div>`).join("");
  }

  /* ---------- History page ---------- */
  async function initHistory() {
    const tbody = $("#historyBody");
    let history = [], filtered = [];
    let sortKey = "created_at", sortDir = -1;

    async function reload() {
      try { history = await API.get("/predictions"); } catch (err) { showError(err, "Could not load history"); history = []; }
      const sf = $("#historySubjectFilter"), cur = sf.value;
      sf.innerHTML = `<option value="all">All subjects</option>` + Array.from(new Set(history.map((h) => h.subject).filter(Boolean))).sort().map((x) => `<option>${esc(x)}</option>`).join("");
      sf.value = Array.from(sf.options).some((o) => o.value === cur) ? cur : "all";
      applyFilters();
    }
    function applyFilters() {
      const q = ($("#historySearch").value || "").toLowerCase();
      const riskFilter = $("#historyRiskFilter").value, subjFilter = $("#historySubjectFilter").value;
      filtered = history.filter((h) => [h.student_name, h.subject, h.roll_no, h.class_name].join(" ").toLowerCase().includes(q)
        && (riskFilter === "all" || h.risk === riskFilter) && (subjFilter === "all" || h.subject === subjFilter));
      filtered.sort((a, b) => {
        const x = a[sortKey], y = b[sortKey];
        if (sortKey === "created_at") return (toDate(x) - toDate(y)) * sortDir;
        return (typeof x === "number" ? x - y : String(x || "").localeCompare(String(y || ""))) * sortDir;
      });
      render();
    }
    const inputsText = (i) => i && i.attendance !== null && i.attendance !== undefined
      ? `${fmt1(i.attendance)}% · ${fmt1(i.previous_score)} · ${fmt1(i.study_hours)} h · ${fmt1(i.tutoring_sessions)} · ${esc(i.access_to_resources)}` : "<span class='muted'>not stored</span>";
    function render() {
      tbody.innerHTML = filtered.length ? filtered.map((h) => `<tr>
          <td>${fmtDateTime(h.created_at)}</td><td class="cell-name">${esc(h.student_name || "Unknown")}</td><td>${esc(h.roll_no || "-")}</td><td>${esc(h.subject || "-")}</td>
          <td class="small">${inputsText(h.inputs)}</td><td><b>${fmt1(h.predicted_score)}</b></td><td>${esc(h.grade || "-")}</td><td>${riskBadge(h.risk)}</td><td>${h.confidence === null ? "-" : h.confidence + "%"}</td>
          <td><div class="row-actions"><button class="icon-btn" data-hdelete="${h.id}" title="Delete" aria-label="Delete"><i class="fa-solid fa-trash"></i></button></div></td></tr>`).join("")
        : `<tr><td colspan="10"><div class="empty-state"><i class="fa-solid fa-inbox"></i><p>${history.length ? "No records match your filter." : "No predictions saved yet. Use Predict Performance and click Save to History."}</p></div></td></tr>`;
      $("#historyCount").textContent = filtered.length + " record" + (filtered.length === 1 ? "" : "s");
    }

    $("#historySearch").addEventListener("input", applyFilters);
    $("#historyRiskFilter").addEventListener("change", applyFilters);
    $("#historySubjectFilter").addEventListener("change", applyFilters);
    $$("[data-hsort]").forEach((th) => th.addEventListener("click", () => {
      const key = th.dataset.hsort;
      sortDir = sortKey === key ? -sortDir : 1;
      sortKey = key;
      $$("[data-hsort] i").forEach((i) => (i.className = "fa-solid fa-sort"));
      $("i", th).className = "fa-solid " + (sortDir === 1 ? "fa-sort-up" : "fa-sort-down");
      applyFilters();
    }));
    tbody.addEventListener("click", (e) => {
      const del = e.target.closest("[data-hdelete]");
      if (!del) return;
      confirmAction("Delete this prediction record?", async () => {
        try { await API.del("/predictions/" + del.dataset.hdelete); } catch (err) { showError(err, "Could not delete"); return; }
        toast("Record deleted.", "success");
        reload();
      }, "Delete");
    });
    $("#clearHistoryBtn").addEventListener("click", () => {
      confirmAction("Clear ALL saved predictions for every student? Students are kept. This cannot be undone.", async () => {
        try { const r = await API.del("/predictions"); toast(`${r.deleted} records deleted.`, "success", "History cleared"); } catch (err) { showError(err, "Could not clear"); return; }
        reload();
      }, "Clear all");
    });
    $("#exportCsvBtn").addEventListener("click", () => {
      downloadCsv("prediction-history.csv", ["Date", "Student", "Roll No", "Class", "Subject", "Attendance %", "Previous Score", "Weekly Study Hours", "Tutoring / Month", "Access", "Predicted Score", "Grade", "Risk", "Confidence %", "Model Version"],
        filtered.map((h) => [fmtDateTime(h.created_at), h.student_name, h.roll_no, h.class_name, h.subject, h.inputs.attendance, h.inputs.previous_score, h.inputs.study_hours, h.inputs.tutoring_sessions, h.inputs.access_to_resources, h.predicted_score, h.grade, h.risk, h.confidence, h.model_version]));
      toast(`${filtered.length} records exported.`, "success", "Exported");
    });
    await reload();
  }

  /* ---------- Settings page ---------- */
  async function initSettings() {
    // tabs (also reachable as settings.html#preferences)
    function showTab(name) {
      if (!document.getElementById("tab-" + name)) name = "profile";
      $$(".tab-btn").forEach((b) => b.classList.toggle("active", b.dataset.tab === name));
      $$(".tab-panel").forEach((p) => p.classList.toggle("active", p.id === "tab-" + name));
    }
    $$(".tab-btn").forEach((btn) => btn.addEventListener("click", () => { showTab(btn.dataset.tab); history.replaceState(null, "", "#" + btn.dataset.tab); }));
    showTab(location.hash.slice(1) || "profile");

    // profile (stored in the database)
    try {
      const me = await API.get("/auth/me");
      Auth.setUser(me);
      $("#setName").value = me.name;
      $("#setEmail").value = me.email;
      $("#setRole").value = me.role;
      $("#memberSince").textContent = "Account created " + fmtDate(me.created_at);
    } catch (err) { showError(err, "Could not load profile"); }
    $("#profileForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        const me = await API.put("/auth/me", { name: $("#setName").value.trim(), email: $("#setEmail").value.trim(), role: $("#setRole").value.trim() });
        Auth.setUser(me);
        updateUserChip(me);
        toast("Your profile has been saved.", "success", "Saved");
      } catch (err) { showError(err, "Could not save profile"); }
    });

    // display preferences (this browser)
    const prefs = Prefs.get();
    $("#setDefaultSubject").value = prefs.defaultSubject;
    $("#swConfidence").classList.toggle("on", !!prefs.showConfidence);
    $("#swDark").classList.toggle("on", document.documentElement.getAttribute("data-theme") === "dark");
    $$(".switch[data-switch]").forEach((sw) => sw.addEventListener("click", () => sw.classList.toggle("on")));
    $("#swDark").addEventListener("click", () => applyTheme($("#swDark").classList.contains("on") ? "dark" : "light"));
    $("#prefsForm").addEventListener("submit", (e) => {
      e.preventDefault();
      Prefs.save({ defaultSubject: $("#setDefaultSubject").value, showConfidence: $("#swConfidence").classList.contains("on") });
      toast("Preferences saved for this browser.", "success", "Saved");
    });

    // risk levels (read-only, from the model)
    API.get("/model-info").then((info) => {
      $("#riskBandRows").innerHTML = Object.entries(info.risk_bands).map(([k, v]) => `<tr><td>${riskBadge(k)}</td><td>${esc(v)}</td></tr>`).join("");
    }).catch(() => { /* shown elsewhere */ });

    // account
    $("#passwordForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const cur = $("#currentPassword").value, p1 = $("#newPassword").value, p2 = $("#confirmPassword").value;
      if (!cur) { toast("Enter your current password.", "error"); return; }
      if (p1.length < 6) { toast("New password must be at least 6 characters.", "error"); return; }
      if (p1 !== p2) { toast("New passwords do not match.", "error"); return; }
      try {
        await API.post("/auth/change-password", { current_password: cur, new_password: p1 });
        $("#passwordForm").reset();
        toast("Your password has been changed.", "success", "Password updated");
      } catch (err) { showError(err, "Could not change password"); }
    });
    $("#deleteAccountBtn").addEventListener("click", () => {
      confirmAction("Delete your EduPredict login permanently? Students and predictions are shared class data and are kept.", async () => {
        try { await API.del("/auth/me"); } catch (err) { showError(err, "Could not delete account"); return; }
        Auth.clear();
        location.href = "login.html?reason=deleted";
      }, "Delete account");
    });
  }

  /* ---------- Contact page ---------- */
  function initContact() {
    const form = $("#contactForm");
    const fields = ["contactName", "contactEmail", "contactSubject", "contactMessage"];
    const user = Auth.user();
    if (user) { $("#contactName").value = user.name; $("#contactEmail").value = user.email; }
    function validate(id) {
      const el = $("#" + id), err = $("#err-" + id);
      let valid = true, msg = "";
      const v = el.value.trim();
      if (!v) { valid = false; msg = "This field is required."; }
      else if (id === "contactEmail" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) { valid = false; msg = "Enter a valid email address."; }
      else if (id === "contactMessage" && v.length < 10) { valid = false; msg = "Message should be at least 10 characters."; }
      el.classList.toggle("invalid", !valid);
      if (err) { err.textContent = msg; err.classList.toggle("show", !valid); }
      return valid;
    }
    fields.forEach((id) => $("#" + id)?.addEventListener("input", () => validate(id)));
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!fields.map(validate).every(Boolean)) { toast("Please fill in all fields correctly.", "error", "Check the form"); return; }
      try {
        await API.post("/contact", { name: $("#contactName").value.trim(), email: $("#contactEmail").value.trim(), subject: $("#contactSubject").value, message: $("#contactMessage").value.trim() });
        toast("Your message was saved for the project team.", "success", "Message sent");
        $("#contactSubject").value = "";
        $("#contactMessage").value = "";
      } catch (err) { showError(err, "Could not send"); }
    });
    $$(".accordion-item").forEach((item) => {
      const head = $(".accordion-head", item), body = $(".accordion-body", item);
      head.addEventListener("click", () => {
        const isOpen = item.classList.contains("open");
        $$(".accordion-item").forEach((i) => { i.classList.remove("open"); $(".accordion-body", i).style.maxHeight = null; });
        if (!isOpen) { item.classList.add("open"); body.style.maxHeight = body.scrollHeight + "px"; }
      });
    });
  }

  /* ---------------- init ---------------- */
  const controllers = {
    home: initHome, login: initLogin, register: initRegister, dashboard: initDashboard, predict: initPredict,
    analytics: initAnalytics, students: initStudents, "model-info": initModelInfo, history: initHistory,
    settings: initSettings, contact: initContact,
  };

  function init() {
    initTheme();
    const page = document.body.dataset.page;
    if (!PUBLIC_PAGES.includes(page) && !Auth.loggedIn()) { Auth.goToLogin(); return; }

    if (page === "home") { renderHomeLayout(); bindHomeNavEvents(); }
    else if (page === "login" || page === "register") { $("#themeSwitch")?.addEventListener("click", toggleTheme); }
    else {
      renderLayout();
      bindLayoutEvents();
      bindDropdowns();
      API.get("/auth/me").then((me) => { Auth.setUser(me); updateUserChip(me); }).catch((err) => { if (err.offline) showOfflineBanner(); });
      refreshAlertDot();
    }
    applyTheme(document.documentElement.getAttribute("data-theme") || "light"); // sync icons in injected markup
    bindModalDismiss();
    const run = controllers[page];
    if (run) Promise.resolve(run()).catch((err) => showError(err));
  }

  // exposed for the console and tests/test_frontend.js
  window.EP = { API, Auth, Prefs, esc, riskFromScore, riskBadgeClass, toast, fmt1, downloadCsv };
  if (!window.EP_NO_INIT) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
    else init();
  }
})();
