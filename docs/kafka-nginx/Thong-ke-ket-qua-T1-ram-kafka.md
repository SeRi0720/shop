# Thống kê kết quả T1 (Kafka thuần): ảnh hưởng của RAM VM và số broker (hai lần đo)

Ngày đo: 06/12/2026, hai lần trên cùng một VM. Lần 1: 3 lượt `base` mỗi cấu hình (các cấu hình bắt đầu từ 11:09 đến 11:35, dữ liệu `T1-redo-output.zip`, thư mục `<cấu hình>_T1-redo`). Lần 2: 5 lượt `base` mỗi cấu hình (bắt đầu từ 15:42 đến 16:06, dữ liệu `T1_redo_p2.zip`, thư mục `<cấu hình>_T1-redo5`). Tên cấu hình theo dạng `<RAM>G-<số broker>B`, ví dụ `6G-2B` là VM 6 GB RAM chạy 2 broker.

Số liệu báo cáo chính là trung vị của 8 lượt (3 của lần 1 và 5 của lần 2) cho mỗi cấu hình, giữ nguyên lượt `r1`. Kết quả khi bỏ `r1` (6 lượt) đi kèm như kiểm tra độ nhạy (mục 6).

## 1. Phạm vi và phương pháp

Đo khả năng tải thuần của Kafka (kịch bản T1), không qua ứng dụng, trên một VM 4 vCPU. Mỗi cấu hình dựng cluster mới với volume trống, tắt web, backend, postgres, redis (chỉ còn đúng số broker), chờ 30 giây rồi chạy 1 lượt `warmup` và các lượt `base`.

| Tham số                       | Giá trị                                                                                         |
| ----------------------------- | ----------------------------------------------------------------------------------------------- |
| Số bản ghi mỗi lượt `base`    | 2000000 (`warmup`: 500000, không tính vào kết quả)                                              |
| Kích thước bản ghi, partition | 260 B, 3 partition                                                                              |
| Producer                      | `acks=all`, `enable.idempotence=true`, `linger.ms=0`, `batch.size=16384`, tốc độ không giới hạn |
| Công cụ đo                    | `kafka-producer-perf-test` trong container tạm (`-m 512m`, heap 256M), chạy cùng VM với broker  |
| Broker                        | `apache/kafka:4.4.0`, heap 512M, `mem_limit` 1g mỗi broker                                      |
| Số lượt `base`                | **Lần 1: 3. Lần 2: 5.** Đây là điểm khác duy nhất giữa hai lần                                  |
| RF, min ISR                   | RF bằng số broker; `min.insync.replicas` là 1, 1, 2 cho 1, 2, 3 broker                          |

Điều kiện từng cấu hình (lần 1 / lần 2):

| Cấu hình | RAM VM (total) | available lúc bắt đầu | Swap đã dùng lúc bắt đầu | Số broker |  RF | min ISR | Giờ bắt đầu   |
| -------- | -------------: | --------------------: | -----------------------: | --------: | --: | ------: | ------------- |
| 2G-1B    |        1594 MB |          663 / 681 MB |            38.5M / 56.3M |         1 |   1 |       1 | 11:09 / 15:42 |
| 4G-2B    |        3350 MB |        1837 / 1847 MB |                 4K / 28K |         2 |   2 |       1 | 11:19 / 15:51 |
| 6G-1B    |        5360 MB |        4255 / 4256 MB |                  0B / 0B |         1 |   1 |       1 | 11:30 / 16:00 |
| 6G-2B    |        5360 MB |        3823 / 3797 MB |                  0B / 0B |         2 |   2 |       1 | 11:32 / 16:03 |
| 6G-3B    |        5360 MB |        3388 / 3404 MB |                  0B / 0B |         3 |   3 |       2 | 11:35 / 16:06 |

Tham số kernel giống nhau ở mọi cấu hình: `vm.dirty_background_ratio=10`, `vm.dirty_ratio=20`, `vm.dirty_expire_centisecs=3000`, `vm.dirty_writeback_centisecs=500`.

Tính hợp lệ (cả hai lần, 10 cluster): đều báo `ĐẠT` (đủ replica và ISR theo RF), `OOMKilled=false` và `RestartCount=0` ở mọi broker, `dmesg` không có dòng oom mới (0 trước, 0 sau), và sau mỗi cấu hình chỉ còn 4 topic của ứng dụng cùng `__consumer_offsets`.

