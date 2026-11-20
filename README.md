# Vietjourney · AI Tourism v3

Vietjourney lập lịch trình du lịch Việt Nam, tính dự toán, lưu tour, hỗ trợ hướng dẫn viên An và xuất hoặc gửi lịch trình. Ứng dụng dùng React, Spring Boot và MongoDB. Workflow n8n v3 xử lý AI và email. Spring Boot xử lý đăng ký và đăng nhập bằng email/mật khẩu với MongoDB.

## Chạy ứng dụng

Cần Node.js 22+, Java 17+, Maven và Docker Compose nếu chạy MongoDB local. Có thể dùng URI của MongoDB Atlas hoặc replica set sẵn có. API dùng giao dịch MongoDB khi lưu tour, cập nhật phiên bản và ghi nhận yêu cầu. [Tài liệu giao dịch MongoDB](https://www.mongodb.com/docs/manual/core/transactions/)

Chỉ tạo `.env` từ `.env.example` nếu chưa có file. Giữ cấu hình n8n đang sử dụng. Với MongoDB local, mặc định Spring Boot dùng replica set `rs0` ở cổng 27017. Với Atlas, thêm `MONGODB_URI` và `MONGODB_DATABASE` vào `.env`.

```sh
docker compose up -d --wait mongodb
npm ci
npm run build:app
npm start
```

Mở [http://localhost:3000](http://localhost:3000). `PORT` trong `.env` có thể đổi cổng. Spring Boot phục vụ cả React và API cùng địa chỉ. Đăng ký, đăng nhập và lưu tài khoản cần MongoDB. Tạo tour AI và hỏi An cần n8n. Gửi email cần cấu hình SMTP trên Spring Boot. Chế độ demo tạo và lưu tour trên trình duyệt.

Để phát triển, chạy `npm run dev:api` ở một terminal và `npm run dev` ở terminal khác. Mở địa chỉ Vite in ra, mặc định là [http://localhost:5173](http://localhost:5173). Vite chuyển tiếp `/api` tới Spring Boot. Nếu để frontend và backend ở hai cổng khác mặc định, đặt `PORT` hoặc `VITE_API_TARGET` phù hợp.

### Tài khoản và dữ liệu MongoDB

Chọn **Đăng nhập** rồi tích **Tạo tài khoản mới**. Mật khẩu dài từ 8 đến 128 ký tự. MongoDB lưu hồ sơ và mã băm mật khẩu trong `users`, lưu phiên đăng nhập trong `sessions` và lưu lịch trình chi tiết trong `itineraries`. `vietjourney_documents` giữ thông tin tóm tắt chuyến đi, lịch sử chỉnh sửa và tác vụ. Phiên hết hạn sau bảy ngày hoặc khi đăng xuất. Khi triển khai HTTPS qua reverse proxy, đặt `AUTH_COOKIE_SECURE=true`.

Tài khoản từ hệ thống đăng nhập cũ cần đăng ký lại. Lịch trình MongoDB đã có giữ nguyên ID chủ sở hữu cũ. Việc đăng ký lại bằng cùng email chưa chuyển quyền sở hữu lịch trình. Tour lưu trên trình duyệt có thể đồng bộ sau khi đăng nhập. Tour AI được ghi vào `itineraries` khi tạo thành công. Khi nâng cấp, Spring Boot tự chuyển chi tiết tour cũ vào collection này và giữ nguyên ID, chủ sở hữu cùng phiên bản.

`npm run cleanup` báo các bản ghi MongoDB đủ điều kiện dọn. `npm run cleanup:apply` áp dụng theo lô và giữ các chuyến đi đã lưu.

## Chuyển từ workflow v2 sang v3

1. Import `workflows/AI Tourism v3 - 21 destinations.json` vào n8n để có đủ 21 điểm đến.
2. Gán credential OpenAI cho node chat model. Việc gửi email được cấu hình bằng SMTP trên Spring Boot.
3. Publish/activate v3. Hai Production URL mới là `/webhook/generate-trip-v3` và `/webhook/virtual-guide-v3`. Không dùng `/webhook-test/` cho ứng dụng thường xuyên.
4. Sau khi publish, chuyển `.env` sang các URL mới. Có thể dùng:

   ```powershell
   node scripts/use-workflow.mjs v3
   ```

   Lệnh giữ nguyên tên miền và các thiết lập còn lại. Nếu n8n có URL đặc biệt hoặc proxy có prefix riêng, nhập chính xác Production URL từ node Webhook thay vì dùng lệnh trên.
5. Dừng server cũ, chạy lại `npm.cmd start`, tải lại frontend.
6. Bỏ chọn demo; tạo tour không gửi email trước. Kết quả phải có bảng 6 khoản ngân sách và khối nguồn tham khảo. Sau đó thử chat ở chế độ **Chỉnh tour**. Chỉ gửi email khi người dùng tích chọn và cung cấp địa chỉ.

Spring Boot lưu lịch sử hỏi đáp theo chuyến đi trong MongoDB và gửi tối đa sáu tin nhắn gần nhất cho n8n. `DAILY_GENERATE_LIMIT` đặt số lượt tạo có đầu vào hợp lệ mỗi tài khoản mỗi ngày UTC. Lượt thiếu ngân sách được trả về trước khi đưa vào hàng đợi.

### Workflow MongoDB nâng cấp

File `workflows/Vietjourney MongoDB - nang cap.json` giữ nguyên hai Production URL v3. Khi import thành workflow mới, chọn lại credential và model chat, rồi tắt workflow cũ trước khi publish để tránh trùng đường dẫn. Bản xuất di động để trống credential. n8n kiểm tra ngân sách trước model, thử lại tối đa một lần với yêu cầu ngắn hơn khi JSON lịch trình sai và lần đầu kết thúc trong 40 giây. Thời gian chạy tối đa của workflow là 105 giây. Lỗi từ nhà cung cấp AI được trả về cho ứng dụng với thông báo riêng.

Để nâng cấp một bản export cùng cấu trúc, chạy `node scripts/upgrade-mongo-workflow.mjs INPUT OUTPUT`. Dùng hai đường dẫn khác nhau để giữ bản gốc.

Quay về URL v2 bằng `node scripts/use-workflow.mjs v2` rồi khởi động lại server. Frontend vẫn đọc được tour v2; tour v2 không có đủ dữ liệu để chỉnh bằng tính năng v3.

Nếu bật Header Auth trên webhook: dùng header `X-Tourism-Key`, đặt cùng giá trị với `N8N_WEBHOOK_SECRET` trong `.env`. Chỉ điền biến này chưa đủ để bật bảo vệ; cần bật trên cả hai node webhook trong n8n.

## Ngân sách đầy đủ

- Vé khứ hồi: đơn giá/người × số người. Không dùng một giá mặc định cho mọi điểm xuất phát. Nếu chưa xác nhận, kết quả ghi rõ còn thiếu khoản này.
- Lưu trú: đơn giá/phòng/đêm × `ceil(số người / người mỗi phòng)` × `max(số ngày - 1, 0)`. Có tùy chọn đã có chỗ ở, không cộng tiền phòng.
- Ăn uống: đơn giá/người/ngày × số người × số ngày.
- Di chuyển tại chỗ: đơn giá/cả nhóm/ngày × số ngày.
- Vé / trải nghiệm: cộng các hoạt động có category `activities`; chi phí vé là cho cả nhóm.
- Dự phòng: phần trăm tổng ngân sách người dùng; đây là khoản để dành, không phải tiền đã chi.

Tổng dự toán = 6 khoản trên. Các hoạt động ăn, ở và di chuyển có cost=0 vì đã nằm trong bảng ngân sách; UI và email ghi rõ cách tính để tránh cộng hai lần. Không có chức năng đặt vé/đặt phòng hoặc báo giá trực tiếp.

Các đơn giá mặc định (phòng 600.000 đ, ăn 200.000 đ/người/ngày, di chuyển 300.000 đ/nhóm/ngày) chỉ là **giả định lập kế hoạch có thể sửa**, không phải số liệu lấy từ Vietnam Tourism hoặc UNESCO. Tổng ít hơn ngân sách không đảm bảo giá thị trường tương ứng. Vé tham quan 0 đ và hoạt động chưa có nguồn sẽ có cảnh báo.

## Chỉnh tour bằng hội thoại

Chọn **Chỉnh tour** trong cửa sổ An hoặc bấm nút ở kết quả. Ví dụ:

- “Giảm ngân sách 1 triệu, ưu tiên hoạt động miễn phí.”
- “Thay điểm ngày 2, hạn chế leo nhiều bậc thang.”
- “Thêm thời gian nghỉ cho gia đình có trẻ nhỏ.”

An trả bản đề xuất, chênh lệch tổng tiền và ngân sách mới. Mở “Xem lịch trình đề xuất” rồi chọn **Áp dụng** hoặc **Giữ bản hiện tại**. Có hoàn tác một bước và lưu bản mới. Không tự gửi email khi chỉnh tour; email đã gửi trước đó vẫn chứa bản cũ.

## Cân đối tour và gửi bản đã chỉnh

Khi kết quả v3 vượt ngân sách, frontend tự tính một phương án tiết kiệm: thay các trải nghiệm trả phí có chi phí cao nhất bằng nghỉ ngơi / thời gian tự do, cho đến khi dự toán đủ ngân sách. Không sửa giá vé, giá phòng, ăn uống, vé khứ hồi hoặc khoản dự phòng. Bấm **Xem và áp dụng phương án**, kiểm tra những điểm bị bỏ rồi chọn **Áp dụng bản này**. Bản trước được giữ để hoàn tác. Đây là phương án giảm trải nghiệm, không phải tour mới có giá thị trường đã được xác minh.

Nếu chi phí cố định + dự phòng đã cao hơn ngân sách, hệ thống nêu số tiền thiếu; không tự sửa đơn giá hay giả vờ tour đã đủ tiền. Điều chỉnh số ngày/người, đơn giá hoặc ngân sách trong form, hoặc yêu cầu chat thay đổi số ngày/người.

### Gửi lịch trình qua SMTP

Để thử trên máy cục bộ, chạy `docker compose --profile mail-test up -d mailpit`, đặt các giá trị dưới đây vào `.env` rồi khởi động lại Spring Boot. Mở [Mailpit](http://localhost:8025) để xem thư thử nghiệm.

```env
SMTP_HOST=127.0.0.1
SMTP_PORT=1025
SMTP_FROM=vietjourney@localhost.test
SMTP_AUTH=false
SMTP_STARTTLS=false
SMTP_SSL=false
SMTP_TEST_MODE=true
```

Điền thông số do nhà cung cấp email cấp vào `.env` rồi khởi động lại Spring Boot. Cấu hình cổng 587 với STARTTLS thường có dạng sau.

```env
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_FROM=sender@example.com
SMTP_USERNAME=sender@example.com
SMTP_PASSWORD=
SMTP_AUTH=true
SMTP_STARTTLS=true
SMTP_SSL=false
SMTP_TEST_MODE=false
```

Nếu nhà cung cấp dùng TLS trực tiếp trên cổng 465, đặt `SMTP_PORT=465`, `SMTP_SSL=true` và `SMTP_STARTTLS=false`. Địa chỉ `SMTP_FROM` cần được nhà cung cấp cho phép gửi. Giữ mật khẩu hoặc khóa SMTP trong `.env` của backend.

Chọn **Gửi lịch trình đến email của tài khoản** khi tạo tour. Với chuyến đi đã lưu, bấm **Gửi email bản này** rồi xác nhận địa chỉ tài khoản hiển thị trong hộp thoại. Backend lấy người nhận từ tài khoản đăng nhập và gửi đúng phiên bản đã lưu trong MongoDB. Các yêu cầu gửi lại cùng phiên bản đến cùng người nhận trả về trạng thái đã ghi nhận trong MongoDB. Khi máy chủ SMTP chưa xác nhận, hãy kiểm tra hộp thư trước khi tạo lượt gửi khác. Nếu SMTP chưa được cấu hình, có thể tải lịch trình từ giao diện.

Giới hạn request dùng chung là **512 KiB UTF-8**. Server nối Buffer trước khi giải mã để không hỏng tiếng Việt khi ký tự bị chia giữa các chunk. Chat chỉ gửi ngữ cảnh có mô tả rút gọn, giới hạn **128 KiB**; đầy đủ mô tả được giữ trên frontend và trong email. Khi AI trả lại mô tả rút gọn của hoạt động giữ nguyên, parser khôi phục mô tả gốc. Ngữ cảnh quá lớn vẫn được từ chối bằng thông báo rõ ràng. Giới hạn 14 ngày và 12 hoạt động/ngày không đổi.

Đơn giá do người dùng nhập được giữ nguyên khi chat chỉnh tour. Thay đổi mức ngân sách không tự hạ giá phòng hoặc vé khứ hồi; nếu chi phí cố định đã quá cao, đề xuất sẽ cảnh báo. Thay đơn giá trong form rồi tạo lại khi cần.

Demo hỗ trợ ba mẫu chỉnh trên, có ghi rõ là demo. AI v3 xử lý yêu cầu ngôn ngữ linh hoạt hơn. Nếu AI trả lịch trình lỗi, ứng dụng giữ nguyên tour hiện tại.

## Dữ liệu điểm đến có nguồn

`frontend/src/data/catalog.json` là danh mục được biên tập, dùng chung cho demo và được nhúng vào code node n8n khi build workflow. Mỗi nguồn có ID, URL HTTPS và ngày kiểm tra **10/10/2026**. Thông tin nền lấy từ Vietnam Tourism và UNESCO; hiện có 6 điểm đến với độ phủ khác nhau. Có thể bổ sung địa điểm bằng cùng cấu trúc khi tìm được nguồn hỗ trợ.

Nhãn nguồn chỉ được gán khi tên hoạt động phù hợp với địa điểm trong danh mục. Model không được tự tạo URL nguồn. Một nguồn điểm đến không xác minh toàn bộ lịch trình, quãng đường, tính phù hợp cho trẻ, thời tiết, giờ mở cửa hay giá vé. Các trường này chưa có dữ liệu trực tiếp, ứng dụng yêu cầu kiểm tra riêng.

Mỗi ngày có bản đồ với các điểm dừng đối chiếu được tọa độ. Các điểm còn lại có liên kết tìm theo tên hoặc mở địa chỉ đã công bố nếu có. Dữ liệu địa điểm mở rộng nằm trong `frontend/src/data/venue-details.json`, hiện bao phủ một số điểm tại Huế, Đà Nẵng, Hội An, Ninh Bình, Hà Nội và TP. Hồ Chí Minh. Khi tạo tour, Spring Boot gửi danh sách này vào n8n và gắn địa chỉ, tọa độ và nguồn giá từ dữ liệu đã đối chiếu vào kết quả.

Giá vé và món ăn có nguồn được hiển thị theo đơn vị và ngày đối chiếu. Với món chính được chọn từ đúng thực đơn, bảng ngân sách tính một phần mỗi người theo giá nguồn. Các bữa còn lại giữ phần tương ứng trong dự toán ăn uống, với tối thiểu ba suất dự trù mỗi ngày. Giá phòng phụ thuộc ngày ở, số khách và loại phòng. Bản đồ dùng Leaflet và tile OpenStreetMap, có thể đổi máy chủ tile qua `VITE_TRIP_MAP_TILE_URL`.

Đặt `APISH_MENU_KEY` trong `.env` của Spring Boot rồi khởi động lại để tra thực đơn GrabFood qua [API.SH](https://api.sh/docs/grabfood-search) theo khu vực tham quan của 21 điểm đến. Mỗi lượt tra mới dùng tối đa một yêu cầu tìm quán và bốn yêu cầu đọc thực đơn, với kết quả trong bộ nhớ 30 phút khi có dữ liệu. Quán cần xuất hiện trong nguồn và có giá món bằng VND ở đúng chi nhánh. Giá GrabFood dùng để tham khảo, có thể khác giá tại quán và chưa gồm phí giao hàng hay món gọi thêm. Khi chưa cấu hình khóa hoặc nguồn chưa có thực đơn, ứng dụng dùng thực đơn đã lưu trong danh mục nếu có và hiện phần dự trù cho các bữa còn lại.


Khi cập nhật nguồn, sửa danh mục rồi chạy `node scripts/build-workflow-v3.mjs`, import lại nội dung code node/publish trong n8n. Chỉ sửa file local không tự thay workflow đã publish trên cloud.

## Kiến trúc và API

Mã React nằm trong `frontend/src/`. `app/` ghép các khu vực trên trang và kết nối thao tác trình duyệt. `features/` chia theo đăng nhập, khám phá điểm đến, lập kế hoạch, hướng dẫn viên và chuyến đi. `data/` chứa danh mục dùng chung, `shared/http/` xử lý yêu cầu HTTP và `styles/` chứa CSS dùng trên nhiều khu vực.

```mermaid
flowchart LR
  Browser[React] --> API[Spring Boot]
  API --> DB[MongoDB]
  API --> N8N[n8n v3]
  N8N --> AI[OpenAI]
  API --> Mail[Máy chủ SMTP]
```

- `GET /api/health` kiểm tra MongoDB. `GET /api/config` báo trạng thái cấu hình mà trình duyệt cần.
- `POST /api/trip` và `POST /api/guide` nhận `Idempotency-Key`, trả mã job để thăm dò qua `GET /api/jobs/{jobId}`.
- `/api/trips` quản lý tour, phân trang, nhập tour từ trình duyệt, hội thoại, đề xuất, duyệt và hoàn tác.
- `POST /api/email` nhận `{ tripId, expectedRevision, email }` để gửi phiên bản đã lưu.
- `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/session` và `POST /api/auth/logout` quản lý tài khoản và phiên bằng cookie HTTP-only. Đọc, sửa và xóa tour được giới hạn theo chủ sở hữu.
- Danh mục dùng chung giữa React, Spring Boot và trình tạo workflow ở `frontend/src/data/catalog.json`. Web Speech API dùng khả năng nhận dạng và giọng đọc có trên trình duyệt.

## Kiểm tra

Sau đợt rà soát, prompt chỉnh tour đã được sửa để chỉ có một định dạng JSON đầu ra. Nếu đã import bản v3 cũ, có thể cập nhật trực tiếp hai Code node rồi Publish:

- `25 · Guide context and validation`: thay toàn bộ JavaScript bằng `workflows/patches/25-guide-code.js`.
- `28 · Guide answer parser`: thay toàn bộ JavaScript bằng `workflows/patches/28-guide-code.js`.

Hai file là nội dung Code node, không phải workflow để import. Để nhận cả sửa cảnh báo ngân sách/narration, cập nhật nội dung workflow v3 từ file JSON mới nhất; giữ hai webhook path và gán lại credential nếu cần. Tránh bật hai workflow có cùng đường dẫn webhook.

```powershell
npm test
npm run test:api
npm run build
node scripts/check-live.mjs
```

Để chạy kiểm thử tích hợp Spring Boot và MongoDB, cung cấp `MONGODB_TEST_URI` với URI replica set dùng cho kiểm thử rồi chạy `npm run test:api`. Kiểm thử đăng ký, phiên đăng nhập và lưu tour trên database tạm, đồng thời mô phỏng n8n. Khi biến này trống, Maven chạy các kiểm thử quy tắc và bỏ qua kiểm thử cần MongoDB.

Kiểm thử bao gồm ngân sách theo phòng/đêm, cảnh báo khoản thiếu, tránh cộng trùng, kiểm tra nguồn, đề xuất chỉnh tour, requestPatch, lỗi AI và thực thi code node v3 bằng mock đầu ra model. Không thay thế thử nghiệm với credential thật trên n8n Cloud.

`node scripts/check-live.mjs` gửi dữ liệu trống tới hai webhook để xác nhận workflow nhận yêu cầu và chạy bước kiểm tra đầu vào. Phép thử này không tạo tour hoặc gửi email. Để kiểm tra cả bước AI, đăng nhập vào ứng dụng, bỏ chọn demo và tạo một tour thử.
