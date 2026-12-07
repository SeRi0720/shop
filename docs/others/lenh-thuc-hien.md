# Lệnh thực hiện đo ngày 3-5 (file đi kèm `ke-hoach-test-tai-extra.md`)

Mục 10-12 và C.1-C.5 của kế hoạch, tách ra để dễ mở khi đang gõ lệnh. Kế hoạch (vì sao, đo gì, điều kiện, kết quả cần có) ở `ke-hoach-test-tai-extra.md` (mục 0-9). Các hàm ở C.2-C.3 **dán vào dòng lệnh, không lưu thành file script**; mọi đầu ra tự lưu bằng `tee`.

## 10. Quy ước chung và ngày 4

**[VM]** = SSH `shop-vm@<IP VM>`, `~/shop`, chạy trong `tmux`; **[MÁY CHÍNH]** = PowerShell, `D:\code\shop`. `L` = số thứ tự lượt, **không phải** số broker.

| Cấu hình | `CFG`   | `NB` và `N` (số broker) | `PROFILES`      | `min.insync.replicas` | T1    | Mốc     |
| -------- | ------- | ----------------------- | --------------- | --------------------- | ----- | ------- |
| `4G-2B`  | `4G-2B` | 2                       | `kafka2`        | 1                     | có    | bản gốc |
| `6G-1B`  | `6G-1B` | 1                       | rỗng            | 1                     | có    | bản gốc |
| `6G-2B`  | `6G-2B` | 2                       | `kafka2`        | 1                     | có    | `6G-1B` |
| `6G-3B`  | `6G-3B` | 3                       | `kafka2,kafka3` | 2                     | có    | `6G-1B` |
| `2G-1B`  | `2G-1B` | 1                       | rỗng            | 1                     | không | bản gốc |

`NB` dùng ở T1, `N` ở T2; hai biến cùng giá trị. `PROFILES` theo số broker, không theo số lượt; `N` và `PROFILES` không khớp thì cluster không "ĐẠT" và hàm tự dừng. Dòng cuối `kafka-cluster.sh` ("Nhớ: export COMPOSE_PROFILES=...") phải khớp bảng. SSH đứt thì `tmux attach -t ngay3`, export lại `CFG N NB PROFILES L LABEL` (`LABEL=${CFG}_T2_L${L}`) trước khi chạy tiếp, nếu không thống kê thiếu broker phụ.

**Phiên đo (cách làm ngày 3):** (1) [MC] đóng ứng dụng, `wsl --shutdown`, đo RAM trống `[int]((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory/1024)`; (2) [VM] `sudo shutdown -h now`, đặt Memory trong VMware, bật, chờ 3 phút; (3) [VM] `tmux new -s ngay3; mkdir -p ~/measure/ram-kafka`, kiểm điều kiện và ghi sổ:

```bash
cd ~/shop
{ echo "=== $(date -Is) VM <RAM> GB ==="; git log --oneline -1            # cb4d673
  grep -E '^(MODSEC_RULE_ENGINE|LOGIN_RATE|DATABASE_POOL_MAX|CACHE_ENABLED|KAFKA_CONSUMERS_ENABLED)=' .env
  free -m; df -h /; ls -l ~/measure/pg-clean.dump ~/measure/ram-kafka-t1/run.sh ~/measure/ram-kafka-t1/env.sh
  docker ps --format '{{.Names}}\t{{.Status}}'
} 2>&1 | tee -a ~/measure/ram-kafka/so-do.txt
```

(4) dán biến và hàm C.2; (5) mỗi cấu hình: `t1_run`, rồi T2 `L=1,2,3` (mục 3); các cấu hình cùng RAM không đổi RAM (`kafka-cluster.sh` dựng lại cluster, xóa volume Kafka); (6) copy (C.4), dọn cuối ngày.

