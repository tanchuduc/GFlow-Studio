# Google Flow Studio Plugin (`gflow`) v1.2.0

Plugin Antigravity tích hợp **Google Flow (`gflow-cli`)** gồm 2 lớp:
1. **MCP Server (`gflow_cli`) + Skill (`gflow-studio`) + Rule báo cáo credit tự động:** Agent gọi trực tiếp Google Flow (Veo 3.1, Omni, Nano Banana) và tự động hiển thị thẻ báo cáo số credit tiêu thụ + số dư còn lại ngay trong khung chat.
2. **Giao diện GFlow Studio (`gflow_studio`):** Mở từ sidebar trái hoặc menu `+` ở side pane để quản lý nhiều tài khoản Flow (`+ Add account`, chuyển đổi 1 click), xem tổng credit pool, biểu đồ model, lịch sử render và form tạo nhanh.

---

## Cài đặt nhanh (1 phút)

### Yêu cầu trước khi cài
1. **Node.js 20+** (`node -v`)
2. **`gflow-cli`** đã cài trên máy:
   ```powershell
   pip install -U gflow-cli
   playwright install chromium
   ```
   *(Hoặc dùng `uv tool install gflow-cli`)*

### Windows
1. Giải nén file `gflow-studio-plugin-v1.2.0.zip`.
2. **Nhấp đúp vào file `install.bat`** (hoặc chạy `powershell -ExecutionPolicy Bypass -File .\install.ps1`).
3. Mở lại (hoặc refresh) ứng dụng **Antigravity** → thấy mục **GFlow Studio** trên thanh sidebar trái.
4. Vào **GFlow Studio → Accounts & Credits → `+ Add account`** để đăng nhập tài khoản Google Flow bằng Chrome (chỉ cần làm 1 lần cho mỗi tài khoản).

### macOS / Linux
```bash
chmod +x install.sh
./install.sh
```

---

## Bảo mật
- Gói cài đặt **không chứa** cookie, phiên đăng nhập hay lịch sử tài khoản cá nhân của người chia sẻ.
- Mỗi người dùng đăng nhập tài khoản Google Flow riêng trên máy của mình qua Chrome (`gflow auth login`).
