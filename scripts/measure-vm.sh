#!/usr/bin/env bash
# Giám sát MỘT lượt đo k6 không liên quan Kafka/đơn (read-ramp, auth-read, stats). Chạy trong VM TRƯỚC khi bấm k6.
#   scripts/measure-vm.sh <nhãn> [số giây]      ví dụ: scripts/measure-vm.sh R4-run1
# Không có [số giây]: ghi liên tục đến khi bạn nhấn Enter (hoặc Ctrl-C) trong terminal VM, dù chạy một hay nhiều lệnh k6.
# Ghi vào ~/measure/k6/<nhãn>/: config.txt (cấu hình thực tế), stats.csv, free.csv, before.txt/after.txt
# (xact_commit, Redis keyspace_hits/misses, RAM, OOMKilled, RestartCount, dmesg). Dừng sớm: Ctrl-C.
set -euo pipefail
cd "$(dirname "$0")/.."

LABEL="${1:?nhãn, ví dụ R4-run1}"
DUR="${2:-}"
DC="docker compose -f docker-compose.vm.yml -f docker-compose.measure.yml"
OUT="${OUT_DIR:-$HOME/measure/k6}/${LABEL}"
mkdir -p "$OUT"
Q() { $DC exec -T postgres psql -U shop -d shop -At -c "$1"; }
snap() {
  echo "# $1 $(date -Is)"
  Q "SELECT 'xact_commit='||xact_commit FROM pg_stat_database WHERE datname='shop'"
  Q "SELECT 'orders='||(SELECT count(*) FROM orders)||' users='||(SELECT count(*) FROM users)"
  $DC exec -T redis redis-cli INFO stats | tr -d '\r' | grep -E 'keyspace_(hits|misses)'
}

# ---- cấu hình đang chạy: bắt buộc ghi cho từng lượt ----
{
  echo "# cấu hình lúc đo ($(date -Is))"
  for b in backend-1 backend-2; do
    echo "$b: $($DC ps -q "$b" | grep -q . && $DC exec -T "$b" sh -c 'echo KAFKA_CONSUMERS_ENABLED=$KAFKA_CONSUMERS_ENABLED DATABASE_POOL_MAX=$DATABASE_POOL_MAX CACHE_ENABLED=$CACHE_ENABLED' | tr -d '\r' || echo ĐÃ DỪNG)"
  done
  echo "web: $($DC exec -T web sh -c 'echo MODSEC_RULE_ENGINE=$MODSEC_RULE_ENGINE LOGIN_RATE=$LOGIN_RATE' | tr -d '\r')"
  echo; free -m; echo; $DC ps --format '{{.Service}} {{.Status}}'
} | tee "$OUT/config.txt"
snap "trước" | tee "$OUT/before.txt"

PIDS=()
cleanup() { for p in "${PIDS[@]:-}"; do [ -n "$p" ] && kill "$p" 2>/dev/null || true; done; wait 2>/dev/null || true; }
trap cleanup EXIT
trap ':' INT

echo "epoch,container,cpu,mem" > "$OUT/stats.csv"
( while :; do docker stats --no-stream --format '{{.Name}},{{.CPUPerc}},{{.MemUsage}}' $($DC ps -q | tr '\n' ' ') | sed "s/^/$(date +%s),/" || true; sleep 5; done ) >> "$OUT/stats.csv" 2>&1 & PIDS+=($!)
echo "epoch,used_mb,available_mb,swap_used_mb" > "$OUT/free.csv"
( while :; do
    line="$(free -m | awk -v t="$(date +%s)" '/^Mem:/{u=$3;a=$7} /^Swap:/{s=$3} END{print t","u","a","s}')"
    echo "$line"
    IFS=, read -r _ _ avail _ <<<"$line"
    [ "${avail:-9999}" -lt 300 ] && echo "!!! available=${avail} MB < 300 MB: DỪNG k6 và ghi vào sổ đo" >&2
    sleep 5
  done ) >> "$OUT/free.csv" & PIDS+=($!)

if [ -n "$DUR" ]; then
  echo ">>> Ghi ${DUR} giây. Bây giờ chạy k6 trên MÁY CHÍNH (Ctrl-C để dừng sớm)..."
  sleep "$DUR" || true
else
  read -r -p ">>> Đang ghi. Chạy k6 trên MÁY CHÍNH; khi k6 xong hết, nhấn Enter ở đây để thu thập cuối: " _ || true
fi
cleanup
trap - EXIT

{
  snap "sau"; echo; echo "# free -m sau khi đo"; free -m; echo
  for s in postgres redis backend-1 backend-2 web; do
    id="$($DC ps -q "$s")"; [ -n "$id" ] && echo "$s OOMKilled/RestartCount: $(docker inspect -f '{{.State.OOMKilled}} {{.RestartCount}}' "$id")"
  done
  echo; echo "# dmesg (OOM)"
  if out="$(sudo -n dmesg 2>/dev/null)"; then echo "$out" | grep -i -E 'out of memory|oom-kill|killed process' || echo "không có dòng OOM"
  else echo "không đọc được dmesg ở đây: chạy tay 'sudo dmesg | grep -i oom'"; fi
} | tee "$OUT/after.txt"
echo "Xong. Số dưới đây ghi vào sổ đo: $OUT"