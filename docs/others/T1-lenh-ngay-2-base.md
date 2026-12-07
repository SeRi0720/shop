# Ngày 2 (tuần 12): lệnh chạy T1 (đo Kafka thuần), thu bằng chứng L1, viết L1 và L6

Cách dùng file này: chạy từng bước theo thứ tự. Mỗi bước ghi rõ nơi chạy:

- **[Windows]** là PowerShell trên máy chính.
- **[VM]** là SSH vào VM (`shop-vm`).

Mọi giá trị hay đổi (đường dẫn repo, tên network, tên container, địa chỉ broker, số lần lặp, danh sách tốc độ) nằm ở bảng "Biến cần chỉnh" và ở tệp `env.sh` (Bước 1). Cần đổi gì thì sửa đúng một chỗ ở đó.

## Biến cần chỉnh

| Biến | Giá trị hiện tại | Nằm ở | Ghi chú |
|---|---|---|---|
| Địa chỉ SSH VM | `shop-vm@192.168.99.144` | Bước 0, Bước 11 | Đổi nếu IP VM đổi (kéo theo chứng chỉ mkcert, xem PROJECT_CONTEXT) |
| `REPO` | `$HOME/shop` | `env.sh` | Thư mục repo trên VM |
| `NET` | `shop-vm_default` | `env.sh` | Kiểm bằng `docker network ls` ở Bước 2 |
| `KAFKA_CT` | `shop-vm-kafka-1` | `env.sh` | Tên container broker |
| `IMG` | `apache/kafka:4.4.0` | `env.sh` | Image công cụ đo (cùng image với broker) |
| `BS` | `kafka:29092` | `env.sh` | Listener INTERNAL của broker (từ container cùng network) |
| `N` | `2000000` | `run.sh` | Số record mỗi lượt 260 B. Lượt chạy dưới ~15 giây thì tăng lên 4000000 |
| `REPS` | `3` | `run.sh` | Số lần lặp mỗi cấu hình (lấy trung vị) |
| `RATES` | `100 1000 10000 25000 50000 75000 100000` | `run.sh` | Dãy tốc độ cố định để tìm điểm gãy |

## Điều kiện dừng (QĐ 17)

Dừng đo ngay nếu `available` trong `free -m` thấp hơn 300 MB, hoặc `dmesg | grep -i oom` có dòng mới.

---

## Bước 0. Chuẩn bị máy chính [Windows]

Đóng Brave, VS Code, DBeaver trước khi chạy lệnh dưới.

```powershell
wsl --shutdown

# Ghi RAM trống Windows (KB) vào sổ đo. Làm lại sau khi đo xong (Bước 11)
Get-CimInstance Win32_OperatingSystem | Select-Object FreePhysicalMemory, TotalVisibleMemorySize

# Bật VM theo cách bạn vẫn bật, rồi SSH vào
ssh shop-vm@192.168.99.144
```

Nếu Windows đang nén hoặc swap nhiều thì không đo, vì số liệu sẽ sai mà không báo lỗi.

## Bước 1. Kiểm tra repo và tạo tệp biến dùng chung [VM]

```bash
cd ~/shop
git status                          # phải sạch
grep LOGIN_RATE .env                # phải là 5r/m
# Nếu đang là 1000r/s thì trả về 5r/m:
# sed -i 's/^LOGIN_RATE=.*/LOGIN_RATE=5r\/m/' .env

mkdir -p ~/measure/kafka-t1 && cd ~/measure/kafka-t1

cat > env.sh <<'EOF'
# Biến và hàm dùng chung. Mỗi phiên SSH mới chạy:  source ~/measure/kafka-t1/env.sh
export REPO="$HOME/shop"
export DC="docker compose -f $REPO/docker-compose.vm.yml"
export NET=shop-vm_default
export IMG=apache/kafka:4.4.0
export BS=kafka:29092
export KAFKA_CT=shop-vm-kafka-1

# Công cụ Kafka chạy trong container tạm (không phải trong container broker):
#  - heap 256M để không cộng dồn với heap 512M của broker (tránh OOM, mem_limit broker 1g)
#  - docker stats của broker chỉ phản ánh broker
#  - label perf-tool=1 để dừng đúng container công cụ khi cần (Bước 6), không đụng broker
tool() {
  docker run --rm --label perf-tool=1 --network "$NET" -m 512m \
    -e KAFKA_HEAP_OPTS="-Xmx256M -Xms256M" "$IMG" /opt/kafka/bin/"$@"
}
EOF

source ~/measure/kafka-t1/env.sh
$DC ps
free -m                             # ghi available (mốc trước khi đo)
```

## Bước 2. Tắt các thành phần gây nhiễu [VM]

```bash
source ~/measure/kafka-t1/env.sh

sudo tailscale funnel reset
$DC stop web backend-1 backend-2 postgres redis
$DC ps                              # chỉ kafka còn chạy và phải healthy
docker network ls | grep shop-vm    # xác nhận tên network khớp NET trong env.sh
docker ps --format '{{.Names}}'     # xác nhận tên container broker khớp KAFKA_CT trong env.sh
```

## Bước 3. Ghi môi trường đo [VM]

```bash
source ~/measure/kafka-t1/env.sh
cd ~/measure/kafka-t1
{
  date
  echo "--- nproc";            nproc
  echo "--- free -m";          free -m
  echo "--- df";               df -h /var/lib/docker
  echo "--- docker stats";     docker stats --no-stream "$KAFKA_CT"
  echo "--- swap";             swapon --show
} | tee env.txt
```

## Bước 4. Thử cú pháp bằng một lượt nhỏ [VM]

Phải chạy hết bước này không lỗi rồi mới sang Bước 5.

