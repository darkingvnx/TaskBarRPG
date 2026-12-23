# Custom Sprite Atlases (Auto-Load)

Thả các cặp file `.png` + `.json` (PixiJS Texture Atlas, có thể cắt tự động bằng `tools/slice_sprites.py`) vào thư mục `assets/sprites/` này — game sẽ tự động ưu tiên dùng ảnh thật thay cho sprite 64×64 vẽ bằng code:

- **Nhân vật theo hệ phái:** `hero_knight.json`, `hero_archer.json`, `hero_mage.json`, `hero_assassin.json`, `hero_summoner.json` (hoặc `hero.json` dùng chung; gồm animations `idle`, `run`, `attack`).
- **Quái vật:** `monsters.json` (animations `slime`, `goblin`, `skeleton`) hoặc tách lẻ `slime.json`, `goblin.json`, `skeleton.json`.
- **Đệ tử Triệu Hồi Sư:** `summon_wolf.json`, `summon_spirit.json`, `summon_golem.json`.
- **Vật phẩm:** `items.json` (`item_sword`, `item_armor`, `item_ring`, `item_chest`, `item_coin`).
