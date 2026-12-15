"use strict";
/* TelefonKrakowRP – telefon gracza. Dane i logowanie są po stronie bota (osobny telefon dla każdej osoby). */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const fmt = n => n && n.length === 9 ? `${n.slice(0, 3)}-${n.slice(3, 6)}-${n.slice(6)}` : (n || "");
const zl = v => new Intl.NumberFormat("pl-PL").format(Math.round(v || 0)) + " zł";
const hm = ts => new Date(ts * 1000).toLocaleTimeString("pl-PL", {hour: "2-digit", minute: "2-digit"});
const ago = ts => {
  const s = Date.now() / 1000 - ts;
  if (s < 60) return "teraz"; if (s < 3600) return Math.floor(s / 60) + " min";
  if (s < 86400) return Math.floor(s / 3600) + " godz."; return Math.floor(s / 86400) + " d.";
};
const initials = s => (s || "?").replace(/[^\p{L}\p{N} ]/gu, "").split(" ").filter(Boolean).slice(0, 2).map(w => w[0]).join("").toUpperCase() || "?";

const S = {me: null, wallet: {cash: 0, bank: 0}, settings: {}, unread: 0, radio: [], services: [], tracks: [], session: false,
  contacts: [], app: null, call: null, callTimer: null, ws: null};

/* Adres bota: pusty = ta sama strona (telefon serwowany przez bota); na GitHub Pages ustawiony w static/config.js. */
const BASE = String(window.KRP_API || "").replace(/\/+$/, "");
const TOKEN_KEY = "krp_telefon";
const APP_URL = "https://github.com/ktos950/telefonkrakowrp/releases/latest/download/TelefonKrakowRP.exe";
(() => {  // link z Discorda na GitHub Pages: ...#t=TOKEN (część po # nigdy nie trafia do żadnego serwera)
  const m = location.hash.match(/^#t=([A-Za-z0-9_-]{20,64})$/);
  if (m) { localStorage.setItem(TOKEN_KEY, m[1]); history.replaceState(null, "", location.pathname + location.search); }
})();
const token = () => localStorage.getItem(TOKEN_KEY);

/* ---------- API ---------- */
async function api(path, opt = {}) {
  if (S.air && !path.startsWith("/api/status")) throw new Error("✈️ Tryb samolotowy – brak sieci");
  const o = {method: opt.method || (opt.body !== undefined || opt.form ? "POST" : "GET"), headers: {"X-KRP": "1"}};
  if (token()) o.headers.Authorization = "Bearer " + token();
  if (opt.form) o.body = opt.form;
  else if (opt.body !== undefined) { o.body = JSON.stringify(opt.body); o.headers["Content-Type"] = "application/json"; }
  let r;
  try { r = await fetch(BASE + path, o); } catch { throw new Error("Brak połączenia z serwerem Kraków RP."); }
  const data = await r.json().catch(() => ({ok: false, error: "Błąd serwera."}));
  if (r.status === 401 && !path.includes("/register")) { localStorage.removeItem(TOKEN_KEY); onboarding(); throw new Error(data.error); }
  if (!data.ok) throw new Error(data.error || "Coś poszło nie tak.");
  return data;
}

/* ---------- dźwięki ---------- */
let AC;
function tone(freqs, dur = .15, type = "sine", gap = 0) {
  try {
    AC = AC || new (window.AudioContext || window.webkitAudioContext)();
    const vol = (S.settings.volume ?? 70) / 100 * .25;
    let t = AC.currentTime;
    for (const f of freqs) {
      const o = AC.createOscillator(), g = AC.createGain();
      o.type = type; o.frequency.value = f; o.connect(g); g.connect(AC.destination);
      g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.0001, t + dur);
      o.start(t); o.stop(t + dur); t += dur + gap;
    }
  } catch {}
}
const quiet = () => S.settings && S.settings.dnd;
const sfx = {
  sms: () => quiet() || tone([1318, 1760], .09, "sine", .03),
  radio: () => quiet() || tone([880, 660], .07, "square", .02),
  ok: () => tone([660, 990], .08),
  ring: () => quiet() || tone([440, 480, 440, 480], .18, "sine", .05),
};
let ringLoop = null;

/* ---------- powiadomienia ---------- */
function toast(title, text, icon = "🔔", color = "#2f8cff", onclick) {
  if (title !== "Ups") { try { pushNotif(title, text, icon, color, onclick); } catch {} }
  if (title !== "Ups" && S.settings && S.settings.dnd && !["🚨", "🚒", "🆘", "⚠️", "🪫"].includes(icon)) return;  // Nie przeszkadzać
  const el = document.createElement("div");
  el.className = "toast";
  el.innerHTML = `<div class="ti" style="background:${color}">${icon}</div><div><b>${esc(title)}</b><span>${esc(text)}</span></div>`;
  el.onclick = () => { close(); onclick && onclick(); };
  $("#toasts").prepend(el);
  const close = () => { el.classList.add("out"); setTimeout(() => el.remove(), 300); };
  setTimeout(close, 4200);
}
const fail = e => toast("Ups", e.message || String(e), "⚠️", "#ff3b4e");

/* ---------- zegar / ustawienia wyglądu ---------- */
function tick() {
  const d = new Date();
  $("#clock").textContent = d.toLocaleTimeString("pl-PL", {hour: "2-digit", minute: "2-digit"});
  const t = $("#wgTime"); if (t) t.textContent = $("#clock").textContent;
}
setInterval(tick, 1000);
function applySettings() {
  const st = S.settings, wall = $("#wall");
  wall.className = "wall";
  if (st.wallpaper === "custom" && st.custom) wall.style.backgroundImage = `url(${BASE}/u/${encodeURIComponent(st.custom)})`;
  else { wall.style.backgroundImage = ""; wall.classList.add("w-" + (st.wallpaper || "wawel")); }
  $("#dim").style.opacity = (100 - (st.brightness ?? 100)) / 100 * .8;
}
window.sensitivity = () => (S.settings.sensitivity ?? 100) / 100;
async function saveSettings(patch) {
  Object.assign(S.settings, patch); applySettings();
  try { S.settings = (await api("/api/settings", {body: patch})).settings; } catch (e) { fail(e); }
}

/* ---------- ekran główny ---------- */
const APPS = [
  {id: "telefon", name: "Telefon", icon: "📞", bg: "linear-gradient(160deg,#4cd964,#1fa34a)"},
  {id: "sms", name: "SMS", icon: "💬", bg: "linear-gradient(160deg,#5ac8fa,#1677ff)"},
  {id: "krakchat", name: "KrakChat", icon: "💭", bg: "linear-gradient(160deg,#00c6ff,#7a3cff 60%,#ff4f9a)"},
  {id: "policja", name: "Policja", icon: "👮", bg: "linear-gradient(160deg,#2f6bff,#0b2a6e)", police: true},
  {id: "eremiza", name: "e-Remiza", icon: "🚒", bg: "linear-gradient(160deg,#ff5f3c,#a3120a)", osp: true},
  {id: "krakgram", name: "Krakgram", icon: "📸", bg: "linear-gradient(45deg,#feda75,#fa7e1e,#d62976,#962fbf,#4f5bd5)"},
  {id: "bank", name: "Bank", icon: "🏦", bg: "linear-gradient(160deg,#1b5fd1,#0b2d6e)"},
  {id: "mobywatel", name: "mObywatel", icon: "🦅", bg: "linear-gradient(160deg,#ffffff 0 50%,#dc143c 50%)"},
  {id: "muzyka", name: "Muzyka", icon: "🎵", bg: "linear-gradient(160deg,#ff2d55,#8a1fd1)"},
  {id: "urban", name: "Urban RP", icon: "🚕", bg: "linear-gradient(160deg,#2b2b2b,#000)"},
  {id: "drogowa", name: "Pomoc drogowa", icon: "🚛", bg: "linear-gradient(160deg,#ffb300,#e65100)"},
  {id: "krakbet", name: "KrakBet", icon: "⚽", bg: "linear-gradient(160deg,#1ed760,#0a5c2c)"},
  {id: "pogoda", name: "Pogoda", icon: "🌤️", bg: "linear-gradient(160deg,#4fb3ff,#1c5fd6)"},
  {id: "radio", name: "Radio", icon: "📻", bg: "linear-gradient(160deg,#3a4a3a,#111a11)"},
  {id: "aparat", name: "Aparat", icon: "📷", bg: "linear-gradient(160deg,#606a7a,#252a33)"},
  {id: "galeria", name: "Galeria", icon: "🖼️", bg: "linear-gradient(160deg,#fff,#dfe7f5)"},
  {id: "mapa", name: "KRKmaps", icon: "🗺️", bg: "linear-gradient(160deg,#2fd06f,#0f7a3d)"},
  {id: "112", name: "112", icon: "🚨", bg: "linear-gradient(160deg,#ff5a6a,#b3001b)"},
  {id: "golab", name: "Gołąb Hop", icon: "🐦", bg: "linear-gradient(160deg,#ffd166,#f08a24)"},
  {id: "golebie", name: "Wściekłe Gołębie", icon: "🎯", bg: "linear-gradient(160deg,#ff7b54,#b8325a)"},
  {id: "snake", name: "Snake", icon: "🐍", bg: "linear-gradient(160deg,#4cd964,#0b6b2a)"},
  {id: "saper", name: "Saper", icon: "💣", bg: "linear-gradient(160deg,#9aa4b5,#3a4252)"},
  {id: "g2048", name: "2048", icon: "🔢", bg: "linear-gradient(160deg,#f3c55a,#e2873b)"},
  {id: "ustawienia", name: "Ustawienia", icon: "⚙️", bg: "linear-gradient(160deg,#8e8e93,#48484a)"},
];
const DOCK = ["telefon", "sms", "krakgram", "112"];

function iconHtml(a) {
  const n = a.id === "sms" ? S.unread : a.id === "krakchat" ? S.chatUnread : a.id === "telefon" ? S.vmUnread : 0;
  const badge = n ? `<span class="badge">${n > 99 ? "99+" : n}</span>` : "";
  return `<button class="ico" data-app="${a.id}"><div class="sq" style="background:${a.bg}">${a.icon}</div><span>${esc(a.name)}</span>${badge}</button>`;
}
function renderHome() {
  const d = new Date();
  const name = S.me.rp_name || S.me.name;
  const home = $("#home");
  const widget = `
    <div class="widget">
      <div class="wg"><div class="t" id="wgTime">${d.toLocaleTimeString("pl-PL", {hour: "2-digit", minute: "2-digit"})}</div>
        <div class="d cap">${d.toLocaleDateString("pl-PL", {weekday: "long", day: "numeric", month: "long"})}</div>
        <div class="d" style="margin-top:8px;cursor:pointer" id="wgWx" data-app="pogoda">${wxShort()}</div>
        <div class="d" style="margin-top:2px">${S.session ? "🟢 sesja trwa" : "🔴 brak sesji"}</div></div>
      <div class="wg" data-app="bank" style="cursor:pointer"><div class="k">Konto</div><div class="v">${zl(S.wallet.bank)}</div>
        <div class="s">Gotówka ${zl(S.wallet.cash)}</div><div class="s" style="margin-top:8px">${esc(name)}</div><div class="s">${fmt(S.me.number)}</div></div>
    </div>`;
  const apps = APPS.filter(a => !DOCK.includes(a.id) && (!a.osp || S.osp) && (!a.police || S.police));
  // 1) szkielet, żeby zmierzyć, ile miejsca jest naprawdę na tym ekranie
  home.innerHTML = `<div class="pages" id="pages"><div class="page">${widget}<div class="grid"></div></div></div>
    <div id="homeMini">${musMiniHtml()}</div>
    <div class="dots" id="dots"><i class="on"></i></div>
    <div class="dock">${DOCK.map(id => iconHtml(APPS.find(a => a.id === id))).join("")}</div>`;
  const pg = $("#pages"), PW = pg.clientWidth || 360, PH = pg.clientHeight || 500;
  const ic = Math.max(46, Math.min(62, Math.floor((PW - 28) / 4 - 24)));
  home.style.setProperty("--ic", ic + "px");
  const rowH = ic + 6 + 16 + 16, cols = 4;
  const widgetH = $(".widget", pg).offsetHeight + 24;
  const rowsFirst = Math.max(1, Math.floor((PH - widgetH + 16) / rowH)), rows = Math.max(1, Math.floor((PH + 6) / rowH));
  const pages = [apps.slice(0, rowsFirst * cols)];
  for (let i = rowsFirst * cols; i < apps.length; i += rows * cols) pages.push(apps.slice(i, i + rows * cols));
  // 2) prawdziwe strony
  pg.innerHTML = pages.map((list, i) => `<div class="page">${i === 0 ? widget : ""}<div class="grid">${list.map(iconHtml).join("")}</div></div>`).join("");
  $("#dots").innerHTML = pages.length > 1 ? pages.map((_, i) => `<i data-pg="${i}"></i>`).join("") : "";
  S.homePage = Math.min(S.homePage || 0, pages.length - 1);
  const dots = () => $$("#dots i").forEach((el, i) => el.classList.toggle("on", i === S.homePage));
  const go = (i, smooth) => { S.homePage = Math.max(0, Math.min(pages.length - 1, i)); pg.scrollTo({left: S.homePage * pg.clientWidth, behavior: smooth ? "smooth" : "instant"}); dots(); };
  go(S.homePage, false);
  pg.onscroll = () => { const i = Math.round(pg.scrollLeft / Math.max(1, pg.clientWidth)); if (i !== S.homePage) { S.homePage = i; dots(); } };
  $$("#dots i").forEach(el => el.onclick = () => go(+el.dataset.pg, true));
  // myszka na komputerze: kółko i przeciąganie zmieniają stronę
  let wheelLock = 0;
  pg.onwheel = e => { const dlt = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY; if (Math.abs(dlt) < 15 || Date.now() < wheelLock) return; wheelLock = Date.now() + 450; go(S.homePage + Math.sign(dlt), true); };
  let dx0 = null, dragged = false;
  pg.onpointerdown = e => { if (e.pointerType === "mouse") { dx0 = e.clientX; dragged = false; } };
  pg.onpointerup = e => { if (dx0 === null) return; const dx = e.clientX - dx0; dx0 = null; if (Math.abs(dx) > 40) { dragged = true; go(S.homePage + (dx < 0 ? 1 : -1), true); } };
  pg.addEventListener("click", e => { if (dragged) { e.stopPropagation(); e.preventDefault(); dragged = false; } }, true);
  $$("[data-app]", home).forEach(b => b.onclick = () => openApp(b.dataset.app));
  musBindMini($("#homeMini"));
}
/* dopasowanie do ekranu: na prawdziwym telefonie pełny ekran bez ramki */
function fitPhone() {
  const w = window.innerWidth, h = window.innerHeight;
  const touch = window.matchMedia && matchMedia("(pointer:coarse)").matches;
  document.body.classList.toggle("full", touch || w < 500);
  document.documentElement.style.setProperty("--vh", h + "px");
}
fitPhone();
let fitT;
window.addEventListener("resize", () => { clearTimeout(fitT); fitT = setTimeout(() => { fitPhone(); if (S.me && !S.app) renderHome(); }, 150); });
function goHome() {
  if (S.cleanup) { S.cleanup(); S.cleanup = null; }
  $("#app").classList.remove("open"); $("#home").classList.remove("away"); S.app = null;
  refreshMe();
}
$("#homebar").onclick = goHome;
document.addEventListener("keydown", e => { if (e.key === "Escape" && S.app && !$("#call").classList.contains("show")) goHome(); });

function appShell(title, opts = {}) {
  const app = $("#app");
  app.className = "open " + (opts.cls || "");
  app.style.background = opts.bg || "";
  app.innerHTML = `<div class="bar"><button class="back" id="back">‹</button><h1>${opts.titleHtml || esc(title)}</h1>${opts.action || ""}</div><div class="body" id="body"></div>${opts.footer || ""}`;
  $("#back").onclick = opts.onBack || goHome;
  return $("#body");
}
function openApp(id) {
  if (S.cleanup) { S.cleanup(); S.cleanup = null; }
  S.app = id; $("#home").classList.add("away");
  const fn = APPS_FN[id];
  try { fn(); } catch (e) { fail(e); }
}

/* ---------- BANK ---------- */
async function appBank() {
  const body = appShell("Bank Krakowski");
  body.innerHTML = `<div class="empty"><div class="spin"></div></div>`;
  let data;
  try { data = await api("/api/bank"); } catch (e) { return fail(e); }
  S.wallet = data.wallet;
  const kinds = {in: ["Przelew przychodzący", "in", "+"], out: ["Przelew wychodzący", "out", "−"], deposit: ["Wpłata gotówki", "in", "+"], withdraw: ["Wypłata z bankomatu", "out", "−"]};
  body.innerHTML = `
    <div class="bcard"><div class="bn">BANK KRAKOWSKI</div><div class="bal">${zl(data.wallet.bank)}</div>
      <div class="sub">Saldo konta · numer ${fmt(S.me.number)}</div>
      <div class="chip">Gotówka<br><b style="font-size:16px">${zl(data.wallet.cash)}</b></div></div>
    ${data.fines ? `<div class="card" style="border-color:#ff3b4e66">⚠️ Masz niezapłacone mandaty: <b>${zl(data.fines)}</b>. Zapłacisz je na Discordzie: <code>!zaplac</code></div>` : ""}
    <div class="qa"><button data-f="transfer"><b>💸</b>Przelew</button><button data-f="deposit"><b>📥</b>Wpłać</button><button data-f="withdraw"><b>🏧</b>Wypłać</button></div>
    <div id="bankForm"></div>
    <div class="lbl">Historia</div><div class="card" style="padding:4px 12px">${data.log.length ? data.log.map(l => {
      const [title, cls, sign] = kinds[l.kind] || [l.kind, "", ""];
      const [num, note] = (l.other || "").split("|");
      return `<div class="row"><div class="grow"><div class="t1">${esc(note || title)}</div><div class="t2">${esc(title)}${num ? " · " + fmt(num) : ""} · ${ago(l.created_at)}</div></div><b class="amt-${cls}">${sign}${zl(l.amount)}</b></div>`;
    }).join("") : `<div class="empty">Brak operacji</div>`}</div>`;
  $$("[data-f]", body).forEach(b => b.onclick = () => bankForm(b.dataset.f));
}
function bankForm(kind) {
  const box = $("#bankForm");
  const contacts = S.contacts.map(c => `<option value="${fmt(c.number)}">${esc(c.name)}</option>`).join("");
  box.innerHTML = `<div class="card">${kind === "transfer" ? `
      <div class="lbl">Przelew na numer telefonu</div>
      <input class="in" id="bNum" placeholder="np. 512-345-678" list="bContacts" inputmode="numeric"><datalist id="bContacts">${contacts}</datalist>
      <input class="in" id="bTitle" placeholder="Tytuł przelewu" maxlength="60">` : `<div class="lbl">${kind === "deposit" ? "Wpłata gotówki na konto" : "Wypłata gotówki z konta"}</div>`}
    <input class="in" id="bAmt" placeholder="Kwota (zł)" inputmode="numeric">
    <div class="err" id="bErr"></div><button class="btn" id="bGo">${kind === "transfer" ? "Wyślij przelew" : kind === "deposit" ? "Wpłać" : "Wypłać"}</button></div>`;
  $("#bGo").onclick = async () => {
    const amount = parseInt(($("#bAmt").value || "").replace(/\D/g, ""), 10) || 0;
    $("#bErr").textContent = "";
    if (amount <= 0) return $("#bErr").textContent = "Podaj kwotę.";
    try {
      if (kind === "transfer") {
        const number = ($("#bNum").value || "").replace(/\D/g, "");
        if (number.length !== 9) return $("#bErr").textContent = "Podaj 9-cyfrowy numer telefonu.";
        await api("/api/bank/transfer", {body: {number, amount, title: $("#bTitle").value || "Przelew"}});
        toast("Bank Krakowski", `Wysłano ${zl(amount)} na ${fmt(number)}`, "💸", "#1767d8");
      } else {
        await api("/api/bank/move", {body: {to: kind === "deposit" ? "bank" : "cash", amount}});
        toast("Bank Krakowski", kind === "deposit" ? `Wpłacono ${zl(amount)}` : `Wypłacono ${zl(amount)}`, "🏦", "#1767d8");
      }
      sfx.ok(); appBank();
    } catch (e) { $("#bErr").textContent = e.message; }
  };
}

/* ---------- TELEFON / KONTAKTY ---------- */
async function loadContacts() {
  const d = await api("/api/contacts");
  S.contacts = d.contacts; return d;
}
const nameOf = num => (S.contacts.find(c => c.number === num) || {}).name;
async function appTelefon(tab = "kontakty") {
  const body = appShell("Telefon", {action: `<button class="act" id="addC">＋ Dodaj</button>`});
  let d;
  try { d = await loadContacts(); } catch (e) { return fail(e); }
  $("#addC").onclick = () => contactForm();
  const tabs = `<div class="tabs">${[["kontakty", "Kontakty"], ["ostatnie", "Ostatnie"], ["poczta", "Poczta" + (S.vmUnread ? ` (${S.vmUnread})` : "")], ["klawiatura", "Klawiatura"]].map(([k, n]) => `<button data-t="${k}" class="${k === tab ? "on" : ""}">${n}</button>`).join("")}</div>`;
  let html = tabs;
  if (tab === "kontakty") {
    html += `<div class="card" style="text-align:center"><div class="hint">Mój numer</div><div style="font-size:22px;font-weight:700;margin-top:4px">${fmt(S.me.number)}</div></div>`;
    html += d.contacts.length ? `<div class="card" style="padding:2px 12px">${d.contacts.map(c => `
      <div class="row"><div class="av">${esc(initials(c.name))}</div><div class="grow"><div class="t1">${esc(c.name)}</div><div class="t2">${fmt(c.number)}</div></div>
      <button class="ibtn" data-call="${c.number}" title="Zadzwoń">📞</button><button class="ibtn" data-sms="${c.number}" title="SMS">💬</button><button class="ibtn" data-del="${c.number}" title="Usuń">🗑️</button></div>`).join("")}</div>`
      : `<div class="empty"><b>👥</b>Nie masz jeszcze kontaktów.<br>Dodaj kogoś po numerze telefonu.</div>`;
  } else if (tab === "poczta") {
    html += `<div id="vmList"><div class="empty"><div class="spin"></div></div></div>`;
  } else if (tab === "ostatnie") {
    const st = {done: "rozmowa", missed: "nieodebrane", rejected: "odrzucone", cancelled: "anulowane", busy: "zajęte"};
    html += d.calls.length ? `<div class="card" style="padding:2px 12px">${d.calls.map(c => {
      const out = c.caller === S.me.number, other = out ? c.callee : c.caller;
      const bad = c.status === "missed" && !out;
      return `<div class="row"><div class="av">${out ? "↗" : "↙"}</div><div class="grow"><div class="t1" style="${bad ? "color:#ff6b78" : ""}">${esc(nameOf(other) || fmt(other))}</div>
        <div class="t2">${st[c.status] || c.status}${c.duration ? " · " + Math.floor(c.duration / 60) + ":" + String(c.duration % 60).padStart(2, "0") : ""} · ${ago(c.started_at)}</div></div>
        <button class="ibtn" data-call="${other}">📞</button></div>`;
    }).join("")}</div>` : `<div class="empty"><b>🕒</b>Brak połączeń</div>`;
  } else {
    html += `<div style="text-align:center;font-size:32px;font-weight:300;min-height:46px;letter-spacing:2px" id="dial"></div>
      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:14px;max-width:270px;margin:16px auto">
      ${["1", "2", "3", "4", "5", "6", "7", "8", "9", "*", "0", "#"].map(k => `<button data-k="${k}" style="aspect-ratio:1;border-radius:50%;background:var(--card);font-size:28px">${k}</button>`).join("")}</div>
      <div style="display:flex;justify-content:center;gap:30px;align-items:center"><button class="cb" id="dialGo" style="width:68px;height:68px;border-radius:50%;background:var(--green);font-size:28px">📞</button><button class="ibtn" id="dialDel">⌫</button></div>`;
  }
  body.innerHTML = html;
  $$("[data-t]", body).forEach(b => b.onclick = () => appTelefon(b.dataset.t));
  $$("[data-call]", body).forEach(b => b.onclick = () => dial(b.dataset.call));
  $$("[data-sms]", body).forEach(b => b.onclick = () => openThread(b.dataset.sms));
  $$("[data-del]", body).forEach(b => b.onclick = async () => {
    if (!confirm("Usunąć kontakt?")) return;
    try { await api("/api/contacts/" + b.dataset.del, {method: "DELETE"}); appTelefon("kontakty"); } catch (e) { fail(e); }
  });
  if (tab === "poczta") voicemailTab(body);
  if (tab === "klawiatura") {
    let v = "";
    const show = () => $("#dial").textContent = fmt(v) || v;
    $$("[data-k]", body).forEach(b => b.onclick = () => { if (v.length < 9 && /\d/.test(b.dataset.k)) { v += b.dataset.k; tone([700 + Number(b.dataset.k) * 40], .06); show(); } });
    $("#dialDel").onclick = () => { v = v.slice(0, -1); show(); };
    const SOS = {"112": null, "997": "kmp", "998": "psp", "999": "prm", "981": "pd"};
    $("#dialGo").onclick = () => v in SOS ? (S.sos = SOS[v], openApp("112")) : v.length === 9 ? (v === "112112112" ? openApp("112") : dial(v)) : toast("Telefon", "Wpisz 9 cyfr numeru albo 112, 997, 998, 999.", "📞");
  }
}
function contactForm(number = "") {
  const body = appShell("Nowy kontakt", {onBack: () => appTelefon()});
  body.innerHTML = `<div class="card"><div class="lbl">Nazwa</div><input class="in" id="cName" maxlength="32" placeholder="np. Mechanik Janek">
    <div class="lbl">Numer telefonu</div><input class="in" id="cNum" inputmode="numeric" placeholder="512-345-678" value="${esc(fmt(number))}">
    <div class="err" id="cErr"></div><button class="btn" id="cSave">Zapisz kontakt</button></div>`;
  $("#cSave").onclick = async () => {
    try {
      await api("/api/contacts", {body: {name: $("#cName").value, number: $("#cNum").value}});
      sfx.ok(); appTelefon();
    } catch (e) { $("#cErr").textContent = e.message; }
  };
}

/* ---------- ROZMOWY ---------- */
async function dial(number) {
  try { const d = await api("/api/call", {body: {number}}); showCall(d.call); }
  catch (e) { fail(e); if (/zajęty/i.test(e.message)) recordVoicemail(number); }
}
function showCall(call) {
  S.call = call;
  const box = $("#call"), isl = $("#island");
  clearInterval(S.callTimer); clearInterval(ringLoop); ringLoop = null;
  if (!call || ["ended", "missed", "rejected", "cancelled"].includes(call.status)) {
    if (call && call.outgoing && ["missed", "rejected"].includes(call.status) && box.classList.contains("show")) {
      $(".st", box) && ($(".st", box).textContent = call.status === "missed" ? "Nie odbiera" : "Odrzucono");
      const b = $(".btns", box);
      if (b) b.innerHTML = `<div><button class="cb ok" id="cVm" style="background:#5e5ce6">📼</button><div class="cbl">Nagraj wiadomość</div></div><div><button class="cb no" id="cX">✕</button><div class="cbl">Zamknij</div></div>`;
      const close = () => { box.className = ""; box.innerHTML = ""; };
      $("#cVm").onclick = () => { close(); recordVoicemail(call.number); };
      $("#cX").onclick = close;
      isl.classList.remove("live"); S.call = null; return;
    }
    if (call && box.classList.contains("show")) {
      const txt = {ended: "Rozmowa zakończona", missed: "Nie odebrano", rejected: "Odrzucono", cancelled: "Anulowano"}[call.status];
      $(".st", box) && ($(".st", box).textContent = txt);
      $(".btns", box) && ($(".btns", box).style.visibility = "hidden");
      setTimeout(() => { box.className = ""; box.innerHTML = ""; }, 1400);
    }
    isl.classList.remove("live"); S.call = null; return;
  }
  const who = nameOf(call.number) || fmt(call.number);
  box.className = "show" + (call.status === "ringing" ? " ringing" : "");
  let st, btns;
  if (call.status === "ringing" && !call.outgoing) {
    st = "Połączenie przychodzące…";
    btns = `<div><button class="cb no" id="cNo">📵</button><div class="cbl">Odrzuć</div></div><div><button class="cb ok" id="cOk">📞</button><div class="cbl">Odbierz</div></div>`;
    sfx.ring(); ringLoop = setInterval(sfx.ring, 1600);
  } else if (call.status === "ringing") {
    st = "Dzwonię…";
    btns = `<div><button class="cb no" id="cNo">📵</button><div class="cbl">Rozłącz</div></div>`;
    tone([425], .9); ringLoop = setInterval(() => tone([425], .9), 3000);
  } else {
    st = "00:00";
    btns = `<div><button class="cb no" id="cNo">📵</button><div class="cbl">Rozłącz</div></div>`;
  }
  box.innerHTML = `<div class="bigav">${esc(initials(nameOf(call.number) || "📞"))}</div><div class="who">${esc(who)}</div><div class="num">${fmt(call.number)} · sieć Kraków RP</div>
    <div class="st">${st}</div>
    ${call.status === "active" && call.join_url ? `<div class="dc"><a class="btn" href="${esc(call.join_url)}" target="_blank" rel="noopener">🎧 Dołącz do rozmowy na Discordzie</a>
      <p class="hint" style="text-align:center;margin-top:10px">Bot utworzył prywatny kanał głosowy tylko dla Was dwojga. Jeśli byłeś na kanale głosowym, bot już Cię przeniósł.</p></div>` : ""}
    <div class="btns">${btns}</div>`;
  $("#cNo").onclick = async () => { try { await api(`/api/call/${call.id}/end`, {body: {}}); } catch (e) { fail(e); } };
  if ($("#cOk")) $("#cOk").onclick = async () => {
    try { const d = await api(`/api/call/${call.id}/answer`, {body: {}}); showCall(d.call); } catch (e) { fail(e); }
  };
  if (call.status === "active") {
    isl.classList.add("live");
    const t0 = call.started || Math.floor(Date.now() / 1000);
    const upd = () => {
      const s = Math.max(0, Math.floor(Date.now() / 1000) - t0), v = String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
      const el = $(".st", box); if (el) el.textContent = v; $("#islandPill").textContent = "● " + v;
    };
    upd(); S.callTimer = setInterval(upd, 1000);
  }
}

/* ---------- SMS ---------- */
async function appSms() {
  const body = appShell("Wiadomości", {action: `<button class="act" id="newSms">✏️ Nowa</button>`});
  $("#newSms").onclick = () => {
    const n = prompt("Numer telefonu odbiorcy (9 cyfr):");
    const num = (n || "").replace(/\D/g, "");
    if (num.length === 9) openThread(num); else if (n) toast("SMS", "Numer musi mieć 9 cyfr.", "💬");
  };
  let d;
  try { await loadContacts(); d = await api("/api/sms"); } catch (e) { return fail(e); }
  body.innerHTML = d.threads.length ? `<div class="card" style="padding:2px 12px">${d.threads.map(t => `
    <button class="row" style="width:100%;text-align:left" data-n="${t.number}"><div class="av">${esc(initials(t.name || "#"))}</div>
      <div class="grow"><div class="t1">${esc(t.name || fmt(t.number))}</div><div class="t2">${t.last.sender === S.me.number ? "Ty: " : ""}${esc(t.last.image && !t.last.body ? "📷 Zdjęcie" : t.last.body)}</div></div>
      <div style="text-align:right"><div class="t2">${ago(t.last.created_at)}</div>${t.unread ? `<span class="badge" style="position:static;display:inline-grid;margin-top:4px">${t.unread}</span>` : ""}</div></button>`).join("")}</div>`
    : `<div class="empty"><b>💬</b>Brak wiadomości.<br>Napisz do kogoś z kontaktów.</div>`;
  $$("[data-n]", body).forEach(b => b.onclick = () => openThread(b.dataset.n));
}
async function openThread(number) {
  S.app = "thread:" + number;
  const name = nameOf(number);
  const body = appShell(name || fmt(number), {
    onBack: () => { S.app = "sms"; appSms(); },
    action: `<button class="ibtn" id="tCall">📞</button>`,
    footer: `<div class="composer"><button class="ibtn" id="tPic" title="Zdjęcie">📷</button><input type="file" id="tFile" accept="image/*" hidden>
      <textarea class="in" id="tIn" rows="1" placeholder="Wiadomość SMS" maxlength="1000"></textarea><button class="send" id="tSend">➤</button></div>`,
  });
  $("#tCall").onclick = () => dial(number);
  body.innerHTML = `<div class="thread" id="thread"></div>`;
  try {
    const d = await api("/api/sms/" + number);
    $("#thread").innerHTML = d.messages.map(msgHtml).join("") || `<div class="empty">Napisz pierwszą wiadomość do ${esc(name || fmt(number))}</div>`;
    body.scrollTop = 1e9; refreshMe();
  } catch (e) { return fail(e); }
  const send = async (form) => {
    try {
      if (form) await api("/api/sms", {form});
      else {
        const text = $("#tIn").value.trim(); if (!text) return;
        $("#tIn").value = ""; await api("/api/sms", {body: {number, body: text}});
      }
    } catch (e) { fail(e); }
  };
  $("#tSend").onclick = () => send();
  $("#tIn").onkeydown = e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } };
  $("#tPic").onclick = () => $("#tFile").click();
  $("#tFile").onchange = () => {
    const f = $("#tFile").files[0]; if (!f) return;
    const fd = new FormData(); fd.append("number", number); fd.append("body", $("#tIn").value.trim()); fd.append("image", f);
    $("#tIn").value = ""; send(fd);
  };
}
function msgHtml(m) {
  const me = m.sender === S.me.number;
  return `<div class="msg ${me ? "me" : "they"}">${m.image ? `<img src="${BASE}/u/${esc(m.image)}" alt="">` : ""}${esc(m.body)}<div class="tm">${hm(m.created_at)}</div></div>`;
}

/* ---------- KRAKGRAM ---------- */
let kgTab = "feed";
async function appKrakgram() {
  const body = appShell("", {cls: "kg-app", titleHtml: `<span class="kg-logo">Krakgram</span>`, bg: "#000",
    action: `<button class="act" id="kgNew">＋</button><button class="act" id="kgMe">👤</button>`});
  $("#kgNew").onclick = kgCreate;
  $("#kgMe").onclick = () => { kgTab = kgTab === "me" ? "feed" : "me"; appKrakgram(); };
  body.innerHTML = `<div class="empty"><div class="spin"></div></div>`;
  let d;
  try { d = await api("/api/posts" + (kgTab === "me" ? "?user=" + S.me.user_id : "")); } catch (e) { return fail(e); }
  if (kgTab === "me") {
    body.innerHTML = `<div style="display:flex;gap:16px;align-items:center;margin-bottom:16px"><div class="ring"><div class="av" style="width:76px;height:76px;${S.me.avatar ? `background-image:url(${esc(S.me.avatar)})` : ""}"></div></div>
      <div><div style="font-weight:700;font-size:17px">@${esc(S.me.nick)}</div><div class="hint">${esc(S.me.rp_name || "")}</div><div style="margin-top:6px"><b>${d.posts.length}</b> postów · <b>${d.posts.reduce((a, p) => a + p.likes, 0)}</b> polubień</div></div></div>
      <div class="pgrid">${d.posts.map(p => `<img src="${BASE}/u/${esc(p.image)}" data-p="${p.id}">`).join("") || ""}</div>${d.posts.length ? "" : `<div class="empty"><b>📸</b>Nie masz jeszcze postów</div>`}`;
    $$("[data-p]", body).forEach(i => i.onclick = () => { kgTab = "feed"; appKrakgram(); });
    return;
  }
  body.innerHTML = d.posts.length ? d.posts.map(postHtml).join("") : `<div class="empty"><b>📸</b>Krakgram jest pusty.<br>Wrzuć pierwsze zdjęcie z Krakowa!</div>`;
  bindPosts(body, d.posts);
}
function postHtml(p) {
  const snd = p.sound ? `<div class="snd"><button class="ibtn" style="width:30px;height:30px;font-size:13px" data-play="${p.id}">▶</button>🎵 ${esc(p.sound_name || "Dźwięk")}
    <audio data-a="${p.id}" src="${p.sound.startsWith("lib:") ? BASE + "/audio/" + esc(p.sound.slice(4)) : BASE + "/u/" + esc(p.sound)}" preload="none" loop></audio></div>` : "";
  return `<div class="post" data-post="${p.id}">
    <div class="ph"><div class="ring"><div class="av" style="${p.avatar ? `background-image:url(${esc(p.avatar)})` : ""}">${p.avatar ? "" : esc(initials(p.nick))}</div></div>
      <div class="grow"><b>${esc(p.nick)}</b><div class="t2" style="font-size:11.5px;color:var(--mute)">Kraków · ${ago(p.created_at)}</div></div>
      ${p.mine ? `<button class="ibtn" data-delp="${p.id}" style="width:30px;height:30px;font-size:14px">🗑️</button>` : ""}</div>
    <div style="position:relative"><img class="img" src="${BASE}/u/${esc(p.image)}" data-dbl="${p.id}" alt="" loading="lazy"></div>${snd}
    <div class="acts"><button data-like="${p.id}" class="${p.liked ? "liked" : ""}">${p.liked ? "❤️" : "🤍"}</button><button data-com="${p.id}">💬</button><button data-share="${p.id}">📤</button></div>
    <div class="meta"><b>${p.likes} ${p.likes === 1 ? "polubienie" : "polubień"}</b><br>${p.caption ? `<b>${esc(p.nick)}</b> ${esc(p.caption)}` : ""}</div>
    ${p.comments.slice(-3).map(c => `<div class="cm"><b>${esc(c.nick)}</b>${esc(c.body)}</div>`).join("")}
    ${p.comments.length > 3 ? `<div class="cm hint">Wszystkie komentarze: ${p.comments.length}</div>` : ""}
    <div class="cbox" id="cb${p.id}" style="display:none;padding:6px 14px 0"><div style="display:flex;gap:8px"><input class="in" style="margin:0" placeholder="Dodaj komentarz…" maxlength="300"><button class="act">Opublikuj</button></div></div>
  </div>`;
}
function bindPosts(root, posts) {
  const rerender = p => { const el = $(`[data-post="${p.id}"]`, root); const tmp = document.createElement("div"); tmp.innerHTML = postHtml(p); el.replaceWith(tmp.firstElementChild); bindPosts(root, [p]); };
  for (const p of posts) {
    const el = $(`[data-post="${p.id}"]`, root); if (!el) continue;
    const like = async (pop) => {
      if (pop) { const h = document.createElement("div"); h.className = "heart-pop"; h.textContent = "❤️"; $(".img", el).parentElement.appendChild(h); setTimeout(() => h.remove(), 800); if (p.liked) return; }
      try { const d = await api(`/api/posts/${p.id}/like`, {body: {}}); rerender(d.post); } catch (e) { fail(e); }
    };
    $(`[data-like]`, el).onclick = () => like(false);
    $(`[data-dbl]`, el).ondblclick = () => like(true);
    $(`[data-com]`, el).onclick = () => { const b = $(".cbox", el); b.style.display = b.style.display === "none" ? "block" : "none"; $("input", b).focus(); };
    $(`[data-share]`, el).onclick = () => {
      const n = prompt("Wyślij zdjęcie SMS-em na numer:"); const num = (n || "").replace(/\D/g, "");
      if (num.length !== 9) return;
      const fd = new FormData(); fd.append("number", num); fd.append("body", `📸 Post @${p.nick} z Krakgrama`); fd.append("photo", p.image);
      api("/api/sms", {form: fd}).then(() => toast("Krakgram", "Wysłano SMS-em", "📤")).catch(fail);
    };
    const cb = $(".cbox", el);
    const post = async () => {
      const text = $("input", cb).value.trim(); if (!text) return;
      try { const d = await api(`/api/posts/${p.id}/comment`, {body: {body: text}}); rerender(d.post); } catch (e) { fail(e); }
    };
    $("button", cb).onclick = post; $("input", cb).onkeydown = e => { if (e.key === "Enter") post(); };
    const del = $(`[data-delp]`, el);
    if (del) del.onclick = async () => { if (confirm("Usunąć post?")) { await api(`/api/posts/${p.id}`, {method: "DELETE"}).catch(fail); el.remove(); } };
    const play = $(`[data-play]`, el);
    if (play) play.onclick = () => {
      const a = $(`[data-a="${p.id}"]`, el);
      $$("audio", root).forEach(x => { if (x !== a) { x.pause(); const b = $(`[data-play="${x.dataset.a}"]`, root); if (b) b.textContent = "▶"; } });
      a.volume = (S.settings.volume ?? 70) / 100;
      if (a.paused) { a.play().catch(() => {}); play.textContent = "⏸"; } else { a.pause(); play.textContent = "▶"; }
    };
  }
  S.cleanup = () => $$("audio", root).forEach(a => a.pause());
}
async function kgCreate(photoFile) {
  const body = appShell("Nowy post", {cls: "kg-app", bg: "#000", onBack: () => appKrakgram()});
  let photos = [];
  try { photos = (await api("/api/photos")).photos; } catch {}
  body.innerHTML = `<div class="cam-box" id="kgPrev" style="aspect-ratio:1"><span class="hint">Wybierz zdjęcie</span></div>
    <input type="file" id="kgFile" accept="image/*" hidden>
    <button class="btn sec" id="kgPick" style="margin-bottom:10px">📁 Zdjęcie z pliku</button>
    ${photos.length ? `<div class="lbl">Albo z galerii</div><div class="gal" style="margin-bottom:12px">${photos.slice(0, 9).map(p => `<img src="${BASE}/u/${esc(p.file)}" data-ph="${esc(p.file)}">`).join("")}</div>` : ""}
    <textarea class="in" id="kgCap" placeholder="Napisz podpis… #Kraków" maxlength="500"></textarea>
    <div class="lbl">Dźwięk / muzyka</div>
    <select class="in" id="kgTrack"><option value="">Bez muzyki</option>${S.tracks.map(t => `<option value="${esc(t.file)}">🎵 ${esc(t.name)}</option>`).join("")}<option value="__file">📁 Własny plik dźwiękowy…</option></select>
    <input type="file" id="kgSound" accept="audio/*" hidden><div class="hint" id="kgSndName"></div>
    <div class="err" id="kgErr"></div><button class="btn" id="kgGo" style="background:linear-gradient(90deg,#fa7e1e,#d62976,#962fbf)">Udostępnij</button>`;
  let file = null, photo = null;
  const preview = src => $("#kgPrev").innerHTML = `<img src="${src}">`;
  $("#kgPick").onclick = () => $("#kgFile").click();
  $("#kgFile").onchange = () => { file = $("#kgFile").files[0]; photo = null; if (file) preview(URL.createObjectURL(file)); };
  $$("[data-ph]", body).forEach(i => i.onclick = () => { photo = i.dataset.ph; file = null; preview(BASE + "/u/" + photo); });
  if (photoFile) { photo = photoFile; preview(BASE + "/u/" + photo); }
  $("#kgTrack").onchange = () => { if ($("#kgTrack").value === "__file") $("#kgSound").click(); };
  $("#kgSound").onchange = () => { const f = $("#kgSound").files[0]; $("#kgSndName").textContent = f ? "🎵 " + f.name : ""; };
  $("#kgGo").onclick = async () => {
    const fd = new FormData();
    if (file) fd.append("image", file); else if (photo) fd.append("photo", photo); else return $("#kgErr").textContent = "Wybierz zdjęcie.";
    fd.append("caption", $("#kgCap").value);
    const tr = $("#kgTrack").value;
    if (tr === "__file" && $("#kgSound").files[0]) fd.append("sound", $("#kgSound").files[0]); else if (tr && tr !== "__file") fd.append("track", tr);
    $("#kgGo").disabled = true;
    try { await api("/api/posts", {form: fd}); sfx.ok(); kgTab = "feed"; appKrakgram(); toast("Krakgram", "Post opublikowany", "📸", "#d62976"); }
    catch (e) { $("#kgErr").textContent = e.message; $("#kgGo").disabled = false; }
  };
}

/* ---------- RADIO ---------- */
async function appRadio() {
  const body = appShell("Radio frakcji", {bg: "linear-gradient(180deg,#0e1a10,#0c111d 30%)"});
  try { const d = await api("/api/me"); S.radio = d.radio; } catch (e) { return fail(e); }
  body.innerHTML = `<div class="lcd">📡 KRAKÓW RP · SIEĆ TETRA<br>Kanałów dostępnych: ${S.radio.length}</div>` + (S.radio.length ? S.radio.map(c => `
    <button class="rch" data-ch="${c.id}"><span class="dot" style="color:${esc(c.color)}"></span><div class="grow"><b>${esc(c.name)}</b><div class="t2" style="font-size:12px;color:var(--mute)">Rola: ${esc(c.role)}</div></div>›</button>`).join("")
    : `<div class="empty"><b>📻</b>Nie należysz do żadnej frakcji.<br>Radio działa dla policji, straży, pogotowia, pomocy drogowej i innych frakcji.</div>`);
  $$("[data-ch]", body).forEach(b => b.onclick = () => openRadio(S.radio.find(c => c.id === b.dataset.ch)));
}
async function openRadio(ch) {
  S.app = "radio:" + ch.id;
  const body = appShell(ch.name, {bg: "linear-gradient(180deg,#0e1a10,#0c111d 30%)", onBack: () => { S.app = "radio"; appRadio(); },
    footer: `<div class="composer"><input class="in" id="rIn" placeholder="Nadaj komunikat…" maxlength="300"><button class="send" id="rGo" style="background:#2fd06f">🎙️</button></div>`});
  body.innerHTML = `<div class="lcd">CH ${esc(ch.id.slice(-4))} · ${esc(ch.name.toUpperCase())}<br>Kod: 10-4 ✓</div><div id="rlog"></div>`;
  try {
    const d = await api("/api/radio/" + ch.id);
    $("#rlog").innerHTML = d.messages.map(radioHtml).join("") || `<div class="empty">Cisza w eterze…</div>`;
    body.scrollTop = 1e9;
  } catch (e) { return fail(e); }
  const go = async () => {
    const text = $("#rIn").value.trim(); if (!text) return;
    $("#rIn").value = "";
    try { await api("/api/radio/" + ch.id, {body: {body: text}}); } catch (e) { fail(e); }
  };
  $("#rGo").onclick = go; $("#rIn").onkeydown = e => { if (e.key === "Enter") go(); };
}
const radioHtml = m => `<div class="rmsg"><small>${hm(m.created_at)} · ${esc(m.nick)} (${fmt(m.number)})</small>${esc(m.body)}</div>`;

/* ---------- APARAT / GALERIA ---------- */
async function uploadPhoto(file) {
  const fd = new FormData(); fd.append("image", file, file.name || "zdjecie.jpg");
  const d = await api("/api/photos", {form: fd}); sfx.ok(); return d.photo;
}
function appAparat() {
  const body = appShell("Aparat", {bg: "#000"});
  body.innerHTML = `<div class="cam-box" id="camBox"><div class="hint" style="padding:20px;text-align:center">📷<br>Zrób zdjęcie kamerą albo wybierz plik z komputera / telefonu.</div></div>
    <button class="shutter" id="shot" title="Zrób zdjęcie"></button>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:16px"><button class="btn sec" id="camOn">🎥 Włącz kamerę</button><button class="btn" id="filePick">📁 Wybierz plik</button></div>
    <input type="file" id="camFile" accept="image/*" hidden><div class="hint" id="camMsg" style="text-align:center;margin-top:12px"></div>`;
  let stream = null;
  const done = p => { $("#camMsg").innerHTML = `Zapisano w Galerii ✓ <a href="#" id="toKg" style="color:#5fb0ff">Wrzuć na Krakgram</a>`; $("#toKg").onclick = e => { e.preventDefault(); stopCam(); kgCreate(p.file); }; };
  const stopCam = () => { if (stream) stream.getTracks().forEach(t => t.stop()); stream = null; };
  S.cleanup = stopCam;
  $("#filePick").onclick = () => $("#camFile").click();
  $("#camFile").onchange = async () => {
    const f = $("#camFile").files[0]; if (!f) return;
    $("#camBox").innerHTML = `<img src="${URL.createObjectURL(f)}">`;
    try { done(await uploadPhoto(f)); } catch (e) { fail(e); }
  };
  $("#camOn").onclick = async () => {
    try {
      stream = await navigator.mediaDevices.getUserMedia({video: {facingMode: "environment"}, audio: false});
      $("#camBox").innerHTML = `<video autoplay playsinline muted></video>`;
      $("#camBox video").srcObject = stream;
    } catch { toast("Aparat", "Kamera niedostępna – wybierz zdjęcie z pliku.", "📷"); }
  };
  $("#shot").onclick = async () => {
    const v = $("#camBox video");
    if (!v) return $("#camFile").click();
    const c = document.createElement("canvas"); c.width = v.videoWidth; c.height = v.videoHeight;
    c.getContext("2d").drawImage(v, 0, 0);
    $("#screen").animate([{filter: "brightness(3)"}, {filter: "none"}], 250);
    c.toBlob(async b => { try { stopCam(); $("#camBox").innerHTML = `<img src="${URL.createObjectURL(b)}">`; done(await uploadPhoto(new File([b], "aparat.jpg", {type: "image/jpeg"}))); } catch (e) { fail(e); } }, "image/jpeg", .9);
  };
}
async function appGaleria() {
  const body = appShell("Galeria", {action: `<button class="act" id="gAdd">＋</button>`});
  $("#gAdd").onclick = () => openApp("aparat");
  let d;
  try { d = await api("/api/photos"); } catch (e) { return fail(e); }
  body.innerHTML = d.photos.length ? `<div class="gal">${d.photos.map(p => `<img src="${BASE}/u/${esc(p.file)}" data-id="${p.id}" data-f="${esc(p.file)}" loading="lazy">`).join("")}</div>`
    : `<div class="empty"><b>🖼️</b>Galeria jest pusta.<br>Zrób zdjęcie w Aparacie.</div>`;
  $$("[data-id]", body).forEach(i => i.onclick = () => {
    const v = document.createElement("div"); v.className = "viewer";
    v.innerHTML = `<img src="${BASE}/u/${esc(i.dataset.f)}"><button class="btn" data-a="wall">🖼️ Ustaw jako tapetę</button><button class="btn" data-a="kg" style="background:linear-gradient(90deg,#fa7e1e,#d62976)">📸 Wrzuć na Krakgram</button>
      <button class="btn red" data-a="del">🗑️ Usuń</button><button class="btn sec" data-a="x">Zamknij</button>`;
    $("#app").appendChild(v);
    v.onclick = async e => {
      const a = e.target.dataset.a; if (!a) return;
      if (a === "wall") { await saveSettings({wallpaper: "custom", custom: i.dataset.f}); toast("Ustawienia", "Tapeta ustawiona", "🖼️"); }
      if (a === "kg") { v.remove(); return kgCreate(i.dataset.f); }
      if (a === "del") { if (!confirm("Usunąć zdjęcie?")) return; await api("/api/photos/" + i.dataset.id, {method: "DELETE"}).catch(fail); v.remove(); return appGaleria(); }
      v.remove();
    };
  });
}

/* ---------- KRKmaps ---------- */
const PLACES = [
  ["Kraków", 225, 343, "city"], ["Wieliczka", 130, 197, "city"], ["Dobrzyce", 300, 136, "city"], ["Słomniki", 385, 80, "city"],
  ["Zielonki", 130, 38, "city"], ["Straż Graniczna", 432, 245, "city"],
  ["Rynek Główny", 220, 321], ["Stare Miasto", 165, 317], ["Kazimierz", 275, 315], ["Grzegórzki", 335, 322], ["Krowodrza", 320, 257],
  ["Nowa Huta", 318, 350], ["Podgórze", 175, 370], ["Zwierzyniec", 113, 377], ["Dębniki", 103, 313],
  ["ul. Kilińskiego", 146, 170], ["ul. Piłsudskiego", 95, 213], ["ul. Zamkowa", 178, 220], ["ul. Daniłowicza", 205, 239],
  ["ul. Dembowskiego", 98, 243], ["Rynek Górny", 143, 259], ["ul. Limanowskiego", 192, 265],
  ["Bielawy", 250, 115], ["Klonów", 320, 113], ["Nowy Świat", 240, 158], ["Rynek (Dobrzyce)", 300, 160], ["Olesie", 346, 173], ["Praga", 278, 198],
  ["Kwietnica", 370, 46], ["Konsulka", 412, 52], ["Szarysz", 382, 103], ["Zamoście", 443, 117], ["Targowisko", 400, 133],
  ["Marszowiec", 100, 62], ["ul. Galicyjska", 162, 57], ["Krakowskie Przedmieście", 130, 95], ["ul. Długopolska", 190, 101],
  ["Osiedle Łokietka", 95, 124], ["ul. ks. A. Zięby", 210, 38],
].map(([name, x, y, kind]) => ({name, x: x / 520, y: y / 453, kind}));
window.KRK_PLACES = PLACES;
function nearestPlace(nx, ny) {
  let best = null, bd = 1e9;
  for (const p of PLACES) { const d = (p.x - nx) ** 2 + (p.y - ny) ** 2 * 1.3; if (d < bd) { bd = d; best = p; } }
  return best;
}
function appMapa() {
  appShell("KRKmaps", {bg: "#05070d"});
  const app = $("#app");
  app.insertAdjacentHTML("beforeend", `<div class="map-wrap" id="mw"><img id="mimg" src="static/img/mapa.jpg" alt="Mapa regionu Kraków RP" draggable="false"><div id="pins"></div></div>
    <div class="zoom"><button class="ibtn" id="zIn">＋</button><button class="ibtn" id="zOut">－</button><button class="ibtn" id="zFit">⤢</button><button class="ibtn" id="zCodes" title="Kody pocztowe">📮</button></div>
    <div class="map-ui"><div class="map-res" id="mres"></div><div style="display:flex;gap:8px"><input class="in" id="msearch" placeholder="🔎 Szukaj miejsca, ulicy albo kodu (np. 205)…" style="margin:0"><button class="ibtn" id="mshare" title="Wyślij lokalizację">📍</button></div></div>`);
  $("#body").remove();
  const mw = $("#mw"), img = $("#mimg");
  let W = 1944, H = 1692, s = 1, tx = 0, ty = 0, pin = null;
  const apply = () => { img.style.transform = `translate(${tx}px,${ty}px) scale(${s})`; drawPins(); };
  const fit = () => { const r = mw.getBoundingClientRect(); s = Math.min(r.width / W, r.height / H) * .98; tx = (r.width - W * s) / 2; ty = (r.height - W * s * H / W) / 2 - 40; apply(); };
  const zoomAt = (f, cx, cy) => { const ns = Math.max(.12, Math.min(3, s * f)); tx = cx - (cx - tx) * ns / s; ty = cy - (cy - ty) * ns / s; s = ns; apply(); };
  let taxis = [], me = null, gps = null, cal = false, followed = false, codes = null, showCodes = false;
  loadKody().then(c => { codes = c; });
  function drawPins() {
    if (!$("#pins")) return;
    $("#pins").innerHTML = (showCodes && codes ? Object.entries(codes).map(([c, [x, y]]) => `<div class="map-code ${me && me.postal === c ? "me" : ""}" style="left:${tx + x * W * s}px;top:${ty + y * H * s}px">${c}</div>`).join("") : "")
      + taxis.map(c => `<div class="umap-car ${c.busy ? "busy" : ""} ${c.mine ? "mine" : ""}" style="left:${tx + c.x * W * s}px;top:${ty + c.y * H * s}px">🚕</div>`).join("")
      + (me && me.x != null ? `<div class="gps-me ${me.approx ? "approx" : ""}" style="left:${tx + me.x * W * s}px;top:${ty + me.y * H * s}px"></div>` : "")
      + (pin ? `<div class="pin" style="left:${tx + pin.x * W * s}px;top:${ty + pin.y * H * s}px">📍</div>` : "");
  }
  // GPS: Twoja pozycja i taksówki z gry ER:LC (co 4 s)
  app.insertAdjacentHTML("beforeend", `<div class="gps-bar" id="gpsBar" hidden></div><div class="gps-cal" id="gpsCal" hidden></div>`);
  const bar = () => {
    const b = $("#gpsBar"); if (!b || !gps) return;
    if (!gps.api) { b.hidden = true; return; }
    b.hidden = false;
    const calBtn = gps.can_calibrate ? `<button class="ibtn" id="gpsCalBtn" title="Dokładniejsza kalibracja (nieobowiązkowa)">🛠️</button>` : "";
    const how = gps.mode === "auto" ? `GPS automatyczny · ${gps.auto_codes} kodów z gry` : gps.mode === "reczny" ? "GPS skalibrowany ręcznie" : "";
    const go = me && me.x != null ? `<button class="ibtn" id="gpsGo" title="Pokaż mnie">🎯</button>` : "";
    if (!gps.in_game) b.innerHTML = `<span>🛰️</span><div class="grow"><b>GPS ustawia się sam</b><br>Wejdź do gry ER:LC, a zobaczysz się na mapie.${how ? `<br><small>${how}</small>` : ""}</div>${calBtn}`;
    else if (!gps.calibrated) b.innerHTML = `<span>🟡</span><div class="grow"><b>Jesteś w kodzie ${esc(gps.me.postal || "?")}</b><br>${esc(gps.me.where || "")}<br><small>Pozycja w przybliżeniu – dokładny GPS włączy się sam, gdy bot pozna kilka kodów z gry.</small></div>${go}${calBtn}`;
    else b.innerHTML = `<span>🔵</span><div class="grow"><b>Jesteś tutaj</b><br>${esc(gps.me.where || "")}${how ? `<br><small>${how}</small>` : ""}</div>${go}${calBtn}`;
    if ($("#gpsGo")) $("#gpsGo").onclick = () => center(me);
    if ($("#gpsCalBtn")) $("#gpsCalBtn").onclick = () => { cal = !cal; calPanel(); };
  };
  const center = p => { const r = mw.getBoundingClientRect(); s = Math.max(s, .55); tx = r.width / 2 - p.x * W * s; ty = r.height / 2 - 40 - p.y * H * s; apply(); };
  const calPanel = () => {
    const c = $("#gpsCal"); if (!c) return;
    c.hidden = !cal;
    if (!cal) return;
    c.innerHTML = `<b>🛠️ Kalibracja GPS (nieobowiązkowa)</b><div style="margin-top:4px">GPS ustawia się sam z kodów pocztowych. Ręczne punkty są tylko dla większej dokładności: od 3 punktów mają pierwszeństwo, a „Od nowa” wraca do automatu.</div><div style="margin-top:4px">1. Stań w grze w charakterystycznym miejscu (skrzyżowanie, róg budynku).<br>2. Stuknij <b>dokładnie to miejsce</b> na mapie.<br>Zrób tak w 3–5 miejscach daleko od siebie (rogi mapy).</div>
      <div style="margin-top:6px">Punkty: <b>${gps ? gps.points : 0}</b>${gps && gps.points >= 3 ? " · ✅ używam Twoich punktów" : gps && gps.mode === "auto" ? " · teraz działa GPS automatyczny" : " · potrzeba min. 3"}</div>
      <div class="row2"><button class="btn sec" id="calUndo">↩️ Cofnij punkt</button><button class="btn sec" id="calClear">🗑️ Od nowa</button><button class="btn" id="calEnd">Gotowe</button></div>`;
    $("#calUndo").onclick = async () => { try { await api("/api/gps/reset", {body: {last: true}}); await loadGps(); calPanel(); } catch (e) { fail(e); } };
    $("#calClear").onclick = async () => { if (!confirm("Usunąć wszystkie punkty kalibracji?")) return; try { await api("/api/gps/reset", {body: {}}); await loadGps(); calPanel(); } catch (e) { fail(e); } };
    $("#calEnd").onclick = () => { cal = false; calPanel(); };
  };
  const loadGps = () => api("/api/gps").then(r => {
    gps = r; taxis = r.taxis || []; me = r.me && r.me.x != null ? r.me : null;
    if (me && !showCodes && me.approx) { showCodes = true; $("#zCodes").classList.add("on"); }
    if (me && !followed) { followed = true; setTimeout(() => { s = Math.max(s, .55); center(me); }, 400); }
    bar(); drawPins();
  }).catch(() => {});
  loadGps(); const taxiIv = setInterval(() => { if (!$("#pins")) return clearInterval(taxiIv); loadGps(); }, 3000);
  img.onload = () => { W = img.naturalWidth; H = img.naturalHeight; fit(); };
  if (img.complete && img.naturalWidth) { W = img.naturalWidth; H = img.naturalHeight; fit(); }
  let drag = null, moved = false;
  mw.onpointerdown = e => { drag = {x: e.clientX, y: e.clientY, tx, ty}; moved = false; mw.setPointerCapture(e.pointerId); mw.style.cursor = "grabbing"; };
  mw.onpointermove = e => {
    if (!drag) return;
    const k = window.sensitivity();
    if (Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) > 4) moved = true;
    tx = drag.tx + (e.clientX - drag.x) * k; ty = drag.ty + (e.clientY - drag.y) * k; apply();
  };
  mw.onpointerup = e => {
    mw.style.cursor = "grab";
    if (drag && !moved && cal) {  // kalibracja: stuknięte miejsce = gdzie stoisz w grze
      const r = mw.getBoundingClientRect(), x = (e.clientX - r.left - tx) / (W * s), y = (e.clientY - r.top - ty) / (H * s);
      drag = null;
      if (x < 0 || x > 1 || y < 0 || y > 1) return;
      api("/api/gps/punkt", {body: {x: +x.toFixed(4), y: +y.toFixed(4)}}).then(async res => {
        toast("GPS", `Punkt ${res.points}: ${res.where}${res.error != null ? ` · błąd ${String(res.error).replace(".", ",")}%` : ""}`, "🛰️", "#1e90ff");
        await loadGps(); calPanel();
      }).catch(fail);
      return;
    }
    if (drag && !moved) {
      const r = mw.getBoundingClientRect();
      pin = {x: (e.clientX - r.left - tx) / (W * s), y: (e.clientY - r.top - ty) / (H * s)};
      if (pin.x < 0 || pin.x > 1 || pin.y < 0 || pin.y > 1) pin = null;
      else toast("KRKmaps", "Pinezka: okolice " + nearestPlace(pin.x, pin.y).name, "📍", "#0f7a3d");
      drawPins();
    }
    drag = null;
  };
  mw.onwheel = e => { e.preventDefault(); const r = mw.getBoundingClientRect(); zoomAt(Math.pow(1.0015, -e.deltaY * window.sensitivity()), e.clientX - r.left, e.clientY - r.top); };
  const mid = () => { const r = mw.getBoundingClientRect(); return [r.width / 2, r.height / 2]; };
  $("#zIn").onclick = () => zoomAt(1.4, ...mid()); $("#zOut").onclick = () => zoomAt(1 / 1.4, ...mid()); $("#zFit").onclick = fit;
  $("#zCodes").onclick = () => { showCodes = !showCodes; $("#zCodes").classList.toggle("on", showCodes); drawPins(); if (showCodes) toast("KRKmaps", "Kody pocztowe ER:LC na mapie", "📮", "#f5c518"); };
  const goto = p => { const r = mw.getBoundingClientRect(); s = Math.max(s, .9); tx = r.width / 2 - p.x * W * s; ty = r.height / 2 - 60 - p.y * H * s; pin = {x: p.x, y: p.y}; apply(); $("#mres").innerHTML = ""; $("#msearch").value = p.name; };
  $("#msearch").oninput = () => {
    const q = $("#msearch").value.trim().toLowerCase();
    const res = q ? PLACES.filter(p => p.name.toLowerCase().includes(q)).slice(0, 8) : [];
    const num = q.replace(/[^0-9]/g, ""), cres = num && codes ? Object.keys(codes).filter(c => c.startsWith(num)).sort((a, b) => (a !== num) - (b !== num) || a.length - b.length || a - b).slice(0, 8) : [];
    $("#mres").innerHTML = cres.map(c => `<button data-c="${c}">📮 Kod pocztowy <b>${c}</b></button>`).join("") + res.map((p, i) => `<button data-i="${PLACES.indexOf(p)}">${p.kind === "city" ? "🏙️" : "📍"} ${esc(p.name)}</button>`).join("");
    $$("[data-i]", $("#mres")).forEach(b => b.onclick = () => goto(PLACES[b.dataset.i]));
    $$("[data-c]", $("#mres")).forEach(b => b.onclick = () => { const [x, y] = codes[b.dataset.c]; showCodes = true; $("#zCodes").classList.add("on"); goto({x, y, name: "Kod " + b.dataset.c}); });
  };
  $("#mshare").onclick = () => {
    if (!pin) return toast("KRKmaps", "Najpierw kliknij na mapie albo wyszukaj miejsce.", "📍");
    const n = prompt("Wyślij lokalizację SMS-em na numer:"); const num = (n || "").replace(/\D/g, "");
    if (num.length !== 9) return;
    api("/api/sms", {body: {number: num, body: "📍 Moja lokalizacja: okolice " + nearestPlace(pin.x, pin.y).name + " (KRKmaps)"}})
      .then(() => toast("KRKmaps", "Lokalizacja wysłana", "📍", "#0f7a3d")).catch(fail);
  };
  const ro = new ResizeObserver(() => apply()); ro.observe(mw);
  S.cleanup = () => { ro.disconnect(); clearInterval(taxiIv); };
}

/* ---------- 112 ---------- */
function app112() {
  const body = appShell("Numer alarmowy", {cls: "e112", bg: "linear-gradient(180deg,#3a0b12,#0c111d 45%)"});
  let svc = null;
  body.innerHTML = `<div class="big112">112</div><p class="hint" style="text-align:center;margin:0 0 16px">Centrum Powiadamiania Ratunkowego Kraków RP<br>${S.session ? "🟢 Sesja trwa – służby odbierają zgłoszenia" : "🔴 Numer działa podczas sesji RP"}</p>
    <div class="svc">${S.services.map(s => `<button data-s="${s.key}"><b>${s.icon}</b><span>${esc(s.name)}</span><small>${esc(s.desc)}</small></button>`).join("")}</div>
    <div id="ePsp" hidden><div class="lbl">Rodzaj zdarzenia</div><select class="in" id="eKind"><option value="">— wybierz —</option>${(S.ospKinds || []).map(k => `<option>${esc(k)}</option>`).join("")}</select>
      <div class="lbl">Czy ktoś jest w niebezpieczeństwie?</div><select class="in" id="ePeople"><option value="">— wybierz —</option>${(S.ospPeople || []).map(k => `<option>${esc(k)}</option>`).join("")}</select></div>
    <div class="lbl">Co się stało?</div><textarea class="in" id="eWhat" maxlength="400" placeholder="Opisz krótko sytuację"></textarea>
    <div class="lbl">Gdzie?</div><input class="in" id="eWhere" list="ePl" maxlength="200" placeholder="np. Kazimierz, ul. Zamkowa"><datalist id="ePl">${PLACES.map(p => `<option value="${esc(p.name)}">`).join("")}</datalist>
    <div class="err" id="eErr"></div><button class="btn red" id="eGo" style="padding:16px;font-size:16px">🚨 Wyślij zgłoszenie</button>
    <p class="hint" style="margin-top:12px">Zgłoszenie trafia od razu do służb na Discordzie Kraków RP – tak samo jak z panelu 112. Fałszywe zgłoszenia są karane.</p>`;
  const pick = key => { svc = key; $$("[data-s]", body).forEach(x => x.classList.toggle("on", x.dataset.s === key)); $("#ePsp").hidden = key !== "psp"; };
  $$("[data-s]", body).forEach(b => b.onclick = () => pick(b.dataset.s));
  if (S.sos) { pick(S.sos); S.sos = null; }
  $("#eGo").onclick = async () => {
    $("#eErr").textContent = "";
    if (!svc) return $("#eErr").textContent = "Wybierz służbę.";
    $("#eGo").disabled = true;
    try {
      const d = await api("/api/112", {body: {service: svc, what: $("#eWhat").value, where: $("#eWhere").value, kind: $("#eKind").value, people: $("#ePeople").value}});
      tone([960, 760, 960, 760], .2);
      body.innerHTML = `<div class="empty" style="padding-top:70px"><b>✅</b><h2 style="margin:0 0 10px">Zgłoszenie przyjęte</h2>Służba <b>${esc(d.service)}</b> dostała Twoje zgłoszenie.<br>Gdy ktoś ruszy na miejsce, dostaniesz powiadomienie na Discordzie.<br><br><button class="btn sec" onclick="goHome()">Wróć</button></div>`;
    } catch (e) { $("#eErr").textContent = e.message; $("#eGo").disabled = false; }
  };
}

/* ---------- USTAWIENIA ---------- */
function appUstawienia() {
  const body = appShell("Ustawienia");
  const st = S.settings;
  const walls = [["wawel", "Wawel nocą"], ["wisla", "Wisła"], ["rynek", "Rynek"], ["smok", "Smok"], ["hejnal", "Hejnał"], ["huta", "Nowa Huta"]];
  body.innerHTML = `
    <div class="card" style="display:flex;gap:14px;align-items:center"><div class="av" style="width:58px;height:58px;${S.me.avatar ? `background-image:url(${esc(S.me.avatar)})` : ""}">${S.me.avatar ? "" : esc(initials(S.me.name))}</div>
      <div><b style="font-size:17px">${esc(S.me.rp_name || S.me.name)}</b><div class="hint">@${esc(S.me.nick)} · ${fmt(S.me.number)}</div></div></div>
    <div class="lbl">Tapeta</div><div class="walls">${walls.map(([k, n]) => `<button class="w-${k} ${st.wallpaper === k || (!st.wallpaper && k === "wawel") ? "on" : ""}" data-w="${k}">${n}</button>`).join("")}</div>
    <button class="btn sec" id="wCustom" style="margin:8px 0 18px">🖼️ Własna tapeta ze zdjęcia</button><input type="file" id="wFile" accept="image/*" hidden>
    <div class="card">
      <div class="set"><div class="ic" style="background:#ff9f0a">☀️</div><div class="grow"><div class="lbl" style="margin:0 0 4px">Jasność</div><input type="range" min="30" max="100" step="1" id="sBr" value="${st.brightness ?? 100}"></div></div>
      <div class="set"><div class="ic" style="background:#5e5ce6">🖱️</div><div class="grow"><div class="lbl" style="margin:0 0 4px">Czułość myszki <span id="sSeV">${((st.sensitivity ?? 100) / 100).toFixed(2)}×</span></div><input type="range" min="25" max="200" step="5" id="sSe" value="${st.sensitivity ?? 100}"></div></div>
      <div class="set" style="margin-bottom:0"><div class="ic" style="background:#ff375f">🔊</div><div class="grow"><div class="lbl" style="margin:0 0 4px">Głośność</div><input type="range" min="0" max="100" step="1" id="sVo" value="${st.volume ?? 70}"></div></div>
    </div>
    <p class="hint">Czułość myszki działa w grach (siła strzału, sterowanie) i w KRKmaps (przesuwanie i przybliżanie mapy).</p>
    <div class="lbl">Blokada i powiadomienia</div>
    <div class="card">
      <div class="set"><div class="ic" style="background:#30d158">🔒</div><div class="grow"><b>Kod PIN</b><div class="hint">${st.has_pin ? "Włączony – telefon pyta o PIN przy odblokowaniu" : "Wyłączony – każdy może odblokować"}</div></div>
        <button class="btn sec" id="sPin" style="width:auto;padding:8px 12px">${st.has_pin ? "Zmień" : "Ustaw"}</button></div>
      ${st.has_pin ? `<button class="btn sec" id="sPinOff" style="margin-bottom:12px;padding:8px">Wyłącz PIN</button>` : ""}
      <div class="set"><div class="ic" style="background:#0a84ff">⏱️</div><div class="grow"><b>Autoblokada</b></div>
        <select class="in" id="sLock" style="width:auto;margin:0;padding:8px">${[[0, "Nigdy"], [1, "1 min"], [2, "2 min"], [5, "5 min"], [10, "10 min"]].map(([v, n]) => `<option value="${v}" ${(st.autolock ?? 0) === v ? "selected" : ""}>${n}</option>`).join("")}</select></div>
      <div class="set" style="margin-bottom:0"><div class="ic" style="background:#5e5ce6">🌙</div><div class="grow"><b>Nie przeszkadzać</b><div class="hint">Wycisza dźwięki i banery (alarmy zostają)</div></div>
        <button class="tgl ${st.dnd ? "on" : ""}" id="sDnd"><i></i></button></div>
    </div>
    <p class="hint">Bateria, ładowarka, latarka i tryb samolotowy: kliknij pasek u góry ekranu. Przycisk z boku telefonu blokuje ekran.</p>
    ${/KrakowRPApp/.test(navigator.userAgent) ? `<div class="card hint">💻 Używasz aplikacji na Windows – okno jest zawsze na wierzchu (także nad Robloxem). Przesuwasz je za górny pasek, rozmiar zmieniasz przyciskami －/＋ albo za róg, 👁 = przezroczystość.</div>`
      : `<div class="lbl">💻 Aplikacja na Windows (nieobowiązkowa)</div>
    <div class="card"><div class="set" style="margin-bottom:8px"><div class="ic" style="background:#2f6bff">📱</div><div class="grow"><b>Telefon nad Robloxem</b><div class="hint">Okienko zawsze na wierzchu, przesuwasz je i zmieniasz rozmiar. Strona działa dalej – wybierasz, czego używasz.</div></div></div>
      <a class="btn" href="${APP_URL}" target="_blank" rel="noopener" style="display:block;text-align:center;text-decoration:none">⬇️ Pobierz aplikację (Windows)</a>
      ${token() ? `<button class="btn sec" id="openApp">🔗 Mam aplikację – zaloguj ją tym telefonem</button>` : ""}
      <p class="hint" style="margin:8px 0 0">Windows może pokazać „Nieznany wydawca” – kliknij <b>Więcej informacji → Uruchom mimo to</b>.</p></div>`}
    <div class="card hint">📱 TelefonKrakowRP · sieć Kraków RP<br>Telefon jest przypisany tylko do Ciebie. Nowy link (i wylogowanie innych urządzeń): komenda <b>/telefon nowy-link</b> na Discordzie.</div>
    <button class="btn red" id="logout">Wyloguj z tego urządzenia</button>`;
  if ($("#openApp")) $("#openApp").onclick = () => { location.href = "krakowrp://login/" + token(); toast("Aplikacja", "Otwieram aplikację na Windows…", "💻", "#2f6bff"); };
  $("#logout").onclick = () => { localStorage.removeItem(TOKEN_KEY); if (BASE) location.reload(); else location.href = "/wyloguj"; };
  $$("[data-w]", body).forEach(b => b.onclick = () => { saveSettings({wallpaper: b.dataset.w}); $$("[data-w]", body).forEach(x => x.classList.toggle("on", x === b)); });
  $("#wCustom").onclick = () => $("#wFile").click();
  $("#wFile").onchange = async () => { const f = $("#wFile").files[0]; if (!f) return; try { const p = await uploadPhoto(f); saveSettings({wallpaper: "custom", custom: p.file}); $$("[data-w]", body).forEach(x => x.classList.remove("on")); } catch (e) { fail(e); } };
  let t;
  const later = patch => { Object.assign(S.settings, patch); applySettings(); clearTimeout(t); t = setTimeout(() => saveSettings(patch), 400); };
  $("#sBr").oninput = e => later({brightness: +e.target.value});
  $("#sSe").oninput = e => { $("#sSeV").textContent = (e.target.value / 100).toFixed(2) + "×"; later({sensitivity: +e.target.value}); };
  $("#sVo").oninput = e => later({volume: +e.target.value});
  $("#sLock").onchange = e => saveSettings({autolock: +e.target.value});
  $("#sDnd").onclick = async () => { await saveSettings({dnd: !S.settings.dnd}); drawStatus(); appUstawienia(); };
  const pinForm = (title, needOld, newPin) => polSheet(title, `
    ${needOld ? `<div class="lbl">Obecny PIN</div><input class="in" id="pOld" inputmode="numeric" maxlength="4" type="password">` : ""}
    ${newPin ? `<div class="lbl">Nowy PIN (4 cyfry)</div><input class="in" id="pNew" inputmode="numeric" maxlength="4" type="password"><div class="lbl">Powtórz PIN</div><input class="in" id="pNew2" inputmode="numeric" maxlength="4" type="password">` : ""}
    <div class="err" id="pErr"></div><button class="btn" id="pGo">Zapisz</button>`, box => {
      $("#pGo", box).onclick = async () => {
        const pin = newPin ? $("#pNew", box).value : "";
        if (newPin && (!/^\d{4}$/.test(pin) || pin !== $("#pNew2", box).value)) return $("#pErr", box).textContent = "PIN musi mieć 4 cyfry i oba pola muszą być takie same.";
        try { S.settings = (await api("/api/settings", {body: {pin, old_pin: needOld ? $("#pOld", box).value : ""}})).settings; box.remove(); toast("Blokada ekranu", pin ? "PIN ustawiony." : "PIN wyłączony.", "🔒", "#30d158"); appUstawienia(); }
        catch (e) { $("#pErr", box).textContent = e.message; }
      };
    });
  $("#sPin").onclick = () => pinForm(st.has_pin ? "Zmień PIN" : "Ustaw PIN", st.has_pin, true);
  if ($("#sPinOff")) $("#sPinOff").onclick = () => pinForm("Wyłącz PIN", true, false);
}

/* ---------- Pogoda Kraków (prawdziwa) i Alert RCB ---------- */
const WMO = {0: ["Bezchmurnie", "☀️", "🌙"], 1: ["Przeważnie pogodnie", "🌤️", "🌙"], 2: ["Częściowe zachmurzenie", "⛅", "☁️"], 3: ["Pochmurno", "☁️", "☁️"],
  45: ["Mgła", "🌫️"], 48: ["Szadź i mgła", "🌫️"], 51: ["Słaba mżawka", "🌦️"], 53: ["Mżawka", "🌦️"], 55: ["Gęsta mżawka", "🌧️"],
  56: ["Marznąca mżawka", "🌧️"], 57: ["Marznąca mżawka", "🌧️"], 61: ["Słaby deszcz", "🌦️"], 63: ["Deszcz", "🌧️"], 65: ["Ulewa", "🌧️"],
  66: ["Marznący deszcz", "🌧️"], 67: ["Marznący deszcz", "🌧️"], 71: ["Słaby śnieg", "🌨️"], 73: ["Śnieg", "❄️"], 75: ["Śnieżyca", "❄️"],
  77: ["Ziarna śniegu", "🌨️"], 80: ["Przelotny deszcz", "🌦️"], 81: ["Przelotne opady", "🌧️"], 82: ["Gwałtowna ulewa", "⛈️"],
  85: ["Przelotny śnieg", "🌨️"], 86: ["Intensywny śnieg", "❄️"], 95: ["Burza", "⛈️"], 96: ["Burza z gradem", "⛈️"], 99: ["Silna burza z gradem", "⛈️"]};
const wxName = c => (WMO[c] || ["—"])[0];
const wxIcon = (c, day = true) => { const w = WMO[c] || ["", "🌡️"]; return (!day && w[2]) || w[1]; };
const AQI = [[20, "Bardzo dobra", "#34c759"], [40, "Dobra", "#9ad94b"], [60, "Umiarkowana", "#ffcc00"], [80, "Słaba", "#ff9500"], [100, "Bardzo słaba", "#ff3b30"], [1e9, "Ekstremalnie zła", "#af52de"]];
const aqiInfo = v => AQI.find(([max]) => v <= max) || AQI[AQI.length - 1];
const hhmm = iso => String(iso || "").slice(11, 16);
function wxShort() { const n = S.wx && S.wx.now; return n ? `${wxIcon(n.code, n.day)} Kraków ${n.temp}°C` : "Kraków"; }
async function loadWeather(force) {
  if (!force && S.wx && Date.now() - S.wxAt < 10 * 60e3) return S.wx;
  try { S.wx = (await api("/api/pogoda")).weather; S.wxAt = Date.now(); const el = $("#wgWx"); if (el) el.textContent = wxShort(); } catch {}
  return S.wx;
}
setInterval(() => { if (S.me) loadWeather(); }, 10 * 60e3);

async function appPogoda() {
  const body = appShell("Pogoda", {bg: "linear-gradient(180deg,#1c4f9c,#0b1a3a 60%,#070b16)"});
  body.innerHTML = `<div class="empty">Sprawdzam niebo nad Krakowem…</div>`;
  const [w, al] = await Promise.all([loadWeather(true), api("/api/alerty").catch(() => ({alerts: []}))]);
  if (S.app !== "pogoda") return;
  if (!w) { body.innerHTML = `<div class="empty"><b>🌧️</b>Nie udało się pobrać pogody.<br>Spróbuj za chwilę.</div>`; return; }
  const n = w.now, today = w.days[0] || {};
  const night = !n.day;
  $("#app").style.background = night ? "linear-gradient(180deg,#0d1640,#070b1f 60%,#05070d)"
    : [0, 1].includes(n.code) ? "linear-gradient(180deg,#2f8cff,#1c5fd6 55%,#0b1a3a)" : "linear-gradient(180deg,#5b6f8f,#2c3a55 55%,#0b1222)";
  const lo = Math.min(...w.days.map(d => d.min)), hi = Math.max(...w.days.map(d => d.max)), span = Math.max(1, hi - lo);
  const days = ["Dziś", ...w.days.slice(1).map(d => new Date(d.date + "T12:00").toLocaleDateString("pl-PL", {weekday: "short"}))];
  const air = w.air ? aqiInfo(w.air.aqi) : null;
  const alerts = (al.alerts || []).filter(a => a.created_at > Date.now() / 1000 - 3 * 86400);
  body.innerHTML = `
    ${alerts.length ? `<div class="wx-alert" id="wxAlert"><b>⚠️ ALERT RCB</b> ${esc(alerts[0].message.slice(0, 90))}${alerts[0].message.length > 90 ? "…" : ""}<span>Dotknij, aby przeczytać</span></div>` : ""}
    <div class="wx-hero"><div class="wx-city">Kraków</div><div class="wx-temp">${n.temp}°</div>
      <div class="wx-desc">${wxIcon(n.code, n.day)} ${wxName(n.code)}</div>
      <div class="wx-hl">Odczuwalna ${n.feels}° · Maks. ${today.max ?? "–"}° Min. ${today.min ?? "–"}°</div></div>
    <div class="wx-card"><div class="lbl">Najbliższe godziny</div><div class="wx-hours">${w.hours.map((h, i) => `<div><span>${i ? hhmm(h.time) : "Teraz"}</span>
      <b>${wxIcon(h.code, h.day)}</b>${h.rain >= 20 ? `<i>💧${h.rain}%</i>` : "<i></i>"}<span class="t">${h.temp}°</span></div>`).join("")}</div></div>
    <div class="wx-card"><div class="lbl">Prognoza na 7 dni</div>${w.days.map((d, i) => `<div class="wx-day"><span class="dn">${days[i]}</span><b>${wxIcon(d.code)}</b>
      <span class="rp">${d.rain >= 20 ? "💧" + d.rain + "%" : ""}</span><span class="mn">${d.min}°</span>
      <div class="wx-rng"><i style="left:${(d.min - lo) / span * 100}%;right:${(hi - d.max) / span * 100}%"></i></div><span class="mx">${d.max}°</span></div>`).join("")}</div>
    <div class="wx-grid">
      ${air ? `<div class="wx-card wx-air" style="grid-column:1/-1"><div class="lbl">😷 Jakość powietrza (smog)</div>
        <div style="display:flex;align-items:baseline;gap:10px"><div class="wx-big" style="color:${air[2]}">${w.air.aqi}</div><div><b>${air[1]}</b><div class="hint">PM2.5: ${w.air.pm25} µg/m³ · PM10: ${w.air.pm10} µg/m³</div></div></div>
        <div class="wx-aqi"><i style="left:${Math.min(100, w.air.aqi)}%"></i></div></div>` : ""}
      <div class="wx-card"><div class="lbl">💨 Wiatr</div><div class="wx-big">${n.wind}<small> km/h</small></div></div>
      <div class="wx-card"><div class="lbl">💧 Wilgotność</div><div class="wx-big">${n.humidity}<small>%</small></div></div>
      <div class="wx-card"><div class="lbl">🌅 Wschód</div><div class="wx-big">${hhmm(today.sunrise)}</div></div>
      <div class="wx-card"><div class="lbl">🌇 Zachód</div><div class="wx-big">${hhmm(today.sunset)}</div></div>
      <div class="wx-card"><div class="lbl">🧭 Ciśnienie</div><div class="wx-big">${n.pressure}<small> hPa</small></div></div>
      <div class="wx-card"><div class="lbl">🌧️ Opad</div><div class="wx-big">${n.rain ?? 0}<small> mm</small></div></div>
    </div>
    ${alerts.length ? `<div class="wx-card"><div class="lbl">Ostatnie Alerty RCB</div>${alerts.map(a => `<div class="wx-al" data-al="${a.id}"><b>⚠️ ${esc(a.level || "Alert RCB")}</b>
      <span>${esc(a.message.slice(0, 80))}${a.message.length > 80 ? "…" : ""}</span><i>${ago(a.created_at)}</i></div>`).join("")}</div>` : ""}
    <p class="hint" style="text-align:center">Prawdziwa pogoda dla Krakowa · dane: Open-Meteo.com<br>Aktualizacja co 10 minut</p>`;
  const wa = $("#wxAlert"); if (wa) wa.onclick = () => showRcb(alerts[0], true);
  $$("[data-al]", body).forEach(el => el.onclick = () => showRcb(alerts.find(a => a.id === +el.dataset.al), true));
}

const RCB_SEEN = "krp_rcb_seen";
let rcbLoop = null;
function rcbSiren() {
  let n = 0; clearInterval(rcbLoop);
  const beep = () => { tone([960, 770, 960, 770], .32, "square"); if (++n >= 4) clearInterval(rcbLoop); };
  beep(); rcbLoop = setInterval(beep, 1400);
  if (navigator.vibrate) navigator.vibrate([600, 300, 600, 300, 600]);
}
function showRcb(a, quiet) {
  if (!a) return;
  if (+localStorage.getItem(RCB_SEEN) < a.id) localStorage.setItem(RCB_SEEN, a.id);
  let box = $("#rcb"); if (!box) { box = document.createElement("div"); box.id = "rcb"; $("#screen").appendChild(box); }
  const when = new Date(a.created_at * 1000).toLocaleString("pl-PL", {day: "numeric", month: "long", hour: "2-digit", minute: "2-digit"});
  box.innerHTML = `<div class="rcb-card" style="--c:${esc(a.color || "#ff3b30")}">
    <div class="rcb-top"><span class="rcb-ic">⚠️</span><div><b>ALERT RCB</b><small>Rządowe Centrum Bezpieczeństwa</small></div></div>
    <div class="rcb-msg">${esc(a.message)}</div>
    ${a.location ? `<div class="rcb-row">📍 <span>${esc(a.location)}</span></div>` : ""}
    ${a.level ? `<div class="rcb-row">🚨 <span>Poziom zagrożenia: <b>${esc(a.level)}</b></span></div>` : ""}
    ${a.details ? `<div class="rcb-row">🌦️ <span>${esc(a.details)}</span></div>` : ""}
    <div class="rcb-time">${when}</div>
    <button class="btn" id="rcbOk">OK, rozumiem</button></div>`;
  box.className = "show";
  $("#rcbOk").onclick = () => { box.className = ""; clearInterval(rcbLoop); if (navigator.vibrate) navigator.vibrate(0); };
  if (!quiet) rcbSiren();
}

/* ---------- KrakChat: czaty prywatne i grupowe ---------- */
const CHAT_THEMES = {
  krakow: ["Kraków", "#2f8cff", "#5f5bff"], wisla: ["Wisła", "#14b8a6", "#0e7490"], smok: ["Smok Wawelski", "#22c55e", "#dc2626"],
  wawel: ["Wawel", "#d4a017", "#b4532a"], roz: ["Róż", "#ec4899", "#a855f7"], zachod: ["Zachód słońca", "#f97316", "#e11d48"],
  noc: ["Noc nad Rynkiem", "#7c3aed", "#1e3a8a"], las: ["Las Wolski", "#65a30d", "#166534"], mono: ["Klasyczny", "#636a78", "#3a404c"],
};
const EMOJI = {
  "😀": "😀😃😄😁😆😅🤣😂🙂🙃😉😊😇🥰😍🤩😘😗😚😋😛😜🤪😝🤑🤗🤭🤫🤔🤐🤨😐😑😶😏😒🙄😬😮‍💨🤥😌😔😪🤤😴😷🤒🤕🤢🤮🥵🥶🥴😵🤯🤠🥳😎🤓🧐😕😟🙁😮😯😲😳🥺😦😧😨😰😥😢😭😱😖😣😞😓😩😫🥱😤😡😠🤬😈👿💀☠️💩🤡👹👻👽🤖",
  "👍": "👍👎👌🤌🤏✌️🤞🤟🤘🤙👈👉👆👇☝️✋🤚🖐️🖖👋🤝🙏💪🦾👏🙌👐🤲✍️💅🤳🫶👀👁️👄💋🧠🫀🦷👶🧒👦👧🧑👨👩🧔👴👵👮🕵️💂👷🧑‍🚒🧑‍⚕️🧑‍🍳🧑‍🔧🤵👰🦸🦹🧙🧛🧟",
  "❤️": "❤️🧡💛💚💙💜🖤🤍🤎💔❣️💕💞💓💗💖💘💝💟💯💢💥💫💦💨💬💭💤✨🔥⭐🌟⚡🎉🎊🎈🎁🏆🥇🥈🥉⚽🏀🏈🎮🎲🎯🎵🎶🎤🎧",
  "🍕": "🍕🍔🍟🌭🥪🌮🌯🥙🧆🥚🍳🥞🧇🥓🥩🍗🍖🦴🥨🥯🥐🍞🧀🥗🍝🍜🍲🍛🍣🍱🥟🍤🍙🍚🍘🍥🥮🍢🍡🍧🍨🍦🥧🧁🍰🎂🍮🍭🍬🍫🍿🍩🍪☕🍵🧃🥤🍺🍻🥂🍷🥃🍸🍹",
  "🚗": "🚗🚕🚙🚌🚎🏎️🚓🚑🚒🚐🛻🚚🚛🚜🏍️🛵🚲🛴🚨🚔🚍🚘🚖✈️🚁🚀🛸⛵🚤🛳️🚂🚆🚇🚊🚉🏰🏯🏟️🗽⛪🕌🏠🏡🏢🏥🏦🏨🏪🏫🌉🌃🌆🌇🌌🗺️",
  "🐶": "🐶🐱🐭🐹🐰🦊🐻🐼🐨🐯🦁🐮🐷🐸🐵🙈🙉🙊🐔🐧🐦🐤🦆🦅🦉🦇🐺🐗🐴🦄🐝🐛🦋🐌🐞🐜🐢🐍🦎🐉🐲🦖🐙🦑🦐🦞🦀🐡🐠🐟🐬🐳🐋🦈🐊🌵🎄🌲🌳🌴🌱🌿🍀🌸🌹🌻🌼🌙☀️⛅🌧️⛈️❄️☃️🌈",
};
const splitEmoji = s => [...new Intl.Segmenter("pl", {granularity: "grapheme"}).segment(s)].map(x => x.segment);
const onlyEmoji = t => t.length <= 16 && /^(\p{Extended_Pictographic}|\p{Emoji_Component}|‍|️|\s)+$/u.test(t) && !/^[\d#*\s]+$/.test(t);
const avatar = (u, size = 42) => `<div class="av" style="width:${size}px;height:${size}px;${u && u.avatar ? `background-image:url(${esc(u.avatar)})` : ""}">${u && u.avatar ? "" : esc(initials(u ? u.name : "?"))}</div>`;
function roomAvatar(r, size = 50) {
  if (!r.group) return avatar(r.others[0], size);
  const [a, b] = r.others;
  return `<div class="gav" style="width:${size}px;height:${size}px">${avatar(a, Math.round(size * .66))}${avatar(b || S.me, Math.round(size * .66))}</div>`;
}
function themeVars(t) { const c = CHAT_THEMES[t] || CHAT_THEMES.krakow; return `--c1:${c[1]};--c2:${c[2]}`; }

async function appKrakchat() {
  S.app = "krakchat";
  const body = appShell("KrakChat", {action: `<button class="ibtn" id="kcNew" title="Nowa rozmowa">✏️</button>`});
  body.innerHTML = `<input class="in kc-search" id="kcQ" placeholder="🔍 Szukaj osób z telefonem"><div id="kcPeople" class="kc-people"></div><div id="kcRooms"><div class="empty"><div class="spin"></div></div></div>`;
  $("#kcNew").onclick = () => pickUser("Nowa rozmowa", u => openDm(u.user_id));
  let users = [];
  try {
    const [r, u] = await Promise.all([api("/api/chat"), api("/api/chat/users")]);
    users = u.users;
    if (S.app !== "krakchat") return;
    $("#kcPeople").innerHTML = users.slice(0, 30).map(x => `<button data-u="${x.user_id}">${avatar(x, 54)}<span>${esc(x.name.split(" ")[0])}</span></button>`).join("")
      || `<p class="hint">Nikt inny nie ma jeszcze telefonu.</p>`;
    $$("[data-u]", $("#kcPeople")).forEach(b => b.onclick = () => openDm(b.dataset.u));
    $("#kcRooms").innerHTML = r.rooms.length ? r.rooms.map(room => {
      const l = room.last;
      const who = l && l.kind !== "system" ? (l.user_id === S.me.user_id ? "Ty: " : room.group ? (room.members.find(m => m.user_id === l.user_id) || {name: ""}).name.split(" ")[0] + ": " : "") : "";
      return `<button class="row kc-room ${room.unread ? "new" : ""}" data-r="${room.id}">${roomAvatar(room)}<div class="grow"><div class="t1">${esc(room.title)}</div>
        <div class="t2">${l ? esc((who + l.body).slice(0, 60)) : "Nowa grupa"} · ${ago(room.updated)}</div></div>${room.unread ? `<span class="dot" style="background:${(CHAT_THEMES[room.theme] || CHAT_THEMES.krakow)[1]}"></span>` : ""}</button>`;
    }).join("") : `<div class="empty"><b>💭</b>Nie masz jeszcze rozmów.<br>Wybierz osobę u góry albo kliknij ✏️.</div>`;
    $$("[data-r]", $("#kcRooms")).forEach(b => b.onclick = () => openRoom(+b.dataset.r));
  } catch (e) { return fail(e); }
  $("#kcQ").oninput = () => {
    const q = $("#kcQ").value.toLowerCase().trim();
    $$("[data-u]", $("#kcPeople")).forEach(b => { const x = users.find(u => u.user_id === b.dataset.u); b.style.display = !q || (x.name + x.nick + x.number).toLowerCase().includes(q) ? "" : "none"; });
  };
}

async function pickUser(title, done, exclude = []) {
  const box = document.createElement("div"); box.className = "sheet-bg";
  box.innerHTML = `<div class="sheet"><div class="sheet-h"><b>${esc(title)}</b><button class="ibtn" data-x>✕</button></div>
    <input class="in" placeholder="🔍 Szukaj po nicku, imieniu lub numerze" id="puQ"><div class="sheet-list" id="puL"><div class="empty"><div class="spin"></div></div></div></div>`;
  $("#screen").appendChild(box);
  const close = () => box.remove();
  box.onclick = e => { if (e.target === box || e.target.closest("[data-x]")) close(); };
  let users = [];
  try { users = (await api("/api/chat/users")).users.filter(u => !exclude.includes(u.user_id)); } catch (e) { close(); return fail(e); }
  const draw = () => {
    const q = $("#puQ").value.toLowerCase().trim();
    const list = users.filter(u => !q || (u.name + u.nick + u.number).toLowerCase().includes(q));
    $("#puL").innerHTML = list.map(u => `<button class="row" data-u="${u.user_id}" style="width:100%;text-align:left">${avatar(u)}<div class="grow"><div class="t1">${esc(u.name)}</div><div class="t2">@${esc(u.nick)} · ${fmt(u.number)}</div></div><span style="font-size:20px">＋</span></button>`).join("")
      || `<div class="empty">Nikogo nie znaleziono.</div>`;
    $$("[data-u]", $("#puL")).forEach(b => b.onclick = () => { close(); done(users.find(u => u.user_id === b.dataset.u)); });
  };
  $("#puQ").oninput = draw; draw(); $("#puQ").focus();
}

async function openDm(userId) {
  try { const d = await api("/api/chat/dm", {body: {user_id: userId}}); openRoom(d.room.id); } catch (e) { fail(e); }
}

function chatMsgHtml(m, prev, room) {
  if (m.kind === "system") return `<div class="kc-sys">${esc(m.body)}</div>`;
  const mine = m.user_id === S.me.user_id;
  const cont = prev && prev.user_id === m.user_id && prev.kind !== "system" && m.created_at - prev.created_at < 300;
  const who = room.members.find(x => x.user_id === m.user_id) || {name: "Ktoś"};
  const big = onlyEmoji(m.body.trim());
  return `<div class="kc-m ${mine ? "me" : "they"} ${cont ? "cont" : ""}">
    ${!mine && room.group ? `<div class="kc-av">${cont ? "" : avatar(who, 28)}</div>` : ""}
    <div>${!mine && room.group && !cont ? `<div class="kc-who">${esc(who.name)}</div>` : ""}
    <div class="${big ? "kc-big" : "kc-b"}" title="${hm(m.created_at)}">${esc(m.body)}</div></div></div>`;
}

async function openRoom(id) {
  if (S.cleanup) { S.cleanup(); S.cleanup = null; }
  S.app = "room:" + id;
  let room, msgs;
  const body = appShell("", {
    onBack: () => { if (S.cleanup) { S.cleanup(); S.cleanup = null; } appKrakchat(); },
    titleHtml: `<span id="rmHead" class="kc-head"></span>`,
    action: `<button class="ibtn" id="rmCall" title="Zadzwoń">📞</button><button class="ibtn" id="rmAdd" title="Dodaj osobę">👤<small>+</small></button><button class="ibtn" id="rmStyle" title="Wygląd rozmowy">🎨</button>`,
    footer: `<div class="emoji-panel" id="emoPanel" hidden><div class="emo-tabs">${Object.keys(EMOJI).map((k, i) => `<button data-et="${k}" class="${i ? "" : "on"}">${k}</button>`).join("")}</div><div class="emo-grid" id="emoGrid"></div></div>
      <div class="composer kc-comp"><button class="ibtn" id="emoBtn" title="Emotki">😊</button>
      <textarea class="in" id="rmIn" rows="1" placeholder="Napisz wiadomość…" maxlength="1000"></textarea><button class="send" id="rmSend"></button></div>`,
  });
  $("#app").classList.add("kc-app");
  body.insertAdjacentHTML("beforebegin", `<div class="kc-callbar" id="rmCallBar" hidden></div>`);
  body.innerHTML = `<div class="kc-thread" id="rmThread"><div class="empty"><div class="spin"></div></div></div>`;
  const updateSend = () => { const has = $("#rmIn").value.trim(); $("#rmSend").textContent = has ? "➤" : room.emoji; $("#rmSend").classList.toggle("quick", !has); };
  const paint = () => {
    const c = CHAT_THEMES[room.theme] || CHAT_THEMES.krakow;
    $("#app").style.setProperty("--c1", c[1]); $("#app").style.setProperty("--c2", c[2]);
    $("#rmHead").innerHTML = `${roomAvatar(room, 34)}<span><b>${esc(room.title)}</b><small>${room.group ? room.members.length + " osób" : "@" + esc(room.others[0] ? room.others[0].nick : "")}</small></span>`;
    $("#rmCall").classList.toggle("live", !!room.call);
    const bn = $("#rmCallBar");
    if (room.call) { bn.hidden = false; bn.innerHTML = `<span>📞 Trwa rozmowa grupowa<small>rozpoczął(a) ${esc(room.call.by)}</small></span><button class="btn green" id="rmJoin">Dołącz</button>`; $("#rmJoin").onclick = () => joinGroupCall(room.id); }
    else bn.hidden = true;
    updateSend();
  };
  const draw = () => {
    $("#rmThread").innerHTML = msgs.length ? msgs.map((m, i) => chatMsgHtml(m, msgs[i - 1], room)).join("")
      : `<div class="empty kc-hello">${roomAvatar(room, 80)}<h3>${esc(room.title)}</h3>Przywitaj się! Kliknij ${esc(room.emoji)}, żeby wysłać szybką emotkę.</div>`;
    body.scrollTop = 1e9;
  };
  try { ({room, messages: msgs} = await api("/api/chat/" + id)); } catch (e) { fail(e); return appKrakchat(); }
  if (S.app !== "room:" + id) return;
  S.room = {id, setRoom(v) { room = v; paint(); draw(); }, add(m) { if (msgs.some(x => x.id === m.id)) return; msgs.push(m); draw(); }};
  S.cleanup = () => { S.room = null; $("#app").classList.remove("kc-app"); };
  paint(); draw(); refreshMe();
  const send = async text => {
    if (!text) return;
    try { const d = await api(`/api/chat/${id}/msg`, {body: {body: text}}); if (S.room) S.room.add(d.message); sfx.ok(); } catch (e) { fail(e); }
  };
  $("#rmSend").onclick = () => { const t = $("#rmIn").value.trim(); $("#rmIn").value = ""; updateSend(); send(t || room.emoji); };
  $("#rmIn").oninput = updateSend;
  $("#rmIn").onkeydown = e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("#rmSend").click(); } };
  const grid = k => { $("#emoGrid").innerHTML = splitEmoji(EMOJI[k]).map(x => `<button>${x}</button>`).join(""); $$("[data-et]").forEach(b => b.classList.toggle("on", b.dataset.et === k)); };
  grid(Object.keys(EMOJI)[0]);
  $$("[data-et]").forEach(b => b.onclick = () => grid(b.dataset.et));
  $("#emoGrid").onclick = e => {
    if (e.target.tagName !== "BUTTON") return;
    const inp = $("#rmIn"), p = inp.selectionStart ?? inp.value.length, q = inp.selectionEnd ?? p;
    inp.value = inp.value.slice(0, p) + e.target.textContent + inp.value.slice(q);
    inp.selectionStart = inp.selectionEnd = p + e.target.textContent.length; updateSend();
  };
  $("#emoBtn").onclick = () => { const p = $("#emoPanel"); p.hidden = !p.hidden; $("#emoBtn").classList.toggle("on", !p.hidden); body.scrollTop = 1e9; };
  $("#rmCall").onclick = async () => {
    if (!room.group) return room.others[0] && dial(room.others[0].number);
    if (room.call) return joinGroupCall(room.id);
    try {
      const d = await api(`/api/chat/${id}/call`, {body: {}});
      room.call = d.call; paint(); groupCallInfo(d.call);
    } catch (e) { fail(e); }
  };
  $("#rmAdd").onclick = () => pickUser(room.group ? "Dodaj do grupy" : "Utwórz grupę – dodaj osobę", async u => {
    try {
      const d = await api(`/api/chat/${id}/add`, {body: {user_id: u.user_id}});
      toast("KrakChat", room.group ? `Dodano: ${u.name}` : "Utworzono nową grupę", "👥");
      openRoom(d.room.id);
    } catch (e) { fail(e); }
  }, room.members.map(m => m.user_id));
  $("#rmStyle").onclick = () => roomStyle(room, r => { if (S.room) S.room.setRoom(r); });
}

function roomStyle(room, done) {
  const box = document.createElement("div"); box.className = "sheet-bg";
  const quick = ["👍", "❤️", "😂", "🔥", "🐉", "🍺", "🚓", "🥨", "⚽", "😎", "💯", "🙏"];
  box.innerHTML = `<div class="sheet"><div class="sheet-h"><b>Wygląd rozmowy</b><button class="ibtn" data-x>✕</button></div>
    <p class="hint" style="margin-top:0">Zmiany widzą wszyscy w tej rozmowie.</p>
    ${room.group ? `<div class="lbl">Nazwa grupy</div><div style="display:flex;gap:8px"><input class="in" id="stName" maxlength="40" value="${esc(room.name)}" placeholder="np. Ekipa z Kazimierza" style="margin:0"><button class="btn" id="stNameOk" style="width:auto">Zapisz</button></div>` : ""}
    <div class="lbl">Motyw</div><div class="kc-themes">${Object.entries(CHAT_THEMES).map(([k, [n, a, b]]) => `<button data-t="${k}" class="${room.theme === k ? "on" : ""}"><i style="background:linear-gradient(135deg,${a},${b})"></i><span>${n}</span></button>`).join("")}</div>
    <div class="lbl">Szybka emotka</div><div class="kc-quick">${quick.map(q => `<button data-q="${q}" class="${room.emoji === q ? "on" : ""}">${q}</button>`).join("")}</div>
    ${room.group ? `<div class="lbl">Osoby w grupie (${room.members.length})</div>${room.members.map(m => `<div class="row">${avatar(m, 36)}<div class="grow"><div class="t1">${esc(m.name)}${m.user_id === S.me.user_id ? " (Ty)" : ""}</div><div class="t2">${fmt(m.number)}</div></div></div>`).join("")}
      <button class="btn red" id="stLeave" style="margin-top:14px">Opuść grupę</button>` : ""}</div>`;
  $("#screen").appendChild(box);
  const close = () => box.remove();
  box.onclick = e => { if (e.target === box || e.target.closest("[data-x]")) close(); };
  const save = async data => { try { const d = await api(`/api/chat/${room.id}/style`, {body: data}); done(d.room); close(); } catch (e) { fail(e); } };
  $$("[data-t]", box).forEach(b => b.onclick = () => save({theme: b.dataset.t}));
  $$("[data-q]", box).forEach(b => b.onclick = () => save({emoji: b.dataset.q}));
  if (room.group) {
    $("#stNameOk").onclick = () => save({name: $("#stName").value});
    $("#stLeave").onclick = async () => {
      if (!confirm("Opuścić grupę?")) return;
      try { await api(`/api/chat/${room.id}/leave`, {body: {}}); close(); if (S.cleanup) { S.cleanup(); S.cleanup = null; } appKrakchat(); } catch (e) { fail(e); }
    };
  }
}

function groupCallInfo(call) {
  let box = $("#gcBox"); if (!box) { box = document.createElement("div"); box.id = "gcBox"; $("#screen").appendChild(box); }
  box.innerHTML = `<div class="gc-card"><div class="gc-ic">🎧</div><b>Jesteś w rozmowie grupowej</b>
    <p class="hint">Wejdź na kanał głosowy na Discordzie. Jeśli siedzisz już na jakimś kanale głosowym, bot przeniesie Cię sam.</p>
    <a class="btn" href="${esc(call.join_url)}" target="_blank" rel="noopener">🎧 Otwórz kanał rozmowy</a><button class="btn sec" id="gcOk" style="margin-top:8px">Zamknij</button></div>`;
  box.className = "show";
  $("#gcOk").onclick = () => box.className = "";
}
async function joinGroupCall(roomId) {
  clearInterval(ringLoop); ringLoop = null;
  const inc = $("#gcIn"); if (inc) inc.remove();
  try { const d = await api(`/api/chat/${roomId}/call/join`, {body: {}}); if (d.call) groupCallInfo(d.call); } catch (e) { fail(e); }
}
function incomingGroupCall(e) {
  const old = $("#gcIn"); if (old) old.remove();
  const box = document.createElement("div"); box.id = "gcIn"; box.className = "gc-in";
  box.innerHTML = `<div class="gc-ic">👥</div><div class="grow"><b>${esc(e.title)}</b><span>${esc(e.call.by)} dzwoni do grupy…</span></div>
    <button class="gc-no" id="gcNo">✕</button><button class="gc-yes" id="gcYes">📞</button>`;
  $("#screen").appendChild(box);
  clearInterval(ringLoop); sfx.ring(); ringLoop = setInterval(sfx.ring, 2200);
  const stop = () => { clearInterval(ringLoop); ringLoop = null; box.remove(); };
  setTimeout(() => { if (box.isConnected) stop(); }, 30000);
  $("#gcNo").onclick = stop;
  $("#gcYes").onclick = () => { stop(); joinGroupCall(e.room); };
}

function onChatEvent(e) {
  if (e.type === "groupcall") { incomingGroupCall(e); if (S.room && S.room.id === e.room) api("/api/chat/" + e.room).then(d => S.room && S.room.setRoom(d.room)).catch(() => {}); return; }
  if (e.type === "groupcall_end") {
    const inc = $("#gcIn"); if (inc) { inc.remove(); clearInterval(ringLoop); ringLoop = null; }
    if (S.room && S.room.id === e.room) api("/api/chat/" + e.room).then(d => S.room && S.room.setRoom(d.room)).catch(() => {});
    return;
  }
  if (e.type === "chat_room") {
    if (S.room && S.room.id === e.room.id) S.room.setRoom(e.room);
    else if (S.app === "krakchat") appKrakchat();
    return;
  }
  const m = e.message, mine = m.user_id === S.me.user_id;
  if (S.room && S.room.id === e.room) {
    S.room.add(m);
    if (!mine) { sfx.sms(); api(`/api/chat/${e.room}/read`, {body: {}}).catch(() => {}); }
    return;
  }
  if (mine) return;
  S.chatUnread = (S.chatUnread || 0) + 1;
  if (S.app === "krakchat") appKrakchat(); else if (!S.app) renderHome();
  sfx.sms();
  if (m.kind !== "system") api("/api/chat").then(d => {
    const r = d.rooms.find(x => x.id === e.room); if (!r) return;
    const who = r.members.find(x => x.user_id === m.user_id) || {name: "KrakChat"};
    toast(r.group ? r.title : who.name, (r.group ? who.name.split(" ")[0] + ": " : "") + m.body, "💭",
      (CHAT_THEMES[r.theme] || CHAT_THEMES.krakow)[1], () => { openApp("krakchat"); openRoom(r.id); });
  }).catch(() => {});
}

/* ---------- e-Remiza (OSP) ---------- */
const OSP_ANS = {jade: ["🚒 Jadę", "#34c759"], miejsce: ["📍 Na miejscu", "#2f8cff"], nie: ["❌ Nie jadę", "#ff453a"]};
let ospLoop = null;
function ospSiren() {
  let n = 0; clearInterval(ospLoop);
  const beep = () => { tone([650, 1000, 650, 1000, 650, 1000], .22, "sawtooth"); if (++n >= 5) clearInterval(ospLoop); };
  beep(); ospLoop = setInterval(beep, 1500);
  if (navigator.vibrate) navigator.vibrate([800, 200, 800, 200, 800, 200, 800]);
}
function ospCard(a, full) {
  const go = a.responses.filter(r => r.answer !== "nie");
  return `<div class="osp-card ${a.active ? "live" : ""}">
    <div class="osp-h"><span class="osp-badge">${a.active ? "🔴 ALARM" : a.closed_by ? "✅ Zakończony" : "⏱ Archiwum"}</span><span class="hint">${new Date(a.created_at * 1000).toLocaleString("pl-PL", {day: "numeric", month: "short", hour: "2-digit", minute: "2-digit"})}</span></div>
    <h3>🔥 ${esc(a.kind || "Zgłoszenie do Straży Pożarnej")}</h3>
    <div class="osp-row"><span>📍 Miejsce</span><b>${esc(a.place)}</b></div>
    <div class="osp-row"><span>📝 Co się dzieje</span><b>${esc(a.what)}</b></div>
    ${a.people ? `<div class="osp-row"><span>🧍 Osoby zagrożone</span><b>${esc(a.people)}</b></div>` : ""}
    <div class="osp-row"><span>☎️ Zgłaszający</span><b>${esc(a.caller_name)}${a.caller_phone ? " · " + fmt(a.caller_phone) : ""}</b></div>
    ${full ? `<div class="osp-row"><span>👨‍🚒 Zastęp (${go.length})</span><b>${a.responses.length ? a.responses.map(r => `<i style="color:${OSP_ANS[r.answer][1]}">${OSP_ANS[r.answer][0].split(" ")[0]} ${esc(r.nick)}</i>`).join(" ") : "Nikt jeszcze nie potwierdził"}</b></div>` : ""}
    ${a.active ? `<div class="osp-btns">${Object.entries(OSP_ANS).map(([k, [t, c]]) => `<button data-ans="${k}" data-id="${a.id}" class="${a.mine === k ? "on" : ""}" style="--c:${c}">${t}</button>`).join("")}</div>
      ${full ? `<button class="btn sec osp-end" data-end="${a.id}">Zakończ akcję</button>` : ""}` : a.closed_by ? `<p class="hint">Zakończył(a): ${esc(a.closed_by)}</p>` : ""}
  </div>`;
}
async function ospAnswer(id, answer) {
  try { await api(`/api/osp/${id}/odp`, {body: {answer}}); sfx.ok(); } catch (e) { fail(e); }
}
function bindOsp(root) {
  $$("[data-ans]", root).forEach(b => b.onclick = () => ospAnswer(b.dataset.id, b.dataset.ans));
  $$("[data-end]", root).forEach(b => b.onclick = async () => {
    if (!confirm("Zakończyć akcję ratowniczą?")) return;
    try { await api(`/api/osp/${b.dataset.end}/koniec`, {body: {}}); } catch (e) { fail(e); }
  });
}
async function appEremiza() {
  S.app = "eremiza";
  const body = appShell("e-Remiza", {bg: "linear-gradient(180deg,#3a0d0a,#0c111d 40%)"});
  body.innerHTML = `<div class="empty"><div class="spin"></div></div>`;
  let d;
  try { d = await api("/api/osp"); } catch (e) { return fail(e); }
  if (S.app !== "eremiza") return;
  if (!d.osp) { body.innerHTML = `<div class="empty"><b>🚒</b>e-Remiza jest tylko dla członków <b>OSP</b>.<br>Poproś administrację o rangę OSP na Discordzie.</div>`; return; }
  const live = d.alarms.filter(a => a.active), old = d.alarms.filter(a => !a.active);
  body.innerHTML = `<div class="osp-top"><div class="osp-logo">🚒</div><div><b>OSP Kraków RP</b><span>${d.crew.length} strażaków · ${d.crew.filter(c => c.online).length} z telefonem online</span></div></div>
    ${live.length ? live.map(a => ospCard(a, true)).join("") : `<div class="card" style="text-align:center;padding:22px"><div style="font-size:34px">✅</div><b>Brak trwających alarmów</b><div class="hint">Gdy ktoś zgłosi pożar na 998, telefon włączy syrenę.</div></div>`}
    ${old.length ? `<div class="lbl">Historia wyjazdów</div>` + old.map(a => ospCard(a, true)).join("") : ""}`;
  bindOsp(body);
}
function showOsp(a) {
  if (!a || !a.active) return;
  let box = $("#ospAl"); if (!box) { box = document.createElement("div"); box.id = "ospAl"; $("#screen").appendChild(box); }
  box.innerHTML = `<div class="osp-full"><div class="osp-flash">🚨 ALARM OSP 🚨</div><div class="hint" style="text-align:center;margin-bottom:10px">e-Remiza · zgłoszenie 998</div>
    ${ospCard(a, false)}<button class="btn sec" id="ospMore" style="margin-top:10px">Otwórz e-Remizę</button></div>`;
  box.className = "show";
  const close = () => { box.className = ""; clearInterval(ospLoop); if (navigator.vibrate) navigator.vibrate(0); };
  $$("[data-ans]", box).forEach(b => b.onclick = async () => { await ospAnswer(b.dataset.id, b.dataset.ans); close(); });
  $("#ospMore").onclick = () => { close(); openApp("eremiza"); };
  ospSiren();
}
function onOspEvent(e) {
  if (e.type === "osp") { showOsp(e.alarm); toast("ALARM OSP", `${e.alarm.kind || "Pożar"} · ${e.alarm.place}`, "🚒", "#ff3b30", () => openApp("eremiza")); }
  if (S.app === "eremiza") appEremiza();
}

/* ---------- POLICJA: dyspozytornia, patrole, raporty, kartoteka ---------- */
const ST_COLOR = {wolny: "#34c759", dojazd: "#ffcc00", miejsce: "#2f8cff", poscig: "#ff3b30", przerwa: "#8e8e93", niedostepny: "#5a5f6b"};
const ST_ICON = {wolny: "🟢", dojazd: "🚨", miejsce: "📍", poscig: "🏁", przerwa: "☕", niedostepny: "⛔"};
const ST_SHORT = {wolny: "Wolny", dojazd: "Dojazd", miejsce: "Na miejscu", poscig: "Pościg", przerwa: "Przerwa", niedostepny: "Niedostępny"};
const CALL_ST = {nowe: ["NOWE", "#ff3b30"], przyjete: ["W REALIZACJI", "#ffcc00"], zakonczone: ["ZAKOŃCZONE", "#34c759"]};
let PD = null;

async function appPolicja(tab) {
  S.app = "policja";
  tab = tab || S.polTab || "dysp";
  S.polTab = tab;
  const body = appShell("Policja", {bg: "linear-gradient(180deg,#0b1d3d,#0c111d 40%)",
    action: `<button class="ibtn pol-sos" id="polSos" title="Wezwij wsparcie">🆘</button>`});
  body.innerHTML = `<div class="empty"><div class="spin"></div></div>`;
  try { PD = await api("/api/policja"); } catch (e) { return fail(e); }
  if (S.app !== "policja") return;
  if (!PD.police) { body.innerHTML = `<div class="empty"><b>👮</b>Aplikacja Policja jest tylko dla funkcjonariuszy.<br>Poproś administrację o rangę policji.</div>`; $("#polSos").remove(); return; }
  $("#polSos").onclick = polSos;
  const tabs = [["dysp", "📻 Dyspozytor"], ["patrole", "🚓 Patrole"], ["raporty", "📝 Raporty"], ["kartoteka", "📂 Kartoteka"]];
  body.innerHTML = `<div class="tabs pol-tabs">${tabs.map(([k, n]) => `<button data-pt="${k}" class="${k === tab ? "on" : ""}">${n}</button>`).join("")}</div><div id="polBody"></div>`;
  $$("[data-pt]", body).forEach(b => b.onclick = () => appPolicja(b.dataset.pt));
  ({dysp: polDysp, patrole: polPatrole, raporty: polRaporty, kartoteka: polKartoteka})[tab]($("#polBody"));
}
const polReload = () => { if (S.app === "policja") appPolicja(S.polTab); };
const myPatrol = () => PD.patrols.find(p => p.id === PD.my_patrol);

function patrolCard(p, opts = {}) {
  const mine = p.id === PD.my_patrol;
  return `<div class="pol-patrol ${mine ? "mine" : ""}" style="--st:${ST_COLOR[p.status] || "#888"}">
    <div class="pp-h"><b>${esc(p.callsign)}</b><span class="pp-st">${ST_ICON[p.status] || ""} ${esc(p.status_name)}</span></div>
    <div class="hint">🚓 ${esc(p.vehicle)} · w służbie od ${hm(p.since)}</div>
    <div class="pp-crew">${p.members.map(m => `<span class="${m.online ? "on" : ""}">👮 ${esc(m.name)}</span>`).join("")}</div>
    ${p.call ? `<div class="pp-call">➡️ Zgłoszenie #${p.call.id}: ${esc(p.call.place)}</div>` : ""}
    ${opts.status && mine ? `<div class="pp-status">${Object.keys(PD.statuses).map(k => `<button data-st="${k}" class="${p.status === k ? "on" : ""}" style="--c:${ST_COLOR[k]}">${ST_ICON[k]} ${ST_SHORT[k] || k}</button>`).join("")}</div>` : ""}
    ${opts.join && !mine ? `<button class="btn sec pp-join" data-join="${p.id}">➕ Dołącz do patrolu</button>` : ""}
  </div>`;
}
function bindPatrol(root) {
  $$("[data-st]", root).forEach(b => b.onclick = async () => { try { await api(`/api/policja/patrol/${PD.my_patrol}/status`, {body: {status: b.dataset.st}}); radioBeep(); polReload(); } catch (e) { fail(e); } });
  $$("[data-join]", root).forEach(b => b.onclick = async () => { try { await api(`/api/policja/patrol/${b.dataset.join}/dolacz`, {body: {}}); polReload(); } catch (e) { fail(e); } });
}
const radioBeep = () => tone([1200, 900], .06, "square", .02);

function callCard(c) {
  const [stn, stc] = CALL_ST[c.status] || ["", "#888"];
  const mine = myPatrol();
  let btns = "";
  if (c.status !== "zakonczone") {
    if (PD.dispatcher && PD.patrols.length) btns += `<select class="in pc-sel" data-assign="${c.id}"><option value="">📻 Przydziel patrol…</option>${PD.patrols.map(p => `<option value="${p.id}" ${c.patrol_id === p.id ? "selected" : ""}>${esc(p.callsign)} – ${esc(PD.statuses[p.status].split(" –")[0])}</option>`).join("")}</select>`;
    if (mine && c.patrol_id !== mine.id) btns += `<button class="btn green" data-take="${c.id}">🚓 Przyjmij (${esc(mine.callsign)})</button>`;
    if (c.status === "przyjete" && (PD.dispatcher || (mine && c.patrol_id === mine.id))) btns += `<button class="btn sec" data-done="${c.id}">✅ Zakończ</button>`;
  }
  return `<div class="pol-call" style="--c:${stc}">
    <div class="pc-h"><span class="pc-st">${stn}</span>${c.source === "gra" ? `<span class="pol-src">🎮 Z GRY</span>` : ""}${c.priority === "pilny" ? `<span class="pc-pri">PILNE</span>` : ""}<span class="hint">#${c.id} · ${hm(c.created_at)}</span></div>
    <div class="pc-place">📍 ${esc(c.place)}</div><div class="pc-what">${esc(c.what)}</div>
    <div class="hint">☎️ ${esc(c.caller_name || "—")}${c.caller_phone ? " · " + fmt(c.caller_phone) : ""}${c.patrol ? ` · 🚓 <b>${esc(c.patrol)}</b>` : ""}</div>
    ${(c.nearest || []).length ? `<div class="pc-near"><div class="pc-near-h">🛰️ Najbliżej w grze</div>${c.nearest.map((u, i) => `<div class="pc-unit"><span class="pc-d">${u.meters >= 1000 ? (u.meters / 1000).toFixed(1).replace(".", ",") + " km" : u.meters + " m"}</span><span class="grow"><b>${esc(u.callsign || u.team)}</b> ${esc(u.name)}<small>📍 ${esc(u.where)}</small></span>${i === 0 && PD.dispatcher && u.patrol_id && c.status === "nowe" ? `<button class="btn green pc-send" data-near="${c.id}:${u.patrol_id}">📻 Wyślij</button>` : ""}</div>`).join("")}</div>` : ""}
    ${c.note ? `<div class="hint">📝 ${esc(c.note)}</div>` : ""}
    ${btns ? `<div class="pc-btns">${btns}</div>` : ""}</div>`;
}

function polDysp(el) {
  const mine = myPatrol(), open = PD.calls.filter(c => c.status !== "zakonczone"), done = PD.calls.filter(c => c.status === "zakonczone");
  el.innerHTML = `
    ${mine ? patrolCard(mine, {status: true}) : `<div class="card pol-nopat">🚓 Nie jesteś w patrolu.<button class="btn" id="goPat" style="margin-top:8px">Wejdź do patrolu</button></div>`}
    <div class="pol-sum"><div><b>${open.filter(c => c.status === "nowe").length}</b><span>nowe</span></div><div><b>${open.filter(c => c.status === "przyjete").length}</b><span>w realizacji</span></div>
      <div><b>${PD.patrols.length}</b><span>patroli</span></div><div><b>${PD.officers.filter(o => o.online).length}</b><span>online</span></div></div>
    ${PD.dispatcher ? `<button class="btn sec" id="newCall" style="margin-bottom:12px">➕ Nowe zdarzenie (dyspozytor)</button>` : ""}
    ${(PD.units || []).length ? `<div class="lbl">🛰️ Jednostki w grze (${PD.units.length})</div><div class="card pol-units">${PD.units.map(u => `<div class="pc-unit"><span class="pol-src">${u.team === "Sheriff" ? "⭐" : "🚓"} ${esc(u.callsign || u.team)}</span><span class="grow"><b>${esc(u.name)}</b><small>📍 ${esc(u.where)}${u.patrol_status ? " · " + esc((PD.statuses[u.patrol_status] || "").split(" –")[0]) : " · bez patrolu w telefonie"}</small></span></div>`).join("")}</div>` : ""}
    <div class="lbl">Zgłoszenia</div>${open.map(callCard).join("") || `<div class="card hint" style="text-align:center">Brak otwartych zgłoszeń 👍</div>`}
    ${done.length ? `<div class="lbl">Zakończone</div>${done.slice(0, 8).map(callCard).join("")}` : ""}
    <div class="lbl">📻 Dziennik radiowy</div><div class="pol-log">${PD.log.map(l => `<div class="lg-${l.kind}"><i>${hm(l.created_at)}</i>${esc(l.text)}</div>`).join("") || `<p class="hint">Pusto.</p>`}</div>`;
  if ($("#goPat")) $("#goPat").onclick = () => appPolicja("patrole");
  bindPatrol(el);
  $$("[data-assign]", el).forEach(s => s.onchange = async () => { if (!s.value) return; try { await api(`/api/policja/zgloszenie/${s.dataset.assign}/przydziel`, {body: {patrol_id: +s.value}}); radioBeep(); polReload(); } catch (e) { fail(e); } });
  $$("[data-near]", el).forEach(b => b.onclick = async () => { const [cid, pid] = b.dataset.near.split(":"); try { await api(`/api/policja/zgloszenie/${cid}/przydziel`, {body: {patrol_id: +pid}}); radioBeep(); polReload(); } catch (e) { fail(e); } });
  $$("[data-take]", el).forEach(b => b.onclick = async () => { try { await api(`/api/policja/zgloszenie/${b.dataset.take}/przydziel`, {body: {}}); radioBeep(); polReload(); } catch (e) { fail(e); } });
  $$("[data-done]", el).forEach(b => b.onclick = async () => {
    const note = prompt("Krótko: jak zakończyła się interwencja?", "") ; if (note === null) return;
    try { await api(`/api/policja/zgloszenie/${b.dataset.done}/zakoncz`, {body: {note}}); polReload(); } catch (e) { fail(e); }
  });
  if ($("#newCall")) $("#newCall").onclick = () => polSheet("Nowe zdarzenie", `
    <div class="lbl">Miejsce</div><input class="in" id="ncPlace" maxlength="200" list="ncPl" placeholder="np. Rynek Główny"><datalist id="ncPl">${PLACES.map(p => `<option value="${esc(p.name)}">`).join("")}</datalist>
    <div class="lbl">Co się dzieje</div><textarea class="in" id="ncWhat" maxlength="600" placeholder="Opis zdarzenia"></textarea>
    <div class="lbl">Priorytet</div><select class="in" id="ncPri">${PD.priorities.map(p => `<option ${p === "normalny" ? "selected" : ""}>${p}</option>`).join("")}</select>
    <button class="btn red" id="ncGo">📻 Nadaj zdarzenie</button>`, box => {
      $("#ncGo", box).onclick = async () => { try { await api("/api/policja/zgloszenie", {body: {place: $("#ncPlace", box).value, what: $("#ncWhat", box).value, priority: $("#ncPri", box).value}}); box.remove(); polReload(); } catch (e) { fail(e); } };
    });
}

function polPatrole(el) {
  const mine = myPatrol();
  el.innerHTML = `${mine ? `<div class="lbl">Twój patrol</div>${patrolCard(mine, {status: true})}<button class="btn sec" id="leavePat" style="margin-bottom:12px">🚪 Zejdź ze służby / opuść patrol</button>`
      : `<button class="btn" id="newPat" style="margin-bottom:12px">🚓 Utwórz patrol</button>`}
    <div class="lbl">Patrole w służbie (${PD.patrols.length})</div>
    ${PD.patrols.filter(p => p.id !== PD.my_patrol).map(p => patrolCard(p, {join: true})).join("") || (mine ? "" : `<div class="card hint" style="text-align:center">Nikt nie jest w patrolu.</div>`)}
    <div class="lbl">Funkcjonariusze z telefonem (${PD.officers.length})</div>
    <div class="pol-off">${PD.officers.map(o => `<div class="row"><div class="av">${esc(initials(o.name))}</div><div class="grow"><div class="t1">${esc(o.name)}</div><div class="t2">@${esc(o.nick)} · ${o.busy ? "🚓 w patrolu" : "wolny"}</div></div><span style="color:${o.online ? "#34c759" : "#5a5f6b"}">●</span></div>`).join("")}</div>`;
  bindPatrol(el);
  if ($("#leavePat")) $("#leavePat").onclick = async () => { try { await api("/api/policja/patrol/opusc", {body: {}}); polReload(); } catch (e) { fail(e); } };
  if ($("#newPat")) $("#newPat").onclick = () => {
    const others = PD.officers.filter(o => o.user_id !== S.me.user_id);
    polSheet("Nowy patrol", `
      <div class="lbl">Kryptonim</div><input class="in" id="npCall" maxlength="16" placeholder="np. KRK-01" value="KRK-${String(PD.patrols.length + 1).padStart(2, "0")}">
      <div class="lbl">Pojazd</div><select class="in" id="npVeh">${PD.vehicles.map(v => `<option>${esc(v)}</option>`).join("")}</select>
      <div class="lbl">Kto jedzie z Tobą</div><div class="pol-pick">${others.map(o => `<label><input type="checkbox" value="${o.user_id}"><span>${esc(o.name)}${o.busy ? " <i>(w innym patrolu)</i>" : ""}</span></label>`).join("") || `<p class="hint">Brak innych policjantów z telefonem – możesz jechać sam.</p>`}</div>
      <button class="btn" id="npGo">🚓 Rozpocznij służbę</button>`, box => {
        $("#npGo", box).onclick = async () => {
          const members = $$("input:checked", box).map(i => i.value);
          try { await api("/api/policja/patrol", {body: {callsign: $("#npCall", box).value, vehicle: $("#npVeh", box).value, members}}); box.remove(); radioBeep(); polReload(); } catch (e) { fail(e); }
        };
      });
  };
}

async function polRaporty(el) {
  el.innerHTML = `<button class="btn" id="newRep" style="margin-bottom:10px">📝 Napisz raport</button>
    <div class="tabs" style="margin-bottom:10px"><button data-rf="0" class="${S.repMine ? "" : "on"}">Wszystkie</button><button data-rf="1" class="${S.repMine ? "on" : ""}">Moje</button></div><div id="repList"><div class="empty"><div class="spin"></div></div></div>`;
  $$("[data-rf]", el).forEach(b => b.onclick = () => { S.repMine = b.dataset.rf === "1"; polRaporty(el); });
  $("#newRep").onclick = newReport;
  try {
    const d = await api("/api/policja/raporty" + (S.repMine ? "?moje=1" : ""));
    $("#repList").innerHTML = d.reports.map(r => `<button class="pol-rep" data-rep="${r.id}">
      ${r.photos[0] ? `<img src="${BASE}/u/${esc(r.photos[0])}" alt="">` : `<div class="pr-ic">📝</div>`}
      <div class="grow"><div class="pr-k">${esc(r.kind)} · #${r.id}</div><b>${esc(r.title)}</b><div class="hint">${esc(r.author)}${r.patrol ? " · " + esc(r.patrol) : ""} · ${ago(r.created_at)}${r.photos.length ? ` · 📷 ${r.photos.length}` : ""}</div></div></button>`).join("")
      || `<div class="empty"><b>📝</b>Brak raportów.</div>`;
    $$("[data-rep]", el).forEach(b => b.onclick = () => openReport(+b.dataset.rep));
  } catch (e) { fail(e); }
}
function newReport() {
  let files = [];
  polSheet("Nowy raport", `
    <div class="lbl">Rodzaj</div><select class="in" id="rpKind">${PD.report_kinds.map(k => `<option>${esc(k)}</option>`).join("")}</select>
    <div class="lbl">Tytuł</div><input class="in" id="rpTitle" maxlength="100" placeholder="np. Zatrzymanie kierowcy pod wpływem">
    <div class="lbl">Miejsce</div><input class="in" id="rpPlace" maxlength="150" list="rpPl" placeholder="np. ul. Floriańska"><datalist id="rpPl">${PLACES.map(p => `<option value="${esc(p.name)}">`).join("")}</datalist>
    <div class="lbl">Uczestnicy (zatrzymani, świadkowie)</div><input class="in" id="rpPeople" maxlength="400" placeholder="np. Jan Nowak – zatrzymany">
    <div class="lbl">Przebieg zdarzenia</div><textarea class="in" id="rpBody" maxlength="3000" rows="6" placeholder="Opisz dokładnie, co się wydarzyło…"></textarea>
    <div class="lbl">Zdjęcia (max 4)</div><div class="rp-photos" id="rpPh"></div>
    <input type="file" id="rpFile" accept="image/*" multiple hidden>
    <div class="err" id="rpErr"></div><button class="btn" id="rpGo">📤 Wyślij raport</button>
    <p class="hint">Raport trafi do wszystkich policjantów w aplikacji${myPatrol() ? ` jako patrol ${esc(myPatrol().callsign)}` : ""} i na kanał raportów na Discordzie.</p>`, box => {
      const draw = () => {
        $("#rpPh", box).innerHTML = files.map((f, i) => `<div style="background-image:url(${URL.createObjectURL(f)})"><button data-rm="${i}">✕</button></div>`).join("") + (files.length < 4 ? `<button id="rpAdd">📷<span>Dodaj</span></button>` : "");
        $$("[data-rm]", box).forEach(b => b.onclick = () => { files.splice(+b.dataset.rm, 1); draw(); });
        if ($("#rpAdd", box)) $("#rpAdd", box).onclick = () => $("#rpFile", box).click();
      };
      draw();
      $("#rpFile", box).onchange = e => { files = files.concat([...e.target.files]).slice(0, 4); e.target.value = ""; draw(); };
      $("#rpGo", box).onclick = async () => {
        const form = new FormData();
        for (const [k, id] of [["kind", "rpKind"], ["title", "rpTitle"], ["place", "rpPlace"], ["people", "rpPeople"], ["body", "rpBody"]]) form.append(k, $("#" + id, box).value);
        files.forEach(f => form.append("photos", f));
        $("#rpGo", box).disabled = true; $("#rpErr", box).textContent = "";
        try { const d = await api("/api/policja/raporty", {form}); box.remove(); toast("Raport wysłany", d.report.title, "📝", "#2f8cff"); S.repMine = false; appPolicja("raporty"); }
        catch (e) { $("#rpErr", box).textContent = e.message; $("#rpGo", box).disabled = false; }
      };
    });
}
async function openReport(id) {
  let r;
  try { r = (await api("/api/policja/raporty/" + id)).report; } catch (e) { return fail(e); }
  polSheet(`Raport #${r.id}`, `<div class="pr-k">${esc(r.kind)}</div><h3 style="margin:4px 0 8px">${esc(r.title)}</h3>
    <div class="osp-row"><span>👮 Autor</span><b>${esc(r.author)}${r.patrol ? " · " + esc(r.patrol) : ""}</b></div>
    <div class="osp-row"><span>🕒 Data</span><b>${new Date(r.created_at * 1000).toLocaleString("pl-PL")}</b></div>
    ${r.place ? `<div class="osp-row"><span>📍 Miejsce</span><b>${esc(r.place)}</b></div>` : ""}
    ${r.people ? `<div class="osp-row"><span>👥 Uczestnicy</span><b>${esc(r.people)}</b></div>` : ""}
    <div class="pr-body">${esc(r.body)}</div>
    ${r.photos.map(p => `<img class="pr-img" src="${BASE}/u/${esc(p)}" alt="">`).join("")}`);
}

function polKartoteka(el) {
  el.innerHTML = `<div class="pol-search"><input class="in" id="kq" placeholder="🔍 Imię i nazwisko, nick lub numer"><button class="btn" id="kgo">Szukaj</button></div>
    <div class="pol-search"><input class="in" id="kplate" placeholder="🚗 Tablice, np. KR 12345"><button class="btn sec" id="kpgo">Sprawdź</button></div>
    <div id="kRes"></div><div class="lbl">🚨 Lista poszukiwanych</div><div id="kWanted"><div class="spin"></div></div>`;
  const search = async () => {
    try {
      const d = await api("/api/policja/szukaj?q=" + encodeURIComponent($("#kq").value));
      $("#kRes").innerHTML = d.people.map(p => `<button class="row" data-pp="${p.user_id}" style="width:100%;text-align:left"><div class="av">${esc(initials(p.name))}</div><div class="grow"><div class="t1">${esc(p.name)}${p.wanted ? " <span class='pol-w'>POSZUKIWANY</span>" : ""}</div><div class="t2">${esc(p.birth || "brak dowodu")}</div></div>›</button>`).join("") || `<p class="hint">Nikogo nie znaleziono.</p>`;
      $$("[data-pp]", el).forEach(b => b.onclick = () => openPerson(b.dataset.pp));
    } catch (e) { fail(e); }
  };
  $("#kgo").onclick = search; $("#kq").onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); search(); } };
  const plate = async () => {
    try {
      const d = await api("/api/policja/pojazd?plate=" + encodeURIComponent($("#kplate").value)), v = d.vehicle, g = d.game;
      const gameCard = g ? `<div class="card pol-game ${g.wanted_stars ? "pol-wcard" : ""}"><div class="pol-gtag">🎮 NA ŻYWO Z GRY</div><b>🚗 ${esc(g.plate)}</b> · ${esc(g.model)}${g.color ? ` <span class="pol-color" style="background:${/^#?[0-9a-f]{6}$/i.test(g.color_hex) ? (g.color_hex[0] === "#" ? g.color_hex : "#" + g.color_hex) : "#888"}"></span> ${esc(g.color)}` : ""}<div class="hint">Właściciel: <b>${esc(g.character || g.owner)}</b>${g.character ? ` (${esc(g.owner)})` : ""} · ${g.online ? "🟢 w grze" + (g.team ? " · " + esc(g.team) : "") : "⚪ poza grą"}${g.wanted_stars ? ` · 🚨 ${"⭐".repeat(Math.min(g.wanted_stars, 5))}` : ""}</div>${g.where ? `<div class="hint">📍 ${esc(g.where)}</div>` : ""}${g.user_id ? `<button class="btn sec" data-pp="${g.user_id}" style="margin-top:8px">📂 Kartoteka właściciela</button>` : ""}</div>` : "";
      $("#kRes").innerHTML = gameCard + (v ? `<div class="card ${v.wanted ? "pol-wcard" : ""}"><b>🚗 ${esc(v.plate)}</b> · ${esc(v.model)}<div class="hint">Rejestr KMP · właściciel: ${esc(v.owner_name)}${v.wanted ? " · 🚨 POSZUKIWANY" : ""}</div><button class="btn sec" data-pp="${v.user_id}" style="margin-top:8px">📂 Kartoteka właściciela</button></div>`
        : g ? "" : `<div class="card">❌ Brak pojazdu o tych tablicach w rejestrze ani w grze.</div>`);
      $$("[data-pp]", el).forEach(b => b.onclick = () => openPerson(b.dataset.pp));
    } catch (e) { fail(e); }
  };
  $("#kpgo").onclick = plate; $("#kplate").onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); plate(); } };
  api("/api/policja/poszukiwani").then(d => {
    $("#kWanted").innerHTML = d.wanted.map(w => `<button class="row" data-pp="${w.user_id}" style="width:100%;text-align:left"><div class="av" style="background:#ff3b30">🚨</div><div class="grow"><div class="t1">${esc(w.name)}</div><div class="t2">${esc(w.reason)}</div></div>›</button>`).join("") || `<p class="hint">Nikt nie jest poszukiwany.</p>`;
    $$("[data-pp]", $("#kWanted")).forEach(b => b.onclick = () => openPerson(b.dataset.pp));
  }).catch(() => {});
}
async function openPerson(uid) {
  let p;
  try { p = (await api("/api/policja/osoba/" + uid)).person; } catch (e) { return fail(e); }
  const card = p.cards[0];
  const box = polSheet("Kartoteka", `
    <div style="display:flex;gap:12px;align-items:center;margin-bottom:10px"><div class="av" style="width:56px;height:56px;${p.avatar ? `background-image:url(${esc(p.avatar)})` : ""}">${p.avatar ? "" : esc(initials(card ? card.full_name : p.discord))}</div>
      <div><b style="font-size:18px">${esc(card ? card.full_name : "Brak dowodu")}</b><div class="hint">@${esc(p.discord)}${p.number ? " · 📱 " + fmt(p.number) : ""}</div></div></div>
    ${p.wanted.length ? p.wanted.map(w => `<div class="pol-wcard card">🚨 <b>POSZUKIWANY</b> (postać ${w.slot}): ${esc(w.reason)}</div>`).join("") : ""}
    ${p.cards.map(c => `<div class="card pol-id"><div class="lbl" style="margin-top:0">🪪 Dowód osobisty · postać ${c.slot}</div>
      <div class="osp-row"><span>Imię i nazwisko</span><b>${esc(c.full_name)}</b></div><div class="osp-row"><span>Data urodzenia</span><b>${esc(c.birth)}</b></div>
      <div class="osp-row"><span>Obywatelstwo</span><b>${esc(c.citizenship)}</b></div><div class="osp-row"><span>Rodzice</span><b>${esc(c.father)}, ${esc(c.mother)}</b></div></div>`).join("")}
    <div class="pol-sum"><div><b>${p.points}</b><span>pkt karnych</span></div><div><b>${zl(p.unpaid)}</b><span>nieopłacone</span></div><div><b>${p.records.length}</b><span>wpisów</span></div></div>
    <p class="hint">🪪 ${esc(p.license)}</p>
    ${p.vehicles.length ? `<div class="lbl">🚗 Pojazdy</div>${p.vehicles.map(v => `<div class="hint">• ${esc(v.plate)} – ${esc(v.model)}</div>`).join("")}` : ""}
    <div class="pc-btns" style="margin:12px 0">${PD.can_fine ? `<button class="btn" id="pFine">💰 Mandat</button>` : ""}
      ${card ? (p.wanted.length ? `<button class="btn green" id="pUnw">✅ Zdejmij poszukiwanie</button>` : `<button class="btn red" id="pW">🚨 Poszukiwany</button>`) : ""}</div>
    <div class="lbl">📂 Historia</div>${p.records.map(r => `<div class="row"><div class="grow"><div class="t1">${r.kind === "mandat" ? "💰 Mandat " + zl(r.amount) + (r.points ? ` · ${r.points} pkt` : "") : "⚖️ Wyrok " + esc(r.sentence || "")}</div>
      <div class="t2">${esc(r.reason)} · ${new Date(r.created_at * 1000).toLocaleDateString("pl-PL")}${r.kind === "mandat" ? (r.paid ? " · opłacony" : " · <b style='color:#ff6b78'>nieopłacony</b>") : ""}</div></div></div>`).join("") || `<p class="hint">Czysta kartoteka.</p>`}`);
  const again = () => { box.remove(); openPerson(uid); };
  if ($("#pFine", box)) $("#pFine", box).onclick = () => polSheet("Mandat", `
    <div class="lbl">Kwota (zł)</div><input class="in" id="fA" type="number" min="1" max="100000" value="200">
    <div class="lbl">Punkty karne</div><input class="in" id="fP" type="number" min="0" max="24" value="0">
    <div class="lbl">Za co</div><input class="in" id="fR" maxlength="300" placeholder="np. Przekroczenie prędkości o 30 km/h">
    <button class="btn" id="fGo">💰 Wystaw mandat</button><p class="hint">Pieniądze zostaną pobrane od razu (gotówka, potem bank), a mandat trafi na kanał mandatów.</p>`, fb => {
      $("#fGo", fb).onclick = async () => { try { await api("/api/policja/mandat", {body: {user_id: uid, amount: +$("#fA", fb).value, points: +$("#fP", fb).value, reason: $("#fR", fb).value}}); fb.remove(); sfx.ok(); again(); } catch (e) { fail(e); } };
    });
  if ($("#pW", box)) $("#pW", box).onclick = () => polSheet("Dodaj do poszukiwanych", `
    ${p.cards.length > 1 ? `<div class="lbl">Postać</div><select class="in" id="wS">${p.cards.map(c => `<option value="${c.slot}">${esc(c.full_name)}</option>`).join("")}</select>` : ""}
    <div class="lbl">Powód</div><input class="in" id="wR" maxlength="300" placeholder="np. Ucieczka przed kontrolą drogową"><button class="btn red" id="wGo">🚨 Oznacz jako poszukiwanego</button>`, wb => {
      $("#wGo", wb).onclick = async () => { try { await api("/api/policja/poszukiwany", {body: {user_id: uid, slot: +($("#wS", wb) ? $("#wS", wb).value : p.cards[0].slot), reason: $("#wR", wb).value}}); wb.remove(); again(); } catch (e) { fail(e); } };
    });
  if ($("#pUnw", box)) $("#pUnw", box).onclick = async () => {
    try { for (const w of p.wanted) await api("/api/policja/poszukiwany", {body: {user_id: uid, slot: w.slot, remove: true}}); again(); } catch (e) { fail(e); }
  };
}

function polSheet(title, html, bind) {
  const box = document.createElement("div"); box.className = "sheet-bg";
  box.innerHTML = `<div class="sheet"><div class="sheet-h"><b>${esc(title)}</b><button class="ibtn" data-x>✕</button></div>${html}</div>`;
  $("#screen").appendChild(box);
  box.onclick = e => { if (e.target === box || e.target.closest("[data-x]")) box.remove(); };
  if (bind) bind(box);
  return box;
}

function polSos() {
  polSheet("🆘 Wezwij wsparcie", `<p class="hint" style="margin-top:0">Wszyscy policjanci z telefonem dostaną alarm z Twoim patrolem i miejscem.</p>
    <div class="lbl">Gdzie jesteś?</div><input class="in" id="sosP" maxlength="120" list="sosPl" placeholder="np. ul. Grodzka"><datalist id="sosPl">${PLACES.map(p => `<option value="${esc(p.name)}">`).join("")}</datalist>
    <button class="btn red" id="sosGo" style="padding:16px;font-size:17px">🆘 POTRZEBNE WSPARCIE</button>`, box => {
      $("#sosGo", box).onclick = async () => { try { await api("/api/policja/sos", {body: {place: $("#sosP", box).value}}); box.remove(); toast("Wsparcie wezwane", "Alarm poszedł do wszystkich policjantów.", "🆘", "#ff3b30"); } catch (e) { fail(e); } };
    });
}
function showPolSos(e) {
  let box = $("#polSosAl"); if (!box) { box = document.createElement("div"); box.id = "polSosAl"; $("#screen").appendChild(box); }
  box.innerHTML = `<div class="sos-card"><div class="osp-flash">🆘 WSPARCIE! 🆘</div>
    <h3>${esc(e.who)}</h3><p>${e.place ? "📍 " + esc(e.place) : "Miejsce nieznane – zadzwoń"}</p>
    <div class="pc-btns"><button class="btn green" id="sosCall">📞 Zadzwoń</button><button class="btn sec" id="sosOk">OK, jadę</button></div></div>`;
  box.className = "show";
  let n = 0; const beep = () => { tone([880, 1320, 880, 1320], .15, "square"); if (++n > 4) clearInterval(t); }; beep(); const t = setInterval(beep, 900);
  if (navigator.vibrate) navigator.vibrate([400, 100, 400, 100, 400, 100, 400]);
  const close = () => { box.className = ""; clearInterval(t); };
  $("#sosOk").onclick = close;
  $("#sosCall").onclick = () => { close(); dial(e.number); };
}
function onPoliceEvent(e) {
  if (e.kind === "sos") { if (e.from !== S.me.user_id) showPolSos(e); }
  else if (e.kind === "call") { tone([1000, 800, 1000], .12, "square"); toast(e.call.source === "gra" ? "🎮 Zgłoszenie z gry" : "Nowe zgłoszenie 112", `${e.call.place} – ${e.call.what}`, "🚨", "#2f5bff", () => { S.polTab = "dysp"; openApp("policja"); }); }
  else if (e.kind === "assigned") { tone([700, 1050, 700, 1050], .14, "square"); toast(`Dyspozytor → ${e.callsign}`, `Jedźcie: ${e.call.place} – ${e.call.what}`, "📻", "#ffcc00", () => { S.polTab = "dysp"; openApp("policja"); }); }
  else if (e.kind === "added" || e.kind === "wanted") toast("Policja", e.text, e.kind === "wanted" ? "🚨" : "🚓", "#2f5bff", () => openApp("policja"));
  if (S.app === "policja" && !$(".sheet-bg")) polReload();
}

/* ---------- TELEFON JAK PRAWDZIWY: bateria, blokada, sieć, Nie przeszkadzać, powiadomienia, poczta głosowa ---------- */
const BAT_KEY = "krp_bat", AIR_KEY = "krp_air", NOTIF_KEY = "krp_notifs";
const BAT = (() => { try { return JSON.parse(localStorage.getItem(BAT_KEY)); } catch { return null; } })() || {level: 86, charging: false, saver: false, at: Date.now()};
const CHARGE_PER_MIN = 5, DRAIN_PER_MIN = .28, STANDBY_PER_HOUR = 1.2;
const PHONE_STATE = {locked: false, asleep: false, dead: false, torch: false, lastAct: Date.now(), warned: 100, notifs: [], lockNotifs: 0, signal: 4};
try { PHONE_STATE.notifs = JSON.parse(localStorage.getItem(NOTIF_KEY)) || []; } catch {}
S.air = localStorage.getItem(AIR_KEY) === "1";
const notifHandlers = new Map();

function saveBat() { BAT.at = Date.now(); localStorage.setItem(BAT_KEY, JSON.stringify(BAT)); }
(function batCatchUp() {  // czas, gdy telefon był zamknięty: ładowanie albo powolne rozładowanie w czuwaniu
  const min = Math.max(0, (Date.now() - (BAT.at || Date.now())) / 60000);
  BAT.level = BAT.charging ? Math.min(100, BAT.level + min * CHARGE_PER_MIN) : Math.max(0, BAT.level - min / 60 * STANDBY_PER_HOUR);
  saveBat();
})();
function drainRate() {
  let r = DRAIN_PER_MIN;
  if (PHONE_STATE.asleep || PHONE_STATE.locked) r *= .25;
  if (/^(golab|golebie|snake|saper|g2048)$/.test(S.app || "")) r *= 2.2;
  if (S.call && S.call.status === "active") r *= 1.6;
  if (PHONE_STATE.torch) r *= 1.4;
  r *= .6 + .4 * ((S.settings.brightness ?? 100) / 100);
  if (BAT.saver) r *= .55;
  if (S.air) r *= .7;
  return r;
}
function batLeftText() {
  if (BAT.charging) return BAT.level >= 100 ? "Naładowana" : `Ładowanie · pełna za ok. ${Math.ceil((100 - BAT.level) / CHARGE_PER_MIN)} min`;
  const min = BAT.level / drainRate();
  return `Wystarczy na ok. ${min >= 60 ? Math.floor(min / 60) + " h " : ""}${Math.round(min % 60)} min`;
}
function batTick() {
  const dt = Math.min(240, Math.max(0, (Date.now() - (BAT.at || Date.now())) / 60000));
  if (BAT.charging) BAT.level = Math.min(100, BAT.level + CHARGE_PER_MIN * dt);
  else if (!PHONE_STATE.dead) BAT.level = Math.max(0, BAT.level - drainRate() * dt);
  saveBat();
  const lvl = Math.round(BAT.level);
  if (!BAT.charging && !PHONE_STATE.dead) {
    for (const w of [20, 10, 5]) if (lvl <= w && PHONE_STATE.warned > w) {
      PHONE_STATE.warned = w;
      toast("Niski poziom baterii", `Zostało ${lvl}%. ${BAT.saver ? "Podłącz ładowarkę." : "Włącz tryb oszczędzania albo podłącz ładowarkę."}`, "🪫", "#ff9f0a", () => openCC());
      tone([520, 390], .12);
    }
    if (BAT.level <= 0) shutdown();
  }
  if (BAT.charging) PHONE_STATE.warned = Math.max(PHONE_STATE.warned, lvl + 1);
  if (PHONE_STATE.dead && BAT.level >= 3) location.reload();
  if (BAT.charging && lvl >= 100 && !BAT.fullSaid) { BAT.fullSaid = true; toast("Bateria naładowana", "Możesz odłączyć ładowarkę.", "🔋", "#34c759"); }
  drawStatus();
}
setInterval(batTick, 5000);

function setCharging(on) {
  BAT.charging = on; BAT.fullSaid = false; saveBat();
  if (on) {
    tone([660, 880], .08);
    const el = document.createElement("div"); el.className = "chg-pop";
    el.innerHTML = `<div class="chg-bat"><i style="height:${Math.round(BAT.level)}%"></i><b>⚡</b></div><span>${Math.round(BAT.level)}%</span>`;
    $("#screen").appendChild(el); setTimeout(() => el.remove(), 1700);
  }
  drawStatus(); if ($("#cc.show")) drawCC();
}
function setSaver(on) { BAT.saver = on; saveBat(); $("#screen").classList.toggle("saver", on); drawStatus(); }

function shutdown() {
  PHONE_STATE.dead = true;
  if (S.ws) { S.ws.onclose = null; S.ws.close(); }
  try { musStop(); } catch {}
  let box = $("#dead"); if (!box) { box = document.createElement("div"); box.id = "dead"; $("#screen").appendChild(box); }
  box.innerHTML = `<div class="dead-in"><div class="dead-bat"><i></i></div><p>Bateria rozładowana</p>
    <button class="btn" id="deadChg">🔌 Podłącz ładowarkę</button><small id="deadInfo">Telefon włączy się sam przy 3%</small></div>`;
  box.className = "show";
  $("#deadChg").onclick = () => { setCharging(true); $("#deadChg").textContent = "⚡ Ładowanie…"; $("#deadChg").disabled = true; };
}

/* ---------- pasek stanu ---------- */
function drawStatus() {
  const r = $("#sbR"); if (!r) return;
  const lvl = Math.round(BAT.level), low = lvl <= 20 && !BAT.charging;
  const wsOk = S.ws && S.ws.readyState === 1;
  const bars = S.air || !wsOk ? 0 : PHONE_STATE.signal;
  r.innerHTML = `${typeof MUS !== "undefined" && MUS.st ? "🎵" : ""}${PHONE_STATE.torch ? "🔦" : ""}${S.settings.dnd ? "🌙" : ""}${S.air ? "✈️" : `<span class="sig">${[1, 2, 3, 4].map(i => `<i class="${i <= bars ? "on" : ""}"></i>`).join("")}</span><span>${wsOk ? (bars >= 3 ? "5G" : "LTE") : "Brak sieci"}</span>`}
    <span class="pct">${lvl}%</span><span class="bat ${BAT.charging ? "chg" : low ? "low" : BAT.saver ? "sav" : ""}"><i style="width:${Math.max(4, lvl)}%"></i>${BAT.charging ? "<b>⚡</b>" : ""}</span>`;
}
setInterval(() => { PHONE_STATE.signal = [2, 3, 3, 4, 4, 4][Math.floor(Math.random() * 6)]; drawStatus(); }, 25000);

/* ---------- powiadomienia (historia) ---------- */
function pushNotif(title, text, icon, color, onclick) {
  const n = {id: Date.now() + Math.random(), title, text: String(text || "").slice(0, 140), icon, color, at: Date.now()};
  if (onclick) notifHandlers.set(n.id, onclick);
  PHONE_STATE.notifs.unshift(n); PHONE_STATE.notifs = PHONE_STATE.notifs.slice(0, 40);
  localStorage.setItem(NOTIF_KEY, JSON.stringify(PHONE_STATE.notifs));
  if (PHONE_STATE.locked) { PHONE_STATE.lockNotifs++; drawLock(); }
  if ($("#cc.show")) drawCC();
}
function notifHtml(n) {
  return `<button class="nc-item" data-nid="${n.id}"><div class="ti" style="background:${esc(n.color || "#2f8cff")}">${n.icon || "🔔"}</div>
    <div class="grow"><b>${esc(n.title)}</b><span>${esc(n.text)}</span></div><i>${hm(n.at / 1000)}</i></button>`;
}

/* ---------- centrum sterowania ---------- */
function openCC() {
  if (PHONE_STATE.dead) return;
  let box = $("#cc"); if (!box) { box = document.createElement("div"); box.id = "cc"; $("#screen").appendChild(box); }
  box.className = "show"; drawCC();
}
function drawCC() {
  const box = $("#cc"); if (!box) return;
  const st = S.settings, tg = (id, on, ic, label, sub) => `<button class="cc-t ${on ? "on" : ""}" data-cc="${id}"><b>${ic}</b><span>${label}</span><small>${sub}</small></button>`;
  box.innerHTML = `<div class="cc-in">
    <div class="cc-grid">
      ${tg("air", S.air, "✈️", "Samolot", S.air ? "Włączony" : "Wyłączony")}
      ${tg("dnd", st.dnd, "🌙", "Nie przeszkadzać", st.dnd ? "Wyciszony" : "Wyłączone")}
      ${tg("saver", BAT.saver, "🔋", "Oszczędzanie", BAT.saver ? "Włączone" : "Wyłączone")}
      ${tg("chg", BAT.charging, "🔌", "Ładowarka", BAT.charging ? "Podłączona" : "Odłączona")}
      ${tg("torch", PHONE_STATE.torch, "🔦", "Latarka", PHONE_STATE.torch ? "Świeci" : "Wyłączona")}
      ${tg("lock", false, "🔒", "Zablokuj", st.has_pin ? "z PIN-em" : "bez PIN-u")}
    </div>
    <div class="cc-bat"><span class="bat big ${BAT.charging ? "chg" : ""}"><i style="width:${Math.round(BAT.level)}%"></i></span><b>${Math.round(BAT.level)}%</b><small>${batLeftText()}</small></div>
    <div class="cc-sl"><span>☀️</span><input type="range" min="30" max="100" id="ccBr" value="${st.brightness ?? 100}"></div>
    <div class="cc-sl"><span>🔊</span><input type="range" min="0" max="100" id="ccVo" value="${st.volume ?? 70}"></div>
    <div class="nc-h"><b>Powiadomienia</b>${PHONE_STATE.notifs.length ? `<button id="ncClr">Wyczyść</button>` : ""}</div>
    <div class="nc-list">${PHONE_STATE.notifs.map(notifHtml).join("") || `<p class="hint" style="text-align:center">Brak powiadomień</p>`}</div>
    <div class="cc-grab" id="ccClose">⌃</div></div>`;
  $$("[data-cc]", box).forEach(b => b.onclick = () => ccAction(b.dataset.cc));
  let t;
  const later = patch => { Object.assign(S.settings, patch); applySettings(); clearTimeout(t); t = setTimeout(() => saveSettings(patch), 400); };
  $("#ccBr").oninput = e => later({brightness: +e.target.value});
  $("#ccVo").oninput = e => later({volume: +e.target.value});
  if ($("#ncClr")) $("#ncClr").onclick = () => { PHONE_STATE.notifs = []; localStorage.setItem(NOTIF_KEY, "[]"); drawCC(); };
  $$("[data-nid]", box).forEach(b => b.onclick = () => { const f = notifHandlers.get(+b.dataset.nid); closeCC(); if (f && !PHONE_STATE.locked) f(); });
  $("#ccClose").onclick = closeCC;
  box.onclick = e => { if (e.target === box) closeCC(); };
}
function closeCC() { const b = $("#cc"); if (b) b.className = ""; }
async function ccAction(id) {
  if (id === "air") setAirplane(!S.air);
  else if (id === "dnd") await saveSettings({dnd: !S.settings.dnd});
  else if (id === "saver") setSaver(!BAT.saver);
  else if (id === "chg") setCharging(!BAT.charging);
  else if (id === "torch") { PHONE_STATE.torch = !PHONE_STATE.torch; $("#screen").classList.toggle("torch", PHONE_STATE.torch); tone([1500], .03); }
  else if (id === "lock") { closeCC(); lockPhone(); return; }
  drawStatus(); drawCC();
}
function setAirplane(on) {
  S.air = on; localStorage.setItem(AIR_KEY, on ? "1" : "0");
  if (on) { if (S.ws) { S.ws.onclose = null; S.ws.close(); } if (MUS.st) musStop(); toast("Tryb samolotowy", "Brak połączeń, SMS-ów i internetu.", "✈️", "#ff9f0a"); }
  else { connectWs(); setTimeout(() => { refreshMe(); drawStatus(); }, 800); toast("Tryb samolotowy wyłączony", "Telefon łączy się z siecią Kraków RP…", "📶", "#34c759"); }
  drawStatus();
}

/* ---------- ekran blokady ---------- */
function lockPhone(sleep) {
  if (PHONE_STATE.dead || !S.me) return;
  PHONE_STATE.locked = true; PHONE_STATE.lockNotifs = 0;
  closeCC();
  let box = $("#lock"); if (!box) { box = document.createElement("div"); box.id = "lock"; $("#screen").appendChild(box); }
  box.className = "show"; drawLock();
  if (sleep) sleepScreen(true);
}
function drawLock() {
  const box = $("#lock"); if (!box || !PHONE_STATE.locked || box.querySelector(".lkpin")) return;
  const d = new Date(), recent = PHONE_STATE.notifs.slice(0, Math.min(4, PHONE_STATE.lockNotifs));
  box.innerHTML = `<div class="lk-top">🔒</div>
    <div class="lk-date">${d.toLocaleDateString("pl-PL", {weekday: "long", day: "numeric", month: "long"})}</div>
    <div class="lk-time">${d.toLocaleTimeString("pl-PL", {hour: "2-digit", minute: "2-digit"})}</div>
    <div class="lk-wx">${typeof wxShort === "function" ? wxShort() : ""}</div>
    <div class="lk-notifs">${recent.map(notifHtml).join("")}${PHONE_STATE.lockNotifs > 4 ? `<p class="hint" style="text-align:center">+${PHONE_STATE.lockNotifs - 4} więcej</p>` : ""}</div>
    <div class="lk-bottom"><button class="lk-q" id="lkTorch">🔦</button><div class="lk-hint">${BAT.charging ? `⚡ Ładowanie ${Math.round(BAT.level)}%<br>` : ""}Przesuń w górę lub kliknij, aby odblokować</div><button class="lk-q" id="lkCam">📷</button></div>`;
  $("#lkTorch").onclick = e => { e.stopPropagation(); ccAction("torch"); $("#lkTorch").classList.toggle("on", PHONE_STATE.torch); };
  $("#lkCam").onclick = e => { e.stopPropagation(); unlockStart(() => openApp("aparat")); };
  $("#lkTorch").classList.toggle("on", PHONE_STATE.torch);
  let y0 = null;
  box.onpointerdown = e => { y0 = e.clientY; };
  box.onpointerup = e => { if (y0 !== null && y0 - e.clientY > 40) { e.preventDefault(); unlockStart(); } y0 = null; };
  box.onclick = e => { if (!e.target.closest("button")) unlockStart(); };
}
setInterval(() => { if (PHONE_STATE.locked) drawLock(); }, 15000);
function unlockStart(after) {
  if (!S.settings.has_pin) return unlockDone(after);
  const box = $("#lock"); let pin = "";
  if (box.querySelector(".lkpin")) return;
  box.onpointerdown = box.onpointerup = box.onclick = null;
  const shownAt = Date.now();
  box.innerHTML = `<div class="lkpin"><div class="pin-t">Wprowadź kod PIN</div><div class="pin-dots" id="pinDots">${"<i></i>".repeat(4)}</div>
    <div class="pin-err" id="pinErr"></div>
    <div class="pin-pad">${[1, 2, 3, 4, 5, 6, 7, 8, 9, "", 0, "⌫"].map(k => k === "" ? "<span></span>" : `<button data-pk="${k}">${k}</button>`).join("")}</div>
    <button class="pin-cancel" id="pinCancel">Anuluj</button></div>`;
  const dots = () => $$("#pinDots i").forEach((d, i) => d.classList.toggle("on", i < pin.length));
  const check = async () => {
    try { await api("/api/pin", {body: {pin}}); unlockDone(after); }
    catch (e) { $("#pinErr").textContent = e.message; $("#pinDots").classList.add("shake"); if (navigator.vibrate) navigator.vibrate(200); setTimeout(() => { pin = ""; dots(); const d = $("#pinDots"); if (d) d.classList.remove("shake"); }, 450); }
  };
  $$("[data-pk]", box).forEach(b => b.onclick = e => {
    e.stopPropagation(); if (Date.now() - shownAt < 350) return; const k = b.dataset.pk;
    if (k === "⌫") pin = pin.slice(0, -1); else if (pin.length < 4) { pin += k; tone([900 + +k * 30], .03); }
    dots(); if (pin.length === 4) check();
  });
  $("#pinCancel").onclick = e => { e.stopPropagation(); box.innerHTML = ""; drawLock(); };
}
function unlockDone(after) {
  PHONE_STATE.locked = false; PHONE_STATE.lockNotifs = 0; PHONE_STATE.lastAct = Date.now();
  const box = $("#lock"); if (box) { box.onclick = box.onpointerdown = box.onpointerup = null; box.className = "out"; setTimeout(() => { box.className = ""; box.innerHTML = ""; }, 350); }
  tone([700, 1050], .04);
  if (after) after();
}
function sleepScreen(on) {
  PHONE_STATE.asleep = on;
  let s = $("#sleep"); if (!s) { s = document.createElement("div"); s.id = "sleep"; $("#screen").appendChild(s); s.onclick = () => sleepScreen(false); }
  s.className = on ? "show" : "";
}
// autoblokada po bezczynności
["pointerdown", "keydown", "wheel"].forEach(ev => document.addEventListener(ev, () => { PHONE_STATE.lastAct = Date.now(); }, true));
setInterval(() => {
  const m = S.settings.autolock;
  if (!S.me || PHONE_STATE.locked || PHONE_STATE.dead || !m) return;
  if (S.call || /^(golab|golebie|snake|saper|g2048)$/.test(S.app || "")) return;  // nie gasimy ekranu w trakcie rozmowy i gry
  if (Date.now() - PHONE_STATE.lastAct > m * 60000) lockPhone();
}, 5000);

/* ---------- przycisk boczny (zasilanie) ---------- */
function powerButton() {
  if (PHONE_STATE.dead || !S.me) return;
  if (PHONE_STATE.asleep) { sleepScreen(false); return; }
  if (!PHONE_STATE.locked) lockPhone(true); else sleepScreen(true);
}

/* ---------- poczta głosowa ---------- */
async function recordVoicemail(number) {
  const who = nameOf(number) || fmt(number);
  const live = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
  polSheet("📼 Poczta głosowa", `<p class="hint" style="margin-top:0"><b>${esc(who)}</b> nie odbiera. Zostaw wiadomość – usłyszy ją w zakładce Poczta.</p>
    ${live ? `<div class="vm-rec"><button class="vm-btn" id="vmRec">🎙️</button><div class="vm-time" id="vmTime">0:00 / 1:00</div><div class="hint" id="vmHint">Kliknij, aby nagrać</div></div>`
      : `<div class="card hint">Przeglądarka nie daje dostępu do mikrofonu na tej stronie (strona bez https).<br>Nagraj wiadomość dyktafonem w telefonie i wybierz plik:</div>
         <button class="btn sec" id="vmPick">🎙️ Wybierz nagranie</button><input type="file" id="vmFile" accept="audio/*" capture hidden>`}
    <audio id="vmPrev" controls hidden style="width:100%;margin-top:10px"></audio>
    <div class="err" id="vmErr"></div><button class="btn" id="vmSend" disabled>📤 Wyślij wiadomość</button>`, box => {
      let blob = null, secs = 0, rec = null, stream = null, timer = null;
      const ready = (b, s) => { blob = b; secs = Math.max(1, Math.round(s)); const a = $("#vmPrev", box); a.src = URL.createObjectURL(b); a.hidden = false; $("#vmSend", box).disabled = false; };
      if (live) $("#vmRec", box).onclick = async () => {
        if (rec) { rec.stop(); return; }
        try { stream = await navigator.mediaDevices.getUserMedia({audio: true}); } catch { $("#vmErr", box).textContent = "Brak dostępu do mikrofonu."; return; }
        const chunks = []; rec = new MediaRecorder(stream); const t0 = Date.now();
        rec.ondataavailable = e => chunks.push(e.data);
        rec.onstop = () => { clearInterval(timer); stream.getTracks().forEach(t => t.stop()); ready(new Blob(chunks, {type: rec.mimeType || "audio/webm"}), (Date.now() - t0) / 1000); rec = null; $("#vmRec", box).classList.remove("on"); $("#vmRec", box).textContent = "🎙️"; $("#vmHint", box).textContent = "Nagraj ponownie lub wyślij"; };
        rec.start(); $("#vmRec", box).classList.add("on"); $("#vmRec", box).textContent = "⏹"; $("#vmHint", box).textContent = "Nagrywanie… kliknij, aby zakończyć";
        timer = setInterval(() => { const s = Math.floor((Date.now() - t0) / 1000); $("#vmTime", box).textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")} / 1:00`; if (s >= 60) rec && rec.stop(); }, 250);
      };
      else {
        $("#vmPick", box).onclick = () => $("#vmFile", box).click();
        $("#vmFile", box).onchange = e => { const f = e.target.files[0]; if (!f) return; const a = new Audio(URL.createObjectURL(f)); a.onloadedmetadata = () => ready(f, isFinite(a.duration) ? a.duration : 5); a.onerror = () => ready(f, 5); };
      }
      $("#vmSend", box).onclick = async () => {
        if (!blob) return;
        const form = new FormData(); form.append("number", number); form.append("duration", String(secs)); form.append("audio", blob, "poczta.webm");
        $("#vmSend", box).disabled = true;
        try { await api("/api/poczta", {form}); box.remove(); toast("Poczta głosowa", `Wiadomość dla ${who} wysłana.`, "📼", "#34c759"); }
        catch (e) { $("#vmErr", box).textContent = e.message; $("#vmSend", box).disabled = false; }
      };
    });
}
async function voicemailTab(body) {
  let d;
  try { d = await api("/api/poczta"); } catch (e) { return fail(e); }
  const list = $("#vmList", body); if (!list) return;
  list.innerHTML = d.voicemail.map(v => `<div class="card vm-item ${v.listened ? "" : "new"}">
    <div class="vm-h"><div class="av">${esc(initials(nameOf(v.caller) || "📼"))}</div><div class="grow"><div class="t1">${esc(nameOf(v.caller) || fmt(v.caller))}</div>
      <div class="t2">${new Date(v.created_at * 1000).toLocaleString("pl-PL", {day: "numeric", month: "short", hour: "2-digit", minute: "2-digit"})} · ${v.duration} s${v.listened ? "" : " · <b style='color:#2f8cff'>nowa</b>"}</div></div>
      <button class="ibtn" data-vcall="${esc(v.caller)}">📞</button><button class="ibtn" data-vdel="${v.id}">🗑️</button></div>
    <audio controls preload="none" src="${BASE}/u/${esc(v.audio)}" data-vid="${v.id}"></audio></div>`).join("")
    || `<div class="empty"><b>📼</b>Brak wiadomości głosowych.<br>Gdy ktoś się do Ciebie nie dodzwoni, może zostawić nagranie.</div>`;
  $$("audio[data-vid]", list).forEach(a => a.onplay = () => { api(`/api/poczta/${a.dataset.vid}/odsluchana`, {body: {}}).catch(() => {}); a.closest(".vm-item").classList.remove("new"); refreshMe(); });
  $$("[data-vcall]", list).forEach(b => b.onclick = () => dial(b.dataset.vcall));
  $$("[data-vdel]", list).forEach(b => b.onclick = async () => { if (!confirm("Usunąć wiadomość?")) return; try { await api("/api/poczta/" + b.dataset.vdel, {method: "DELETE"}); voicemailTab(body); refreshMe(); } catch (e) { fail(e); } });
}

/* ---------- żart: „Chodzi panu pralka?” ---------- */
function prankSay(text, after) {
  const sub = $("#prankSub"); if (sub) sub.textContent = "„" + text + "”";
  try {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "pl-PL"; u.rate = .95; u.pitch = .8; u.volume = Math.max(.2, (S.settings.volume ?? 70) / 100);
    const v = speechSynthesis.getVoices().find(x => /^pl/i.test(x.lang)); if (v) u.voice = v;
    let done = false; const next = () => { if (!done) { done = true; after && after(); } };
    u.onend = next; setTimeout(next, 600 + text.length * 95);
    speechSynthesis.speak(u);
  } catch { setTimeout(() => after && after(), 2500); }
}
function prankCall(e) {
  if (S.call || PHONE_STATE.dead || S.air) return;
  const box = $("#call"), num = e.number || "+48 " + String(Math.floor(500000000 + Math.random() * 299999999)).replace(/(\d{3})(\d{3})(\d{3})/, "$1 $2 $3");
  if (PHONE_STATE.asleep) sleepScreen(false);
  S.prank = true;
  box.className = "show ringing";
  box.innerHTML = `<div class="bigav">❓</div><div class="who">Nieznany numer</div><div class="num">${esc(num)}</div><div class="st">Połączenie przychodzące…</div>
    <div class="btns"><div><button class="cb no" id="pkNo">📵</button><div class="cbl">Odrzuć</div></div><div><button class="cb ok" id="pkOk">📞</button><div class="cbl">Odbierz</div></div></div>`;
  clearInterval(ringLoop); sfx.ring(); ringLoop = setInterval(sfx.ring, 1600);
  if (navigator.vibrate) navigator.vibrate([500, 300, 500, 300, 500]);
  const end = (txt = "Rozmowa zakończona") => {
    clearInterval(ringLoop); ringLoop = null; clearInterval(S.prankT); try { speechSynthesis.cancel(); } catch {}
    const st = $(".st", box); if (st) st.textContent = txt;
    const b = $(".btns", box); if (b) b.style.visibility = "hidden";
    $("#island").classList.remove("live");
    setTimeout(() => { if (S.prank) { box.className = ""; box.innerHTML = ""; S.prank = false; } }, 1600);
  };
  const timeout = setTimeout(() => { if (box.classList.contains("ringing")) { end("Nieodebrane"); pushNotif("Nieodebrane połączenie", "Nieznany numer " + num, "📞", "#ff3b30"); } }, 25000);
  $("#pkNo").onclick = () => { clearTimeout(timeout); end("Odrzucono"); };
  $("#pkOk").onclick = () => {
    try { const u = new SpeechSynthesisUtterance(" "); u.volume = 0; speechSynthesis.speak(u); } catch {}
    clearTimeout(timeout); clearInterval(ringLoop); ringLoop = null;
    box.className = "show";
    $(".bigav", box).textContent = "🧺";
    $(".btns", box).innerHTML = `<div><button class="cb no" id="pkEnd">📵</button><div class="cbl">Rozłącz</div></div>`;
    box.insertAdjacentHTML("beforeend", `<div class="prank-sub" id="prankSub">…</div>`);
    box.insertBefore($("#prankSub"), $(".btns", box));
    $("#pkEnd").onclick = () => end();
    const t0 = Date.now(), isl = $("#island"); isl.classList.add("live");
    S.prankT = setInterval(() => { const s = Math.floor((Date.now() - t0) / 1000), v = `00:${String(s).padStart(2, "0")}`; const st = $(".st", box); if (st) st.textContent = v; $("#islandPill").textContent = "● " + v; }, 500);
    setTimeout(() => prankSay("Dzień dobry. Chodzi panu pralka?", () =>
      setTimeout(() => prankSay("Jak tak, to niech pan ją łapie, bo panu spierdoli!", () => setTimeout(() => end(), 1200)), 2600)), 900);
  };
}
try { speechSynthesis.getVoices(); } catch {}
/* ---------- KrakBet: bukmacherka (te same mecze co !mecze na Discordzie) ---------- */
let betTab = "mecze";
const PICK_NAME = {"1": "1", X: "X", "2": "2"};
const odd2 = o => (o / 100).toFixed(2);
async function appKrakbet(tab) {
  if (tab) betTab = tab;
  const body = appShell("KrakBet", {cls: "kb", titleHtml: `<span class="kb-logo">⚽ Krak<b>Bet</b></span>`, action: `<div class="kb-cash" id="kbCash">…</div>`});
  body.innerHTML = `<div class="tabs kb-tabs">${[["mecze", "⚽ Mecze"], ["kupony", "🎟️ Kupony"], ["ranking", "🏆 Ranking"]].map(([k, n]) =>
    `<button class="${betTab === k ? "on" : ""}" data-kt="${k}">${n}</button>`).join("")}</div><div id="kbBody"><div class="empty"><div class="spin"></div></div></div>`;
  $$("[data-kt]", body).forEach(b => b.onclick = () => appKrakbet(b.dataset.kt));
  const app = "krakbet";
  let d;
  try { d = await api("/api/zaklady"); } catch (e) { $("#kbBody").innerHTML = `<div class="empty"><b>⚠️</b>${esc(e.message)}</div>`; return; }
  if (S.app !== app) return;
  S.bet = d;
  $("#kbCash").textContent = "💵 " + zl(d.cash);
  const box = $("#kbBody");
  if (betTab === "mecze") {
    const open = d.matches.filter(m => m.status === "open"), live = d.matches.filter(m => m.status !== "open");
    box.innerHTML = (open.length ? `<div class="lbl">Do obstawienia</div>` + open.map(kbMatch).join("") : "")
      + (live.length ? `<div class="lbl">Trwają / zamknięte</div>` + live.map(kbMatch).join("") : "")
      + (d.done.length ? `<div class="lbl">Ostatnie wyniki</div><div class="card kb-res">${d.done.map(m => `<div><span>${esc(m.team_a)}</span><b>${m.score_a ?? "-"} : ${m.score_b ?? "-"}</b><span>${esc(m.team_b)}</span></div>`).join("")}</div>` : "")
      || `<div class="empty"><b>⚽</b>Na razie nie ma meczów.<br>Bukmacher doda je na Discordzie (!dodajmecz) albo włączy automatyczne mecze.</div>`;
    $$("[data-pick]", box).forEach(b => b.onclick = () => kbSlip(d.matches.find(m => m.id === +b.dataset.mid), b.dataset.pick));
    $$("[data-watch]", box).forEach(b => b.onclick = () => kbWatch(+b.dataset.watch));
  } else if (betTab === "kupony") {
    const st = d.stats;
    box.innerHTML = `<div class="kb-stats"><div><b>${st.won}</b><span>trafione</span></div><div><b>${st.lost}</b><span>nietrafione</span></div>
      <div><b class="${st.profit >= 0 ? "kb-up" : "kb-down"}">${st.profit >= 0 ? "+" : ""}${zl(st.profit)}</b><span>bilans</span></div></div>`
      + (d.bets.map(b => {
        const tail = b.status === "won" ? `<b class="kb-up">+${zl(b.payout)}</b>` : b.status === "lost" ? `<b class="kb-down">−${zl(b.amount)}</b>`
          : b.status === "refunded" ? `<b>zwrot</b>` : `<b>do wygrania ${zl(Math.floor(b.amount * b.odd / 100))}</b>`;
        return `<div class="card kb-bet ${b.status}"><div class="kb-bh"><span>${{pending: "⏳ W grze", won: "✅ Wygrany", lost: "❌ Przegrany", refunded: "↩️ Zwrot"}[b.status]}</span><i>${b.code}</i></div>
          <div class="kb-bt">${esc(b.team_a)} – ${esc(b.team_b)}${b.score_a !== null ? ` <b>${b.score_a}:${b.score_b}</b>` : ""}</div>
          <div class="kb-bd">Typ <b>${b.pick}</b> (${esc(b.pick_label)}) · kurs <b>${odd2(b.odd)}</b> · stawka <b>${zl(b.amount)}</b></div><div class="kb-bw">${tail}</div></div>`;
      }).join("") || `<div class="empty"><b>🎟️</b>Nie masz jeszcze kuponów.<br>Wejdź w „Mecze” i kliknij kurs.</div>`);
  } else {
    box.innerHTML = d.top.length ? `<div class="card">${d.top.map((r, i) => `<div class="kb-top ${r.me ? "me" : ""}"><span class="kb-pl">${["🥇", "🥈", "🥉"][i] || "#" + (i + 1)}</span>
      <div class="grow"><b>${esc(r.name)}</b><small>trafione ${r.won}/${r.total}</small></div><b class="${r.profit >= 0 ? "kb-up" : "kb-down"}">${r.profit >= 0 ? "+" : ""}${zl(r.profit)}</b></div>`).join("")}</div>`
      : `<div class="empty"><b>🏆</b>Nikt jeszcze nie rozliczył kuponu.</div>`;
  }
}
function kbMatch(m) {
  const pct = p => m.pool_total ? Math.round(m.pool[p] / m.pool_total * 100) : 0;
  const head = m.status === "open" ? `🕒 ${esc(m.when)}` : m.live ? `<span class="kb-live">● NA ŻYWO${m.minute ? " " + m.minute + "'" : ""}</span>` : "🔒 Zakłady zamknięte";
  const btn = (p, label) => {
    const odd = m["odd_" + (p === "X" ? "x" : p)];
    if (!odd) return "";
    const mine = m.mine && m.mine.pick === p;
    return `<button class="kb-odd ${mine ? "mine" : ""}" ${m.status === "open" && !m.mine ? `data-pick="${p}" data-mid="${m.id}"` : "disabled"}>
      <small>${label}</small><b>${odd2(odd)}</b>${m.pool_total ? `<i>${pct(p)}%</i>` : ""}</button>`;
  };
  return `<div class="card kb-m"><div class="kb-mh"><span>${esc(m.league || "Mecz")} · #${m.id}</span><span>${head}</span></div>
    <div class="kb-teams"><b>${esc(m.team_a)}</b><span>vs</span><b>${esc(m.team_b)}</b></div>
    <div class="kb-odds">${btn("1", "1")}${btn("X", "X")}${btn("2", "2")}</div>
    ${m.auto && m.kickoff && m.status !== "done" ? `<button class="kb-watch ${m.live ? "on" : ""}" data-watch="${m.id}">${m.live ? "📺 OGLĄDAJ NA ŻYWO" : "📺 Transmisja " + esc(m.when)}</button>` : ""}
    <div class="kb-mf">${m.mine ? `🎟️ Twój kupon: <b>${m.mine.pick}</b> · ${zl(m.mine.amount)} → ${zl(Math.floor(m.mine.amount * m.mine.odd / 100))}` : `${m.count} kuponów · pula ${zl(m.pool_total)}`}</div></div>`;
}
/* ---------- KrakBet TV: mecz 2D na żywo ---------- */
// Przebieg meczu (gole, okazje, kartki) przychodzi z serwera – wszyscy widzą to samo.
// Bieganie i podania między zdarzeniami to animacja w telefonie.
const TVF = [[4, 34], [19, 10], [17, 26], [17, 42], [19, 58], [36, 12], [34, 28], [34, 40], [36, 56], [48, 25], [48, 43]];
const TV_SKIN = ["#f1c7a3", "#e0ac83", "#c68a62", "#8d5a3b", "#5c3a24", "#f6d5b8"];
const TV_HAIR = ["#2b1d14", "#4a3020", "#d9b26a", "#111", "#7a4a26", "#a33"];
let TV = null;
function tvStop() { if (TV) { cancelAnimationFrame(TV.raf); clearInterval(TV.poll); TV = null; } }
async function kbWatch(id) {
  tvStop();
  const body = appShell("KrakBet TV", {cls: "kb kbtv", titleHtml: `<span class="kb-logo">📺 Krak<b>Bet</b> TV</span>`, onBack: () => { tvStop(); appKrakbet("mecze"); }});
  S.cleanup = tvStop;
  body.innerHTML = `<div class="empty"><div class="spin"></div></div>`;
  let d;
  try { d = (await api(`/api/zaklady/${id}/live`)).live; } catch (e) { body.innerHTML = `<div class="empty"><b>⚠️</b>${esc(e.message)}</div>`; return; }
  if (S.app !== "krakbet") return;
  const [A, B] = d.teams;
  if (!d.available) {
    body.innerHTML = `<div class="empty"><b>📺</b>Ten mecz dodał bukmacher – nie ma transmisji.<br>Wynik wpisze ręcznie.</div>`;
    return;
  }
  body.innerHTML = `<div class="tv">
      <div class="tv-sb"><div class="tv-tm"><i style="background:${A.shirt}"></i><b>${esc(A.name)}</b></div>
        <div class="tv-mid"><b id="tvScore">0 : 0</b><span id="tvClock">--:--</span></div>
        <div class="tv-tm r"><b>${esc(B.name)}</b><i style="background:${B.shirt}"></i></div></div>
      <div class="tv-wrap"><canvas id="tvC"></canvas><div class="tv-ov" id="tvOv"></div><div class="tv-live" id="tvLive"></div></div>
      <div class="tv-stats" id="tvSt"></div>
      <div class="lbl">📣 Relacja na żywo</div><div class="card tv-feed" id="tvFeed"></div></div>`;
  TV = tvCreate(d);
  const known = new Set();
  const key = e => `${e.t}:${e.kind}:${e.side || ""}:${e.player || ""}`;
  for (const e of d.events) { known.add(key(e)); tvApplyInstant(e); }
  if (d.phase === "end") tvMsg("KONIEC MECZU", `${A.name} ${TV.score[0]} : ${TV.score[1]} ${B.name}`, 0);
  else if (d.phase === "live" && TV.score.join() !== "0,0") tvKickoff(TV.lastGoal === "a" ? "b" : "a");
  tvFeedRender(); tvStatsRender();
  TV.poll = setInterval(async () => {
    if (!TV || !$("#tvC")) return tvStop();
    try {
      const n = (await api(`/api/zaklady/${id}/live`)).live;
      if (!TV) return;
      TV.off = n.now - Date.now() / 1000; TV.phase = n.phase;
      const fresh = n.events.filter(e => !known.has(key(e)));
      fresh.forEach(e => known.add(key(e)));
      // po powrocie do karty (zaległe zdarzenia) animujemy tylko ostatnie, resztę dopisujemy od razu
      fresh.slice(0, Math.max(0, fresh.length - 2)).forEach(tvApplyInstant);
      fresh.slice(-2).forEach(e => TV.queue.push(e));
      tvFeedRender(); tvStatsRender();
    } catch {}
  }, 2500);
  const loop = ts => {
    if (!TV || !$("#tvC")) return tvStop();
    const dt = Math.min(.05, (ts - (TV.last || ts)) / 1000); TV.last = ts;
    tvUpdate(dt); tvDraw();
    TV.raf = requestAnimationFrame(loop);
  };
  TV.raf = requestAnimationFrame(loop);
}
function tvCreate(d) {
  const st = {d, off: d.now - Date.now() / 1000, phase: d.phase, score: [0, 0], played: [], queue: [], scene: null,
    players: [], ball: {x: 52.5, y: 34, z: 0, fly: null}, owner: null, pos: "a", hold: 1, possT: {a: 40, b: 40}, freeze: 0};
  for (const side of ["a", "b"]) {
    const team = d.teams[side === "a" ? 0 : 1];
    TVF.forEach(([x, y], i) => {
      const hx = side === "a" ? x : 105 - x, hy = side === "a" ? y : 68 - y;
      const h = (team.squad[i].number * 7 + i * 13 + (side === "a" ? 3 : 11));
      st.players.push({side, i, gk: i === 0, hx, hy, x: hx, y: hy, run: Math.random() * 6, off: false,
        name: team.squad[i].name, num: team.squad[i].number, skin: TV_SKIN[h % TV_SKIN.length], hair: TV_HAIR[(h >> 2) % TV_HAIR.length],
        shirt: i === 0 ? (side === "a" ? "#ffb300" : "#22c55e") : team.shirt, shorts: i === 0 ? "#222" : team.shorts, numc: team.num});
    });
  }
  st.owner = st.players.find(p => p.side === "a" && p.i === 10);
  return st;
}
const tvDir = side => side === "a" ? 1 : -1;
const tvTeam = side => TV.players.filter(p => p.side === side && !p.off);
function tvNearest(list, x, y) { let b = null, bd = 1e9; for (const p of list) { const q = (p.x - x) ** 2 + (p.y - y) ** 2; if (q < bd) { bd = q; b = p; } } return b; }
function tvKickoff(side) {
  for (const p of TV.players) {
    const own = p.side === "a" ? Math.min(p.hx, 50) : Math.max(p.hx, 55);
    p.x = own; p.y = p.hy;
  }
  const taker = tvTeam(side).find(p => p.i === 9) || tvTeam(side)[1];
  taker.x = 52.5 - tvDir(side) * .8; taker.y = 34;
  TV.ball = {x: 52.5, y: 34, z: 0, fly: null}; TV.owner = taker; TV.pos = side; TV.hold = 1.2;
}
function tvApplyInstant(e) {
  if (e.kind === "goal") { TV.score[e.side === "a" ? 0 : 1]++; TV.lastGoal = e.side; }
  if (e.kind === "red") { const p = TV.players.find(q => q.side === e.side && q.name === e.player); if (p) p.off = true; }
  TV.played.push(e);
}
function tvPass(from, to, speed = 24, z = 0) {
  const b = TV.ball, dist = Math.hypot(to.x - b.x, to.y - b.y);
  b.fly = {sx: b.x, sy: b.y, tx: to.x, ty: to.y, t: 0, dur: Math.max(.25, dist / speed), h: z, to: to.p || null, then: to.then || null};
  TV.owner = null;
}
function tvMsg(big, small, ms = 2600, cls = "") {
  const o = $("#tvOv"); if (!o) return;
  o.className = "tv-ov show " + cls; o.innerHTML = `<b>${big}</b>${small ? `<span>${esc(small)}</span>` : ""}`;
  clearTimeout(o._t); if (ms) o._t = setTimeout(() => o.className = "tv-ov", ms);
}
function tvStartScene(e) {
  const dir = tvDir(e.side || "a"), team = e.side ? tvTeam(e.side) : [];
  const scorer = team.find(p => p.name === e.player) || team[team.length - 1];
  const sc = TV.scene = {e, t: 0, stage: "build", scorer};
  if (e.kind === "start") { tvKickoff("a"); whistle(); tvMsg("START!", "Sędzia rozpoczyna mecz", 1800); TV.played.push(e); tvFeedRender(); TV.scene = null; return; }
  if (e.kind === "half") { whistle(); tvMsg("PRZERWA", "Koniec pierwszej połowy", 2600); TV.played.push(e); tvFeedRender(); sc.stage = "pause"; sc.after = () => tvKickoff("b"); sc.wait = 2.6; return; }
  if (e.kind === "end") { whistle(); setTimeout(whistle, 350); setTimeout(whistle, 700); TV.played.push(e); tvFeedRender();
    const [A, B] = TV.d.teams; tvMsg("KONIEC MECZU", `${A.name} ${TV.score[0]} : ${TV.score[1]} ${B.name}`, 0); TV.freeze = 1e9; TV.scene = null; return; }
  if (e.kind === "yellow" || e.kind === "red") {
    TV.played.push(e); tvFeedRender(); tvStatsRender(); whistle();
    tvMsg(e.kind === "red" ? "🟥 CZERWONA KARTKA" : "🟨 ŻÓŁTA KARTKA", `${e.player} (${TV.d.teams[e.side === "a" ? 0 : 1].name})`, 2200, e.kind);
    sc.stage = "pause"; sc.wait = 2.2;
    sc.after = () => { if (e.kind === "red") { const p = TV.players.find(q => q.side === e.side && q.name === e.player); if (p) { p.off = true; if (TV.owner === p) TV.owner = null; } } };
    return;
  }
  if (e.kind === "corner") {
    const cy = Math.random() < .5 ? .6 : 67.4, cx = dir > 0 ? 104.4 : .6;
    const taker = tvNearest(team.filter(p => !p.gk), cx, cy);
    TV.owner = null; TV.ball = {x: cx, y: cy, z: 0, fly: null}; taker.x = cx + (dir > 0 ? .8 : -.8); taker.y = cy;
    TV.played.push(e); tvFeedRender(); tvStatsRender(); tvMsg("🚩 RZUT ROŻNY", TV.d.teams[e.side === "a" ? 0 : 1].name, 1600);
    sc.stage = "corner"; sc.taker = taker; sc.wait = 1.4; return;
  }
  // akcja zakończona strzałem: gol / obok / obrona / słupek
  if (e.how === "karny") {
    const spot = {x: dir > 0 ? 94 : 11, y: 34};
    TV.owner = scorer; scorer.x = spot.x - dir * 1.2; scorer.y = 34; TV.ball = {x: spot.x, y: 34, z: 0, fly: null}; TV.pos = e.side;
    tvMsg("RZUT KARNY!", e.player, 1800); sc.stage = "aim"; sc.wait = 2; return;
  }
  TV.pos = e.side;
  const carrier = TV.owner && TV.owner.side === e.side ? TV.owner : tvNearest(team.filter(p => !p.gk), TV.ball.x, TV.ball.y);
  if (carrier !== scorer) { TV.ball.x = carrier.x + dir * .7; TV.ball.y = carrier.y; sc.spot = {x: (dir > 0 ? 87 : 18) + (Math.random() * 6 - 3), y: 34 + (Math.random() * 18 - 9)};
    tvPass(carrier, {x: sc.spot.x, y: sc.spot.y, p: scorer}, 26, 1.2); }
  else TV.owner = scorer;
  sc.stage = "run"; sc.wait = 4;
}
function tvShoot(sc) {
  const e = sc.e, dir = tvDir(e.side), gx = dir > 0 ? 105 : 0;
  const keeper = TV.players.find(p => p.side !== e.side && p.gk);
  let target;
  if (e.kind === "goal") target = {x: gx + dir * 1.6, y: 34 + (Math.random() < .5 ? -1 : 1) * (1.2 + Math.random() * 2.2)};
  else if (e.kind === "save") target = {x: keeper.x, y: keeper.y + (Math.random() * 2 - 1)};
  else if (e.kind === "post") target = {x: gx, y: Math.random() < .5 ? 30.34 : 37.66};
  else target = {x: gx + dir * 2.5, y: Math.random() < .5 ? 27 - Math.random() * 3 : 41 + Math.random() * 3};
  sc.stage = "shot"; sc.keeper = keeper; sc.target = target;
  tvPass(TV.owner || sc.scorer, {x: target.x, y: target.y}, 34, e.kind === "miss" ? 2.2 : 1);
  sfx && tone([180, 120], .06, "square");
}
function tvSceneUpdate(dt) {
  const sc = TV.scene, e = sc.e; sc.t += dt;
  if (sc.stage === "pause") { if ((sc.wait -= dt) <= 0) { sc.after && sc.after(); TV.scene = null; } return; }
  if (sc.stage === "corner") { if ((sc.wait -= dt) <= 0) { const dir = tvDir(e.side); tvPass(sc.taker, {x: dir > 0 ? 95 : 10, y: 34 + (Math.random() * 10 - 5)}, 22, 3); sc.stage = "pause"; sc.wait = 1.2; sc.after = null; } return; }
  if (sc.stage === "aim") { if ((sc.wait -= dt) <= 0) { TV.owner = sc.scorer; tvShoot(sc); } return; }
  if (sc.stage === "run") {
    sc.wait -= dt;
    if (TV.owner === sc.scorer) { sc.aim = (sc.aim || .35) - dt; if (sc.aim <= 0) tvShoot(sc); }
    else if (!TV.ball.fly && sc.wait <= 0) { TV.owner = sc.scorer; TV.ball.x = sc.scorer.x; TV.ball.y = sc.scorer.y; tvShoot(sc); }
    return;
  }
  if (sc.stage === "shot" && !TV.ball.fly) {
    const team = TV.d.teams[e.side === "a" ? 0 : 1];
    TV.played.push(e);
    if (e.kind === "goal") {
      TV.score[e.side === "a" ? 0 : 1]++; TV.lastGoal = e.side;
      $("#tvScore").textContent = `${TV.score[0]} : ${TV.score[1]}`; $("#tvScore").classList.add("pop"); setTimeout(() => $("#tvScore") && $("#tvScore").classList.remove("pop"), 1200);
      tvMsg("GOOOL! ⚽", `${e.player} · ${team.name}${e.how === "karny" ? " (karny)" : ""}`, 3400, "goal");
      tone([523, 659, 784, 1046, 1318], .13); if (navigator.vibrate) navigator.vibrate([80, 60, 160]);
      sc.stage = "celebrate"; sc.wait = 3.6;
    } else {
      const txt = {save: ["🧤 OBRONA!", "Bramkarz zatrzymuje strzał"], post: ["🥅 SŁUPEK!", e.player], miss: ["😱 OBOK!", `Pudło – ${e.player}`]}[e.kind];
      tvMsg(txt[0], txt[1], 1800);
      if (e.kind === "save") { TV.owner = sc.keeper; TV.pos = sc.keeper.side; TV.hold = 1.4; }
      if (e.kind === "post") { const dir = tvDir(e.side); TV.ball.x -= dir * 1; tvPass(null, {x: TV.ball.x - dir * 9, y: 34 + (Math.random() * 16 - 8)}, 16, .5); }
      if (e.kind === "miss") { const k = TV.players.find(p => p.side !== e.side && p.gk); TV.ball = {x: k.hx + tvDir(k.side) * 2, y: 34, z: 0, fly: null}; k.x = TV.ball.x - tvDir(k.side) * .7; k.y = 34; TV.owner = k; TV.pos = k.side; TV.hold = 1.6; }
      sc.stage = "pause"; sc.wait = 1; sc.after = null;
    }
    tvFeedRender(); tvStatsRender();
    return;
  }
  if (sc.stage === "celebrate") {
    for (const p of tvTeam(e.side)) if (!p.gk) { p.tx = sc.scorer.x + Math.cos(p.i) * 2.2; p.ty = sc.scorer.y + Math.sin(p.i) * 2.2; }
    sc.scorer.tx = e.side === "a" ? 101 : 4; sc.scorer.ty = sc.scorer.y < 34 ? 6 : 62;
    if ((sc.wait -= dt) <= 0) { tvKickoff(e.side === "a" ? "b" : "a"); TV.scene = null; }
  }
}
function tvUpdate(dt) {
  if (!TV) return;
  const nowS = Date.now() / 1000 + TV.off, el = nowS - TV.d.kickoff;
  // zegar
  const clk = $("#tvClock"), live = $("#tvLive");
  if (clk) {
    if (el < 0) { const r = Math.ceil(-el); clk.textContent = `start za ${Math.floor(r / 60)}:${String(r % 60).padStart(2, "0")}`; live.textContent = "PRZED MECZEM"; live.className = "tv-live pre"; }
    else if (TV.phase === "end" || el >= TV.d.length) { clk.textContent = "90:00"; live.textContent = "KONIEC"; live.className = "tv-live end"; }
    else { const ms = Math.floor(el / TV.d.length * 5400); clk.textContent = `${String(Math.floor(ms / 60)).padStart(2, "0")}:${String(ms % 60).padStart(2, "0")}`; live.textContent = "● NA ŻYWO"; live.className = "tv-live"; }
  }
  if (!TV.scene && TV.queue.length && TV.freeze < 1e8) tvStartScene(TV.queue.shift());
  if (TV.scene) tvSceneUpdate(dt);
  if (!TV) return;
  const idle = el < 0 || TV.freeze > 1e8;
  const b = TV.ball;
  // lot piłki
  if (b.fly) {
    const f = b.fly; f.t += dt / f.dur;
    const k = Math.min(1, f.t);
    b.x = f.sx + (f.tx - f.sx) * k; b.y = f.sy + (f.ty - f.sy) * k; b.z = Math.sin(Math.PI * k) * f.h;
    if (k >= 1) { b.fly = null; b.z = 0; if (f.to && !f.to.off) { TV.owner = f.to; TV.pos = f.to.side; TV.hold = .5 + Math.random(); } }
  }
  if (!idle) TV.possT[TV.pos] += dt;
  const sc = TV.scene, scening = !!sc;
  const owner = TV.owner;
  // zawodnik z piłką prowadzi ją w stronę bramki rywala
  if (owner && !b.fly && !idle) {
    const dir = tvDir(owner.side);
    if (!scening) {
      owner.tx = owner.x + dir * 4; owner.ty = owner.y + Math.sin(TV.last / 700 + owner.i) * 2;
      if ((dir > 0 && owner.x > 84) || (dir < 0 && owner.x < 21)) TV.hold = Math.min(TV.hold, .1);
      TV.hold -= dt;
      if (TV.hold <= 0) {
        const mates = tvTeam(owner.side).filter(p => p !== owner && !p.gk);
        let pick = mates[0], best = -1e9;
        for (const m of mates) {
          let w = Math.random() * 14 + Math.max(-8, Math.min(12, dir * (m.x - owner.x))) - Math.hypot(m.x - owner.x, m.y - owner.y) * .15;
          if ((dir > 0 && m.x > 86) || (dir < 0 && m.x < 19)) w -= 20;
          if (w > best) { best = w; pick = m; }
        }
        const opp = tvTeam(owner.side === "a" ? "b" : "a").filter(p => !p.gk);
        const lead = {x: pick.x + dir * 2, y: pick.y};
        if (Math.random() < .17) { const thief = tvNearest(opp, (lead.x + owner.x) / 2, (lead.y + owner.y) / 2); tvPass(owner, {x: thief.x, y: thief.y, p: thief}, 22); }
        else tvPass(owner, {x: lead.x, y: lead.y, p: pick}, 22, Math.hypot(lead.x - owner.x, lead.y - owner.y) > 25 ? 3 : 0);
      }
    } else if (sc.stage === "run" && owner === sc.scorer) { owner.tx = owner.x + dir * 3; owner.ty = owner.y + (34 - owner.y) * .2; }
    else if (owner.gk) { owner.tx = owner.x; owner.ty = owner.y; TV.hold -= dt; if (TV.hold <= 0 && !scening) { const m = tvTeam(owner.side).filter(p => !p.gk && p.i >= 5); const t = m[Math.floor(Math.random() * m.length)]; tvPass(owner, {x: t.x, y: t.y, p: t}, 28, 6); } }
    if (TV.owner === owner) { b.x = owner.x + dir * .75; b.y = owner.y + .2; }
  }
  // luźna piłka: najbliżsi biegną, pierwszy ją przejmuje
  if (!TV.owner && !b.fly && !idle && !(sc && ["shot", "celebrate", "corner"].includes(sc.stage))) {
    const p = tvNearest(TV.players.filter(q => !q.off), b.x, b.y);
    if (Math.hypot(p.x - b.x, p.y - b.y) < 1.3) { TV.owner = p; TV.pos = p.side; TV.hold = .6 + Math.random(); }
  }
  // odbiór piłki przy pressingu
  if (TV.owner && !scening && !idle && !TV.owner.gk) {
    const opp = tvNearest(tvTeam(TV.owner.side === "a" ? "b" : "a"), TV.owner.x, TV.owner.y);
    if (opp && Math.hypot(opp.x - TV.owner.x, opp.y - TV.owner.y) < 1.4 && Math.random() < dt * .8) { TV.owner = opp; TV.pos = opp.side; TV.hold = .5 + Math.random() * .6; }
  }
  // ruch wszystkich zawodników
  const chasers = new Set();
  if (!idle && (!TV.owner || TV.owner.side !== "a")) { const c = tvNearest(tvTeam("a").filter(p => !p.gk), b.x, b.y); c && chasers.add(c); }
  if (!idle && (!TV.owner || TV.owner.side !== "b")) { const c = tvNearest(tvTeam("b").filter(p => !p.gk), b.x, b.y); c && chasers.add(c); }
  for (const p of TV.players) {
    if (p.off) { p.tx = p.x; p.ty = -6; }
    else if (sc && sc.stage === "celebrate" && p.tx !== undefined && p.side === sc.e.side && !p.gk) { /* cel ustawiony w scenie */ }
    else if (p === TV.owner) { if (p.tx === undefined) { p.tx = p.x; p.ty = p.y; } }
    else if (sc && sc.stage === "run" && p === sc.scorer && sc.spot) { p.tx = sc.spot.x; p.ty = sc.spot.y; }
    else if (sc && sc.stage === "shot" && p === sc.keeper) { p.tx = sc.target.x - tvDir(p.side) * -.5; p.ty = Math.max(30.5, Math.min(37.5, sc.target.y)); }
    else if (idle) { p.tx = p.x + Math.sin(TV.last / 900 + p.i) * .02; p.ty = p.y; }
    else if (chasers.has(p)) { p.tx = b.fly ? b.fly.tx : b.x; p.ty = b.fly ? b.fly.ty : b.y; }
    else if (p.gk) { p.tx = p.hx + tvDir(p.side) * Math.max(0, Math.min(4, (tvDir(p.side) > 0 ? 40 - b.x : b.x - 65) / 8)); p.ty = 34 + Math.max(-3.5, Math.min(3.5, (b.y - 34) * .2)); }
    else {
      const has = TV.pos === p.side, dir = tvDir(p.side);
      p.tx = p.hx + (b.x - 52.5) * .55 + (has ? dir * 7 : -dir * 3);
      p.ty = p.hy + (b.y - 34) * .28 + Math.sin(TV.last / 1300 + p.i * 2) * 1.5;
      p.tx = Math.max(2, Math.min(103, p.tx)); p.ty = Math.max(2, Math.min(66, p.ty));
    }
    const sp = (p === TV.owner ? 6.5 : chasers.has(p) ? 8.5 : sc && sc.stage === "celebrate" ? 9 : 6.8) * (idle ? 0 : 1);
    const dx = p.tx - p.x, dy = p.ty - p.y, dist = Math.hypot(dx, dy);
    if (dist > .05) { const m = Math.min(dist, sp * dt); p.x += dx / dist * m; p.y += dy / dist * m; p.run += m * 1.6; p.face = dx >= 0 ? 1 : -1; }
    if (p === TV.owner) p.tx = undefined;
  }
  if (sc && sc.stage === "celebrate") for (const p of TV.players) if (p.side === sc.e.side) p.tx = undefined;
}
function tvDraw() {
  const cv = $("#tvC"); if (!cv) return;
  const W = 113, H = 76, cw = cv.clientWidth, ch = Math.round(cw * H / W), dpr = window.devicePixelRatio || 1;
  if (cv.width !== Math.round(cw * dpr)) { cv.width = Math.round(cw * dpr); cv.height = Math.round(ch * dpr); cv.style.height = ch + "px"; }
  // kamera jak w telewizji: przybliżenie i jazda za piłką
  const Z = 1.7, vw = W / Z, vh = H / Z, b0 = TV.ball;
  TV.cam = TV.cam || {x: b0.x + 4, y: b0.y + 4};
  const tx = Math.max(vw / 2, Math.min(W - vw / 2, (b0.fly ? (b0.x + b0.fly.tx) / 2 : b0.x) + 4));
  const ty = Math.max(vh / 2, Math.min(H - vh / 2, b0.y + 4));
  TV.cam.x += (tx - TV.cam.x) * .06; TV.cam.y += (ty - TV.cam.y) * .06;
  const c = cv.getContext("2d"), k = cv.width / vw, ox = TV.cam.x - vw / 2, oy = TV.cam.y - vh / 2;
  const X = x => (x + 4 - ox) * k, Y = y => (y + 4 - oy) * k;
  // murawa w pasy
  c.fillStyle = "#256f31"; c.fillRect(0, 0, cv.width, cv.height);
  for (let i = 0; i < 12; i++) { c.fillStyle = i % 2 ? "#2f8a3c" : "#2a7f37"; c.fillRect(X(i * 105 / 12), Y(0), 105 / 12 * k + 1, 68 * k); }
  c.strokeStyle = "rgba(255,255,255,.85)"; c.lineWidth = Math.max(1, k * .18);
  c.strokeRect(X(0), Y(0), 105 * k, 68 * k);
  c.beginPath(); c.moveTo(X(52.5), Y(0)); c.lineTo(X(52.5), Y(68)); c.stroke();
  c.beginPath(); c.arc(X(52.5), Y(34), 9.15 * k, 0, 7); c.stroke();
  for (const [gx, d] of [[0, 1], [105, -1]]) {
    c.strokeRect(X(gx === 0 ? 0 : 105 - 16.5), Y(13.85), 16.5 * k, 40.3 * k);
    c.strokeRect(X(gx === 0 ? 0 : 105 - 5.5), Y(24.85), 5.5 * k, 18.3 * k);
    c.beginPath(); c.arc(X(gx + d * 11), Y(34), .35 * k, 0, 7); c.fillStyle = "#fff"; c.fill();
    c.beginPath(); c.arc(X(gx + d * 11), Y(34), 9.15 * k, d > 0 ? -.93 : Math.PI - .93, d > 0 ? .93 : Math.PI + .93); c.stroke();
    // bramka z siatką
    const bx = gx === 0 ? X(-2.4) : X(105), bw = 2.4 * k;
    c.fillStyle = "rgba(255,255,255,.18)"; c.fillRect(bx, Y(30.34), bw, 7.32 * k);
    c.save(); c.strokeStyle = "rgba(255,255,255,.35)"; c.lineWidth = 1;
    for (let i = 1; i < 6; i++) { c.beginPath(); c.moveTo(bx, Y(30.34 + i * 1.22)); c.lineTo(bx + bw, Y(30.34 + i * 1.22)); c.stroke(); }
    c.restore(); c.strokeRect(bx, Y(30.34), bw, 7.32 * k);
  }
  c.beginPath(); c.arc(X(52.5), Y(34), .35 * k, 0, 7); c.fillStyle = "#fff"; c.fill();
  // zawodnicy (od góry do dołu – głębia)
  const u = k * .82;
  const list = TV.players.filter(p => p.y > -5).sort((a, b) => a.y - b.y);
  const b = TV.ball;
  let ballDrawn = false;
  const drawBall = () => {
    c.fillStyle = "rgba(0,0,0,.3)"; c.beginPath(); c.ellipse(X(b.x), Y(b.y), .6 * u, .3 * u, 0, 0, 7); c.fill();
    const by = Y(b.y) - b.z * k * .9 - .5 * u;
    c.fillStyle = "#fff"; c.beginPath(); c.arc(X(b.x), by, .55 * u, 0, 7); c.fill();
    c.fillStyle = "#222"; c.beginPath(); c.arc(X(b.x) + .1 * u, by - .05 * u, .2 * u, 0, 7); c.fill();
  };
  for (const p of list) {
    if (!ballDrawn && b.y < p.y) { drawBall(); ballDrawn = true; }
    const px = X(p.x), py = Y(p.y), sw = Math.sin(p.run) * .55 * u;
    c.fillStyle = "rgba(0,0,0,.28)"; c.beginPath(); c.ellipse(px, py, 1.1 * u, .4 * u, 0, 0, 7); c.fill();
    c.lineCap = "round";
    c.strokeStyle = p.skin; c.lineWidth = .42 * u;   // nogi
    c.beginPath(); c.moveTo(px - .3 * u, py - 1.7 * u); c.lineTo(px - .3 * u + sw, py - .1 * u); c.stroke();
    c.beginPath(); c.moveTo(px + .3 * u, py - 1.7 * u); c.lineTo(px + .3 * u - sw, py - .1 * u); c.stroke();
    c.fillStyle = p.shorts; c.fillRect(px - .62 * u, py - 2.3 * u, 1.24 * u, .75 * u);                // spodenki
    c.strokeStyle = p.skin; c.lineWidth = .32 * u;                                                     // ręce
    c.beginPath(); c.moveTo(px - .7 * u, py - 3.4 * u); c.lineTo(px - .85 * u - sw * .6, py - 2.2 * u); c.stroke();
    c.beginPath(); c.moveTo(px + .7 * u, py - 3.4 * u); c.lineTo(px + .85 * u + sw * .6, py - 2.2 * u); c.stroke();
    c.fillStyle = p.shirt; c.strokeStyle = "rgba(0,0,0,.45)"; c.lineWidth = Math.max(1, .12 * u);   // koszulka
    c.beginPath(); c.roundRect ? c.roundRect(px - .75 * u, py - 3.8 * u, 1.5 * u, 1.65 * u, .35 * u) : c.rect(px - .75 * u, py - 3.8 * u, 1.5 * u, 1.65 * u); c.fill(); c.stroke();
    if (u > 2.6) { c.fillStyle = p.numc; c.font = `800 ${Math.round(.95 * u)}px system-ui`; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(p.num, px, py - 2.95 * u); }
    c.fillStyle = p.skin; c.beginPath(); c.arc(px, py - 4.45 * u, .62 * u, 0, 7); c.fill();          // głowa
    c.fillStyle = p.hair; c.beginPath(); c.arc(px, py - 4.6 * u, .62 * u, Math.PI * 1.05, Math.PI * 1.95); c.fill();
    if (p === TV.owner) {
      c.fillStyle = "#fff"; c.beginPath(); c.moveTo(px, py - 5.5 * u); c.lineTo(px - .45 * u, py - 6.2 * u); c.lineTo(px + .45 * u, py - 6.2 * u); c.fill();
      c.font = `700 ${Math.max(9, Math.round(1.05 * u))}px system-ui`; c.textAlign = "center"; c.textBaseline = "bottom";
      c.lineWidth = 3; c.strokeStyle = "rgba(0,0,0,.6)"; c.strokeText(p.name, px, py - 6.3 * u); c.fillStyle = "#fff"; c.fillText(p.name, px, py - 6.3 * u);
    }
  }
  if (!ballDrawn) drawBall();
  // minimapa całego boiska
  const mw = cv.width * .3, mk = mw / 105, mh = 68 * mk, mx = cv.width - mw - 6 * (dpr), my = cv.height - mh - 6 * dpr;
  c.fillStyle = "rgba(0,0,0,.45)"; c.fillRect(mx - 3, my - 3, mw + 6, mh + 6);
  c.strokeStyle = "rgba(255,255,255,.6)"; c.lineWidth = 1; c.strokeRect(mx, my, mw, mh);
  c.beginPath(); c.moveTo(mx + mw / 2, my); c.lineTo(mx + mw / 2, my + mh); c.stroke();
  c.strokeStyle = "rgba(255,255,255,.35)"; c.strokeRect(mx + (ox - 4) * mk, my + (oy - 4) * mk, vw * mk, vh * mk);
  for (const p of TV.players) if (!p.off) { c.fillStyle = p.shirt; c.beginPath(); c.arc(mx + p.x * mk, my + p.y * mk, Math.max(1.5, 1.1 * dpr), 0, 7); c.fill(); }
  c.fillStyle = "#fff"; c.beginPath(); c.arc(mx + b.x * mk, my + b.y * mk, Math.max(1.8, 1.4 * dpr), 0, 7); c.fill();
}
function whistle() { tone([2600, 2300, 2600], .07, "square"); }
const TV_EV = {
  start: e => ["🏁", "Sędzia rozpoczyna mecz!"], half: e => ["⏸️", "Koniec pierwszej połowy."], end: e => ["🏁", "Koniec meczu!"],
  goal: e => ["⚽", `<b>GOL!</b> ${esc(e.player)}${e.how === "karny" ? " z rzutu karnego" : e.how === "główka" ? " głową" : e.how === "z dystansu" ? " uderzeniem z dystansu" : e.how === "dobitka" ? " dobija piłkę" : ""}${e.assist ? ` · asysta ${esc(e.assist)}` : ""}`],
  miss: e => ["🎯", `${esc(e.player)} uderza… obok bramki.`], save: e => ["🧤", `Świetna obrona! Bramkarz broni strzał ${esc(e.player)}.`],
  post: e => ["🥅", `Słupek! ${esc(e.player)} był o centymetry od gola.`], corner: e => ["🚩", "Rzut rożny."],
  yellow: e => ["🟨", `Żółta kartka: ${esc(e.player)}.`], red: e => ["🟥", `Czerwona kartka! ${esc(e.player)} schodzi z boiska.`],
};
function tvFeedRender() {
  const f = $("#tvFeed"); if (!f || !TV) return;
  const [A, B] = TV.d.teams;
  f.innerHTML = [...TV.played].reverse().map(e => {
    const [ic, txt] = TV_EV[e.kind](e), team = e.side ? (e.side === "a" ? A : B) : null;
    return `<div class="tv-ev ${e.kind}"><span class="tv-m">${e.minute}'</span><span class="tv-ic">${ic}</span><span class="grow">${txt}${team ? `<small><i style="background:${team.shirt}"></i>${esc(team.name)}</small>` : ""}</span></div>`;
  }).join("") || `<p class="hint" style="margin:4px 0">Mecz jeszcze się nie zaczął. Transmisja ruszy o czasie – możesz zostać na tym ekranie.</p>`;
  const sb = $("#tvScore"); if (sb && !sb.classList.contains("pop")) sb.textContent = `${TV.score[0]} : ${TV.score[1]}`;
}
function tvStatsRender() {
  const box = $("#tvSt"); if (!box || !TV) return;
  const cnt = (side, kinds) => TV.played.filter(e => e.side === side && kinds.includes(e.kind)).length;
  const pa = Math.round(TV.possT.a / (TV.possT.a + TV.possT.b) * 100);
  const row = (name, a, b) => `<div class="tv-row"><b>${a}</b><span>${name}</span><b>${b}</b><i style="--a:${a + b ? a / (a + b) * 100 : 50}%"></i></div>`;
  box.innerHTML = row("Strzały", cnt("a", ["goal", "miss", "save", "post"]), cnt("b", ["goal", "miss", "save", "post"]))
    + row("Celne", cnt("a", ["goal", "save"]), cnt("b", ["goal", "save"])) + row("Rożne", cnt("a", ["corner"]), cnt("b", ["corner"]))
    + row("Kartki", cnt("a", ["yellow", "red"]), cnt("b", ["yellow", "red"]))
    + `<div class="tv-row"><b>${pa}%</b><span>Posiadanie</span><b>${100 - pa}%</b><i style="--a:${pa}%"></i></div>`;
}
setInterval(() => { if (TV) tvStatsRender(); }, 3000);

function kbSlip(m, pick) {
  const d = S.bet, odd = m["odd_" + (pick === "X" ? "x" : pick)];
  const label = {"1": m.team_a, X: "Remis", "2": m.team_b}[pick];
  const quick = [50, 100, 500, 1000].filter(v => v <= d.max_bet);
  polSheet("🎟️ Kupon", `<div class="kb-slip"><div class="kb-st">${esc(m.team_a)} – ${esc(m.team_b)}</div>
      <div class="kb-sp">Typ <b>${pick}</b> · ${esc(label)}<span>kurs <b>${odd2(odd)}</b></span></div></div>
    <div class="lbl">Stawka (gotówka: ${zl(d.cash)})</div>
    <input class="in" id="kbAmt" type="number" inputmode="numeric" min="${d.min_bet}" max="${d.max_bet}" placeholder="od ${d.min_bet} do ${d.max_bet}">
    <div class="kb-q">${quick.map(v => `<button data-q="${v}">${v} zł</button>`).join("")}<button data-q="all">Wszystko</button></div>
    <div class="kb-win">Możliwa wygrana: <b id="kbWin">0 zł</b></div>
    <div class="err" id="kbErr"></div><button class="btn kb-go" id="kbGo">Postaw zakład</button>
    <p class="hint">Stawka idzie z gotówki. Kupon zobaczysz też na kanale zakładów na Discordzie.</p>`, box => {
      const inp = $("#kbAmt", box);
      const upd = () => { $("#kbWin", box).textContent = zl(Math.floor((+inp.value || 0) * odd / 100)); };
      inp.oninput = upd;
      $$("[data-q]", box).forEach(b => b.onclick = () => { inp.value = b.dataset.q === "all" ? Math.min(d.cash, d.max_bet) : b.dataset.q; upd(); });
      $("#kbGo", box).onclick = async () => {
        const amount = Math.floor(+inp.value || 0);
        if (amount < d.min_bet || amount > d.max_bet) return $("#kbErr", box).textContent = `Stawka od ${zl(d.min_bet)} do ${zl(d.max_bet)}.`;
        $("#kbGo", box).disabled = true;
        try {
          const r = await api("/api/zaklady/obstaw", {body: {match: m.id, pick, amount}});
          box.remove(); sfx.ok && sfx.ok();
          toast("KrakBet", `Kupon ${r.bet.code} zawarty. Możliwa wygrana ${zl(r.bet.win)}.`, "⚽", "#1ed760");
          refreshMe(); appKrakbet("mecze");
        } catch (e) { $("#kbErr", box).textContent = e.message; $("#kbGo", box).disabled = false; }
      };
      setTimeout(() => inp.focus(), 250);
    });
}

/* ---------- Urban RP: przejazdy (pasażer + panel kierowcy taxi) ---------- */
let urbTab = "jedz";
const URB_STEPS = [["szuka", "Szukanie"], ["jedzie", "Dojazd"], ["na_miejscu", "Na miejscu"], ["w_trasie", "W trasie"], ["zakonczony", "Koniec"]];
function urbPrice(a, b, pickB) {
  const pa = placeXY(a), pb = pickB || placeXY(b);
  if (!pa || !pb) return 40;
  return Math.max(15, Math.round((15 + Math.hypot(pa.x - pb.x, (pa.y - pb.y) * 0.87) * 220) / 5) * 5);
}
/* ---------- Urban RP: mapa z taksówkami ---------- */
const MAP_W = 1944, MAP_H = 1692;
let KODY = null;
const loadKody = () => KODY ? Promise.resolve(KODY) : api("/api/kody").then(r => (KODY = r.codes)).catch(() => ({}));
function placeXY(name) {
  const q = String(name || "").trim().toLowerCase();
  const p = q && PLACES.find(pl => pl.name.toLowerCase() === q);
  if (p) return {x: p.x, y: p.y};
  const m = q.match(/(?:^|[^0-9])([0-9]{3,4})(?:[^0-9]|$)/);  // „Kod 205” albo samo „205”
  return m && KODY && KODY[m[1]] ? {x: KODY[m[1]][0], y: KODY[m[1]][1]} : null;
}
function nearestKod(x, y) {
  let best = null, bd = .07;
  for (const [c, [kx, ky]] of Object.entries(KODY || {})) { const d = Math.hypot(kx - x, ky - y); if (d < bd) { bd = d; best = c; } }
  return best;
}
function urbNow() { return Date.now() / 1000 + (S.urbOff || 0); }
function urbLerp(a, b, k) { return {x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k}; }
// gdzie jest auto kierowcy w danej chwili kursu
function urbCarPos(r) {
  const A = r.pickup_x != null ? {x: r.pickup_x, y: r.pickup_y} : null, B = r.dest_x != null ? {x: r.dest_x, y: r.dest_y} : null;
  const st = r.start_x != null ? {x: r.start_x, y: r.start_y} : null, now = urbNow();
  if (r.status === "jedzie" && st && A) {
    const k = Math.max(0, Math.min(.97, (now - r.accepted_at) / Math.max(60, r.eta * 60)));
    return {pos: urbLerp(st, A, k), left: Math.max(0, Math.round(r.accepted_at + r.eta * 60 - now))};
  }
  if (r.status === "na_miejscu" && A) return {pos: A, left: 0};
  if (r.status === "w_trasie" && A && B) {
    const dur = urbTripSec(A, B), k = Math.max(0, Math.min(.97, (now - (r.started_at || now)) / dur));
    return {pos: urbLerp(A, B, k), left: Math.max(0, Math.round((r.started_at || now) + dur - now))};
  }
  return null;
}
function urbTripSec(A, B) { return Math.max(120, Math.min(600, Math.hypot(A.x - B.x, (A.y - B.y) * MAP_H / MAP_W) * 1500)); }
function urbClock(sec) { return sec > 59 ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}` : `${sec} s`; }
// mapa: o.points [{x,y,kind:"a"|"b"|"me"}], o.cars [{x,y,busy,mine}], o.ride (kurs do śledzenia), o.onPick(x,y), o.height
function urbMap(el, o = {}) {
  el.innerHTML = `<div class="umap" style="height:${o.height || 210}px"><img src="static/img/mapa.jpg" alt="" draggable="false"><svg class="umap-svg"></svg><div class="umap-pins"></div>
    ${o.onPick ? `<div class="umap-tip">${o.pickTip || "👆 Stuknij mapę, żeby pokazać, gdzie jesteś"}</div>` : ""}${o.ride ? `<div class="umap-eta" hidden></div>` : ""}</div>`;
  const box = $(".umap", el), img = $("img", box), svg = $(".umap-svg", box), pins = $(".umap-pins", box);
  let view = null;
  const frame = () => {
    const cw = box.clientWidth, ch = box.clientHeight; if (!cw) return;
    const pts = [...(o.points || [])];
    if (o.gps) { if (o.gps.car) pts.push(o.gps.car); if (o.gps.passenger) pts.push(o.gps.passenger); }
    else if (o.ride) { const cp = urbCarPos(o.ride); if (cp) pts.push(cp.pos); if (o.ride.start_x != null && o.ride.status === "jedzie") pts.push({x: o.ride.start_x, y: o.ride.start_y}); }
    if (o.focusCars && o.cars) pts.push(...o.cars);
    if (o.route && o.route.length > 1 && !o.ride) pts.push(o.route[0], o.route[o.route.length - 1]);
    const fitS = Math.min(cw / MAP_W, ch / MAP_H);
    if (!view) {
      if (!pts.length) view = {s: fitS * 1.02, cx: .5, cy: .5};
      else {
        let x0 = Math.min(...pts.map(p => p.x)), x1 = Math.max(...pts.map(p => p.x)), y0 = Math.min(...pts.map(p => p.y)), y1 = Math.max(...pts.map(p => p.y));
        const span = .16; if (x1 - x0 < span) { const m = (x0 + x1) / 2; x0 = m - span / 2; x1 = m + span / 2; } if (y1 - y0 < span) { const m = (y0 + y1) / 2; y0 = m - span / 2; y1 = m + span / 2; }
        const sc = Math.min(cw / ((x1 - x0) * MAP_W * 1.7), ch / ((y1 - y0) * MAP_H * 1.7));
        view = {s: Math.max(fitS, Math.min(.75, sc)), cx: (x0 + x1) / 2, cy: (y0 + y1) / 2};
      }
    }
    const s = view.s, tx = cw / 2 - view.cx * MAP_W * s, ty = ch / 2 - view.cy * MAP_H * s;
    img.style.width = MAP_W * s + "px"; img.style.transform = `translate(${tx}px,${ty}px)`;
    const P = q => [tx + q.x * MAP_W * s, ty + q.y * MAP_H * s];
    let html = "", line = "";
    if (o.route && o.route.length > 1) line += `<polyline points="${o.route.map(q => P(q).join(",")).join(" ")}" class="route"/>`;
    for (const c of o.cars || []) { const [x, y] = P(c); html += `<div class="umap-car ${c.busy ? "busy" : ""} ${c.mine ? "mine" : ""}" style="left:${x}px;top:${y}px">🚕</div>`; }
    for (const q of o.points || []) { const [x, y] = P(q); html += `<div class="umap-pt ${q.kind}" style="left:${x}px;top:${y}px">${q.kind === "a" ? "A" : q.kind === "b" ? "B" : "🚕"}</div>`; }
    if (o.ride) {
      const r = o.ride, A = r.pickup_x != null ? {x: r.pickup_x, y: r.pickup_y} : null, B = r.dest_x != null ? {x: r.dest_x, y: r.dest_y} : null;
      const live = o.gps && o.gps.car, lp = o.gps && o.gps.passenger;
      const cp = live ? {pos: o.gps.car, left: 0} : urbCarPos(r);
      if (lp && r.status !== "w_trasie") { const [x, y] = P(lp); html += `<div class="umap-pt me live" style="left:${x}px;top:${y}px">🧍</div>`; }
      if (cp && (A || live)) {
        const legEnd = r.status === "w_trasie" ? B : (lp || A);
        if (legEnd && !(o.route && o.route.length > 1)) { const [x1, y1] = P(cp.pos), [x2, y2] = P(legEnd); line += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="leg"/>`; }
        if (r.status !== "w_trasie" && B) { const [x1, y1] = P(A), [x2, y2] = P(B); line += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="next"/>`; }
        const [cx, cy] = P(cp.pos); html += `<div class="umap-car ride ${live ? "live" : ""}" style="left:${cx}px;top:${cy}px">🚕</div>`;
        const eta = $(".umap-eta", box);
        if (eta && live) { eta.hidden = false; eta.innerHTML = o.gps.label || "🛰️ GPS na żywo"; }
        else if (eta) { eta.hidden = false; eta.innerHTML = r.status === "jedzie" ? (o.driver ? (cp.left > 15 ? `🚕 Do pasażera <b>${urbClock(cp.left)}</b>` : "🚕 Prawie u pasażera") : cp.left > 15 ? `🚕 Kierowca za <b>${urbClock(cp.left)}</b>` : "🚕 Kierowca zaraz będzie") : r.status === "na_miejscu" ? (o.driver ? "📍 Czekasz na pasażera" : "📍 Kierowca czeka na miejscu") : cp.left > 10 ? `🏁 Do celu ok. <b>${urbClock(cp.left)}</b>` : "🏁 Prawie na miejscu"; }
      } else if (A && B) { const [x1, y1] = P(A), [x2, y2] = P(B); line += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="next"/>`; }
      if (A) { const [x, y] = P(A); html += `<div class="umap-pt a" style="left:${x}px;top:${y}px">A</div>`; }
      if (B) { const [x, y] = P(B); html += `<div class="umap-pt b" style="left:${x}px;top:${y}px">B</div>`; }
    }
    svg.innerHTML = line; pins.innerHTML = html;
  };
  if (o.onPick) box.onclick = e => {
    if (!view) return;
    const r = box.getBoundingClientRect(), k = box.clientWidth / (r.width || box.clientWidth);  // telefon może być przeskalowany
    const cw = box.clientWidth, ch = box.clientHeight, s = view.s, tx = cw / 2 - view.cx * MAP_W * s, ty = ch / 2 - view.cy * MAP_H * s;
    const x = ((e.clientX - r.left) * k - tx) / (MAP_W * s), y = ((e.clientY - r.top) * k - ty) / (MAP_H * s);
    if (x >= 0 && x <= 1 && y >= 0 && y <= 1) o.onPick(+x.toFixed(4), +y.toFixed(4));
  };
  frame();
  requestAnimationFrame(frame);
  const iv = setInterval(() => { if (!box.isConnected) return clearInterval(iv); frame(); }, 1000);
  return {redraw: (n = {}) => { Object.assign(o, n); if (n.reset) view = null; frame(); }};
}

async function appUrban(tab) {
  if (tab) urbTab = tab;
  const body = appShell("Urban RP", {cls: "urb", titleHtml: `<span class="urb-logo"><i>🚕</i>Urban<b>RP</b></span>`});
  let d;
  try { d = await api("/api/taxi"); await loadKody(); } catch (e) { body.innerHTML = `<div class="empty"><b>⚠️</b>${esc(e.message)}</div>`; return; }
  if (S.app !== "urban") return;
  S.urb = d; S.urbOff = (d.now || Date.now() / 1000) - Date.now() / 1000;
  if (!d.driver && urbTab === "kierowca") urbTab = "jedz";
  const tabs = [["jedz", "🚕 Jedź"], ...(d.driver ? [["kierowca", "🧑‍✈️ Kierowca" + (d.open && d.open.length && d.me.on_duty ? ` (${d.open.length})` : "")]] : []), ["historia", "🧾 Historia"]];
  body.innerHTML = `<div class="tabs urb-tabs">${tabs.map(([k, n]) => `<button class="${urbTab === k ? "on" : ""}" data-ut="${k}">${n}</button>`).join("")}</div><div id="urbBody"></div>`;
  $$("[data-ut]", body).forEach(b => b.onclick = () => appUrban(b.dataset.ut));
  const box = $("#urbBody");
  if (urbTab === "jedz") urbPassenger(box, d);
  else if (urbTab === "kierowca") urbDriver(box, d);
  else box.innerHTML = urbHistory(d);
}
const URB_ST_IC = {jedzie: "🚕", na_miejscu: "📍", w_trasie: "🛣️", zakonczony: "🏁"};
function urbHistory(d) {
  if (!d.history.length) return `<div class="empty urb-empty"><b>🧾</b>Brak przejazdów.<small>Tu zobaczysz swoje kursy i zarobki.</small></div>`;
  const done = d.history.filter(h => h.status === "zakonczony");
  const sum = list => list.reduce((a, h) => a + h.price + (h.tip || 0), 0);
  const mine = done.filter(h => !h.mine_driver), drove = done.filter(h => h.mine_driver);
  return `<div class="urb-sum"><div><small>Przejazdy</small><b>${mine.length}</b></div><div><small>Wydane</small><b>${zl(sum(mine))}</b></div><div><small>Zarobione</small><b class="kb-up">${zl(sum(drove))}</b></div></div>`
    + d.history.map(h => `<div class="urb-hl ${h.status}"><div class="urb-hl-ic">${h.mine_driver ? "💼" : "🚕"}</div>
      <div class="grow"><b>${esc(h.pickup)} → ${esc(h.dest)}</b><small>${h.mine_driver ? "Wiozłeś pasażera" : "Przejazd"} · ${new Date(h.created_at * 1000).toLocaleString("pl-PL", {day: "numeric", month: "short", hour: "2-digit", minute: "2-digit"})}${h.rating ? ` · <span class="urb-star">${"★".repeat(h.rating)}</span>` : ""}</small></div>
      ${h.status === "zakonczony" ? `<div class="urb-hl-am ${h.mine_driver ? "plus" : ""}">${h.mine_driver ? "+" : "−"}${zl(h.price + (h.tip || 0))}</div>` : `<div class="urb-hl-am off">Anulowany</div>`}</div>`).join("");
}
function urbRideCard(r, asDriver) {
  const idx = URB_STEPS.findIndex(s => s[0] === r.status);
  const who = asDriver ? r.passenger : r.driver;
  const live = ["jedzie", "na_miejscu", "w_trasie"].includes(r.status);
  const title = asDriver ? {jedzie: "Jedź po pasażera", na_miejscu: "Czekasz na pasażera", w_trasie: "Wieziesz pasażera"}[r.status] || r.status_text : r.status_text;
  const sub = asDriver ? "" : r.status === "szuka" ? "Powiadomimy Cię, gdy kierowca przyjmie kurs" : r.status === "jedzie" ? `Będzie za ok. ${r.eta} min`
    : r.status === "na_miejscu" ? "Kierowca czeka – wsiadaj!" : r.status === "w_trasie" ? "Miłej podróży!" : "";
  return `<div class="card urb-ride st-${r.status}"><div class="urb-st">${r.status === "szuka" ? `<div class="urb-radar"><span>🚕</span></div>` : `<div class="urb-st-ic">${URB_ST_IC[r.status] || "🚕"}</div>`}<b>${esc(title)}</b>${sub ? `<span>${esc(sub)}</span>` : ""}</div>
    <div class="urb-steps">${URB_STEPS.slice(0, 4).map((s, i) => `<div class="${i < idx ? "done" : i === idx ? "on" : ""}"><i></i><span>${s[1]}</span></div>`).join("")}</div>
    ${asDriver && r.status !== "jedzie" ? urbDestCard(r) : ""}
    ${live ? `<div class="urb-nav" data-urbnav="${r.id}" hidden></div>` : ""}
    ${asDriver && r.status === "jedzie" ? urbDestCard(r) : ""}
    ${asDriver && live ? `<div class="urb-tools"><button class="btn sec" data-drive>🚗 Tryb jazdy</button><button class="btn sec" data-voice>${voiceOn() ? "🔊 Głos: wł." : "🔇 Głos: wył."}</button><button class="btn sec" data-vtest title="Test głosu">▶️ Test</button></div>
      <p class="hint urb-auto">🤖 Nie musisz klikać: gdy pasażer wsiądzie i ruszycie, taksometr ruszy sam, a gdy wysiądzie u celu – kurs zakończy się sam.</p>`
      : !asDriver && live ? `<div class="urb-tools"><button class="btn sec" data-voice>${voiceOn() ? "🔊 Głos: wł." : "🔇 Głos: wył."}</button><button class="btn sec" data-vtest title="Test głosu">▶️ Test</button></div>` : ""}
    ${r.pickup_x != null || (S.urb && S.urb.gps_ready && r.driver_id) ? `<div class="urb-mapbox" data-urbmap="${r.id}"></div>` : ""}
    <div class="urb-trip"><div class="urb-catline">${r.cat_emoji || "🚗"} ${esc(r.cat_name || "Urban X")}</div>
      <div class="urb-route"><div><span class="urb-dot a"></span>${esc(r.pickup)}</div><div><span class="urb-dot b"></span>${esc(r.dest)}${urbKodTag(r)}</div></div>
      ${r.note ? `<p class="hint urb-notep">📝 ${esc(r.note)}</p>` : ""}</div>
    ${who ? `<div class="urb-who"><div class="av">${esc(initials(who.name))}</div><div class="grow"><b>${esc(who.name)}</b>
      <small>${asDriver ? "Pasażer" : `${esc(r.driver.car)} · <span class="urb-plate">${esc(r.driver.plate)}</span>${r.driver.rating ? ` · <span class="urb-star">★ ${r.driver.rating}</span>` : ""}`}</small></div>
      ${who.number ? `<button class="ibtn" data-ucall="${esc(who.number)}">📞</button><button class="ibtn" data-usms="${esc(who.number)}">💬</button>` : ""}</div>` : ""}
    <div class="urb-price"><span>Cena kursu${asDriver ? "" : "<small>zapłacone z konta</small>"}</span><b>${zl(r.price)}</b></div>
    <div class="urb-acts">${asDriver ? (r.status === "jedzie" ? `<button class="btn" data-ust="na_miejscu">📍 Jestem na miejscu</button><button class="btn sec" data-ust="w_trasie">🚕 Pasażer w aucie</button>`
      : r.status === "na_miejscu" ? `<button class="btn" data-ust="w_trasie">🚕 Pasażer w aucie</button>` : `<button class="btn urb-go" id="uFin">🏁 Zakończ kurs · ${zl(r.price)}</button>`)
      : (["szuka", "jedzie", "na_miejscu"].includes(r.status) ? `<button class="btn sec urb-cancel" id="uCancel">Anuluj kurs</button>` : "")}</div></div>`;
}
function urbKodTag(r) {
  return r.dest_postal && !String(r.dest || "").includes(r.dest_postal) ? ` <span class="urb-kod">📮 ${esc(r.dest_postal)}</span>` : "";
}
function urbDestCard(r) {
  if (r.status === "jedzie") return r.dest_postal ? `<div class="umeter-dest">🏁 Potem zawieziesz pasażera do kodu <b>${esc(r.dest_postal)}</b></div>` : "";
  if (!["na_miejscu", "w_trasie"].includes(r.status)) return "";
  return r.dest_postal
    ? `<div class="upostal dest"><span>🏁 ZAWIEŹ PASAŻERA DO KODU</span><b>${esc(r.dest_postal)}</b><small>${esc(r.dest)}</small></div>`
    : `<div class="upostal dest none"><span>🏁 CEL KURSU</span><b class="txt">${esc(r.dest)}</b><small>Pasażer nie podał kodu pocztowego – zapytaj go albo wyszukaj niżej</small></div>`;
}
function urbNav(el, asDriver, ride, mh, anchor) {
  // Na żywo co 2,5 s: status kursu (bez odświeżania strony), GPS z gry na mapie, strzałka, trasa, głos i taksometr
  el = el || document.createElement("div");
  let seen = false;
  S.voiceSaid = S.voiceSaid || {};
  const vs = ride ? (S.voiceSaid[ride.id] = S.voiceSaid[ride.id] || new Set()) : new Set();
  const draw = n => {
    if (n && n.status === "w_trasie") {
      const m = n.meter;
      if (!m) { el.hidden = true; return; }
      el.hidden = false;
      const mm = Math.floor(m.minutes), ss = Math.round((m.minutes - mm) * 60);
      el.innerHTML = `<div class="umeter"><div class="umeter-top"><span>🚕 TAKSOMETR</span><span class="unav-live">🎮 LIVE</span></div>
        <div class="umeter-fare">${zl(m.fare)}</div>
        <div class="umeter-row"><div><b>${m.km.toFixed(2).replace(".", ",")}</b><small>km</small></div><div><b>${mm}:${String(ss).padStart(2, "0")}</b><small>czas</small></div><div><b>${zl(m.per_km)}</b><small>za km</small></div></div>
        ${asDriver && n.available ? urbArrowMini(n) + urbRoute(n.route) : ""}
        ${!asDriver && n.available && !n.arrived ? `<div class="umeter-dest">🏁 Do celu ${mtxt(n.meters)}${n.eta ? " · " + etaTxt(n.eta) : ""}</div>` : ""}
        <div class="umeter-t">Start ${zl(m.start)} + ${zl(m.per_km)}/km + ${String(m.per_min).replace(".", ",")} zł/min${asDriver ? "" : " · nadwyżkę ponad zapłaconą kwotę pobierzemy na końcu"}</div></div>`;
      return;
    }
    if (!n || (!n.available && !n.reason)) { el.hidden = true; return; }
    el.hidden = false;
    if (!n.available) { el.innerHTML = `<div class="unav-off">🛰️ ${esc(n.reason)}</div>`; return; }
    const rot = n.relative != null ? n.relative : n.bearing;
    const dist = n.meters >= 1000 ? (n.meters / 1000).toFixed(1).replace(".", ",") + " km" : n.meters + " m";
    el.innerHTML = asDriver
      ? `<div class="unav ${n.arrived ? "ok" : ""}"><div class="unav-arrow">${n.arrived ? "📍" : `<svg viewBox="0 0 40 40" style="transform:rotate(${rot}deg)"><path d="M20 3 L34 35 L20 27 L6 35 Z" fill="#ffd84d" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></svg>`}</div>
          <div class="grow"><div class="unav-d">${n.arrived ? "Jesteś na miejscu" : dist}</div>
          <div class="unav-t">${n.arrived ? "Pasażer stoi obok Ciebie" : n.relative != null ? urbTurn(n.relative) : "Jedź na " + esc(n.compass)}</div>
          ${!n.arrived && n.eta ? `<div class="unav-a">⏱️ Dojazd ${etaTxt(n.eta)}${n.kmh ? ` · jedziesz ${n.kmh} km/h` : ""}</div>` : ""}
          <div class="unav-a">🧍 Pasażer: <b>${esc(n.target)}</b></div></div><span class="unav-live">🎮 LIVE</span></div>
        ${n.postal && !(ride && ride.status === "na_miejscu") ? `<div class="upostal"><span>📮 JEDŹ DO KODU</span><b>${esc(n.postal)}</b><small>${n.my_postal ? (n.my_postal === n.postal ? "✅ jesteś już w tym kodzie" : "teraz jesteś w kodzie " + esc(n.my_postal)) : ""}</small></div>` : ""}
        ${n.arrived || (ride && ride.status === "na_miejscu") ? "" : urbRoute(n.route)}`
      : `<div class="unav ${n.arrived ? "ok" : ""}"><div class="unav-arrow small">🚕</div><div class="grow"><div class="unav-d">${n.arrived ? "Kierowca obok Ciebie" : "Kierowca " + dist + " od Ciebie"}</div>
          ${!n.arrived && n.eta ? `<div class="unav-t">⏱️ Będzie ${etaTxt(n.eta)}</div>` : ""}
          <div class="unav-a">📍 Jest na: <b>${esc(n.driver_at)}</b></div></div><span class="unav-live">🎮 LIVE</span></div>`;
  };
  const load = async () => {
    if (!anchor.isConnected) return clearInterval(iv);
    let n;
    try { n = (await api("/api/taxi/nawigacja")).nav; } catch (e) { return; }
    if (!anchor.isConnected) return clearInterval(iv);
    if (ride && (!n || n.ride !== ride.id || n.status !== ride.status)) {  // kurs zmienił się – przerysuj sam
      clearInterval(iv);
      if (S.app === "urban") appUrban();
      return;
    }
    if (mh) {
      const g = n.gps;
      const label = g && g.driver ? (n.available && ride.status === "jedzie" ? `🛰️ GPS · <b>${n.meters >= 1000 ? (n.meters / 1000).toFixed(1).replace(".", ",") + " km" : n.meters + " m"}</b> ${asDriver ? "do pasażera" : "od Ciebie"}`
        : ride.status === "w_trasie" ? (n.available && !n.arrived ? `🏁 Do celu <b>${mtxt(n.meters)}</b>` : "🛰️ GPS · w trasie") : "🛰️ GPS na żywo") : null;
      mh.redraw({gps: g && g.driver ? {car: g.driver, passenger: g.passenger, label} : null, route: n && n.route && n.route.line || null, reset: !!(g && g.driver && !seen)});
      if (g && g.driver) seen = true;
    }
    draw(n);
    if (asDriver && n) voiceGuide(vs, n, n.status === "w_trasie" ? "cel" : "pas");
    if (S.drive && ride && S.drive.ride === ride.id) S.drive.render(n);
  };
  const iv = setInterval(load, 2500); load();
}
const TURN_IC = {prosto: "⬆️", lekko_prawo: "↗️", prawo: "➡️", lekko_lewo: "↖️", lewo: "⬅️", zawroc: "↩️"};
const TURN_TX = {prosto: "Jedź prosto", lekko_prawo: "Lekko w prawo", prawo: "Skręć w prawo", lekko_lewo: "Lekko w lewo", lewo: "Skręć w lewo", zawroc: "Zawróć"};
const mtxt = m => m >= 1000 ? (m / 1000).toFixed(1).replace(".", ",") + " km" : Math.max(10, Math.round(m / 10) * 10) + " m";
function urbStep(s) {
  if (s.arrive) return `🏁 Cel${s.street ? ` – <b>${esc(s.street)}</b>` : ""}`;
  return s.turn === "prosto" ? `${TURN_IC.prosto} Prosto, dalej <b>${esc(s.street)}</b>` : `${TURN_IC[s.turn] || "⬆️"} ${TURN_TX[s.turn] || "Jedź"} w <b>${esc(s.street)}</b>`;
}
function urbRoute(r) {
  // Trasa po nazwach ulic: bot sam uczy się skrzyżowań z jazdy graczy
  if (!r || !r.steps || !r.steps.length) return "";
  const [first, ...rest] = r.steps;
  return `<div class="uroute"><div class="uroute-next"><span class="uroute-ic">${first.arrive ? "🏁" : TURN_IC[first.turn] || "⬆️"}</span>
      <div class="grow"><small>za ${mtxt(first.meters)}</small><b>${first.arrive ? `Cel${first.street ? " – " + esc(first.street) : ""}` : `${TURN_TX[first.turn] || "Jedź"} w ${esc(first.street)}`}</b>
      ${r.start_street ? `<small>teraz jedziesz: ${esc(r.start_street)}</small>` : ""}</div></div>
    ${rest.length ? `<ol class="uroute-list">${rest.map(x => `<li><span>${urbStep(x)}</span><i>${mtxt(x.meters)}</i></li>`).join("")}</ol>` : ""}
    <div class="uroute-t">🧠 Trasa ${mtxt(r.meters)} · bot zna ${r.known} skrzyżowań i uczy się z każdej jazdy</div></div>`;
}
const etaTxt = s => s == null ? "" : s < 60 ? "w mniej niż minutę" : "ok. " + Math.round(s / 60) + " min";
const VOICE_KEY = "krp_glos";
const voiceOn = () => localStorage.getItem(VOICE_KEY) !== "0";
function say(text) {
  // Głosowa nawigacja po polsku (wbudowana w przeglądarkę i aplikację na Windows)
  if (!voiceOn() || !("speechSynthesis" in window) || !text) return;
  try {
    const u = new SpeechSynthesisUtterance(String(text).replace(/→/g, " do ").replace(/·/g, ",").replace(/[^\p{L}\p{N}\s.,:!?%-]/gu, "").replace(/\s+/g, " ").trim());
    u.lang = "pl-PL"; u.rate = 1.05;
    const v = speechSynthesis.getVoices().find(x => (x.lang || "").toLowerCase().startsWith("pl"));
    if (v) u.voice = v;
    u.onerror = e => { if (e.error === "not-allowed" && !S.voiceWarned) { S.voiceWarned = true; toast("Głos", "Kliknij raz w telefon – przeglądarka włączy dźwięk nawigacji.", "🔊", "#1e90ff"); } };
    speechSynthesis.speak(u);
  } catch (e) { /* brak głosu w tym urządzeniu */ }
}
function voiceTest() {
  if (!("speechSynthesis" in window)) return toast("Głos", "To urządzenie nie ma syntezy mowy.", "🔇", "#ff3b30");
  if (!voiceOn()) localStorage.setItem(VOICE_KEY, "1");
  const pl = speechSynthesis.getVoices().some(x => (x.lang || "").toLowerCase().startsWith("pl"));
  say("Test głosu. Za 300 metrów skręć w prawo. Zawieź pasażera do kodu pocztowego 308.");
  if (!pl && speechSynthesis.getVoices().length) toast("Głos", "Brak polskiego głosu. Windows: Ustawienia → Czas i język → Mowa → Dodaj głosy → Polski.", "🔊", "#f5c518");
  else toast("Głos", "Jeśli nic nie słychać, sprawdź głośność i czy karta nie jest wyciszona.", "🔊", "#1e90ff");
}
function toggleVoice() {
  const on = !voiceOn();
  localStorage.setItem(VOICE_KEY, on ? "1" : "0");
  if (on) say("Głosowa nawigacja włączona."); else if ("speechSynthesis" in window) speechSynthesis.cancel();
  return on;
}
const VOICE_TX = {prosto: "jedź prosto", lekko_prawo: "skręć lekko w prawo", prawo: "skręć w prawo", lekko_lewo: "skręć lekko w lewo", lewo: "skręć w lewo", zawroc: "zawróć"};
const sayDist = m => m >= 1000 ? String(Math.round(m / 100) / 10).replace(".", ",") + " kilometra" : Math.max(10, Math.round(m / 10) * 10) + " metrów";
function voiceGuide(vs, n, leg) {
  // Każdy komunikat mówimy raz: „za 300 metrów skręć w prawo w Oak Rd”, potem „teraz skręć…”
  if (!n || !n.available) return;
  const once = (k, t) => { if (vs.has(k)) return; vs.add(k); say(t); };
  if (n.status === "na_miejscu" && leg === "pas") {
    once("pas|wait", n.dest_postal ? `Pasażer czeka. Zawieź go do kodu pocztowego ${n.dest_postal}.` : "Pasażer czeka obok.");
    return;
  }
  if (n.arrived) { once(leg + "|arr", leg === "cel" ? "Jesteś u celu." : leg === "pas" ? "Jesteś na miejscu. Pasażer czeka obok." : "Jesteś na miejscu."); return; }
  if (leg === "cel" && n.dest_postal) once("cel|start", `Ruszamy. Jedź do kodu pocztowego ${n.dest_postal}.`);
  const st = n.route && n.route.steps && n.route.steps[0];
  if (st && !st.arrive) {
    const k = `${leg}|${st.street}|${st.turn}`, act = `${VOICE_TX[st.turn] || "jedź"} w ${st.street}`;
    if (st.meters <= 70) { vs.add(k + "|near"); vs.add(k + "|far"); once(k + "|now", "Teraz " + act + "."); }
    else if (st.meters <= 350) { vs.add(k + "|far"); once(k + "|near", `Za ${sayDist(st.meters)} ${act}.`); }
    else once(k + "|far", `Za ${sayDist(st.meters)} ${act}.`);
  } else if (st && st.arrive) { if (st.meters <= 300) once(leg + "|end", `Cel za ${sayDist(st.meters)}.`); }
  else once(leg + "|go", `Jedź na ${n.compass}. Do celu ${sayDist(n.meters)}.`);
}
function urbDriveOpen(r) {
  // Tryb jazdy: duża strzałka, odległość, następny skręt i kod – do grania z telefonem obok albo w aplikacji na Windows
  S.driveOn = r.id;
  const old = $("#drive"); if (old) old.remove();
  const ov = document.createElement("div");
  ov.id = "drive"; ov.className = "drive";
  ov.innerHTML = `<div class="drive-top"><button class="ibtn" id="dvX" title="Zamknij">✕</button><b>🚗 TRYB JAZDY</b><button class="ibtn" id="dvV" title="Głos">${voiceOn() ? "🔊" : "🔇"}</button></div>
    <div class="drive-body" id="dvB"><div class="drive-wait">🛰️ Łączę z grą…</div></div><div class="urb-mapbox drive-map" id="dvM"></div>`;
  $("#app").appendChild(ov);
  const mh = urbMap($("#dvM", ov), {ride: r, driver: true, height: 170});
  $("#dvX", ov).onclick = () => { S.driveOn = null; S.drive = null; ov.remove(); };
  $("#dvV", ov).onclick = () => { $("#dvV", ov).textContent = toggleVoice() ? "🔊" : "🔇"; };
  S.drive = {ride: r.id, render: n => urbDriveDraw($("#dvB", ov), n, r, mh)};
}
function urbDriveDraw(el, n, r, mh) {
  if (!el || !el.isConnected || !n) return;
  const st = n.status || r.status;
  const code = st === "jedzie" ? n.postal : (n.dest_postal || r.dest_postal);
  const steps = (n.route && n.route.steps) || [], s0 = steps[0], s1 = steps[1];
  const rot = n.relative != null ? n.relative : n.bearing;
  let big;
  if (!n.available && st !== "na_miejscu") big = `<div class="drive-wait">🛰️ ${esc(n.reason || "Wejdź do gry ER:LC, a poprowadzę Cię")}</div>`;
  else if (st === "na_miejscu") big = `<div class="drive-arrow ok">🧍</div><div class="drive-t">Pasażer wsiada</div><div class="drive-n">Taksometr ruszy sam, gdy razem ruszycie</div>`;
  else if (n.arrived) big = `<div class="drive-arrow ok">${st === "w_trasie" ? "🏁" : "📍"}</div><div class="drive-d">${st === "w_trasie" ? "Jesteś u celu" : "Na miejscu"}</div>
      <div class="drive-n">${st === "w_trasie" ? "Gdy pasażer wysiądzie, kurs zakończy się sam" : "Pasażer stoi obok Ciebie"}</div>`;
  else big = `<div class="drive-arrow"><svg viewBox="0 0 40 40" style="transform:rotate(${rot}deg)"><path d="M20 3 L34 35 L20 27 L6 35 Z" fill="#ffd84d" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></svg></div>
      <div class="drive-d">${mtxt(s0 && !s0.arrive ? s0.meters : n.meters)}</div>
      <div class="drive-t">${s0 ? urbStep(s0) : n.relative != null ? urbTurn(n.relative) : "Jedź na " + esc(n.compass)}</div>
      ${s1 ? `<div class="drive-n">potem: ${urbStep(s1)}</div>` : ""}`;
  el.innerHTML = big
    + (code ? `<div class="upostal ${st === "jedzie" ? "" : "dest"}"><span>${st === "jedzie" ? "📮 JEDŹ DO KODU" : "🏁 ZAWIEŹ DO KODU"}</span><b>${esc(code)}</b></div>`
      : st !== "jedzie" ? `<div class="upostal dest none"><span>🏁 CEL KURSU</span><b class="txt">${esc(r.dest)}</b></div>` : "")
    + (n.available && !n.arrived && st !== "na_miejscu" ? `<div class="drive-eta">⏱️ ${etaTxt(n.eta)} · ${mtxt(n.route ? n.route.meters : n.meters)}${n.kmh ? ` · ${n.kmh} km/h` : ""}</div>` : "")
    + (n.meter ? `<div class="drive-meter">🚕 ${zl(n.meter.fare)} · ${n.meter.km.toFixed(2).replace(".", ",")} km</div>` : "");
  const g = n.gps;
  if (mh) mh.redraw({gps: g && g.driver ? {car: g.driver, passenger: g.passenger, label: "🛰️ GPS na żywo"} : null, route: n.route && n.route.line || null,
    reset: !!(g && g.driver && !mh.seen)});
  if (mh && g && g.driver) mh.seen = true;
}
function urbArrowMini(n) {
  const rot = n.relative != null ? n.relative : n.bearing;
  return `<div class="unav mini ${n.arrived ? "ok" : ""}"><div class="unav-arrow small">${n.arrived ? "🏁" : `<svg viewBox="0 0 40 40" style="transform:rotate(${rot}deg)"><path d="M20 3 L34 35 L20 27 L6 35 Z" fill="#ffd84d" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></svg>`}</div>
    <div class="grow"><div class="unav-d">${n.arrived ? "Jesteś u celu" : mtxt(n.meters) + " do celu"}${!n.arrived && n.eta ? `<small class="unav-eta"> · ${etaTxt(n.eta)}</small>` : ""}</div><div class="unav-t">${n.arrived ? "Zakończ kurs 🏁" : n.relative != null ? urbTurn(n.relative) : "Jedź na " + esc(n.compass)}</div></div></div>`;
}
function urbTurn(rel) {
  const a = Math.abs(rel);
  if (a < 20) return "⬆️ Jedź prosto";
  if (a > 150) return "↩️ Zawróć";
  return (rel > 0 ? (a < 60 ? "↗️ Lekko w prawo" : "➡️ Skręć w prawo") : (a < 60 ? "↖️ Lekko w lewo" : "⬅️ Skręć w lewo"));
}
function urbBindRide(box, r, asDriver) {
  const nv = $(`[data-urbnav="${r.id}"]`, box);
  const mb = $(`[data-urbmap="${r.id}"]`, box);
  const mh = mb ? urbMap(mb, {ride: r, driver: asDriver, cars: r.status === "szuka" ? (S.urb.cars || []).filter(c => !c.busy) : [], height: 220}) : null;
  urbNav(nv, asDriver, r, mh, box.firstElementChild || box);
  if ($("[data-drive]", box)) $("[data-drive]", box).onclick = () => urbDriveOpen(r);
  if ($("[data-voice]", box)) $("[data-voice]", box).onclick = e => { e.currentTarget.textContent = toggleVoice() ? "🔊 Głos: wł." : "🔇 Głos: wył."; };
  if ($("[data-vtest]", box)) $("[data-vtest]", box).onclick = () => { voiceTest(); const vb = $("[data-voice]", box); if (vb) vb.textContent = "🔊 Głos: wł."; };
  if (asDriver && S.driveOn === r.id && ["jedzie", "na_miejscu", "w_trasie"].includes(r.status)) urbDriveOpen(r);
  $$("[data-ucall]", box).forEach(b => b.onclick = () => dial(b.dataset.ucall));
  $$("[data-usms]", box).forEach(b => b.onclick = () => openThread(b.dataset.usms));
  if ($("#uCancel", box)) $("#uCancel", box).onclick = async () => {
    if (!confirm("Anulować kurs? Pieniądze wrócą na konto.")) return;
    try { await api(`/api/taxi/${r.id}/anuluj`, {body: {}}); toast("Urban RP", "Kurs anulowany, pieniądze wróciły na konto.", "🚕", "#f5c518"); appUrban(); } catch (e) { fail(e); }
  };
  $$("[data-ust]", box).forEach(b => b.onclick = async () => { try { await api(`/api/taxi/${r.id}/status`, {body: {status: b.dataset.ust}}); appUrban(); } catch (e) { fail(e); } });
  if ($("#uFin", box)) $("#uFin", box).onclick = async () => {
    try { const x = await api(`/api/taxi/${r.id}/zakoncz`, {body: {}}); sfx.ok(); toast("Urban RP", `Kurs zakończony. Zarobiłeś ${zl(x.earned)} (na konto)${x.meter ? ` · taksometr ${String(x.meter.km).replace(".", ",")} km` : ""}.`, "💰", "#34c759"); appUrban(); } catch (e) { fail(e); }
  };
}
const URB_QUICK = ["Rynek Główny", "Kazimierz", "Nowa Huta", "Wieliczka", "Dobrzyce", "Słomniki"];
const URB_STARS = ["", "Słabo 😕", "Może być 😐", "Dobrze 🙂", "Bardzo dobrze 😃", "Super! 🤩"];
function urbPassenger(box, d) {
  if (d.ride) { box.innerHTML = urbRideCard(d.ride, false); urbBindRide(box, d.ride, false); return; }
  if (d.to_rate) {
    const r = d.to_rate; let stars = 5, tip = 0;
    box.innerHTML = `<div class="card urb-rate"><div class="urb-big">🏁</div><div class="urb-rate-t">Dojechałeś na miejsce</div><b>${esc(r.dest)}</b>
      ${r.driver ? `<div class="urb-rate-drv"><div class="av">${esc(initials(r.driver.name))}</div><div><b>${esc(r.driver.name)}</b>${r.driver.car ? `<small>${esc(r.driver.car)}</small>` : ""}</div></div>` : ""}
      <p class="hint">Jak oceniasz przejazd?</p>
      <div class="urb-stars">${[1, 2, 3, 4, 5].map(i => `<button data-star="${i}">★</button>`).join("")}</div><div class="urb-stars-t" id="uStarsT"></div>
      <div class="lbl">Napiwek dla kierowcy</div><div class="kb-q urb-tips">${[0, 5, 10, 20, 50].map(v => `<button data-tip="${v}" class="${v === 0 ? "on" : ""}">${v ? v + " zł" : "Bez"}</button>`).join("")}</div>
      <button class="btn urb-go" id="uRate">Wyślij ocenę</button></div>`;
    const draw = () => { $$("[data-star]", box).forEach(b => b.classList.toggle("on", +b.dataset.star <= stars)); $$("[data-tip]", box).forEach(b => b.classList.toggle("on", +b.dataset.tip === tip)); $("#uStarsT", box).textContent = URB_STARS[stars]; };
    $$("[data-star]", box).forEach(b => b.onclick = () => { stars = +b.dataset.star; draw(); });
    $$("[data-tip]", box).forEach(b => b.onclick = () => { tip = +b.dataset.tip; draw(); });
    draw();
    $("#uRate", box).onclick = async () => { try { await api(`/api/taxi/${r.id}/ocena`, {body: {rating: stars, tip}}); toast("Urban RP", "Dzięki za ocenę!", "⭐", "#f5c518"); appUrban(); } catch (e) { fail(e); } };
    return;
  }
  box.innerHTML = `<div class="urb-hero"><b>Dokąd jedziemy?</b><span class="urb-online ${d.online ? "on" : ""}"><i></i>${d.online ? `${d.online} ${d.online === 1 ? "kierowca" : "kierowców"} na służbie` : "Brak kierowców – zamówienie poczeka do 15 min"}</span></div>
    <datalist id="urbPl">${PLACES.map(p => `<option value="${esc(p.name)}">`).join("")}${Object.keys(KODY || {}).map(c => `<option value="Kod ${c}">`).join("")}</datalist>
    <div class="card urb-sheet"><div id="uMap" class="urb-mapbox"></div>
      <div class="urb-where">
        <div class="urb-in"><span class="urb-dot a"></span><input class="in" id="uFrom" list="urbPl" maxlength="60" placeholder="Skąd? (np. Rynek Główny)"><button class="ibtn urb-gps" id="uGame" title="Tu, gdzie stoję w grze">📍</button></div>
        <div class="urb-in"><span class="urb-dot b"></span><input class="in" id="uTo" list="urbPl" maxlength="60" placeholder="Dokąd? Miejsce albo kod (np. 205)"></div>
      </div>
      <div class="urb-quick">${URB_QUICK.map(n => `<button data-qd="${esc(n)}">${esc(n)}</button>`).join("")}</div>
      <p class="hint urb-tip">📮 Wpisz kod pocztowy celu albo stuknij cel na mapie – kierowca od razu zobaczy, gdzie jechać.</p></div>
    <div class="lbl">Wybierz przejazd</div><div class="urb-cats">${d.categories.map(c => `<button class="urb-cat" data-cat="${c.id}"><b>${c.emoji}</b><span>${esc(c.name)}</span><small>${esc(c.desc)}</small><i data-cp="${c.id}"></i></button>`).join("")}</div>
    <div class="urb-note"><span>📝</span><input class="in" id="uNote" maxlength="140" placeholder="Uwagi dla kierowcy (opcjonalnie)"></div>
    <div class="card urb-pay"><div class="lbl">Twoja cena</div>
      <div class="urb-pr"><button class="ibtn" id="uMinus">−</button><input class="in" id="uPrice" type="number" inputmode="numeric" value="40" min="${d.min_price}" max="${d.max_price}"><button class="ibtn" id="uPlus">+</button></div>
      <div class="urb-wallet">💳 Na koncie masz <b>${zl(d.wallet)}</b></div>
      <details class="urb-info"><summary>ℹ️ Jak liczymy cenę?</summary><p class="hint">Płacisz z góry tę kwotę. W trasie działa taksometr z gry (start 15 zł + 30 zł/km + 2 zł/min, razy kategoria) – jeśli naliczy więcej, dopłata pobierze się na końcu.</p></details></div>
    <div class="err" id="uErr"></div>
    <div class="urb-cta"><button class="btn urb-go" id="uOrder">🚕 Zamów przejazd</button></div>`;
  const pr = $("#uPrice", box);
  let cat = "x";
  const catOf = id => d.categories.find(c => c.id === id) || d.categories[0];
  let pickedB = null;
  const priceFor = id => Math.min(d.max_price, Math.max(d.min_price, Math.round(urbPrice($("#uFrom", box).value, $("#uTo", box).value, pickedB) * catOf(id).mult / 5) * 5));
  const cta = () => { $("#uOrder", box).innerHTML = `🚕 Zamów ${esc(catOf(cat).name)} · ${zl(+pr.value || 0)}`; };
  const auto = () => {
    pr.value = priceFor(cat);
    $$("[data-cp]", box).forEach(el => { el.textContent = zl(priceFor(el.dataset.cp)); });
    $$("[data-cat]", box).forEach(b => b.classList.toggle("on", b.dataset.cat === cat));
    cta();
  };
  $$("[data-cat]", box).forEach(b => b.onclick = () => { cat = b.dataset.cat; auto(); });
  const freeCars = (d.cars || []).filter(c => !c.busy);
  const pickDest = (x, y) => {
    const c = nearestKod(x, y);
    pickedB = {x, y}; $("#uTo", box).value = c ? "Kod " + c : "📍 Punkt na mapie";
    auto(); om.redraw({points: pts(), focusCars: false});
    toast("Urban RP", c ? `Cel: kod pocztowy ${c}` : "Cel zaznaczony na mapie", "📮", "#f5c518");
  };
  const om = urbMap($("#uMap", box), {cars: freeCars, focusCars: true, height: 190, onPick: pickDest, pickTip: "👆 Stuknij mapę, żeby wybrać cel"});
  const pts = () => { const a = placeXY($("#uFrom", box).value), b = pickedB || placeXY($("#uTo", box).value);
    return [...(a ? [{...a, kind: "a"}] : []), ...(b ? [{...b, kind: "b"}] : [])]; };
  $("#uTo", box).oninput = () => { pickedB = null; };
  $("#uFrom", box).onchange = $("#uTo", box).onchange = () => { auto(); const p = pts(); om.redraw({points: p, focusCars: !p.length, reset: true}); };
  auto();
  $("#uMinus", box).onclick = () => { pr.value = Math.max(d.min_price, (+pr.value || 0) - 5); cta(); };
  $("#uPlus", box).onclick = () => { pr.value = Math.min(d.max_price, (+pr.value || 0) + 5); cta(); };
  pr.oninput = cta;
  $$("[data-qd]", box).forEach(b => b.onclick = () => {
    $("#uTo", box).value = b.dataset.qd; pickedB = null;
    $$("[data-qd]", box).forEach(x => x.classList.toggle("on", x === b));
    $("#uTo", box).onchange();
  });
  let fromGame = false;
  $("#uGame", box).onclick = () => {
    fromGame = !fromGame; $("#uGame", box).classList.toggle("on", fromGame);
    $("#uFrom", box).value = fromGame ? "📍 Tu, gdzie stoję w grze" : ""; $("#uFrom", box).readOnly = fromGame; auto();
  };
  $("#uOrder", box).onclick = async () => {
    $("#uOrder", box).disabled = true;
    try {
      const A = fromGame ? null : placeXY($("#uFrom", box).value), B = pickedB || placeXY($("#uTo", box).value);
      await api("/api/taxi/zamow", {body: {from_game: fromGame, pickup: fromGame ? "" : $("#uFrom", box).value, dest: $("#uTo", box).value, note: $("#uNote", box).value, price: +pr.value, category: cat,
        pickup_x: A && A.x, pickup_y: A && A.y, dest_x: B && B.x, dest_y: B && B.y}});
      toast("Urban RP", "Szukamy kierowcy…", "🚕", "#f5c518"); appUrban("jedz");
    } catch (e) { $("#uErr", box).textContent = e.message; $("#uOrder", box).disabled = false; }
  };
}
function urbDriver(box, d) {
  const m = d.me;
  box.innerHTML = `<div class="card urb-duty ${m.on_duty ? "on" : ""}"><div class="urb-duty-dot"></div><div class="grow"><b>${m.on_duty ? "Jesteś na służbie" : "Jesteś poza służbą"}</b><small>${m.on_duty ? "Dostajesz zlecenia z całego miasta" : "Włącz, żeby dostawać zlecenia"}</small></div>
      <button class="tgl ${m.on_duty ? "on" : ""}" id="uDuty"><i></i></button></div>
    <div class="kb-stats urb-stats"><div><i>🚕</i><b>${m.rides}</b><span>kursów</span></div><div><i>💰</i><b class="kb-up">${zl(m.earned)}</b><span>zarobione</span></div><div><i>⭐</i><b>${m.rating || "–"}</b><span>ocena</span></div></div>
    <details class="card urb-car" ${m.car && m.plate ? "" : "open"}><summary>🚗 Twoje auto: <b>${esc(m.car || "nie ustawione")}</b> ${m.plate ? `<span class="urb-plate">${esc(m.plate)}</span>` : ""}</summary>
      <input class="in" id="uCar" maxlength="40" placeholder="Auto (np. Toyota Prius, czarna)" value="${esc(m.car)}" style="margin-top:10px">
      <input class="in" id="uPlate" maxlength="12" placeholder="Tablica (np. KR 12345)" value="${esc(m.plate)}">
      <button class="btn sec" id="uSaveCar">Zapisz auto</button></details>
    ${d.job ? `<div class="lbl">Twój kurs</div>${urbRideCard(d.job, true)}` : `<div class="lbl">📍 Twoja pozycja na mapie</div>
      <div class="card urb-pos"><div id="uPosMap" class="urb-mapbox"></div>
      <div class="urb-in"><input class="in" id="uPosPl" list="urbPl2" placeholder="…albo wpisz miejsce (np. Kazimierz)" style="margin:8px 0 0"><datalist id="urbPl2">${PLACES.map(p => `<option value="${esc(p.name)}">`).join("")}</datalist></div>
      <p class="hint" style="margin:6px 0 0">${m.pos ? "Pasażerowie widzą Twoją taksówkę na mapie, gdy jesteś na służbie." : "Ustaw, gdzie jesteś – pasażerowie zobaczą Twoją taksówkę na mapie."}</p></div>`}
    <div class="lbl">🔎 Kody pocztowe</div>
    <div class="card ukod"><div class="ukod-in"><input class="in" id="uKodQ" inputmode="search" maxlength="20" placeholder="Wpisz kod (np. 205) albo ulicę"><button class="btn" id="uKodGo">Szukaj</button></div>
      <div id="uKodRes"><p class="hint" style="margin:6px 0 0">Wpisz kod pocztowy z gry – pokażę, gdzie jest na mapie i jak tam dojechać.</p></div></div>
    <div class="lbl urb-lbl">📋 Zlecenia czekające <i>${d.open.length}</i></div>
    ${d.open.map(r => `<div class="card urb-job"><div class="urb-job-top"><span class="urb-catline">${r.cat_emoji} ${esc(r.cat_name)}</span><b class="urb-job-pr">${zl(r.price)}</b></div>
      <div class="urb-route"><div><span class="urb-dot a"></span>${esc(r.pickup)}</div><div><span class="urb-dot b"></span>${esc(r.dest)}${urbKodTag(r)}</div></div>
      ${r.note ? `<p class="hint urb-notep">📝 ${esc(r.note)}</p>` : ""}
      <div class="urb-jf"><span>🧍 ${esc(r.passenger.name)}</span><span>🕒 ${ago(r.created_at)}</span></div>
      ${d.job || !m.on_duty ? "" : `<div class="urb-eta"><span>Przyjmij – będę za:</span><div>${[2, 5, 10].map(t => `<button data-acc="${r.id}" data-eta="${t}">${t} min</button>`).join("")}</div></div>`}</div>`).join("")
      || `<div class="empty urb-empty"><b>🚕</b>${m.on_duty ? "Na razie brak zleceń." : "Włącz służbę, żeby widzieć zlecenia."}<small>${m.on_duty ? "Gdy ktoś zamówi kurs, dostaniesz powiadomienie." : "Przełącznik jest na górze."}</small></div>`}`;
  $("#uDuty", box).onclick = async () => { try { await api("/api/taxi/sluzba", {body: {on_duty: !m.on_duty}}); appUrban("kierowca"); } catch (e) { fail(e); } };
  $("#uSaveCar", box).onclick = async () => { try { await api("/api/taxi/sluzba", {body: {car: $("#uCar", box).value, plate: $("#uPlate", box).value}}); toast("Urban RP", "Auto zapisane.", "🚗", "#f5c518"); appUrban("kierowca"); } catch (e) { fail(e); } };
  $$("[data-acc]", box).forEach(b => b.onclick = async () => {
    try { await api(`/api/taxi/${b.dataset.acc}/przyjmij`, {body: {eta: +b.dataset.eta}}); sfx.ok(); toast("Urban RP", "Kurs przyjęty – jedź po pasażera!", "🚕", "#f5c518"); appUrban("kierowca"); } catch (e) { fail(e); appUrban("kierowca"); }
  });
  urbKod(box);
  if (d.job) urbBindRide(box, d.job, true);
  else {
    const sig = d.open.map(r => r.id).join(",");
    const anchor = box.firstElementChild;
    const iv = setInterval(async () => {
      if (!anchor || !anchor.isConnected || S.app !== "urban") return clearInterval(iv);
      try {
        const x = await api("/api/taxi");
        if (!anchor.isConnected) return clearInterval(iv);
        if (x.open.map(r => r.id).join(",") !== sig || !!x.job !== !!d.job) { clearInterval(iv); appUrban("kierowca"); return; }
        const mine = (x.cars || []).find(c => c.mine && c.gps);
        if (mine && window._urbPm) window._urbPm.redraw({points: [{x: mine.x, y: mine.y, kind: "me"}, ...(window._urbJobs || [])]});
      } catch (e) { /* spróbujemy za chwilę */ }
    }, 5000);
  }
  if (!d.job && $("#uPosMap", box)) {
    const setPos = async (x, y) => {
      try { await api("/api/taxi/pozycja", {body: {x, y}}); m.pos = {x, y}; pm.redraw({points: [{x, y, kind: "me"}, ...jobs]}); toast("Urban RP", "Pozycja: okolice " + nearestPlace(x, y).name, "📍", "#f5c518"); }
      catch (e) { fail(e); }
    };
    const jobs = d.open.filter(r => r.pickup_x != null).map(r => ({x: r.pickup_x, y: r.pickup_y, kind: "a"}));
    const gpsMe = (d.cars || []).find(c => c.mine && c.gps);
    const start = gpsMe ? {x: gpsMe.x, y: gpsMe.y} : m.pos;
    const pm = urbMap($("#uPosMap", box), {points: [...(start ? [{...start, kind: "me"}] : []), ...jobs], onPick: gpsMe ? null : setPos, height: 200});
    window._urbPm = pm; window._urbJobs = jobs;
    if (gpsMe) { $("#uPosPl", box).closest(".urb-in").remove(); $(".urb-pos .hint", box).innerHTML = "🛰️ <b>GPS z gry działa</b> – Twoja taksówka jest na mapie tam, gdzie jesteś w ER:LC."; }
    $("#uPosPl", box).onchange = () => { const q = placeXY($("#uPosPl", box).value); if (q) { setPos(q.x, q.y); pm.redraw({reset: true}); } };
  }
}
function urbKod(box) {
  const inp = $("#uKodQ", box), res = $("#uKodRes", box);
  if (!inp) return;
  let follow = null, iv = null, auto = true;
  const card = (r, i) => {
    const n = r.nav;
    const dist = n ? (n.meters >= 1000 ? (n.meters / 1000).toFixed(1).replace(".", ",") + " km" : n.meters + " m") : "";
    return `<div class="ukod-r ${follow === r.code ? "on" : ""}">
      <div class="ukod-top"><div class="ukod-code">📮 ${esc(r.code)}${r.manual ? `<small class="ukod-man">zaznaczony ręcznie</small>` : ""}</div>
        ${n ? `<div class="ukod-nav">${r.here || n.arrived ? "📍" : `<svg viewBox="0 0 40 40" style="transform:rotate(${n.relative != null ? n.relative : n.bearing}deg)"><path d="M20 3 L34 35 L20 27 L6 35 Z" fill="#ffd84d" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></svg>`}
          <div><b>${r.here ? "Jesteś tu" : dist}</b><small>${r.here ? "w tym kodzie" : n.relative != null ? urbTurn(n.relative) : "na " + esc(n.compass)}</small></div></div>` : ""}</div>
      ${r.streets.length ? `<div class="ukod-st">🛣️ ${r.streets.map(esc).join(" · ")}</div>` : r.on_map ? `<div class="ukod-st">🗺️ Kod z mapy ER:LC${n ? "" : " · wejdź do gry, a pokażę drogę"}</div>` : ""}
      ${r.route ? urbRoute(r.route) : ""}
      ${r.map ? `<div class="urb-mapbox" data-kodmap="${i}"></div>` : `<p class="hint" style="margin:4px 0 0">${n ? "" : "Wejdź do gry, żeby zobaczyć odległość i kierunek."}</p>`}
      ${n && !r.here ? `<button class="btn sec" data-follow="${esc(r.code)}">${follow === r.code ? "⏹️ Przestań prowadzić" : "🧭 Prowadź mnie tam"}</button>` : ""}</div>`;
  };
  const show = (d, q) => {
    if (!res.isConnected) return;
    if (!d.results.length) {
      const code = q.toUpperCase();
      res.innerHTML = `<div class="ukod-miss"><b>📮 Kodu ${esc(code)} nie ma na mapie ER:LC</b><small>Bot zna ${d.known} kodów (wszystkie z mapy i te poznane w grze). Sprawdź numer – gdy ktoś stanie w nowym kodzie, bot od razu go zapamięta.</small></div>
        ${d.similar.length ? `<div class="lbl" style="margin-top:10px">📍 Najbliższe znane numery – ${esc(code)} jest pewnie w ich okolicy</div>` + d.similar.map(card).join("") : ""}
        ${d.can_mark && /^[\w-]+$/.test(code) ? `<button class="btn sec" id="uKodMark" style="margin-top:10px">📌 Wiem, gdzie jest ${esc(code)} – zaznaczę na mapie</button><div id="uKodPick"></div>` : ""}`;
      d.similar.forEach((r, i) => { const mb = $(`[data-kodmap="${i}"]`, res); if (mb) urbMap(mb, {points: [{...r.map, kind: "b"}], height: 150}); });
      $$("[data-follow]", res).forEach(b => b.onclick = () => { inp.value = b.dataset.follow; follow = b.dataset.follow; clearInterval(iv); iv = setInterval(() => { if (!res.isConnected) return clearInterval(iv); run(true); }, 3000); run(true); });
      const mk = $("#uKodMark", res);
      if (mk) mk.onclick = () => {
        mk.hidden = true;
        $("#uKodPick", res).innerHTML = `<p class="hint" style="margin:8px 0 4px">Stuknij na mapie miejsce kodu <b>${esc(code)}</b>:</p><div class="urb-mapbox" id="uKodPm"></div>`;
        urbMap($("#uKodPm", res), {points: [], height: 240, onPick: async (x, y) => {
          try { await api("/api/taxi/kod", {body: {code, x, y}}); sfx.ok(); toast("Kody pocztowe", `Zapisano kod ${code}. Gra poprawi go, gdy ktoś tam stanie.`, "📮", "#f5c518"); run(); }
          catch (e) { fail(e); }
        }});
      };
      return;
    }
    if (!follow && auto && d.in_game && d.results[0] && (d.results.length === 1 || d.results[0].code === q.toUpperCase()) && !d.results[0].here) {
      follow = d.results[0].code; auto = false;  // jeden pasujący kod: prowadzimy od razu, bez klikania
      clearInterval(iv); iv = setInterval(() => { if (!res.isConnected) return clearInterval(iv); run(true); }, 2500);
    }
    const list = follow ? d.results.filter(r => r.code === follow) : d.results;
    res.innerHTML = (d.my_code ? `<p class="hint" style="margin:6px 0">Jesteś teraz w kodzie <b>${esc(d.my_code)}</b></p>` : "") + list.map(card).join("");
    if (follow && list[0] && list[0].nav) {
      const r0 = list[0];
      voiceGuide(S.voiceKod = S.voiceKod || new Set(), {...r0.nav, available: true, arrived: !!(r0.here || r0.nav.arrived), route: r0.route}, "kod" + r0.code);
    }
    list.forEach((r, i) => {
      const mb = $(`[data-kodmap="${i}"]`, res); if (!mb) return;
      const pts = [...(d.me_map && r.route ? [{...d.me_map, kind: "car"}] : []), {...r.map, kind: "b"}];
      urbMap(mb, {points: pts, route: r.route && r.route.line || null, height: r.route ? 190 : 150});
    });
    $$("[data-follow]", res).forEach(b => b.onclick = () => {
      follow = follow === b.dataset.follow ? null : b.dataset.follow;
      clearInterval(iv);
      if (follow) { inp.value = follow; iv = setInterval(() => { if (!res.isConnected) return clearInterval(iv); run(true); }, 2500); }
      run(true);
    });
  };
  const run = async quiet => {
    const q = inp.value.trim();
    if (!q) return;
    try { show(await api("/api/taxi/kod?q=" + encodeURIComponent(q) + (follow ? "&trasa=" + encodeURIComponent(follow) : "")), q); } catch (e) { if (!quiet) fail(e); }
  };
  $("#uKodGo", box).onclick = () => { follow = null; auto = true; clearInterval(iv); run(); };
  inp.onkeydown = e => { if (e.key === "Enter") { follow = null; auto = true; clearInterval(iv); run(); } };
}
function onTaxiEvent(e) {
  if (e.kind === "taken") { if (S.app === "urban" && urbTab === "kierowca") appUrban(); return; }
  const titles = {new: "🚕 Nowe zlecenie", accepted: "🚕 Kierowca przyjął kurs", na_miejscu: "🚕 Kierowca na miejscu", w_trasie: "🚕 W trasie",
    done: "🏁 Kurs zakończony", cancelled: "Kurs anulowany", expired: "Brak kierowcy", rated: "⭐ Nowa ocena",
    auto_start: "🚕 Taksometr ruszył sam", auto_done: "🏁 Kurs zakończony sam", left: "🚪 Pasażer wysiadł", arrived: "📍 Na miejscu"};
  if (["new", "na_miejscu"].includes(e.kind)) say(titles[e.kind] + ". " + e.text);
  else if (["auto_start", "auto_done", "left"].includes(e.kind)) say(e.text);
  if (e.kind === "new" || e.kind === "na_miejscu") { tone([880, 1175, 880], .12); if (navigator.vibrate) navigator.vibrate([200, 100, 200]); }
  toast(titles[e.kind] || "Urban RP", e.text, "🚕", "#f5c518", () => { openApp("urban"); appUrban(["new", "cancelled", "rated", "auto_start", "auto_done", "left", "arrived"].includes(e.kind) ? "kierowca" : "jedz"); });
  if (S.app === "urban") appUrban();
}

/* ---------- Pomoc drogowa: laweta, naprawy, odśnieżanie od kilometra ---------- */
let rdTab = "wezwij";
const RD_STEPS = [["nowe", "Zgłoszone"], ["przyjete", "Jedzie"], ["na_miejscu", "Na miejscu"], ["zakonczone", "Gotowe"]];
const km2 = v => (+v || 0).toFixed(2).replace(".", ",");
async function appDrogowa(tab) {
  if (tab) rdTab = tab;
  const body = appShell("Pomoc drogowa", {cls: "rd", titleHtml: `<span class="rd-logo">🚛 Pomoc<b>Drogowa</b></span>`});
  let d;
  try { d = await api("/api/drogowa"); } catch (e) { body.innerHTML = `<div class="empty"><b>⚠️</b>${esc(e.message)}</div>`; return; }
  if (S.app !== "drogowa") return;
  if (!d.worker && rdTab === "praca") rdTab = "wezwij";
  const tabs = [["wezwij", "🆘 Wezwij pomoc"], ...(d.worker ? [["praca", "🚛 Praca" + (d.open.length ? ` (${d.open.length})` : "")]] : [])];
  body.innerHTML = `<div class="tabs urb-tabs">${tabs.map(([k, n]) => `<button class="${rdTab === k ? "on" : ""}" data-rt="${k}">${n}</button>`).join("")}</div><div id="rdBody"></div>`;
  $$("[data-rt]", body).forEach(b => b.onclick = () => appDrogowa(b.dataset.rt));
  const box = $("#rdBody");
  if (rdTab === "praca") rdWork(box, d); else rdCall(box, d);
  // samo się odświeża: status zlecenia, nowe zlecenia, licznik odśnieżania
  const sig = JSON.stringify([d.order && d.order.status, d.job && d.job.status, (d.open || []).map(j => j.id)]);
  const anchor = box.firstElementChild || box;
  const iv = setInterval(async () => {
    if (!anchor.isConnected || S.app !== "drogowa") return clearInterval(iv);
    try {
      const x = await api("/api/drogowa");
      if (!anchor.isConnected) return clearInterval(iv);
      if (JSON.stringify([x.order && x.order.status, x.job && x.job.status, (x.open || []).map(j => j.id)]) !== sig || !!x.shift !== !!d.shift) { clearInterval(iv); appDrogowa(); return; }
      if (x.shift) rdShiftBox(x.shift, x.rates);
      if (x.job) rdJobLive(x.job);
    } catch (e) { /* za chwilę */ }
  }, 4000);
}
function rdSteps(st) {
  const idx = st === "holuje" ? 2 : RD_STEPS.findIndex(s => s[0] === st);
  return `<div class="urb-steps rd-steps">${RD_STEPS.map((s, i) => `<i class="${i <= idx ? "on" : ""}"></i>`).join("")}</div>`;
}
function rdCall(box, d) {
  const o = d.order;
  if (o) {
    box.innerHTML = `<div class="card rd-order"><div class="urb-catline rd-cat">${o.emoji} ${esc(o.kind_name)}</div>
      <div class="rd-st">${esc(o.status_text)}</div>${rdSteps(o.status)}
      <div class="rd-place">📍 ${esc(o.place.replace(/^📍\s*/, ""))}</div>${o.note ? `<p class="hint">📝 ${esc(o.note)}</p>` : ""}
      ${o.worker ? `<div class="urb-who"><div class="av">🚛</div><div class="grow"><b>${esc(o.worker)}</b><div class="t2">Pomoc drogowa</div></div>
        ${o.worker_number ? `<button class="ibtn" data-rdcall="${esc(o.worker_number)}">📞</button>` : ""}</div>` : `<p class="hint">⏳ Czekamy, aż ktoś z pomocy drogowej przyjmie zgłoszenie…</p>`}
      ${o.status === "holuje" ? `<div class="rd-meter"><span>🚛 Holowanie</span><b>${km2(o.tow_km)} km</b><small>${zl(o.tow_fee)} · ${zl(d.rates.tow_km)}/km</small></div>` : ""}
      <p class="hint">Zapłacono ${zl(o.price)}${o.tow ? ` · holowanie dopłacasz ${zl(d.rates.tow_km)} za każdy km` : ""}</p>
      ${["nowe", "przyjete"].includes(o.status) ? `<button class="btn sec" id="rdCancel">Anuluj (zwrot pieniędzy)</button>` : ""}</div>`;
    const c = $("#rdCancel", box);
    if (c) c.onclick = async () => { try { await api(`/api/drogowa/${o.id}/anuluj`, {body: {}}); toast("Pomoc drogowa", "Anulowano, pieniądze wróciły.", "🚛", "#ffb300"); appDrogowa(); } catch (e) { fail(e); } };
    $$("[data-rdcall]", box).forEach(b => b.onclick = () => dial(b.dataset.rdcall));
    return;
  }
  let kind = d.kinds[0].id;
  box.innerHTML = `<div class="rd-hero"><b>Auto stanęło?</b><span>Laweta, mechanik, paliwo – przyjedziemy do Ciebie.</span></div>
    <div class="urb-cats">${d.kinds.map(k => `<button class="urb-cat rd-k ${k.id === kind ? "on" : ""}" data-rk="${k.id}"><b>${k.emoji}</b><span>${esc(k.name)}</span><i>${zl(k.price)}</i>
      <small>${k.tow ? `+ ${zl(d.rates.tow_km)}/km holowania` : "stała cena"}</small></button>`).join("")}</div>
    <button class="btn sec" id="rdGame">📍 Jestem w grze – weź moją pozycję</button>
    <input class="in" id="rdPlace" maxlength="80" placeholder="…albo wpisz, gdzie stoisz (np. ul. Wielicka 12)">
    <input class="in" id="rdNote" maxlength="200" placeholder="Co się stało? (np. przebita opona, czarne BMW)">
    <button class="btn rd-go" id="rdOrder">🆘 Wezwij pomoc drogową</button>
    <p class="hint">Na koncie: ${zl(d.wallet)}. Płacisz od razu, a gdy nikt nie przyjmie zlecenia – pieniądze wracają.</p>`;
  $$("[data-rk]", box).forEach(b => b.onclick = () => { kind = b.dataset.rk; $$("[data-rk]", box).forEach(x => x.classList.toggle("on", x === b)); });
  const send = async fromGame => {
    try { await api("/api/drogowa/zamow", {body: {kind, place: $("#rdPlace", box).value, note: $("#rdNote", box).value, from_game: fromGame}}); sfx.ok(); toast("Pomoc drogowa", "Zgłoszenie wysłane!", "🚛", "#ffb300"); appDrogowa(); }
    catch (e) { fail(e); }
  };
  $("#rdOrder", box).onclick = () => send(false);
  $("#rdGame", box).onclick = () => send(true);
}
function rdShiftBox(sh, rates) {
  const el = $("#rdShift"); if (!el) return;
  el.innerHTML = `<div class="rd-meter big"><span>❄️ ODŚNIEŻANIE · LIVE</span><b>${zl(sh.earned)}</b>
    <div class="rd-row"><div><b>${km2(sh.km)}</b><small>km</small></div><div><b>${Math.floor(sh.minutes)} min</b><small>czas</small></div><div><b>${zl(rates.snow_km)}</b><small>za km</small></div></div>
    ${sh.capped ? `<small>Limit ${zl(rates.snow_cap)}/h – reszta kilometrów nie jest płatna</small>` : `<small>Jedź pługiem w drużynie DOT – liczymy prawdziwe kilometry z gry</small>`}</div>`;
}
function rdJobLive(j) {
  const el = $("#rdLive"); if (!el) return;
  const n = j.nav;
  el.innerHTML = (n ? `<div class="unav ${n.arrived ? "ok" : ""}"><div class="unav-arrow">${n.arrived ? "📍" : `<svg viewBox="0 0 40 40" style="transform:rotate(${n.relative != null ? n.relative : n.bearing}deg)"><path d="M20 3 L34 35 L20 27 L6 35 Z" fill="#ffd84d" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></svg>`}</div>
      <div class="grow"><div class="unav-d">${n.arrived ? "Jesteś na miejscu" : (n.meters >= 1000 ? (n.meters / 1000).toFixed(1).replace(".", ",") + " km" : n.meters + " m")}</div>
      <div class="unav-t">${n.arrived ? "Kliknij „Jestem na miejscu”" : n.relative != null ? urbTurn(n.relative) : "Jedź na " + esc(n.compass)}</div><div class="unav-a">📍 ${esc(n.target)}</div></div><span class="unav-live">🎮 LIVE</span></div>` : "")
    + (j.status === "holuje" ? `<div class="rd-meter big"><span>🚛 HOLOWANIE · LIVE</span><b>${km2(j.tow_km)} km</b><small>${zl(j.pay.km_fee)} za kilometry</small></div>` : "")
    + `<div class="rd-pay"><div><span>Zlecenie</span><b>${zl(j.pay.base)}</b></div><div><span>Kilometry</span><b>${zl(j.pay.km_fee)}</b></div><div><span>Premia miasta</span><b>${zl(j.pay.bonus)}</b></div><div class="t"><span>Zarobisz</span><b>${zl(j.pay.total)}</b></div></div>`;
}
function rdWork(box, d) {
  const st = d.stats, j = d.job;
  box.innerHTML = `<div class="kb-stats"><div><b>${st.jobs}</b><span>zleceń</span></div><div><b class="kb-up">${zl(st.earned)}</b><span>zarobione</span></div><div><b>${km2(st.snow_km)}</b><span>km odśnieżone</span></div></div>
    <div class="lbl">❄️ Odśnieżanie</div>
    <div class="card rd-snow">${d.shift ? `<div id="rdShift"></div><button class="btn sec" id="rdShiftT">⏹️ Zakończ zmianę i wypłać</button>`
      : `<p class="hint" style="margin:0 0 8px">Płacimy <b>${zl(d.rates.snow_km)} za każdy kilometr</b> przejechany pługiem w grze (drużyna DOT). Bot liczy trasę sam${d.in_game ? ` · jesteś w drużynie <b>${esc(d.team)}</b>` : " · wejdź do gry ER:LC"}.</p>
        <button class="btn rd-go" id="rdShiftT">❄️ Zacznij odśnieżać</button>`}</div>
    ${j ? `<div class="lbl">Twoje zlecenie</div><div class="card rd-order"><div class="urb-catline rd-cat">${j.emoji} ${esc(j.kind_name)}${j.source === "gra" ? " · 🎮 Z GRY" : ""}</div>
        <div class="rd-st">${esc(j.status_text)}</div>${rdSteps(j.status)}<div class="rd-place">📍 ${esc(j.place.replace(/^📍\s*/, ""))}</div>${j.note ? `<p class="hint">📝 ${esc(j.note)}</p>` : ""}
        <div class="urb-who"><div class="av">🧍</div><div class="grow"><b>${esc(j.caller || "Zgłaszający")}</b><div class="t2">${j.source === "gra" ? "Zgłoszenie z gry ER:LC" : "Zlecający"}</div></div>
          ${j.caller_number ? `<button class="ibtn" data-rdcall="${esc(j.caller_number)}">📞</button>` : ""}</div>
        <div id="rdLive"></div>
        ${j.status === "przyjete" ? `<button class="btn" data-rds="na_miejscu">📍 Jestem na miejscu</button>` : ""}
        ${j.status === "na_miejscu" && j.tow ? `<button class="btn" data-rds="holuje">🚛 Zaczynam holowanie (licznik km)</button>` : ""}
        ${["na_miejscu", "holuje"].includes(j.status) ? `<button class="btn ${j.status === "holuje" || !j.tow ? "" : "sec"}" id="rdFin">✅ Zakończ i odbierz zapłatę</button>` : ""}</div>` : ""}
    <div class="lbl">Zlecenia czekające (${d.open.length})</div>
    ${d.open.map(o => `<div class="card urb-job"><div class="urb-catline rd-cat">${o.emoji} ${esc(o.kind_name)}${o.source === "gra" ? " · 🎮 Z GRY" : ""}</div>
      <div class="rd-place">📍 ${esc(o.place.replace(/^📍\s*/, ""))}</div>${o.note ? `<p class="hint" style="margin:6px 0 0">📝 ${esc(o.note)}</p>` : ""}
      <div class="urb-jf"><span>🧍 ${esc(o.caller || "–")} · ${ago(o.created_at)}</span><b class="kb-up">${zl((o.source === "gra" ? d.rates.game_job : o.price) + d.rates.bonus)}${o.tow ? " + km" : ""}</b></div>
      ${j || o.own ? "" : `<button class="btn" data-rda="${o.id}">🚛 Przyjmij zlecenie</button>`}</div>`).join("")
      || `<div class="empty"><b>🚛</b>Brak zleceń. Dostaniesz powiadomienie, gdy ktoś wezwie pomoc.</div>`}
    <p class="hint">💰 Stawki: holowanie ${zl(d.rates.tow_km)}/km · premia miasta ${zl(d.rates.bonus)} za każde zlecenie · zgłoszenie z gry ${zl(d.rates.game_job)} · odśnieżanie ${zl(d.rates.snow_km)}/km</p>`;
  if (d.shift) rdShiftBox(d.shift, d.rates);
  if (j) rdJobLive(j);
  $("#rdShiftT", box).onclick = async () => {
    try {
      const r = await api("/api/drogowa/odsniezanie", {body: {on: !d.shift}});
      if (d.shift) { sfx.ok(); toast("Odśnieżanie", `${km2(r.shift.km)} km · +${zl(r.shift.earned)} na konto`, "❄️", "#1e90ff"); }
      else toast("Odśnieżanie", "Zmiana start! Jedź pługiem – kilometry liczą się same.", "❄️", "#1e90ff");
      appDrogowa("praca");
    } catch (e) { fail(e); }
  };
  $$("[data-rda]", box).forEach(b => b.onclick = async () => { try { await api(`/api/drogowa/${b.dataset.rda}/przyjmij`, {body: {}}); sfx.ok(); toast("Pomoc drogowa", "Zlecenie przyjęte – jedź!", "🚛", "#ffb300"); appDrogowa("praca"); } catch (e) { fail(e); appDrogowa("praca"); } });
  $$("[data-rds]", box).forEach(b => b.onclick = async () => { try { await api(`/api/drogowa/${j.id}/status`, {body: {status: b.dataset.rds}}); appDrogowa("praca"); } catch (e) { fail(e); } });
  const f = $("#rdFin", box);
  if (f) f.onclick = async () => { try { const r = await api(`/api/drogowa/${j.id}/zakoncz`, {body: {}}); sfx.ok(); toast("Pomoc drogowa", `Zlecenie zakończone · +${zl(r.pay.total)}`, "💰", "#16a34a"); appDrogowa("praca"); } catch (e) { fail(e); } };
  $$("[data-rdcall]", box).forEach(b => b.onclick = () => dial(b.dataset.rdcall));
}
function onRoadEvent(e) {
  if (e.kind === "taken") { if (S.app === "drogowa") appDrogowa(); return; }
  const titles = {new: "🚛 Nowe zlecenie", accepted: "🚛 Pomoc w drodze", na_miejscu: "🚛 Pomoc na miejscu", holuje: "🚛 Holowanie",
    done: "✅ Zlecenie zakończone", cancelled: "Zlecenie anulowane", expired: "Brak pomocy drogowej", shift_end: "❄️ Koniec odśnieżania"};
  if (e.kind === "new") { tone([660, 880, 660], .12); if (navigator.vibrate) navigator.vibrate([200, 100, 200]); }
  toast(titles[e.kind] || "Pomoc drogowa", e.text, "🚛", "#ffb300", () => { openApp("drogowa"); appDrogowa(["new", "cancelled", "shift_end"].includes(e.kind) ? "praca" : "wezwij"); });
  if (S.app === "drogowa") appDrogowa();
}

/* ---------- Muzyka: prawdziwe stacje radiowe (najpierw krakowskie) ---------- */
const STATIONS = [
  {id: "rmffm", name: "RMF FM", tag: "Kraków · hity", color: "#f5a623", icon: "📻", url: "https://rs202-krk.rmfstream.pl/rmf_fm", krk: true},
  {id: "rkrakow", name: "Radio Kraków", tag: "Kraków · informacje i muzyka", color: "#d81e2c", icon: "🐉", url: "https://stream3.nadaje.com:9117/radiokrakow", krk: true},
  {id: "rkkultura", name: "Radio Kraków Kultura", tag: "Kraków · kultura", color: "#7b3fbf", icon: "🎭", url: "https://stream4.nadaje.com:9777/RKKultura", krk: true},
  {id: "offradio", name: "Offradio Kraków", tag: "Kraków · alternatywa", color: "#1c1c1c", icon: "🎧", url: "https://stream4.nadaje.com:13333/offradiokrakow", krk: true},
  {id: "maxxxkrk", name: "RMF MAXX Kraków", tag: "Kraków · dance", color: "#e6007e", icon: "💃", url: "https://rs102-krk.rmfstream.pl/MAXXXKRA", krk: true},
  {id: "eskakrk", name: "Radio Eska Kraków", tag: "Kraków · pop", color: "#00a0e3", icon: "⭐", url: "https://ic1.smcdn.pl/2070-1.mp3", krk: true},
  {id: "eska2krk", name: "Eska2 Kraków", tag: "Kraków · pop", color: "#0072bc", icon: "✨", url: "https://ic2.smcdn.pl/1070-1.mp3", krk: true},
  {id: "pluskrk", name: "Radio Plus Kraków", tag: "Kraków · przeboje", color: "#2e8b57", icon: "➕", url: "https://ic2.smcdn.pl/4070-1.mp3", krk: true},
  {id: "rockkrk", name: "Rock Radio Kraków", tag: "Kraków · rock", color: "#444", icon: "🎸", url: "https://radiostream.pl/tuba9000-1.mp3", krk: true},
  {id: "beatcity", name: "Beat City Kraków", tag: "Kraków · klub", color: "#ff6a00", icon: "🔊", url: "https://radio.beatcity.pl/listen/beat_city_krakow/radio.mp3", krk: true},
  {id: "zet", name: "Radio ZET", tag: "Polska · hity", color: "#e30613", icon: "🔴", url: "https://r.dcs.redcdn.pl/sc/o2/Eurozet/live/audio.livx?audio=5"},
  {id: "r357", name: "Radio 357", tag: "Polska · muzyka i rozmowy", color: "#111", icon: "3️⃣", url: "https://stream.radio357.pl/"},
  {id: "anty", name: "Antyradio", tag: "Polska · rock", color: "#b31b1b", icon: "🤘", url: "https://n-4-2.dcs.redcdn.pl/sc/o2/Eurozet/live/antyradio.livx?audio=5"},
  {id: "classic", name: "RMF Classic", tag: "Polska · muzyka filmowa", color: "#6b4f2a", icon: "🎻", url: "https://rs201-krk.rmfstream.pl/rmf_classic"},
  {id: "vox", name: "VOX FM", tag: "Polska · disco", color: "#ffcc00", icon: "🪩", url: "https://ic2.smcdn.pl/3990-1.aac"},
  {id: "zlote", name: "Złote Przeboje", tag: "Polska · klasyki", color: "#c9a227", icon: "🏅", url: "https://radiostream.pl/tuba8928-1.mp3"},
  {id: "melo", name: "Meloradio", tag: "Polska · spokojnie", color: "#e86aa6", icon: "🌸", url: "https://ml01.cdn.eurozet.pl/mel-net.mp3"},
];
const MUS = {audio: null, st: null, state: "stop", sleep: null, sleepAt: 0};
let musFav = []; try { musFav = JSON.parse(localStorage.getItem("krp_mus_fav")) || []; } catch {}
function musVolume() { return Math.max(0, Math.min(1, (S.settings.volume ?? 70) / 100)); }
function musPlay(st) {
  if (S.air) return fail(new Error("✈️ Tryb samolotowy – brak sieci"));
  if (!MUS.audio) {
    MUS.audio = new Audio(); MUS.audio.preload = "none";
    MUS.audio.addEventListener("playing", () => { MUS.state = "play"; musRefresh(); });
    MUS.audio.addEventListener("waiting", () => { if (MUS.st) { MUS.state = "load"; musRefresh(); } });
    MUS.audio.addEventListener("error", () => { if (!MUS.st) return; toast("Muzyka", `Nie udało się połączyć z ${MUS.st.name}. Spróbuj innej stacji.`, "🎵", "#ff2d55"); musStop(); });
  }
  MUS.st = st; MUS.state = "load";
  MUS.audio.src = st.url; MUS.audio.volume = musVolume();
  MUS.audio.play().catch(() => { MUS.state = "stop"; musRefresh(); });
  localStorage.setItem("krp_mus_last", st.id);
  if ("mediaSession" in navigator) {
    try {
      navigator.mediaSession.metadata = new MediaMetadata({title: st.name, artist: st.tag, album: "TelefonKrakowRP"});
      navigator.mediaSession.setActionHandler("pause", () => musStop());
      navigator.mediaSession.setActionHandler("stop", () => musStop());
      navigator.mediaSession.setActionHandler("play", () => musPlay(st));
      navigator.mediaSession.setActionHandler("nexttrack", () => musStep(1));
      navigator.mediaSession.setActionHandler("previoustrack", () => musStep(-1));
    } catch {}
  }
  musRefresh();
}
function musStop() {
  if (MUS.audio) { MUS.audio.pause(); MUS.audio.removeAttribute("src"); MUS.audio.load(); }
  MUS.state = "stop"; MUS.st = null; clearTimeout(MUS.sleep); MUS.sleep = null; musRefresh();
}
function musStep(dir) {
  const list = STATIONS, i = Math.max(0, list.findIndex(x => MUS.st && x.id === MUS.st.id));
  musPlay(list[(i + dir + list.length) % list.length]);
}
function musRefresh() {
  drawStatus();
  if (S.app === "muzyka") musDraw();
  const mini = $("#homeMini"); if (mini) mini.innerHTML = musMiniHtml(), musBindMini(mini);
}
function musMiniHtml() {
  if (!MUS.st) return "";
  return `<div class="mus-mini"><div class="mus-mi" style="background:${MUS.st.color}">${MUS.st.icon}</div><div class="grow" data-open-mus><b>${esc(MUS.st.name)}</b><small>${MUS.state === "load" ? "Łączenie…" : "● Na żywo"}</small></div>
    <button class="ibtn" data-mus-stop>⏹</button></div>`;
}
function musBindMini(el) {
  const o = el.querySelector("[data-open-mus]"); if (o) o.onclick = () => openApp("muzyka");
  const b = el.querySelector("[data-mus-stop]"); if (b) b.onclick = e => { e.stopPropagation(); musStop(); };
}
function appMuzyka() { appShell("Muzyka", {cls: "mus", titleHtml: `<span class="mus-logo">🎵 Muzyka</span>`}); musDraw(); }
function musDraw() {
  const body = $("#body"); if (!body) return;
  const st = MUS.st, keep = body.scrollTop;
  const row = x => `<button class="mus-row ${st && st.id === x.id ? "on" : ""}" data-st="${x.id}"><div class="mus-ic" style="background:${x.color}">${x.icon}</div>
    <div class="grow"><b>${esc(x.name)}</b><small>${esc(x.tag)}</small></div>${st && st.id === x.id ? `<span class="mus-eq ${MUS.state === "play" ? "go" : ""}"><i></i><i></i><i></i></span>` : ""}
    <span class="mus-fav ${musFav.includes(x.id) ? "on" : ""}" data-fav="${x.id}">${musFav.includes(x.id) ? "★" : "☆"}</span></button>`;
  const favs = STATIONS.filter(x => musFav.includes(x.id));
  body.innerHTML = `<div class="mus-now" style="--c:${st ? st.color : "#2a2f3a"}">
      <div class="mus-art">${st ? st.icon : "🎵"}</div>
      <div class="mus-tt"><b>${st ? esc(st.name) : "Wybierz stację"}</b><small>${st ? (MUS.state === "load" ? "Łączenie ze stacją…" : "● NA ŻYWO · " + esc(st.tag)) : "Prawdziwe radio z Krakowa i z Polski"}</small></div>
      <div class="mus-ctl"><button data-step="-1">⏮</button><button class="mus-pp" id="musPP">${st ? "⏹" : "▶"}</button><button data-step="1">⏭</button></div>
      <div class="mus-vol"><span>🔈</span><input type="range" min="0" max="100" id="musVol" value="${S.settings.volume ?? 70}"><span>🔊</span></div>
      <div class="mus-sleep">${[0, 15, 30, 60].map(m => `<button data-sleep="${m}" class="${(MUS.sleep ? Math.round((MUS.sleepAt - Date.now()) / 60000) : 0) && m && Math.abs(Math.round((MUS.sleepAt - Date.now()) / 60000) - m) < 1 ? "on" : ""}">${m ? m + " min" : "😴 Wyłącznik"}</button>`).join("")}</div>
    </div>
    ${favs.length ? `<div class="lbl">⭐ Ulubione</div><div class="card mus-list">${favs.map(row).join("")}</div>` : ""}
    <div class="lbl">🐉 Kraków</div><div class="card mus-list">${STATIONS.filter(x => x.krk).map(row).join("")}</div>
    <div class="lbl">🇵🇱 Polska</div><div class="card mus-list">${STATIONS.filter(x => !x.krk).map(row).join("")}</div>
    <p class="hint" style="text-align:center">Radio gra dalej, gdy wyjdziesz z aplikacji. Prawdziwe stacje na żywo z internetu.</p>`;
  body.scrollTop = keep;
  $$("[data-st]", body).forEach(b => b.onclick = e => {
    if (e.target.closest("[data-fav]")) return;
    const x = STATIONS.find(y => y.id === b.dataset.st);
    if (MUS.st && MUS.st.id === x.id) musStop(); else musPlay(x);
  });
  $$("[data-fav]", body).forEach(b => b.onclick = e => {
    e.stopPropagation(); const id = b.dataset.fav;
    musFav = musFav.includes(id) ? musFav.filter(f => f !== id) : [...musFav, id];
    localStorage.setItem("krp_mus_fav", JSON.stringify(musFav)); musDraw();
  });
  $("#musPP").onclick = () => {
    if (MUS.st) return musStop();
    const last = STATIONS.find(x => x.id === localStorage.getItem("krp_mus_last")) || STATIONS[0];
    musPlay(last);
  };
  $$("[data-step]", body).forEach(b => b.onclick = () => musStep(+b.dataset.step));
  let vt;
  $("#musVol").oninput = e => { S.settings.volume = +e.target.value; if (MUS.audio) MUS.audio.volume = musVolume(); clearTimeout(vt); vt = setTimeout(() => saveSettings({volume: S.settings.volume}), 500); };
  $$("[data-sleep]", body).forEach(b => b.onclick = () => {
    clearTimeout(MUS.sleep); MUS.sleep = null;
    const m = +b.dataset.sleep;
    if (m) { MUS.sleepAt = Date.now() + m * 60000; MUS.sleep = setTimeout(() => { musStop(); toast("Muzyka", "Wyłącznik czasowy zatrzymał radio. Dobranoc! 😴", "🎵", "#8a1fd1"); }, m * 60000); toast("Muzyka", `Radio wyłączy się za ${m} min.`, "😴", "#8a1fd1"); }
    musDraw();
  });
}

/* ---------- mObywatel + przełączanie postaci ---------- */
let mobTimer = null;
async function appMobywatel() {
  const body = appShell("mObywatel", {cls: "mob", titleHtml: `<span class="mob-logo"><b>m</b>Obywatel</span>`});
  body.innerHTML = `<div class="empty"><div class="spin"></div></div>`;
  let d;
  try { d = await api("/api/mobywatel"); } catch (e) { body.innerHTML = `<div class="empty"><b>⚠️</b>${esc(e.message)}</div>`; return; }
  if (S.app !== "mobywatel") return;
  clearInterval(mobTimer);
  S.cleanup = () => clearInterval(mobTimer);
  const chars = d.characters || [];
  const switcher = `<div class="lbl">Twoje postacie</div><div class="mob-chars">${chars.map(c => `<button class="mob-ch ${c.active ? "on" : ""}" data-slot="${c.slot}">
      <div class="av">${esc(initials(c.name))}</div><div class="grow"><b>${esc(c.name)}</b><small>${c.active ? "● aktywna · " + fmt(c.number) : c.number ? fmt(c.number) : "nowy numer przy pierwszym wejściu"}</small></div>${c.active ? "✓" : "⇄"}</button>`).join("")}
      ${chars.length < 3 ? `<p class="hint">Nową postać (do 3) wyrabiasz na Discordzie: panel dowodów osobistych.</p>` : ""}</div>`;
  if (!d.card) {
    body.innerHTML = `<div class="empty"><b>🪪</b>Nie masz jeszcze dowodu osobistego.<br>Wyrób go na Discordzie w panelu dowodów – pojawi się tutaj.</div>`;
    return;
  }
  const c = d.card, lic = d.license;
  const born = esc(c.birth);
  const ptsPct = Math.min(100, Math.round(d.points / d.points_limit * 100));
  const finesSum = d.fines.reduce((a, f) => a + f.due, 0);
  body.innerHTML = `
    <div class="mob-id">
      <div class="mob-flag"></div>
      <div class="mob-idh"><span>RZECZPOSPOLITA KRAKOWSKA RP</span><b>DOWÓD OSOBISTY</b></div>
      <div class="mob-idb">
        <div class="mob-photo">${d.photo ? `<img src="${esc(d.photo)}" alt="">` : esc(initials(c.full_name))}<i class="mob-holo"></i></div>
        <div class="mob-f"><small>Imię i nazwisko</small><b>${esc(c.full_name)}</b>
          <small>Data urodzenia</small><b>${born}</b>
          <small>Obywatelstwo</small><b>${esc(c.citizenship)}</b></div>
      </div>
      <div class="mob-row2"><div><small>Imię ojca</small><b>${esc(c.father)}</b></div><div><small>Imię matki</small><b>${esc(c.mother)}</b></div></div>
      <div class="mob-row2"><div><small>Numer dokumentu</small><b class="mono">${esc(c.number)}</b></div><div><small>Postać</small><b>#${c.slot}</b></div></div>
      <div class="mob-live"><span class="mob-dot"></span><span id="mobClock">--:--:--</span><span class="grow"></span><span>Kod: <b class="mono" id="mobCode">${d.code}</b></span><i id="mobBar" style="--t:${d.code_ttl}"></i></div>
    </div>
    <p class="hint mob-hint">Pokaż ten ekran policji. Zegar i kod zmieniają się na żywo, więc zrzutu ekranu nie da się podrobić.</p>

    <div class="card mob-doc"><div class="mob-dh"><span>🚗</span><b>Prawo jazdy</b>${lic ? (lic.status === "suspended" ? `<i class="mob-bad">ZATRZYMANE</i>` : `<i class="mob-ok">WAŻNE</i>`) : `<i class="mob-no">BRAK</i>`}</div>
      ${lic ? `<div class="mob-cats">${["A", "B", "C", "D", "T"].map(k => `<span class="${lic.categories.includes(k) ? "on" : ""}">${k}</span>`).join("")}${lic.categories.filter(k => !["A", "B", "C", "D", "T"].includes(k)).map(k => `<span class="on">${esc(k)}</span>`).join("")}</div>
        <div class="mob-kv"><small>Nr prawa jazdy</small><b class="mono">${esc(lic.number)}</b></div>
        ${lic.status === "suspended" ? `<div class="mob-kv"><small>Zatrzymane do</small><b>${lic.suspended_until ? new Date(lic.suspended_until * 1000).toLocaleDateString("pl-PL") : "odwołania"}</b></div>` : ""}`
      : `<p class="hint" style="margin:6px 0 0">Ta postać nie ma prawa jazdy. Egzamin zdasz w Wydziale Komunikacji na Discordzie.</p>`}
      <div class="mob-kv"><small>Punkty karne</small><b>${d.points} / ${d.points_limit}</b></div>
      <div class="mob-pts"><i style="width:${ptsPct}%;background:${ptsPct >= 75 ? "#e5484d" : ptsPct >= 40 ? "#f5a524" : "#30a46c"}"></i></div></div>

    <div class="card mob-doc"><div class="mob-dh"><span>🚙</span><b>Pojazdy</b><i>${d.vehicles.length}</i></div>
      ${d.vehicles.map(v => `<div class="mob-car"><span>${esc(v.model)}</span><b class="mob-plate">${esc(v.plate)}</b></div>`).join("") || `<p class="hint" style="margin:6px 0 0">Brak pojazdów zarejestrowanych na tę postać.</p>`}</div>

    <div class="card mob-doc"><div class="mob-dh"><span>🧾</span><b>Mandaty</b>${d.fines.length ? `<i class="mob-bad">${zl(finesSum)}</i>` : `<i class="mob-ok">BRAK</i>`}</div>
      ${d.fines.map(f => `<div class="mob-car"><span>${esc(f.reason)}</span><b>${zl(f.due)}</b></div>`).join("") || `<p class="hint" style="margin:6px 0 0">Nie masz nieopłaconych mandatów. 👍</p>`}</div>

    ${switcher}`;
  const tick = () => {
    const el = $("#mobClock"); if (!el) return clearInterval(mobTimer);
    el.textContent = new Date().toLocaleTimeString("pl-PL");
  };
  tick(); mobTimer = setInterval(tick, 1000);
  setTimeout(() => { if (S.app === "mobywatel") appMobywatel(); }, d.code_ttl * 1000 + 300);  // nowy kod co minutę
  $$("[data-slot]", body).forEach(b => b.onclick = () => {
    const ch = chars.find(x => x.slot === +b.dataset.slot);
    if (!ch || ch.active) return;
    switchCharacter(ch);
  });
}
function switchCharacter(ch) {
  polSheet("Zmień postać", `<div class="mob-sw"><div class="av big">${esc(initials(ch.name))}</div><b>${esc(ch.name)}</b>
      <p class="hint">Telefon przełączy się na tę postać: ${ch.number ? `numer <b>${fmt(ch.number)}</b>` : "dostanie własny, nowy numer"}, jej SMS-y, historia połączeń i dokumenty w mObywatelu.<br>Pieniądze i aplikacje zostają wspólne.</p></div>
    <div class="err" id="swErr"></div><button class="btn mob-go" id="swGo">⇄ Przełącz na ${esc(ch.name.split(" ")[0])}</button>`, box => {
      $("#swGo", box).onclick = async () => {
        $("#swGo", box).disabled = true;
        try {
          S.switchAt = Date.now();
          const r = await api("/api/postac", {body: {slot: ch.slot}});
          box.remove();
          await afterSwitch(r.profile);
        } catch (e) { $("#swErr", box).textContent = e.message; $("#swGo", box).disabled = false; }
      };
    });
}
async function afterSwitch(profile) {
  const fx = document.createElement("div"); fx.className = "sw-fx";
  fx.innerHTML = `<div class="av big">${esc(initials(profile.rp_name || profile.name))}</div><b>${esc(profile.rp_name || profile.name)}</b><small>${fmt(profile.number)}</small>`;
  $("#screen").appendChild(fx); setTimeout(() => fx.remove(), 1600);
  tone([523, 659, 784], .09);
  S.unread = 0; S.room = null;
  await refreshMe();
  if (S.app === "mobywatel") appMobywatel(); else if (S.app) goHome();
  toast("Zmiana postaci", `Jesteś teraz ${profile.rp_name || profile.name} · ${fmt(profile.number)}`, "🦅", "#dc143c");
}

const APPS_FN = {
  bank: appBank, mobywatel: appMobywatel, muzyka: appMuzyka, urban: () => appUrban(), drogowa: () => appDrogowa(), krakbet: () => appKrakbet(), telefon: () => appTelefon(), sms: appSms, krakchat: appKrakchat, policja: () => appPolicja(), eremiza: appEremiza, pogoda: appPogoda, krakgram: () => { kgTab = "feed"; appKrakgram(); }, radio: appRadio,
  aparat: appAparat, galeria: appGaleria, mapa: appMapa, "112": app112, ustawienia: appUstawienia,
  golab: () => window.KRKGames.golab(appShell("Gołąb Hop", {bg: "#000"})), golebie: () => window.KRKGames.golebie(appShell("Wściekłe Gołębie", {bg: "#000"})),
  snake: () => window.KRKGames.snake(appShell("Snake", {bg: "#000"})), saper: () => window.KRKGames.saper(appShell("Saper", {bg: "#11151c"})),
  g2048: () => window.KRKGames.g2048(appShell("2048", {bg: "#1b1712"})),
};
window.KRK = {api, toast, fail, esc, appShell, sfx, tone, S};

/* ---------- na żywo ---------- */
function connectWs() {
  if (S.air || PHONE_STATE.dead) return;
  if (S.ws && S.ws.readyState <= 1) return;
  const ws = new WebSocket(BASE ? BASE.replace(/^http/, "ws") + "/ws" : (location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/ws");
  S.ws = ws;
  ws.onopen = () => { if (token()) ws.send(JSON.stringify({auth: token()})); setTimeout(drawStatus, 300); };
  ws.onmessage = ev => {
    let e; try { e = JSON.parse(ev.data); } catch { return; }
    if (e.type === "sms") {
      const m = e.sms, other = e.mine ? m.receiver : m.sender;
      if (S.app === "thread:" + other) {
        const th = $("#thread"); if (th) { if (th.querySelector(".empty")) th.innerHTML = ""; th.insertAdjacentHTML("beforeend", msgHtml(m)); $("#body").scrollTop = 1e9; }
        if (!e.mine) { sfx.sms(); api("/api/sms/" + other).catch(() => {}); }
      } else if (!e.mine) {
        sfx.sms(); S.unread++; if (!S.app) renderHome();
        toast(e.name || fmt(m.sender), m.image && !m.body ? "📷 Zdjęcie" : m.body, "💬", "#1677ff", () => openThread(m.sender));
      }
    } else if (e.type === "call") {
      showCall(e.call);
    } else if (e.type === "radio") {
      if (S.app === "radio:" + e.message.channel) {
        const log = $("#rlog"); if (log.querySelector(".empty")) log.innerHTML = "";
        log.insertAdjacentHTML("beforeend", radioHtml(e.message)); $("#body").scrollTop = 1e9;
      } else toast("📻 " + ((S.radio.find(c => c.id === e.message.channel) || {}).name || "Radio"), `${e.message.nick}: ${e.message.body}`, "📻", "#1d3a22",
        () => openRadio(S.radio.find(c => c.id === e.message.channel)));
      if (e.message.user_id !== S.me.user_id) sfx.radio();
    } else if (e.type === "chat" || e.type === "chat_room" || e.type === "groupcall" || e.type === "groupcall_end") {
      onChatEvent(e);
    } else if (e.type === "switch") {
      if (Date.now() - (S.switchAt || 0) > 8000 && (!S.me || S.me.number !== e.number)) { refreshMe(); toast("Zmiana postaci", `Telefon przełączony na ${e.name} · ${fmt(e.number)}`, "🦅", "#dc143c"); }
    } else if (e.type === "taxi") {
      onTaxiEvent(e);
    } else if (e.type === "drogowa") {
      onRoadEvent(e);
    } else if (e.type === "bet") {
      const b = e.bet, title = b.status === "won" ? "✅ Kupon wygrany!" : b.status === "lost" ? "❌ Kupon przegrany" : "↩️ Zwrot stawki";
      const txt = `${b.team_a} ${b.score_a ?? ""}:${b.score_b ?? ""} ${b.team_b} · ` + (b.status === "won" ? `+${zl(b.payout)}` : b.status === "lost" ? `−${zl(b.amount)}` : `${zl(b.payout)} wraca`);
      if (b.status === "won") tone([784, 988, 1318], .12);
      toast(title, txt, "⚽", b.status === "won" ? "#1ed760" : "#6b7280", () => { openApp("krakbet"); appKrakbet("kupony"); });
      if (S.app === "krakbet") appKrakbet();
    } else if (e.type === "voicemail") {
      S.vmUnread = (S.vmUnread || 0) + 1; if (!S.app) renderHome();
      const v = e.voicemail;
      toast("📼 Poczta głosowa", `Nowa wiadomość od ${nameOf(v.caller) || fmt(v.caller)} (${v.duration} s)`, "📼", "#34c759", () => { openApp("telefon"); appTelefon("poczta"); });
    } else if (e.type === "prank") {
      prankCall(e);
    } else if (e.type === "police") {
      onPoliceEvent(e);
    } else if (e.type === "osp" || e.type === "osp_update") {
      onOspEvent(e);
    } else if (e.type === "rcb") {
      showRcb(e.alert);
    } else if (e.type === "bank") {
      sfx.ok(); toast("Bank Krakowski", `Otrzymano ${zl(e.amount)} od ${nameOf(e.from) || fmt(e.from)}${e.title ? " · " + e.title : ""}`, "💰", "#1767d8", () => openApp("bank"));
      refreshMe();
    } else if (e.type === "notify") {
      toast(e.app === "krakgram" ? "Krakgram" : "Powiadomienie", e.text, e.app === "krakgram" ? "❤️" : "🔔", "#d62976");
    }
  };
  ws.onclose = () => { drawStatus(); if (!S.air) setTimeout(connectWs, 3000); };
}

async function refreshMe() {
  try {
    const d = await api("/api/me");
    Object.assign(S, {me: d.me, wallet: d.wallet, unread: d.unread, radio: d.radio, services: d.services, tracks: d.tracks, session: d.session,
      chatUnread: d.chat_unread || 0, vmUnread: d.voicemail_unread || 0, osp: !!d.osp, police: !!d.police, ospKinds: d.osp_kinds || [], ospPeople: d.osp_people || []});
    if (!S.app) renderHome();
    return d;
  } catch {}
}

/* ---------- aktywacja telefonu ---------- */
function onboarding(state) {
  const home = $("#home"); home.innerHTML = ""; $("#app").className = "";
  const box = document.createElement("div"); box.className = "onb"; box.id = "onb";
  $("#screen").appendChild(box);
  const form = () => {
    box.innerHTML = `<div class="logo">📱</div><h2>TelefonKrakowRP</h2>
      <p>Aktywuj swój telefon w sieci Kraków RP.<br>Podaj swój <b>główny nick z Discorda</b> – administracja zatwierdzi prośbę i dostaniesz własny numer.</p>
      <input class="in" id="oNick" placeholder="Nick z Discorda, np. jan_kowalski" maxlength="40" autocomplete="off">
      <div class="err" id="oErr"></div><button class="btn" id="oGo">Wyślij prośbę</button>
      <div class="lbl" style="margin-top:auto;text-align:center">Masz już telefon? Wklej link z Discorda</div>
      <input class="in" id="oLink" placeholder="Link z wiadomości od bota lub /telefon" autocomplete="off">
      <div class="err" id="oLinkErr"></div>
      <p class="hint" style="text-align:center;margin:0">Link dostaniesz w wiadomości prywatnej od bota albo komendą <b>/telefon</b>.</p>`;
    $("#oLink").oninput = () => {
      const m = $("#oLink").value.match(/(?:\/login\/|#t=)([A-Za-z0-9_-]{20,64})/);
      $("#oLinkErr").textContent = $("#oLink").value.trim() && !m ? "To nie wygląda na link do telefonu." : "";
      if (m) { localStorage.setItem(TOKEN_KEY, m[1]); location.reload(); }
    };
    $("#oGo").onclick = async () => {
      $("#oErr").textContent = ""; $("#oGo").disabled = true;
      try { const d = await api("/api/register", {body: {nick: $("#oNick").value}}); pending(d.name); }
      catch (e) { $("#oErr").textContent = e.message; $("#oGo").disabled = false; }
    };
    $("#oNick").onkeydown = e => { if (e.key === "Enter") $("#oGo").click(); };
  };
  const pending = name => {
    box.innerHTML = `<div class="logo">⏳</div><h2>Prośba wysłana</h2><div class="spin"></div>
      <p>Cześć <b>${esc(name)}</b>! Administracja Kraków RP dostała Twoją prośbę na Discordzie.<br><br>
      Gdy ją zatwierdzi, bot wyśle Ci <b>wiadomość prywatną z linkiem</b> do Twojego telefonu i numerem.<br>Link dostaniesz też komendą <b>/telefon</b>.</p>
      <button class="btn sec" id="oBack" style="margin-top:auto">Wróć</button>`;
    $("#oBack").onclick = form;
  };
  state === "pending" ? pending("") : form();
}

async function boot() {
  tick();
  if (!BASE && location.hostname.endsWith("github.io")) {
    document.getElementById("screen").insertAdjacentHTML("beforeend", `<div class="onb"><div class="logo">📡</div><h2>Brak zasięgu</h2>
      <p>Telefon nie jest jeszcze podłączony do bota Kraków RP.<br>Administracja musi wpisać adres bota w <b>static/config.js</b>.</p></div>`);
    return;
  }
  try {
    const st = await api("/api/status");
    if (!st.logged) return onboarding();
    const d = await refreshMe();
    if (!d) return onboarding();
    S.settings = d.settings || {}; applySettings();
    await loadContacts().catch(() => {});
    renderHome();
    $("#screen").classList.toggle("saver", BAT.saver); drawStatus();
    if (BAT.level < 1) return shutdown();
    connectWs();
    lockPhone();
    if (d.call) showCall(d.call);
    else if (d.osp_alarm) showOsp(d.osp_alarm);
    else if (d.alert && d.alert.id > +localStorage.getItem(RCB_SEEN)) showRcb(d.alert);
    loadWeather();
  } catch (e) {
    $("#home").innerHTML = `<div class="empty" style="padding-top:160px"><b>📵</b>${esc(e.message)}</div>`;
  }
}
boot();
document.addEventListener("click", e => { if (e.target.closest(".status")) openCC(); });
document.addEventListener("click", e => { if (e.target.closest("#pwr")) powerButton(); });
document.addEventListener("visibilitychange", () => {
  if (document.hidden || !S.me) return;
  batTick();
  if (!S.air && !PHONE_STATE.dead && (!S.ws || S.ws.readyState > 1)) connectWs();
  refreshMe().catch(() => {});
  if (S.settings.autolock && Date.now() - PHONE_STATE.lastAct > S.settings.autolock * 60000 && !S.call) lockPhone();
});
["touchstart", "pointerdown", "keydown"].forEach(ev => document.addEventListener(ev, function unlockAudio() {
  try { AC = AC || new (window.AudioContext || window.webkitAudioContext)(); if (AC.state === "suspended") AC.resume(); } catch {}
  try { if (!window._ttsReady && window.speechSynthesis) { const u = new SpeechSynthesisUtterance(" "); u.volume = 0; speechSynthesis.speak(u); window._ttsReady = true; } } catch {}
}, {passive: true}));
