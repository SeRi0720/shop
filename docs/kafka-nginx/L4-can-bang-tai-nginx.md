# L4. Cân bằng tải Nginx (chi tiết, toàn bộ)

Tài liệu cho tuần 12, ngày 1. Mọi số đo lấy từ lượt thử T3 ngày 17/11/2026 trên VM `shop-vm`. Chỗ nào là **đo trực tiếp**, **suy ra từ log**, hay **theo tài liệu nginx (chưa đo)** đều được ghi rõ ngay trong câu.

## 1. Câu trả lời ngắn cho 4 câu hỏi của giảng viên (phần nginx)

**Khi 1 backend down, request trong backend đó được chuyển sang backend còn lại bằng cách nào?**

1. nginx đặt `proxy_connect_timeout 2s`. Backend chết thì kết nối bị từ chối hoặc không phản hồi trong 2 giây. Khi đó request **chưa được gửi đi**, và cơ chế `proxy_next_upstream` (mặc định `error timeout`) chuyển nó sang backend còn lại. Việc này áp dụng cho mọi phương thức, kể cả POST. Đã đo: toàn bộ POST bị retry trong các lượt thử đều trả 2xx.
2. Sau `max_fails=3` lần thất bại trong `fail_timeout=10s`, nginx đánh dấu backend là không khả dụng 10 giây, và `least_conn` không chọn nó nữa.
3. Request **đã gửi đi** mà backend chết giữa chừng thì khác: GET được thử lại sang backend còn lại, còn POST và PATCH thì **không** (nginx tránh thực thi hai lần) và client nhận 502. Đã đo 1 trường hợp POST như vậy trong 7 lượt thử.

**2 backend đã đồng bộ chưa?** Phần trạng thái dùng chung xem `ke-hoach-kafka-nginx.md` mục 0 và L5. Phần liên quan nginx: không cần sticky session vì JWT stateless và Socket.IO dùng Redis adapter.

## 2. Cấu hình nginx trong repo

| Tệp                                | Vai trò                                                                      |
| ---------------------------------- | ---------------------------------------------------------------------------- |
| `nginx/nginx.conf`                 | `resolver`, `limit_req_zone`, định dạng log có `up=` và `urt=`               |
| `nginx/conf.d/shop.conf`           | hai khối `upstream` (`backend`, `backend_ws`), các `location`                |
| `nginx/snippets/proxy.conf`        | `proxy_pass http://backend;` và include phần chung                           |
| `nginx/snippets/proxy-common.conf` | header, HTTP/1.1, `proxy_connect_timeout` (dùng chung cho HTTP và WebSocket) |

**Image và phiên bản nginx.** `web` chạy trên image `owasp/modsecurity-crs:4.25.2-nginx-alpine-202610180210-lts` (ghim digest, `ARG WAF_IMAGE` trong `nginx/Dockerfile`). Theo Dockerfile của dự án CRS Docker, image này dựng từ `nginxinc/nginx-unprivileged:<NGINX_VERSION>-alpine`, tức là nginx chính thức bản Alpine cộng module ModSecurity v3. Kết quả `nginx -V` trên VM: **nginx/1.30.6**. Phiên bản này lớn hơn 1.27.3 nên tham số `resolve` trong `upstream server` dùng được ở bản mã nguồn mở, khớp với cấu hình đang chạy.

Nguồn các giá trị mặc định ở mục 4 đến 6:

- Phần `upstream` (`weight` 1, `max_fails` 1, `keepalive_requests` 1000, `keepalive_time` 1h, `keepalive_timeout` 60s, `resolve` từ 1.27.3, quy tắc `least_conn` phải đứng trước `keepalive`, định nghĩa "thất bại" theo `proxy_next_upstream`): đối chiếu với tài liệu chính thức `ngx_http_upstream_module` trên nginx.org.
- Phần `proxy_*` (các timeout mặc định 60s, `proxy_next_upstream_tries` và `proxy_next_upstream_timeout` mặc định 0, `http_403`/`http_404` không tính là thất bại): hiểu biết của mình, chỉ được một số tài liệu bên thứ ba khớp lại; **chưa đọc trang `ngx_http_proxy_module` chính thức của bản 1.30**. Nếu cần chắc, đối chiếu mục này với nginx.org trước khi nộp.

