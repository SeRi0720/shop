# Kế hoạch Tuần 11: Tường lửa và bảo mật (ModSecurity + CRS, `limit_req`, HTTPS mkcert, UFW, tunnel cố định cho IPN VNPay, ZAP)

> **Trạng thái (11/11/2026):** ngày 1-6 xong, còn ngày 7. Ngày 6 đã hoàn thành theo người thực hiện, nhưng kết quả Đạt/Lỗi và số đo của ngày 6 **chưa nhập vào tệp này**: các ô đó giữ `(điền)` (xem "Nợ ghi nhận sau ngày 6" ở mục 3). Bản rút gọn: phần đã làm chỉ giữ kết luận và điều cần nhớ; phần chưa làm giữ nguyên. `[x]` = đã xác nhận đạt; `(điền)` và **Chưa làm** = việc còn nợ. Số QĐ, BM, Phụ lục giữ như bản gốc.
>
> **Cập nhật 11/11/2026 (đã làm trong ngày 7):** đã đọc `~/audit-now.log` và `docker logs web` trên VM, ghi kết luận về `RESPONSE-999`, luật 920350, 920330, 200002 (xem "Bằng chứng bổ sung" ở mục 4 và ghi chú dưới Phụ lục F); chốt QĐ 16 = bỏ. **Chưa tick** BM6, BM11-BM14 và chưa điền số RAM, ZAP: các ô đó vẫn `(điền)` vì chưa có số đo hoặc bảng kết quả từng ca.
>
> **Bối cảnh:** đồ án web bán hàng công nghệ, giai đoạn 2, tuần 11/16 (10 hạ tầng, **11 ModSecurity**, 12 chatbot, 13 k6, 14 triển khai, 15 báo cáo, 16 dự phòng). Hạ tầng: `PROJECT_CONTEXT.md` mục 8, 12.2; `WEEK_10_PLAN.md`; VM Ubuntu, `docker-compose.vm.yml`, `k6/read.js`, `k6/orders-20.js`.
>
> **VNPay (đã làm ngày 4):** IPN là kênh xác nhận duy nhất; `querydr` tắt bằng cờ `VNPAY_QUERY_ENABLED` (giữ mã, giữ Jest); tunnel cố định để IPN vào được VM. `querydr` ký đúng từ VM trả `99` ở sandbox; IPN thật qua tunnel xử lý đúng (đơn #67 `APPLIED_PAID`). **Chưa làm:** chạy biến thể `querydr` (secret sai, giao dịch không tồn tại, từ máy chính) trước khi ghi `99` vào báo cáo.

## 0. Kiểm tài liệu: kết luận

- **Ngày 1-3:** image `owasp/modsecurity-crs` 4.25.2 (Nginx Alpine, ghim digest). `dist/` không có script nội tuyến hay `eval`, chỉ cần `style-src 'unsafe-inline'`; Google Fonts là nguồn ngoài duy nhất. HSTS vô tác dụng với IP. **Chưa ghi nhận:** HT14 tồn tuần 10 (IP máy chính trong `vnp_IpAddr`), ô RAM Windows.
- **Tunnel (ngày 4):** Tailscale Funnel nhận origin chứng chỉ tự ký qua `https+insecure://`; chỉ cổng 443, 8443, 10000; `--bg` giữ qua khởi động lại; băng thông và chính sách gói miễn phí không công bố (ghi hạn chế).
- **ZAP (ngày 5):** 2.17.0, Java 17. Heap `-Xmx1024m` trong `.ZAP_JVM.properties`, chỉ có hiệu lực với `zap.bat` (không dùng `ZAP.exe`). Chạy bằng Automation Framework (`-cmd -autorun <tệp>.yaml`, mỗi ngữ cảnh một tệp). **Client Spider** (`firefox-headless`) thay AJAX Spider (đã bị gỡ khỏi bản weekly/nightly). Java không tin CA mkcert nên dùng trust store riêng. OpenAPI lấy từ backend chạy trực tiếp (`/docs-json`, không qua Nginx vì Nginx chỉ chuyển `/api/`), 45 URL; **thiếu thân JSON** của POST login, register, tạo sản phẩm (DTO không có `@ApiProperty`).
- **VNPay IPN (kiểm một phần):** IPN URL khai ở cổng sandbox. **Chưa có nguồn chính thức** về chính sách gọi lại IPN (nguồn thứ ba: tối đa 10 lần, cách 5 phút): cần đối chiếu tài liệu VNPay rồi chốt `EXPIRY_GRACE_MINUTES` (QĐ 14).

## 1. Mục tiêu và điều kiện xong

**Phạm vi:** ModSecurity + CRS trong Nginx (`DetectionOnly` rồi chặn thật, có cờ tắt cho k6 tuần 13); `limit_req` cho `/api/auth/login`; HTTPS mkcert + security header; UFW chỉ mở 22, 80, 443; tunnel cố định cho demo từ xa và IPN; kiểm thử từ máy chính qua LAN (không qua tunnel): ZAP trước/sau WAF, SQLi, XSS, đăng nhập sai liên tục; `COOKIE_SECURE=true`, `VNPAY_RETURN_URL` HTTPS, healthcheck `web`, hai kịch bản k6, ghi RAM thực đo vào 12.2.

**Xong khi:**

- [x] WAF chặn SQLi, XSS, path traversal mẫu bằng 403 kèm audit log; đổi `On`/`DetectionOnly`/`Off` bằng `.env` (ngày 2).
- [x] Luồng bình thường không bị chặn nhầm khi `On` (BM11); mỗi ngoại lệ có lý do ở Phụ lục F. **Ngày 6 đã chạy BM6, BM11; còn nợ ghi nhận:** kết quả Đạt/Lỗi từng ca và Phụ lục F (điền).
- [x] `limit_req` đăng nhập: sai liên tục nhận 429, chờ thì đúng lại được, `LOGIN_RATE` nới không sửa cấu hình (ngày 4).
- [x] HTTPS không cảnh báo; 80 chuyển sang 443 (trừ `/nginx-health`); cookie `Secure`; chat qua `wss`; header ở mọi phản hồi gồm 429 (ngày 3-4).
- [x] UFW chỉ mở 22, 80, 443; từ máy chính không nối được 3000, 5432, 6379, 9092 (ngày 4).
- [x] Tunnel cố định chạy như dịch vụ hệ thống; URL không đổi sau tắt/bật và khởi động lại VM; từ 4G đăng nhập và chat được (ngày 4).
- [x] IPN là kênh VNPay duy nhất: thanh toán thật qua tunnel thành `PAID` ở `DetectionOnly` lẫn `On`; đơn quá hạn không IPN tự hủy; IPN muộn ghi `LATE_PAID` (BM29-BM34).
- [ ] Báo cáo ZAP **trước** WAF (`Off`) và **sau** WAF (`On`), qua LAN, cùng cấu hình, HTML + JSON, có giới hạn heap. **Một phần:** "trước" xong ngày 5 (Phụ lục G); "sau" đã chạy ngày 6; còn nợ ghi nhận: thư mục báo cáo, bảng đối chiếu BM26, RAM Windows ba lượt (điền).
- [ ] RAM Nginx + ModSecurity và tunnel ghi vào Phụ lục E; không `OOMKilled`; `available` không chạm 300 MB. **Một phần:** đã đo nhàn rỗi (ngày 4) và lượt ZAP khách (E2); ngày 6 đã đo ZAP "sau", `read.js`, upload; còn nợ ghi nhận: số vào Phụ lục E, E2 và kết luận không `OOMKilled`, `available` thấp nhất (điền).
- [ ] Hồi quy: `lint`, `test`, `build` xanh (ngày 4). **Ngày 6 đã chạy** HT4, HT13, HT16, HT17 tuần 10 trên Nginx mới (BM28); còn nợ ghi nhận: kết quả (điền).

**Ngoài phạm vi:** chatbot (tuần 12); k6 chính thức và đo chi phí WAF (13); CI, rà `mem_limit`, ZAP lần cuối (14); paranoia level > 1; luật ModSecurity tự viết; `limit_req` cho toàn `/api/`; Redis cho rate limit; fail2ban; SIEM; CSP nonce; tự host font; HTTP/2, 3; `DOCKER-USER`; Named Tunnel và tên miền riêng; đối soát chủ động với VNPay; trang 403 dạng JSON; tính năng mới; tag phát hành mới.

## 2. Các quyết định (QĐ)

**Đã xong, chỉ giữ điều cần nhớ:**

- **QĐ 2 (ngày 1):** image WAF dựng sẵn, ghim digest; `nginx/Dockerfile` hai tầng (build frontend, chép `dist` + cấu hình vào image WAF); giữ `shop-web:vm-plain` làm đường lui.
- **QĐ 3 (ngày 2):** `modsecurity on` ở cấp `server`, **tắt** cho `/assets/` và cổng 80. WebSocket chỉ kiểm ở bước bắt tay, khung tin nhắn **không** được đọc (hạn chế).
- **QĐ 4 (ngày 2):** CRS paranoia 1, ngưỡng mặc định, không luật riêng. Quy trình: `DetectionOnly` → chạy mọi luồng BM11 → gom luật kích hoạt trên luồng hợp lệ → **ngoại lệ hẹp** (mã luật + đường dẫn/tham số) → `On` → chạy lại BM7-BM10. Ngoại lệ ở `nginx/modsec/REQUEST-900-...` (trước CRS) và `RESPONSE-999-...` (sau CRS, đang trống). Hiện có 2: `1000001` (bỏ luật 920350 vì Host là IP VM), `1000002` (bỏ `ARGS:json.password` ở login/register). **Phụ lục F chưa điền kết quả BM11.** `RESPONSE-999` trống là đúng: cả hai ngoại lệ đều dùng `ctl:` nên đặt trước CRS được; audit log 05/11-11/11 không có luật phản hồi nhóm 950-959 nào kích hoạt. Chỉ dùng tệp này khi cần `SecRuleRemoveById`/`SecRuleUpdateTargetById`; lần đầu thêm luật thì kiểm `nginx -t` và thử lại request để chắc tệp được nạp.
- **QĐ 5:** `.env` có `MODSEC_RULE_ENGINE` (`On`/`DetectionOnly`/`Off`) và `LOGIN_RATE` (`5r/m`; nới `1000r/s` khi đo); đổi rồi `docker compose -f docker-compose.vm.yml up -d web`. "Tắt" là `SecRuleEngine Off`, module vẫn nạp nên số đo tuần 13 còn một phần chi phí nạp module (ghi báo cáo). Ma trận cờ: Phụ lục C.
- **QĐ 6:** audit log JSON vào volume `waf_logs`, phần `AHZ` (không ghi thân request/response); `web` giới hạn log `10m x 3`. Log vẫn có thể chứa dữ liệu nhạy cảm: không đưa lên Git, che trước khi chụp ảnh. **BM12 chưa ghi nhận.**
- **QĐ 7 (ngày 4):** `location = /api/auth/login` có `limit_req zone=login burst=5 nodelay`, trả 429; `5r/m` cho khoảng 6 lần liền rồi 429. Đếm theo IP, mất trạng thái khi tạo lại container. Mở rộng sang đăng ký, `refresh`, `/api/`: **không làm**, trừ khi được xác nhận.
- **QĐ 8 (ngày 3):** mkcert, SAN gồm IP VM, `localhost`, `127.0.0.1`; để ở `nginx/certs/` (ngoài Git), volume chỉ đọc. Nginx nghe `8443 ssl` (user `nginx` không bind cổng < 1024), map `443:8443`; TLS 1.2/1.3. `chmod 644` hai tệp `.pem` (lab, ghi hạn chế). Cổng 80 (8080 trong container): 301 sang HTTPS trừ `/nginx-health`. **`curl.exe` cần `--ssl-no-revoke`**; không dùng `-k` làm bằng chứng BM1.
- **QĐ 9 (ngày 3):** `snippets/security-headers.conf` (`nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, CSP), `always`; include ở cấp `server` và lại ở `/assets/`, `/index.html` (có `add_header` riêng nên không kế thừa). Đã gỡ `X-Upstream` (phân phối tuần 13 lấy từ `up=$upstream_addr`). Không dùng HSTS.
- **QĐ 10 (ngày 3):** CSP ở chế độ `Report-Only` (`default-src 'self'`, `script-src 'self'`, `style-src 'self' 'unsafe-inline' https://fonts.googleapis.com`, `font-src https://fonts.gstatic.com`, `img-src 'self' data:`, `connect-src 'self' wss:`, `object-src 'none'`, `frame-ancestors 'none'`, `base-uri 'self'`); duyệt mọi trang không vi phạm. ZAP 09/11 xác nhận vẫn `Report-Only`. **(điền: giữ hay chuyển sang chặn; làm sau ngày 6 để không lệch hai báo cáo ZAP)**
- **QĐ 11:** `COOKIE_SECURE=true`; `VNPAY_RETURN_URL=https://<URL tunnel>/api/payments/vnpay/return`; `TRUST_PROXY=1`. Cookie gắn tên miền nên phải đăng nhập lại trên URL tunnel.
- **QĐ 12 (ngày 4):** UFW `default deny incoming`, cho phép `22/tcp`, `80/tcp`, `443/tcp`. Docker bỏ qua UFW với cổng đã publish, nên **lớp bảo vệ thật của Postgres, Redis, Kafka, backend là không publish cổng**; báo cáo không viết "UFW chặn Postgres".
- **QĐ 13 (ngày 4):** **Tailscale Funnel** (`https://<máy>.<tailnet>.ts.net`), chạy ngoài compose. Bật `sudo tailscale funnel --bg https+insecure://localhost:443`; xem `tailscale funnel status`; tắt `sudo tailscale funnel reset`. Origin là cổng **443** (trỏ cổng 80 gây vòng lặp chuyển hướng). Qua tunnel mọi request chung một IP nên `limit_req` đếm gộp, và nhà cung cấp có thể lọc trước ModSecurity: số liệu chính thức luôn lấy từ LAN, **tắt tunnel khi đo k6 và quét ZAP**. Tunnel bật thì toàn site công khai: chỉ bật khi cần. Thanh toán VNPay làm hết trên URL tunnel.
- **QĐ 17:** `web` `mem_limit` 384 MB (ModSecurity giữ thân request upload tới 10 MB). Nhàn rỗi ngày 4: `web` 43,2 MiB, `tailscaled` RSS 34,8 MiB (ngoài compose, không có `mem_limit`). Ngưỡng dừng `available` 300 MB.
- **QĐ 18:** `.env` VM thêm `MODSEC_RULE_ENGINE`, `LOGIN_RATE`, `COOKIE_SECURE`, `VNPAY_RETURN_URL`, `VNPAY_QUERY_ENABLED=false`. Compose phải có `LOGIN_RATE: ${LOGIN_RATE:-5r/m}` (mặc định bắt buộc, nếu không `nginx -t` lỗi vì `envsubst`). Frontend: `lib/api.ts` ánh xạ 429 sang tiếng Việt (BM17); `pages/order-detail-page.tsx` bỏ nút kiểm tra thanh toán. k6 chạy HTTPS (`insecureSkipTLSVerify`).
- **QĐ 19:** Jest/e2e giữ nguyên, thêm ca cho cờ tắt (xong ngày 4); còn lại kiểm tay 34 ca BM (mục 4). Không dùng sqlmap, nikto.

**QĐ 14. IPN là kênh xác nhận VNPay; `querydr` tắt bằng cờ** (xong (a)-(g) ngày 4):

- (a) `GET /api/payments/vnpay/ipn` giữ nguyên: kiểm chữ ký, khóa dòng đơn, đối chiếu số tiền, idempotent.
- (b) `VnpayService.queryEnabled` đọc `VNPAY_QUERY_ENABLED` lúc dùng (mặc định tắt); khi tắt, `syncVnpayPayment` trả trạng thái đã lưu, nên `/return`, `check-payment`, tự hủy quá hạn, hủy thủ công đều không hỏi VNPay.
- (c) `/return` chỉ kiểm chữ ký rồi chuyển hướng theo trạng thái đã lưu. (d) Gỡ nút "Kiểm tra thanh toán"; trang đơn tự tải lại mỗi 3 giây trong 90 giây; endpoint `check-payment` giữ lại.
- (e) Đơn VNPAY còn `PENDING` sau hạn URL + `EXPIRY_GRACE_MINUTES` thì tự hủy dưới khóa dòng; IPN đến sau khi hủy cho `LATE_PAID` kèm log hoàn tiền thủ công.
- (f) IPN URL khai một lần ở sandbox; tunnel phải chạy khi thanh toán. (g) Jest: mock `vnpay` thêm `queryEnabled: true`, thêm nhóm ca cho cờ tắt; e2e đặt `VNPAY_QUERY_ENABLED=true`.
- (h) Giới hạn Nginx chỉ cho `/ipn` đi qua với Host tunnel: tùy chọn, **chưa làm**.

**QĐ 15. ZAP:** chạy trên máy chính (heap ~1 GB), vào VM bằng `https://<IP>` qua LAN, **không qua tunnel**. Hai phiên giống hệt, chỉ khác `MODSEC_RULE_ENGINE`: `Off` (trước), `On` (sau); cả hai có HTTPS, header, `LOGIN_RATE` nới (nếu không bị 429). Mỗi ngữ cảnh một lượt: khách (spider + Client Spider + OpenAPI), xác thực, người dùng, admin **chỉ thụ động và spider** (quét chủ động sẽ sửa/ẩn/hủy dữ liệu thật). `pg_dump` trước mỗi lượt chủ động; không chạy cùng k6. Báo cáo lưu ngoài Git (`/measure` trong `.gitignore`). Lần quét cuối ở tuần 14. _Xong "trước WAF"; "sau WAF" ngày 6._

**QĐ 16. Lượt ZAP "ban đầu"** (trước khi sửa Nginx): **bỏ** (đã chốt ngày 1, theo `PROJECT_CONTEXT.md`); mốc "trước hardening" là header lưu bằng `curl.exe -I` ở `measure\before\`. Ghi vào báo cáo rằng không có lượt ZAP ban đầu.

**QĐ 20. Tài liệu cần cập nhật (chưa làm, ngày 7;** `/docs` trong `.gitignore`, chỉ ở máy bạn):

- `PROJECT_CONTEXT.md`: mục 4 (image WAF, CRS, mkcert, tunnel, ZAP), 5 (sơ đồ), 11 (tuần 1-11 xong), 12.2 (số đo), 12.3 (QĐ 14), 12.9 và 12.10 (hạn chế mới).
- `docs/vm-setup.md`: HTTPS, UFW, bật/tắt tunnel và URL cố định, khai IPN URL, đổi cờ, `VNPAY_QUERY_ENABLED`, **sửa Nginx/frontend phải `build web` (chỉ đổi `.env` thì `up -d web` đủ)**, dừng container dev trước khi đo.
- `docs/troubleshooting.md`: healthcheck bị chuyển hướng, chứng chỉ hết khớp khi đổi IP, `curl.exe --ssl-no-revoke`, chặn nhầm, đơn VNPay kẹt `PENDING` vì IPN không tới.

**Cần xác nhận:** lượt ZAP "ban đầu" (16), `EXPIRY_GRACE_MINUTES` và phần đệm cho hủy thủ công (14), mở rộng `limit_req` (7). Ghi các QĐ đã chốt (2, 5, 8, 13, 14, 15) vào `PROJECT_CONTEXT.md`.

## 3. Thứ tự làm và mốc

Cả tuần làm trong VM (quy tắc chuyển môi trường như tuần 10: `wsl --shutdown`, kiểm RAM trống Windows trước khi bật gì). Phiên ZAP theo checklist 12.2: đóng VS Code, DBeaver, chỉ một tab Brave. Quỹ giờ ~29,5 giờ, đệm ~0,5 giờ; trễ thì cắt theo mục 8.

**Ngày 1-5 (xong):**

1. Ngày 1: đối chiếu mục 0; `.gitignore`, `.dockerignore`; tag `shop-web:vm-plain`; dựng WAF `DetectionOnly`; nâng `mem_limit`.
2. Ngày 2: tinh chỉnh `DetectionOnly`, ngoại lệ hẹp, bật `On`, BM7-BM10, cờ đổi được.
3. Ngày 3: IP cố định, mkcert, HTTPS, 301, header ở mọi `location`, CSP `Report-Only`, `COOKIE_SECURE=true`, sửa k6 (BM1-BM5).
4. Ngày 4: tunnel, IPN URL, cờ `VNPAY_QUERY_ENABLED` + frontend + Jest, `limit_req`, UFW, 4G, IPN thật (BM15-BM24 trừ RAM của BM24, BM29-BM34); `lint`, `test`, `build` xanh. **Còn nợ:** biến thể `querydr`; chính sách IPN và `EXPIRY_GRACE_MINUTES`; Phụ lục F; trạng thái CSP cuối; RAM `tailscaled` lúc có chat (BM24); các ô RAM còn lại (cùng ngày 6).
5. Ngày 5 (09/11): chuẩn bị phiên ZAP (heap 1 GB, trust store, cờ `Off`, `1000r/s`, tunnel tắt, `docker ps` chỉ `shop-vm-*`, OpenAPI 45 URL, `pg_dump` kèm thử khôi phục), rồi quét "trước WAF" (xác thực, khách, người dùng, admin thụ động). **Mốc đạt:** ba báo cáo ở `measure/zap/before-waf/`; sau quét 6 container `healthy`, `OOMKilled` false, `RestartCount` 0, `available` 1834 MB, swap 0, đĩa còn 5,7 GB; `audit.log` không đổi từ 08/11 (đúng khi WAF `Off`). **Còn nợ:** cách tạo trust store; biến thể `querydr` (làm sớm hoặc dồn sang ngày 7).

**Ngày 6 (xong; kế hoạch giữ nguyên để đối chiếu):**

1. **Khôi phục CSDL về `~/shop-before-zap.sql` và `FLUSHALL` Redis** (lệnh ở Phụ lục D); đặt `MODSEC_RULE_ENGINE=On`.
2. Quét "sau WAF" cùng cấu hình: chạy lại đúng `guest.yaml`, `user.yaml`, `admin.yaml`, cùng dòng lệnh; ghi RAM VM và Windows của **cả ba lượt**.
3. Đối chiếu hai báo cáo (cảnh báo còn lại ở cả hai là việc của ứng dụng, không của WAF).
4. Chụp lại BM7-BM10, BM15 (audit log đã che trường nhạy cảm).
5. `read.js` 5 phút kèm `free -m`, `OOMKilled`, `RestartCount`, `dmesg`; điền Phụ lục E.
6. Hồi quy cuối (BM28).
7. Cuối ngày: đặt lại `LOGIN_RATE=5r/m` và `MODSEC_RULE_ENGINE` theo phiên kế tiếp (Phụ lục C); bật lại tunnel khi cần VNPay.

**Mốc ngày 6:** hai báo cáo ZAP, bảng RAM đầy đủ, mọi ca BM có Đạt/Lỗi kèm bằng chứng. **Trạng thái:** ngày 6 đã hoàn thành; việc còn lại là nhập kết quả vào tệp (điền).

**Nợ ghi nhận sau ngày 6 (làm cùng ngày 7, không phải việc mới):**

- Bảng Đạt/Lỗi BM6, BM11-BM14, BM24-BM28 kèm bằng chứng (BM7-BM10 đã xong ngày 11/11/2026); Phụ lục F (kết quả BM6/BM11, ngoại lệ mới nếu có, cột "ngày" cho hàng 1, 2; cột "chạy lại BM7-BM10" đã điền từ bằng chứng ngày 6).
- Phụ lục C: ô "Kafka consumers" của lượt ZAP "trước"; Phụ lục E, E2 (lượt "sau" và RAM Windows); bảng BM26 vào Phụ lục G.
- Việc nợ từ ngày 1-5, chưa gắn với ngày 6: biến thể `querydr`; `EXPIRY_GRACE_MINUTES` và phần đệm hủy thủ công (QĐ 14); cách tạo trust store ZAP; lượt ZAP "ban đầu" (QĐ 16); HT14 tuần 10; RSS `tailscaled` lúc có chat (BM24).
- Đã mở khóa vì xong hai lượt ZAP: quyết định CSP giữ `Report-Only` hay chặn thật (QĐ 10) và xử lý cảnh báo Phụ lục G. Chưa làm, chưa quyết, cần xác nhận trước khi sửa.
- Trạng thái cờ cuối ngày 6 (`LOGIN_RATE`, `MODSEC_RULE_ENGINE`, tunnel bật hay tắt, `VNPAY_URL_TTL_MINUTES`): (điền).

**Ngày 7 (~2,5 giờ, chưa làm; cộng thêm "Nợ ghi nhận sau ngày 6" ở trên):** tài liệu theo QĐ 20; hạn chế mới vào 12.9, 12.10; ảnh và ghi chú cho chương tường lửa (viết đầy đủ ở tuần 15); `git status` không có chứng chỉ, khóa, audit log, báo cáo ZAP, trust store, `docker-compose.expose.yml` (chưa theo dõi, **không** đang áp dụng: xóa hoặc đưa vào `.git/info/exclude`); commit.

**Tiến độ ngày 7 (cập nhật 11/11/2026):** _đã xong:_ đọc audit log và kết luận ba luật bất thường (mục 4, "Bằng chứng bổ sung"); QĐ 16; ghi chú Phụ lục F. _Còn lại:_ xem URI của 58 hit `920330` ở giờ 03h và 1 hit ở giờ 07h (UTC, 10/11); biến thể `querydr`; BM24 (RSS `tailscaled` lúc có chat); bảng Đạt/Lỗi BM6, BM11-BM14, BM24-BM28; Phụ lục C, E, E2, G (BM26); `EXPIRY_GRACE_MINUTES`; cách tạo trust store ZAP; HT14 tuần 10; tài liệu theo QĐ 20; hạn chế 12.9, 12.10; ảnh cho chương tường lửa; dọn `git status` và commit.

**Cần nhớ khi làm tiếp:**

- **Cổng:** image WAF chạy user `nginx`, nghe 8080 và 8443; compose map `80:8080`, `443:8443`. Healthcheck `web` dùng `http://127.0.0.1:8080/nginx-health`. Sau quét, `docker ps` chỉ `web` publish `80` và `443` (ở `127.0.0.1` và `192.168.99.144`, không phải `0.0.0.0:443`); đổi IP VM phải sửa cả dòng `ports` lẫn chứng chỉ mkcert. Ghi đúng như vậy vào BM21 và `docs/vm-setup.md`.
- **Sửa Nginx hoặc frontend phải `build web`**; chỉ đổi `.env` thì `up -d web` đủ.
- **Tunnel:** sau khi tắt để đo, bật lại bằng lệnh ở QĐ 13. Đổi `VNPAY_RETURN_URL` thì `up -d --force-recreate backend-1 backend-2` và đăng nhập lại trên URL tunnel.
- **IPN ký tay (BM31, BM33):** sinh query bằng `node -e` trong container backend (HMAC-SHA512 với `VNPAY_HASH_SECRET`, cùng thuật toán `canonical` của `vnpay.service.ts`, `vnp_Amount` = tiền × 100). IPN ký tay lên đơn `PENDING` sẽ đổi nó thành `PAID` thật: chỉ dùng đơn thử. BM32 tạm đặt `VNPAY_URL_TTL_MINUTES=1`, **đặt lại 15 sau khi kiểm**.
- **Container dev** (`shop-postgres-1`, `shop-redis-1`) từng chạy nhầm trên VM, làm sai RAM và thêm cổng loopback; dừng bằng `docker compose -f docker-compose.yml down` (không `-v`). Kiểm lại trước mỗi phiên đo và ZAP.
- **ZAP:** mở bằng `zap.bat`; kế hoạch ở `measure/zap/plans/` (`auth-check`, `guest`, `user`, `admin`.yaml); mật khẩu qua biến môi trường `ZAP_*`, không nằm trong tệp. Trust store riêng `measure/zap/zap-truststore.jks` nạp qua `-Djavax.net.ssl.trustStore` trong `.ZAP_JVM.properties` (không tắt kiểm chứng chỉ). **(điền: cách tạo trust store.)** Mật khẩu trust store hiện trong log: không đưa log vào Git hay dán vào báo cáo.
- **Cấu hình ZAP:** ngữ cảnh chỉ `https://192.168.99.144/.*`; loại `/api/auth/logout`, `/api/auth/register`, `/api/socket.io/`; đăng nhập JSON tới `/api/auth/login`, `Authorization: Bearer {%json:accessToken%}`, kiểm đăng nhập `poll` ở `/api/users/me`; Default Policy, `maxRuleDurationInMins: 5`, `maxScanDurationInMins: 60` (không lượt nào chạm). Admin: spider + 9 GET `requestor`.
- **Lượt "trước WAF":** khách ~14 phút 41 giây tổng (quét chủ động 11 phút 46 giây), người dùng ~16 phút (12 phút 37 giây chủ động), admin ~36 giây; spider thấy **97 URL ở cả ba lượt**. Lệch cấu hình đã biết: lượt khách chạy kèm `-silent`, hai lượt kia không (chỉ ảnh hưởng kiểm cập nhật); ngày 6 dùng một dòng lệnh cho cả ba.
- **Dữ liệu:** dump 09/11 08:32 có `users` 7, `orders` 74 (`sha256` `2926b655...c6958fc7`); khôi phục thử và thật đều chạy được. Sau quét: `users` 8, `orders` 79, `processed_events` 158 (dump: 148, suy ra từ dòng `COPY`, chưa xác nhận bằng truy vấn); chưa tách phần do ZAP hay thao tác tay.
- **Log backend:** quanh các lượt quét chỉ có 6 dòng `ERROR`, đều là Kafka lúc khởi động (tự nối lại sau 12 giây): bằng chứng phụ cho BM14.
- **Không sửa gì giữa hai lượt ZAP:** mọi thay đổi Nginx/ứng dụng trước khi xong "sau WAF" làm lệch báo cáo. Hai lượt đã xong (ngày 6), nên xử lý cảnh báo ở Phụ lục G (ẩn `X-Powered-By`, CSP chặn thật, `Cache-control`) nay **được phép** làm, nhưng chưa làm và cần xác nhận. Cho lượt ZAP lần cuối (tuần 14): đừng để kế hoạch trỏ báo cáo về thư mục cũ (ghi đè), dùng cùng cờ `-silent` cho mọi lượt, và đặt mọi thao tác ghi dữ liệu (BM6, BM11, BM14, upload) sau các lượt quét.

## 4. Checklist kiểm thử

`lint`, `test`, `build` (backend, frontend) xanh trước và sau tuần. Test tay **34 ca BM**, bảng kết quả theo mẫu tuần 9, 10 (nằm ngoài tệp này). Lệnh trong VM là bash, trên máy chính là PowerShell (`curl.exe --ssl-no-revoke`, không dùng alias `curl`). Một tài khoản ADMIN và hai tài khoản khách ở các cửa sổ riêng.

**Đã xong:**

- [x] **BM1-BM5 (HTTPS, cookie, header, ngày 3):** không cảnh báo, SAN là IP VM; 80 trả 301, `/nginx-health` 200; cookie `refreshToken` có `Secure`, `HttpOnly`, `SameSite=Lax`, `Path=/api/auth`; `curl.exe -I` mọi loại phản hồi (gồm 404, 429) đủ header, không còn `X-Upstream`; Console không báo vi phạm CSP.
- [x] **BM15-BM18 (rate limit, ngày 4):** 15 lần login sai cho khoảng 6 lần 401 rồi 429 (`access.log` có `up=-`, log lỗi có `limiting requests`); sau ~12 giây đúng lại được; sai 3 lần rồi đúng không bị chặn, 429 hiện thông báo tiếng Việt; `LOGIN_RATE=1000r/s` thì `k6/orders-20.js` chạy 20 đơn không 429, đã đặt lại `5r/m`.
- [x] **BM19-BM21 (UFW, cổng, ngày 4):** `ufw status verbose` đúng, giữ sau reboot, SSH vào được; `Test-NetConnection` mở 22, 80, 443 và không mở 3000, 3001, 5432, 6379, 9092, 8080; `docker ps`, `ss -tlnp` chỉ `web` publish 80, 443.
- [x] **BM22, BM23 (tunnel):** từ 4G tải trang, đăng nhập, đặt COD, chat hai chiều; SQLi của BM7 qua tunnel (ghi lớp nào chặn, không dùng làm số liệu chính thức).
- [x] **BM29-BM34 (IPN):** đơn VNPay thật qua tunnel ở `DetectionOnly` rồi `On` (log `web` có `/ipn` mã 200, backend `APPLIED_PAID`, DB `PAID`/`SUCCESS`/`provider_txn_no`, không có `queryDr`) (BM29); `/return` chỉ kiểm chữ ký, trang đơn tự chuyển `success`, sai chữ ký về `/orders?vnpay=invalid` (BM30); IPN cũ trả `02`, sai chữ ký `97`, số tiền lệch `04` (BM31); đơn không trả tiền tự `CANCELLED`, hoàn tồn kho (BM32); IPN đến sau khi hủy trả `00`, ghi `LATE_PAID`, đơn vẫn `CANCELLED` (BM33); URL không đổi sau tắt/bật tunnel và khởi động lại VM, thanh toán lần hai vẫn `APPLIED_PAID` (BM34).

**B. WAF** (ngày 2 đã chạy theo mốc; **BM7-BM10 đã ghi nhận Đạt và tick ngày 11/11/2026** (ngày 6), bằng chứng ở VM `~/bm-evidence/`: `bm7-on`, `bm7-detectiononly`, `bm8-on`, `bm9-on`, `bm10-on` (`.audit.json` đã che + `.access.log`); BM6, BM11-BM14 **chưa ghi nhận Đạt/Lỗi từng ca**: điền khi lập bảng kết quả):

- [ ] BM6 `DetectionOnly`: chạy toàn bộ luồng BM11 bằng tay; ghi số dòng audit log và luật kích hoạt trên luồng hợp lệ (đầu vào Phụ lục F).
- [x] BM7 SQLi (`On`): `curl.exe -i --ssl-no-revoke "https://<IP>/api/products?q=%27%20OR%201%3D1--"` và biến thể `UNION SELECT` trả 403, audit log có mã luật nhóm SQLi, đúng đường dẫn và thời điểm. Ở `DetectionOnly` cùng lệnh trả phản hồi ứng dụng và vẫn có log. **Đạt (11/11/2026):** `On` trả 403 cho `' OR 1=1--` và `UNION SELECT` tại `/api/products`, luật 942100 (cả hai) cùng 942190, 942360 (ở `UNION`) và 949110, `access.log` có `up=-` (không tới backend); `DetectionOnly` trả 200, vẫn ghi cùng bộ luật, `up=` là địa chỉ backend (hai request đi hai backend khác nhau). Đối chứng `/api/products?limit=1` trả 200.
- [x] BM8 XSS: `q=%3Cscript%3Ealert(1)%3C%2Fscript%3E` và `<script>` trong thân JSON `POST /api/auth/register` (họ tên) trả 403, có log. **Đạt (11/11/2026):** cả hai trả 403 (ca POST đúng `/api/auth/register`), luật 941100, 941110, 941160, 941390 và 949110, `up=-`; không tạo tài khoản thử (`users` với email thử = 0).
- [x] BM9 Path traversal: `/api/uploads/..%2f..%2fetc%2fpasswd`, `/api/../.env` trả 403 hoặc 404 (ghi ai trả: WAF hay ứng dụng). **Đạt (11/11/2026):** cả hai trả 403 do **WAF** (có dòng audit, `up=-`), không phải ứng dụng hay Nginx; luật 930100, 930110 (thêm 930130 ở `/api/../.env`) và 949110; gửi bằng `curl.exe --path-as-is` nên URI giữ nguyên.
- [x] BM10 `User-Agent` của công cụ quét phổ biến: ghi cái quan sát được (chặn hay chỉ cộng điểm). **Đạt, ghi quan sát (11/11/2026):** `sqlmap` và `Nikto` trên URL sạch `/api/products?limit=1` đều **bị chặn hẳn** (403) bởi luật 913100 và 949110, `up=-`: User-Agent là tác nhân duy nhất, không chỉ cộng điểm.
- [ ] BM11 **Không chặn nhầm (`On`):** (a) đăng ký `Nguyễn Văn A`, `O'Brien`; (b) địa chỉ `Số 12/3, ngõ 45, P. Cầu Giấy`; (c) tìm `iPhone 15 Pro Max 256GB`, `RAM 16GB & SSD`; (d) checkout COD; (e) VNPay đi, về với chuỗi `vnp_*` dài và IPN qua tunnel (đã kiểm cùng BM29); (f) upload 5 ảnh gần 2 MB (không 413, không 403); (g) admin lưu `specs` JSON lớn; (h) chat có ký tự đặc biệt; (i) tải lại trang đã qua cache Redis.
- [ ] BM12 Audit log có thời điểm, IP nguồn, đường dẫn, mã và thông điệp luật, điểm anomaly; thân 403 không lộ tên luật hay đường dẫn nội bộ; kiểm log có chứa mật khẩu, cookie không và cách che có tác dụng.
- [ ] BM13 Cờ: `Off` (tạo lại `web`): BM7 trả phản hồi ứng dụng và **không** có dòng log mới; `DetectionOnly`: không chặn, có log; `On`: chặn, có log. Ghi thời gian từ lúc đổi `.env` tới lúc có hiệu lực.
- [ ] BM14 Ứng dụng tự đứng vững khi WAF `Off`: với payload SQLi của BM7, backend không 500, không lộ thông báo Postgres, không đổi dữ liệu.

**Bằng chứng bổ sung 11/11/2026** (`~/audit-now.log`, sao chép từ volume `waf_logs`; phủ từ 05/11 05:06:08 đến 11/11 04:53:15, giờ UTC). **Chưa đủ để tick BM6, BM11-BM14** (thiếu bảng kết quả từng ca):

- Luật kích hoạt nhiều nhất: `949110` (32.177), `920330` (14.472), `942100` (9.321), `942160` (5.040), `920350` (4.746). **Không có luật phản hồi nhóm 950-959 nào.** Chưa kiểm cấu hình kiểm thân phản hồi (`SecResponseBodyAccess`): nếu tắt thì nhóm này không chạy, nên kết luận "không có" chỉ có nghĩa trong cấu hình hiện tại.
- `docker logs web` có 6 request 403, đều là BM7-BM10 (04:51-04:53 UTC, 11/11): điểm anomaly 20, 20, 10, 15, 5, 5 (hai ca 5 điểm là `913100`, `sqlmap`/`Nikto`); không có 403 nào của luồng hợp lệ trong phần log còn lại. `docker logs` xoay vòng (`max-size 10m`, `max-file 3`) nên **không phủ lượt ZAP**; audit log trong volume mới đầy đủ.
- `920350`: 4.746 hit, trong đó 4.729 hit vào 06/11 06h UTC, 1 hit vào 08/11, 16 hit vào 10/11 02h. Từ 07/11 trở đi chỉ còn 17 hit nên ngoại lệ `1000001` đang hoạt động. Nguyên nhân 4.729 hit: giả thuyết là lúc đó `Host` chưa phải IP VM (ngày 3 cố định IP), **chưa xác nhận**. 16 hit cuối có thể là `Host` khác IP VM (ngoại lệ chỉ khớp `192.168.99.144`), chưa kiểm.
- `920330` (User-Agent rỗng): 14.472 hit, trong đó 14.413 hit vào 10/11 02h UTC, 58 hit vào 03h, 1 hit vào 07h. Luật mức `NOTICE`, paranoia 1, chỉ cộng điểm `notice_anomaly_score` (giá trị chưa xác nhận) nên một mình không đạt ngưỡng 5. URI là các endpoint từ OpenAPI của ZAP (có cả giá trị mẫu `1.2`). Kết luận: do lượt ZAP "sau WAF" (khoảng 10/11, 02h-03h UTC; chưa đối chiếu với `run-*.log`). **Còn kiểm:** URI của 58 hit giờ 03h và 1 hit giờ 07h; duyệt site bằng trình duyệt thật rồi đếm lại để chắc luồng hợp lệ không kích hoạt luật này.
- `200002`: 388 hit, tất cả ở `/api/admin/products/1.2/images` (id mẫu của ZAP, thân multipart hỏng). Luật thuộc cấu hình gốc của image, không thuộc CRS, nên ngoại lệ theo tag `OWASP_CRS` không áp dụng được. Chưa kiểm mã trả về; kiểm lọc log nên grep cả `400` ngoài `403`.
- **Còn thiếu để tick:** BM11 (a)-(i) từng ca kèm kết quả; BM12 (thân 403 không lộ tên luật, log có chứa mật khẩu hay cookie không); BM13 (thời gian đổi cờ); BM14 (backend không 500, không lộ lỗi Postgres khi `Off`).

**Còn mở:**

- [ ] BM24 Tắt tunnel: LAN không đổi (đã kiểm). RAM `tailscaled` nhàn rỗi đã đo (34,8 MiB); **chưa ghi nhận lúc có chat mở** (hai tab khách và admin qua URL tunnel, `ps -o rss,cmd -C tailscaled`).
- [ ] BM25 ZAP "trước" (`Off`) và "sau" (`On`) qua LAN, heap giới hạn, mỗi lượt HTML + JSON, cấu hình giống hệt ngoài cờ WAF; ghi RAM Windows trước/sau và `free -m` VM trước/giữa/sau. **Một phần:** "trước" xong ba ngữ cảnh, RAM VM chỉ có lượt khách, RAM Windows chưa ghi; "sau" đã chạy ngày 6 (kết quả, RAM Windows: điền).
- [ ] BM26 Đối chiếu hai báo cáo bằng bảng: cảnh báo theo mức và loại; cái WAF làm biến mất; cái còn lại (header, cookie, thông tin lộ) là việc của ứng dụng. Không viết WAF "làm hệ thống an toàn", chỉ mô tả số liệu.
- [ ] BM27 RAM: Nginx + ModSecurity nhàn rỗi, khi `read.js` 5 phút, khi upload 5 ảnh liên tiếp; `tailscaled`; `free -m`; `OOMKilled` false, `RestartCount` 0; `dmesg | grep -i oom` rỗng; `available` không dưới 300 MB.
- [ ] BM28 Hồi quy tuần 10 trên Nginx mới: HT4, HT13, HT16 (tắt `backend-2` vẫn phục vụ, bật lại nhận request), HT17 (WebSocket giữ 3 phút, dừng instance giữ socket thì nối lại).

## 5. Lưu ý kỹ thuật (lập luận để trả lời hội đồng)

- **`DetectionOnly` trước:** CRS cộng điểm theo luật khớp và chặn khi vượt ngưỡng; luật tổng quát khớp nhầm đầu vào hợp lệ (dấu nháy trong tên, `/` và `&` trong địa chỉ, tìm kiếm). Ngoại lệ càng rộng càng ít chặn nhầm nhưng càng dễ lọt tấn công thật, nên mỗi ngoại lệ gắn mã luật + đường dẫn, có lý do (Phụ lục F), và chạy lại BM7-BM10.
- **WAF không thay sửa lỗi trong code:** Prisma tham số hóa, React escape, validation DTO. Chat có `<script>` an toàn nhờ React, không nhờ WAF. ZAP "sau WAF" ít cảnh báo hơn không có nghĩa ứng dụng hết lỗ hổng; WAF không thấy khung WebSocket.
- **`limit_req` ở Nginx:** chặn trước khi tới Node, hiệu lực chung vì ở điểm vào duy nhất (khác `MessageRateLimiter` đếm trong bộ nhớ từng instance). Đếm theo IP nên NAT hoặc tunnel bị tính chung; `burst` + `nodelay` cho gõ sai vài lần.
- **mkcert, không Let's Encrypt:** không cần tên miền (ràng buộc 0 đồng). Khóa riêng **không bao giờ lên Git**. Đổi IP VM thì chứng chỉ hết khớp. Cookie `Secure` cũ: đăng xuất, đăng nhập lại trước khi kết luận BM3.
- **IPN là kênh duy nhất, `querydr` tắt bằng cờ thay vì xóa:** `querydr` ký đúng từ VM nhận `99`. IPN là cuộc gọi server tới server có chữ ký; backend khóa dòng đơn và đối chiếu số tiền nên không cần hỏi lại VNPay. ReturnUrl do trình duyệt mang về, có thể bỏ dở hoặc giả, nên không đổi trạng thái. Đổi lại, mất IPN (tunnel tắt, URL sai, VM tắt) nghĩa là đơn không tự `PAID`, tiền đã trừ phải hoàn thủ công qua `LATE_PAID`, không có kênh đối soát thứ hai. Bật lại `querydr` bằng `VNPAY_QUERY_ENABLED=true`.
- **Tunnel cố định:** IPN cần địa chỉ công khai ổn định (Quick Tunnel đổi URL, Named Tunnel cần tên miền); đổi lại phụ thuộc chính sách và hạn mức của bên thứ ba.
- **ZAP quét từ LAN, hai lượt chỉ khác cờ WAF:** số cảnh báo chỉ phản ánh Nginx + ModSecurity, không lẫn bộ lọc của tunnel. Quét chủ động sinh dữ liệu thật (đơn, sự kiện `order.created`, `processed_events`): admin chỉ quét thụ động, `pg_dump` trước, cần thì `KAFKA_CONSUMERS_ENABLED=false`.
- **ZAP "trước WAF" không thấy lỗ hổng tiêm:** có thể do ứng dụng đã chặn, nhưng cũng do spec OpenAPI thiếu thân JSON của các POST, `register` và `socket.io` bị loại. Vì vậy BM26 ít khác biệt; chứng cứ về tác dụng của WAF dựa vào BM7-BM10 (403 + audit log) và số dòng audit log lượt "sau WAF", không dựa vào số cảnh báo ZAP.
- **Google Fonts:** không có Internet thì rơi về font hệ thống; CSP phải cho hai tên miền font; tự host font ngoài phạm vi.
- **Giai đoạn 2:** tuần 12 kiểm chatbot qua Nginx + ModSecurity với ~20 câu hỏi (kể cả dạng SQL, HTML), thêm ngoại lệ nếu chặn nhầm; tuần 13 đo chính khi WAF `Off`, `limit_req` nới, thêm một lần `On`; tuần 14 ZAP lần cuối sau khi có chatbot, rà `mem_limit`, `docs/vm-setup.md`.

## 6. Rủi ro còn lại

Đã xử lý (ngày 1-4): ModSecurity vào Nginx, khóa mkcert lên Git, tự khóa SSH khi bật UFW, `COOKIE_SECURE`/CSP/healthcheck/redirect, tunnel cho IPN, lệch hành vi do cờ `VNPAY_QUERY_ENABLED`.

| Rủi ro                                                                                        | Mức        | Cách xử lý                                                                                                                           |
| --------------------------------------------------------------------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| ZAP + VM + Windows hết RAM, số liệu sai mà không báo lỗi                                      | Cao        | Heap ZAP ~1 GB; quét từng ngữ cảnh, nghỉ giữa; ghi RAM Windows và `free -m`; không chạy cùng k6; tắt tunnel, dừng container dev      |
| Mất IPN làm đơn đã trả tiền kẹt `PENDING` rồi bị tự hủy, `querydr` tắt nên không có gì cứu    | Cao        | Tunnel bật khi thanh toán VNPay; `EXPIRY_GRACE_MINUTES` theo tài liệu VNPay; `LATE_PAID` ghi log hoàn tiền thủ công; đưa vào hạn chế |
| WAF chặn nhầm luồng hợp lệ giữa demo hoặc khi thêm chatbot (tuần 12)                          | Cao        | Ngoại lệ hẹp có lý do (Phụ lục F); đổi `DetectionOnly`/`Off` trong vài chục giây; chạy lại BM11 ở tuần 12                            |
| Audit log chứa mật khẩu, JWT, cookie, lọt vào báo cáo hoặc Git                                | Trung bình | Log trong volume ngoài Git, che khi chụp ảnh, `git status` trước mỗi commit (BM12)                                                   |
| Quét chủ động làm hỏng dữ liệu hoặc đầy đĩa                                                   | Trung bình | `pg_dump` trước mỗi lượt, admin chỉ thụ động, log xoay vòng, kiểm `df -h`                                                            |
| Hai báo cáo ZAP không so sánh được (cấu hình hoặc dữ liệu khởi đầu lệch)                      | Trung bình | Ma trận cờ Phụ lục C; khôi phục dump và `FLUSHALL` Redis trước lượt "sau"; ghi số `users`, `orders`, `processed_events` hai lượt     |
| So sánh "trước/sau" gần như trống (ZAP không thấy lỗ hổng tiêm, độ phủ POST thấp)             | Trung bình | Báo cáo ghi đúng số liệu; dùng BM7-BM10 và audit log làm chứng cứ chính                                                              |
| Upload 5 ảnh bị WAF giới hạn thân request (413)                                               | Trung bình | BM11 (f); HT13 ngày 6; giữ `client_max_body_size 11m`                                                                                |
| Phạm vi phình (`limit_req` toàn `/api/`, luật tự viết, paranoia cao, CSP nonce, tự host font) | Trung bình | Danh sách "Ngoài phạm vi"; việc "Cần xác nhận" chỉ làm sau khi được đồng ý                                                           |

## 7. Bằng chứng cần lưu cho báo cáo

- **Cấu hình:** Nginx + ModSecurity đã dùng (không kèm khóa, chứng chỉ); bản CRS, bản image; `mem_limit`.
- **WAF:** bảng Phụ lục F; lệnh `curl.exe` và 403 của BM7-BM10 kèm dòng audit log đã che; cặp ảnh `DetectionOnly` (không chặn, có log) và `On` (chặn, có log); BM13, BM14.
- **Audit log:** sao chép bằng `docker compose -f docker-compose.vm.yml cp web:/var/log/modsec/audit.log ~/audit-now.log` (file này là toàn bộ log từ 05/11, lọc theo giờ để có số riêng từng lượt; `docker logs web` xoay vòng nên không dùng làm bằng chứng chính). Tên trường JSON dùng được: `ruleId`, `time_stamp`, `uri`.
- **Rate limit, HTTPS, UFW, tunnel:** vòng lặp login sai và 429 (BM15), `limiting requests`, `LOGIN_RATE`; khóa xanh, cờ cookie, `curl.exe -I`, CSP (BM1-BM5); `ufw status verbose`, `Test-NetConnection`, `docker ps` (BM19-BM21); ảnh 4G, chat qua tunnel, lớp chặn ở BM23, URL không đổi (BM34), RAM `tailscaled`.
- **IPN:** lệnh `querydr` trả `99` (che TMN, secret; kèm biến thể khi đã chạy), log `web` có `/ipn`, log backend `APPLIED_PAID`, truy vấn DB BM29, kết quả BM31-BM34; ngày quan sát 04/11/2026.
- **ZAP:** hai báo cáo HTML + JSON kèm cấu hình (bản ZAP, ngữ cảnh, heap, cờ); bảng BM26; ghi chú cho tuần 14. Ngày 5 đã lưu ở `measure/zap/before-waf/` (ngoài Git): `zap-before-waf-{guest,user,admin}.{html,json}`, `run-*.log`, `time-*.txt`, `zap-before-free.log`, `zap-before-waf-summary.txt`, `NOTES.txt`; kế hoạch ở `measure/zap/plans/*.yaml`.
- **RAM và hồi quy:** Phụ lục E đã điền (thay dòng "Nginx + ModSecurity" và "cloudflared", nay là tunnel cố định, của 12.2); kết quả `lint`, `test`, `build`; bảng BM1-BM34.

**Hạn chế mới đưa vào 12.9 hoặc 12.10:**

- WAF không đọc khung WebSocket (chat dựa vào React escape); WAF có thể chặn nhầm và ngoại lệ phải duy trì; "WAF tắt" là `SecRuleEngine Off`, module vẫn nạp; audit log có thể chứa dữ liệu nhạy cảm.
- `limit_req` đếm theo IP, mất trạng thái khi tạo lại container, chỉ áp dụng cho đăng nhập.
- Chứng chỉ mkcert chỉ được tin trên máy cài CA và phụ thuộc IP VM; `shop-key.pem` quyền 644 (lab); HSTS vô tác dụng với IP.
- UFW không chặn cổng Docker publish (an toàn nhờ không publish).
- CSP cho `'unsafe-inline'` ở style, phụ thuộc Google Fonts (nếu còn `Report-Only` thì ghi rõ).
- Tunnel phụ thuộc dịch vụ miễn phí bên thứ ba và công khai toàn site khi bật; thanh toán VNPay phải làm trên URL tunnel (cookie gắn tên miền).
- IPN là kênh xác nhận duy nhất: mất IPN thì đơn không tự `PAID`, không có kênh đối soát thứ hai; hủy thủ công chưa chờ phần đệm (nếu không áp thêm).
- ZAP không thay kiểm thử thủ công và không chứng minh ứng dụng an toàn.

## Phụ lục A. Sơ đồ luồng (tóm tắt)

```
Máy chính (LAN) ──https://<IP VM>:443──────────────┐
Điện thoại 4G ──https://<máy>.<tailnet>.ts.net──► relay ► tunnel (dịch vụ trên VM) ──https+insecure://localhost:443──┤
                                                                                                                  ▼
VM Ubuntu ── UFW: chỉ 22, 80, 443 ── Nginx (web): 80 → 301 sang 443 (trừ /nginx-health)
  443: TLS mkcert → security header → ModSecurity + CRS (On/DetectionOnly/Off) → limit_req (chỉ /api/auth/login)
  → upstream least_conn → backend-1:3000, backend-2:3000 → Postgres, Redis, Kafka (không publish cổng)

SQLi/XSS/traversal → vượt ngưỡng → 403 + audit log (backend không thấy)   |   login sai liên tục → 429 (access.log `up=-`)
IPN: VNPay sandbox → URL tunnel /api/payments/vnpay/ipn → Nginx → backend kiểm chữ ký, số tiền → PAID
Return: trình duyệt → /return → chỉ kiểm chữ ký, chuyển hướng theo trạng thái đã lưu
```

## Phụ lục B. Biến môi trường

Không ghi giá trị bí mật vào Git; `.env` VM tạo tay. Chứng chỉ và khóa ở `nginx/certs/` trên VM (volume chỉ đọc), không nằm trong `.env`.

```
COOKIE_SECURE=true
VNPAY_RETURN_URL=https://<URL tunnel cố định>/api/payments/vnpay/return
VNPAY_QUERY_ENABLED=false            # tắt mọi lời gọi querydr (QĐ 14); VNPAY_API_URL giữ nguyên
# IPN URL không nằm trong .env: khai một lần ở cổng sandbox
MODSEC_RULE_ENGINE=DetectionOnly     # On | DetectionOnly | Off (theo Phụ lục C)
LOGIN_RATE=5r/m                      # nới 1000r/s khi chạy k6 hoặc ZAP, đặt lại sau khi đo
# Giữ từ tuần 10: TRUST_PROXY=1, REDIS_ENABLED=true, CACHE_ENABLED=true, DATABASE_POOL_MAX=5,
# KAFKA_ENABLED=true, KAFKA_CONSUMERS_ENABLED=true (false ở instance thứ hai khi đo k6, có thể false khi quét ZAP)
```

## Phụ lục C. Ma trận cờ theo loại phiên

Mỗi loại phiên đặt cờ một lần, ghi vào bảng đo, giữ nguyên suốt phiên (tuần 13 dựa vào bảng này). Kafka UI luôn tắt, trừ demo.

| Phiên                              | `MODSEC_RULE_ENGINE`     | `LOGIN_RATE` | Tunnel                        | Ghi chú                                                                                     |
| ---------------------------------- | ------------------------ | ------------ | ----------------------------- | ------------------------------------------------------------------------------------------- |
| Tinh chỉnh WAF (ngày 1, 2)         | `DetectionOnly`          | `5r/m`       | tắt                           | Đã làm                                                                                      |
| Kiểm tấn công, rate limit (BM7-18) | `On` (BM13: cả ba)       | `5r/m`       | tắt                           | BM18 tạm nới để chạy k6                                                                     |
| Kiểm IPN thật (BM11e, BM29-33)     | `DetectionOnly` rồi `On` | `5r/m`       | bật                           | Đã làm; không chạy cùng ZAP hoặc k6                                                         |
| ZAP "trước WAF"                    | `Off`                    | nới          | tắt                           | Qua LAN; heap ~1 GB; `docker ps` chỉ `shop-vm-*`. **Đã làm 09/11.** Kafka consumers: (điền) |
| ZAP "sau WAF"                      | `On`                     | nới          | tắt                           | Giống hệt lượt trước ngoài cờ WAF. **Đã làm ngày 6.** Kafka consumers: (điền)               |
| k6 chính (tuần 13)                 | `Off`                    | nới          | tắt                           | `KAFKA_CONSUMERS_ENABLED=false` ở instance thứ hai                                          |
| k6 đo chi phí WAF (tuần 13)        | `On`                     | nới          | tắt                           | Như lần chính, chỉ đổi cờ WAF                                                               |
| k6 kiểm rate limit (tuần 13)       | bất kỳ, ghi rõ           | `5r/m`       | tắt                           | Chạy riêng                                                                                  |
| Demo hội đồng (tuần 15)            | `On`                     | `5r/m`       | bật nếu demo từ xa hoặc VNPay | Sẵn `DetectionOnly`/`Off` nếu chặn nhầm                                                     |

## Phụ lục D. Lệnh đã dùng (chép vào `docs/vm-setup.md` ngày 7)

```bash
# UFW (VM; mở sẵn phiên SSH thứ hai trước enable)
sudo ufw default deny incoming && sudo ufw default allow outgoing
sudo ufw allow 22/tcp && sudo ufw allow 80/tcp && sudo ufw allow 443/tcp
sudo ufw enable && sudo ufw status verbose
# Tunnel (VM)
sudo tailscale funnel --bg https+insecure://localhost:443   # bật; tailscale funnel status xem URL
sudo tailscale funnel reset                                 # tắt
```

```powershell
# Chứng chỉ (máy chính; *.pem, *.key, nginx/certs/ phải có trong .gitignore trước)
mkcert -install
mkcert -cert-file shop.pem -key-file shop-key.pem <IP máy ảo> localhost 127.0.0.1
scp .\shop.pem .\shop-key.pem <user>@<IP máy ảo>:~/shop/nginx/certs/
# trên VM: chmod 755 ~/shop/nginx/certs && chmod 644 ~/shop/nginx/certs/*.pem

# ZAP (máy chính). .ZAP_JVM.properties (C:\Users\<user>\ZAP\):
#   -Xmx1024m -Djavax.net.ssl.trustStore=D:/code/shop/measure/zap/zap-truststore.jks -Djavax.net.ssl.trustStorePassword=<mật khẩu>
$env:ZAP_USER_EMAIL = "<email>"; $env:ZAP_USER_PASS = "<mật khẩu>"
$env:ZAP_ADMIN_EMAIL = "<email>"; $env:ZAP_ADMIN_PASS = "<mật khẩu>"
$Z = "D:\code\shop\measure\zap"; $ZDIR = "C:\Program Files\ZAP\Zed Attack Proxy"
Push-Location $ZDIR
cmd /c "zap.bat -cmd -autorun `"$Z\plans\guest.yaml`" 2>&1" | Tee-Object "$Z\before-waf\run-guest.log"
Pop-Location
# lần lượt auth-check, guest, user, admin; nghỉ 2-3 phút giữa các lượt
```

```bash
# VM: sao lưu, khôi phục về mốc trước quét, ghi RAM trong lúc quét
DC="docker compose -f docker-compose.vm.yml"
$DC exec -T postgres pg_dump -U shop shop > ~/shop-before-zap.sql
sha256sum ~/shop-before-zap.sql | tee ~/shop-before-zap.sha256
$DC stop backend-1 backend-2
$DC exec -T postgres psql -U shop -d postgres -c "DROP DATABASE shop WITH (FORCE);"
$DC exec -T postgres psql -U shop -d postgres -c "CREATE DATABASE shop;"
$DC exec -T postgres psql -U shop -d shop < ~/shop-before-zap.sql
$DC exec -T redis redis-cli FLUSHALL
$DC start backend-1 backend-2
while true; do date +%T; free -m | sed -n 2p; sleep 15; done | tee -a ~/zap-before-free.log
```

Lệnh hay dùng. Máy chính: `wsl --shutdown`, `curl.exe --ssl-no-revoke -i "https://<IP>/api/products?q=..."`, `Test-NetConnection <IP> -Port 5432`, `Get-CimInstance Win32_OperatingSystem | Select-Object FreePhysicalMemory`, `k6 run -e HOST=<IP> k6/read.js`. VM: `$DC up -d web`, `$DC build web`, `$DC exec web nginx -t`, `$DC logs --since 30m web | grep "vnpay/ipn"`, `$DC logs --since 30m backend-1 backend-2 | grep IPN`, `free -m`, `docker stats --no-stream`, `ps -o rss,cmd -C tailscaled`, `dmesg | grep -i oom` (cần `sudo`), `docker inspect -f '{{.Name}} oom={{.State.OOMKilled}} restarts={{.RestartCount}}' $(docker ps -q)`.

## Phụ lục E. Bảng ghi số đo RAM (điền trong tuần 11)

Thay dòng "Nginx + ModSecurity" và "cloudflared" (nay là tunnel cố định) của bảng 12.2. Mỗi ô ghi thêm thời điểm đo. Mốc tuần 10: Nginx trần 3,965 MiB nhàn rỗi, `available` nhàn rỗi 1939 MB, thấp nhất 1831 MB khi tải. Cột "ngày 4" đo sau khi dừng container dev.

| Thành phần                      | Tuần 10: Nginx trần, nhàn rỗi | Ngày 4: nhàn rỗi (chế độ WAF: điền) | Nhàn rỗi, chế độ WAF còn lại | `read.js` 5 phút, `On`     | Sau upload 5 ảnh |
| ------------------------------- | ----------------------------- | ----------------------------------- | ---------------------------- | -------------------------- | ---------------- |
| `web` (Nginx + ModSecurity)     | 3,965 MiB                     | 43,2 MiB                            | (điền)                       | (điền)                     | (điền)           |
| `tailscaled` (RSS)              | không có                      | 34,8 MiB (chưa có chat)             | (điền: lúc có chat)          | không bật                  | không bật        |
| Tổng container                  | ~965 MiB                      | 900,2 MiB                           | (điền)                       | (điền)                     | (điền)           |
| `used` VM                       | 1411 MB                       | 1591 MB                             | (điền)                       | (điền, trước → giữa → sau) | (điền)           |
| `available` VM                  | 1939 MB                       | 1759 MB                             | (điền)                       | (điền); ngưỡng dừng 300 MB | (điền)           |
| Swap đang dùng                  | 0                             | 212 MB                              | (điền)                       | (điền)                     | (điền)           |
| RAM trống Windows (trước / sau) | (điền)                        | (điền)                              | (điền)                       | (điền)                     | (điền)           |
| `OOMKilled` / `RestartCount`    | false / 0                     | (điền)                              | (điền)                       | (điền)                     | (điền)           |

Ghi chú đo: `read.js` như tuần 10 (10 VU, 5 phút) nhưng qua HTTPS với `insecureSkipTLSVerify`, nên **không so độ trễ trực tiếp** với tuần 10; chỉ so riêng `web`, không so "Tổng container" (Kafka, backend dao động). Swap 212 MB có thể là phần dư của lần build: xem `vmstat 1 5` (`si`, `so` bằng 0 thì không còn hoạt động). Tắt tunnel khi đo; đóng hết tab chat và admin (hoặc ghi số socket mở, vì `least_conn` đếm cả WebSocket). Theo dõi `docker stats` của `web` lúc upload: chạm `mem_limit` thì nâng và ghi lại.

**E2. RAM trong phiên ZAP "trước WAF" (09/11/2026)**, mẫu `free -m` mỗi 15 giây:

| Mốc                               | Mẫu | `used` (MB) | `available` (MB) | RAM Windows trước / sau | Ghi chú                                          |
| --------------------------------- | --- | ----------- | ---------------- | ----------------------- | ------------------------------------------------ |
| Chuẩn bị 09:00-09:55 (không quét) | 221 | 1464-1569   | 1781-1886        | không áp dụng           | (điền: hoạt động trong khoảng này)               |
| Khách 14:21-14:36                 | 64  | 1403-1554   | 1795-1946        | (điền)                  | thấp nhất 1795 lúc 14:34:55 (cuối quét chủ động) |
| Người dùng 15:21-15:37            | 0   | (điền)      | (điền)           | (điền)                  | vòng lặp dừng từ 14:36:55; không có số liệu      |
| Admin 15:53                       | 0   | (điền)      | (điền)           | (điền)                  | như trên                                         |
| Sau quét                          | 1   | 1515        | 1834             | không áp dụng           | swap 0                                           |

Chưa lượt nào đến gần 300 MB. Sau quét: 6 container `OOMKilled` false, `RestartCount` 0; `dmesg` chưa xác nhận (cần `sudo`).

## Phụ lục F. Bảng ngoại lệ WAF (điền trong tuần 11)

Mỗi hàng là một ngoại lệ đã thêm; không thêm ngoại lệ nào mà không có hàng ở đây. Hàng 1, 2 điền sẵn phần suy ra từ `REQUEST-900-...`; ô `(điền)` do người thực hiện bổ sung. **Ngày 6 đã chạy BM6, BM11; bảng chưa nhập kết quả.**

| #   | Mã luật                                                    | Đường dẫn / tham số                                              | Luồng hợp lệ bị chặn nhầm (BM11)                                   | Lý do là chặn nhầm                                                     | Phạm vi                            | Chạy lại BM7-BM10 | Ngày   |
| --- | ---------------------------------------------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------ | ---------------------------------------------------------------------- | ---------------------------------- | ----------------- | ------ |
| 1   | 920350 (id `1000001`)                                      | Header `Host` khớp `192.168.99.144`                              | Mọi request tới IP VM                                              | Host là IP nên luật khớp mọi request                                   | Chỉ khi Host là IP VM              | Đạt, 11/11        | Ngày 2 |
| 2   | Luật CRS (`ruleRemoveTargetByTag=OWASP_CRS`; id `1000002`) | `ARGS:json.password` của `/api/auth/login`, `/api/auth/register` | Đăng ký, đăng nhập với mật khẩu có ký tự đặc biệt (điền ca cụ thể) | Mật khẩu không vào SQL/HTML (argon2); tránh ghi mật khẩu vào audit log | Chỉ `json.password`, hai đường dẫn | Đạt, 11/11        | Ngày 2 |
| 3   | (điền nếu có)                                              | (điền)                                                           | (điền)                                                             | (điền)                                                                 | (điền)                             | (điền)            | (điền) |

**Ghi nhận từ audit log (11/11/2026):**

- Hàng 3: repo nhánh `waf` chỉ có hai ngoại lệ (`1000001`, `1000002`); `RESPONSE-999` trống. Chốt "không phát sinh ngoại lệ mới" sau khi ghi kết quả BM11 từng ca.
- Hàng 1: ngoại lệ chỉ khớp `Host` là `192.168.99.144`; `Host` khác (ví dụ `127.0.0.1`) vẫn bị cộng 3 điểm của `920350` (từ 07/11 chỉ 17 hit), chưa gây chặn nhầm.
- `920330` và `200002` chỉ xuất hiện trong lượt ZAP, không phải luồng hợp lệ (chi tiết ở mục 4, "Bằng chứng bổ sung"); chưa cần ngoại lệ.

## Phụ lục G. Kết quả ZAP "trước WAF" (ngày 5, 09/11/2026)

Mốc cho BM26 và ngày 6. Điều kiện: ZAP 2.17.0, `Off`, `LOGIN_RATE=1000r/s`, tunnel tắt, từ máy chính qua LAN tới `https://192.168.99.144`, Default Policy. Chỉ tính site này (hai site Google Fonts không có cảnh báo). Số trong ba cột là số trường hợp của cảnh báo ở từng lượt.

| Cảnh báo (mã plugin)                                 | Mức    | Khách | Người dùng | Admin | Thuộc về                                   |
| ---------------------------------------------------- | ------ | ----- | ---------- | ----- | ------------------------------------------ |
| Sub Resource Integrity Attribute Missing (90003)     | Medium | 5     | 5          | 4     | Frontend: link Google Fonts, ngoài phạm vi |
| CSP Header Not Set (10038)                           | Medium | 5     | 5          | 4     | CSP đang `Report-Only` (QĐ 10)             |
| Strict-Transport-Security Header Not Set (10035)     | Low    | 5     | 5          | 5     | Có chủ ý: HSTS vô tác dụng với IP          |
| Server Leaks Information via "X-Powered-By" (10037)  | Low    | 5     | 5          | 5     | Backend Express qua Nginx                  |
| Re-examine Cache-control Directives (10015)          | Info   | 5     | 5          | 4     | Nginx hoặc ứng dụng                        |
| Modern Web Application (10109)                       | Info   | 5     | 5          | 4     | SPA                                        |
| CSP Report-Only Header Found (10038)                 | Info   | 5     | 5          | 4     | Xác nhận QĐ 10                             |
| Information Disclosure - Suspicious Comments (10027) | Info   | 2     | 2          | 2     | Mã `dist/` (chưa xem chi tiết)             |
| Information in Browser localStorage (120000)         | Info   | 2     | 2          | không | Frontend (chưa xem khóa nào được lưu)      |
| User Agent Fuzzer (10104)                            | Info   | 3     | 3          | không | Quét chủ động                              |
| Session Management Response Identified (10112)       | Info   | không | 2          | 2     | ZAP nhận ra đăng nhập                      |
| Authentication Request Identified (10111)            | Info   | không | 1          | 1     | ZAP nhận ra đăng nhập                      |
| **Số loại cảnh báo**                                 |        | 10    | 12         | 10    |                                            |

**Không có** cảnh báo High/Critical, và không có SQLi, XSS, path traversal, command injection ở lượt nào. Mọi cảnh báo Medium và Low là header, thuộc Nginx hoặc ứng dụng; WAF không sửa được. Kỳ vọng kiểm ngày 6 (không phải kết quả): danh sách này không đổi khi bật `On`. Lượt "sau" đã chạy ngày 6; kết quả thật vào bảng BM26: (điền).

**Hạn chế của lượt quét (ghi vào báo cáo):**

- Spec OpenAPI không có thân JSON cho `POST /api/auth/login`, `register`, tạo sản phẩm, nên quét chủ động gần như không thử payload vào thân JSON (có thể là lý do không thấy lỗi tiêm).
- `/api/auth/register`, `/api/auth/logout`, `/api/socket.io/` bị loại; WebSocket không được quét.
- Spider thấy cùng 97 URL ở cả ba lượt: độ phủ khu vực sau đăng nhập chưa xác nhận bằng log `web`.
- Admin chỉ thụ động (spider, 9 GET `requestor`), không Client Spider, không quét chủ động.
- Client Spider chỉ dùng một trình duyệt (`firefox-headless`); trần 5 phút mỗi luật, 60 phút mỗi lượt (không lượt nào chạm).
- Dữ liệu thay đổi nhẹ sau quét (+1 user, +5 đơn, +10 sự kiện); ngày 6 khôi phục dump trước khi quét lại.

**Tệp (ngoài Git, `D:\code\shop\measure\zap\`):** `before-waf\zap-before-waf-{guest,user,admin}.{html,json}`, `zap-before-waf-summary.txt`, `run-*.log`, `time-*.txt`, `zap-before-free.log`, `NOTES.txt`; `plans\*.yaml`; `openapi.json`; `zap-truststore.jks`.
