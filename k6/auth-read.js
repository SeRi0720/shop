// K6 (JwtStrategy): cùng tốc độ gọi GET /cart (có guard => thêm truy vấn isActive) và GET /products (không guard).
// CHẠY: k6 run -e HOST=192.168.99.144 -e RATE=50 -e DURATION=120s --summary-export measure\k6\J-run1.json k6\auth-read.js
// Tham số: RATE (iteration/s), DURATION, USERS (50), PREFIX (k6-auth), PRE_VUS, MAX_VUS. Cần LOGIN_RATE nới (setup đăng nhập hàng loạt).
// Access token sống 15 phút: DURATION tối đa ~10 phút. Dùng lại tài khoản theo VU (chỉ đọc nên không tranh giỏ).
import http from "k6/http";
import { check, fail } from "k6";
import exec from "k6/execution";

const BASE = __ENV.BASE_URL || `https://${__ENV.HOST}/api`;
const PASSWORD = __ENV.PASSWORD || "K6-load-pass-1";
const PREFIX = __ENV.PREFIX || "k6-auth";
const N_USERS = Number(__ENV.USERS || 50);
const JSON_H = { "Content-Type": "application/json" };

export const options = {
  insecureSkipTLSVerify: true,
  setupTimeout: "180s",
  summaryTrendStats: ["avg", "med", "p(95)", "p(99)", "max"],
  scenarios: {
    authread: {
      executor: "constant-arrival-rate",
      rate: Number(__ENV.RATE || 50),
      timeUnit: "1s",
      duration: __ENV.DURATION || "120s",
      preAllocatedVUs: Number(__ENV.PRE_VUS || 50),
      maxVUs: Number(__ENV.MAX_VUS || 200),
    },
  },
  thresholds: {
    "http_req_duration{kind:cart}": ["max>=0"],
    "http_req_duration{kind:products}": ["max>=0"],
    "http_reqs{kind:cart}": ["count>=0"], // N request có guard, dùng chia cho chênh xact_commit
    "http_req_failed{kind:cart}": ["rate>=0"],
  },
};

export function setup() {
  const tokens = [];
  for (let i = 1; i <= N_USERS; i++) {
    const email = `${PREFIX}-${i}@example.com`;
    http.post(
      `${BASE}/auth/register`,
      JSON.stringify({ email, password: PASSWORD, fullName: `K6 Auth ${i}` }),
      { headers: JSON_H },
    );
    const res = http.post(
      `${BASE}/auth/login`,
      JSON.stringify({ email, password: PASSWORD }),
      { headers: JSON_H },
    );
    if (res.status !== 200)
      fail(
        `login ${email} lỗi ${res.status} (429 = LOGIN_RATE quá thấp): ${res.body}`,
      );
    tokens.push(res.json("accessToken"));
  }
  return { tokens };
}

export default function (data) {
  const token = data.tokens[exec.vu.idInTest % data.tokens.length];
  const cart = http.get(`${BASE}/cart`, {
    headers: { Authorization: `Bearer ${token}` },
    tags: { kind: "cart" },
  });
  const prod = http.get(`${BASE}/products?limit=12`, {
    tags: { kind: "products" },
  });
  check(cart, { "cart 200": (r) => r.status === 200 });
  check(prod, { "products 200": (r) => r.status === 200 });
}