Dòng log dùng để đọc `up=` (backend nào xử lý, có hai địa chỉ nghĩa là đã retry) và `urt=` (thời gian từng lần thử):

```
$remote_addr [$time_local] "$request" $status $body_bytes_sent rt=$request_time up=$upstream_addr urt=$upstream_response_time
```

## 3. Thuật toán chọn backend

| Thuật toán                  | Cách chọn                                                  | Phù hợp khi                    | Dùng trong repo                          |
| --------------------------- | ---------------------------------------------------------- | ------------------------------ | ---------------------------------------- |
| Round robin (mặc định)      | Luân phiên, có thể theo `weight`                           | Request đồng đều               | Không (đã đo để so sánh, mục 8)          |
| `least_conn`                | Backend có ít kết nối đang hoạt động nhất                  | Thời gian xử lý chênh lệch lớn | **Có**, cho cả `backend` và `backend_ws` |
| `ip_hash`                   | Băm theo IP client (3 octet đầu của IPv4)                  | Cần dính phiên                 | Không                                    |
| `hash $key [consistent]`    | Băm theo khóa tự chọn                                      | Cache theo URI, dính theo khóa | Không                                    |
| `random [two [least_conn]]` | Chọn ngẫu nhiên (hoặc 2 ngẫu nhiên rồi lấy cái ít kết nối) | Nhiều instance, nhiều nginx    | Không                                    |

Lý do không dùng `ip_hash` và `hash`: hệ thống không cần dính phiên (JWT stateless, refresh token trong DB, Socket.IO qua Redis adapter). Băm theo IP làm lệch tải khi nhiều người sau cùng một NAT, và khi một backend chết thì mọi client gắn với nó bị đổi cùng lúc. Với chỉ 2 backend thì `random two` không có lợi ích đáng kể.

**Giới hạn của `least_conn`**: nó đếm số **kết nối đang hoạt động**, không đo CPU hay độ dài hàng đợi của Node.js, và kết nối keepalive nhàn rỗi không được tính. Mục 8 cho thấy giới hạn này gây hậu quả khi trộn WebSocket với HTTP.

## 4. Chịu lỗi: loại bỏ và nhận lại backend

### 4.1. Tham số của `server` trong `upstream`

| Tham số        | Mặc định nginx     | Repo      | Ý nghĩa và nhận xét                                                          |
| -------------- | ------------------ | --------- | ---------------------------------------------------------------------------- |
| `weight`       | 1                  | không đặt | Trọng số, hai backend như nhau nên không cần                                 |
| `max_fails`    | 1                  | **3**     | Số lần thất bại liên tiếp trong cửa sổ `fail_timeout` trước khi loại         |
| `fail_timeout` | 10s                | **10s**   | Vừa là cửa sổ đếm lỗi, vừa là thời gian bị loại                              |
| `max_conns`    | 0 (không giới hạn) | không đặt | Giới hạn số kết nối tới một backend                                          |
| `backup`       | không              | không     | Chỉ nhận request khi mọi backend chính chết                                  |
| `down`         | không              | không     | Đánh dấu thủ công là ngừng                                                   |
| `resolve`      | không              | **có**    | Phân giải lại tên qua DNS theo `resolver`; cần khối `zone` và nginx ≥ 1.27.3 |

Các tham số thuộc nginx Plus (chưa dùng được): `slow_start` (tăng dần tải khi backend quay lại), `health_check` (kiểm tra chủ động).

Theo tài liệu nginx, "thất bại" là những trường hợp được liệt kê trong `proxy_next_upstream` (trừ `http_403` và `http_404`). Điều này quan trọng ở mục 6.3.

### 4.2. Passive và active health check