**Ngày 4: 2 GB (`2G-1B`, chỉ T2).** Tắt VM, **chụp snapshot VMware** (khi đã tắt), đặt Memory = 2 GB, bật, chờ 3 phút, ghi `free -m`. Kiểm điều kiện như trên; container không lên được (OOM lúc khởi động) thì ghi làm kết quả, không tinh chỉnh. `export CFG=2G-1B N=1 PROFILES= L=1`, rồi `t2_prep`, `t2_monitor`, `T2-Run`, `t2_post`, `T2-Pull` cho `L=1,2,3`; không T1. `t2_post` đã in `dmesg` OOM và `ALERT` vào `post-check.txt`; ghi bậc k6 tự dừng từ bảng k6 và `e2e-summary.json`. Đo lại lượt nghi ngờ (tối đa một lần, nhãn `-redo`).

**Dọn cuối ngày [VM]** (chỉ sao lưu và kiểm tra):

```bash
unset COMPOSE_PROFILES L LABEL CFG N NB PROFILES
cd ~/shop
{ echo "=== CUỐI NGÀY $(date -Is) ==="; free -m; df -h /
  for c in $(docker ps -aq); do docker inspect -f '{{.Name}} OOMKilled={{.State.OOMKilled}} Restart={{.RestartCount}}' $c; done
  sudo dmesg | grep -i -E 'out of memory|oom-kill|killed process' || echo "không có dòng OOM"
  grep -E '^(MODSEC_RULE_ENGINE|LOGIN_RATE|DATABASE_POOL_MAX|CACHE_ENABLED|KAFKA_CONSUMERS_ENABLED)=' .env
  git status --short; git log --oneline -1
} 2>&1 | tee -a ~/measure/ram-kafka/so-do.txt
docker run --rm -m 256m --network shop-vm_default -e KAFKA_HEAP_OPTS="-Xmx128M -Xms64M" apache/kafka:4.4.0 \
  /opt/kafka/bin/kafka-topics.sh --bootstrap-server kafka:29092 --list     # không được còn perf-* hoặc t1-*
docker image prune -f; df -h /
```

**Không làm:** `docker compose down -v`; `docker system prune --volumes` hoặc `-a`; xóa `~/measure/pg-clean.dump`, `.bak` hay `~/measure/ram-kafka/` (giữ đến khi nộp báo cáo); trả `.env` về mặc định trước ngày 5; restart Postgres. Sang ngày sau chỉ `sudo shutdown -h now`.

## 11. Lưu ý và cạm bẫy đã gặp (ngày 2-3)

- **`kafka-cluster.sh` không tạo lại `web`.** `MODSEC_RULE_ENGINE` và `LOGIN_RATE` thuộc `web`: sửa `.env` xong chạy `$DC up -d --force-recreate web`, rồi đọc `config.txt` khi `t2-monitor-vm.sh` in ra.
- **Log k6 có mã màu ANSI** nên `analyze_e2e.py` báo `Không có dòng ORD` nếu đọc `k6.log` trực tiếp: `T2-Run` chuẩn hóa sang `k6-norm.log` (không sửa code). `summarize_t2_monitor.py` không có CPU VM: lấy từ `cpu-vm-by-step.txt` (`t2_post` tạo từ `vmstat.txt`).
- **Tồn kho phải nằm trong dump** (mục 2); không `UPDATE` mỗi lượt. Dấu hiệu sai: `stock-<nhãn>.txt` ra số nhỏ, k6 `setup()` tự dừng.
- **`$DC` phải dùng đường dẫn tuyệt đối** (`$HOME/shop/...`) và hàm phải `cd ~/shop` sau khi làm việc ở thư mục khác. Nếu không, Docker báo `compose file ... docker-compose.vm.yml is invalid ... no such file` (ngày 3: `t1_post` đã `cd` sang `~/measure/ram-kafka`). Nếu `t1_run` dừng vì lỗi này sau khi T1 đã đo xong: không chạy lại; `cd ~/shop`, kiểm `${CFG}_T1_summary.txt` và `${CFG}_T1_after.txt` (thiếu thì chạy `t1_post`), rồi `$DC up -d postgres redis web` và chờ `pg_isready`.
- **History expansion của bash:** dán hàm có `"!!! ..."` trong dấu nháy kép làm bash thay `!!` bằng lệnh trước, gây `syntax error near unexpected token '}'`. Chạy `set +H` đầu phiên, tránh `!!` trong chuỗi lệnh. Dán lệnh dài cũng có thể bị ngắt dòng: dùng lệnh ngắn một dòng (hoặc `ls ~/measure/ram-kafka/ | grep <cfg>_T1`).
- **Đo T1 khi chỉ có broker chạy** (như gốc), rồi bật lại `postgres`, `redis`, `web` trước T2. **Đo lại T1** = chạy lại cả cấu hình (có `warmup`): đổi tên thư mục cũ thành `<cfg>_T1_L<n>-loai` (không xóa), vì script từ chối chạy nếu thư mục đã có. T1 chạy bằng script tự dựng (không `warmup`, không `linger.ms=0` tường minh) thì không so sánh được với gốc: giữ làm `_ban-nhap-*`, đo lại bằng bản sao C.1.
- **PowerShell:** `$LABEL.txt` bị hiểu là thuộc tính, dùng `${LABEL}.txt`; `"${Vm}:~/..."` cần ngoặc nhọn; `scp` hỏi mật khẩu mỗi lệnh (đặt khóa SSH để đỡ gõ).

