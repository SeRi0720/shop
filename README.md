# TechShop: hướng dẫn triển khai hệ thống

Website bán hàng công nghệ: sản phẩm, giỏ hàng, đặt hàng (COD, VNPay sandbox), chat với admin, quản trị và thống kê.

Tài liệu này đi từ một máy chủ trắng đến hệ thống chạy đầy đủ, dùng Docker Compose.

```
Trình duyệt ── HTTPS ──> Nginx (frontend, TLS, WAF ModSecurity, giới hạn đăng nhập, cân bằng tải)
                           └──> backend-1, backend-2 (NestJS)
                                  ├── PostgreSQL (dữ liệu chính)
                                  ├── Redis (cache, đồng bộ chat giữa 2 backend)
                                  └── Kafka (thông báo đơn hàng mới)
```

Chỉ Nginx mở cổng ra ngoài (80, 443). PostgreSQL, Redis, Kafka chỉ nằm trong mạng Docker.

## Mục lục

1. Chuẩn bị máy chủ
2. Cài phần mềm và lấy mã nguồn
3. Cấu hình
4. Build và khởi động
5. Tường lửa
6. Mở web app từ máy khác
7. Kiểm tra hệ thống
8. VNPay và truy cập từ Internet (tùy chọn)
9. Vận hành
10. Xử lý lỗi

---

## 1. Chuẩn bị máy chủ

| Hạng mục | Yêu cầu |
| --- | --- |
| Hệ điều hành | Ubuntu Server LTS (máy thật hoặc máy ảo) |
| CPU, RAM | 4 vCPU, 4 GB RAM, swap 2 GB |
| Đĩa | Nên từ 30 GB |
| Mạng | Có Internet khi cài đặt; **IP LAN cố định** |

- Nếu dùng máy ảo: chế độ mạng **NAT** chỉ cho máy chủ vật lý truy cập; muốn máy khác trong LAN truy cập thì chọn **Bridged**.
- Đặt IP cố định (DHCP reservation trên router hoặc cấu hình netplan) **trước khi** làm tiếp. Chứng chỉ và cấu hình gắn với IP này.

Kiểm tra IP, swap và dung lượng:

```bash
ip -4 addr
swapon --show
df -h /
```

Nếu chưa có swap:

```bash
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile
sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

Ubuntu Server dùng LVM có thể chỉ cấp một phần đĩa cho `/`. Nếu `df -h` nhỏ hơn nhiều so với đĩa:

```bash
sudo lvextend -r -l +100%FREE /dev/ubuntu-vg/ubuntu-lv
```

## 2. Cài phần mềm và lấy mã nguồn

```bash
sudo apt update
sudo apt install -y git curl openssl mkcert libnss3-tools ufw
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER
```

**Đăng xuất rồi đăng nhập lại**, sau đó:

```bash
docker compose version
git clone -b demo https://github.com/SeRi0720/shop.git
cd shop
```

Mọi lệnh từ đây chạy trong thư mục `shop`.

## 3. Cấu hình

### 3.1. Khai báo IP máy chủ

Thay bằng IP thật của bạn. Mở terminal mới thì chạy lại dòng này.

```bash
export IP=192.168.1.50
```

### 3.2. Tạo file `.env`

Đổi email và mật khẩu admin (ít nhất 8 ký tự) trước khi chạy. Hai khóa bí mật được sinh ngẫu nhiên.

```bash
DB_PASS=$(openssl rand -hex 16)
cat > .env <<EOT
COMPOSE_FILE=docker-compose.vm.yml

POSTGRES_PASSWORD=$DB_PASS
DATABASE_URL=postgresql://shop:$DB_PASS@postgres:5432/shop
JWT_ACCESS_SECRET=$(openssl rand -hex 32)

ADMIN_EMAIL=admin@example.com
ADMIN_PASSWORD=DoiMatKhauNay123
ADMIN_FULL_NAME=Quan tri vien

REDIS_URL=redis://redis:6379
KAFKA_BROKERS=kafka:29092
TRUST_PROXY=1
COOKIE_SECURE=true
MODSEC_RULE_ENGINE=On
LOGIN_RATE=5r/m
EOT
chmod 600 .env
```

- `COMPOSE_FILE` giúp các lệnh `docker compose` tự dùng đúng file cho máy chủ. File `docker-compose.yml` còn lại chỉ dành cho lập trình.
- `MODSEC_RULE_ENGINE`: `On` chặn tấn công, `DetectionOnly` chỉ ghi nhận, `Off` tắt.
- Đừng để biến rỗng (ví dụ `PORT=`); không dùng thì xóa dòng.
- Không đưa `.env` lên Git.

### 3.3. Thay IP trong cấu hình

Repo đang gắn IP `192.168.99.144` ở hai file. Đổi sang IP của bạn:

```bash
sed -i "s/192\.168\.99\.144/$IP/" docker-compose.vm.yml
sed -i "s/192\\\\\.168\\\\\.99\\\\\.144/${IP//./\\\\.}/" nginx/modsec/REQUEST-900-EXCLUSION-RULES-BEFORE-CRS.conf
git diff
```

`git diff` phải cho thấy IP mới ở cả hai file.

### 3.4. Tạo chứng chỉ HTTPS

```bash
mkcert -install
mkdir -p nginx/certs
mkcert -cert-file nginx/certs/shop.pem -key-file nginx/certs/shop-key.pem $IP localhost 127.0.0.1
chmod 644 nginx/certs/shop-key.pem
```

## 4. Build và khởi động

```bash
# 1. Build image (lần đầu mất vài phút); backend-2 dùng chung image với backend-1
docker compose build backend-1 web