```bash
source ~/measure/kafka-t1/env.sh

tool kafka-topics.sh --bootstrap-server $BS --create --topic perf-smoke --partitions 3 --replication-factor 1

# Producer: cấu hình giống app (acks=all, idempotent)
tool kafka-producer-perf-test.sh --bootstrap-server $BS --topic perf-smoke \
  --num-records 100000 --record-size 260 --throughput -1 \
  --command-property acks=all enable.idempotence=true

# Consumer: dùng --num-records (--messages đã bị đánh dấu DEPRECATED ở bản 4.4)
tool kafka-consumer-perf-test.sh --bootstrap-server $BS --topic perf-smoke \
  --num-records 100000 --group g-smoke

tool kafka-topics.sh --bootstrap-server $BS --delete --topic perf-smoke
```

Thử riêng cấu hình `acks=1` (bắt buộc đi cùng `enable.idempotence=false`, nếu không producer báo `ConfigException`) và bốn tham số trong một lần `--command-property`:

```bash
tool kafka-topics.sh --bootstrap-server $BS --create --topic perf-smoke --partitions 3 --replication-factor 1
tool kafka-producer-perf-test.sh --bootstrap-server $BS --topic perf-smoke \
  --num-records 100000 --record-size 260 --throughput -1 \
  --command-property acks=1 enable.idempotence=false linger.ms=0 batch.size=16384
tool kafka-topics.sh --bootstrap-server $BS --delete --topic perf-smoke
tool kafka-topics.sh --bootstrap-server $BS --list   # chỉ còn 4 topic của app + __consumer_offsets
```

Kết quả đã xác nhận ở lượt thử đầu: dòng cuối của producer có dạng

```
100000 records sent, 77459.333850 records/sec (19.21 MB/sec), 275.98 ms avg latency, 359.00 ms max latency, 274 ms 50th, 354 ms 95th, 357 ms 99th, 359 ms 99.9th.
```

khớp mẫu regex trong `bang-t1.py` (Bước 7). Số của lượt thử này chỉ để kiểm cú pháp, không đưa vào báo cáo (100.000 record chạy khoảng 1,3 giây, JVM chưa nóng, độ trễ là trạng thái bão hòa).

**Việc còn chờ xác nhận:** định dạng hai dòng cuối của consumer (tiêu đề và dòng số) ở bản 4.4. Script ở Bước 7 lấy `MB.sec` ở cột thứ 4 và `nMsg.sec` ở cột thứ 6 của dòng số (tách bằng `, `). Dán nguyên văn hai dòng đó vào đây sau khi chạy lượt consumer thử:

```
(dán vào đây)
```

## Bước 5. Tạo script đo `run.sh` [VM]

```bash
cd ~/measure/kafka-t1
cat > run.sh <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
source "$HOME/measure/kafka-t1/env.sh"

OUT="$HOME/measure/kafka-t1/$(date +%m%d-%H%M)"; mkdir -p "$OUT"
echo "$OUT" > "$HOME/measure/kafka-t1/LAST_OUT"

# ---- Tham số chỉnh được ----
N=2000000                    # số record mỗi lượt 260 B
B=16384                      # batch.size mặc định
REPS=3                       # số lần lặp mỗi cấu hình
RATES="100 1000 10000 25000 50000 75000 100000"   # msg/s, mỗi mức chạy 20 giây
# ----------------------------

# Lấy mẫu mỗi giây: giờ | CPU% | RAM broker | available của VM
sample() {
  local cid; cid=$($DC ps -q kafka)
  while true; do
    echo "$(date +%T) $(docker stats --no-stream --format '{{.CPUPerc}} {{.MemUsage}}' "$cid") avail=$(free -m | awk '/^Mem/{print $7}')"
    sleep 1
  done
}

# scenario <nhãn> <partitions> <acks> <idempotence> <linger.ms> <batch.size> <record-size> <số record> [msg/s, -1 = hết tốc độ]
scenario() {
  local label=$1 parts=$2 acks=$3 idem=$4 linger=$5 batch=$6 size=$7 n=$8 rate=${9:--1}
  local topic="perf-$label"
  tool kafka-topics.sh --bootstrap-server $BS --create --topic "$topic" --partitions "$parts" --replication-factor 1 >/dev/null
  sample > "$OUT/$label.stats" & local spid=$!
  tool kafka-producer-perf-test.sh --bootstrap-server $BS --topic "$topic" \
    --num-records "$n" --record-size "$size" --throughput "$rate" \
    --command-property acks="$acks" enable.idempotence="$idem" linger.ms="$linger" batch.size="$batch" \
    > "$OUT/$label.prod"
  kill $spid 2>/dev/null || true
  tool kafka-consumer-perf-test.sh --bootstrap-server $BS --topic "$topic" \
    --num-records "$n" --group "g-$label" --timeout 30000 \
    > "$OUT/$label.cons" || true
  tool kafka-topics.sh --bootstrap-server $BS --delete --topic "$topic" >/dev/null
  printf '%s | %s\n' "$label" "$(tail -1 "$OUT/$label.prod")" | tee -a "$OUT/summary.txt"
}

# Khởi động JVM và broker; bỏ khi phân tích
scenario warmup 3 all true 0 $B 260 500000

# Ma trận: mỗi lượt chỉ đổi một biến so với "base"
for r in $(seq 1 $REPS); do
  scenario "base-r$r"            3 all true  0  $B     260   $N
  scenario "acks1-r$r"           3 1   false 0  $B     260   $N
  scenario "acksall-noidem-r$r"  3 all false 0  $B     260   $N
  scenario "p1-r$r"              1 all true  0  $B     260   $N
  scenario "p6-r$r"              6 all true  0  $B     260   $N
  scenario "size1k-r$r"          3 all true  0  $B     1024  500000
  scenario "size10k-r$r"         3 all true  0  $B     10240 50000
  scenario "linger5-r$r"         3 all true  5  $B     260   $N
  scenario "linger20-r$r"        3 all true  20 $B     260   $N
  scenario "batch64k-r$r"        3 all true  0  65536  260   $N
  scenario "l20-b128k-r$r"       3 all true  20 131072 260   $N
done

# Tốc độ cố định (một lượt mỗi mức): độ trễ ở tải thực tế và điểm gãy
for rate in $RATES; do
  scenario "rate$rate" 3 all true 0 $B 260 $((rate*20)) $rate
done

echo XONG >> "$OUT/summary.txt"
EOF
chmod +x run.sh
```

