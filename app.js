import { ROUTES, VIEWS, OUT_BEFORE_HOUR, POLL_MS } from "./config.js";

const BLOB = "https://tcgbusfs.blob.core.windows.net/blobbus/";
const STATION = { NanGang: "南港", TaiPei: "台北", XinZhu: "新竹" };
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// ---- 臺北時間（不受手機時區影響） ----
function taipeiNow() {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Taipei", hourCycle: "h23", weekday: "short",
      year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric",
    }).formatToParts(new Date()).map((p) => [p.type, p.value]),
  );
  const dow = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(parts.weekday);
  return { y: +parts.year, mo: +parts.month, d: +parts.day, dow, h: +parts.hour, m: +parts.minute, s: +parts.second };
}
const toMin = (t) => (t ? +t.slice(0, 2) * 60 + +t.slice(3, 5) : null);

// ---- 狀態 ----
const state = {
  view: null,
  manual: false,
  eta: new Map(), // stopId -> seconds (or negative code)
  etaTime: "",
  etaError: false,
  routes: null, // routeId -> route info
  thsr: null,
  origin: { s: localStorage.getItem("origin.s") || "TaiPei", n: localStorage.getItem("origin.n") || "TaiPei" },
  expanded: false,
};

// ---- 資料抓取 ----
async function fetchGz(name, timeout = 10000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(BLOB + name, { cache: "no-cache", signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await new Response(res.body.pipeThrough(new DecompressionStream("gzip"))).text();
    return JSON.parse(text.replace(/^﻿/, ""));
  } finally {
    clearTimeout(timer);
  }
}

const watchedStops = () =>
  new Set(Object.values(VIEWS).flatMap((v) => v.stops.flatMap((s) => s.buses.map((b) => b.stopId))));

let inflight = null;
async function loadEta() {
  if (inflight) return inflight;
  $("#refresh").classList.add("spin");
  inflight = (async () => {
    try {
      const data = await fetchGz("GetEstimateTime.gz");
      const want = watchedStops();
      const eta = new Map();
      for (const r of data.BusInfo) if (want.has(+r.StopID)) eta.set(+r.StopID, +r.EstimateTime);
      state.eta = eta;
      state.etaTime = (data.EssentialInfo?.UpdateTime || "").split(" ")[1] || "";
      state.etaError = false;
    } catch (e) {
      console.warn("EstimateTime", e);
      state.etaError = true;
    } finally {
      inflight = null;
      $("#refresh").classList.remove("spin");
      render();
    }
  })();
  return inflight;
}

async function loadRoutes() {
  const KEY = "routes.v1";
  try {
    const cached = JSON.parse(localStorage.getItem(KEY) || "null");
    if (cached && Date.now() - cached.at < 864e5) { state.routes = cached.routes; return; }
  } catch {}
  try {
    const data = await fetchGz("GetRoute.gz", 15000);
    const routes = {};
    for (const r of data.BusInfo) {
      if (!ROUTES[r.Id] || routes[r.Id]) continue;
      routes[r.Id] = {
        peak: r.peakHeadway, off: r.offPeakHeadway, hPeak: r.holidayPeakHeadway, hOff: r.holidayOffPeakHeadway,
        first: r.goFirstBusTime, last: r.goLastBusTime, hFirst: r.holidayGoFirstBusTime, hLast: r.holidayGoLastBusTime,
      };
    }
    state.routes = routes;
    localStorage.setItem(KEY, JSON.stringify({ at: Date.now(), routes }));
  } catch (e) {
    console.warn("Route", e);
  }
  render();
}

async function loadThsr() {
  try {
    const res = await fetch("data/thsr.json", { cache: "no-cache" });
    state.thsr = await res.json();
  } catch (e) {
    console.warn("THSR", e);
  }
  render();
}

// ---- 畫面 ----
const fmtHeadway = (h) => {
  if (!h || h.length !== 4) return "";
  const a = +h.slice(0, 2), b = +h.slice(2);
  return a === b ? `${a} 分` : `${a}–${b} 分`;
};
const fmtClock = (t) => (t && t.length === 4 ? `${t.slice(0, 2)}:${t.slice(2)}` : "");

function routeSub(routeId, now) {
  const r = state.routes?.[routeId];
  if (!r) return "";
  const weekend = now.dow === 0 || now.dow === 6;
  const min = now.h * 60 + now.m;
  // 尖峰：平日 07:00–09:00、17:00–19:30（臺北市公車慣用時段）
  const isPeak = !weekend && ((min >= 420 && min < 540) || (min >= 1020 && min < 1170));
  const gap = fmtHeadway(weekend ? (isPeak ? r.hPeak : r.hOff) : isPeak ? r.peak : r.off) || fmtHeadway(r.peak);
  const last = fmtClock(weekend ? r.hLast : r.last);
  return [gap ? `約 ${gap}一班` : "", last ? `末班 ${last}` : ""].filter(Boolean).map((t) => `<span class="nw">${t}</span>`).join("・");
}

function etaHtml(sec) {
  if (sec === undefined) return `<span class="eta-text">${state.etaError ? "抓不到" : state.etaTime ? "暫無資料" : "載入中"}</span>`;
  if (sec === -1) return `<span class="eta-text">尚未發車</span>`;
  if (sec === -2) return `<span class="eta-text">交管不停靠</span>`;
  if (sec === -3) return `<span class="eta-text">末班已過</span>`;
  if (sec === -4) return `<span class="eta-text">今日未營運</span>`;
  if (sec < 0) return `<span class="eta-text">暫無資料</span>`;
  if (sec < 60) return `<span class="badge">即將進站</span>`;
  return `<span class="eta-num">${Math.floor(sec / 60)}</span><span class="eta-unit">分</span>`;
}

function etaLabel(sec) {
  if (sec === undefined) return state.etaTime ? "暫無資料" : "資料載入中";
  if (sec >= 60) return `${Math.floor(sec / 60)} 分鐘後到站`;
  if (sec >= 0) return "即將進站";
  return { "-1": "尚未發車", "-2": "交管不停靠", "-3": "末班已過", "-4": "今日未營運" }[sec] || "暫無資料";
}

function busSection(view, now) {
  return view.stops
    .map((stop) => {
      const rows = stop.buses
        .map((b) => {
          const sec = state.eta.get(b.stopId);
          const r = ROUTES[b.routeId];
          return `<div class="bus" data-route="${b.routeId}" aria-label="${esc(`${r.name}${b.to}，${etaLabel(sec)}`)}">
            <span class="chip">${esc(r.short)}</span>
            <div class="bus-main">
              <div class="bus-to">${esc(b.to)}</div>
              <div class="bus-sub">${routeSub(b.routeId, now)}</div>
            </div>
            <div class="eta" aria-hidden="true">${etaHtml(sec)}</div>
          </div>`;
        })
        .join("");
      return `<section class="card">
        <div class="card-h"><h3>${esc(stop.name)}</h3><span class="hint">${esc(stop.hint || "")}</span></div>
        ${rows}
      </section>`;
    })
    .join("");
}

function leftText(min) {
  if (min <= 0) return "即將發車";
  if (min < 60) return `${min} 分後`;
  return `${Math.floor(min / 60)} 小時 ${min % 60} 分後`;
}

function thsrSection(dir, now) {
  const t = state.thsr;
  const choices = dir === "s" ? ["TaiPei", "NanGang"] : ["TaiPei", "NanGang"];
  const pick = state.origin[dir];
  const toggle = `<div class="origin" role="group" aria-label="${dir === "s" ? "上車站" : "下車站"}">
    ${choices.map((c) => `<button type="button" data-origin="${c}" aria-pressed="${c === pick}">${STATION[c]}</button>`).join("")}
  </div>`;
  const title = dir === "s" ? `${STATION[pick]} → 新竹` : `新竹 → ${STATION[pick]}`;
  const head = `<div class="section-h"><h2>高鐵 ${title}</h2>${toggle}</div>`;
  if (!t) return `${head}<section class="card"><p class="empty">時刻表載入中…</p></section>`;

  // 欄位：s = [車次, 南港, 台北, 新竹]；n = [車次, 新竹, 台北, 南港]
  const depIdx = dir === "s" ? (pick === "NanGang" ? 1 : 2) : 1;
  const arrIdx = dir === "s" ? 3 : pick === "NanGang" ? 3 : 2;
  const nowMin = now.h * 60 + now.m;
  const usable = (rows) => rows.filter((r) => r[depIdx] && r[arrIdx]);
  const today = usable(t.days[now.dow][dir]).filter((r) => toMin(r[depIdx]) >= nowMin);
  const tomorrow = usable(t.days[(now.dow + 1) % 7][dir]);

  const list = state.expanded ? today : today.slice(0, 4);
  let body;
  if (!today.length) {
    const f = tomorrow[0];
    body = `<p class="empty">今天已經沒有車了。${f ? `明天首班 ${f[depIdx]} 發車（${f[0]} 次）。` : ""}</p>`;
  } else {
    body = `<ol class="trains">${list
      .map((r, i) => {
        const dur = toMin(r[arrIdx]) - toMin(r[depIdx]);
        return `<li class="train${i === 0 ? " first" : ""}">
          <span class="train-time">${r[depIdx]}</span>
          <span class="train-mid"><span class="train-arr">${r[arrIdx]} 抵達・${dur} 分</span><br><span class="train-no">${r[0]} 次</span></span>
          <span class="train-left">${leftText(toMin(r[depIdx]) - nowMin)}</span>
        </li>`;
      })
      .join("")}</ol>`;
    if (today.length > 4)
      body += `<button type="button" class="more" data-more>${state.expanded ? "收合" : `今天其餘 ${today.length - 4} 班`}</button>`;
  }
  return `${head}<section class="card">${body}</section>`;
}

function render() {
  const now = taipeiNow();
  const view = VIEWS[state.view];
  const wk = "日一二三四五六"[now.dow];
  $("#today").textContent = `${now.mo} 月 ${now.d} 日（${wk}）${String(now.h).padStart(2, "0")}:${String(now.m).padStart(2, "0")}`;

  for (const b of document.querySelectorAll(".seg button"))
    b.setAttribute("aria-selected", String(b.dataset.view === state.view));

  const st = $("#status");
  st.classList.toggle("err", state.etaError);
  st.textContent = state.etaError
    ? "暫時抓不到公車資料，稍後會自動重試。"
    : state.etaTime
      ? `公車資料時間 ${state.etaTime}`
      : "公車資料載入中…";

  const bus = `<div class="section-h"><h2>公車</h2><span class="meta">預估到站</span></div>${busSection(view, now)}`;
  const thsr = thsrSection(view.thsr, now);
  // 去程先看公車再看高鐵；回程先看高鐵再看公車
  $("#view").innerHTML = state.view === "out" ? bus + thsr : thsr + bus;

  if (state.thsr) $("#thsr-src").firstChild.textContent = `高鐵：台灣高鐵官網時刻表（${state.thsr.fetchedAt} 擷取）。連假、加開班次以`;
}

// ---- 互動 ----
function defaultView() {
  return taipeiNow().h < OUT_BEFORE_HOUR ? "out" : "back";
}

document.addEventListener("click", (e) => {
  const tab = e.target.closest(".seg button");
  if (tab) {
    state.view = tab.dataset.view;
    state.manual = true;
    state.expanded = false;
    sessionStorage.setItem("view", state.view);
    render();
    return;
  }
  const o = e.target.closest("[data-origin]");
  if (o) {
    const dir = VIEWS[state.view].thsr;
    state.origin[dir] = o.dataset.origin;
    localStorage.setItem(`origin.${dir}`, o.dataset.origin);
    render();
    return;
  }
  if (e.target.closest("[data-more]")) {
    state.expanded = !state.expanded;
    render();
    return;
  }
  if (e.target.closest("#refresh")) loadEta();
});

// 方向鍵切換分頁
$(".seg").addEventListener("keydown", (e) => {
  if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
  state.view = state.view === "out" ? "back" : "out";
  state.manual = true;
  render();
  $(`#tab-${state.view}`).focus();
});

let timer = null;
function startPolling() {
  clearInterval(timer);
  timer = setInterval(() => {
    if (document.visibilityState === "visible") loadEta();
  }, POLL_MS);
}
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") {
    if (!state.manual) state.view = defaultView();
    loadEta();
    startPolling();
  }
});
// 每 30 秒重畫一次，讓「幾分後」跟著時間走
setInterval(render, 30000);

// ---- 啟動 ----
state.view = sessionStorage.getItem("view") || defaultView();
state.manual = !!sessionStorage.getItem("view");
if (!("DecompressionStream" in window)) {
  state.etaError = true;
  render();
  $("#status").textContent = "這個瀏覽器不支援解壓縮公車資料，請更新系統或改用其他瀏覽器。";
} else {
  render();
  loadEta();
  loadRoutes();
  startPolling();
}
loadThsr();
