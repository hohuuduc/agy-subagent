---
name: agy-live
description: Dùng khi người dùng muốn giao việc cho AGY Subagent, tiếp tục phiên, xem trạng thái hoặc hủy tác vụ qua MCP trên Windows.
---

Dùng các công cụ MCP của AGY. Lấy thread từ CODEX_THREAD_ID của hội thoại hiện tại và cwd là đường dẫn tuyệt đối của dự án đang mở. Nếu cần, đọc hai giá trị bằng PowerShell với $env:CODEX_THREAD_ID và (Get-Location).Path. Không dùng ID của hội thoại khác.

- Gọi agy_run với thread, cwd và task cho nhiệm vụ mới. Chỉ dùng edit=true khi người dùng cho phép sửa tệp. Có thể truyền model, effort hoặc timeout tính bằng giây (timeout chỉ là mốc chờ mềm, hết giờ không tự hủy tiến trình).
- Gọi agy_list với thread để tìm conversationId. Gọi agy_resume với thread, cwd, conversationId và task cho việc nối tiếp.
- Lưu runId trả về. Gọi agy_status với thread và runId (có thể truyền wait tối đa 60 giây để chờ đến khi xong hoặc hết mốc chờ) cho đến khi running=false. Nếu timedOut=true mà vẫn muốn đợi tiếp, gọi agy_status kèm extend=<giây> (và tùy chọn wait) để đăng ký chờ thêm trên cùng runId; nếu không đợi nữa thì gọi agy_cancel. Kiểm tra ok, answer và error. Không giao trùng khi mất kết nối.
- Gọi agy_cancel với thread và runId khi cần dừng tác vụ.
- Nếu gọi MCP bị lỗi kết nối tới 127.0.0.1:8787 (máy chủ chưa chạy), chạy `powershell -NoProfile -ExecutionPolicy Bypass -File "$env:LOCALAPPDATA\AgySubagent\start.ps1"` để khởi động lại, rồi kiểm tra `agy_list` trước khi thử lại (tránh giao trùng tác vụ).

Không gửi bí mật. Kiểm chứng kết quả, báo ngắn gọn. Monitor ở http://127.0.0.1:8787/. Không chạy thêm máy chủ theo từng hội thoại.
