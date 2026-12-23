# Taskbar RPG (Windows 10/11)

Ứng dụng game Idle Pixel Art RPG siêu nhẹ chạy trực tiếp trên thanh Taskbar Windows 10/11, xây dựng với **Tauri v2**, **Rust Win32 API**, **PixiJS v8**, và **Tailwind CSS**.

## Tính năng chính
- **Bám dính thanh Taskbar (`win32_dock.rs`):** Tự động dò `Shell_TrayWnd`, nền trong suốt hoàn toàn (`WS_EX_LAYERED`), luôn nổi trên Taskbar (`HWND_TOPMOST`), ẩn khỏi Taskbar & `Alt + Tab` (`WS_EX_TOOLWINDOW`), không cướp focus (`WS_EX_NOACTIVATE`), tự đồng bộ DPI & độ phân giải.
- **Xuyên chuột thông minh (Dynamic Click-Through):** Click xuyên qua khoảng trống xuống các icon Taskbar; tự động bắt chuột khi di vào Nhân vật, Quái vật, Vật phẩm rơi hoặc bảng Popup UI.
- **Tối ưu tài nguyên:** Tự động ẩn và dừng render WebGL khi mở ứng dụng/game toàn màn hình (`SHQueryUserNotificationState`), khóa 30 FPS mặc định, Object Pooling cho số sát thương và hiệu ứng chém.
- **Gameplay RPG:** Auto-battle, Click-to-Crit, nhặt đồ hoặc tự nhặt sau 5 giây, Popup RPG (Nhân vật, Túi đồ so sánh chỉ số, Cửa hàng, Bản đồ: Rừng Slime / Hang Goblin / Lâu Đài Xương), tự động lưu mỗi 30 giây vào `%APPDATA%/TaskbarRPG/save.json`.
- **AI Asset Ready:** Sẵn Texture Atlas Pixel Art placeholder + công cụ `tools/slice_sprites.py` (Pillow + `rembg`) cắt và xuất JSON chuẩn PixiJS v8.

## Hướng dẫn chạy trên Windows
```bash
npm install
npm run tauri dev
```

Build bản cài đặt gọn nhẹ (`.msi` / `.exe`):
```bash
npm run tauri build
```

## Thay Sprite Sheet AI bằng `tools/slice_sprites.py`
```bash
pip install -r tools/requirements.txt

# Cắt sprite sheet nhân vật 4 cột x 3 hàng (idle, run, attack) ra 32x32 Pixel Art
python tools/slice_sprites.py my_ai_hero.png --name hero --cols 4 --rows 3 \
  --animations idle,run,attack --cell-size 32 --out-dir assets/sprites
```