## 2. Kết quả khả năng tải

### 2.1 Tổng hợp hai lần (số báo cáo chính)

| Cấu hình | Số lượt | Trung vị (nghìn msg/s) | min-max     | Trung vị, bỏ `r1` (6 lượt) | min-max, bỏ `r1` | MB/s×RF (trung vị) | p99 trung vị (ms) |
| -------- | ------: | ---------------------: | ----------- | -------------------------: | ---------------- | -----------------: | ----------------: |
| 2G-1B    |       8 |                **460** | 323k - 519k |                        479 | 400k - 519k      |              114.0 |               364 |
| 4G-2B    |       8 |                **201** | 133k - 231k |                        207 | 184k - 231k      |               99.9 |              1024 |
| 6G-1B    |       8 |                **380** | 223k - 479k |                        391 | 361k - 479k      |               94.1 |               952 |
| 6G-2B    |       8 |                **177** | 111k - 225k |                        180 | 160k - 225k      |               87.8 |              1574 |
| 6G-3B    |       8 |                **132** | 83k - 151k  |                        133 | 129k - 151k      |               98.2 |              1903 |

`MB/s×RF` là MB/s của producer nhân RF, tức tổng khối lượng ghi vào các broker. Cột "bỏ `r1`" gồm các lượt `r2` trở đi (2 của lần 1 và 4 của lần 2).

### 2.2 So sánh hai lần

| Cấu hình | Lần 1: trung vị (min-max) | Lần 2: trung vị (min-max) | Lần 2 so với lần 1 |
| -------- | ------------------------- | ------------------------- | -----------------: |
| 2G-1B    | 440k (323k - 479k)        | 479k (374k - 519k)        |                +9% |
| 4G-2B    | 219k (144k - 231k)        | 198k (133k - 209k)        |               -10% |
| 6G-1B    | 372k (223k - 387k)        | 395k (277k - 479k)        |                +6% |
| 6G-2B    | 175k (111k - 180k)        | 180k (124k - 225k)        |                +3% |
| 6G-3B    | 134k (90k - 140k)         | 132k (83k - 151k)         |                -2% |

Trung vị hai lần lệch nhau từ -10% đến +9%, cùng thứ tự các cấu hình. Hai lần là hai bản sao của cùng quy trình, và khoảng lệch này cho biết ngưỡng nhiễu: chênh lệch giữa hai cấu hình nhỏ hơn khoảng 10-15% không nên coi là khác biệt thật.

## 3. Ảnh hưởng của số broker

| Cấu hình (6 GB) | Trung vị 8 lượt (nghìn msg/s) | Tỉ lệ so với 1 broker | Kỳ vọng 1/RF | Ghi đĩa mỗi lượt (MB) | CPU rảnh  | p99 trung vị (ms) |
| --------------- | ----------------------------: | --------------------: | -----------: | --------------------- | --------- | ----------------: |
| 6G-1B           |                           380 |                  1.00 |         1.00 | 410 - 518             | 20% - 34% |               952 |
| 6G-2B           |                           177 |                  0.47 |         0.50 | 934 - 1020            | 17% - 26% |              1574 |
| 6G-3B           |                           132 |                  0.35 |         0.33 | 1393 - 1580           | 10% - 20% |              1903 |

Nguyên nhân:

- Topic có RF bằng số broker và producer dùng `acks=all`, nên mỗi bản ghi phải được ghi ở 2 hoặc 3 broker. Tổng ghi đĩa mỗi lượt xấp xỉ 0.5 GB nhân RF (410-570 MB ở 1 broker, 840-1080 MB ở 2 broker, 1390-1580 MB ở 3 broker).
- Mọi broker và producer dùng chung 4 vCPU, một đĩa ảo và một mạng ảo. `MB/s×RF` gần như không đổi (88-114 MB/s): VM có trần tổng khoảng 100 MB/s cho việc ghi log, và thêm broker chỉ chia nhỏ trần đó.
- Ở 2-3 broker, CPU toàn VM chỉ còn rảnh 10-28% (gồm cả CPU của producer), nên VM gần như hết CPU.
- Leader phải chờ follower fetch xong mới ack (3 broker còn `min.insync.replicas=2`). Producer idempotent giữ tối đa 5 batch đang bay, batch chỉ 16 KB, nên độ trễ ack tăng thì msg/s giảm. p99 tăng theo RF.

