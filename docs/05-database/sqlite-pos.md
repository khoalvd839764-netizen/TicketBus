# SQLite trên App Soát vé và đầu đọc cửa ra

Trạng thái: phần POS đã có code (2026-12-23), đầu đọc cửa ra chưa. Gói làm: [FE04](../../handoff-docs/frontend/FE04-app-soat-ve-sqlite-mat-mang.md).

Dữ liệu nào tải xuống, khi nào gửi lên: [online-offline](../00-architecture/online-offline.md) mục Đồng bộ, [offline-sync](../04-functions/offline-sync.md). File này chỉ nói lưu vào bảng nào.

## Quy ước
- Thời gian là số mili giây UTC (`INTEGER`), theo đồng hồ máy; độ lệch giờ nằm ở `current_shift` và `device_state`.
- Mã là `TEXT` (UUID); tiền là `INTEGER` (đồng); đúng/sai là 0/1.
- Bật `journal_mode = WAL`, `synchronous = FULL`, `foreign_keys = ON`. Chọn `FULL` vì mất điện không được mất lượt đã ghi.
- Khóa riêng của máy ở Android Keystore, khóa HMAC và token ở `expo-secure-store`; **không** nằm trong SQLite.

## Bảng tải xuống
Chỉ là bản sao, xóa đi tải lại được. Cập nhật một loại dữ liệu và số phiên bản của nó trong cùng một giao dịch.

```sql
CREATE TABLE ref_versions (          -- phiên bản đã có của từng loại dữ liệu
  kind          TEXT PRIMARY KEY,    -- BLACKLIST | REVOKED_CERTS | SERVER_KEYS | POLICY | ROUTE | PLANNED_TRIPS | VEHICLE_SCHEDULE
  version       INTEGER NOT NULL,
  downloaded_at INTEGER NOT NULL     -- blacklist cũ quá 24 giờ thì không mở ca mới
);
CREATE TABLE blacklist (             -- POS; đầu đọc cửa ra không tải
  target_type      TEXT NOT NULL CHECK (target_type IN ('CARD','USER','DEVICE','CHILD_PASS')),
  match_key        TEXT NOT NULL,    -- CARD: mã thẻ đọc được từ chip; loại khác: mã UUID
  reason           TEXT NOT NULL,
  child_qr_version INTEGER,          -- CHILD_PASS: chặn từ phiên bản này trở về trước
  PRIMARY KEY (target_type, match_key)
);
CREATE TABLE revoked_certs (         -- chứng chỉ điện thoại khách đã thu hồi
  device_id  TEXT PRIMARY KEY,
  revoked_at INTEGER NOT NULL
);
CREATE TABLE server_keys (           -- khóa công khai để kiểm chứng chỉ và QR trẻ em
  key_id     TEXT PRIMARY KEY,
  public_key BLOB NOT NULL,
  valid_to   INTEGER
);
CREATE TABLE policy (                -- mốc tuổi, giá nhóm trẻ em và cao tuổi, giới hạn lượt
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE routes (                -- POS: tuyến của ca; đầu đọc: các tuyến trong lịch xe
  id           TEXT PRIMARY KEY,
  ref          TEXT NOT NULL,
  name         TEXT NOT NULL,
  fare_mode    TEXT NOT NULL CHECK (fare_mode IN ('FLAT','STOP_COUNT')),
  exit_methods TEXT NOT NULL,        -- cách xuống đang bật, đã áp mặc định
  ticket_price INTEGER,              -- giá vé lẻ niêm yết (chiều cao hơn); đầu đọc để trống
  ticket_price_out INTEGER,          -- giá vé lẻ theo chiều; NULL thì dùng ticket_price
  ticket_price_back INTEGER
);
CREATE TABLE route_stops (
  route_id  TEXT NOT NULL REFERENCES routes(id) ON DELETE CASCADE,
  direction TEXT NOT NULL CHECK (direction IN ('OUT','BACK')),
  seq       INTEGER NOT NULL,
  stop_id   TEXT NOT NULL,
  name      TEXT NOT NULL,
  lat       REAL NOT NULL,
  lng       REAL NOT NULL,
  PRIMARY KEY (route_id, direction, seq)
);
CREATE TABLE planned_trips (         -- POS: chuyến dự kiến của ca
  id             TEXT PRIMARY KEY,
  direction      TEXT NOT NULL CHECK (direction IN ('OUT','BACK')),
  departure_at   INTEGER NOT NULL,
  arrival_at     INTEGER
);
CREATE TABLE vehicle_schedule (      -- chỉ đầu đọc cửa ra: xe chạy tuyến nào, lúc nào trong ngày
  route_id TEXT NOT NULL REFERENCES routes(id),
  start_at INTEGER NOT NULL,
  end_at   INTEGER NOT NULL,
  PRIMARY KEY (route_id, start_at)
);
```