## 12. Phụ lục C: bản sao T1, hàm đo, copy

Rút ra từ `run.sh` và `env.sh` gốc và từ ngày 2-3. Các hàm ở C.2-C.3 **dán vào dòng lệnh, không lưu thành file** (mục 7); mọi đầu ra tự lưu bằng `tee`.

### C.1 Bản sao T1 (một lần, trên VM; đã chạy được ở ngày 3)

Không sửa file gốc ở `~/measure/kafka-t1/`.

```bash
mkdir -p ~/measure/ram-kafka-t1

cat > ~/measure/ram-kafka-t1/env.sh <<'EOF'
# Bản sao của ~/measure/kafka-t1/env.sh cho đợt đo RAM x broker.
# Trước khi chạy run.sh: export CFG=<cấu hình> NB=<1|2|3> PROFILES=<COMPOSE_PROFILES>
: "${CFG:?export CFG=4G-2B}"
: "${NB:?export NB=1|2|3}"
export COMPOSE_PROFILES="${PROFILES:-}"
export REPO="$HOME/shop"
export DC="docker compose -f $REPO/docker-compose.vm.yml -f $REPO/docker-compose.measure.yml -f $REPO/docker-compose.kafka-cluster.yml"
export NET=shop-vm_default
export IMG=apache/kafka:4.4.0
case "$NB" in
  1) export BS=kafka:29092;                                 export MIN_ISR=1 ;;
  2) export BS=kafka:29092,kafka-2:29092;                   export MIN_ISR=1 ;;
  3) export BS=kafka:29092,kafka-2:29092,kafka-3:29092;     export MIN_ISR=2 ;;
  *) echo "NB phải là 1, 2 hoặc 3" >&2; exit 2 ;;
esac
export KAFKA_CT=shop-vm-kafka-1

tool() {
  docker run --rm --label perf-tool=1 --network "$NET" -m 512m \
    -e KAFKA_HEAP_OPTS="-Xmx256M -Xms256M" "$IMG" /opt/kafka/bin/"$@"
}
EOF

cat > ~/measure/ram-kafka-t1/run.sh <<'EOF'
#!/usr/bin/env bash
# Bản sao của ~/measure/kafka-t1/run.sh: chỉ giữ warmup + base.
set -euo pipefail
source "$HOME/measure/ram-kafka-t1/env.sh"

RES="$HOME/measure/ram-kafka"

# ---- Tham số giữ nguyên như bản gốc ----
N=2000000
B=16384
REPS=3
# ----------------------------------------

for s in warmup L1 L2 L3; do
  if [ -e "$RES/${CFG}_T1_$s" ]; then
    echo "Đã có $RES/${CFG}_T1_$s: đổi tên trước khi chạy lại" >&2; exit 1
  fi
done

# Lấy mẫu mỗi giây: giờ | tên broker | CPU% | RAM broker | available của VM
sample() {
  local names; names=$(docker ps --format '{{.Names}}' | grep -E '^shop-vm-kafka(-[23])?-1$' | tr '\n' ' ')
  while true; do
    local avail; avail=$(free -m | awk '/^Mem/{print $7}')
    docker stats --no-stream --format '{{.Name}} {{.CPUPerc}} {{.MemUsage}}' $names | sed "s/^/$(date +%T) /;s/\$/ avail=$avail/"
    sleep 1
  done
}

scenario() {
  local label=$1 parts=$2 acks=$3 idem=$4 linger=$5 batch=$6 size=$7 n=$8 rate=${9:--1}
  local topic="perf-$label"
  tool kafka-topics.sh --bootstrap-server $BS --create --topic "$topic" --partitions "$parts" --replication-factor "$NB" --config min.insync.replicas="$MIN_ISR" >/dev/null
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

OUT="$RES/${CFG}_T1_warmup"; mkdir -p "$OUT"
scenario warmup 3 all true 0 $B 260 500000

for r in $(seq 1 $REPS); do
  OUT="$RES/${CFG}_T1_L$r"; mkdir -p "$OUT"
  scenario "base-r$r" 3 all true 0 $B 260 $N
  echo XONG >> "$OUT/summary.txt"
done
EOF

chmod +x ~/measure/ram-kafka-t1/run.sh
bash -n ~/measure/ram-kafka-t1/run.sh && echo "cú pháp OK"
```