Nếu cần cắt bớt vì trễ giờ, xóa các dòng `size10k`, `batch64k`, `l20-b128k`, hoặc hạ `REPS`. Không cắt `base`, `acks1`, `acksall-noidem`, `p1`, `p6` và dãy `rate*`.

## Bước 6. Chạy ma trận đo [VM]

```bash
cd ~/measure/kafka-t1
nohup ./run.sh > run.log 2>&1 &
tail -f run.log                     # Ctrl+C để thoát xem log, script vẫn chạy nền
```

Trong lúc chờ, mở cửa sổ SSH thứ hai và kiểm tra định kỳ:

```bash
source ~/measure/kafka-t1/env.sh
free -m | awk '/^Mem/{print "available MB:", $7}'       # dừng nếu < 300
sudo dmesg | grep -i oom | tail -3                      # không được có dòng mới
df -h /var/lib/docker                                   # đĩa không đầy
docker ps --filter label=perf-tool=1 --format '{{.ID}} {{.Status}}'   # chỉ có tối đa 1 container công cụ đang chạy
```

Dừng giữa chừng (chỉ dừng container công cụ theo nhãn, không đụng broker):

```bash
pkill -f run.sh
docker ps -q --filter label=perf-tool=1 | xargs -r docker stop
```

## Bước 7. Tổng hợp kết quả [VM]

Chờ `summary.txt` có dòng `XONG`.

```bash
OUT=$(cat ~/measure/kafka-t1/LAST_OUT); cd "$OUT"
cat summary.txt
```

Tạo script phân tích một lần rồi chạy và lưu bảng:

```bash
cd "$OUT"
cat > bang-t1.py <<'PY'
import re, glob, statistics as st, collections, os
prod_re = re.compile(r'([\d.]+) records/sec \(([\d.]+) MB/sec\), ([\d.]+) ms avg latency, ([\d.]+) ms max latency, (\d+) ms 50th, (\d+) ms 95th, (\d+) ms 99th')
cells = collections.defaultdict(list)
for f in sorted(glob.glob('*.prod')):
    label = os.path.basename(f)[:-5]
    if label == 'warmup': continue
    last = [l for l in open(f) if 'records sent' in l]
    if not last: continue
    m = prod_re.search(last[-1])
    if not m: continue
    rps, mbs, avg, mx, p50, p95, p99 = map(float, m.groups())
    cons_rps = cons_mbs = None
    try:
        c = open(f[:-5] + '.cons').read().strip().splitlines()[-1].split(', ')
        cons_mbs, cons_rps = float(c[3]), float(c[5])
    except Exception: pass
    cpu = 0.0; mem = ''
    try:
        for l in open(f[:-5] + '.stats'):
            p = l.split()
            v = float(p[1].rstrip('%'))
            if v > cpu: cpu, mem = v, p[2]
    except Exception: pass
    cells[re.sub(r'-r\d+$', '', label)].append((rps, mbs, p50, p95, p99, mx, cons_rps, cons_mbs, cpu, mem))
print(f"{'cấu hình':22} {'n':>2} {'prod msg/s':>11} {'MB/s':>7} {'p50':>5} {'p95':>5} {'p99':>5} {'max':>7} {'cons msg/s':>11} {'CPU%max':>8} {'RAM':>9}")
for k, v in cells.items():
    med = lambda i: st.median([x[i] for x in v if x[i] is not None]) if any(x[i] is not None for x in v) else float('nan')
    print(f"{k:22} {len(v):>2} {med(0):>11.0f} {med(1):>7.1f} {med(2):>5.0f} {med(3):>5.0f} {med(4):>5.0f} {med(5):>7.0f} {med(6):>11.0f} {max(x[8] for x in v):>8.0f} {v[-1][9]:>9}")
PY

python3 bang-t1.py | tee bang-t1.txt
cat bang-t1.txt

# available thấp nhất trong toàn bộ phiên đo (phải >= 300)
cat *.stats | sed 's/.*avail=//' | sort -n | head -1
```

Cột `RAM` lấy ở thời điểm CPU cao nhất của lượt cuối trong nhóm, nên chỉ là chỉ báo thô. Cần RAM đỉnh chính xác cho báo cáo thì đọc từ file `.stats` của lượt `base-r*` và `rate*`.

Cách đọc kết quả:

- "Chịu tải tối đa" là mức tải cao nhất mà tốc độ đạt được bằng mục tiêu, p99 còn dưới một ngưỡng bạn nêu (ví dụ 50 ms) và không có lỗi. Điểm đó nằm ở dãy `rate*`. Số của lượt `-1` (hết tốc độ) là trần bão hòa, ghi riêng.
- Xác định nút thắt: CPU broker gần 400% thì nghẽn CPU; MB/s gần băng thông đĩa của VM thì nghẽn đĩa; cả hai thấp mà msg/s đứng im thì nghẽn phía client.
- So trần đo được với tải thật (khoảng 8 msg/s ứng với 4 đơn/giây, mỗi đơn 2 message) để ra hệ số dự trữ.

## Bước 8. Ghi RAM, OOM sau khi đo [VM]