Vì RF bằng số broker, đợt đo không tách được phần giảm do thêm broker với phần giảm do thêm bản sao.

Mức chắc: cao. 1 broker so với 2 broker khác nhau rõ (p < 0.001), và lần 2 đã tách được 2 broker với 3 broker (p = 0.038 khi gộp, 0.002 khi bỏ `r1`), điều mà lần 1 chưa làm được.

## 4. Ảnh hưởng của RAM VM

Chênh lệch msg/s giữa RAM nhỏ hơn và RAM lớn hơn ở cùng số broker (trung vị; p là kiểm định hoán vị hai phía, xem mục 8):

| So sánh                | Lần 1 (3 lượt) |   Lần 2 (5 lượt) |       Gộp 8 lượt | Gộp, bỏ `r1` (6 lượt) |
| ---------------------- | -------------: | ---------------: | ---------------: | --------------------: |
| 1 broker: 2G so với 6G |           +18% | +21% (p = 0.151) | +21% (p = 0.050) |      +23% (p = 0.015) |
| 2 broker: 4G so với 6G |           +26% | +10% (p = 1.000) | +14% (p = 0.279) |      +15% (p = 0.180) |

- **1 broker:** 2G nhanh hơn 6G khoảng 18% (lần 1) và 21% (lần 2), p ≈ 0.05 khi gộp (0.015 khi bỏ `r1`).
- **2 broker:** lần 1 là +26% nhưng lần 2 chỉ +10% (p = 1.0). Gộp lại +14%, p = 0.28. Không đủ bằng chứng; chênh lệch lần 1 có thể chủ yếu là nhiễu.
- Mốc cũ `4G-1B` (387k, tuần 12, khác phiên đo) nằm giữa 2G và 6G nhưng sát 6G.

Số liệu hệ thống trong lúc chạy (từ `vmstat 1` và `/proc/meminfo`, mỗi giây; khoảng min-max của các lượt trong từng lần):

| Cấu hình | Lần | iowait TB (%) | Số giây wa ≥ 10% mỗi lượt | Dirty đỉnh (MB) | CPU rảnh (%) | Ghi đĩa mỗi lượt (MB) | Swap in+out (MB) | available thấp nhất (MB) |
| -------- | --- | ------------: | ------------------------: | --------------: | -----------: | --------------------: | ---------------: | -----------------------: |
| 2G-1B    | 1   |           0-1 |                       0-0 |           35-49 |        18-25 |               419-571 |            2-126 |                  325-530 |
| 2G-1B    | 2   |           0-1 |                       0-0 |           42-52 |        16-25 |               454-513 |             4-52 |                  431-487 |
| 4G-2B    | 1   |           0-0 |                       0-0 |         137-158 |        14-28 |              847-1005 |             2-18 |                1280-1540 |
| 4G-2B    | 2   |           0-1 |                       0-1 |         139-167 |        14-28 |              843-1083 |             0-55 |                1195-1509 |
| 6G-1B    | 1   |           3-6 |                       1-2 |         130-185 |        26-34 |               410-485 |              0-2 |                3581-3777 |
| 6G-1B    | 2   |           0-6 |                       0-2 |          56-194 |        20-27 |               439-518 |              0-2 |                3660-3792 |
| 6G-2B    | 1   |           1-4 |                       1-2 |         133-210 |        17-24 |              948-1020 |              0-5 |                3028-3160 |
| 6G-2B    | 2   |           0-6 |                       0-2 |         115-233 |        19-26 |               934-995 |              0-0 |                3076-3283 |
| 6G-3B    | 1   |           0-4 |                       0-2 |         252-282 |        10-20 |             1394-1526 |              0-0 |                2548-2712 |
| 6G-3B    | 2   |           0-5 |                       0-3 |         141-283 |        11-16 |             1393-1580 |              0-0 |                2498-2827 |

Quan sát:

