# L3. Lý do chọn thư viện client Kafka

> Trả lời câu hỏi 1 của GVHD: **"Kafka triển khai bằng thư viện nào?"**
> Bản chốt, ngày 25/11/2026. Đã đối chiếu `README.md`, `SECURITY.md`, `INTRODUCTION.md`, `MIGRATION.md`, `CHANGELOG.md` trên nhánh `master` của `confluentinc/confluent-kafka-javascript` (commit `8bb7736`, 24/11/2026) và gói npm 1.11.0. Số liệu phát hành lấy từ npm registry trong ngày 25/11/2026; mục 12 có lệnh để kiểm lại.
> Phần lập luận "vì sao chọn" được dựng từ bằng chứng hiện có, không phải từ biên bản lúc chọn (quyết định 3, tuần 9). Trước khi đưa vào báo cáo, đối chiếu với lý do thực tế của bạn lúc đó và sửa chỗ nào lệch.

## 1. Trả lời ngắn

- **Thư viện:** `@confluentinc/kafka-javascript` **1.11.0**, ghim đúng phiên bản (không dấu `^`) trong `backend/package.json`. Đây là binding Node.js bọc **librdkafka**, thư viện C/C++ do Confluent duy trì; bản 1.11.0 đi kèm librdkafka **2.16.0** (đã kiểm bằng `librdkafkaVersion`).
- **API đang dùng:** "promisified" kiểu KafkaJS (`producer.send`, `consumer.run({ eachMessage })`, `admin.createTopics`).
- **Ba lý do chính:**
  1. Còn được phát hành đều: 7 bản ổn định trong 2026 (05/01 đến 07/10). `kafkajs` có bản cuối ngày 27/02/2023; `node-rdkafka` có bản cuối ngày 03/12/2025 và chưa có bản nào trong 2026.
  2. Do Confluent duy trì và có hỗ trợ thương mại theo tài liệu của hãng; lõi giao thức là librdkafka dùng chung với các client C, Python, Go, .NET của Confluent.
  3. Cài bằng binary dựng sẵn (không cần biên dịch C++) và có API promise, nên code nghiệp vụ không phải viết theo callback.
- **Cô lập:** chỉ `backend/src/kafka/kafka.client.ts` import thư viện (kiểm bằng `grep`, mục 8).
- **Hai ứng viên bị loại:** `kafkajs` vì hết người bảo trì; `node-rdkafka` vì chỉ có API callback, phải biên dịch từ mã nguồn khi cài, và đã có người kế thừa là chính thư viện Confluent.

## 2. Thư viện nằm ở đâu trong repo

| Vị trí                                                  | Vai trò                                                                                                                                                                                                                                                                                                                                                                |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `backend/package.json`                                  | `"@confluentinc/kafka-javascript": "1.11.0"`, ghim đúng; `package-lock.json` ghi `hasInstallScript: true`, `engines.node >= 18`.                                                                                                                                                                                                                                       |
| `backend/src/kafka/kafka.client.ts` (108 dòng)          | File duy nhất import thư viện. Tạo `Kafka`; producer `idempotent: true`, `acks: -1`, `allowAutoTopicCreation: false`; consumer `fromBeginning: true`, `autoCommit: true`; admin. Đưa log của thư viện về logger ứng dụng (chỉ từ mức WARN, mỗi thông điệp giống nhau tối đa 1 dòng/30 giây). `toIncoming` đổi message của thư viện thành kiểu thuần `IncomingMessage`. |
| `backend/src/kafka/kafka.service.ts`                    | Dùng `producer.connect/send/disconnect`, `consumer.connect/subscribe/run/disconnect`, `admin.createTopics`. `consumer.run({ eachMessage })` được gọi đúng một chỗ (dòng 202).                                                                                                                                                                                          |
| `kafka.service.spec.ts`, `notification.service.spec.ts` | `jest.mock('./kafka.client')`, nên Jest không nạp binary native và không cần broker.                                                                                                                                                                                                                                                                                   |
| `backend/Dockerfile`                                    | Tầng `runtime` chạy `npm ci --omit=dev` trên `node:24.22.1-trixie-slim`; binary của thư viện được tải trong bước này.                                                                                                                                                                                                                                                  |