|               | Passive (nginx OSS, đang dùng)        | Active (chỉ nginx Plus hoặc công cụ ngoài) |
| ------------- | ------------------------------------- | ------------------------------------------ |
| Phát hiện lỗi | Từ chính request thật của client      | Gửi request kiểm tra định kỳ               |
| Chi phí       | Một vài request thật bị chậm hoặc lỗi | Thêm tải kiểm tra                          |
| Điểm yếu      | Phải có request mới phát hiện được    | Cần cấu hình thêm                          |

Với nginx OSS chỉ có passive. Hệ quả đã đo ở mục 8: nginx cần một request thật để "thăm dò" backend và request đó chịu độ trễ bằng đúng `proxy_connect_timeout` (2 giây).

### 4.3. Vai trò của DNS (`resolve`)

Repo dùng `resolver 127.0.0.11 valid=5s ipv6=off` (DNS nội bộ của Docker). Kết quả đo: khi container chết, Docker không trả địa chỉ và log nginx ghi `backend-1 could not be resolved (2: Server failure)` đều đặn mỗi 2 giây. Lúc đó nginx vẫn gửi các request thăm dò tới **địa chỉ IP cũ** của backend (**suy ra từ log**: `upstream: "http://172.18.0.5:3000/..."`). Vì vậy việc loại và nhận lại backend **dựa hoàn toàn vào health check thụ động**, không phải vào DNS.

## 5. Kết nối tới backend: keepalive, HTTP/1.1, timeout

| Directive                      | Mặc định nginx | Repo                                            | Lý do                                                                                                                              |
| ------------------------------ | -------------- | ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `proxy_http_version`           | 1.0            | **1.1**                                         | Bắt buộc cho keepalive và WebSocket                                                                                                |
| `keepalive` (trong `upstream`) | không bật      | **16** (chỉ `backend`)                          | Tái dùng kết nối HTTP, giảm chi phí bắt tay TCP. `least_conn` phải đứng **trước** `keepalive`                                      |
| `proxy_set_header Connection`  | `close`        | `$connection_upgrade`                           | Giá trị `''` cho HTTP thường (cho phép keepalive), `upgrade` cho WebSocket (xem `map` trong `shop.conf`)                           |
| `proxy_connect_timeout`        | 60s            | **2s**                                          | Backend chết thì phát hiện trong 2 giây. Giá trị này cũng là độ trễ tối đa của request "thăm dò" (đã đo: max ≈ 2000 ms ở mọi lượt) |
| `proxy_read_timeout`           | 60s            | 60s (mặc định); **3600s** cho `/api/socket.io/` | Socket.IO giữ kết nối hàng giờ                                                                                                     |
| `proxy_send_timeout`           | 60s            | 60s (mặc định); **3600s** cho `/api/socket.io/` | Như trên                                                                                                                           |
| `client_max_body_size`         | 1m             | **11m**                                         | Cho upload ảnh tối đa 10 MB                                                                                                        |

Đánh đổi của `proxy_connect_timeout`: giảm xuống thì request bị treo khi thăm dò ngắn hơn, nhưng quá thấp có thể gây loại nhầm khi backend chậm lúc khởi động. Hiện chưa đo các giá trị khác ngoài 2s.

## 6. Thử lại (retry)

### 6.1. Các directive

| Directive                     | Mặc định nginx     | Repo         | Nhận xét                                |
| ----------------------------- | ------------------ | ------------ | --------------------------------------- |
| `proxy_next_upstream`         | `error timeout`    | **mặc định** | Xem mục 6.2 và 6.3                      |
| `proxy_next_upstream_tries`   | 0 (không giới hạn) | mặc định     | Chỉ có 2 backend nên tối đa 2 lần thử   |
| `proxy_next_upstream_timeout` | 0 (không giới hạn) | mặc định     | Thời gian tối đa cho tất cả các lần thử |

### 6.2. Quy tắc với request non-idempotent

Theo tài liệu nginx: request dùng phương thức POST, PATCH, LOCK **đã được gửi** tới một backend thì **không** được chuyển sang backend khác, trừ khi bật `proxy_next_upstream non_idempotent`. Chỉ chuyển được nếu chưa có byte nào của phản hồi được gửi cho client.