- **6G-1B và 6G-2B:** ở lần 1, đĩa không ghi trong khoảng 3 giây đầu rồi xả dồn 184-198 MB/s, iowait lên 15-19% đúng các giây đó và CPU rảnh tăng lên 39-56%. Ở lần 2 hiện tượng yếu hơn: iowait trung bình 0-6%, và chỉ 6 trong 10 lượt có giây iowait từ 10% trở lên.
- **2G-1B:** ở cả hai lần, đĩa ghi liên tục, iowait 0-1%, không có giây nào iowait từ 10% trở lên, Dirty đỉnh chỉ 35-52 MB, CPU bận hơn.
- **Trong cùng một cấu hình, lượt có iowait cao thường chậm hơn.** Ở lần 2, 6G-1B: `r1` (iowait 6%) đạt 277k và `r2` (5%) đạt 361k, còn `r3` (0%) đạt 479k. 6G-2B: `r2`, `r3` (6%, 5%) đạt 160k, 180k, còn `r4`, `r5` (1%, 0%) đạt 215k, 225k. Tính trên 40 lượt, tương quan hạng (Spearman) giữa msg/s đã chuẩn hóa theo cấu hình và iowait trung bình là -0.38 (p ≈ 0.02), và -0.47 (p ≈ 0.02) nếu chỉ tính 24 lượt 6 GB. Riêng 16 lượt 1 broker là -0.45 nhưng p ≈ 0.08, chưa đủ chắc. Đây là tương quan, không chứng minh nhân quả.
- **Swap không phải nguyên nhân.** VM 2 GB có dùng swap (38.5 MB và 56.3 MB trước khi đo, tối đa 126 MB trao đổi trong một lượt) nhưng vẫn nhanh nhất. Heap broker cố định 512M nên áp lực RAM không làm Kafka chậm theo cách đó.

Giả thuyết giải thích (chưa chứng minh): ngưỡng dirty page của kernel tính theo phần trăm bộ nhớ khả dụng. RAM nhỏ thì kernel ghi xuống đĩa sớm và đều, RAM lớn thì gom nhiều dữ liệu hơn rồi xả một cục, làm tiến trình ghi bị chặn trong các giây xả, và những lượt bị chặn thì chậm. Điểm chưa khớp: Dirty đỉnh chỉ khoảng 190-280 MB ở 6 GB, thấp hơn 10% của khoảng 4 GB khả dụng (khoảng 400 MB). Có thể còn yếu tố khác (giới hạn bộ nhớ 1 GiB của container broker, hoặc cách VMware cấp bộ nhớ); số liệu hiện có không phân biệt được.

Mức chắc: **trung bình ở 1 broker, chưa xác nhận ở 2 broker.** Ở 1 broker hướng khác biệt lặp lại ở hai lần, có khác biệt về iowait và Dirty đi kèm, nhưng p ≈ 0.05 chỉ ở ngưỡng biên. Cả hai lần đều đo theo thứ tự 2 GB, 4 GB, 6 GB nên RAM và thứ tự đo trùng nhau.

## 5. Khởi động và biến thiên giữa các lượt

| Cấu hình | r1 / trung vị, lần 1 | r1 / trung vị, lần 2 |
| -------- | -------------------: | -------------------: |
| 2G-1B    |                 0.73 |                 0.78 |
| 4G-2B    |                 0.66 |                 0.67 |
| 6G-1B    |                 0.60 |                 0.70 |
| 6G-2B    |                 0.64 |                 0.69 |
| 6G-3B    |                 0.67 |                 0.63 |

- Lượt `r1` thấp hơn trung vị của cấu hình đó ở cả 10 bộ dữ liệu (0.60-0.78), nên đây là hiện tượng nhất quán. Nhiều khả năng broker và producer JVM chưa nóng, vì `warmup` 500000 bản ghi chỉ chạy khoảng 1-2 giây. Đây là suy luận, chưa kiểm tra.
- Sau `r1` vẫn còn biến thiên lớn. Ở lần 2, so trung bình `r4`-`r5` với `r2`-`r3`: 2G-1B +14%, 4G-2B -8%, 6G-1B -4%, 6G-2B +29%, 6G-3B +8%. Chiều thay đổi không đồng nhất, nên không kết luận được là broker còn "nóng dần" ở các lượt sau.
- Hệ số biến thiên của 8 lượt mỗi cấu hình là 14-22%. Đây là lý do cần nhiều lượt và lý do chênh lệch dưới 10-15% không đáng tin. Phiên 3 lượt của lần 1 đã đánh giá thấp biến thiên này vì `r2`, `r3` ở đó gần nhau do trùng hợp.

