---
name: agy-live
description: Giao việc cho AGY Subagent, tiếp tục phiên hoặc mở Monitor trong Codex trên Windows.
---
Chạy Node ngoài sandbox từ thư mục dự án. Dùng đường dẫn tuyệt đối tới các script cạnh SKILL.md.
1. Chạy node panel.cjs. Mở URL trả về trong Codex bằng cua_repl, iab visible:true. Dùng lại tab nếu có, đánh dấu markDeliverable. Không đọc nhật ký, chụp màn hình hoặc đưa lịch sử Monitor vào ngữ cảnh. Khi mở mới có thể mở tab trống rồi goto URL. Nếu chỉ xem Monitor, dừng ở đây.
2. Chạy node live.cjs [--resume ID] [--edit] [--timeout giây] [--model tên] [--effort low|medium|high] "nhiệm vụ". Chỉ dùng --edit khi được phép sửa. Tham số --model (và --effort) là tùy chọn; không truyền sẽ dùng model mặc định của AGY. Khi cần tiếp tục, dùng node panel.cjs --list để tra ID đúng phiên của chat này. Việc độc lập dùng phiên mới.
3. Giao đúng phạm vi, yêu cầu chỉ trả lời kết quả ngắn gọn. Chờ tiến trình kết thúc. stdout chỉ chứa câu trả lời cuối. Mã thoát khác 0 là thất bại. Không giao trùng. Kiểm chứng kết quả và báo ngắn gọn. Không gửi bí mật.
