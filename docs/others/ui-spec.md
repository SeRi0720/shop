# Đặc tả giao diện

Tài liệu mô tả bố cục và hành vi của từng màn hình, dùng để dựng giao diện bằng React + shadcn/ui từ tuần 2. Bố cục tham khảo khuôn chung của các cửa hàng linh kiện máy tính (bốn ảnh chụp: danh sách sản phẩm, chi tiết sản phẩm, giỏ hàng, checkout). Màu sắc, chữ, logo và hình ảnh là của dự án này. Đọc cùng `requirements-and-api.md` và `erd.dbml`.

## 1. Điều chỉnh so với trang mẫu

| Nội dung | Trang mẫu | Dự án này | Lý do |
|---|---|---|---|
| Giỏ hàng và thanh toán | Một trang duy nhất: bảng giỏ, form người mua, khối tổng tiền | Giữ một trang | Bớt một màn hình, dữ liệu cần gọi vẫn như nhau |
| Khách chưa đăng nhập | Đặt hàng được | Phải đăng nhập. Form giao hàng tự điền từ tài khoản | Giỏ hàng lưu theo tài khoản trong DB |
| Địa chỉ giao hàng | Tỉnh/Thành, Quận/Huyện, địa chỉ | Một ô địa chỉ (`shippingAddress`) | Schema không có bảng địa giới hành chính |
| Danh mục | Ba cấp (Linh kiện > Ổ cứng > SSD) | Một cấp | Bảng `categories` không có `parent_id` |
| Giá gốc, % giảm, "Tiết kiệm" | Có | Không hiển thị, chỉ có `price` | Muốn có thì thêm cột `original_price` (nullable) trước tuần 3 |
| Bộ lọc | Khoảng giá; thương hiệu kèm số lượng; lọc theo thông số từng loại (dung lượng, chuẩn giao tiếp) | Khoảng giá; thương hiệu (chọn một, không hiện số lượng) | Lọc theo thông số phải truy vấn JSONB cho từng danh mục, để sau nếu dư thời gian |
| Hết hàng | Nút đổi thành "Liên hệ" | Nút bị vô hiệu, nhãn "Hết hàng" | Xác định bằng `stock = 0` |
| Bảo hành | Hiện ở trang chi tiết và giỏ hàng | Nếu `specs` có khóa "Bảo hành" thì hiện ở trang chi tiết | Không thêm cột riêng |

## 2. Phần của trang mẫu mà dự án bỏ qua

Mã voucher, in báo giá, tải file Excel, các nút trả góp và "mua trước trả sau", khối câu hỏi thường gặp, thanh cam kết bốn biểu tượng, danh sách showroom, tư vấn build PC, tin tức, banner hotline, biểu tượng Zalo và Messenger (dự án có chat riêng), ô đồng ý điều khoản.

## 3. Khung chung

**Khung khách và người dùng**
- Hàng 1 của header: logo, ô tìm kiếm (Enter chuyển tới `/products?q=...`), giỏ hàng kèm số lượng, nút đăng nhập hoặc menu tài khoản (Hồ sơ, Đơn hàng, Đăng xuất).
- Hàng 2: các danh mục lấy từ `GET /categories`, cuộn ngang trên điện thoại.
- Dưới header: breadcrumb (Trang chủ > Danh mục > Sản phẩm).
- Footer: ba cột chữ tĩnh (giới thiệu, liên hệ, chính sách).
- Nút chat cố định ở góc dưới bên phải, chỉ hiện khi đã đăng nhập.

**Khung admin**
- Sidebar trái có 6 mục: Dashboard, Sản phẩm, Danh mục và thương hiệu, Đơn hàng, Người dùng, Chat.
- Thanh trên có tên admin và nút đăng xuất.
- Trên điện thoại, sidebar thu thành menu trượt.

## 4. Danh sách màn hình