## 6. Giữ hay bỏ `r1`

|                                                              |           Giữ `r1` (8 lượt) |            Bỏ `r1` (6 lượt) |
| ------------------------------------------------------------ | --------------------------: | --------------------------: |
| Trung vị 2G-1B / 4G-2B / 6G-1B / 6G-2B / 6G-3B (nghìn msg/s) | 460 / 201 / 380 / 177 / 132 | 479 / 207 / 391 / 180 / 133 |
| 2G so với 6G-1B                                              |            +21% (p = 0.050) |            +23% (p = 0.015) |
| 4G-2B so với 6G-2B                                           |            +14% (p = 0.279) |            +15% (p = 0.180) |
| 2 broker so với 1 broker (6 GB)                              |            0.47 (p < 0.001) |            0.46 (p = 0.002) |
| 3 broker so với 2 broker (6 GB)                              |            0.75 (p = 0.038) |            0.74 (p = 0.002) |

Bỏ `r1` làm trung vị lệch tối đa 4% và các tỉ lệ gần như trùng nhau; kết luận không đổi. Lượt `r1` được giữ trong số liệu thô và số chính. Khi so sánh theo quy tắc "dải min-max không chồng nhau", dùng dải của các lượt `r2` trở đi, vì dải gồm `r1` quá rộng.

## 7. Kết luận

1. Trên một VM 4 vCPU dùng chung, tăng số broker làm giảm khả năng tải: msg/s xấp xỉ 1/RF: 380k, 177k, 132k ở 1, 2, 3 broker (6 GB), và p99 tăng từ khoảng 1 s lên gần 2 s. Mỗi bản ghi được ghi RF lần trên cùng CPU, đĩa và mạng của VM, trong khi tổng thông lượng ghi bị trần khoảng 100 MB/s. Kết luận chắc, được cả hai lần xác nhận.
2. Số liệu không ủng hộ nhận định "thêm broker thì tăng tải" ở môi trường một VM. Cấu hình 2 và 3 broker chỉ nên đọc là cluster để kiểm tra tính sẵn sàng, không phải để mở rộng tải.
3. RAM VM lớn hơn không làm Kafka nhanh hơn trong T1. Ở 1 broker, 2G cao hơn 6G khoảng 21% (p ≈ 0.05), kèm iowait và Dirty thấp hơn. Ở 2 broker chưa xác nhận (+14% khi gộp, p = 0.28; lần 2 riêng +10%). Ghi là quan sát ở 1 broker; cơ chế (ghi đĩa dồn cục khi RAM lớn) là giả thuyết, được ủng hộ bởi tương quan giữa iowait và msg/s trong từng lượt nhưng chưa được chứng minh.
4. Độ tái lập: trung vị hai lần lệch -10% đến +9%, và biến thiên giữa các lượt là 14-22%. Chênh lệch nhỏ hơn khoảng 10-15% giữa hai cấu hình không nên coi là khác biệt thật.
5. Khi báo cáo, ghi trung vị 8 lượt kèm min-max, kèm dòng kiểm tra bỏ `r1`, và nêu hạn chế ở mục 8.

## 8. Hạn chế

