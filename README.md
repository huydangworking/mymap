# mymap

Công cụ vẽ sơ đồ tư duy (mindmap) chạy hoàn toàn trên trình duyệt, vẽ bằng Canvas, không cần cài đặt hay máy chủ.

## Tính năng
- Bố cục trái → phải, vẽ mượt với bản đồ lớn (chỉ vẽ phần đang nhìn thấy)
- Tự động lưu vào trình duyệt (IndexedDB), hoàn tác/làm lại, Focus mode, ghi chú chi tiết, Sticky Note
- Kéo thả nhánh: thả giữa nhánh khác = làm con, thả mép trên/dưới = sắp xếp thứ tự
- Điều hướng bằng phím mũi tên, Tìm kiếm, Vừa khung, Chủ đề sáng/tối, nhánh nhiều màu
- Lưu thẳng vào file `.json` (Chrome/Edge; trình duyệt khác sẽ tải xuống), mở `.json`/`.md`, kéo thả file vào trang để mở, xuất SVG, PNG và Markdown.
- Cài được như ứng dụng và chạy offline (PWA) khi mở qua GitHub Pages. Đọc được file `.json` của bản mymap cũ.

## Phím tắt chính
`Tab` nhánh con · `Enter` nhánh ngang · mũi tên: di chuyển · `Space/F2` sửa · `zz` ghi chú · `ff` focus · `/` gập · `Delete` xóa · `Ctrl+F` tìm · `Ctrl+0` vừa khung · `Ctrl+S` lưu file

## Đưa lên GitHub Pages
1. Tạo repo mới trên github.com (ví dụ `mymap`), chọn **Public**.
2. Bấm **Add file → Upload files**, kéo thả *toàn bộ nội dung* thư mục này (`index.html`, `css`, `js`, `README.md`) vào, rồi **Commit changes**.
3. Vào **Settings → Pages**. Ở *Build and deployment*, chọn **Deploy from a branch**, nhánh `main`, thư mục `/ (root)`, bấm **Save**.
4. Đợi 1–2 phút, truy cập `https://<tên-github>.github.io/mymap/`.

Cũng có thể mở trực tiếp `index.html` bằng trình duyệt để dùng offline.