| Tình huống                                                       | GET (idempotent) | POST (non-idempotent)                          |
| ---------------------------------------------------------------- | ---------------- | ---------------------------------------------- |
| Kết nối bị từ chối hoặc hết thời gian kết nối (request chưa gửi) | Retry            | **Retry** (đã đo, nhiều lần, đều thành công)   |
| Request đã gửi, backend đóng kết nối giữa chừng                  | Retry            | **Không retry, client nhận 502** (đã đo 1 lần) |

### 6.3. Vì sao không thêm `http_502 http_503` và không bật `non_idempotent`

- **Không có bằng chứng cần thiết.** So sánh baseline và retry (mục 8, lượt 1 đến 4): có hay không `proxy_next_upstream error timeout http_502 http_503; proxy_next_upstream_tries 2;` thì kết quả đều 0 lỗi 5xx. Với `kill` hoặc `stop`, backend chết nên lỗi rơi vào `error` hoặc `timeout` (đã có sẵn trong mặc định); `http_502` và `http_503` chỉ có tác dụng khi backend **còn sống nhưng tự trả** mã đó.
- **Rủi ro (theo tài liệu, chưa đo).** Vì "thất bại" gồm cả các mã trong `proxy_next_upstream`, nếu thêm `http_502 http_503` thì một backend trả 503 lặp lại có thể bị đánh dấu không khả dụng (`max_fails=3`).
- **Không bật `non_idempotent`.** `POST /cart/items` cộng dồn số lượng (`cart.service.ts`, `addItem`): retry sẽ cộng đôi. Lượt thử `lc-ws-kill` có 1 trường hợp POST bị 502 đúng lúc backend chết (nginx không retry, đúng quy tắc); k6 sau đó gọi lại và một đơn có số lượng 2. Đây là bằng chứng thực tế về lý do ở trên.
- **`POST /orders` an toàn nhờ khóa giỏ**, không nhờ idempotency key: gọi lại khi giỏ đã được đặt sẽ nhận 409 "Giỏ hàng trống hoặc đã được đặt". Nếu lần đầu đã commit nhưng phản hồi bị mất, client thấy 409 dù đơn đã tồn tại. Giải pháp triệt để cần `Idempotency-Key` (chưa làm, ghi vào hạn chế và hướng phát triển).

## 7. WebSocket và rate limit

### 7.1. WebSocket qua proxy

Cần HTTP/1.1, header `Upgrade` và `Connection: upgrade` (đã có trong `proxy-common.conf` qua biến `$connection_upgrade`), và `proxy_read_timeout`/`proxy_send_timeout` đủ lớn (3600s). Chat chỉ dùng transport `websocket` và phát tin qua Redis adapter nên **không cần sticky session**.

Kết nối WebSocket chỉ được ghi vào access log khi **đóng**, nên bảng theo giây không thấy chúng; dùng `scripts/conn-count.sh` để đếm.

### 7.2. `limit_req` đăng nhập

| Directive                                                              | Repo                             | Ghi chú                                                 |
| ---------------------------------------------------------------------- | -------------------------------- | ------------------------------------------------------- |
| `limit_req_zone $binary_remote_addr zone=login:10m rate=${LOGIN_RATE}` | `LOGIN_RATE` mặc định `5r/m`     | Đếm theo IP                                             |
| `limit_req zone=login burst=5 nodelay`                                 | chỉ `location = /api/auth/login` | Cho vượt tức thì tối đa 5 request, vượt nữa thì từ chối |
| `limit_req_status 429`                                                 | có                               | Trả 429 thay vì 503                                     |

Đã kiểm (BM15 đến BM18): 15 lần đăng nhập sai liên tiếp nhận khoảng 6 lần 401 rồi 429; sau khoảng 12 giây đăng nhập đúng lại được. Khi đo tải, nới `LOGIN_RATE` (ví dụ `1000r/s`) nếu không sẽ bị chặn.

## 8. Thực nghiệm failover (T3)