| # | Màn hình | Đường dẫn | Quyền | API chính | Dựng ở tuần |
|---|---|---|---|---|---|
| 1 | Trang chủ | `/` | Public | `GET /categories`, `GET /products?sort=newest&limit=8` | 3 |
| 2 | Danh sách sản phẩm | `/products` | Public | `GET /products`, `/categories`, `/brands` | 3 |
| 3 | Chi tiết sản phẩm | `/products/:id` | Public | `GET /products/:id`, `POST /cart/items` | 3 |
| 4 | Đăng nhập, đăng ký | `/login`, `/register` | Public | `POST /auth/login`, `/auth/register` | 2 |
| 5 | Giỏ hàng và thanh toán | `/cart` | User | `GET /cart`, `PATCH` và `DELETE /cart/items/:id`, `POST /orders` (VNPay: `POST /payments/vnpay/create`) | 4 (VNPay ở 5) |
| 6 | Kết quả đặt hàng | `/checkout/result` | User | `GET /orders/:id` | 4 |
| 7 | Đơn hàng của tôi | `/account/orders` | User | `GET /orders` | 5 |
| 8 | Chi tiết đơn | `/account/orders/:id` | User | `GET /orders/:id`, `POST /orders/:id/cancel` | 5 |
| 9 | Hồ sơ | `/account/profile` | User | `GET` và `PATCH /users/me` | 2 |
| 10 | Khung chat | mọi trang | User | `GET /chat/messages`, Socket.IO | 6 |
| 11 | Dashboard | `/admin` | Admin | `GET /admin/stats/*` | 7 |
| 12 | Sản phẩm | `/admin/products`, `/admin/products/new`, `/admin/products/:id` | Admin | `/admin/products`, ảnh | 3 |
| 13 | Danh mục và thương hiệu | `/admin/catalog` | Admin | `/admin/categories`, `/admin/brands` | 3 |
| 14 | Đơn hàng | `/admin/orders`, `/admin/orders/:id` | Admin | `/admin/orders` | 5 |
| 15 | Người dùng | `/admin/users` | Admin | `/admin/users` | 7 |
| 16 | Hộp thư chat | `/admin/chat` | Admin | `/admin/chat/*`, Socket.IO | 6 |

Nếu trễ tiến độ, màn hình 9 (Hồ sơ) cắt được: người dùng nhập họ tên và số điện thoại ngay ở form giao hàng.

## 5. Đặc tả từng màn hình

### 5.1 Danh sách sản phẩm

```
+--------------------------------------------------------------------+
| Trang chủ > Ổ cứng SSD                                             |
+----------------+---------------------------------------------------+
| KHOẢNG GIÁ     | Tìm thấy 34 sản phẩm            [ Sắp xếp theo  v ]|
|  ( ) Dưới 2tr  | +--------+ +--------+ +--------+ +--------+        |
|  ( ) 2 - 5tr   | |  ảnh   | |  ảnh   | |  ảnh   | |  ảnh   |        |
|  ( ) 5 - 10tr  | +--------+ +--------+ +--------+ +--------+        |
|  ( ) Trên 10tr | Tên (tối đa 2 dòng)                                |
| THƯƠNG HIỆU    | 4.290.000 ₫        Còn hàng                        |
|  ( ) Tất cả    | [ Thêm vào giỏ ]                                   |
|  ( ) Kingston  | ...                                                |
| [ Xóa bộ lọc ] |                  < 1 2 3 >                         |
+----------------+---------------------------------------------------+
```

- Lưới 4 cột trên máy tính, 3 cột trên máy tính bảng, 2 cột trên điện thoại. Bộ lọc trên điện thoại mở trong một ngăn trượt.
- Thẻ sản phẩm: ảnh vuông (khung cố định tỷ lệ, có ảnh thay thế khi thiếu ảnh), tên cắt sau 2 dòng, giá, nhãn tồn kho, nút "Thêm vào giỏ". Bấm vào ảnh hoặc tên để mở chi tiết.
- Khoảng giá là bốn lựa chọn cố định, đổi thành `minPrice` và `maxPrice`. Thương hiệu chọn một (`brandId`) hoặc "Tất cả".
- Sắp xếp: Mới nhất (mặc định), Giá tăng dần, Giá giảm dần (`sort=newest|price_asc|price_desc`).
- Mọi bộ lọc, từ khóa, trang nằm trong URL (`?categoryId=3&minPrice=2000000&page=2`) để tải lại trang hoặc gửi link vẫn giữ kết quả.
- Mỗi trang 20 sản phẩm, phân trang ở cuối.
- Trạng thái: đang tải (khung xương), không có kết quả ("Không tìm thấy sản phẩm" kèm nút Xóa bộ lọc), lỗi (thông báo kèm nút Thử lại).
- Bấm "Thêm vào giỏ" khi chưa đăng nhập: chuyển sang `/login`, đăng nhập xong quay lại trang cũ.