- Mỗi lượt kéo dài 4-24 giây; `vmstat` chỉ có vài chục mẫu mỗi lượt.
- Producer chạy cùng VM với broker, nên các con số gồm cả ảnh hưởng CPU của producer.
- Hai lần không cùng số lượt (3 và 5), nên khi gộp, lần 2 chiếm tỉ trọng lớn hơn ở các lượt về sau của mỗi cluster.
- Cả hai lần đều đo theo thứ tự 2 GB, 4 GB, 6 GB trong cùng một ngày, trên cùng VM và host. Gộp hai lần không loại được ảnh hưởng của thứ tự đo hay trạng thái host lên so sánh RAM.
- Các lượt trong cùng một cluster không độc lập hoàn toàn (cùng log, cùng JVM). Kiểm định hoán vị coi chúng là độc lập nên p-value hơi lạc quan; coi p ≈ 0.05 là gợi ý, không phải bằng chứng chắc.
- Mốc `4G-1B` là số của tuần 12, không đo lại trong hai lần này, nên so với nó là so khác phiên.
- VM 2 GB chạy sát giới hạn bộ nhớ (`available` thấp nhất 325 MB ở lần 1 và 431 MB ở lần 2, có dùng swap). Không có OOM nên kết quả hợp lệ, nhưng cần ghi rõ khi trích dẫn.
- CPU của `docker stats` chỉ có 2-4 mẫu mỗi lượt (lấy mẫu cách nhau khoảng 2 giây), nên không dùng; số CPU trong tài liệu này lấy từ `vmstat`.
- File `*.cons` (consumer) chưa được phân tích và không có trong thống kê này.
- Cơ chế gây khác biệt theo RAM (mục 4) chưa được chứng minh.

## Phụ lục A. Kết quả producer từng lượt

| Lần | Cấu hình | Lượt |  msg/s |  MB/s | p50 (ms) | p95 (ms) | p99 (ms) | max (ms) |
| --- | -------- | ---- | -----: | ----: | -------: | -------: | -------: | -------: |
| 1   | 2G-1B    | r1   | 322893 |  80.1 |      263 |      682 |      753 |      777 |
| 1   | 2G-1B    | r2   | 440141 | 109.1 |      196 |      326 |      384 |      398 |
| 1   | 2G-1B    | r3   | 479042 | 118.8 |      175 |      326 |      343 |      355 |
| 1   | 4G-2B    | r1   | 144446 |  35.8 |      566 |     2324 |     2871 |     3006 |
| 1   | 4G-2B    | r2   | 219346 |  54.4 |      478 |      695 |      807 |      864 |
| 1   | 4G-2B    | r3   | 231294 |  57.4 |      467 |      639 |      710 |      728 |
| 1   | 6G-1B    | r1   | 222941 |  55.3 |      490 |      939 |      998 |     1087 |
| 1   | 6G-1B    | r2   | 386997 |  96.0 |      206 |      875 |      905 |      923 |
| 1   | 6G-1B    | r3   | 372024 |  92.2 |      167 |     1099 |     1218 |     1226 |
| 1   | 6G-2B    | r1   | 110932 |  27.5 |     1047 |     1703 |     1850 |     1909 |
| 1   | 6G-2B    | r2   | 174688 |  43.3 |      554 |     1240 |     1464 |     1580 |
| 1   | 6G-2B    | r3   | 179517 |  44.5 |      519 |     1277 |     1513 |     1603 |
| 1   | 6G-3B    | r1   |  89562 |  22.2 |     1010 |     2927 |     3213 |     3450 |
| 1   | 6G-3B    | r2   | 140203 |  34.8 |      712 |     1645 |     1711 |     1764 |
| 1   | 6G-3B    | r3   | 133914 |  33.2 |      815 |     1637 |     1825 |     1884 |
| 2   | 2G-1B    | r1   | 373552 |  92.6 |      232 |      531 |      558 |      586 |
| 2   | 2G-1B    | r2   | 479272 | 118.8 |      173 |      316 |      340 |      352 |
| 2   | 2G-1B    | r3   | 399521 |  99.1 |      174 |      590 |      706 |      720 |
| 2   | 2G-1B    | r4   | 479731 | 119.0 |      148 |      318 |      340 |      345 |
| 2   | 2G-1B    | r5   | 518941 | 128.7 |      107 |      295 |      340 |      351 |
| 2   | 4G-2B    | r1   | 132926 |  33.0 |      616 |     1988 |     2609 |     2775 |
| 2   | 4G-2B    | r2   | 209096 |  51.9 |      498 |      821 |      910 |      938 |
| 2   | 4G-2B    | r3   | 204353 |  50.7 |      508 |      740 |      964 |     1005 |
| 2   | 4G-2B    | r4   | 183520 |  45.5 |      565 |      897 |     1083 |     1177 |
| 2   | 4G-2B    | r5   | 198472 |  49.2 |      513 |      955 |     1129 |     1154 |
| 2   | 6G-1B    | r1   | 276587 |  68.6 |      301 |     1014 |     1125 |     1177 |
| 2   | 6G-1B    | r2   | 360685 |  89.4 |      118 |     1246 |     1335 |     1362 |
| 2   | 6G-1B    | r3   | 478927 | 118.8 |      164 |      446 |      459 |      463 |
| 2   | 6G-1B    | r4   | 394789 |  97.9 |      186 |      618 |      643 |      660 |
| 2   | 6G-1B    | r5   | 408914 | 101.4 |      182 |      833 |      859 |      868 |
| 2   | 6G-2B    | r1   | 124154 |  30.8 |      904 |     1554 |     1695 |     1753 |
| 2   | 6G-2B    | r2   | 159910 |  39.6 |      590 |     1565 |     1634 |     1664 |
| 2   | 6G-2B    | r3   | 179824 |  44.6 |      488 |     1439 |     1641 |     1678 |
| 2   | 6G-2B    | r4   | 215123 |  53.3 |      503 |      720 |      756 |      779 |
| 2   | 6G-2B    | r5   | 224820 |  55.8 |      485 |      674 |      698 |      729 |
| 2   | 6G-3B    | r1   |  83012 |  20.6 |      951 |     3503 |     4339 |     4483 |
| 2   | 6G-3B    | r2   | 129383 |  32.1 |      807 |     1752 |     1907 |     1964 |
| 2   | 6G-3B    | r3   | 132266 |  32.8 |      716 |     2008 |     2290 |     2455 |
| 2   | 6G-3B    | r4   | 151252 |  37.5 |      717 |     1094 |     1325 |     1453 |
| 2   | 6G-3B    | r5   | 131640 |  32.6 |      805 |     1559 |     1899 |     1998 |