## 3. Ba ứng viên

- **`kafkajs`:** cài lại toàn bộ giao thức Kafka bằng JavaScript thuần, không phụ thuộc mã native. Do tình nguyện viên viết. Bản 2.0.0 (05/2022) là bản major đầu tiên sau 4 năm.
- **`node-rdkafka` (Blizzard):** binding Node.js cho librdkafka. API theo kiểu callback, sự kiện và stream.
- **`@confluentinc/kafka-javascript`:** do Confluent phát hành; theo tài liệu của hãng, lõi lấy từ `node-rdkafka` (cũng dùng librdkafka), thêm giao diện promisified gần với KafkaJS để dễ chuyển từ KafkaJS sang. Có hai biến thể API: promisified và callback (tương thích `node-rdkafka`).

Số liệu đã kiểm ngày 25/11/2026:

| Hạng mục                         | `kafkajs`                          | `node-rdkafka`                                         | `@confluentinc/kafka-javascript`                                                                               |
| -------------------------------- | ---------------------------------- | ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| Bản mới nhất                     | 2.2.4 (27/02/2023)                 | 3.6.1 (03/12/2025)                                     | 1.11.0 (07/10/2026)                                                                                            |
| Tuổi bản mới nhất                | ~44,9 tháng (khoảng 3 năm 9 tháng) | ~11,7 tháng                                            | ~1,6 tháng                                                                                                     |
| Bản ổn định phát hành trong 2026 | 0                                  | 0                                                      | 7 (1.8.0, 1.8.2, 1.9.0, 1.9.1, 1.10.0, 1.10.1, 1.11.0)                                                         |
| Lõi giao thức                    | JS thuần                           | librdkafka 2.12.0                                      | librdkafka 2.16.0                                                                                              |
| Cách cài                         | Chỉ JS                             | `install` là `node-gyp rebuild`: biên dịch từ mã nguồn | `node-pre-gyp install --fallback-to-build`: tải binary dựng sẵn từ GitHub Releases, không có thì mới biên dịch |
| API                              | Promise                            | Callback, sự kiện, stream                              | Promisified (kiểu KafkaJS) và callback                                                                         |
| Kích thước gói (giải nén)        | 0,73 MB                            | 14,8 MB                                                | 14,7 MB                                                                                                        |
| `engines.node`                   | >= 14                              | >= 16                                                  | >= 18                                                                                                          |
| Kiểu TypeScript                  | `types/index.d.ts` đi kèm          | có `index.d.ts` đi kèm                                 | `index.d.ts` đi kèm                                                                                            |
| Giấy phép                        | MIT                                | MIT                                                    | MIT                                                                                                            |
| Hỗ trợ                           | Tình nguyện viên                   | Không rõ (chưa đọc issue tracker)                      | Hỗ trợ thương mại do Confluent cung cấp (theo tài liệu của hãng)                                               |

Không có cột "lượt tải npm": API thống kê lượt tải bị chặn trong môi trường tôi dùng để kiểm, nên độ phổ biến không được dùng làm tiêu chí.

## 4. Tiêu chí và cách chấm