```bash
source ~/measure/kafka-t1/env.sh
free -m
sudo dmesg | grep -i oom | tail -3
docker inspect -f '{{.State.OOMKilled}} {{.RestartCount}}' "$KAFKA_CT"
df -h /var/lib/docker
tool kafka-topics.sh --bootstrap-server $BS --list      # đã xóa hết topic perf-*
```

Nếu còn topic `perf-*` sót lại (script chết giữa chừng):

```bash
tool kafka-topics.sh --bootstrap-server $BS --delete --topic perf-<tên-còn-sót>
```

## Bước 9. Khôi phục hệ thống [VM]

```bash
source ~/measure/kafka-t1/env.sh
cd ~/shop
$DC up -d
$DC ps                                                  # tất cả healthy (backend cần 30-60 giây)
curl -sk https://localhost/api/health
for s in kafka backend-1 backend-2 web postgres redis; do
  echo "$s $(docker inspect -f '{{.State.OOMKilled}} {{.RestartCount}}' $($DC ps -q $s))"
done
free -m
git status                                              # phải vẫn sạch (kết quả đo nằm ngoài Git)
```

## Bước 10. Lấy bằng chứng cho L1 [VM]

Làm khi backend đã chạy lại, vì lệnh thứ hai cần consumer group đang hoạt động.

```bash
source ~/measure/kafka-t1/env.sh
mkdir -p ~/measure/kafka-t1/l1 && cd ~/measure/kafka-t1/l1

tool kafka-topics.sh --bootstrap-server $BS --describe | tee topics-describe.txt
tool kafka-consumer-groups.sh --bootstrap-server $BS --describe --all-groups | tee groups-describe.txt
tool kafka-configs.sh --bootstrap-server $BS --describe --entity-type brokers --entity-default --all | tee broker-configs.txt
grep -iE 'retention|min.insync|num.partitions|default.replication|offsets.topic.replication' broker-configs.txt
```

Các chỉ số cần trích cho L1:

- `Leader`, `Replicas`, `Isr` của từng topic (với RF=1 thì ISR chỉ có leader).
- Danh sách partition mỗi consumer group đang giữ.
- Giá trị retention thật của broker (repo không đặt, dùng mặc định). Ghi theo số đọc được, không ghi theo trí nhớ.

## Bước 11. Sao lưu số liệu về máy chính [Windows]

```powershell
New-Item -ItemType Directory -Force D:\code\shop\measure\kafka-t1 | Out-Null
scp -r shop-vm@192.168.99.144:~/measure/kafka-t1/* D:\code\shop\measure\kafka-t1\

# RAM trống Windows sau khi đo
Get-CimInstance Win32_OperatingSystem | Select-Object FreePhysicalMemory
```

