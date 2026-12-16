// 要顯示哪些站、哪些路線，都在這裡改。
// routeId、stopId 來自臺北市公車開放資料（GetRoute.gz、GetStop.gz）。
// 同一個站名在兩個方向是不同的 stopId，要挑對方向。

export const ROUTES = {
  10711: { name: "羅斯福路幹線", short: "羅斯福" },
  10142: { name: "南環幹線", short: "南環" },
};

export const VIEWS = {
  out: {
    label: "去程",
    sub: "政大 → 新竹",
    thsr: "s", // 南下
    stops: [
      {
        name: "政大一",
        hint: "往木柵、公館方向",
        buses: [{ routeId: 10711, stopId: 134748, to: "往臺北車站" }],
      },
      {
        name: "新光路口",
        hint: "往木柵、公館方向",
        buses: [{ routeId: 10711, stopId: 17208, to: "往臺北車站" }],
      },
      {
        name: "政大",
        hint: "往動物園、市政府方向",
        buses: [{ routeId: 10142, stopId: 16891, to: "往市政府" }],
      },
      {
        name: "政大一",
        hint: "往動物園、市政府方向",
        buses: [{ routeId: 10142, stopId: 124233, to: "往市政府" }],
      },
    ],
  },
  back: {
    label: "回程",
    sub: "新竹 → 政大",
    thsr: "n", // 北上
    stops: [
      {
        name: "市政府",
        hint: "南環是環線，到市政府後就回頭往政大",
        buses: [{ routeId: 10142, stopId: 16911, to: "到市政府" }],
      },
      {
        name: "臺北車站（重慶南路一段）",
        hint: "羅斯福路幹線起點",
        buses: [{ routeId: 10711, stopId: 17244, to: "往政大、動物園" }],
      },
    ],
  },
};

// 幾點以前預設顯示去程（臺北時間，24 小時制）。之後預設回程。
export const OUT_BEFORE_HOUR = 14;

// 公車預估到站多久更新一次（毫秒）。來源約 20 秒換一版。
export const POLL_MS = 20000;