| Tiêu chí                                                                                                | `kafkajs`                                     | `node-rdkafka`           | Confluent                                            | Căn cứ                                                                                                                                                                                                                                                                |
| ------------------------------------------------------------------------------------------------------- | --------------------------------------------- | ------------------------ | ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Bảo trì và hỗ trợ                                                                                    | Kém                                           | Trung bình               | Tốt                                                  | Mục 5-7                                                                                                                                                                                                                                                               |
| 2. Đủ tính năng đồ án cần (idempotent producer, `acks=-1`, header, key, consumer group, `createTopics`) | Có                                            | Chưa kiểm                | Có                                                   | Changelog `kafkajs` 2.0.0 (sửa số thứ tự cho idempotent producer); bảng migration của Confluent liệt kê `idempotent`, `acks`, và mã `lib/kafkajs/_producer.js` ánh xạ `idempotent` sang `enable.idempotence` của librdkafka; `node-rdkafka` tôi không đọc kỹ tài liệu |
| 3. Hiệu năng                                                                                            | Chưa đo                                       | Chưa đo                  | Chưa đo                                              | Không tự đo so sánh (mục 10). Hai thư viện native dùng chung lõi librdkafka; `kafkajs` chạy giao thức trên event loop của Node                                                                                                                                        |
| 4. API và TypeScript                                                                                    | Tốt (promise)                                 | Trung bình (callback)    | Tốt (promise)                                        | Mục 3                                                                                                                                                                                                                                                                 |
| 5. Cài đặt và đóng gói                                                                                  | Tốt (không native)                            | Kém (biên dịch)          | Khá (binary dựng sẵn, có phụ thuộc libc và ABI Node) | Mục 3, 6, 7                                                                                                                                                                                                                                                           |
| 6. Chi phí đổi thư viện sau này                                                                         | Thấp nếu đi từ Confluent (cùng hình dạng API) | Cao (khác hình dạng API) | Không áp dụng                                        | Mục 8                                                                                                                                                                                                                                                                 |

Kết luận: tiêu chí 1 và 5 loại `kafkajs` và `node-rdkafka` theo hai hướng khác nhau; Confluent là phương án duy nhất không bị loại ở tiêu chí nào. **Tiêu chí hiệu năng không phân biệt được ba thư viện trong đồ án này vì chưa có số đo so sánh.** Quyết định dựa vào bảo trì và độ dễ dùng, không dựa vào tốc độ.

## 5. Vì sao loại `kafkajs`

Bằng chứng:

1. **Bản cuối ngày 27/02/2023** (2.2.4, cũng là tag `latest` trên npm). Không có bản nào (stable hay beta) phát hành sau ngày đó; bản beta cuối `2.3.0-beta.3` ra cùng ngày.
2. **Người bảo trì chính đã nói thẳng là không còn đủ sức.** Issue `tulios/kafkajs#1603` ("Looking for maintainers", các bình luận sớm nhất tôi thấy đề ngày 30/08-01/09/2023): người bảo trì cho biết đã không chăm sóc dự án một hai năm, công ty của họ vẫn dùng nhưng bản thân không dùng, và kêu gọi người nhận bảo trì. Chuyển kho sang tổ chức riêng và cấp quyền publish chưa được xử lý xong trong các bình luận tôi đọc.
3. **Có lỗi hồi quy ở chính bản cuối.** Issue `#1556` báo CPU tăng khoảng 190% sau khi nâng lên 2.2.4; phản hồi trong issue chỉ tới thay đổi `#1532` (đưa vào ở 2.2.4) là nơi phát sinh. Vì bản stable mới nhất vẫn là 2.2.4, người cài từ npm không có bản phát hành sửa lỗi này (tôi chưa kiểm xem nhánh `master` đã sửa chưa).
4. **Dấu hiệu từ hệ sinh thái.** Issue `nestjs/nest#13223` (02/2024) đề nghị bỏ KafkaJS vì không còn được duy trì. Tôi chỉ dùng làm dấu hiệu, không dùng làm bằng chứng kỹ thuật.

Công bằng với `kafkajs`:

- Nó vẫn rất phổ biến và có lý do hợp lý để chọn: JS thuần, không mã native, cài đặt đơn giản, API đẹp. Chính Confluent chọn bắt chước API này.
- "Không có bản phát hành" không có nghĩa là hỏng. Với giao thức ổn định, một thư viện có thể chạy tốt nhiều năm. Rủi ro nằm ở chỗ khi gặp lỗi (như `#1556`) hoặc khi broker đổi hành vi thì không có ai sửa.
- **Chưa kiểm:** `kafkajs` 2.2.4 có chạy đúng với broker `apache/kafka:4.4.0` của đồ án hay không. Tôi không thử.
- Trong `#1603` có người đã đưa ra các bản fork do bên thứ ba duy trì. Tôi không đánh giá chúng; đưa một thư viện mới do cá nhân hoặc nhóm nhỏ duy trì vào đồ án thì rủi ro không thấp hơn.

