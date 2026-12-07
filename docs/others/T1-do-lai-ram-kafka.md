# Đo lại T1 (Kafka thuần, kịch bản `base`) cho 5 cấu hình: `2G-1B`, `4G-2B`, `6G-1B`, `6G-2B`, `6G-3B`

Lưu file này ở `measure\ram-kafka\` trên máy chính. Số thô của từng cấu hình nằm ở `~/measure/ram-kafka/<cấu hình>_T1-redo/` trên VM (không ghi đè thư mục T1 cũ). Nơi chạy: **[Windows]** là PowerShell trên máy chính, **[VM]** là SSH vào `shop-vm`.

Mỗi cấu hình là một lệnh `./t1.sh <cấu hình>`: script tự dựng cluster, tắt thành phần khác, đo, tổng hợp bảng và kiểm sau đo. Lệnh dùng `kafka-cluster.sh` và các file compose có sẵn trong repo (commit `cb4d673`), không sửa gì trong repo.

## Phương pháp

| | Nội dung |
|---|---|
| Giữ nguyên bản ngày 2 | `N=2000000`, 260 B, 3 partition, `acks=all`, idempotent, `linger.ms=0`, `batch.size=16384`; `warmup` 500.000 bản ghi rồi `base` x3; consumer chạy sau producer; công cụ chạy trong container tạm `-m 512m`, heap 256M; heap broker 512M, `mem_limit` 1g; xóa volume Kafka trước mỗi cấu hình |
| Đổi theo cấu hình | RF của topic `perf-*` bằng số broker; `min.insync.replicas` là 1, 1, 2 cho 1, 2, 3 broker; bootstrap là danh sách broker |
| Thêm, chỉ ghi, không đổi tải | `vmstat 1`, `Dirty`/`available` mỗi giây, CPU của mọi broker (bản cũ chỉ có broker 1); chờ 30 giây sau khi dựng cluster (biến `SETTLE`) |

Script tự từ chối chạy khi: thư mục kết quả đã tồn tại; `total` RAM không khớp mức RAM của tên cấu hình; `available` dưới 300 MB; đĩa trống dưới 1 GB; `kafka-cluster.sh` không báo `ĐẠT`; số container đang chạy khác số broker.

Dừng đo ngay nếu `available` dưới 300 MB hoặc `dmesg | grep -i oom` có dòng mới. Cách theo dõi ở Bước 3.

## Thứ tự

Chia theo mức RAM VM để chỉ đổi RAM ba lần. Bắt đầu từ mức RAM VM đang đặt.

| Phiên | Cấu hình | Thứ tự |
|---|---|---|
| 2 GB | `2G-1B` | |
| 4 GB | `4G-2B` | |
| 6 GB | `6G-1B`, `6G-2B`, `6G-3B` | 1 → 2 → 3 broker |

## Bước 0. Chuẩn bị máy chính, đầu mỗi phiên [Windows]

Đóng Brave, VS Code, DBeaver.

```powershell
wsl --shutdown
# Ghi RAM trống Windows (KB). Phiên 6 GB cần khoảng 3 GB trống trở lên
Get-CimInstance Win32_OperatingSystem | Select-Object FreePhysicalMemory, TotalVisibleMemorySize
ssh shop-vm@192.168.99.144
```

## Bước 1. Tạo hai file, làm một lần [VM]

```bash
mkdir -p ~/measure/ram-kafka/t1-redo && cd ~/measure/ram-kafka/t1-redo

cat > t1.sh <<'SH'
#!/usr/bin/env bash
# Đo lại T1 (Kafka thuần, kịch bản base) cho MỘT cấu hình.
#   ./t1.sh 2G-1B|4G-2B|6G-1B|6G-2B|6G-3B   dựng cluster, đo, tổng hợp, kiểm sau đo
#   ./t1.sh restore                         trả hệ thống về 1 broker, bật lại backend và web
# Phương pháp giữ nguyên run.sh ngày 2: N=2000000, batch.size=16384, 260 B, 3 partition,
# acks=all, idempotent, linger.ms=0, warmup 500000 rồi base x3. Khác bản gốc: RF = số broker,
# min.insync.replicas = 1/1/2, và lấy thêm vmstat, Dirty, CPU của mọi broker.
set -euo pipefail

