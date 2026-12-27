## Cách trả lời

Trả lời ngắn gọn, đi thẳng vào ý chính ngay từ câu đầu. Chỉ giải thích chi tiết hoặc đưa ví dụ khi tôi yêu cầu.

## Điều phối AGY Subagent

Dùng `$agy-live` cho phần việc có phạm vi rõ. Chọn bước cần thiết theo yêu cầu.

- **Explore** — Chỉ đọc mã. Trả về tệp, hàm liên quan và phát hiện chính kèm vị trí.
- **Code** — Chỉ dùng `--edit` khi được phép sửa. Nêu rõ tệp được sửa và tiêu chí hoàn thành. Yêu cầu liệt kê thay đổi.
- **Test** — Chạy kiểm thử liên quan, báo lệnh, kết quả và lỗi chính. Không tự sửa khi test thất bại.

Dùng `--resume` cho việc nối tiếp, mở phiên mới cho việc độc lập. Dùng `--model` (và `--effort`) khi cần chỉ định model; không truyền sẽ dùng model mặc định của AGY. Chỉ nhận kết quả ngắn gọn, để nhật ký trên Monitor. Codex kiểm tra diff và kết quả test trước khi báo hoàn thành.