## 6. Vì sao loại `node-rdkafka`

1. **Chỉ có API kiểu callback, sự kiện, stream.** Code nghiệp vụ của đồ án (`await producer.send`, `await consumer.run`) đang viết theo promise; dùng `node-rdkafka` phải viết thêm lớp bọc.
2. **Cài đặt biên dịch từ mã nguồn.** `package.json` của 3.6.1 khai `"install": "node-gyp rebuild"`, tức mỗi lần `npm ci` cần toolchain C++ và Python. Trong `backend/Dockerfile`, điều này kéo theo thêm công cụ build vào tầng cài đặt hoặc tầng build riêng.
   - Tôi có thử cài `node-rdkafka@3.6.1` trong môi trường của tôi: bước build dừng sớm vì không tải được header Node từ `nodejs.org` (mạng bị chặn). **Tôi không đo được thời gian biên dịch**; chỉ khẳng định về cách cài đặt qua script `install`.
3. **Nhịp phát hành thưa hơn.** Bản 3.6.1 (03/12/2025) gắn librdkafka 2.12.0, trong khi Confluent 1.11.0 gắn 2.16.0. Trong 2025 có 7 bản (3.3.0 đến 3.6.1); từ 03/12/2025 đến 25/11/2026 chưa có bản nào.
4. **Đã có người kế thừa.** Tài liệu của Confluent nói rõ lõi client của họ lấy từ `node-rdkafka`, và có hướng dẫn migration `node-rdkafka` sang client của Confluent. Lưu ý đúng phạm vi: hướng dẫn đó ghi chỉ cần đổi `import` khi đi từ `node-rdkafka` v2.18.0 trở xuống; từ các bản sau v2.18.0 (gồm dòng 3.x), API của `node-rdkafka` đã tách khỏi thư viện Confluent, nên chuyển từ 3.6.1 không phải là thay thế nguyên xi. Chọn `node-rdkafka` nghĩa là chọn bản đi trước, thiếu API promise.

Chưa kiểm: số issue mở, tốc độ phản hồi và người bảo trì hiện tại của `node-rdkafka`. Việc loại nó dựa vào API, cách cài và nhịp phát hành, không dựa vào chất lượng mã.

## 7. Vì sao chọn `@confluentinc/kafka-javascript`

Bằng chứng ủng hộ:

1. **Phát hành đều và đang hoạt động.** Từ `1.0.0` (16/12/2024) đến `1.11.0` (07/10/2026); 7 bản ổn định trong 2026. Các bản trước đó mang hậu tố `-devel` (ít nhất từ 02/2024) và `0.x`, cho thấy thư viện đi qua giai đoạn thử nghiệm trước khi ra 1.0.
2. **Lõi cập nhật theo librdkafka.** Bảng ánh xạ của Confluent: 1.0.0 dùng 2.6.1, 1.11.0 dùng 2.16.0. Đã kiểm trên gói cài thật: `librdkafkaVersion` trả `2.16.0`.
3. **Hỗ trợ thương mại** theo tài liệu của Confluent (không dùng trong đồ án, nhưng là bằng chứng thư viện có đơn vị chịu trách nhiệm).
4. **Cài đặt không cần biên dịch.** `npm i @confluentinc/kafka-javascript@1.11.0` trong môi trường của tôi (Linux glibc, Node 22) xong trong 3 giây, tạo ra file `.node` dựng sẵn; đây là con số tham khảo (mạng và máy khác với VM của đồ án), không phải số đo chính thức.
5. **Viết ít code.** Nhờ API promisified giống KafkaJS; `KafkaService` dùng `await` xuyên suốt.

Nhược điểm chấp nhận (cần nói thẳng với hội đồng):