## Phụ lục B. Số liệu hệ thống từng lượt

`CPU bận`, `CPU rảnh`, `iowait TB` là trung bình các giây giữa lượt (bỏ giây đầu và cuối); `Số giây` là số dòng `vmstat` của lượt.

| Lần | Lượt     | Số giây | Ghi đĩa (MB) | Ghi đĩa đỉnh (MB/s) | Swap (MB) | CPU bận | CPU rảnh | iowait TB | Số giây wa ≥ 10% | Dirty đỉnh (MB) | available min (MB) |
| --- | -------- | ------: | -----------: | ------------------: | --------: | ------: | -------: | --------: | ---------------: | --------------: | -----------------: |
| 1   | 2G-1B-r1 |       8 |          436 |                 175 |        25 |     81% |      18% |        0% |                0 |              35 |                325 |
| 1   | 2G-1B-r2 |       7 |          571 |                 216 |       126 |     76% |      23% |        1% |                0 |              49 |                530 |
| 1   | 2G-1B-r3 |       6 |          419 |                 174 |         2 |     75% |      25% |        0% |                0 |              40 |                497 |
| 1   | 4G-2B-r1 |      16 |          924 |                 172 |         4 |     86% |      14% |        0% |                0 |             137 |               1280 |
| 1   | 4G-2B-r2 |      11 |          847 |                 263 |         2 |     74% |      26% |        0% |                0 |             146 |               1517 |
| 1   | 4G-2B-r3 |      11 |         1005 |                 201 |        18 |     72% |      28% |        0% |                0 |             158 |               1540 |
| 1   | 6G-1B-r1 |      11 |          485 |                 182 |         0 |     68% |      28% |        3% |                1 |             130 |               3777 |
| 1   | 6G-1B-r2 |       7 |          410 |                 184 |         0 |     70% |      26% |        3% |                1 |             180 |               3755 |
| 1   | 6G-1B-r3 |       8 |          458 |                 198 |         2 |     60% |      34% |        6% |                2 |             185 |               3581 |
| 1   | 6G-2B-r1 |      20 |          957 |                 168 |         0 |     82% |      17% |        1% |                1 |             133 |               3160 |
| 1   | 6G-2B-r2 |      14 |         1020 |                 250 |         0 |     73% |      24% |        4% |                2 |             210 |               3028 |
| 1   | 6G-2B-r3 |      13 |          948 |                 196 |         5 |     78% |      20% |        2% |                1 |             162 |               3121 |
| 1   | 6G-3B-r1 |      25 |         1498 |                 289 |         0 |     88% |      10% |        2% |                2 |             282 |               2630 |
| 1   | 6G-3B-r2 |      16 |         1526 |                 385 |         0 |     76% |      20% |        4% |                2 |             275 |               2712 |
| 1   | 6G-3B-r3 |      17 |         1394 |                 355 |         0 |     85% |      15% |        0% |                0 |             252 |               2548 |
| 2   | 2G-1B-r1 |       8 |          501 |                 202 |         9 |     82% |      18% |        0% |                0 |              46 |                432 |
| 2   | 2G-1B-r2 |       7 |          511 |                 168 |         6 |     84% |      16% |        0% |                0 |              43 |                431 |
| 2   | 2G-1B-r3 |       7 |          513 |                 198 |        52 |     79% |      20% |        1% |                0 |              42 |                438 |
| 2   | 2G-1B-r4 |       6 |          454 |                 191 |         4 |     76% |      24% |        0% |                0 |              43 |                475 |
| 2   | 2G-1B-r5 |       6 |          498 |                 204 |        11 |     74% |      25% |        0% |                0 |              52 |                487 |
| 2   | 4G-2B-r1 |      17 |          864 |                 150 |         0 |     85% |      14% |        1% |                1 |             145 |               1195 |
| 2   | 4G-2B-r2 |      12 |          843 |                 246 |        16 |     80% |      20% |        0% |                0 |             153 |               1479 |
| 2   | 4G-2B-r3 |      12 |         1032 |                 207 |        20 |     72% |      28% |        0% |                0 |             153 |               1509 |
| 2   | 4G-2B-r4 |      13 |         1083 |                 214 |        55 |     73% |      27% |        0% |                0 |             139 |               1498 |
| 2   | 4G-2B-r5 |      12 |          972 |                 223 |         6 |     79% |      21% |        0% |                0 |             167 |               1475 |
| 2   | 6G-1B-r1 |       9 |          439 |                 162 |         0 |     68% |      27% |        6% |                2 |             133 |               3792 |
| 2   | 6G-1B-r2 |       8 |          518 |                 155 |         0 |     68% |      27% |        5% |                1 |             114 |               3768 |
| 2   | 6G-1B-r3 |       6 |          455 |                 193 |         2 |     78% |      22% |        0% |                0 |              56 |               3729 |
| 2   | 6G-1B-r4 |       7 |          487 |                 304 |         0 |     79% |      20% |        2% |                0 |             177 |               3660 |
| 2   | 6G-1B-r5 |       7 |          445 |                 221 |         0 |     71% |      27% |        2% |                1 |             194 |               3708 |
| 2   | 6G-2B-r1 |      18 |          934 |                 242 |         0 |     79% |      19% |        2% |                1 |             228 |               3100 |
| 2   | 6G-2B-r2 |      15 |          990 |                 199 |         0 |     67% |      26% |        6% |                2 |             166 |               3076 |
| 2   | 6G-2B-r3 |      13 |          945 |                 254 |         0 |     73% |      23% |        5% |                1 |             233 |               3213 |
| 2   | 6G-2B-r4 |      12 |          952 |                 219 |         0 |     75% |      24% |        1% |                0 |             115 |               3283 |
| 2   | 6G-2B-r5 |      11 |          995 |                 284 |         0 |     74% |      26% |        0% |                0 |             177 |               3258 |
| 2   | 6G-3B-r1 |      27 |         1580 |                 284 |         0 |     84% |      11% |        5% |                3 |             283 |               2657 |
| 2   | 6G-3B-r2 |      18 |         1393 |                 314 |         0 |     86% |      14% |        0% |                0 |             234 |               2561 |
| 2   | 6G-3B-r3 |      17 |         1425 |                 320 |         0 |     84% |      16% |        0% |                0 |             261 |               2498 |
| 2   | 6G-3B-r4 |      16 |         1424 |                 280 |         0 |     85% |      15% |        0% |                0 |             141 |               2827 |
| 2   | 6G-3B-r5 |      18 |         1576 |                 254 |         0 |     84% |      16% |        0% |                0 |             257 |               2552 |