Thư mục `measure\` nằm ngoài Git theo `.gitignore`.

## Bước 12. Viết L1 và L6 [Windows]

Lúc này mới mở lại VS Code.

```powershell
cd D:\code\shop
New-Item L1-kien-truc-kafka.md, L6-phuong-phap-do-tai.md -ItemType File
git status
```

Khung L1 (bám theo cấu hình repo, mỗi khái niệm gắn một dòng cấu hình hoặc một file):

1. Sơ đồ tổng thể: producer (backend) → broker (1 node KRaft) → 2 consumer group.
2. Bảng khái niệm, cột: Khái niệm / Định nghĩa một câu / Repo dùng ở đâu / Hệ quả.

| Khái niệm | Bằng chứng trong repo |
|---|---|
| Topic, partition | `TOPIC_SPECS` trong `backend/src/kafka/kafka.constants.ts`: 2 topic chính 3 partition, 2 DLT 1 partition |
| Key và thứ tự | `order.service.ts` publish với key `String(orderId)`: cùng đơn thì cùng partition, có thứ tự theo đơn, không có thứ tự toàn cục |
| Offset, commit | `autoCommit: true`, `fromBeginning: true` trong `kafka.client.ts`; commit định kỳ 5 giây (PROJECT_CONTEXT 12.10) |
| Replication, ISR | RF=1 nên ISR chỉ có leader: không chịu lỗi broker; `acks=-1` thực chất chỉ chờ leader. Bằng chứng: `topics-describe.txt` |
| KRaft | `KAFKA_PROCESS_ROLES: broker,controller` trong `docker-compose.vm.yml`; Kafka 4.x đã bỏ ZooKeeper |
| Retention | Repo không đặt, dùng mặc định broker; đọc từ `broker-configs.txt` |
| Consumer group | `shop.notification-builder` và `shop.notification-sender` (`notification/notification.service.ts`); trần song song bằng số partition |

3. Ba câu hội đồng dễ hỏi (viết sẵn đáp án 2-3 dòng): vì sao 3 partition mà không 1 hay 6; RF=1 thì `acks=all` có ý nghĩa gì; broker chết thì mất gì, giữ gì (câu cuối chờ số liệu T4 và outbox).

Khung L6:

- Chỉ số và lý do chọn: throughput (msg/s, MB/s); latency theo percentile (p95, p99, không dùng trung bình vì giấu đuôi chậm); consumer lag; điểm gãy.
- Hai chế độ tải: hết tốc độ (`--throughput -1`) cho trần bão hòa; tốc độ cố định (mô hình mở) cho độ trễ thực. Nối với k6: `constant-arrival-rate` (mô hình mở, như `k6/failover.js`) so với `constant-vus` (mô hình đóng, như `k6/read.js`); mô hình đóng tự giảm tải khi hệ thống chậm nên che mất điểm gãy.
- Đo từng tầng: Kafka thuần (T1) tách khỏi end-to-end (T2).
- Quy tắc phương pháp: đổi một biến mỗi lượt; bỏ lượt khởi động; lặp 3 lần lấy trung vị; ghi môi trường; lấy mẫu tài nguyên song song; ngưỡng dừng `available` < 300 MB.
- Hạn chế cần ghi: perf-test dùng client Java còn app dùng librdkafka (số tuyệt đối không chuyển nguyên sang app); payload ngẫu nhiên, không nén; 1 broker, RF=1, 1 đĩa ảo; VM 4 vCPU 4 GB (`total` 3350 MB) nên client và broker tranh CPU; độ trễ đo ở phía client; cách đo chạy công cụ trong container tạm (không trong container broker) để số `docker stats` của broker không lẫn client và tránh OOM do thừa hưởng `KAFKA_HEAP_OPTS`.

---

## Điểm kiểm cuối ngày

- [ ] `summary.txt` có dòng `XONG`.
- [ ] `bang-t1.txt` đã lưu (trung vị 3 lượt mỗi cấu hình, kèm bảng tốc độ cố định).
- [ ] `available` thấp nhất trong phiên đo ≥ 300 MB.
- [ ] 6 container healthy, `OOMKilled` false, `RestartCount` 0.
- [ ] `git status` sạch.
- [ ] Có đoạn kết luận: "node 1 GB RAM này chịu được X msg/s ở p99 < Y ms, nút thắt là Z, dự trữ gấp W lần tải thật".
- [ ] `L1-kien-truc-kafka.md` và `L6-phuong-phap-do-tai.md` đã tạo và có nội dung (L1 còn chờ bằng chứng ở Bước 10).

## Gỡ sự cố nhanh

| Hiện tượng | Nguyên nhân thường gặp | Cách xử lý |
|---|---|---|
| `network ... not found` | `NET` sai | `docker network ls \| grep shop-vm`, sửa `NET` trong `env.sh` |
| `docker stats` báo không có container | `KAFKA_CT` sai | `docker ps --format '{{.Names}}'`, sửa `KAFKA_CT` |
| Producer báo `ConfigException` với `acks=1` | Thiếu `enable.idempotence=false` | Đặt `enable.idempotence=false` cùng `acks=1` |
| Cảnh báo `--producer-props deprecated` | Dùng cú pháp cũ | Dùng `--bootstrap-server` và `--command-property` |
| Consumer báo thiếu `--num-records` | Dùng `--messages` cũ | Đổi thành `--num-records` |
| Lượt đo chạy dưới 15 giây | `N` quá nhỏ cho tốc độ broker | Tăng `N` (ví dụ 4000000) trong `run.sh` |
| `bang-t1.py` không in dòng cho một nhãn | Dòng cuối `.prod` khác mẫu regex | Mở file `.prod` tương ứng, so với mẫu ở Bước 4, sửa regex |
| Container công cụ treo | Script bị ngắt giữa chừng | `docker ps -q --filter label=perf-tool=1 \| xargs -r docker stop` |
| Đĩa gần đầy | Topic `perf-*` còn sót | Xóa bằng lệnh ở Bước 8 |

## Nhật ký thay đổi

- Dùng `--bootstrap-server` và `--command-property` cho producer (thay `--producer-props`, đã deprecated ở 4.4).
- Dùng `--num-records` cho consumer (thay `--messages`, đã deprecated).
- Tên container broker là `shop-vm-kafka-1`; biến chung chuyển vào `env.sh`.
- Container công cụ có nhãn `perf-tool=1` để dừng đúng container, không dừng nhầm broker.
- Đã xác nhận (18/11/2026): cột consumer của bản 4.4 khớp script phân tích (cột 4 `MB.sec`, cột 6 `nMsg.sec`; số liệu hợp lý).
- 18/11/2026: thêm Phụ lục A (kiểm nguyên nhân p99 bằng A/B) sau khi `vm-check` cho thấy iowait đi cùng p99.
- 18/11/2026: ghi kết quả A/B (Phụ lục A) và thêm A6 (tìm điểm gãy ở 200 và 300 nghìn msg/s) và A7 (bộ đếm đĩa Windows), cả hai tùy chọn.

---

## Phụ lục A. Kiểm nguyên nhân p99 (iowait, thứ tự lượt, bộ lấy mẫu)

Bối cảnh: `vm-check.txt` (phiên 2) cho thấy iowait lớn nhất đi cùng p99 (Spearman +0,94, n = 15), `st` luôn 0, và vòng `r1` tệ hơn các vòng sau (cả p99, iowait lẫn CPU toàn VM). Phụ lục này kiểm ba giả thuyết: (1) bộ lấy mẫu `docker stats` làm tăng p99; (2) dữ liệu chưa ghi xuống đĩa (dirty page) tồn lại từ lượt trước; (3) thứ tự chạy.

### A0. Kiểm thời gian thực của các lượt đã chạy (không cần chạy tải) [VM]

```bash
cd "$(cat ~/measure/kafka-t1/LAST_EXTRA)"
for f in rate100000-r1 rate300000-r1 rate300000-r3; do
  echo "== $f"
  echo "stats : $(head -1 $f.stats | cut -d' ' -f1) -> $(tail -1 $f.stats | cut -d' ' -f1), $(wc -l < $f.stats) dòng"
  echo "vmstat: $(wc -l < $f.vmstat) dòng"
  echo "prod  : $(grep -c 'records sent' $f.prod) dòng báo cáo (mỗi 5 giây một dòng, dòng cuối là tổng)"