| Nhược điểm                                                                    | Tác động tới đồ án                                                                                                                                                                                                                                                                                                                                                                     | Cách xử lý trong repo                                                                                                                                                                                                |
| ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Là binding native: phụ thuộc libc, ABI Node và nền tảng                       | Debian `trixie` (image backend) **không nằm** trong bảng nền tảng được hãng kiểm thử (Bullseye, Bookworm, Alpine 3.20+, AlmaLinux 9); hãng ghi các bản phân phối khác "có thể chạy" nhưng không kiểm thử binary                                                                                                                                                                        | Image backend dựng và chạy ở T1-T3 trên `trixie-slim` mà không lỗi nạp thư viện; `node-pre-gyp` có `--fallback-to-build` nếu không có binary phù hợp                                                                 |
| Tải binary từ GitHub Releases lúc `npm ci`                                    | Dựng image cần truy cập Internet; GitHub tắt hoặc chặn thì dựng lỗi                                                                                                                                                                                                                                                                                                                    | Chấp nhận (dựng image trên máy có mạng); ghi trong `docs/vm-setup.md` nếu chưa có                                                                                                                                    |
| API chỉ "tương thích" KafkaJS, không đồng nhất                                | Cấu hình bọc trong khối `kafkaJS: {}`; `acks`, `compression`, `timeout` đặt ở cấp producer thay vì từng lần `send`; chưa hỗ trợ partitioner tùy chỉnh và không hỗ trợ assignor tùy chỉnh; `consumer.stop()` chưa hỗ trợ nên phải `disconnect`; `eachBatch` mặc định tối đa 32 message (tài liệu migration tự mâu thuẫn: một dòng ghi 1, dòng khác ghi 32; repo không dùng `eachBatch`) | Đồ án không dùng các tính năng không hỗ trợ; `onApplicationShutdown` đã dùng `disconnect`                                                                                                                            |
| Bản 1.x còn đổi hành vi mặc định giữa các bản nhỏ                             | Ví dụ 1.11.0: `connect()` giờ tự thử lại tối đa `retry.retries` (mặc định 5) lần khi lỗi kết nối tạm thời, thay vì thất bại ngay lần đầu                                                                                                                                                                                                                                               | **Ghim đúng 1.11.0**; đọc changelog trước khi nâng cấp. Tôi chưa đo tác động tới `connectLoop` của `KafkaService` (vòng thử lại riêng); suy từ changelog                                                             |
| Librdkafka ghi nhiều dòng `Connection refused` khi broker tắt                 | Log tràn khi test failover                                                                                                                                                                                                                                                                                                                                                             | `makeLogger` ở `kafka.client.ts` chỉ cho qua WARN trở lên và giới hạn 1 dòng/30 giây cho thông điệp giống nhau. Logger tùy chỉnh là giao diện được tài liệu hỗ trợ (`info`, `warn`, `error`, `debug`, `setLogLevel`) |
| Chính sách hỗ trợ bảo mật chỉ phủ bản mới nhất                                | `SECURITY.md` ghi từ 1.0.0 chỉ bản mới nhất được hỗ trợ; ghim 1.11.0 nghĩa là bản vá bảo mật chỉ có khi nâng lên bản mới                                                                                                                                                                                                                                                               | Ghim để kiểm soát thay đổi, nhưng phải chủ động kiểm bản mới (lệnh ở mục 12) trước mỗi lần nộp hoặc triển khai                                                                                                       |
| Cộng đồng công khai không lớn                                                 | Trang GitHub ngày 25/11/2026: 304 sao, 45 fork, 79 issue mở, 34 PR mở; ít tài liệu và câu trả lời bên ngoài hơn một thư viện phổ biến lâu năm                                                                                                                                                                                                                                          | Dựa vào tài liệu chính thức của hãng (`MIGRATION.md`, `INTRODUCTION.md`) và đọc mã thư viện khi cần, như mục 9                                                                                                       |
| Một số tính năng còn "experimental" (tích hợp Schema Registry, `clusterId()`) | Không liên quan                                                                                                                                                                                                                                                                                                                                                                        | Không dùng                                                                                                                                                                                                           |

## 8. Cô lập client trong một file

**Cách làm:**