So với bản gốc: (a) `BS`, `DC`, `COMPOSE_PROFILES` theo số broker; (b) tạo topic có `--replication-factor "$NB"` và `--config min.insync.replicas="$MIN_ISR"`; (c) `sample()` lấy `docker stats` mọi broker. Chỉ giữ `warmup` và `base`. Hai chỗ phụ: `source` trỏ vào bản sao `env.sh`, và kết quả ghi vào `~/measure/ram-kafka/<cấu hình>_T1_L<n>/` thay vì `LAST_OUT` của bản gốc.

### C.2 Biến và hàm [VM] (dán nguyên khối vào tmux, đầu mỗi phiên)

Biến: đặt `STOCK_IDS` thành 10 id (trùng `-Ids` của k6).

```bash
set +H   # tắt history expansion: ký tự ! trong lệnh dán vào có thể bị bash thay thế
export STOCK_IDS="<id1>,<id2>,<id3>,<id4>,<id5>,<id6>,<id7>,<id8>,<id9>,<id10>"
export DC="docker compose -f $HOME/shop/docker-compose.vm.yml -f $HOME/shop/docker-compose.measure.yml -f $HOME/shop/docker-compose.kafka-cluster.yml"
export R=$HOME/measure/ram-kafka
```

Hàm:

```bash
# ---- T1: một cấu hình (cần CFG, NB, PROFILES) ----
t1_post() {
  cd "$R" || return 1
  {
    echo "--- T1 $CFG $(date -Is)"
    for r in 1 2 3; do grep '^base' ${CFG}_T1_L$r/summary.txt; done
    echo "trung vị (msg/s MB/s):"
    for r in 1 2 3; do tail -n1 ${CFG}_T1_L$r/base-r$r.prod | sed -E 's/.*, ([0-9.]+) records\/sec \(([0-9.]+) MB\/sec\).*/\1 \2/'; done | sort -n | sed -n 2p
    for r in 1 2 3; do echo "L$r available_min=$(grep -h -o 'avail=[0-9]*' ${CFG}_T1_L$r/base-r$r.stats | cut -d= -f2 | sort -n | head -1)"; done
  } 2>&1 | tee ${CFG}_T1_summary.txt | tee -a so-do.txt
  { date -Is; free -m; df -h /
    for c in $(docker ps --format '{{.Names}}' | grep -E '^shop-vm-kafka(-[23])?-1$'); do docker inspect -f '{{.Name}} OOMKilled={{.State.OOMKilled}} Restart={{.RestartCount}}' $c; done
    sudo dmesg | grep -i -E 'out of memory|oom-kill|killed process' || echo "không có dòng OOM"
  } 2>&1 | tee ${CFG}_T1_after.txt
}

t1_run() {
  cd ~/shop || return 1
  : "${CFG:?}" "${NB:?}"
  export COMPOSE_PROFILES="$PROFILES"
  df -h / | tee -a "$R/so-do.txt"
  SKIP_BACKEND=1 bash scripts/kafka-cluster.sh "$NB" 2>&1 | tee "$R/cluster-$CFG.txt"
  grep -q '^ĐẠT: RF' "$R/cluster-$CFG.txt" || { echo 'CLUSTER KHÔNG ĐẠT: dừng, không đo'; return 1; }
  $DC stop web backend-1 backend-2 postgres redis
  docker ps --format '{{.Names}}\t{{.Status}}'
  [ "$(docker ps -q | wc -l)" = "$NB" ] || { echo "CÒN container ngoài $NB broker: dừng nốt rồi chạy lại"; return 1; }
  sleep 20
  { date; echo "--- nproc"; nproc; echo "--- free -m"; free -m; echo "--- df"; df -h /
    echo "--- docker stats"; docker stats --no-stream; echo "--- swap"; swapon --show
  } 2>&1 | tee "$R/${CFG}_T1_env.txt"
  export NB CFG PROFILES
  bash "$HOME/measure/ram-kafka-t1/run.sh" 2>&1 | tee "$R/T1-$CFG.log"
  t1_post
  cd ~/shop || return 1
  echo ">>> Bật lại postgres, redis, web để sang T2"
  $DC up -d postgres redis web
  until $DC exec -T postgres pg_isready -U shop; do sleep 2; done
  docker ps --format '{{.Names}}\t{{.Status}}'
}

# ---- T2: chuẩn bị một lượt (cần CFG, N, PROFILES, L) ----
t2_prep() {
  cd ~/shop || return 1
  : "${CFG:?}" "${N:?}" "${L:?}" "${STOCK_IDS:?}"
  export LABEL=${CFG}_T2_L${L}
  export COMPOSE_PROFILES="$PROFILES"
  df -h / | tee -a "$R/so-do.txt"
  RESTORE_DB=1 bash scripts/kafka-cluster.sh "$N" 2>&1 | tee "$R/cluster-$LABEL.txt"
  grep -q '^ĐẠT: RF' "$R/cluster-$LABEL.txt" || { echo 'CLUSTER KHÔNG ĐẠT: dừng, không đo'; return 1; }
  grep -E 'orders=|KAFKA_BROKERS' "$R/cluster-$LABEL.txt"      # số đếm phải trùng số đếm lúc dump
  $DC exec -T postgres psql -U shop -d shop -At \
    -c "SELECT id, stock FROM products WHERE id IN ($STOCK_IDS) ORDER BY id" | tee "$R/stock-$LABEL.txt"
  sleep 45
  curl -sk https://127.0.0.1/api/health; echo
  echo ">>> LABEL=$LABEL. Kiểm 10 dòng tồn kho đúng giá trị, rồi chạy: t2_monitor"
}

t2_monitor() {
  cd ~/shop || return 1
  export COMPOSE_PROFILES="$PROFILES"
  T2_OVERRIDE="docker-compose.measure.yml -f docker-compose.kafka-cluster.yml" OUT_DIR="$R" \
    bash scripts/t2-monitor-vm.sh "$LABEL" 2>&1 | tee "$R/monitor-$LABEL.log"
}

# ---- T2: sau khi monitor báo "Xong. Thư mục: ..." ----
t2_post() {
  cd ~/shop || return 1
  local D="$R/$LABEL"
  [ -d "$D" ] || { echo "Không có $D"; return 1; }
  ( cd "$D" || exit 1
    echo "=== post-check $LABEL $(date -Is)"
    echo "--- broker phụ (rỗng nếu 1 broker)"
    for c in $(docker ps --format '{{.Names}}' | grep -E '^shop-vm-kafka-[23]-1$'); do docker inspect -f '{{.Name}} OOMKilled={{.State.OOMKilled}} Restart={{.RestartCount}}' $c; done
    echo "--- config.txt (9 dòng đầu)"; head -n 9 config.txt
    echo "--- dlt.txt"; grep -v '^#' dlt.txt
    echo "--- lag-final.txt (12 dòng cuối)"; tail -n 12 lag-final.txt
    echo "--- OOMKilled (after.txt)"; grep -E 'OOMKilled' after.txt
    echo "--- log-check.txt"; cat log-check.txt
    echo "--- free.csv"
    awk -F, 'NR>1{if(m==""||$3<m)m=$3; if($4>w)w=$4}END{print "available_min_mb="m" swap_max_mb="w+0}' free.csv
    echo "--- ALERT trong events.txt"; grep ALERT events.txt || echo "không có ALERT"
    echo "--- dmesg OOM"; sudo dmesg | grep -i -E 'out of memory|oom-kill|killed process' || echo "không có dòng OOM"
    echo "--- CPU VM theo bậc"
    S=$(awk '/START/{print $1}' events.txt)
    awk -v s=$S 'NF>=19 && $1 ~ /^[0-9]+$/ {cmd="date -d \""$18" "$19"\" +%s"; cmd | getline t; close(cmd); k=int((t-s)/60); if(k<0)next; if(k>7)k=7; b=100-$15; sum[k]+=b; n[k]++; if(b>mx[k])mx[k]=b} END{for(k=0;k<=7;k++) if(n[k]) printf "bậc %d: CPU VM tb=%.0f%% max=%.0f%% (n=%d)\n",k,sum[k]/n[k],mx[k],n[k]}' vmstat.txt | tee cpu-vm-by-step.txt
    awk '$2=="order.created"{s+=$5} $2=="notification"{n+=$5} END{print "LOG-END order.created="s" notification="n}' lag-final.txt | tee -a cpu-vm-by-step.txt
  ) 2>&1 | tee "$D/post-check.txt"
  {
    echo "--- tổng đơn k6-t2-% trong DB (phải = orders_ok của k6)"
    $DC exec -T postgres psql -U shop -d shop -At -c "SELECT count(*) FROM orders o JOIN users u ON u.id=o.user_id WHERE u.email LIKE 'k6-t2-%'"
    echo "--- processed_events theo consumer"
    $DC exec -T postgres psql -U shop -d shop -At -c "SELECT consumer, count(*) FROM processed_events GROUP BY consumer ORDER BY consumer"
  } 2>&1 | tee "$D/db-totals.txt"
}
```