REPO="$HOME/shop"; ROOT="$HOME/measure/ram-kafka"; HERE="$ROOT/t1-redo"
IMG=apache/kafka:4.4.0; NET=shop-vm_default
N=2000000; B=16384; WARM=500000; REPS=3
SETTLE="${SETTLE:-30}"      # giây chờ broker yên sau khi dựng cluster

DC() { (cd "$REPO" && docker compose -f docker-compose.vm.yml -f docker-compose.measure.yml -f docker-compose.kafka-cluster.yml "$@"); }
tool() { docker run --rm --label perf-tool=1 --network "$NET" -m 512m \
  -e KAFKA_HEAP_OPTS="-Xmx256M -Xms256M" "$IMG" /opt/kafka/bin/"$@"; }

MODE="${1:?cấu hình (vd 6G-2B) hoặc restore}"

if [ "$MODE" = restore ]; then
  unset COMPOSE_PROFILES
  (cd "$REPO" && scripts/kafka-cluster.sh 1)
  DC up -d web
  DC ps; free -m; git -C "$REPO" status --short
  exit 0
fi

[[ "$MODE" =~ ^([0-9]+)G-([123])B$ ]] || { echo "Cấu hình không hợp lệ: $MODE" >&2; exit 2; }
RAM_G=${BASH_REMATCH[1]}; NB=${BASH_REMATCH[2]}
case "$NB" in
  1) BS=kafka:29092;                                SVCS="kafka";                   PROF="";             ISR=1 ;;
  2) BS=kafka:29092,kafka-2:29092;                  SVCS="kafka kafka-2";           PROF="kafka2";       ISR=1 ;;
  3) BS=kafka:29092,kafka-2:29092,kafka-3:29092;    SVCS="kafka kafka-2 kafka-3";   PROF="kafka2,kafka3"; ISR=2 ;;
esac
export COMPOSE_PROFILES="$PROF"

OUT="$ROOT/${MODE}_T1-redo"
[ ! -e "$OUT" ] || { echo "Đã có $OUT. Đổi tên thư mục cũ rồi chạy lại (không ghi đè)." >&2; exit 1; }

# ---- Điều kiện đầu ----
TOTAL=$(free -m | awk '/^Mem/{print $2}'); AVAIL=$(free -m | awk '/^Mem/{print $7}')
DISK=$(df -m --output=avail / | tail -1 | tr -d ' ')
echo "RAM VM total=${TOTAL} MB (cần ~${RAM_G}G), available=${AVAIL} MB, đĩa trống=${DISK} MB"
[ "$TOTAL" -ge $((RAM_G*1024*6/10)) ] && [ "$TOTAL" -le $((RAM_G*1024)) ] \
  || { echo "total=${TOTAL} MB không khớp ${RAM_G}G: VM chưa đổi RAM?" >&2; exit 1; }
[ "$AVAIL" -ge 300 ]  || { echo "available < 300 MB" >&2; exit 1; }
[ "$DISK"  -ge 1024 ] || { echo "Đĩa trống < 1 GB" >&2; exit 1; }
mkdir -p "$OUT"

# ---- Dựng cluster, tắt thành phần khác ----
(cd "$REPO" && SKIP_BACKEND=1 scripts/kafka-cluster.sh "$NB") | tee "$OUT/cluster.txt"
grep -q '^ĐẠT: RF=' "$OUT/cluster.txt" || { echo "Cluster KHÔNG ĐẠT" >&2; exit 1; }
sudo tailscale funnel reset 2>/dev/null || true
DC stop web backend-1 backend-2 postgres redis >/dev/null
RUNNING=$(docker ps -q | wc -l)
[ "$RUNNING" = "$NB" ] || { echo "Đang chạy $RUNNING container, cần đúng $NB broker:" >&2; docker ps --format '{{.Names}}' >&2; exit 1; }
IDS=""; for s in $SVCS; do IDS="$IDS $(DC ps -q "$s")"; done
sleep "$SETTLE"
OOM0=$(sudo dmesg | grep -ci oom || true)