- Chỉ `kafka.client.ts` có dòng `import ... from '@confluentinc/kafka-javascript'`. Các file khác chỉ import **kiểu** từ `kafka.client` (`IncomingMessage`, `KafkaClient`, ...).
- `OrderService` chỉ biết interface `EventBus`; bản Kafka và bản giả trong test cùng implement.
- Test mock `./kafka.client`, nên Jest không nạp binary native và chạy được trên máy không có broker.

**Lợi ích:** thay đổi cách tạo client, cấu hình hoặc log chỉ sửa một chỗ; test không phụ thuộc mã native.

**Giới hạn cần nói thẳng:** `KafkaProducer`, `KafkaConsumer`, `KafkaAdmin` là type alias lấy từ `KafkaJS.Producer/Consumer/Admin` của thư viện, và `KafkaService` gọi đúng hình dạng API đó (`send`, `run`, `subscribe`, `createTopics`). Vì vậy:

- Đổi sang `kafkajs` gốc (cùng hình dạng API): dự kiến sửa chủ yếu `createKafkaClient` (bỏ khối `kafkaJS: {}`, đổi cách gắn logger) và các type alias; `KafkaService` gần như giữ nguyên. **Chưa thử.**
- Đổi sang `node-rdkafka` (khác hình dạng API): phải viết adapter trả về đối tượng có `send`/`run`/`subscribe`, tức không chỉ sửa một file. Câu "đổi client chỉ sửa file này" ở comment đầu `kafka.client.ts` đúng với client cùng hình dạng API KafkaJS, không đúng với mọi client.

## 9. Bốn phát hiện từ mã và tài liệu thư viện

Đọc trên gói `@confluentinc/kafka-javascript@1.11.0` đã tải về, đối chiếu với `MIGRATION.md` và `INTRODUCTION.md` của hãng. Phát hiện 1 và 2 trả lời câu hỏi mở ở mục 4 của `ke-hoach-kafka-nginx.md` và mục 9 của L2. Phát hiện 4 là **giả thuyết mới chưa đo**.

1. **`partitionsConsumedConcurrently` mặc định là 1.** `lib/kafkajs/_consumer.js` đặt giá trị 1 khi không truyền. Repo gọi `consumer.run({ eachMessage })` đúng một chỗ và không truyền tham số này, nên mỗi consumer chỉ chạy tối đa **một** `eachMessage` tại một thời điểm. Điều này **phù hợp** với số ~133 thông báo/giây mỗi instance (~7,5 ms mỗi thông báo) của T2. Chưa tách được thời gian thuộc về thư viện và thời gian của handler (DB, Socket.IO), nên chưa kết luận nguyên nhân.
2. **Commit offset định kỳ, mặc định mỗi 5 giây.** Tài liệu migration ghi: khi `autoCommit` bật, offset **không** được commit từng message mà theo chu kỳ `autoCommitInterval`, mặc định 5 giây. Repo đặt `autoCommit: true` và không đặt chu kỳ. Con số "5 giây" của L2 vì vậy khớp tài liệu; **chưa quan sát bằng thực nghiệm** (ví dụ dừng backend rồi xem offset đã commit).
3. **Bản sửa liên quan thời điểm lưu offset ở 1.10.1.** Changelog 1.10.1 ghi một sửa lỗi (`#525`) về việc chỉ lưu "offset đã tiêu thụ" sau khi `eachMessage` chạy xong, cùng lúc với việc lưu để commit. Đồ án dùng 1.11.0 nên nằm sau bản sửa này. **Không nên hạ xuống dưới 1.10.1** mà chưa kiểm lại lập luận at-least-once ở L2. Tôi hiểu sửa lỗi này từ changelog, chưa đọc mã commit để xác nhận chi tiết.

