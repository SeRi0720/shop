// K7 (thống kê): ADMIN gọi 4 endpoint admin/stats/* ở tốc độ thấp tăng dần. 1 iteration = 4 request.
// CHẠY: k6 run -e HOST=192.168.99.144 -e ADMIN_EMAIL=... -e ADMIN_PASSWORD=... -e RATES=2,4,8 -e STEP=60 --summary-export measure\k6\S-big.json k6\stats.js
// Tham số: RATES, STEP, FROM/TO (yyyy-MM-dd, mặc định 90 ngày gần nhất; tối đa 366 ngày), PRE_VUS, MAX_VUS. Ghi số dòng orders (psql) cạnh kết quả.
import http from "k6/http";
import { check, fail } from "k6";
import exec from "k6/execution";

const BASE = __ENV.BASE_URL || `https://${__ENV.HOST}/api`;
const RATES = (__ENV.RATES || "2,4,8").split(",").map((s) => Number(s.trim()));
const STEP = Number(__ENV.STEP || 60);
const RAMP = Math.min(5, Math.floor(STEP / 4));
const day = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
const FROM = __ENV.FROM || day(90);
const TO = __ENV.TO || day(0);
const RANGE = `from=${FROM}&to=${TO}`;
const ENDPOINTS = {
  summary: `summary?${RANGE}`,
  revenue: `revenue?${RANGE}&granularity=day`,
  top: `top-products?${RANGE}&limit=5`,
  status: `order-status?${RANGE}`,
};

const stages = [];
for (const r of RATES) {
  stages.push({ target: r, duration: `${RAMP}s` });
  stages.push({ target: r, duration: `${STEP - RAMP}s` });
}
const thresholds = {};
RATES.forEach((_, s) => {
  for (const name of Object.keys(ENDPOINTS)) {
    thresholds[`http_req_duration{endpoint:${name},step:${s}}`] = ["max>=0"];
    thresholds[`http_req_failed{endpoint:${name},step:${s}}`] = ["rate>=0"];
  }
});

export const options = {
  insecureSkipTLSVerify: true,
  summaryTrendStats: ["avg", "med", "p(95)", "p(99)", "max"],
  scenarios: {
    stats: {
      executor: "ramping-arrival-rate",
      startRate: RATES[0],
      timeUnit: "1s",
      stages,
      preAllocatedVUs: Number(__ENV.PRE_VUS || 20),
      maxVUs: Number(__ENV.MAX_VUS || 100),
    },
  },
  thresholds,
};

export function setup() {
  if (!__ENV.ADMIN_EMAIL || !__ENV.ADMIN_PASSWORD)
    fail("Thiếu ADMIN_EMAIL / ADMIN_PASSWORD");
  const res = http.post(
    `${BASE}/auth/login`,
    JSON.stringify({
      email: __ENV.ADMIN_EMAIL,
      password: __ENV.ADMIN_PASSWORD,
    }),
    { headers: { "Content-Type": "application/json" } },
  );
  if (res.status !== 200) fail(`login admin lỗi ${res.status}: ${res.body}`);
  return { token: res.json("accessToken") };
}

export default function (data) {
  const step = String(
    Math.min(
      Math.floor(exec.instance.currentTestRunDuration / 1000 / STEP),
      RATES.length - 1,
    ),
  );
  for (const [name, path] of Object.entries(ENDPOINTS)) {
    const r = http.get(`${BASE}/admin/stats/${path}`, {
      headers: { Authorization: `Bearer ${data.token}` },
      tags: { endpoint: name, step },
    });
    check(r, { "stats 200": (x) => x.status === 200 });
  }
}
