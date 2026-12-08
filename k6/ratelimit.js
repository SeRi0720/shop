// K8 (rate limit đăng nhập): bắn N lần đăng nhập sai liên tiếp, rồi chờ WAIT giây và thử lại.
// CHẠY khi LOGIN_RATE=5r/m (limit_req burst=5 nodelay): k6 run -e HOST=192.168.99.144 k6\ratelimit.js
// Dự kiến: 6 lần đầu 401 (1 + burst 5), các lần sau 429; sau ~12 giây (5r/m = 1 request/12 giây) lại được 401.
// Xong phải đặt LOGIN_RATE nới lại (1000r/s) và `up -d web` trước các lượt đo khác.
import http from "k6/http";
import { check, sleep } from "k6";

const BASE = __ENV.BASE_URL || `https://${__ENV.HOST}/api`;
const N = Number(__ENV.N || 12);
const WAIT = Number(__ENV.WAIT || 13);
const login = () =>
  http.post(
    `${BASE}/auth/login`,
    JSON.stringify({ email: "k6-rl@example.com", password: "Wrong-pass-1" }),
    {
      headers: { "Content-Type": "application/json" },
    },
  ).status;

export const options = { insecureSkipTLSVerify: true, vus: 1, iterations: 1 };

export default function () {
  const codes = Array.from({ length: N }, login);
  console.log(`${N} lần liên tiếp: ${codes.join(",")}`);
  sleep(WAIT);
  const after = login();
  console.log(`sau ${WAIT} giây: ${after}`);
  check(codes, { "có 429 sau vài lần đầu": (c) => c.includes(429) });
  check(after, {
    "chờ xong đăng nhập lại được (401, không phải 429)": (s) => s === 401,
  });
}