Cách dùng (mỗi cấu hình; bảng tham số ở 10.1):

```bash
export CFG=6G-2B NB=2 N=2 PROFILES=kafka2
t1_run                                # T1: 3 lượt + warmup, tự lưu
export L=1; t2_prep; t2_monitor       # [MÁY CHÍNH] T2-Run; xong thì:
t2_post                               # rồi [MÁY CHÍNH] T2-Pull; lặp L=2, L=3
```

Ghi sổ đo sau mỗi lượt T2 (8 số ở mục 3, bước 6):

```bash
echo "$LABEL: STOCK=<..>; bền vững <..>/s; p95 TB ở 20/40/80 = <..>; p95 POST /orders = <..>; 409/5xx = <..>; dropped = <..>; mất/trùng = <..>; CPU VM đỉnh = <..>; available min <..> MB; swap max <..> MB; OOMKilled/Restart = <..>; máy chính CPU max <..>% RAM trống min <..> MB; nghi vấn: <..>" >> ~/measure/ram-kafka/so-do.txt
```

### C.3 Hàm [MÁY CHÍNH] (dán vào PowerShell, thư mục `D:\code\shop`)

`T2-Run` chạy ngay khi monitor VM đang chờ; ghi CPU/RAM máy chính mỗi 5 giây cho tới khi k6 xong, chạy k6 (lưu `k6.log`, `k6-stdout.txt`, `e2e-summary.json`), chuẩn hóa log, tóm tắt máy chính. Bỏ `--insecure-skip-tls-verify` nếu mục 2 không dùng.