done
```

Đọc kết quả: thời gian tạo tải thực khoảng 5 giây nhân (số dòng `prod` trừ 1). Dự kiến 3 000 000 record ở 300 nghìn msg/s mất khoảng 10 giây, ở 100 nghìn msg/s khoảng 30 giây. Nếu khoảng thời gian của `stats` và `vmstat` dài hơn nhiều so với số này thì phần dư là thời gian khởi động container công cụ (cần đo riêng, xem A1).

**Kết quả A0 (18/11/2026):** khớp. `rate100000-r1`: 7 dòng báo cáo (30 giây), `stats` 09:13:22 đến 09:13:52, 37 dòng `vmstat`; `rate300000-r1`: 3 dòng báo cáo (khoảng 10 giây), 15 dòng `vmstat`; `rate300000-r3`: 3 dòng báo cáo, 14 dòng `vmstat`. Không có thời gian dư bất thường.

### A1. Đo thời gian khởi động container công cụ và thông số writeback [VM]

```bash
source ~/measure/kafka-t1/env.sh
time tool kafka-topics.sh --version                     # thời gian khởi động một container công cụ
sysctl vm.dirty_background_ratio vm.dirty_ratio vm.dirty_expire_centisecs vm.dirty_writeback_centisecs
grep -E '^(Dirty|Writeback):' /proc/meminfo             # trạng thái hiện tại
free -m
```

**Kết quả A1 (18/11/2026):** khởi động một container công cụ mất 1,7 giây; `vm.dirty_background_ratio=10`, `vm.dirty_ratio=20`, `vm.dirty_expire_centisecs=3000`, `vm.dirty_writeback_centisecs=500`; lúc rảnh `Dirty` 280 kB, `Writeback` 0; `free -m`: `free` 808 MB, `buff/cache` 1701 MB, `available` 2283 MB, swap không dùng. Ngưỡng nền ước tính khoảng 230 MB và ngưỡng cứng khoảng 460 MB; ở 100 nghìn msg/s (khoảng 30 MB/s ghi) ngưỡng nền đạt sau khoảng 7 giây, ở 300 nghìn msg/s sau 2 đến 3 giây (ước tính).

### A2. Chuẩn bị (như D0) [VM]

```bash
source ~/measure/kafka-t1/env.sh
df -h /                                  # Avail phải >= 3 GB
free -m
sudo tailscale funnel reset
$DC stop web backend-1 backend-2 postgres redis
$DC ps                                   # chỉ kafka còn chạy và phải healthy
tool kafka-topics.sh --bootstrap-server $BS --list     # không còn topic perf-* sót lại
```

### A3. Tạo script A/B [VM]

Bốn điều kiện, mỗi điều kiện ba vòng, **xen kẽ** trong từng vòng để thứ tự không trùng với điều kiện:

| Nhãn | Bộ lấy mẫu `docker stats` | `sync` và nghỉ 10 giây trước lượt |
|---|---|---|
| A | tắt | không |
| B | tắt | có |
| C | bật | không |
| D | bật | có |

`vmstat` và bộ đọc `/proc/meminfo` (rất nhẹ) luôn bật ở cả bốn điều kiện.

```bash
cat > ~/measure/kafka-t1/run-ab.sh <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
source "$HOME/measure/kafka-t1/env.sh"
OUT="$HOME/measure/kafka-t1/ab-$(date +%m%d-%H%M)"; mkdir -p "$OUT"
echo "$OUT" > "$HOME/measure/kafka-t1/LAST_AB"

# ---- Tham số chỉnh được ----
RATE="${RATE:-100000}"; REPS="${REPS:-3}"
B=16384; N=3000000; WARM=428571     # khớp phiên 2: 3.000.000 record, bỏ 428.571 record khởi động
# ----------------------------

dirty() {   # mỗi giây: Dirty và Writeback (kB) từ /proc/meminfo
  while true; do
    echo "$(date +%T) $(awk '/^Dirty:|^Writeback:/{printf "%s%s ",$1,$2}' /proc/meminfo)"
    sleep 1
  done
}
heavy() {   # giống bộ lấy mẫu của run-extra.sh: docker stats cho broker và client
  local cid; cid=$($DC ps -q kafka)
  while true; do
    echo "$(date +%T) $(docker stats --no-stream --format '{{.CPUPerc}} {{.MemUsage}}' "$cid")"
    ids=$(docker ps -q --filter label=perf-tool=1)
    [ -n "$ids" ] && docker stats --no-stream --format '{{.CPUPerc}}' $ids >/dev/null
    sleep 1
  done
}

run() {     # run <nhãn> <samplers 0/1> <sync 0/1>
  local label=$1 samp=$2 dosync=$3 topic="perf-$1" p3=""
  tool kafka-topics.sh --bootstrap-server $BS --create --topic "$topic" --partitions 3 --replication-factor 1 >/dev/null
  if [ "$dosync" = 1 ]; then sync; sleep 10; fi
  dirty > "$OUT/$label.dirty" & local p1=$!
  vmstat 1 > "$OUT/$label.vmstat" & local p2=$!
  if [ "$samp" = 1 ]; then heavy > "$OUT/$label.stats" & p3=$!; fi
  local t0; t0=$(date +%s)
  tool kafka-producer-perf-test.sh --bootstrap-server $BS --topic "$topic" \
    --num-records $N --warmup-records $WARM --record-size 260 --throughput "$RATE" \
    --command-property acks=all enable.idempotence=true linger.ms=0 batch.size=$B \
    > "$OUT/$label.prod"
  local t1; t1=$(date +%s)
  kill $p1 $p2 $p3 2>/dev/null || true
  tool kafka-topics.sh --bootstrap-server $BS --delete --topic "$topic" >/dev/null
  printf '%s | wall=%ss | %s\n' "$label" "$((t1-t0))" "$(tail -1 "$OUT/$label.prod")" | tee -a "$OUT/summary.txt"
}

for r in $(seq 1 $REPS); do
  run "A-nosamp-nosync-r$r" 0 0
  run "B-nosamp-sync-r$r"   0 1
  run "C-samp-nosync-r$r"   1 0
  run "D-samp-sync-r$r"     1 1