### 8.1. Điều kiện đo

| Mục                                   | Giá trị                                                                                                                                                                  |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Máy đo                                | k6 chạy trên máy chính Windows, gọi vào VM qua HTTPS                                                                                                                     |
| VM                                    | Ubuntu Server, 4 vCPU, 4 GB RAM (`total` 3350 MB), 2 backend + Postgres + Kafka + Redis                                                                                  |
| nginx                                 | **1.30.6** (`nginx -V`), image `owasp/modsecurity-crs:4.25.2-nginx-alpine-202610180210-lts`, ghim digest `sha256:57fd215e...` (`WAF_IMAGE` trong `nginx/Dockerfile`)     |
| Trạng thái WAF (`MODSEC_RULE_ENGINE`) | **`On`** (chặn thật), theo xác nhận của người thực hiện cho các lượt đo. Không có request nào bị WAF chặn: cột 4xx của các bảng chỉ có 1 mã 409 do ứng dụng trả (lượt 6) |
| `LOGIN_RATE` khi đo                   | `1000r/s`                                                                                                                                                                |
| Tải                                   | 30 vòng đọc/giây (mỗi vòng 2 GET) và 4 đơn/giây (mỗi đơn `POST /cart/items` rồi `POST /orders`), khoảng 68 request/giây, 150 giây                                        |
| Sự kiện                               | `docker compose kill backend-1` (SIGKILL) hoặc `stop` (SIGTERM) tại giây +30, `start` lại tại +60 (kill) hoặc +70 (stop)                                                 |
| WebSocket (lượt 5 đến 7)              | 40 kết nối `ws-hold.js` (20 mỗi backend trước khi kill)                                                                                                                  |

Quyền hạn dữ liệu: độ phân giải của bảng theo giây là ±1 giây vì access log chỉ có giây nguyên.

### 8.2. Bảy lượt đo

| #   | Lượt            | Cấu hình khác biệt                                                               | 5xx                    | Retry  | avg / p95 / max (ms)   | Đơn k6 / DB |
| --- | --------------- | -------------------------------------------------------------------------------- | ---------------------- | ------ | ---------------------- | ----------- |
| 1   | `baseline-kill` | upstream chung, `least_conn`, `kill`                                             | 0                      | 5      | 7,8 / 15,8 / 2007      | 601 / 593   |
| 2   | `baseline-stop` | như 1, `stop`                                                                    | 0                      | 6      | 7,3 / 15,0 / 2005      | 601 / 600   |
| 3   | `retry-kill`    | như 1, thêm `proxy_next_upstream error timeout http_502 http_503`                | 0                      | 6      | 7,9 / 15,6 / 2024      | 601 / 601   |
| 4   | `retry-stop`    | như 3, `stop`                                                                    | 0                      | 6      | 7,3 / 14,7 / 2010      | 600 / 600   |
| 5   | `lc-ws-kill`    | như 3, thêm 40 WebSocket                                                         | 1 (POST `/cart/items`) | 4      | 7,1 / 15,2 / 2006      | 600 / 598   |
| 6   | `rr-ws-kill`    | như 5, **round robin** (bỏ `least_conn`)                                         | 0                      | **50** | **16,5** / 16,4 / 2027 | 600 / 597   |
| 7   | `split-ws-kill` | **tách `backend_ws`**; WebSocket tự kết nối lại; không có `proxy_next_upstream*` | 0                      | 5      | 8,5 / 16,5 / 2009      | 601 / 601   |

Ghi chú phương pháp:

- "Retry" là số request có hơn một địa chỉ trong `up=`.
- Cột "DB" của lượt 1 đến 6 đếm đơn có `created_at >=` mốc bắt đầu, nên thiếu vài giây đầu (chênh lệch tối đa 8 đơn không có nghĩa là mất đơn). Lượt 7 đếm tổng trước và sau (`orders_k6fo_delta`), chính xác hơn.
- Lượt 1 đến 6 dùng bản script k6 có lỗi ánh xạ tài khoản theo VU (hai VU có thể trùng tài khoản, gây đơn số lượng 2 và 409 giả ở lượt 6). Lượt 7 dùng bản đã sửa.
- Mỗi cấu hình mới chạy **một lượt** (n = 1).
- Không lượt nào có `OOMKilled` hoặc `RestartCount` khác 0.