{
  echo "cfg=$MODE NB=$NB ISR=$ISR RAM_G=$RAM_G N=$N B=$B WARM=$WARM REPS=$REPS"
  date; echo "--- nproc"; nproc
  echo "--- free -m"; free -m
  echo "--- df"; df -h /var/lib/docker || true
  echo "--- swap"; swapon --show || true
  echo "--- sysctl"; sysctl vm.dirty_background_ratio vm.dirty_ratio vm.dirty_expire_centisecs vm.dirty_writeback_centisecs
  echo "--- docker stats"; docker stats --no-stream $IDS
} | tee "$OUT/env.txt"

# ---- Bộ lấy mẫu (mỗi giây) ----
sample_docker() {
  while true; do
    ts=$(date +%T)
    docker stats --no-stream --format '{{.Name}} {{.CPUPerc}} {{.MemUsage}}' "$@" | sed "s/^/$ts /"
    sleep 1
  done
}
sample_sys() {   # MB: MemAvailable, Dirty, Writeback
  while true; do
    echo "$(date +%T) $(awk '/^MemAvailable:/{a=$2} /^Dirty:/{d=$2} /^Writeback:/{w=$2} END{printf "avail=%d dirty=%d wb=%d", a/1024, d/1024, w/1024}' /proc/meminfo)"
    sleep 1
  done
}

scenario() {   # scenario <nhãn> <số record>
  local label=$1 n=$2 topic="perf-$1"
  tool kafka-topics.sh --bootstrap-server "$BS" --create --topic "$topic" --partitions 3 \
    --replication-factor "$NB" --config min.insync.replicas="$ISR" >/dev/null
  sample_sys > "$OUT/$label.sys" & local p1=$!
  sample_docker $IDS > "$OUT/$label.stats" & local p2=$!
  vmstat 1 > "$OUT/$label.vmstat" & local p3=$!
  tool kafka-producer-perf-test.sh --bootstrap-server "$BS" --topic "$topic" \
    --num-records "$n" --record-size 260 --throughput -1 \
    --command-property acks=all enable.idempotence=true linger.ms=0 batch.size=$B \
    > "$OUT/$label.prod"
  kill $p1 $p2 $p3 2>/dev/null || true; wait $p1 $p2 $p3 2>/dev/null || true
  tool kafka-consumer-perf-test.sh --bootstrap-server "$BS" --topic "$topic" \
    --num-records "$n" --group "g-$label" --timeout 30000 > "$OUT/$label.cons" || true
  tool kafka-topics.sh --bootstrap-server "$BS" --delete --topic "$topic" >/dev/null
  printf '%s | %s\n' "$label" "$(tail -1 "$OUT/$label.prod")" | tee -a "$OUT/summary.txt"
}

scenario warmup "$WARM"
for r in $(seq 1 "$REPS"); do scenario "base-r$r" "$N"; done
echo XONG >> "$OUT/summary.txt"

# ---- Tổng hợp và kiểm sau đo ----
python3 "$HERE/t1_table.py" "$OUT" | tee "$OUT/bang-t1.txt"
{
  echo "--- free -m"; free -m
  echo "--- dmesg oom: trước=$OOM0, sau=$(sudo dmesg | grep -ci oom || true)"
  echo "--- OOMKilled / RestartCount"
  for id in $IDS; do docker inspect -f '{{.Name}} {{.State.OOMKilled}} {{.RestartCount}}' "$id"; done
  echo "--- topic còn sót (chỉ được có 4 topic của app)"
  tool kafka-topics.sh --bootstrap-server "$BS" --list
} | tee "$OUT/post-check.txt"
echo "Xong $MODE. Thư mục: $OUT"
echo "web/postgres/redis đang tắt. Hết phiên RAM này thì chạy: $HERE/t1.sh restore"
SH
chmod +x t1.sh

cat > t1_table.py <<'PY'
import glob, os, re, statistics as st, sys

PROD = re.compile(r'([\d.]+) records/sec \(([\d.]+) MB/sec\), [\d.]+ ms avg latency, ([\d.]+) ms max latency, (\d+) ms 50th, (\d+) ms 95th, (\d+) ms 99th')

def prod(path):
    last = [l for l in open(path) if 'records sent' in l][-1]
    rps, mbs, mx, p50, p95, p99 = map(float, PROD.search(last).groups())
    return [rps, mbs, p50, p95, p99, mx]