done
echo XONG >> "$OUT/summary.txt"
EOF
chmod +x ~/measure/kafka-t1/run-ab.sh
```

`wall` là thời gian thực của lệnh producer (gồm khởi động container); so với thời gian tạo tải dự kiến (khoảng 30 giây ở 100 nghìn msg/s) để biết phần khởi động.

### A4. Chạy [VM]

```bash
cd ~/measure/kafka-t1
# thử nhanh một vòng trước: REPS=1 ./run-ab.sh   (khoảng 5 phút), rồi xóa thư mục ab-* vừa tạo
nohup ./run-ab.sh > run-ab.log 2>&1 &
tail -f run-ab.log
```

Dự kiến khoảng 20 đến 25 phút (12 lượt). Theo dõi và dừng khẩn cấp như Bước 6 (ngưỡng `available` < 300 MB; dừng bằng `pkill -f run-ab.sh` rồi dừng container theo nhãn `perf-tool=1`).

### A5. Phân tích [VM]

```bash
source ~/measure/kafka-t1/env.sh
cd "$(cat ~/measure/kafka-t1/LAST_AB)"
cat summary.txt
python3 - <<'PY' | tee ab-bang.txt
import glob, re
print(f"{'lượt':26} {'wall':>5} {'p99':>6} {'max':>6} {'Dirty max MB':>13} {'WB max MB':>10} {'wa max':>7}")
for f in sorted(glob.glob('*.prod')):
    l = f[:-5]
    last = [x for x in open(f) if 'records sent' in x][-1]
    p99 = re.search(r'(\d+) ms 99th', last).group(1)
    mx = re.search(r'([\d.]+) ms max latency', last).group(1)
    wall = [x for x in open('summary.txt') if x.startswith(l + ' ')][0].split('wall=')[1].split('s')[0]
    d = wb = 0
    for x in open(l + '.dirty'):
        m = re.search(r'Dirty:(\d+) Writeback:(\d+)', x)
        if m: d = max(d, int(m.group(1))); wb = max(wb, int(m.group(2)))
    hdr = None; wa = 0
    for x in open(l + '.vmstat'):
        fl = x.split()
        if 'wa' in fl and 'us' in fl: hdr = fl; continue
        if hdr and len(fl) == len(hdr) and all(v.lstrip('-').isdigit() for v in fl):
            wa = max(wa, int(dict(zip(hdr, fl))['wa']))
    print(f"{l:26} {wall:>5} {p99:>6} {mx:>6} {d/1024:>13.0f} {wb/1024:>10.0f} {wa:>7}")
PY
```

Cách đọc (so sánh các điều kiện cùng vòng, rồi so bốn điều kiện với nhau):

| Quan sát | Gợi ý |
|---|---|
| B và D (có `sync`) thấp hơn hẳn A và C về p99, kèm `Dirty max` thấp hơn | Dữ liệu chưa ghi xuống đĩa từ lượt trước làm lượt sau bị treo (giả thuyết 2) |
| C và D (bộ lấy mẫu bật) cao hơn hẳn A và B | Bộ lấy mẫu `docker stats` làm tăng p99 (giả thuyết 1) |
| Cả bốn đều cao và `Dirty max` tăng mạnh trong lượt | Writeback ngay trong lượt (ngưỡng dirty của kernel) là nguyên nhân; xem `sysctl` ở A1 |
| p99 vẫn thấp thất thường dù `Dirty` và `wa` thấp | Nguyên nhân khác (ví dụ GC của JVM, tranh CPU); cần thêm số đo |
| p99 ở A và B khoảng vài chục mili giây như phiên 1 | Phiên 2 bị ảnh hưởng bởi cách đo, không phải giới hạn của broker |

Sau khi có kết quả, khôi phục hệ thống như D7 (`$DC up -d`, kiểm `OOMKilled` và `RestartCount`, `git status`) và sao lưu thư mục `ab-*` về máy chính như D8.

### Kết quả A/B (18/11/2026, `ab-1118-1829`, 12 lượt ở 100 000 msg/s)

| Lượt | p99 (ms) | max (ms) | `wa` lớn nhất (%) | `Dirty` lớn nhất (MB) |
|---|---|---|---|---|
| A (lấy mẫu tắt, không `sync`) vòng 1, 2, 3 | 5, 3, 3 | 19, 15, 15 | 5, 0, 1 | 100, 89, 97 |
| B (tắt, có `sync`) vòng 1, 2, 3 | **1824**, 3, 3 | **2045**, 10, 14 | **23**, 0, 0 | 101, 76, 103 |
| C (bật, không `sync`) vòng 1, 2, 3 | 3, 3, 5 | 13, 17, **1354** | 0, 0, **22** | 101, 102, 98 |
| D (bật, có `sync`) vòng 1, 2, 3 | 3, 4, 3 | 11, 15, 18 | 0, 0, 0 | 99, 113, 82 |

Đọc theo bảng "Cách đọc" ở A5:

- Bộ lấy mẫu (C, D so với A, B): không khác nhau, mỗi nhóm có một lượt bị treo. Giả thuyết 1 không được ủng hộ.
- `sync` (B, D so với A, C): không giúp; lượt bị treo B vòng 1 chạy ngay sau `sync`. `Dirty` chỉ 76 đến 113 MB, thấp hơn ngưỡng nền ước tính 230 MB, kể cả ở hai lượt bị treo. Giả thuyết 2 không được ủng hộ.
- Thứ tự: lượt đầu tiên (A vòng 1) p99 5 ms, không tái hiện hiệu ứng vòng `r1` của phiên 2.
- Hai lượt bị treo là hai lượt duy nhất có `wa` lớn nhất từ 22%, nhưng `Dirty` không cao. Kết quả không khớp dòng nào của bảng "Cách đọc": nguyên nhân nằm ngoài các biến đã thử (bộ lấy mẫu, `sync`, thứ tự, lượng dữ liệu chưa ghi); nghi I/O phía ngoài tiến trình đo, kiểm bằng A7.
- 10 trên 12 lượt có p99 3 đến 5 ms, max 10 đến 19 ms, đạt 99,9% mục tiêu: ở 100 nghìn msg/s, khi không có cú treo, độ trễ thấp.

### A6. (Tùy chọn) Tìm điểm gãy ở 200 và 300 nghìn msg/s khi VM không bị treo [VM]

Phiên 2 là dữ liệu duy nhất ở 125 đến 300 nghìn msg/s và bị cú treo chi phối, nên chưa tách được ảnh hưởng của tải. Chạy lại bằng đúng `run-ab.sh` (mỗi lượt vẫn ghi `Dirty`, `vmstat`, `wall`). Nếu đã khôi phục hệ thống sau A/B thì làm lại A2 trước.

```bash
source ~/measure/kafka-t1/env.sh
$DC ps                                   # chỉ kafka còn chạy; nếu không thì làm lại A2
df -h /                                  # Avail >= 3 GB
cd ~/measure/kafka-t1
nohup bash -c 'RATE=200000 REPS=3 ./run-ab.sh; RATE=300000 REPS=3 ./run-ab.sh' > run-ab2.log 2>&1 &
tail -f run-ab2.log
```

Mỗi lần gọi tạo một thư mục `ab-<mmdd-hhmm>` riêng (khoảng 15 phút cho cả hai). Phân tích bằng script A5 ở từng thư mục. Lưu script thành tệp để dùng lại:

```bash
cat > ~/measure/kafka-t1/ab-bang.py <<'PY'
import glob, re
print(f"{'lượt':26} {'wall':>5} {'p99':>6} {'p99.9':>6} {'max':>7} {'rec/s':>7} {'Dirty max MB':>13} {'WB max MB':>10} {'wa max':>7}")
for f in sorted(glob.glob('*.prod')):
    l = f[:-5]
    last = [x for x in open(f) if 'records sent' in x][-1]
    p99 = re.search(r'(\d+) ms 99th', last).group(1)
    p999 = re.search(r'(\d+) ms 99.9th', last).group(1)
    mx = re.search(r'([\d.]+) ms max latency', last).group(1)
    rps = float(re.search(r'([\d.]+) records/sec', last).group(1))
    wall = [x for x in open('summary.txt') if x.startswith(l + ' ')][0].split('wall=')[1].split('s')[0]
    d = wb = 0
    for x in open(l + '.dirty'):
        m = re.search(r'Dirty:(\d+) Writeback:(\d+)', x)
        if m: d = max(d, int(m.group(1))); wb = max(wb, int(m.group(2)))
    hdr = None; wa = 0
    for x in open(l + '.vmstat'):
        fl = x.split()
        if 'wa' in fl and 'us' in fl: hdr = fl; continue
        if hdr and len(fl) == len(hdr) and all(v.lstrip('-').isdigit() for v in fl):
            wa = max(wa, int(dict(zip(hdr, fl))['wa']))
    print(f"{l:26} {wall:>5} {p99:>6} {p999:>6} {mx:>7} {rps:>7.0f} {d/1024:>13.0f} {wb/1024:>10.0f} {wa:>7}")
