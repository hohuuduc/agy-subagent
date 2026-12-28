---
name: agy-live
description: Giao việc cho AGY Subagent và tiếp tục phiên qua CLI trong Codex trên Windows.
---
Agent chỉ dùng CLI. Không khởi động máy chủ Monitor, mở giao diện, đọc nhật ký hoặc chụp màn hình. Người dùng tự bật Monitor.

Chạy Node ngoài sandbox từ thư mục dự án. Dùng đường dẫn tuyệt đối tới các script cạnh SKILL.md.

1. Giao việc bằng `node live.cjs [--resume ID] [--edit] [--timeout giây] [--model tên] [--effort low|medium|high] "nhiệm vụ"`. Chỉ dùng `--edit` khi được phép sửa. Bỏ qua `--model` và `--effort` để dùng thiết lập mặc định của AGY.
2. Mở phiên mới cho việc độc lập. Với việc nối tiếp, tra ID phiên AGY trong cuộc trò chuyện hiện tại bằng `node panel.cjs --list`, rồi dùng `--resume ID`. Đây là cách duy nhất agent được chạy panel.cjs. Tiến trình vẫn được lưu khi Monitor tắt.
3. Giao đúng phạm vi, yêu cầu kết quả ngắn gọn. Không gửi bí mật hoặc giao trùng. Chờ tiến trình kết thúc. stdout chứa câu trả lời cuối. Mã thoát khác 0 là thất bại. Kiểm chứng kết quả và báo ngắn gọn.

Người dùng nhấp đúp vào `AGY Monitor.cmd` cạnh `SKILL.md` rồi chọn hội thoại trên trang chủ. Không cần nhập ID. Khi được hỏi, agent chỉ cung cấp liên kết đến tệp này. Tiến trình vẫn được lưu khi Monitor tắt.