def cpu_max(path):   # tổng CPU% của mọi broker tại cùng một giây, lấy giá trị lớn nhất
    s = {}
    for l in open(path):
        p = l.split()
        if len(p) >= 3 and p[2].endswith('%'):
            s[p[0]] = s.get(p[0], 0) + float(p[2][:-1])
    return max(s.values(), default=0)

def sys_stats(path):   # available nhỏ nhất, Dirty lớn nhất (MB)
    a, d = [], []
    for l in open(path):
        m = re.search(r'avail=(\d+) dirty=(\d+)', l)
        if m: a.append(int(m[1])); d.append(int(m[2]))
    return min(a, default=0), max(d, default=0)

def wa_max(path):
    hdr, wa = None, 0
    for l in open(path):
        f = l.split()
        if 'wa' in f and 'us' in f: hdr = f; continue
        if hdr and len(f) == len(hdr) and all(v.lstrip('-').isdigit() for v in f):
            wa = max(wa, int(f[hdr.index('wa')]))
    return wa

HDR = f"{'cấu hình':9} {'lượt':>6} {'msg/s':>8} {'MB/s':>6} {'MB/s×RF':>8} {'p50':>5} {'p95':>5} {'p99':>5} {'max':>6} {'CPU%':>5} {'avail':>6} {'wa%':>4} {'Dirty':>6}"
def line(cfg, tag, nb, r):
    rps, mbs, p50, p95, p99, mx, cpu, av, dirty, wa = r
    return f"{cfg:9} {tag:>6} {rps:>8.0f} {mbs:>6.1f} {mbs*nb:>8.1f} {p50:>5.0f} {p95:>5.0f} {p99:>5.0f} {mx:>6.0f} {cpu:>5.0f} {av:>6.0f} {wa:>4} {dirty:>6}"

print(HDR)
for d in sys.argv[1:]:
    cfg = os.path.basename(d.rstrip('/')).split('_')[0]
    nb = int(cfg[-2])
    rows = []
    for f in sorted(glob.glob(d + '/base-r*.prod')):
        b = f[:-5]
        r = prod(f) + [cpu_max(b + '.stats')] + list(sys_stats(b + '.sys')) + [wa_max(b + '.vmstat')]
        rows.append(r)
        print(line(cfg, os.path.basename(b)[5:], nb, r))
    if not rows:
        print(f"{cfg:9} không có dòng base-r*.prod trong {d}"); continue
    med = [st.median(c) for c in zip(*rows)]
    med[6] = max(r[6] for r in rows); med[7] = min(r[7] for r in rows)   # CPU, avail: cực trị
    med[8] = max(r[8] for r in rows); med[9] = max(r[9] for r in rows)   # Dirty, wa: cực trị
    print(line(cfg, 'median', nb, med))
    print(f"{'':9} msg/s min-max: {min(r[0] for r in rows):.0f} - {max(r[0] for r in rows):.0f}\n")
PY
```

## Bước 2. Đổi RAM VM, khi sang phiên mới

Tắt hẳn VM (không suspend), đổi Memory, bật, chờ 3 phút, rồi:

```bash
free -m      # ghi total; script đối chiếu total với mức RAM trong tên cấu hình
```

## Bước 3. Chạy [VM]

Chạy trong `tmux` (vào lại bằng `tmux attach -t t1`).

```bash
tmux new -s t1
cd ~/measure/ram-kafka/t1-redo

# Phiên 2 GB
./t1.sh 2G-1B

# Phiên 4 GB
./t1.sh 4G-2B

