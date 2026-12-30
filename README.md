# TechShop

Website bán hàng công nghệ: sản phẩm, giỏ hàng, đặt hàng (COD, VNPay sandbox), chat với admin, trang quản trị và thống kê.

```
Trình duyệt ── HTTPS ──> Nginx (frontend, TLS, WAF ModSecurity)
                           └──> backend-1, backend-2 (NestJS)
                                  ├── PostgreSQL (dữ liệu chính)
                                  ├── Redis (cache, đồng bộ chat)
                                  └── Kafka (thông báo đơn hàng)
```

Hướng dẫn dưới đây triển khai toàn bộ hệ thống lên một máy ảo bằng Docker Compose. Chỉ Nginx mở cổng ra ngoài (80, 443).

## 1. Chuẩn bị máy ảo

Tạo máy ảo bằng VMware Workstation (**File → New Virtual Machine → Typical**):

| Hạng mục     | Yêu cầu                     |
| ------------ | --------------------------- |
| Hệ điều hành | Ubuntu Server LTS           |
| CPU, RAM     | 4 vCPU, 4 GB RAM, swap 2 GB |
| Đĩa          | Từ 30 GB                    |
| Mạng         | **NAT**, có Internet        |

Khi cài Ubuntu, chọn **Install OpenSSH server** (không cần import SSH key). Với NAT của VMware, máy chính truy cập được vào máy ảo. Muốn máy khác trong LAN truy cập thì dùng Bridged và lấy địa chỉ, gateway theo router.

### Đặt IP cố định

Thực hiện trên **console của máy ảo trong VMware**, vì SSH sẽ mất kết nối khi đổi IP. Xem tên card mạng, IP và gateway:

```bash
ip -4 addr
ip route | grep default
```

Tạo file netplan. Thay `ens33` bằng tên card của bạn, `192.168.99` bằng dải mạng đang thấy. Gateway và DNS của NAT thường có đuôi `.2`. Chọn IP ngoài dải DHCP (mặc định `.128` đến `.254`).

```bash
sudo tee /etc/netplan/00-installer-config.yaml > /dev/null <<EOT
network:
  version: 2
  ethernets:
    ens33:
      dhcp4: false
      dhcp6: false
      addresses: [192.168.99.146/24]
      routes:
        - to: default
          via: 192.168.99.2
      nameservers:
        addresses: [192.168.99.2, 8.8.8.8]
EOT
sudo chmod 600 /etc/netplan/00-installer-config.yaml
sudo netplan apply
ip -4 addr show ens33
ping -c 3 google.com
```

### Kiểm tra swap và đĩa

```bash
swapon --show
df -h /
```

Nếu chưa có swap:

```bash
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile
sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

Nếu `/` nhỏ hơn nhiều so với đĩa đã cấp (thường gặp khi Ubuntu dùng LVM):

```bash
sudo lvextend -r -l +100%FREE /dev/ubuntu-vg/ubuntu-lv
```

## 2. Cài phần mềm và chép mã nguồn

### 2.1. Cài phần mềm (trên máy ảo)

```bash
sudo apt update
sudo apt install -y curl openssl mkcert libnss3-tools ufw
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER
```

Đăng xuất rồi đăng nhập lại, kiểm tra bằng `docker compose version`.

### 2.2. Chép file zip từ máy chính (Windows)

Mở thư mục chứa file `shop.zip`, gõ `powershell` vào thanh địa chỉ rồi Enter. Chạy (thay `user` và IP của máy ảo):

```powershell
scp shop.zip user@192.168.99.146:
```

### 2.3. Giải nén (trên máy ảo)

```bash
unzip -q ~/shop.zip -d ~
cd ~/shop
ls
```

`ls` phải thấy `backend`, `frontend`, `nginx` và `docker-compose.vm.yml`. Nếu tên thư mục trong file zip khác `shop`, `cd` vào thư mục đó. Mọi lệnh từ đây chạy trong thư mục dự án.

## 3. Cấu hình

### 3.1. Khai báo IP máy ảo

Thay bằng IP thật. Nếu mở terminal mới, chạy lại dòng này.

```bash
export IP=192.168.99.146
```

### 3.2. Tạo file `.env`

Đổi `ADMIN_EMAIL` và `ADMIN_PASSWORD` (ít nhất 8 ký tự) trong khối lệnh trước khi chạy. Mật khẩu database và khóa JWT được sinh ngẫu nhiên.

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

- `COMPOSE_FILE` giúp `docker compose` tự dùng file dành cho máy ảo. File `docker-compose.yml` chỉ dùng khi lập trình.
- `MODSEC_RULE_ENGINE`: `On` chặn tấn công, `DetectionOnly` chỉ ghi nhận, `Off` tắt.
- Không để biến rỗng (ví dụ `PORT=`). Không dùng thì xóa dòng.

### 3.3. Thay IP trong cấu hình

Mã nguồn đang gắn sẵn IP `192.168.99.144` ở hai file:

```bash
sed -i "s/192\.168\.99\.144/$IP/" docker-compose.vm.yml
sed -i "s/192\\\\.168\\\\.99\\\\.144/${IP//./\\\\.}/" nginx/modsec/REQUEST-900-EXCLUSION-RULES-BEFORE-CRS.conf
grep -n "192" docker-compose.vm.yml nginx/modsec/REQUEST-900-EXCLUSION-RULES-BEFORE-CRS.conf
```

Kết quả phải hiện IP mới ở cả hai file (file `.conf` viết dấu chấm dạng `\.`).

### 3.4. Tạo chứng chỉ HTTPS

```bash
mkcert -install
mkdir -p nginx/certs
mkcert -cert-file nginx/certs/shop.pem -key-file nginx/certs/shop-key.pem $IP localhost 127.0.0.1
chmod 644 nginx/certs/shop-key.pem
```

## 4. Build và khởi động

```bash
# Build image (lần đầu mất vài phút). backend-2 dùng chung image với backend-1
docker compose build backend-1 web

