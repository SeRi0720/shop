#!/usr/bin/env bash
# Đổi cỡ cluster Kafka cho đợt đo extra:  scripts/kafka-cluster.sh <1|2|3>
# XÓA volume Kafka (kafka_data, _2, _3). KHÔNG đụng postgres_data.
# Biến tùy chọn: RESTORE_DB=1 (khôi phục Postgres từ dump), SKIP_BACKEND=1 (không bật backend),
#                SNAPSHOT=<đường dẫn dump> (mặc định ~/measure/pg-clean.dump).
set -euo pipefail
cd "$(dirname "$0")/.."

N="${1:?cỡ cluster: 1, 2 hoặc 3}"
case "$N" in
  1) QUORUM='1@kafka:9093';                                      RF=1; ISR=1; LIST='kafka:29092';                           NODES='kafka';                  PROFILES='' ;;
  2) QUORUM='1@kafka:9093,2@kafka-2:9093';                       RF=2; ISR=1; LIST='kafka:29092,kafka-2:29092';             NODES='kafka kafka-2';          PROFILES='kafka2' ;;
  3) QUORUM='1@kafka:9093,2@kafka-2:9093,3@kafka-3:9093';        RF=3; ISR=2; LIST='kafka:29092,kafka-2:29092,kafka-3:29092'; NODES='kafka kafka-2 kafka-3'; PROFILES='kafka2,kafka3' ;;
  *) echo "Cỡ không hợp lệ: $N" >&2; exit 2 ;;
esac
export KAFKA_QUORUM="$QUORUM" KAFKA_RF="$RF" KAFKA_MIN_ISR="$ISR" KAFKA_BROKERS_LIST="$LIST"

PROJECT=shop-vm
NET="${PROJECT}_default"
KIMG="${KAFKA_IMAGE:-apache/kafka:4.4.0}"
DC() { docker compose -f docker-compose.vm.yml -f docker-compose.measure.yml -f docker-compose.kafka-cluster.yml "$@"; }
K()  { docker run --rm -m 256m --network "$NET" -e KAFKA_HEAP_OPTS="-Xmx128M -Xms64M" "$KIMG" "$@"; }
BIN=/opt/kafka/bin

echo "== Cỡ $N: RF=$RF minISR=$ISR brokers=$LIST"; free -m | sed -n '1,2p'

echo "== 1. Dừng backend"
COMPOSE_PROFILES='kafka2,kafka3' DC stop backend-1 backend-2 || true

echo "== 2. Gỡ container và volume Kafka"
COMPOSE_PROFILES='kafka2,kafka3' DC rm -sf kafka kafka-2 kafka-3
docker volume ls | grep -E "${PROJECT}_kafka_data" || true
for v in kafka_data kafka_data_2 kafka_data_3; do docker volume rm -f "${PROJECT}_${v}" >/dev/null; done

echo "== 3. Bật $NODES"
export COMPOSE_PROFILES="$PROFILES"
# shellcheck disable=SC2086
DC up -d $NODES

echo "== 4. Chờ healthy (tối đa 300 giây)"
ok=0
for _ in $(seq 60); do
  all=1
  for s in $NODES; do
    id="$(DC ps -q "$s")"
    if [ -z "$id" ] || [ "$(docker inspect -f '{{.State.Health.Status}}' "$id")" != healthy ]; then all=0; fi
  done
  if [ "$all" = 1 ]; then ok=1; break; fi
  sleep 5
done
[ "$ok" = 1 ] || { echo "Cluster không healthy sau 300 giây. Xem: docker compose logs kafka kafka-2 kafka-3" >&2; exit 1; }

echo "== 5. Quorum KRaft (đọc bằng mắt: số voter phải bằng $N)"
K $BIN/kafka-metadata-quorum.sh --bootstrap-server kafka:29092 describe --status || true

echo "== 6. Tạo topic TRƯỚC khi backend chạy (code chỉ tạo RF=1 và bỏ qua topic đã có)"
for spec in order.created:3 notification:3 order.created.dlt:1 notification.dlt:1; do
  K $BIN/kafka-topics.sh --bootstrap-server kafka:29092 --create \
    --topic "${spec%%:*}" --partitions "${spec##*:}" \
    --replication-factor "$RF" --config min.insync.replicas="$ISR"
done

echo "== 7. Kiểm tra --describe: 8 partition, mỗi partition đủ $N replica và $N ISR"
DESC="$(K $BIN/kafka-topics.sh --bootstrap-server kafka:29092 --describe)"
echo "$DESC"
total=0; bad=0
while IFS= read -r line; do
  total=$((total + 1))
  r="$(grep -o 'Replicas: [0-9,]*' <<<"$line" | sed 's/Replicas: //' || true)"
  i="$(grep -o 'Isr: [0-9,]*' <<<"$line" | sed 's/Isr: //' || true)"
  nr="$(tr ',' '\n' <<<"$r" | grep -c . || true)"
  ni="$(tr ',' '\n' <<<"$i" | grep -c . || true)"
  if [ "$nr" != "$N" ] || [ "$ni" != "$N" ]; then bad=$((bad + 1)); fi
done < <(grep 'Partition:' <<<"$DESC")
if [ "$total" != 8 ] || [ "$bad" != 0 ]; then
  echo "KHÔNG ĐẠT: $total partition (cần 8), $bad partition sai replica/ISR. Không đo khi chưa sửa." >&2
  exit 1
fi
echo "ĐẠT: RF=$RF, ISR đủ $N broker."

if [ "${RESTORE_DB:-0}" = 1 ]; then
  echo "== 8. Khôi phục Postgres"
  scripts/db-snapshot.sh restore "${SNAPSHOT:-$HOME/measure/pg-clean.dump}"
fi

if [ "${SKIP_BACKEND:-0}" = 1 ]; then
  echo "== 9. Bỏ qua backend (SKIP_BACKEND=1)"
else
  echo "== 9. Bật backend với KAFKA_BROKERS=$LIST"
  DC up -d --force-recreate backend-1 backend-2
  DC exec -T backend-1 sh -c 'echo backend-1 KAFKA_BROKERS=$KAFKA_BROKERS'
fi
free -m | sed -n '1,2p'
echo "Xong. Nhớ: export COMPOSE_PROFILES=$PROFILES trước khi chạy t2-monitor-vm.sh."