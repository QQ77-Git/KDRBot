# KDRBot

<img src="build/icon.png" width="96" alt="KDRBot icon">

**King Dies Rich** 自動遊玩 bot（Steam 版）／An auto player for **King Dies Rich** (Steam version).

Created by QQ7 ❤️

[中文](#中文) · [English](#english)

## 中文

> **免責聲明**
> - 非官方工具，與遊戲作者、發行商及 Valve／Steam 無關，也未獲其授權或背書。遊戲名稱與相關權利屬原權利人所有。
> - 本專案不含遊戲程式或素材，需自行擁有遊戲。
> - 使用自動化工具可能違反遊戲或平台的使用條款，並可能導致帳號受限、成績失效、存檔損壞或遺失。
> - 本工具依「現狀」提供，不附任何保證。使用風險由使用者自行承擔，作者不對任何損失負責。

### 下載與使用
1. 從 [Releases](https://github.com/QQ77-Git/KDRBot/releases/latest) 下載 `KDRBot.zip`，解壓到可寫入的位置。`KDRBot` 資料夾內有 `KDRBot.exe` 和 `config.json`（紀錄和存檔備份會建在裡面）。
2. 開著 Steam，雙擊 `KDRBot.exe`（遊戲若已從 Steam 開著，bot 會關掉它再重新開啟）。

需求：Steam 版 King Dies Rich（預設安裝路徑；其他路徑設環境變數 `KDR_EXE`）。exe 未簽章，Windows SmartScreen 可能跳出警告。內含 [Node.js](https://github.com/nodejs/node/blob/main/LICENSE) 執行環境。

自行打包（需 Node.js 22 以上）：`.\build.ps1`

- 只開一個判斷視窗，有開始／暫停／停止／結束按鈕與每個決定的紀錄。
- 按視窗 X 或電源鈕會結束 bot；放背景請最小化。
- 遊戲在背景或最小化也能跑，不使用滑鼠鍵盤；bot 啟動的遊戲會靜音。

### 功能
| 項目   | 做法                                              |
| ---- | ----------------------------------------------- |
| 戰鬥   | 自動瞄準與投擲，加上怪物優先順序；自動遊玩時滑鼠不影響瞄準                   |
| 王國升級 | 照 `kingdom-order.json` 的順序；戰力增加量比不上鍛造的節點先讓給鍛造                    |
| 裝備   | 依傷害（權重 2 倍）、堅韌、金幣加成換裝；鍛造（挑每金幣戰力最高的部位）、賭裝（最弱部位優先）、販賣；珍藏殿鍛造與升階（依每碎片實際提升的戰力挑選，備用傳奇升階後能贏過身上裝備就升並換上），拿到新傳奇會進珍藏殿看一次；牽涉傳奇、套裝時以背景模擬戰鬥決定要不要換 |
| 市場   | 評分提升 3% 以上，且每金幣傷害達下一級 Royal Armament 的一半才買      |
| 寶石   | 合成、鑲王座、傳奇王座寶石（用背景模擬戰鬥比較）、賣備用寶石                             |
| 領獎   | 離線金幣、寶庫、金幣堆、周目禮物、信件、名人堂碎片                       |
| 選關   | 每關取樣後刷金幣/分鐘最高的；每 6 場推最高關；龍之側廳                   |
| 教學   | 讀遊戲自己的教學步驟並照做                                   |
| 王中之王 | 不代打；bot 執行或暫停中擋下入口並提醒，按停止後自己打，「眾神之禮」時在判斷視窗建議一張卡 |

### 設定檔
改完重啟 bot 生效。`config.json` 必須放在 `KDRBot.exe` 旁邊，直接編輯即可。王國順序已內建；要修改，就把本儲存庫的 `kingdom-order.json` 放到旁邊再改。

**`config.json`**

| 鍵                | 預設                  | 說明                                      |
| ---------------- | ------------------- | --------------------------------------- |
| autoAim          | true                | 自動戰鬥。false = 自己打，bot 只管養成與開場            |
| gameSpeed        | 1                   | 遊戲速度倍率，大於 1 才會加速。加速可能被檢測（聯賽可能標記）        |
| priority         | 見下方                 | 優先攻擊的怪物，數字越大越優先；刪掉的怪物不特別處理。石像鬼（gargoyle）只在俯衝蓄力時優先打（打中可中斷俯衝），其他時間交給自動瞄準 |
| bossPriority | ["gargoyle", "candle_bearer", "marauder"] | 首領在場時仍照 `priority` 追打的怪物 |
| chaseMinHealth   | 0.5                 | 生命低於此比例時不追劫掠者（marauder）                 |
| minSiegeMinutes  | 6                   | 一場至少打幾分鐘才考慮撤退                           |
| maxSiegeMinutes  | 25                  | 一場最多幾分鐘                                 |
| retreatRateRatio | 0.5                 | 金幣速率掉到本場高峰的這個比例就撤退                      |
| pushEvery        | 6                   | 每幾場推一次最高關                               |
| forgeShare       | 0.25                | 收入中存作鍛造基金的比例                            |
| gambleShare      | 0.1                 | 收入中存作賭裝基金的比例，0 = 不賭                     |
| forgeLegendary   | true                | 是否用碎片做珍藏殿鍛造與升階                          |
| marketMinGain    | 0.03                | 市場商品至少提升這麼多評分才買（0.03 約 3%）              |
| keepPerSlot      | 3                   | 每個部位保留最好的幾件                             |
| sellRarities     | ["normal", "magic"] | 允許自動賣掉的稀有度；上鎖的不賣                        |
| panel.port       | 8765                | 判斷視窗的本機連接埠                              |
| panel.open       | true                | 啟動時自動開視窗                                |

priority 預設：gargoyle 105、marauder 100、candle_bearer 95、shaman 90、ghoul 80、spitter 70、sporecap 60、hornet 30。

**`kingdom-order.json`**：王國購買順序。每項是 `節點代號:目標等級`，例如 `"m2:4"` 表示把 m2 升到 4 級。由前往後買，錢不夠就存；清單買完後改買最便宜的。算得出戰力提升的節點，若每金幣效益不如鍛造，會先鍛造；收入、解鎖等算不出的節點照順序買。

### 注意
- 遊戲執行時本機 `127.0.0.1:9222` 開著除錯埠，本機其他程式也能控制遊戲。
- 每次啟動備份存檔到 `backup\`。
- 「王中之王」（每週競賽）不代打：由你自己進場和操作，bot 在執行或暫停中會擋下王中之王入口並提示先按「停止」；偵測到比賽後停手，只在「眾神之禮」出現時於判斷視窗建議一張卡。外掛工具仍可能違反遊戲或聯賽條款。加速會讓進度快於遊玩時數，之後參加聯賽可能被標記。
- 遊戲改版可能讓 bot 失效。

## English

> **Disclaimer**
> - Unofficial tool, not affiliated with, authorised or endorsed by the game's author, its publisher or Valve/Steam. The game's name and related rights belong to their owners.
> - No game code or assets are included; you need to own the game.
> - Automation may break the terms of the game or platform and may lead to account restrictions, voided scores, or a damaged or lost save.
> - Provided "as is", without warranty of any kind. You use it at your own risk; the author is not liable for any loss.

### Download and use
1. Download `KDRBot.zip` from [Releases](https://github.com/QQ77-Git/KDRBot/releases/latest) and extract it somewhere writable. The `KDRBot` folder holds `KDRBot.exe` and `config.json` (logs and save backups are created inside).
2. With Steam running, double-click `KDRBot.exe`. A game already opened from Steam is closed and reopened by the bot.

Requires King Dies Rich on Steam (default install path; set `KDR_EXE` otherwise). The exe is unsigned, so Windows SmartScreen may warn. It contains the [Node.js](https://github.com/nodejs/node/blob/main/LICENSE) runtime.

To build it yourself (Node.js 22 or newer): `.\build.ps1`

- One window opens with start / pause / stop / quit buttons and a log of every decision.
- Closing the window or pressing the power button ends the bot; minimise it to keep it running.
- The game keeps running in the background or minimised, without using your mouse or keyboard. A game started by the bot is muted.

### Features
| Area | Behaviour |
| --- | --- |
| Combat | Automatic aiming and throwing plus monster priorities; your mouse does not move the aim while the bot plays |
| Kingdom | Order from `kingdom-order.json`; a node that adds less power per gold than forging gives way to the Forge |
| Gear | Equips by damage (weighted twice), toughness and gold bonus; forges the place with the most power per gold, gambles for the weakest slot first, sells; forges and ranks up Hoard items (picked by real power gained per shard; a spare legendary is ranked up and worn when that beats the equipped one), visits the Hoard after getting a new one; swaps involving legendary or set pieces and legendary gems are settled by simulated sieges run in the background |
| Market | Buys at 3% or better, if damage per gold is at least half that of the next Royal Armament level |
| Gems | Merging, throne sockets, legendary throne gems, selling spares |
| Rewards | Offline gold, vault, gold piles, circle gift, letters, Hall of Fame shards |
| Stages | Samples each stage, farms the best gold per minute, pushes the highest every 6th siege; dragon hall |
| Tutorial | Reads the game's own tutorial step and follows it |
| King of Kings | Not played by the bot; the entry is blocked with a reminder while it runs or is paused. Press stop and play yourself; at "Gifts of the Gods" the window suggests a card |

### Settings files
Restart the bot to apply changes. `config.json` must sit beside `KDRBot.exe`; edit it directly. The kingdom order is built in; to change it, put `kingdom-order.json` from this repository beside the exe and edit it.

**`config.json`**

| Key | Default | Meaning |
| --- | --- | --- |
| autoAim | true | Fight automatically. false = you fight, the bot only manages progress |
| gameSpeed | 1 | Game speed multiplier; only values above 1 speed up. Speeding up may be detected (a league may flag you) |
| priority | see below | Monsters to attack first, higher wins; removed ones get no special handling. A gargoyle gets priority only while it draws back to dive (a hit then stops the dive); otherwise automatic aiming decides |
| bossPriority | ["gargoyle", "candle_bearer", "marauder"] | Monsters from `priority` still attacked while a boss is on the field |
| chaseMinHealth | 0.5 | Do not chase the marauder below this share of health |
| minSiegeMinutes | 6 | Earliest minute a siege may be abandoned |
| maxSiegeMinutes | 25 | Longest siege |
| retreatRateRatio | 0.5 | Retreat when the gold rate falls to this share of the siege's peak |
| pushEvery | 6 | Play the highest stage every this many sieges |
| forgeShare | 0.25 | Share of income saved for forging |
| gambleShare | 0.1 | Share of income saved for gambling, 0 = never |
| forgeLegendary | true | Spend shards on Hoard forging and rank-ups |
| marketMinGain | 0.03 | Smallest rating gain worth buying (0.03 is about 3%) |
| keepPerSlot | 3 | Best items kept per slot |
| sellRarities | ["normal", "magic"] | Rarities that may be sold automatically; locked items are kept |
| panel.port | 8765 | Local port of the window |
| panel.open | true | Open the window on start |

Default priority: gargoyle 105, marauder 100, candle_bearer 95, shaman 90, ghoul 80, spitter 70, sporecap 60, hornet 30.

**`kingdom-order.json`**: Kingdom purchase order. Each entry is `node:target level`, so `"m2:4"` raises m2 to level 4. Bought front to back, saving up when short; after the list the cheapest node is bought. A node with a measurable power gain waits while forging gives more per gold; income and unlock nodes are bought in order.

### Notes
- While the game runs, a debug port is open on `127.0.0.1:9222`; other local programs could control the game.
- Your save is backed up to `backup\` on every start.
- The bot does not play King of Kings (weekly race): you enter and play it (while the bot is running or paused the entry is blocked with a reminder to press stop first), the bot stops acting and only suggests a card in its window when "Gifts of the Gods" appears. An outside tool may still break the game or league terms. Speeding up makes progress outrun play time, which may get you flagged in a league later.
- A game update may break the bot.