# Tạo bảng, tài khoản admin và sản phẩm mẫu
docker compose --profile setup run --rm --build migrate

# Khởi động
docker compose up -d
```

Đợi 1-2 phút rồi kiểm tra:

```bash
docker compose ps
curl https://$IP/api/health
```

Các service phải `healthy`, `/api/health` trả `"status":"ok"`. Container tự chạy lại sau khi máy ảo khởi động lại.

## 5. Tường lửa

Mở cổng SSH trước khi bật để không mất kết nối.

```bash
sudo ufw allow 22/tcp
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw enable
```

UFW không chặn được các cổng Docker đã publish, vì vậy đừng thêm `ports:` cho PostgreSQL, Redis hay Kafka.

## 6. Truy cập từ máy chính

Máy truy cập cần tin CA của mkcert. Lấy file CA từ máy ảo (thay `user` và IP):

```bash
scp user@192.168.99.146:.local/share/mkcert/rootCA.pem .
```

Cài CA:

- Windows (PowerShell quyền Administrator): `certutil -addstore -f ROOT rootCA.pem`
- macOS: `sudo security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain rootCA.pem`
- Firefox: Settings → Certificates → View Certificates → Authorities → Import

Chỉ chép `rootCA.pem`, không chia sẻ `rootCA-key.pem`. Khởi động lại trình duyệt rồi mở:

- Cửa hàng: `https://<IP máy ảo>`
- Quản trị: `https://<IP máy ảo>/admin` (tài khoản admin trong `.env`)

## 7. VNPay (tùy chọn)

Không cấu hình phần này thì các chức năng khác vẫn chạy. VNPay gọi IPN vào máy chủ nên cần một địa chỉ công khai, ví dụ dùng Tailscale Funnel.

Bật tunnel là đưa website ra Internet: đặt mật khẩu admin mạnh trước và tắt tunnel khi không dùng.

```bash
curl -fsSL https://tailscale.com/install.sh | sh
sudo tailscale up
sudo tailscale funnel --bg https+insecure://localhost:443
sudo tailscale funnel status     # ghi lại địa chỉ https://....ts.net
```

Đăng ký merchant sandbox của VNPay, thêm vào `.env`:

```env
VNPAY_TMN_CODE=ma_cua_ban
VNPAY_HASH_SECRET=chuoi_bi_mat_cua_ban
VNPAY_RETURN_URL=https://ten-may.ten-mang.ts.net/api/payments/vnpay/return
```

Khai báo URL IPN trong trang quản lý sandbox:

```
https://ten-may.ten-mang.ts.net/api/payments/vnpay/ipn
```

Áp dụng cấu hình:

```bash
docker compose up -d --force-recreate backend-1 backend-2
```

Đặt thử một đơn VNPay từ địa chỉ tunnel, đơn phải chuyển sang `PAID`. Tắt tunnel: `sudo tailscale funnel reset`.

## 8. Vận hành

```bash
docker compose ps                              # trạng thái
docker compose logs -f backend-1 backend-2     # log backend
docker compose down                            # dừng, giữ dữ liệu
docker compose up -d                           # chạy lại
```

`docker compose down -v` **xóa toàn bộ dữ liệu**.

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
docker compose cp ~/backup/uploads-2026-12-21/. backend-1:/app/uploads
docker compose exec redis redis-cli flushall
docker compose start backend-1 backend-2
```

### Cập nhật phiên bản

Sao lưu trước. Chép mã nguồn mới theo mục 2.2, giải nén theo mục 2.3 (file `.env` và chứng chỉ được giữ nguyên), làm lại mục 3.1 và 3.3, rồi:

```bash
docker compose build backend-1 web
docker compose --profile setup run --rm --build migrate
docker compose up -d
```

`migrate` chạy lại seed, nên sản phẩm mẫu đã đổi tên có thể được tạo lại.

### Đổi IP máy ảo

Sửa tay IP cũ thành IP mới trong hai file ở mục 3.3, tạo lại chứng chỉ (mục 3.4), rồi:

```bash
docker compose build web
docker compose up -d --force-recreate web
```

## 9. Xử lý lỗi

| Hiện tượng                                  | Cách xử lý                                                                     |
| ------------------------------------------- | ------------------------------------------------------------------------------ |
| `permission denied` khi gọi Docker          | Đăng xuất, đăng nhập lại sau lệnh `usermod`.                                   |
| `cannot assign requested address`           | IP trong `docker-compose.vm.yml` không phải IP của máy (mục 3.3).              |
| `port is already allocated`                 | Cổng 80 hoặc 443 đang bị chiếm: `sudo ss -ltnp`.                               |
| `web` khởi động lại liên tục                | Kiểm tra `nginx/certs/` và quyền đọc khóa, xem `docker compose logs web`.      |
| Trình duyệt cảnh báo chứng chỉ              | Máy truy cập chưa cài CA (mục 6) hoặc IP đã đổi.                               |
| Đăng nhập báo 429                           | Quá giới hạn thử, đợi khoảng một phút.                                         |
| Đổi mật khẩu trong `.env` không có tác dụng | Seed không đổi mật khẩu admin đã tạo, PostgreSQL giữ mật khẩu cũ trong volume. |
| Build dừng do hết bộ nhớ hoặc đĩa           | Kiểm tra swap, `df -h`, dọn cache bằng `docker builder prune`.                 |

Cấu hình này dành cho học tập và demo, chưa đủ cho production: mọi thành phần nằm trên một máy, Kafka chỉ có một broker, không có giám sát hay sao lưu tự động.