# Phiên 6 GB
./t1.sh 6G-1B && ./t1.sh 6G-2B && ./t1.sh 6G-3B
```

Mỗi cấu hình tạm tính 3 đến 6 phút (chưa đo thực tế); 3 broker chậm hơn vì mỗi lượt kéo dài hơn.

Cửa sổ SSH thứ hai, kiểm định kỳ:

```bash
free -m | awk '/^Mem/{print "available MB:", $7}'                     # dừng nếu < 300
sudo dmesg | grep -i oom | tail -3                                    # không được có dòng mới
df -h /var/lib/docker
docker ps --filter label=perf-tool=1 --format '{{.ID}} {{.Status}}'   # tối đa 1 container công cụ
```

Dừng khẩn cấp (chỉ dừng container công cụ, không đụng broker):

```bash
pkill -f t1.sh
docker ps -q --filter label=perf-tool=1 | xargs -r docker stop
```

## Bước 4. Khôi phục, cuối mỗi phiên RAM [VM]

Sau cấu hình cuối của phiên (6 GB: sau `6G-3B`). Lệnh dựng lại 1 broker, bật backend, postgres, redis và web.

```bash
~/measure/ram-kafka/t1-redo/t1.sh restore
docker ps --format '{{.Names}} {{.Status}}'          # tất cả healthy (backend cần 30-60 giây)
for s in $(docker ps -q); do docker inspect -f '{{.Name}} {{.State.OOMKilled}} {{.RestartCount}}' $s; done
```

## Bước 5. Bảng tổng hợp [VM]

Mỗi cấu hình đã có `bang-t1.txt` trong thư mục của nó. Bảng chung cho mọi cấu hình đã đo:

```bash
cd ~/measure/ram-kafka/t1-redo
python3 t1_table.py ~/measure/ram-kafka/*_T1-redo | tee ~/measure/ram-kafka/bang-t1-redo.txt
```

Cột: `msg/s`, `MB/s` (producer); `MB/s×RF` là tổng khối lượng ghi vào VM; `p50`, `p95`, `p99`, `max` (ms); `CPU%` là tổng CPU các broker ở giây cao nhất (trần của VM là 400); `avail` là `available` thấp nhất (MB); `wa%` là iowait lớn nhất; `Dirty` là dữ liệu chưa ghi xuống đĩa lớn nhất (MB). Dòng `median` lấy trung vị của 3 lượt, riêng `CPU%`, `wa%`, `Dirty` lấy giá trị lớn nhất và `avail` lấy nhỏ nhất. Dòng dưới là dải min-max của `msg/s`.

Cách đọc:

- Chỉ kết luận khác biệt khi dải min-max của hai cấu hình không chồng nhau.
- `CPU%` còn xa 400 trong khi `msg/s` thấp: nút thắt không phải CPU, xem `wa%` và `Dirty` của đúng lượt đó.
- Lượt `r1` thấp hơn `r2`, `r3`: ghi nhận, không loại. Số đo cũ có hiện tượng này ở cả 5 cấu hình.
- `post-check.txt` của mỗi cấu hình: `OOMKilled` phải `false`, `RestartCount` 0, dmesg không có dòng oom mới, chỉ còn 4 topic của app.

## Bước 6. Sao lưu về máy chính [Windows]

```powershell
New-Item -ItemType Directory -Force D:\code\shop\measure\ram-kafka | Out-Null
scp -r shop-vm@192.168.99.144:~/measure/ram-kafka/*_T1-redo D:\code\shop\measure\ram-kafka\
scp shop-vm@192.168.99.144:~/measure/ram-kafka/bang-t1-redo.txt D:\code\shop\measure\ram-kafka\
Get-CimInstance Win32_OperatingSystem | Select-Object FreePhysicalMemory
```

## Gỡ sự cố nhanh

| Hiện tượng | Xử lý |
|---|---|
| `Đã có ...` | Thư mục cấu hình đó đã tồn tại (kể cả khi lượt trước dừng giữa chừng). Đổi tên: `mv <thư mục> <thư mục>-loai`, rồi chạy lại |
| `total=... không khớp ...G` | VM chưa đổi RAM hoặc chạy nhầm tên cấu hình. Làm lại Bước 2 |
| `Đang chạy N container, cần đúng M broker` | `docker ps` xem container thừa, `docker stop` tay, đổi tên thư mục vừa tạo, chạy lại |
| `Cluster KHÔNG ĐẠT` | Xem `cluster.txt` và `docker compose logs kafka kafka-2 kafka-3`. Không đo khi chưa sửa |
| `bang-t1.txt` lỗi `NoneType` | Dòng cuối của `base-r*.prod` khác mẫu. Mở file đó, so với dạng `N records sent, X records/sec (Y MB/sec), ...` |
| `sudo` hỏi mật khẩu giữa chừng | Chạy `sudo -v` trước khi chạy `t1.sh` |
| Container công cụ treo | `docker ps -q --filter label=perf-tool=1 \| xargs -r docker stop` |
| 2 GB: OOM hoặc swap nặng | Ghi lại làm kết quả: `env.txt`, `post-check.txt`, `*.sys`, `dmesg`. Không tinh chỉnh |