4. **Gửi có `await` bị ràng buộc bởi `linger.ms` (giả thuyết cần đo).** `INTRODUCTION.md` ghi: nếu `await` từng `send`, mỗi lần có thể chờ tới `linger.ms` mới xong; muốn độ trễ thấp thì đặt `linger.ms` 0 hoặc 1. Mặc định của librdkafka 2.16.0 (bản đi kèm 1.11.0) là **5 ms** (`CONFIGURATION.md` v2.16.0), và mã `lib/` của thư viện không đổi giá trị này; repo cũng không đặt `linger.ms`.
   - Ở đường đặt đơn, không ảnh hưởng: `OrderService` gọi `publish` kiểu `void Promise.resolve(...).catch(...)`, không `await`.
   - Ở consumer **builder**, có ảnh hưởng tiềm tàng: `NotificationService.buildFromOrderCreated` phải `await this.bus.publish(...)` (comment trong mã: lỗi phải làm consumer retry), và consumer chạy tuần tự (phát hiện 1). Mỗi thông báo vì vậy có thể chờ thêm tới ~5 ms, so với ~7,5 ms mỗi thông báo đo ở T2. Điều này cũng khớp quan sát T2 rằng builder chậm hơn sender (sender không gửi message nào).
   - **Chưa kiểm chứng.** Cách thử: đặt `'linger.ms': 1` (hoặc 0) trong cấu hình producer ở `createKafkaClient`, chạy lại một lượt `k6/e2e-ramp.js` cùng điều kiện với `off-run*`, so tốc độ xử lý của consumer (~133 thông báo/giây) và lag builder. Chưa thay đổi mã trong repo.

Thêm hai chi tiết cấu hình liên quan tới T4:

- `rebalanceTimeout` mặc định 300.000 ms (tài liệu hãng ghi: xử lý trong `eachMessage` không được vượt thời gian này): retry tối đa 1+2+4 giây của `MessageProcessor` nằm xa dưới ngưỡng này.
- Heartbeat do librdkafka tự quản lý, không cần gọi trong handler.

## 10. Chưa kiểm chứng và hạn chế

- **Không có so sánh hiệu năng giữa ba thư viện.** Môi trường tôi kiểm không có broker để đo. Số T1 (~387 nghìn msg/s) dùng client Java của công cụ Kafka, khác client ứng dụng; T2 đo cả luồng đặt đơn và thông báo, không tách riêng đóng góp của thư viện. Nếu muốn có số: chạy cùng một kịch bản gửi/nhận trên VM với từng thư viện (cùng cấu hình `acks`, partition, kích thước message), ít nhất 3 lượt mỗi ô như T1.
- **Phát hiện 4 ở mục 9 (`linger.ms`) chưa đo.** Đừng ghi nó vào báo cáo như nguyên nhân của ~133 thông báo/giây; chỉ ghi là giả thuyết, hoặc chạy lượt thử trước.
- **Chưa thử `kafkajs` 2.2.4 với broker 4.4.0** và chưa thử image backend trên Alpine.
- **Đánh giá bảo trì chỉ dựa trên lịch phát hành npm, issue đã đọc và tài liệu.** Không phải kiểm toán mã hay phân tích toàn bộ issue tracker.
- **Số liệu thay đổi theo thời gian:** bản mới có thể ra sau 25/11/2026; chạy lại lệnh ở mục 12 trước khi nộp.
- **Đối chiếu `MIGRATION.md` (25/11/2026):** bản trên nhánh `master` (commit `8bb7736`, 24/11/2026) trùng từng dòng với `MIGRATION.md` trong gói 1.11.0 (428 dòng, không khác biệt). Bản hiển thị trên trang web GitHub tôi tải được lại ghi `retry.retries` "chỉ áp dụng cho Produce", khác hai bản trên (ghi áp dụng cả `connect()`, khớp changelog 1.11.0). Tôi coi bản trong gói 1.11.0 là chuẩn vì đó là phiên bản đồ án ghim; trang web có thể là bản cũ trong bộ nhớ đệm. Các điểm khác trong file này (`kafkaJS` block, `acks`/`compression`/`timeout` cấp producer, `autoCommitInterval` 5000, `rebalanceTimeout` 300000, `partitionsConsumedConcurrently`, heartbeat tự quản lý, `stop` chưa hỗ trợ, assignor tùy chỉnh) đều có trong cả ba nguồn.
- **Phụ thuộc bên thứ ba:** binary tải từ GitHub Releases; hãng nói sẽ bỏ hỗ trợ binary dựng sẵn khi Node hoặc hệ điều hành hết hạn hỗ trợ.

