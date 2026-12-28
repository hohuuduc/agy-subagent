## Cách trả lời

Trả lời ngắn gọn, đi thẳng vào ý chính ngay từ câu đầu. Chỉ giải thích chi tiết hoặc đưa ví dụ khi tôi yêu cầu.

## Điều phối AGY Subagent

Dùng `$agy-live` cho phần việc có phạm vi rõ. Chọn bước cần thiết theo yêu cầu.

- **Explore** — Chỉ đọc mã. Trả về tệp, hàm liên quan và phát hiện chính kèm vị trí.
- **Code** — Chỉ dùng `--edit` khi được phép sửa. Nêu rõ tệp được sửa và tiêu chí hoàn thành. Yêu cầu liệt kê thay đổi.
- **Test** — Chạy kiểm thử liên quan, báo lệnh, kết quả và lỗi chính. Không tự sửa khi test thất bại.

Agent chỉ dùng CLI. Giao việc bằng `live.cjs`, tra ID phiên bằng `panel.cjs --list`. Không khởi động máy chủ Monitor, mở giao diện hoặc đọc nhật ký.

Dùng `--resume` cho việc nối tiếp và mở phiên mới cho việc độc lập. Dùng `--model` và `--effort` khi cần. Nếu bỏ qua, AGY dùng thiết lập mặc định. Yêu cầu kết quả ngắn gọn. Codex kiểm tra diff và kết quả test trước khi báo hoàn thành.

### Người dùng tự bật Monitor

Người dùng nhấp đúp vào `AGY Monitor.cmd` cạnh `SKILL.md` rồi chọn hội thoại trên trang chủ. Không cần nhập ID. Khi được hỏi, agent chỉ cung cấp liên kết đến tệp này. Tiến trình vẫn được lưu khi Monitor tắt.