## Bảng cục bộ
Dữ liệu gốc, mất là mất lượt. Không xóa khi cập nhật app.

```sql
CREATE TABLE device_state (          -- đúng một dòng
  id              INTEGER PRIMARY KEY CHECK (id = 1),
  last_seq        INTEGER NOT NULL DEFAULT 0,
  last_hmac       BLOB,              -- rỗng khi chưa có sự kiện nào
  clock_offset_ms INTEGER NOT NULL DEFAULT 0,
  clock_synced_at INTEGER,
  migrated_at     INTEGER            -- đã chuyển dữ liệu của bản cũ (secure-store); chỉ chuyển một lần
);
CREATE TABLE current_shift (         -- POS, tối đa một dòng; đầu đọc không dùng
  id            INTEGER PRIMARY KEY CHECK (id = 1),
  shift_id      TEXT NOT NULL UNIQUE,
  user_id       TEXT NOT NULL,
  user_name     TEXT NOT NULL,
  route_id      TEXT NOT NULL REFERENCES routes(id),
  vehicle_plate TEXT NOT NULL,
  opened_at     INTEGER NOT NULL,
  shift_json    TEXT NOT NULL,       -- ca và phân công đầy đủ, để mở lại app khi mất mạng
  complete      INTEGER NOT NULL DEFAULT 1,  -- 0 = máy không theo dõi từ đầu ca, số liệu thiếu
  base_json     TEXT,                -- số đã đếm của bản cũ, chỉ có sau khi chuyển dữ liệu
  sale_json     TEXT                 -- đợt bán vé đang dở
);
CREATE TABLE trips (                 -- mã do POS sinh, vì bấm bắt đầu chuyến được lúc mất mạng
  id           TEXT PRIMARY KEY,
  shift_id     TEXT NOT NULL,
  direction    TEXT NOT NULL CHECK (direction IN ('OUT','BACK')),
  started_at   INTEGER NOT NULL,
  ended_at     INTEGER,
  auto_closed  INTEGER NOT NULL DEFAULT 0,
  incident     INTEGER NOT NULL DEFAULT 0,  -- xe gặp sự cố giữa chuyến
  current_seq  INTEGER NOT NULL DEFAULT 1,  -- trạm hiện tại
  stop_source  TEXT NOT NULL DEFAULT 'GPS' CHECK (stop_source IN ('GPS','MANUAL'))
);
CREATE UNIQUE INDEX one_open_trip ON trips (shift_id) WHERE ended_at IS NULL;
CREATE TABLE events (                -- mọi sự kiện, chỉ thêm; chỉ các cột trạng thái gửi được sửa
  seq          INTEGER PRIMARY KEY,  -- số thứ tự của máy, tăng 1, không nhảy
  event_id     TEXT NOT NULL UNIQUE, -- UUIDv7, chống trừ tiền hai lần
  kind         TEXT NOT NULL CHECK (kind IN ('SCAN','TRIP_START','TRIP_END')),
  trip_id      TEXT,                 -- rỗng ở đầu đọc cửa ra
  tap          TEXT CHECK (tap IN ('ON','OFF')),
  method       TEXT,
  subject_key  TEXT,                 -- để tìm lượt trùng: mã thẻ, mã tài khoản, băm CCCD hoặc mã trẻ em
  occurred_at  INTEGER NOT NULL,
  payload      TEXT NOT NULL,        -- JSON đúng như sẽ gửi, HMAC tính trên chuỗi này
  prev_hmac    BLOB,
  hmac         BLOB NOT NULL,
  pos_result   TEXT CHECK (pos_result IN ('GREEN','RED','YELLOW')),
  cash_amount  INTEGER NOT NULL DEFAULT 0,  -- vé lẻ, để tính tiền phải nộp
  receipt_no   TEXT UNIQUE,
  printed      INTEGER NOT NULL DEFAULT 1,  -- 0 = máy in hết giấy, cho in lại
  send_state   TEXT NOT NULL CHECK (send_state IN ('SENDING','QUEUED','ACKED')),
  attempts     INTEGER NOT NULL DEFAULT 0,
  acked_at     INTEGER,
  server_result TEXT,                -- kết quả của server: GREEN | RED | YELLOW hoặc mã từ chối; rỗng = chưa trả lời
  shift_id     TEXT,                 -- để dựng sổ ca và dọn theo ca
  user_id      TEXT NOT NULL DEFAULT '',   -- người ghi; chỉ người đó gửi (trừ máy đã thu hồi)
  shown        INTEGER NOT NULL DEFAULT 0, -- máy đã hiện Xanh
  comp_of      TEXT,                 -- lượt bù: event_id của lượt gốc
  in_base      INTEGER NOT NULL DEFAULT 0  -- đã đếm trong base_json
);
CREATE INDEX events_shift ON events (shift_id);
CREATE INDEX events_comp ON events (comp_of) WHERE comp_of IS NOT NULL;
CREATE INDEX events_to_send ON events (seq) WHERE send_state <> 'ACKED';
CREATE INDEX events_duplicate ON events (trip_id, subject_key, tap);
```

