# AGY Subagent

Máy chủ MCP cục bộ, HTTP API và Monitor UI tại `http://127.0.0.1:8787/` giúp Codex điều phối AGY CLI trên Windows.

## Yêu cầu

- Windows với PowerShell 5.1 trở lên
- Node.js `>= 22` (`node.exe`, `npm.cmd`)
- `agy.exe` và `codex.exe` đã có trong `PATH`
- Cổng `8787` trên `127.0.0.1` chưa bị chiếm

## Cài đặt

Chạy lần lượt từ thư mục gốc dự án bằng PowerShell:

```powershell
.\scripts\install.ps1
.\scripts\startup.ps1
```

- `scripts/install.ps1`: build plugin, cài runtime vào `%LOCALAPPDATA%\AgySubagent\runtime`, tạo token cục bộ tại `%LOCALAPPDATA%\AgySubagent\token` và biến môi trường người dùng `AGY_MCP_TOKEN`, đăng ký marketplace `agy-subagent`, cài plugin `agy-live@agy-subagent` và đăng ký MCP server `agy` tại `http://127.0.0.1:8787/mcp`.
- `scripts/startup.ps1`: tạo Scheduled Task `AGY Subagent 8787` tự khởi động khi đăng nhập Windows, khởi chạy ngay và kiểm tra `http://127.0.0.1:8787/health`.

Sau khi cài xong:
1. Khởi động lại Codex để nhận đủ 5 MCP tool: `agy_run`, `agy_resume`, `agy_list`, `agy_status`, `agy_cancel`.
2. Mở Monitor tại http://127.0.0.1:8787/.

## Gỡ cài đặt

Chạy trong PowerShell:

```powershell
Stop-ScheduledTask -TaskName 'AGY Subagent 8787' -ErrorAction SilentlyContinue
Unregister-ScheduledTask -TaskName 'AGY Subagent 8787' -Confirm:$false -ErrorAction SilentlyContinue
Get-NetTCPConnection -LocalPort 8787 -State Listen -ErrorAction SilentlyContinue |
  ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }

codex mcp remove agy
codex plugin remove agy-live@agy-subagent
codex plugin marketplace remove agy-subagent

[Environment]::SetEnvironmentVariable('AGY_MCP_TOKEN', $null, 'User')
Remove-Item -LiteralPath (Join-Path $env:LOCALAPPDATA 'AgySubagent') -Recurse -Force -ErrorAction SilentlyContinue
```

Nếu muốn giữ lại lịch sử phiên, chỉ xóa `runtime`, `marketplace` và `token` bên trong `%LOCALAPPDATA%\AgySubagent` thay vì xóa cả thư mục (lịch sử nằm ở `threads/`). Sau đó khởi động lại Codex.

## Phát triển

- `npm run build`: tạo các tệp plugin, cấu hình MCP và `panel.html`.
- `npm test`: chạy bộ kiểm thử (`node --test tests/*.test.cjs`).
- `npm start`: chạy trực tiếp `src/agy-live/server.cjs` (cần có `%LOCALAPPDATA%\AgySubagent\token`).

| Nguồn | Đích |
| --- | --- |
| `src/agy-live/SKILL.md` | `skills/agy-live/SKILL.md` |
| `src/ui/` | `skills/agy-live/panel.html` |
| `src/plugin/plugin.json` | `.codex-plugin/plugin.json`, `plugin.json` |
| `src/plugin/marketplace.json` | `.agents/plugins/marketplace.json` |
| `scripts/build.cjs` | `mcp.json`, `.mcp.json` |

Chỉnh sửa mã trong `src/`, sau đó chạy `npm run build` và `npm test`. Không sửa trực tiếp các tệp đã sinh. Hướng dẫn điều phối AGY nằm trong `AGENTS.md`.
