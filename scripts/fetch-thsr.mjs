// 從台灣高鐵官網抓接下來 7 天的時刻表，依星期存成 data/thsr.json。
// 用法：node scripts/fetch-thsr.mjs
// 抓取失敗時不覆寫舊檔，以免把可用的時刻表換成空的。
import { writeFile } from "node:fs/promises";

const API = "https://www.thsrc.com.tw/TimeTable/Search";

async function search(start, end, date) {
  const body = new URLSearchParams({
    SearchType: "S", Lang: "TW", StartStation: start, EndStation: end,
    OutWardSearchDate: date, OutWardSearchTime: "00:00",
    ReturnSearchDate: date, ReturnSearchTime: "00:00", DiscountType: "",
  });
  const res = await fetch(API, {
    method: "POST",
    body,
    headers: {
      "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
      "X-Requested-With": "XMLHttpRequest",
    },
  });
  if (!res.ok) throw new Error(`${start}→${end} ${date}: HTTP ${res.status}`);
  const json = await res.json();
  return json?.data?.DepartureTable?.TrainItem ?? [];
}

const pick = (item, name) =>
  item.StationInfo.find((s) => s.StationName === name && s.Show)?.DepartureTime ?? null;

const fmt = (d) =>
  `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getDate()).padStart(2, "0")}`;

// 以臺北時間的「明天」起算 7 天
const now = new Date(Date.now() + 8 * 3600e3);
const base = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));

const days = {};
const dates = [];
for (let i = 0; i < 7; i++) {
  const d = new Date(base.getTime() + i * 864e5);
  const local = new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const date = fmt(local);
  dates.push(date);
  const S = {}, N = {};
  for (const [a, b] of [["NanGang", "XinZhu"], ["TaiPei", "XinZhu"]])
    for (const it of await search(a, b, date))
      S[it.TrainNumber] = [it.TrainNumber, pick(it, "南港"), pick(it, "台北"), pick(it, "新竹")];
  for (const [a, b] of [["XinZhu", "NanGang"], ["XinZhu", "TaiPei"]])
    for (const it of await search(a, b, date))
      N[it.TrainNumber] = [it.TrainNumber, pick(it, "新竹"), pick(it, "台北"), pick(it, "南港")];
  const sort = (o) => Object.values(o).sort((x, y) => (x[1] || x[2]).localeCompare(y[1] || y[2]));
  days[local.getDay()] = { s: sort(S), n: sort(N) };
  if (!days[local.getDay()].s.length || !days[local.getDay()].n.length)
    throw new Error(`${date} 查不到車次，不覆寫`);
}

const out = {
  source: "台灣高鐵官網時刻表查詢（thsrc.com.tw）",
  fetchedAt: fmt(now).replaceAll("/", "-"),
  sampleWeek: `${dates[0]}～${dates[6]}`.replaceAll("/", "-"),
  days,
  columns: { s: ["train", "NanGang", "TaiPei", "XinZhu"], n: ["train", "XinZhu", "TaiPei", "NanGang"] },
};
await writeFile(new URL("../data/thsr.json", import.meta.url), JSON.stringify(out));
console.log("寫入 data/thsr.json", out.sampleWeek);