### 8.3. Kết quả chính

**F1. Failover thông thường không gây lỗi (đo trực tiếp).** Trong 7 lượt chỉ có đúng 1 lỗi 5xx: một `POST /cart/items` đã gửi tới backend đúng lúc nó chết (`upstream prematurely closed connection`, `urt=0.026`). Các POST bị retry đều có `urt=2.000, 0.0xx`: lần thử đầu treo 2 giây ở bước kết nối (chưa gửi), lần hai chạy bình thường.

**F2. Thời gian loại và nhận lại backend phụ thuộc chu kỳ thăm dò, không phụ thuộc khởi động app (đo trực tiếp + suy ra).**

- Khi backend chết, nginx vẫn gửi **1 request thăm dò mỗi khoảng 13 giây** (giây +44, +57 ở lượt 1; +42, +55, +68 ở lượt 2). Khoảng cách này xấp xỉ `fail_timeout` (10 giây) cộng thời gian chờ kết nối (2 giây) cộng khoảng 1 giây (suy ra).
- Mỗi request thăm dò bị chậm đúng 2 giây rồi được retry sang backend còn lại. Vì vậy max latency ≈ 2000 ms ở **cả 7 lượt**, còn p95 không đổi (khoảng 15 ms).
- Backend-1 nhận request đầu tiên sau `start` trong 6,6 đến 10,6 giây. Log Nest cho thấy app sẵn sàng sau 1 đến 3 giây kể từ `start` (lượt 1: sẵn sàng 01:11:56, nhận request đầu 01:12:01,7; lượt 7: sẵn sàng 03:49:29, nhận request đầu 03:49:37). Phần chờ còn lại do chu kỳ thăm dò.

**F3. Không có hiện tượng "backend quay lại bị dồn tải" khi không có WebSocket (đo trực tiếp).** 5 giây đầu sau khi backend-1 nhận lại: lượt 1 chia 166/174, lượt 2 chia 171/169, lượt 3 chia 159/181, lượt 4 chia 168/172. Giả thuyết ban đầu trong kế hoạch ("`least_conn` ưu tiên backend vừa quay lại với 0 kết nối") **bị bác bỏ** với tải này (request ngắn, ít đồng thời). Chưa đo ở mức tải cao hơn.

**F4. `least_conn` giảm số request phải chờ khi backend chết, so với round robin (đo trực tiếp; cơ chế là suy luận).** Lượt 6 (round robin) có 50 request bị retry (46 request dồn trong các giây +31 đến +33), lượt 5 (`least_conn`) chỉ có 4. Hệ quả thấy trên avg latency (16,5 ms so với 7,1 ms): chênh khoảng 9 ms khớp với 46 request × 2 giây chia cho khoảng 10.000 request. Cơ chế hợp lý: sau khi `kill`, IP chết không phản hồi nên mỗi kết nối bị treo 2 giây; round robin vẫn luân phiên gửi vào đó cho tới khi đủ 3 lần thất bại, còn `least_conn` thấy backend chết có nhiều kết nối đang treo nên tránh nó. **Chưa đo trực tiếp** qua `urt` của từng request.

**F5. Khi chung upstream, WebSocket làm `least_conn` lệch hoàn toàn (đo trực tiếp).**

| Thời điểm                                                         | Số socket (backend-1 / backend-2) | Phân bố HTTP backend-1 / backend-2              |
| ----------------------------------------------------------------- | --------------------------------- | ----------------------------------------------- |
| Trước khi kill                                                    | 20 / 20                           | khoảng 50% / 50%                                |
| Sau khi backend-1 sống lại (lượt 5, chung upstream, `least_conn`) | 0 / 20                            | **100% / 0%** (khoảng 80 giây, đến hết lượt đo) |
| Sau khi backend-1 sống lại (lượt 6, round robin)                  | 0 / 20                            | 50% / 50%                                       |

