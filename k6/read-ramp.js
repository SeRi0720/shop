// Đo đường đọc công khai theo tốc độ đến cố định (QĐ 22). 1 iteration = 4 request (như read.js) => req/s = 4 x iteration/s.
// CHẠY (PowerShell, máy chính), RATES khóa 08/12/2026 (WEEK_13_PLAN mục 5); WARM=90 chỉ khi cache bật:
//   k6 run -e HOST=192.168.99.144 -e RATES="80,120,160,200,300,350,400,600,800,1000" -e STEP=90 -e WARM=90 --summary-export measure\k6\R4-run1.json k6\read-ramp.js
//   uv run python -X utf8 scripts\analyze_read_ramp.py measure\k6\R4-run1.json 80,120,160,200,300,350,400,600,800,1000 90
// Tham số: RATES (iteration/s mỗi bậc), STEP (giây/bậc), WARM (giây khởi động ở RATES[0], tag step=warm, dùng cho cache), PRE_VUS, MAX_VUS.
// Kiểm sau lượt: dropped_iterations > 0 hoặc vus_max chạm MAX_VUS => k6 hết VU, số là cận dưới.
import http from "k6/http";
import { check, fail } from "k6";
import exec from "k6/execution";

const BASE = __ENV.BASE_URL || `https://${__ENV.HOST}/api`;
const RATES = (__ENV.RATES || "80,120,160,200,300,350,400,600,800,1000")
  .split(",")
  .map((s) => Number(s.trim()));
const STEP = Number(__ENV.STEP || 90);
const WARM = Number(__ENV.WARM || 0);
const RAMP = Math.min(5, Math.floor(STEP / 4));

const stages = WARM > 0 ? [{ target: RATES[0], duration: `${WARM}s` }] : [];
for (const r of RATES) {
  stages.push({ target: r, duration: `${RAMP}s` });
  stages.push({ target: r, duration: `${STEP - RAMP}s` });
}

// Ngưỡng "max>=0" luôn đúng: chỉ để k6 xuất số đo từng bậc vào summary (không làm lượt đo fail).
const thresholds = {};
RATES.forEach((_, s) => {
  thresholds[`http_req_duration{step:${s}}`] = ["max>=0"];
  thresholds[`http_req_failed{step:${s}}`] = ["rate>=0"];
  thresholds[`http_reqs{step:${s}}`] = ["count>=0"];
});

export const options = {
  insecureSkipTLSVerify: true,
  summaryTrendStats: ["avg", "med", "p(95)", "p(99)", "max"],
  scenarios: {
    read: {
      executor: "ramping-arrival-rate",
      startRate: RATES[0],
      timeUnit: "1s",
      stages,
      preAllocatedVUs: Number(__ENV.PRE_VUS || 100),
      maxVUs: Number(__ENV.MAX_VUS || 400),
    },
  },
  thresholds,
};

const QUERIES = [
  "limit=12",
  "limit=12&sort=price_asc",
  "limit=12&sort=price_desc&page=2",
  "limit=12&q=laptop",
  "limit=12&minPrice=5000000&maxPrice=30000000",
];
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

const stepOf = () => {
  const s = Math.floor(
    (exec.instance.currentTestRunDuration / 1000 - WARM) / STEP,
  );
  return s < 0 ? "warm" : String(Math.min(s, RATES.length - 1));
};

export function setup() {
  const list = http.get(`${BASE}/products?limit=50`);
  if (list.status !== 200) fail(`GET /products lỗi ${list.status}`);
  const ids = list.json("items").map((p) => p.id);
  if (ids.length === 0) fail("Không có sản phẩm");
  return { ids };
}

export default function (data) {
  const tags = { step: stepOf() };
  const rs = [
    http.get(`${BASE}/products?${pick(QUERIES)}`, { tags }),
    http.get(`${BASE}/products/${pick(data.ids)}`, { tags }),
    http.get(`${BASE}/categories`, { tags }),
    http.get(`${BASE}/health`, { tags }),
  ];
  check(
    rs,
    { "4 request đều 200": (r) => r.every((x) => x.status === 200) },
    tags,
  );
}
