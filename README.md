# AGY Subagent

Chạy `npm run build` từ thư mục gốc để tạo plugin tại chỗ.

Chạy `node skills/agy-live/panel.cjs --home` để mở Monitor tại http://127.0.0.1:8787/.

| Nguồn | Đích |
| --- | --- |
| `src/agy-live/` | `skills/agy-live/` |
| `src/ui/` | `skills/agy-live/panel.html` |
| `src/plugin/plugin.json` | `.codex-plugin/plugin.json` |
| `src/plugin/marketplace.json` | `.agents/plugins/marketplace.json` |

Chỉnh sửa trong `src/` rồi build lại. Hướng dẫn điều phối AGY nằm trong `AGENTS.md` ở gốc dự án.
