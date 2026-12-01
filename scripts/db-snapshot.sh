#!/usr/bin/env bash
# Đưa Postgres về một trạng thái chuẩn trước mỗi lượt T2.
#   scripts/db-snapshot.sh dump    [file]   # chụp trạng thái hiện tại (làm MỘT lần, ở trạng thái sạch)
#   scripts/db-snapshot.sh restore [file]   # dừng backend, tạo lại DB từ dump, ANALYZE, FLUSHALL Redis
# Mặc định file: ~/measure/pg-clean.dump
set -euo pipefail
cd "$(dirname "$0")/.."

MODE="${1:?dump | restore}"
FILE="${2:-$HOME/measure/pg-clean.dump}"
DC() { docker compose -f docker-compose.vm.yml "$@"; }
PSQL() { DC exec -T postgres psql -U shop -At "$@"; }
COUNTS="SELECT 'orders='||(SELECT count(*) FROM orders)||' order_items='||(SELECT count(*) FROM order_items)||' users='||(SELECT count(*) FROM users)||' processed_events='||(SELECT count(*) FROM processed_events)||' stock_sum='||(SELECT coalesce(sum(stock),0) FROM products)"

case "$MODE" in
  dump)
    mkdir -p "$(dirname "$FILE")"
    DC exec -T postgres pg_dump -U shop -Fc shop > "$FILE"
    ls -l "$FILE"; echo "Trạng thái được chụp:"; PSQL -d shop -c "$COUNTS"
    ;;
  restore)
    [ -s "$FILE" ] || { echo "Không có dump: $FILE" >&2; exit 1; }
    t0=$(date +%s)
    DC stop backend-1 backend-2 || true          # không để ai giữ kết nối
    PSQL -d postgres -c "DROP DATABASE IF EXISTS shop WITH (FORCE)"
    PSQL -d postgres -c "CREATE DATABASE shop OWNER shop"
    DC exec -T postgres pg_restore -U shop -d shop --no-owner < "$FILE"
    PSQL -d shop -c "ANALYZE"                    # pg_restore không mang theo thống kê cho planner
    DC exec -T redis redis-cli FLUSHALL
    echo "Đã khôi phục sau $(( $(date +%s) - t0 )) giây. Ghi dòng dưới vào sổ đo:"
    PSQL -d shop -c "$COUNTS"
    echo "Backend đang DỪNG: bật lại bằng scripts/kafka-cluster.sh hoặc 'docker compose ... up -d backend-1 backend-2'."
    ;;
  *) echo "Chế độ không hợp lệ: $MODE" >&2; exit 2 ;;
esac