Nguyên nhân: `least_conn` đếm cả 20 WebSocket của backend-2. Backend-1 (0 kết nối) luôn "ít hơn", và với tải 68 request/giây gồm request nhanh nó không bao giờ có đủ kết nối đồng thời để bù. Đây là hành vi **đúng theo thiết kế** của `least_conn`, nhưng không phù hợp với mục tiêu chia tải HTTP.

**F6. Tách upstream WebSocket khắc phục được (đo trực tiếp, n = 1).** Lượt 7:

| Thời điểm                  | Số socket (backend-1 / backend-2) | Phân bố HTTP backend-1 / backend-2                                        |
| -------------------------- | --------------------------------- | ------------------------------------------------------------------------- |
| Trước khi kill             | 20 / 20                           | 50,2% / 49,8% (giây 0 đến 28)                                             |
| Sau khi backend-1 sống lại | **0 / 40** (3 lần đo)             | **49,8% / 50,2%** (giây 70 đến 146); không giây nào có một backend bằng 0 |

Dù lệch socket nặng hơn (0/40 so với 0/20), HTTP vẫn chia đều, vì `backend` chỉ đếm kết nối HTTP. Lượt 7 cũng có DB tăng đúng 601 đơn bằng số đơn k6 báo thành công, không đơn nào có số lượng bất thường.

**F7. Hạn chế còn lại sau khi tách.** nginx không chuyển được socket đang sống: sau khi backend-1 quay lại, 40 socket vẫn ở backend-2 cho đến khi client tự kết nối lại. Tách upstream chỉ đảm bảo mất cân bằng socket không kéo theo mất cân bằng HTTP. Ngoài ra hai upstream theo dõi lỗi riêng: trong lúc backend chết, một lần kết nối WebSocket mới có thể bị treo 2 giây trước khi `backend_ws` đánh dấu nó là chết (thấy trong log lượt 7: nhiều lần `upstream timed out` cho `/api/socket.io/` tại 03:49:00).

## 9. Sơ đồ tuần tự: request đang xử lý dở khi backend chết

### 9.1. Request chưa gửi tới backend chết (mọi phương thức, kể cả POST)

```mermaid
sequenceDiagram
    participant C as Client
    participant N as nginx
    participant B1 as backend-1 (đã chết)
    participant B2 as backend-2
    C->>N: POST /api/orders
    N->>B1: Thử kết nối (kết nối bị từ chối hoặc quá 2 giây)
    Note over N,B1: Request CHƯA gửi đi. Ghi 1 lần thất bại cho B1
    N->>B2: Chuyển sang backend còn lại (proxy_next_upstream error timeout)
    B2-->>N: 201 Created
    N-->>C: 201 Created (client chậm thêm khoảng 2 giây nếu B1 treo)
    Note over N: Sau 3 lần thất bại trong 10 giây, B1 bị loại 10 giây
```

Đã đo nhiều lần: access log có `up=172.18.0.5:3000, 172.18.0.6:3000 urt=2.000, 0.012` và trạng thái 201.

### 9.2. Request đã gửi tới backend rồi backend mới chết

```mermaid
sequenceDiagram
    participant C as Client
    participant N as nginx
    participant B1 as backend-1 (chết giữa chừng)
    participant B2 as backend-2
    C->>N: GET /api/products/17
    N->>B1: Gửi request
    B1--xN: Đóng kết nối trước khi trả header
    N->>B2: GET là idempotent nên thử lại
    B2-->>N: 200 OK
    N-->>C: 200 OK
    C->>N: POST /api/cart/items
    N->>B1: Gửi request (đã gửi xong)
    B1--xN: Đóng kết nối trước khi trả header
    Note over N: POST đã gửi nên KHÔNG retry (tránh thực thi hai lần)
    N-->>C: 502 Bad Gateway
    Note over C: Server có thể đã commit hay chưa là không biết.<br/>Client gọi lại thì POST /cart/items cộng đôi
```