### 5.2 Chi tiết sản phẩm

```
+--------------------------------------------------------------------+
| Trang chủ > Card màn hình > Tên sản phẩm                           |
+-------------------------------+------------------------------------+
| [         ảnh lớn          ]  | Tên sản phẩm                       |
| [ ][ ][ ][ ][ ]  ảnh nhỏ      | 13.990.000 ₫          Còn hàng (12)|
|                               | Mô tả ngắn (vài dòng đầu)          |
|                               | Số lượng  [ - 1 + ]                |
|                               | [          Mua ngay          ]     |
|                               | [       Thêm vào giỏ         ]     |
+-------------------------------+------------------------------------+
| THÔNG SỐ KỸ THUẬT                                                  |
| Model          | ...                                               |
| (8 dòng đầu)                       [ Xem thêm v ]                  |
+--------------------------------------------------------------------+
| MÔ TẢ SẢN PHẨM                                                     |
+--------------------------------------------------------------------+
| SẢN PHẨM TƯƠNG TỰ   [thẻ] [thẻ] [thẻ] [thẻ] [thẻ]                  |
+--------------------------------------------------------------------+
```

- Ảnh lớn đổi khi bấm ảnh nhỏ (danh sách lấy từ `product_images`, sắp theo `sortOrder`).
- Thông số kỹ thuật vẽ từ `specs` (JSONB) thành bảng hai cột tên và giá trị. Hiện 8 dòng đầu, "Xem thêm" mở phần còn lại.
- "Mua ngay" thêm sản phẩm vào giỏ rồi chuyển tới `/cart`. "Thêm vào giỏ" ở lại trang và hiện thông báo nhỏ.
- Ô số lượng có giá trị tối đa bằng tồn kho. Hết hàng thì cả hai nút bị vô hiệu, nhãn "Hết hàng".
- Sản phẩm tương tự: gọi `GET /products?categoryId=...&limit=6` rồi bỏ sản phẩm hiện tại ở phía client. Không cần API riêng.

### 5.3 Giỏ hàng và thanh toán

```
+--------------------------------------------------------------------+
| Giỏ hàng (2)                                  [ Xóa toàn bộ giỏ ]  |
| ảnh | Tên sản phẩm       | Đơn giá | [ - 1 + ] | Thành tiền | [xóa]|
| ảnh | Tên sản phẩm       | Đơn giá | [ - 1 + ] | Thành tiền | [xóa]|
+--------------------------------+-----------------------------------+
| THÔNG TIN NGƯỜI MUA            | TỔNG TIỀN                         |
| Họ tên *        [___________]  | Tạm tính             22.880.000 ₫ |
| Số điện thoại * [___________]  | Thành tiền           22.880.000 ₫ |
| Email    (từ tài khoản)        | Phương thức thanh toán            |
| Địa chỉ *       [___________]  |  (o) Thanh toán khi nhận hàng     |
| Ghi chú         [___________]  |  ( ) VNPay                        |
|                                | [           ĐẶT HÀNG           ]  |
+--------------------------------+-----------------------------------+
```

- Tổng tiền chỉ hiện một lần, trong khối "Tổng tiền" bên phải.
- Đổi số lượng gọi `PATCH /cart/items/:id` và cập nhật thành tiền ngay. Vượt tồn kho thì hiện lỗi ngay trên dòng đó.
- Họ tên và số điện thoại điền sẵn từ tài khoản. Email chỉ đọc.
- Bấm "Đặt hàng": nút vô hiệu trong lúc chờ để tránh tạo đơn hai lần. Gọi `POST /orders`. Nếu chọn COD, chuyển tới `/checkout/result?orderId=...`. Nếu chọn VNPay, gọi tiếp `POST /payments/vnpay/create` rồi chuyển trình duyệt tới `paymentUrl`.
- Nếu backend báo có sản phẩm hết hàng hoặc không đủ số lượng, giữ nguyên trang, đánh dấu dòng bị lỗi.
- Giỏ trống: hiện "Giỏ hàng trống" và nút "Tiếp tục mua sắm".
- Trên điện thoại: các dòng giỏ thành thẻ xếp dọc, hai khối bên dưới xếp chồng.