## 11. Câu hỏi hội đồng dự kiến

1. **KafkaJS phổ biến hơn, sao không dùng?** Bản cuối 27/02/2023; người bảo trì chính đã kêu gọi người nhận bảo trì (issue #1603); bản cuối có hồi quy CPU (#1556) chưa có bản phát hành sửa. Chọn thư viện còn phát hành đều. Chưa kiểm KafkaJS với broker 4.4.0.
2. **Sao không dùng `node-rdkafka` vì Confluent dựa trên nó?** API callback, phải biên dịch từ mã nguồn khi cài, không có bản phát hành nào trong 2026, librdkafka cũ hơn (2.12.0 so với 2.16.0). Client Confluent giữ lõi đó và thêm API promise.
3. **Thư viện native có rủi ro gì?** Phụ thuộc libc và ABI Node; image `trixie-slim` chưa nằm trong bảng kiểm thử của hãng nhưng đã chạy ở T1-T3; có phương án biên dịch từ nguồn khi không có binary.
4. **Nếu thư viện ngừng phát hành thì sao?** Client cô lập trong `kafka.client.ts`, giao diện nghiệp vụ là `EventBus`. Đổi sang client cùng hình dạng API KafkaJS dự kiến chỉ sửa chủ yếu một file (chưa thử); đổi sang client khác hình dạng cần viết adapter.
5. **Vì sao ghim đúng phiên bản?** Thư viện 1.x còn thay đổi mặc định giữa các bản nhỏ (ví dụ 1.11.0 cho `connect()` tự thử lại), nên nâng cấp phải đọc changelog và chạy lại test.
6. **Mỗi consumer xử lý song song bao nhiêu message?** Một (mặc định `partitionsConsumedConcurrently = 1`, repo không đổi). Phù hợp với ~133 thông báo/giây mỗi instance ở T2. Giả thuyết chưa đo: ở builder, mỗi `await publish` còn chịu `linger.ms` mặc định 5 ms (mục 9.4).
7. **Thư viện có phải nút thắt khi chịu tải?** T1 và T2 cho thấy giới hạn nằm ở CPU của VM và tốc độ xử lý tuần tự của consumer, không ở Kafka. Chưa tách được phần thuộc về thư viện.

Nguồn:

- Kho `confluentinc/confluent-kafka-javascript` (nhánh `master`, commit `8bb7736`): `README.md` (yêu cầu nền tảng, binary dựng sẵn), `SECURITY.md` (chỉ bản mới nhất được hỗ trợ), `lib/kafkajs/_consumer.js` và `_producer.js` (mặc định concurrency, ánh xạ `idempotent`). `CONFIGURATION.md` của librdkafka v2.16.0 (`linger.ms` mặc định 5).
- Tài liệu Confluent: `https://docs.confluent.io/platform/current/clients/confluent-kafka-javascript/docs/index.html` (bảng librdkafka, yêu cầu nền tảng, hai biến thể API); `MIGRATION.md` và `INTRODUCTION.md` trong kho `confluentinc/confluent-kafka-javascript` (khác biệt với KafkaJS, mặc định commit, concurrency); `CHANGELOG.md` cùng kho (1.10.1, 1.11.0).
- `kafkajs`: `https://github.com/tulios/kafkajs/issues/1603` (kêu gọi người bảo trì), `/issues/1556` (hồi quy CPU ở 2.2.4), trang Releases (2.0.0 và 2.2.4); `https://github.com/nestjs/nest/issues/13223`.
- `node-rdkafka`: `package.json` và `README.md` của gói 3.6.1 trên npm (script `install`, librdkafka 2.12.0).
- Ngày phát hành và `engines`, giấy phép, kích thước gói: npm registry (`npm view ... time`), kiểm 25/11/2026.