## Quy tắc ghi
- **Ghi trước, gửi sau.** Tăng `last_seq`, tính HMAC, thêm dòng `events` và cập nhật `last_hmac` trong **một giao dịch**, rồi mới gọi server. Tắt app giữa chừng thì hoặc có đủ, hoặc không có gì.
- **Một kết nối duy nhất**, mọi lệnh (cả đọc) xếp hàng; giao dịch tự `BEGIN IMMEDIATE`/`COMMIT`. Không dùng `withExclusiveTransactionAsync` vì nó mở kết nối khác.
- **Chuyến và sổ ca:** `TRIP_START`, `TRIP_END` ghi `events` và `trips` trong cùng giao dịch. Số lượt, tiền, danh sách đã quẹt không lưu riêng mà dựng từ `trips` + `events`.
- **Lượt bù:** máy đã hiện Xanh mà server trả `INSUFFICIENT_BALANCE` hoặc `IN_DEBT` thì ghi thêm một `SCAN` mới (`mode = PENDING`, cùng giờ quét) trong cùng giao dịch đánh dấu `ACKED` lượt cũ, để server ghi nợ.
- **`send_state`:** lượt online ghi `SENDING`, server trả lời thì `ACKED`; quá hạn thì `QUEUED`. Lượt offline ghi thẳng `QUEUED`. Mở lại app thì mọi dòng `SENDING` chuyển thành `QUEUED`.
- **Hàng đợi** là các dòng `QUEUED`, gửi theo `seq` tăng dần. Đủ 50.000 dòng thì không nhận lượt offline mới.
- **Bắt đầu, kết thúc chuyến cũng là sự kiện** trong cùng chuỗi, vì lượt quét cần chuyến có trước ở server.
- **Lượt trùng:** POS tìm theo `trip_id` + `subject_key`, tính lượt server cho Xanh hoặc chưa trả lời; đầu đọc cửa ra tìm theo `subject_key` trong 10 phút gần nhất. Đổi trạm chỉ sửa `trips`, không tạo sự kiện.
- **Dọn dữ liệu:** kết ca thành công (mọi dòng `ACKED`) thì xóa `events`, `trips`, `current_shift`; giữ `device_state` để chuỗi băm nối tiếp sang ca sau. Ca còn lượt chờ thì giữ `events`, `trips` của ca đó; máy đã thu hồi gửi bù xong thì dọn. Đầu đọc xóa dòng `ACKED` cũ quá 7 ngày.
- **Riêng tư:** không lưu số CCCD, tên khách, số dư. CCCD chỉ là mã băm và năm sinh.

## Nâng phiên bản
Dùng `PRAGMA user_version`, mỗi phiên bản một bước chạy trong giao dịch. Bảng tải xuống được xóa tạo lại; bảng cục bộ chỉ được thêm cột hoặc thêm bảng. Không nâng khi hàng đợi còn dòng mà bước đó phải sửa `payload`, vì HMAC sẽ sai.