# 2. Tạo bảng, tài khoản admin và sản phẩm mẫu
docker compose --profile setup run --rm --build migrate

# 3. Khởi động
docker compose up -d

# 4. Kiểm tra trạng thái
docker compose ps
curl https://$IP/api/health
```

Sau 1-2 phút, các service phải `healthy` và `/api/health` trả `"status":"ok"` với `db`, `redis`, `kafka` đều bình thường.

Các container tự chạy lại sau khi máy khởi động lại.

## 5. Tường lửa

Mở cổng SSH **trước** khi bật tường lửa để không mất kết nối.

```bash
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow 22/tcp
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw enable
sudo ufw status
```

> UFW **không chặn** các cổng Docker đã publish. Hệ thống an toàn vì chỉ `web` publish cổng. Đừng thêm `ports:` cho PostgreSQL, Redis hay Kafka.

## 6. Mở web app từ máy khác

Máy truy cập cần tin CA của mkcert, nếu không trình duyệt sẽ cảnh báo.

Trên máy truy cập, lấy file CA từ máy chủ (thay `user` và IP):

```bash
scp user@192.168.1.50:.local/share/mkcert/rootCA.pem .
```

Cài CA:

- **Windows** (PowerShell quyền Administrator): `certutil -addstore -f ROOT rootCA.pem`
- **macOS**: `sudo security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain rootCA.pem`
- **Firefox**: Settings → Certificates → View Certificates → Authorities → Import

> Chỉ chép `rootCA.pem`. Tuyệt đối không chia sẻ `rootCA-key.pem`.

Khởi động lại trình duyệt rồi mở:

- Cửa hàng: `https://<IP máy chủ>`
- Quản trị: `https://<IP máy chủ>/admin` (đăng nhập bằng tài khoản admin trong `.env`)

## 7. Kiểm tra hệ thống

### Chức năng

1. Ở cửa sổ ẩn danh, đăng ký tài khoản khách, thêm sản phẩm vào giỏ, đặt COD.
2. Ở cửa sổ admin, thấy thông báo đơn mới (qua Kafka), đổi trạng thái đơn, xem thống kê.
3. Chat hai chiều giữa khách và admin.

### HTTPS và tường lửa ứng dụng

```bash
# Mong đợi 301: HTTP chuyển sang HTTPS
curl -s -o /dev/null -w "%{http_code}\n" http://$IP/

# Mong đợi 403: WAF chặn SQL injection
curl -s -o /dev/null -w "%{http_code}\n" "https://$IP/api/products?search=%27%20OR%201%3D1--"

# Xem nhật ký WAF
docker compose exec web tail -n 5 /var/log/modsec/audit.log
```

### Giới hạn đăng nhập

```bash
for i in $(seq 8); do
  curl -s -o /dev/null -w "%{http_code} " https://$IP/api/auth/login \
    -H 'content-type: application/json' -d '{"email":"a@b.com","password":"saimatkhau"}'
done; echo
```

Mong đợi vài lần `401` rồi `429`.

### Cân bằng tải và chịu lỗi

```bash
# Cột up= cho biết backend nào xử lý request
docker compose logs --tail=20 web | grep up=

# Tắt một backend: web vẫn dùng được
docker compose stop backend-1
curl https://$IP/api/health
docker compose start backend-1
```

### Kafka

```bash
docker compose exec -e KAFKA_HEAP_OPTS=-Xmx128M kafka \
  /opt/kafka/bin/kafka-consumer-groups.sh --bootstrap-server localhost:29092 --describe --all-groups
```

Cột `LAG` về 0 nghĩa là thông báo đã xử lý hết.

Muốn xem bằng giao diện (Kafka UI không có đăng nhập nên chỉ nghe nội bộ):

```bash
# Trên máy chủ
docker compose -f docker-compose.vm.yml -f docker-compose.measure.yml --profile tools up -d kafka-ui
# Trên máy truy cập, rồi mở http://localhost:8081
ssh -L 8081:127.0.0.1:8081 user@192.168.1.50
```

Xem xong thì tắt: `docker stop shop-vm-kafka-ui-1`.