### 9.3. Backend sống lại (health check thụ động)

```mermaid
sequenceDiagram
    participant N as nginx
    participant B1 as backend-1
    Note over N,B1: B1 đang bị loại (fail_timeout 10 giây)
    N->>B1: Hết fail_timeout, thăm dò bằng 1 request thật
    alt B1 chưa sẵn sàng
        B1--xN: Từ chối hoặc quá 2 giây
        Note over N: Loại tiếp 10 giây. Request thăm dò vẫn được retry sang B2
    else B1 đã sẵn sàng
        B1-->>N: Phản hồi bình thường
        Note over N: Nhận lại B1 vào danh sách chọn
    end
    Note over N,B1: Đo: 6,6 đến 10,6 giây từ start đến request đầu tiên
```

## 10. Quyết định thiết kế đã chốt từ số liệu

| Quyết định                                                                    | Lý do (số liệu)                                                               |
| ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `least_conn` thay vì round robin                                              | F4: ít request bị chờ 2 giây khi backend chết (4 so với 50)                   |
| Tách `backend_ws` khỏi `backend`, mỗi upstream một `least_conn` và một `zone` | F5 và F6: chung upstream thì HTTP lệch 100/0, tách thì 50/50                  |
| Không `keepalive` cho `backend_ws`                                            | Kết nối Upgrade không quay lại pool                                           |
| Giữ `proxy_next_upstream` mặc định, không thêm `http_502 http_503`            | Mục 6.3: không cải thiện kết quả đo, và có rủi ro loại nhầm backend           |
| Không bật `non_idempotent`                                                    | `POST /cart/items` không idempotent (có bằng chứng ở lượt 5)                  |
| `proxy_connect_timeout 2s`                                                    | Phát hiện nhanh backend chết, nhưng là độ trễ tối đa của request thăm dò (F2) |

## 11. Hạn chế của phép đo (ghi vào báo cáo)

- Mỗi cấu hình chỉ chạy một lượt; chưa có phương sai giữa các lượt.
- Tải thấp (khoảng 68 request/giây, request nhanh); chưa đo ở mức tải gây bão hòa. Nhận định F3 (không dồn tải khi backend quay lại) chỉ đúng ở mức tải này.
- Chỉ thử `docker kill` và `docker stop`; chưa thử backend treo (không đóng kết nối), mất mạng, hay backend trả 5xx liên tục.
- Chưa so sánh các giá trị `proxy_connect_timeout`, `fail_timeout` và `max_fails` khác.
- Lượt 1 đến 6 dùng script k6 có thể trùng tài khoản giữa VU; kết quả số lượng đơn bất thường và 409 ở lượt 6 nhiều khả năng do lỗi này chứ không phải nginx (nhận định này **khớp số liệu, chưa được chứng minh trực tiếp**).
- Lượt 7 chạy không có 3 dòng `proxy_next_upstream*` còn các lượt 3 đến 6 có (khác biệt một biến cấu hình; kết quả lượt 1 so với 3 và lượt 2 so với 4 cho thấy hai cấu hình này tương đương).
- Không có `active health check`, `slow_start`, hoặc nhiều nginx. WAF (ModSecurity + CRS) ở trạng thái `On` trong mọi lượt đo, nên mọi con số latency **đã gồm chi phí WAF**; chưa đo `DetectionOnly` hoặc `Off` nên không tách được phần này.
- Chưa thử nghiệm 3 backend (`scale3`).

## 12. Cách tái hiện

Các tệp: `k6/failover.js`, `k6/ws-hold.js` (chạy trên máy chính), `scripts/failover-vm.sh`, `scripts/conn-count.sh`, `scripts/analyze_access_log.py` (chạy trên VM). Mỗi lượt: chạy `failover-vm.sh <stop|kill> <nhãn>` trên VM trước, rồi `k6 run -e HOST=<IP VM> -e PRODUCT_ID=<id> k6\failover.js` trên máy chính; sau đó `python3 scripts/analyze_access_log.py ~/measure/failover/<nhãn>` trên VM.