```powershell
function T2-Run {
  param([string]$Cfg, [int]$L, [string]$Ip, [string]$Ids, [string]$AdminEmail, [string]$AdminPass)
  $label = "${Cfg}_T2_L${L}"
  $d = "measure\ram-kafka\${label}"
  New-Item -ItemType Directory -Force $d | Out-Null
  $abs = (Resolve-Path $d).Path
  "epoch,cpu_pct,free_mb" | Set-Content "$abs\host.csv"
  $job = Start-Job -ArgumentList $abs -ScriptBlock {
    param($p)
    while ($true) {
      $cpu  = (Get-CimInstance Win32_Processor | Measure-Object LoadPercentage -Average).Average
      $free = [int]((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory/1024)
      "{0},{1},{2}" -f [DateTimeOffset]::UtcNow.ToUnixTimeSeconds(), $cpu, $free | Add-Content "$p\host.csv"
      Start-Sleep 5
    }
  }
  k6 run -e HOST=$Ip -e PRODUCT_IDS=$Ids -e ADMIN_EMAIL=$AdminEmail -e ADMIN_PASSWORD=$AdminPass `
    -e SUMMARY_FILE="$d\e2e-summary.json" --insecure-skip-tls-verify `
    --console-output "$d\k6.log" k6\e2e-ramp.js 2>&1 | Tee-Object "$d\k6-stdout.txt"
  Stop-Job $job; Remove-Job $job -Force
  # chuẩn hóa log cho analyze_e2e.py (không sửa code)
  Select-String -Path "$d\k6.log" -Pattern '((ORD|NTF|WSC) \d.*?)\s*$' |
    ForEach-Object { 'level=info msg="' + $_.Matches[0].Groups[1].Value + '" source=console' } |
    Set-Content -Encoding utf8 "$d\k6-norm.log"
  $n = (Select-String -Path "$d\k6-norm.log" -Pattern 'msg="ORD' -SimpleMatch).Count
  $h = Import-Csv "$d\host.csv"
  $sum = "Số dòng ORD = $n (phải bằng orders_ok của k6). CPU máy chính tối đa: $(($h.cpu_pct | Measure-Object -Maximum).Maximum)% ; RAM trống thấp nhất: $(($h.free_mb | Measure-Object -Minimum).Minimum) MB"
  $sum | Tee-Object "$d\host-summary.txt"
}
# T2-Run -Cfg "6G-2B" -L 1 -Ip "<IP VM>" -Ids "<id1>,...,<id10>" -AdminEmail "<...>" -AdminPass "<...>"
```