### 5.4 Kết quả đặt hàng

- Thành công: mã đơn, tổng tiền, phương thức thanh toán, nút "Xem đơn hàng" và "Tiếp tục mua sắm".
- Thất bại hoặc bị hủy thanh toán: thông báo lý do, nút "Thanh toán lại" (nếu là VNPay) và "Xem đơn hàng".
- Với VNPay, trình duyệt về trang này trước khi máy chủ nhận IPN, nên đơn có thể còn `PENDING`. Khi thấy trạng thái này, hiện "Đang xác nhận thanh toán" và gọi lại `GET /orders/:id` mỗi 2 giây, tối đa 10 lần. Đến `PAID` thì hiện thành công.

### 5.5 Các màn hình còn lại của khách

| Màn hình | Bố cục | Ghi chú |
|---|---|---|
| Trang chủ | Banner tĩnh; lưới danh mục (mỗi danh mục một thẻ); hàng "Sản phẩm mới" gồm 8 thẻ | Không làm banner chạy tự động |
| Đăng nhập, đăng ký | Một thẻ căn giữa, hai tab. Đăng ký có họ tên, email, mật khẩu | Sau đăng nhập quay lại trang trước. Hiện lỗi từ backend (sai mật khẩu, tài khoản bị khóa, email đã dùng) |
| Đơn hàng của tôi | Bảng: mã đơn, ngày, tổng tiền, thanh toán, trạng thái (nhãn màu), nút Xem. Phân trang | Sắp theo mới nhất |
| Chi tiết đơn | Dòng trạng thái ngang (Chờ xử lý, Đã thanh toán, Đang giao, Hoàn tất; đơn hủy hiện nhãn "Đã hủy"); bảng sản phẩm (tên và giá lưu lúc mua); địa chỉ giao; phương thức thanh toán; tổng tiền | Nút "Hủy đơn" chỉ hiện khi `PENDING`. Nút "Thanh toán VNPay" hiện khi `PENDING` và chọn VNPay |
| Hồ sơ | Form họ tên, số điện thoại; email chỉ đọc | Không có đổi mật khẩu trong phạm vi đồ án |
| Khung chat | Nút tròn góc dưới phải. Bấm mở khung 360 x 480 px: danh sách tin nhắn (tin của mình bên phải, của admin bên trái), ô nhập, nút gửi | Tải lịch sử bằng `GET /chat/messages`. Tin mới tới qua Socket.IO. Nhớ để nút chat không che nút "Đặt hàng" hay "Thêm vào giỏ" |

### 5.6 Admin

```
+--------------------------------------------------------------------+
| [ Doanh thu ] [ Số đơn ] [ Người dùng ] [ Người dùng mới 30 ngày ] |
+--------------------------------------+-----------------------------+
| Doanh thu theo ngày   [Ngày | Tháng] | Đơn theo trạng thái         |
|  (biểu đồ đường)                     |  (biểu đồ tròn)             |
+--------------------------------------+-----------------------------+
| Top 5 sản phẩm bán chạy (biểu đồ cột ngang)                        |
+--------------------------------------------------------------------+
```