## 8. VNPay và truy cập từ Internet (tùy chọn)

Bỏ qua phần này thì mọi chức năng vẫn chạy, trừ thanh toán VNPay. VNPay cần gọi được vào máy chủ qua IPN nên phải có địa chỉ công khai. Ví dụ dưới dùng Tailscale Funnel.

> Bật tunnel là **đưa website ra Internet**. Đặt mật khẩu admin mạnh trước, và tắt tunnel khi không dùng.

```bash
curl -fsSL https://tailscale.com/install.sh | sh
sudo tailscale up
sudo tailscale funnel --bg https+insecure://localhost:443
sudo tailscale funnel status     # ghi lại địa chỉ https://....ts.net
```

Làm theo đường dẫn mà lệnh in ra nếu cần bật Funnel cho tài khoản. Tiếp theo, đăng ký tài khoản merchant sandbox của VNPay, thêm vào `.env`:

```env
VNPAY_TMN_CODE=ma_cua_ban
VNPAY_HASH_SECRET=chuoi_bi_mat_cua_ban
VNPAY_RETURN_URL=https://ten-may.ten-mang.ts.net/api/payments/vnpay/return
```

Khai báo URL IPN trong trang quản lý sandbox:

```
https://ten-may.ten-mang.ts.net/api/payments/vnpay/ipn
```

Áp dụng và thử đặt một đơn VNPay **từ địa chỉ tunnel**; đơn phải chuyển sang `PAID`.

```bash
docker compose up -d --force-recreate backend-1 backend-2
```

Tắt tunnel: `sudo tailscale funnel reset`.

## 9. Vận hành

### Lệnh thường dùng

```bash
docker compose ps                              # trạng thái
docker compose logs -f backend-1 backend-2     # log backend
docker compose down                            # dừng, giữ dữ liệu
docker compose up -d                           # chạy lại
docker stats --no-stream                       # CPU, RAM
```

> `docker compose down -v` **xóa toàn bộ dữ liệu**.

### Sao lưu

```bash
mkdir -p ~/backup
docker compose exec -T postgres pg_dump -U shop -Fc shop > ~/backup/shop-$(date +%F).dump
docker compose cp backend-1:/app/uploads ~/backup/uploads-$(date +%F)
```

Giữ thêm bản sao `.env` ở nơi an toàn.

### Khôi phục

Thay ngày trong tên file bằng bản cần khôi phục. Dữ liệu hiện tại sẽ bị ghi đè.

```bash
docker compose stop backend-1 backend-2
docker compose exec -T postgres pg_restore -U shop -d shop --clean --if-exists < ~/backup/shop-2026-12-21.dump
docker compose start backend-1 backend-2
docker compose cp ~/backup/uploads-2026-12-21/. backend-1:/app/uploads
docker compose exec redis redis-cli flushall
```

### Cập nhật phiên bản

Sao lưu trước. `git stash` giữ lại phần IP bạn đã sửa.

```bash
git stash
git pull
git stash pop
docker compose build backend-1 web
docker compose --profile setup run --rm --build migrate
docker compose up -d
```

Lệnh `migrate` cũng chạy lại seed, nên sản phẩm mẫu đã bị đổi tên có thể được tạo lại.

### Đổi IP máy chủ

Sửa IP cũ thành IP mới trong hai file ở mục 3.3 (sửa tay), tạo lại chứng chỉ (mục 3.4), rồi:

```bash
docker compose build web
docker compose up -d --force-recreate web
```

## 10. Xử lý lỗi

| Hiện tượng | Cách xử lý |
| --- | --- |
| `permission denied` khi gọi Docker | Đăng xuất, đăng nhập lại sau lệnh `usermod`. |
| `cannot assign requested address` | IP trong `docker-compose.vm.yml` không phải IP của máy (mục 3.3). |
| `port is already allocated` | Cổng 80 hoặc 443 đang bị chương trình khác dùng: `sudo ss -ltnp`. |
| `web` khởi động lại liên tục | Kiểm tra `nginx/certs/` và quyền đọc khóa; xem `docker compose logs web`. |
| Trình duyệt cảnh báo chứng chỉ | Máy truy cập chưa cài CA (mục 6) hoặc IP đã đổi. |
| Đăng nhập báo 429 | Quá giới hạn thử; đợi khoảng một phút. |
| Đổi mật khẩu trong `.env` không có tác dụng | Seed không đổi mật khẩu admin đã tạo; PostgreSQL giữ mật khẩu cũ trong volume. |
| Build bị dừng do hết bộ nhớ hoặc đĩa | Kiểm tra swap, `df -h`; dọn cache bằng `docker builder prune`. |

## Giới hạn

Cấu hình này phù hợp cho học tập và demo. Chưa đủ cho production: mọi thành phần nằm trên một máy, Kafka chỉ một broker, không có giám sát, sao lưu tự động hay chứng chỉ công khai.