`T2-Pull` chạy **sau `t2_post`** trên VM (cần `post-check.txt`); dùng `uv run python` nếu đó là cách chạy ở ngày 2.

```powershell
function T2-Pull {
  param([string]$Cfg, [int]$L, [string]$Vm)     # $Vm = shop-vm@<IP VM>
  $label = "${Cfg}_T2_L${L}"
  $d = "measure\ram-kafka\${label}"
  scp -r "${Vm}:~/measure/ram-kafka/${label}" measure\ram-kafka\
  scp "${Vm}:~/measure/ram-kafka/cluster-${label}.txt" measure\ram-kafka\
  scp "${Vm}:~/measure/ram-kafka/stock-${label}.txt" measure\ram-kafka\
  scp "${Vm}:~/measure/ram-kafka/monitor-${label}.log" measure\ram-kafka\
  python scripts\analyze_e2e.py "$d\k6-norm.log" --out "$d\analyze.txt"
  python scripts\summarize_t2_monitor.py $d --rates 5,10,20,40,80,120,160 --step 60 --out "$d\summary.txt"
  Get-ChildItem $d -File | Select-Object Name, Length
}
# T2-Pull -Cfg "6G-2B" -L 1 -Vm "shop-vm@<IP VM>"
```

`scp -r` hợp nhất vào thư mục có sẵn: file chỉ có ở máy chính (`k6.log`, `k6-norm.log`, `host.csv`, `analyze.txt`, `summary.txt`, `e2e-summary.json`) không bị ghi đè.