| Màn hình | Bố cục | Ghi chú |
|---|---|---|
| Dashboard | Như hình trên. Doanh thu mặc định 30 ngày gần nhất | Chỉ tính đơn đã thanh toán hoặc hoàn tất |
| Sản phẩm (danh sách) | Thanh công cụ: ô tìm kiếm, lọc danh mục, thương hiệu, đang bán/đã ẩn, nút "Thêm sản phẩm". Bảng: ảnh nhỏ, tên, danh mục, thương hiệu, giá, tồn kho, trạng thái, nút Sửa và Ẩn | "Ẩn" đặt `isActive = false` sau hộp thoại xác nhận |
| Sản phẩm (thêm, sửa) | Trang riêng. Trường: tên, mô tả, giá, tồn kho, danh mục, thương hiệu, đang bán; danh sách thông số (mỗi dòng một cặp tên và giá trị, thêm/xóa dòng); khu upload ảnh có xem trước và xóa từng ảnh | Chọn ảnh xong upload ngay sau khi sản phẩm đã có `id` |
| Danh mục và thương hiệu | Hai tab, mỗi tab một bảng nhỏ. Thêm và sửa bằng hộp thoại một ô tên | Xóa bị chặn nếu còn sản phẩm, hiện thông báo rõ lý do |
| Đơn hàng (danh sách) | Tab lọc theo trạng thái (Tất cả, Chờ xử lý, Đã thanh toán, Đang giao, Hoàn tất, Đã hủy). Bảng: mã, khách, ngày, tổng, thanh toán, trạng thái | Phân trang |
| Đơn hàng (chi tiết) | Thông tin người mua, địa chỉ giao, bảng sản phẩm, tổng tiền, các nút đổi trạng thái | Chỉ hiện nút cho trạng thái kế tiếp hợp lệ (xem quy tắc chuyển trạng thái trong `requirements-and-api.md`) |
| Người dùng | Ô tìm kiếm; bảng: họ tên, email, vai trò, trạng thái. Công tắc khóa/mở, ô chọn vai trò | Có hộp thoại xác nhận. Không cho admin tự khóa hay tự hạ quyền chính mình |
| Hộp thư chat | Hai cột: trái là danh sách hội thoại (tên người dùng, tin cuối, giờ), phải là khung chat | Hội thoại có tin mới nhất nằm trên cùng |

## 6. Quy ước chung

- **Tiền tệ:** định dạng `13.990.000 ₫` (dùng `Intl.NumberFormat('vi-VN')`), thống nhất ở mọi nơi.
- **Ngày giờ:** `dd/MM/yyyy HH:mm`.
- **Nhãn trạng thái đơn:** Chờ xử lý (vàng), Đã thanh toán (xanh dương), Đang giao (tím), Hoàn tất (xanh lá), Đã hủy (xám).
- **Màu:** dùng bảng màu trung tính của shadcn/ui, chọn một màu nhấn duy nhất cho nút chính và giá. Nút nguy hiểm (xóa, hủy) dùng màu đỏ.
- **Mọi màn hình có dữ liệu từ API** phải có đủ ba trạng thái: đang tải (khung xương), rỗng, lỗi kèm nút thử lại.
- **Ảnh:** khung có tỷ lệ cố định và ảnh thay thế khi thiếu hoặc lỗi. Ảnh lỗi không được hiện chữ mô tả thay cho ảnh.
- **Nút chat:** cách mép 16 px, đặt sao cho không đè lên nút hành động chính ở các trang giỏ hàng, chi tiết sản phẩm và danh sách.
- **Khả năng truy cập cơ bản:** mọi ô nhập có nhãn, ảnh có `alt`, phần tử bấm được có trạng thái focus nhìn thấy.
- **Chữ:** kiểm tra font hiển thị đủ dấu tiếng Việt trước tuần 3.

## 7. Điều chỉnh cho danh sách API

Khi đối chiếu màn hình với API, có mấy chỗ cần ghi rõ dữ liệu trả về.

| API | Điều chỉnh |
|---|---|
| `GET /products` | `sort` nhận `newest` (mặc định), `price_asc`, `price_desc`. Mỗi sản phẩm kèm ảnh đầu tiên (thẻ sản phẩm cần) |
| `GET /cart` | Mỗi dòng kèm tên, giá hiện tại, ảnh đầu tiên và tồn kho của sản phẩm |
| `GET /admin/orders/:id` | Kèm thông tin người mua (họ tên, email, số điện thoại) |
| `GET /admin/chat/conversations` | Kèm tên người dùng và tin nhắn cuối |
| `GET /admin/stats/revenue` | Mặc định lấy 30 ngày gần nhất nếu không có `from` và `to` |

Các thay đổi này đã được cập nhật trong `requirements-and-api.md`.