PY
for d in $(ls -d ~/measure/kafka-t1/ab-* | tail -2); do echo "== $d"; (cd $d && python3 ~/measure/kafka-t1/ab-bang.py | tee ab-bang.txt); done
```

Cột `rec/s` là tốc độ đạt được; chia cho mục tiêu (200 000 hoặc 300 000) để biết tỷ lệ đạt. Tiêu chí điểm gãy như L6 mục 6 (đạt dưới 97% mục tiêu, p99 trên 50 ms, hoặc có lỗi), kèm max và p99.9 vì p99 có thể bỏ sót cú treo (mục 7.5 của L6).

### A7. (Tùy chọn) Bộ đếm đĩa của Windows song song với lượt đo [Windows và VM]

Mục đích: xem cú treo có trùng với hoạt động đĩa ở máy chủ không. Chạy A6 (hoặc `run-ab.sh`) trong lúc ghi.

```powershell
# [Windows] mở một cửa sổ PowerShell riêng, chạy trước khi bắt đầu lượt đo trên VM; dừng bằng Ctrl+C khi xong
New-Item -ItemType Directory -Force D:\code\shop\measure\host | Out-Null
typeperf "\PhysicalDisk(_Total)\% Disk Time" "\PhysicalDisk(_Total)\Avg. Disk sec/Write" "\PhysicalDisk(_Total)\Disk Write Bytes/sec" "\PhysicalDisk(_Total)\Current Disk Queue Length" -si 1 -y -o "D:\code\shop\measure\host\disk-$(Get-Date -Format MMdd-HHmm).csv"
```

Sau khi xong, tìm giây có iowait cao trong lượt bị treo (đồng hồ VM và Windows cần cùng múi giờ; sai lệch vài giây là bình thường):

```bash
# [VM] giờ của từng giây (từ .dirty) ghép với wa (từ .vmstat); thay <lượt> bằng nhãn lượt bị treo
cd ~/measure/kafka-t1/ab-<mmdd-hhmm>
paste -d' ' <(cut -d' ' -f1 <lượt>.dirty) <(awk 'NR==2{for(i=1;i<=NF;i++) if($i=="wa") c=i} NR>2{print $c}' <lượt>.vmstat) | awk '$2>=10'
```

So giờ in ra với cột thời gian của tệp CSV Windows: nếu cùng lúc `Avg. Disk sec/Write` và `Current Disk Queue Length` tăng vọt thì cú treo đến từ đĩa phía máy chủ; nếu Windows yên mà VM vẫn có `wa` cao thì nghi đĩa ảo của VMware hoặc hàng đợi ghi trong VM. Mẫu thời gian của `vmstat` và `.dirty` chỉ khớp xấp xỉ (lệch khoảng 1 giây).
