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
| 項目   | 做法                                                                                                                                 |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------- |
| 戰鬥   | 自動瞄準與投擲，加上怪物優先順序；自動遊玩時滑鼠不影響瞄準 |
| 王國升級 | 照 `kingdom-order.json` 的順序；戰力增加量比不上鍛造的節點先讓給鍛造；王國全升滿後，閒置金幣全給鍛造，鍛造到上限再給賭裝 |
| 裝備   | 依傷害（權重 2 倍）、堅韌、金幣加成換裝；鍛造（挑每金幣戰力最高的部位）、賭裝（最弱部位優先）、販賣；珍藏殿鍛造與升階（依每碎片實際提升的戰力挑選，備用傳奇升階後能贏過身上裝備就升並換上），拿到新傳奇會進珍藏殿看一次；部分取捨由[背景模擬](#背景模擬)決定 |
| 市場   | 評分提升 3% 以上，且每金幣傷害達下一級 Royal Armament 的一半才買                                                                                         |
| 寶石   | 合成、鑲王座、傳奇王座寶石（用背景模擬戰鬥比較）、賣備用寶石                                                                                                     |
| 領獎   | 離線金幣、寶庫、金幣堆、周目禮物、信件、名人堂碎片                                                                                                          |
| 選關   | 每關取樣後刷金幣/分鐘最高的；每 6 場推最高關；龍之側廳開放後，每第 6 場圍攻自動進去打（`autoDragon` 可關）                                                                                                      |
| 教學   | 讀遊戲自己的教學步驟並照做                                                                                                                      |
| 王中之王 | 不代打；bot 執行或暫停中擋下入口並提醒，按停止後自己打，「眾神之禮」時在判斷視窗建議一張卡                                                                                    |

視窗右上角的「EN / 中」可切換英文或繁體中文，選擇會記住；紀錄只有切換之後的新行會改。

### 背景模擬
遊戲的戰力數值看不出多數傳奇、套裝與流派覺醒的效果，所以這些取捨改由 bot 在背景打模擬戰鬥決定。全自動，不用操作。

- **比什麼**：牽涉傳奇或套裝的換裝、傳奇王座寶石、備用傳奇升階；另外把各流派 3／5 件、湊齊的套裝，以及拆掉身上套裝的配法，整組拿來和目前裝備比。
- **怎麼判定**：雙方用相同的 6 組亂數各打 6 場，平均擊殺多 5% 以上且 6 場至少贏 5 場才換；兩邊擊殺相差 5% 以內時，金幣加成高的勝出。贏面不可能達標時提早結束。
- **什麼時候換**：結果出來前維持現狀，換裝在兩場圍攻之間進行。模擬選上的裝備，之後只有模擬能把它換下來。
- **何時重打**：比較對象或其他穿著中的傳奇、套裝、流派改變，或開打關卡和當時相差超過 10 關。
- **花多久**：每組約數秒到 1 分鐘；組合多時一輪約數分鐘，依電腦速度與存檔而定。沒有可比的裝備就不跑。
- **省資源**：一輪跑完後至少隔 `simGapMinutes`（預設 30）分鐘才開下一輪，每輪只收開始當下的比較；新到手的傳奇或套裝不用等。擊殺不到現裝一半的配法記下來，不再因關卡升高而重打；拿到詞條高出 20% 以上或沒見過詞條的新裝時，會把它放進配法重打，另外滿 `simRetryMinutes`（預設 120）分鐘重打一次。
- **關閉**：`config.json` 的 `simulate` 設成 `false`，改回只看戰力估值。
- **看進度**：判斷視窗的「模擬」欄（兩場圍攻之間更新），結果寫在紀錄。
- 分成小段執行，遊戲照常進行；按暫停或在王中之王時不跑。模擬戰鬥不改動存檔內容。

### 設定檔
改完重啟 bot 生效。`config.json` 必須放在 `KDRBot.exe` 旁邊，直接編輯即可。王國順序已內建；要修改，就把本儲存庫的 `kingdom-order.json` 放到旁邊再改。

**`config.json`**

| 鍵                | 預設                                        | 說明                                                                     |
| ---------------- | ----------------------------------------- | ---------------------------------------------------------------------- |
| autoAim          | true                                      | 自動戰鬥。false = 自己打，bot 只管養成與開場                                           |
| reducedMotion    | true                                      | 遊戲的「降低動態效果」：減少動畫與晃動。false = 一般。bot 會寫入遊戲設定                             |
| autoDragon       | true                                      | 龍之側廳開放後，每第 6 場圍攻自動進去打。false = 不打                  |
| gameSpeed        | 1                                         | 遊戲速度倍率，大於 1 才會加速。加速可能被檢測（聯賽可能標記）                                       |
| priority         | 見下方                                       | 優先攻擊的怪物，數字越大越優先；刪掉的怪物不特別處理。石像鬼（gargoyle）只在俯衝蓄力時優先打（打中可中斷俯衝），其他時間交給自動瞄準 |
| bossPriority     | ["gargoyle", "candle_bearer", "marauder"] | 首領在場時仍照 `priority` 追打的怪物                                               |
| chaseMinHealth   | 0.5                                       | 生命低於此比例時不追劫掠者（marauder）                                                |
| minSiegeMinutes  | 6                                         | 一場至少打幾分鐘才考慮撤退                                                          |
| maxSiegeMinutes  | 25                                        | 一場最多幾分鐘                                                                |
| retreatRateRatio | 0.5                                       | 金幣速率掉到本場高峰的這個比例就撤退                                                     |
| pushEvery        | 6                                         | 每幾場推一次最高關                                                              |
| forgeShare       | 0.25                                      | 收入中存作鍛造基金的比例                                                           |
| gambleShare      | 0.1                                       | 收入中存作賭裝基金的比例，0 = 不賭                                                    |
| forgeLegendary   | true                                      | 是否用碎片做珍藏殿鍛造與升階                                                         |
| simulate         | true                                      | 背景模擬。false = 傳奇、套裝、流派只看戰力估值                                            |
| simGapMinutes    | 30                                        | 兩輪模擬之間至少隔幾分鐘                                                           |
| simRetryMinutes  | 120                                       | 慘敗的配法隔幾分鐘重打；調大較省資源                                                     |
| marketMinGain    | 0.03                                      | 市場商品至少提升這麼多評分才買（0.03 約 3%）                                             |
| keepPerSlot      | 3                                         | 每個部位保留最好的幾件                                                            |
| sellRarities     | ["normal", "magic"]                       | 允許自動賣掉的稀有度；上鎖的不賣                                                       |
| panel.port       | 8765                                      | 判斷視窗的本機連接埠                                                             |
| panel.open       | true                                      | 啟動時自動開視窗                                                               |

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
| Kingdom | Order from `kingdom-order.json`; a node that adds less power per gold than forging gives way to the Forge; once the Kingdom is complete, idle gold goes to the Forge, and to gambling when the Forge is at its limit |
| Gear | Equips by damage (weighted twice), toughness and gold bonus; forges the place with the most power per gold, gambles for the weakest slot first, sells; forges and ranks up Hoard items (picked by real power gained per shard; a spare legendary is ranked up and worn when that beats the equipped one), visits the Hoard after getting a new one; some choices are settled by [background simulation](#background-simulation) |
| Market | Buys at 3% or better, if damage per gold is at least half that of the next Royal Armament level |
| Gems | Merging, throne sockets, legendary throne gems, selling spares |
| Rewards | Offline gold, vault, gold piles, circle gift, letters, Hall of Fame shards |
| Stages | Samples each stage, farms the best gold per minute, pushes the highest every 6th siege; once the dragon hall is open, every 6th siege goes there by itself (`autoDragon` turns this off) |
| Tutorial | Reads the game's own tutorial step and follows it |
| King of Kings | Not played by the bot; the entry is blocked with a reminder while it runs or is paused. Press stop and play yourself; at "Gifts of the Gods" the window suggests a card |

The EN / 中 button at the top of the window switches between English and Traditional Chinese and is remembered; only log lines written after the switch change.

### Background simulation
The game's power rating misses most legendary, set and school mastery effects, so the bot settles those choices by playing sieges in the background. It is fully automatic.

- **What is compared**: swaps involving legendary or set pieces, legendary throne gems and spare legendary rank-ups; each school's 3- or 5-piece loadout, each completed set, and the gear without a set now worn are also compared whole with the current gear.
- **Verdict**: both sides play the same 6 seeds; a change needs at least 5% more kills on average and 5 of the 6 seeds won; when the two are within 5% in kills, the larger gold bonus wins. It ends early once the bar can no longer be met.
- **When it changes**: the current gear stays until a result is in; changes happen between sieges. What a simulation put on is only taken off by another simulation.
- **Replayed when**: the things compared, or the other legendary, set and school things worn, change, or the starting stage is more than ten from where the result was reached.
- **Time**: from a few seconds to a minute per comparison; a round with many options takes a few minutes, depending on the computer and the save. Nothing runs when there is nothing to compare.
- **Saving resources**: a new round starts at least `simGapMinutes` (default 30) after the last one ended, and takes only the comparisons asked for as it starts; a newly found legendary or set piece does not wait. A setup that got under half the kills of the current gear is remembered and no longer replayed just because the stages went up; a new item with a line a fifth stronger, or one not seen before, is put into it and it is played again, as it is after `simRetryMinutes` (default 120).
- **Turning it off**: set `simulate` to `false` in `config.json`; the power rating alone then decides.
- **Progress**: the 模擬 (simulation) row in the window, updated between sieges; results go to the log.
- It runs in small slices while the game goes on, and not while paused or in King of Kings. Simulated sieges do not change your save.

### Settings files
Restart the bot to apply changes. `config.json` must sit beside `KDRBot.exe`; edit it directly. The kingdom order is built in; to change it, put `kingdom-order.json` from this repository beside the exe and edit it.

**`config.json`**

| Key | Default | Meaning |
| --- | --- | --- |
| autoAim | true | Fight automatically. false = you fight, the bot only manages progress |
| reducedMotion | true | The game's reduced motion setting: fewer animations and shakes. false = normal. The bot writes it into the game settings |
| autoDragon | true | Go into the dragon hall every 6th siege once it is open. false = never |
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
| simulate | true | Background simulation. false = legendary, set and school choices use the power rating only |
| simGapMinutes | 30 | Minimum minutes between simulation rounds |
| simRetryMinutes | 120 | Minutes before a crushed setup is played again; higher saves resources |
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