### C.4 Copy T1 và sổ đo về máy chính [MÁY CHÍNH]

Làm sau khi xong cấu hình (T2 đã copy bằng `T2-Pull`). Với `2G-1B` bỏ phần T1.

```powershell
cd D:\code\shop
New-Item -ItemType Directory -Force measure\ram-kafka | Out-Null
scp -r "shop-vm@<IP VM>:~/measure/ram-kafka/6G-*_T1_*" measure\ram-kafka\       # đổi 6G thành 4G hoặc 2G theo phiên
scp "shop-vm@<IP VM>:~/measure/ram-kafka/cluster-6G-*.txt" measure\ram-kafka\
scp "shop-vm@<IP VM>:~/measure/ram-kafka/T1-6G-*.log" measure\ram-kafka\
scp "shop-vm@<IP VM>:~/measure/ram-kafka/so-do.txt" measure\ram-kafka\
scp -r "shop-vm@<IP VM>:~/measure/ram-kafka-t1" measure\                          # bản sao script T1 (một lần)

# Kiểm đủ file (số file mỗi thư mục lượt so với một lượt đủ ở ngày 2; 0 hoặc thiếu = chưa đo/chưa lưu)
foreach ($CFG in "6G-1B","6G-2B","6G-3B") {
  foreach ($n in 1,2,3) {
    "{0}_T1_L{1}: {2} file" -f $CFG, $n, (Get-ChildItem "measure\ram-kafka\${CFG}_T1_L$n" -Recurse -File -ErrorAction SilentlyContinue | Measure-Object).Count
    "{0}_T2_L{1}: {2} file" -f $CFG, $n, (Get-ChildItem "measure\ram-kafka\${CFG}_T2_L$n" -Recurse -File -ErrorAction SilentlyContinue | Measure-Object).Count
  }
  Get-ChildItem "measure\ram-kafka\${CFG}_T1_summary.txt","measure\ram-kafka\${CFG}_T1_after.txt","measure\ram-kafka\cluster-${CFG}.txt" -ErrorAction SilentlyContinue | Select-Object Name, Length
}
```

Có thể đóng gói bằng `tar czf ~/t1-6g.tgz 6G-*_T1_* cluster-6G-*.txt T1-6G-*.log so-do.txt` (trong `~/measure/ram-kafka`) rồi `scp` một file nếu muốn nhập mật khẩu một lần; không bắt buộc.

### C.5 Đặt tồn kho vào dump (một lần, khi `stock-<nhãn>.txt` ra số nhỏ) [VM]

Đặt `DC` và `STOCK_IDS` trước (C.2). `restore` dừng backend; `UPDATE` rồi `dump` tạo dump chuẩn mới. Có `is_active = f` hoặc id khác ngày 2 thì chọn lại 10 id (`SELECT id, stock FROM products WHERE is_active ORDER BY id LIMIT 10`) và `export STOCK_IDS=...` lại.

```bash
  cd ~/shop; cp -n ~/measure/pg-clean.dump ~/measure/pg-clean.dump.bak
  bash scripts/db-snapshot.sh restore                          # backend dừng, Redis FLUSHALL
  PSQL="$DC exec -T postgres psql -U shop -d shop -At"
  $PSQL -c "SELECT id, stock, is_active FROM products WHERE id IN ($STOCK_IDS) ORDER BY id;"   # cả 10 is_active = t
  $PSQL -c "UPDATE products SET stock = 1000000 WHERE id IN ($STOCK_IDS);"
  $PSQL -c "SELECT id, stock FROM products WHERE id IN ($STOCK_IDS) ORDER BY id;"             # 10 dòng 1000000
  bash scripts/db-snapshot.sh dump 2>&1 | tee -a ~/measure/ram-kafka/so-do.txt                # dump chuẩn mới
```

Sau đó chạy lại `t2_prep`: `restore` phải ra số đếm trùng dòng `dump` vừa ghi, và 10 dòng tồn kho đều 1000000.
