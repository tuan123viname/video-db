# Video · KHTV + World Ahead

Danh sách video chung của hai kênh: ai đang làm video nào, video nào đề xuất làm, đang review, đã lên lịch, đã đăng. Mục đích là
để người trong nhóm, ở máy nào cũng thấy cùng một danh sách và không làm trùng chủ đề.

- **Dữ liệu**: một Google Sheet (tab `videos`, mỗi trường một cột, mở ra đọc và lọc được) với `apps-script.gs` làm máy chủ.
- **App**: `index.html`, một trang HTML/CSS/JS chạy trên điện thoại và máy tính, có thể thêm vào màn hình chính. Đăng trên GitHub Pages.
- **Lệnh `db`**: `db.mjs`, cho project KHTV và world-ahead (và cho Claude trong project) đọc / nhận / cập nhật video.

Cách làm giống app chi-tieu: Apps Script chỉ có một `doPost` kiểm mã bí mật, ghi trong khoá; mã chỉ lưu trên từng máy, không nằm
trong code. Trang công khai nhưng không chứa dữ liệu: không có mã thì không đọc được gì.

## Trường của một video

| Trường | Ý nghĩa |
|---|---|
| `id` | 6 ký tự, app / lệnh tự tạo |
| `channel` | `khtv` · `world-ahead` |
| `format` | `long` (video dài) · `short` |
| `title`, `description` | tiêu đề, mô tả |
| `status` | `de_xuat` (đề xuất làm) → `dang_lam` → `dang_review` → `chua_dang` (xong, chưa đăng) → `da_len_lich` → `da_dang`; `bo` (bỏ) |
| `owner` | người đang làm |
| `slug` | thư mục `src/videos/<slug>` trong project |
| `publish_at` | lịch đăng, giờ Việt Nam, `YYYY-MM-DD HH:mm` |
| `platforms` | `yt,fb,tiktok` |
| `youtube_url`, `facebook_url`, `sources`, `notes` | link sau khi đăng, nguồn, ghi chú |
| `created_by`, `created_at`, `updated_by`, `updatedAt`, `deleted` | máy chủ tự ghi |

Chống làm trùng:
- Thêm video mới thì app và lệnh `db` so tiêu đề (bỏ dấu) với mọi video của **cả hai kênh** và báo video gần giống.
- Hai người cùng sửa một video: người lưu sau trên bản cũ bị từ chối ("người khác vừa sửa"), không ghi đè.
- Video người khác đang giữ (đang làm → đã lên lịch) không đổi người làm được, trừ khi xác nhận (bấm Lưu lần hai / `--force`).

## Cài một lần (người giữ sheet)

1. Tạo một Google Sheet mới (tên tuỳ ý, ví dụ "Video KHTV + World Ahead").
2. **Tiện ích mở rộng → Apps Script**. Xoá code mẫu, dán toàn bộ `apps-script.gs`.
3. Đổi `const SECRET = '';` thành một chuỗi riêng từ 12 ký tự (ví dụ 24 ký tự ngẫu nhiên). **Không** sửa file trên máy.
4. **Triển khai → Tùy chọn triển khai mới → Ứng dụng web**:
   - Thực thi với tư cách: **Tôi**
   - Người có quyền truy cập: **Bất kỳ ai**
   Cho phép quyền khi Google hỏi. Chép địa chỉ `https://script.google.com/macros/s/…/exec`.
5. Lần gửi đầu tiên tự tạo tab `videos`, dòng tên trường và ô chọn cho kênh / loại / trạng thái.

Sửa `apps-script.gs` sau này: dán lại, rồi **Triển khai → Quản lý các bản triển khai → sửa → Phiên bản mới** (giữ nguyên địa chỉ).

## Mở app (mỗi người, mỗi máy)

1. Mở trang GitHub Pages của repo này (`https://<tài-khoản>.github.io/video-db/`). Điện thoại: Chia sẻ → Thêm vào Màn hình chính.
2. Cài đặt: nhập tên của bạn, địa chỉ `…/exec`, mã bí mật. Hoặc mở **link mời**: người đã cài bấm "Sao chép link mời"
   trong Cài đặt, gửi riêng cho người trong nhóm (link chứa mã), người nhận chỉ cần nhập tên.
3. App tự đồng bộ 20 giây một lần khi đang mở, và ngay sau mỗi lần lưu. Mất mạng vẫn sửa được; có mạng lại thì gửi.

Sửa thẳng trên Google Sheet cũng được: ghi lại `updatedAt` tự động (trigger `onEdit`), app thấy ở lần đồng bộ sau.

## Lệnh `db` trong project

Đặt repo này cạnh project: `~/projects/video-db` bên cạnh `~/projects/KHTV` và `~/projects/world-ahead`. Trong `.env` của project:

```
VIDEO_DB_URL=https://script.google.com/macros/s/…/exec
VIDEO_DB_SECRET=<mã bí mật>
VIDEO_DB_USER=<tên của bạn, giống tên trong app>
```

```bash
npm run db -- todo [--channel=khtv] [--format=short]      # đề xuất chưa ai nhận: cần làm gì
npm run db -- list [--channel=…] [--format=…] [--status=dang_lam,dang_review] [--owner=me] [--all] [--json]
npm run db -- show <id|slug>
npm run db -- check "<tiêu đề>"                           # chủ đề gần trùng ở cả hai kênh
npm run db -- add --channel=khtv --format=long --title="…" [--description=… --sources=… --notes=…]
npm run db -- claim <id|slug> --slug=<slug>               # nhận làm
npm run db -- set <id|slug> status=da_len_lich publish_at="2026-12-10 19:00" platforms=yt,fb
```

## Phát triển

```bash
npm test             # Apps Script trên Google Sheet giả, core, lệnh db, luồng bấm của app
npm run dev -- --seed # app + Apps Script giả ở http://localhost:8787 (địa chỉ …/exec và mã in ra màn hình)
```

Sửa `index.html` hay `core.js` thì tăng số `CACHE` trong `sw.js` để máy đã cài tải bản mới.
