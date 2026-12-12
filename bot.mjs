// KDRBot - auto player for King Dies Rich (journey mode only).
// Created by QQ7 ❤️
import { readFileSync, writeFileSync, appendFileSync, existsSync, mkdirSync, cpSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { attach } from './launch.mjs';
import { installHook } from './hook.mjs';
import { startPanel, openWindow } from './panel.mjs';
import { chooseStage, shouldRetreat } from './strategy.mjs';
import { lang, t, short } from './i18n.mjs';

export const VERSION = '1.7.0';
const here = import.meta.dirname;
const path = name => join(here, name);
// Chosen with the window's language button and remembered beside the program.
try { lang.en = readFileSync(path('lang'), 'utf8').trim() === 'en'; } catch { /* Chinese until chosen */ }
if (process.argv.includes('--help') || process.argv.includes('--version')) {
  console.log(`KDRBot ${VERSION} - Created by QQ7 ❤️\n${t('KDRBot.exe 或 node bot.mjs；按判斷視窗 X 結束', 'KDRBot.exe or node bot.mjs; close the window to quit')}`);
  process.exit(0);
}

// The user's own file beside the program. Without a console, a mistake in it is shown in a message box.
function readConfig() {
  try {
    return JSON.parse(readFileSync(path('config.json'), 'utf8').replace(/^\uFEFF/, ''));
  } catch (error) {
    const message = t(`KDRBot 讀不到 config.json（要放在 KDRBot.exe 旁邊）：${error.message}`, `KDRBot cannot read config.json (it belongs beside KDRBot.exe): ${error.message}`);
    console.error(message);
    execFileSync('powershell', ['-NoProfile', '-Command',
      'Add-Type -AssemblyName PresentationFramework; [void][Windows.MessageBox]::Show($env:KDR_MESSAGE, "KDRBot")'],
      { windowsHide: true, env: { ...process.env, KDR_MESSAGE: message } });
    process.exit(1);
  }
}
const config = readConfig();
config.kingdomOrder = JSON.parse(readFileSync(path('kingdom-order.json'), 'utf8')).order;
const sleep = ms => new Promise(r => setTimeout(r, ms));
mkdirSync(path('logs'), { recursive: true });
const recent = [];
let activity = () => t('啟動中', 'Starting'), stageText = '-', last = null, worn = null, wanted = null;
// What each place of each equipment set may wear, chosen in the window and remembered beside the program.
const PLACES = ['head', 'weapon', 'offhand', 'mantle', 'boots', 'amulet', 'ring1', 'ring2'];
const places = saved => Object.fromEntries(PLACES.map(place => [place, { on: saved?.[place]?.on !== false, school: String(saved?.[place]?.school ?? '') }]));
const gear = [];
// The rules of one set, made free if it has none yet.
const rules = i => (gear[i] ??= places());
try {
  const saved = JSON.parse(readFileSync(path('gear.json'), 'utf8'));
  // A file from before the sets were told apart holds for each of them.
  for (let i = 0; i < 5; i++) gear[i] = places(Array.isArray(saved) ? saved[i] : saved);
} catch { /* every place free until chosen */ }
const log = text => {
  const line = `${new Date().toLocaleString('sv')} ${text}`;
  recent.push(line);
  if (recent.length > 300) recent.shift();
  console.log(line);
  appendFileSync(path('logs/bot.log'), line + '\n');
};

// A fresh copy of the save before every bot session.
const save = join(process.env.APPDATA || join(homedir(), 'AppData', 'Roaming'), 'King Dies Rich', 'save');
if (existsSync(save)) cpSync(save, path(`backup/save-${new Date().toISOString().replace(/[:.]/g, '-')}`), { recursive: true });

const historyFile = path('logs/runs.jsonl');
const history = existsSync(historyFile)
  ? readFileSync(historyFile, 'utf8').split('\n').flatMap(line => { try { return [JSON.parse(line)]; } catch { return []; } }) : [];

// Separate purses for forging and gambling, so neither they nor the Kingdom starve the others.
const fundsFile = path('logs/funds.json');
let funds = { forge: 0, gamble: 0, gold: 0 };
try { funds = { ...funds, ...JSON.parse(readFileSync(fundsFile, 'utf8')) }; } catch { /* first run */ }

// A second start only brings the window back: two bots would fight over one game.
let running = 0;
try {
  running = Number(readFileSync(path('bot.pid'), 'utf8'));
  process.kill(running, 0);
  // The number alone may have been handed to another program; the window answering settles it.
  if (config.panel) await fetch(`http://127.0.0.1:${config.panel.port}/state`, { signal: AbortSignal.timeout(2000) });
} catch { running = 0; }
if (running) {
  console.log(t(`KDRBot 已經在執行（PID ${running}）。`, `KDRBot is already running (PID ${running}).`));
  if (config.panel) openWindow(`http://127.0.0.1:${config.panel.port}/`);
  await sleep(3000);
  process.exit(0);
}
rmSync(path('stop'), { force: true });
writeFileSync(path('bot.pid'), String(process.pid));

let tutorial = null;
// Chosen with the buttons of the window: run, pause or stop. Paused and stopped hand the game to the player.
let mode = 'run';
let racing = false, hinted = '';
const halted = () => mode !== 'run' || existsSync(path('stop'));
// What the window's Settings tab may change while the bot runs: [key, kind, min, max, step, zh, en, warning zh, warning en].
const SETTINGS = [
  ['autoAim', 'toggle', 0, 0, 0, '自動遊玩', 'Bot plays'],
  ['raceAim', 'toggle', 0, 0, 0, '王中之王：自動瞄準', 'King of Kings: aim', '用輔助打排行競賽，對其他玩家不公平，可能違規、成績作廢或帳號受限', 'Playing a ranked race with an aid is unfair to other players and may break the rules, void your score or restrict your account'],
  ['raceCards', 'toggle', 0, 0, 0, '王中之王：自動選卡', 'King of Kings: pick cards', '同上：用輔助打排行競賽可能違規、成績作廢或帳號受限', 'Same as above: an aid in a ranked race may break the rules, void your score or restrict your account'],
  ['autoDragon', 'toggle', 0, 0, 0, '自動打龍之側廳', 'Dragon hall by itself'],
  ['reducedMotion', 'toggle', 0, 0, 0, '降低動態效果', 'Reduced motion'],
  ['forgeLegendary', 'toggle', 0, 0, 0, '珍藏殿鍛造與升階', 'Hoard forging and rank-ups'],
  ['gameSpeed', 'number', 1, 10, 0.5, '遊戲速度（倍）', 'Game speed (x)', '加速可能被檢測，進度快於遊玩時數，之後參加聯賽可能被標記', 'Speeding up may be detected: progress outruns play time, which may get you flagged in a league later'],
  ['minSiegeMinutes', 'number', 1, 60, 1, '一場最短（分）', 'Shortest siege (min)'],
  ['maxSiegeMinutes', 'number', 1, 120, 1, '一場最長（分）', 'Longest siege (min)'],
  ['retreatRateRatio', 'number', 0, 1, 0.05, '撤退金幣速率比例', 'Retreat rate ratio'],
  ['pushEvery', 'number', 1, 50, 1, '每幾場推最高關', 'Push the top stage every'],
  ['forgeShare', 'number', 0, 1, 0.05, '鍛造基金比例', 'Forge fund share'],
  ['gambleShare', 'number', 0, 1, 0.05, '賭裝基金比例', 'Gamble fund share'],
  ['marketMinGain', 'number', 0, 1, 0.01, '市場最低提升', 'Market minimum gain'],
  ['keepPerSlot', 'number', 1, 20, 1, '每部位保留件數', 'Kept per place'],
  ['chaseMinHealth', 'number', 0, 1, 0.05, '低於此血量不追劫掠者', 'No marauder chase below HP'],
];
const SETTING_DEFAULTS = { autoDragon: true, reducedMotion: true, forgeLegendary: true };
// Changes the running bot and the page at once, and the value in config.json without touching the rest of the file.
function changeSetting(key, raw) {
  const def = SETTINGS.find(setting => setting[0] === key);
  if (!def) return;
  const [, kind, min, max, step] = def;
  let value = kind === 'toggle' ? raw === 'on' : Number(raw);
  if (kind === 'toggle' ? raw !== 'on' && raw !== 'off' : !Number.isFinite(value) || value < min || value > max) return;
  if (kind === 'number' && step >= 1) value = Math.round(value);
  config[key] = value;
  game.evaluate(`Object.assign(window.__kdrConfig ?? {}, ${JSON.stringify({ [key]: value })})`).catch(() => {});
  try {
    const file = path('config.json'), literal = JSON.stringify(value), pattern = new RegExp(`("${key}"\\s*:\\s*)(true|false|-?[\\d.]+)`);
    const text = readFileSync(file, 'utf8');
    writeFileSync(file, pattern.test(text) ? text.replace(pattern, (_, head) => head + literal) : text.replace('{', `{\n  "${key}": ${literal},`));
  } catch (error) { log(t(`設定存不進 config.json：${error.message}`, `Could not save to config.json: ${error.message}`)); }
  log(t(`設定 ${key} = ${value}`, `Setting ${key} = ${value}`));
}
const control = action => {
  if (action.startsWith('set-')) { const [, key, raw] = action.split('-'); return changeSetting(key, raw); }
  if (action.startsWith('lang-')) {
    lang.en = action === 'lang-en';
    return writeFileSync(path('lang'), lang.en ? 'en' : 'zh');
  }
  if (action.startsWith('build-')) { wanted = Number(action.slice(6)); return; }
  if (action.startsWith('gear-')) {
    const [, build, place, choice] = action.split('-'), set = rules(Number(build));
    if (choice === 'on' || choice === 'off') set[place].on = choice === 'on';
    else set[place].school = choice === 'any' ? '' : choice;
    return writeFileSync(path('gear.json'), JSON.stringify(Array.from({ length: 5 }, (_, i) => rules(i))));
  }
  if (action === 'quit') { writeFileSync(path('stop'), ''); return log(t('結束 bot', 'Quitting the bot')); }
  if (action === 'run' && racing) return log(t('王中之王進行中，bot 不接手', 'King of Kings is on; the bot stays out'));
  if (action === mode) return;
  mode = action;
  log({ run: t('開始自動遊玩', 'Auto play on'), pause: t('暫停', 'Paused'), stop: t('停止（可手動遊玩）', 'Stopped (you can play)') }[action]);
};
if (config.panel) {
  startPanel({
    ...config.panel,
    onError: error => log(t(`判斷視窗開不起來：${error.message}`, `The window could not be opened: ${error.message}`)),
    control,
    state: () => ({
      version: VERSION,
      mode,
      lang: lang.en ? 'en' : 'zh',
      settings: SETTINGS.map(([key, kind, min, max, step, zh, en, warnZh, warnEn]) => ({ key, kind, min, max, step, zh, en, warnZh, warnEn, value: config[key] ?? SETTING_DEFAULTS[key] ?? (kind === 'toggle' ? false : min) })),
      lines: recent,
      gear: {
        active: worn?.active ?? 0,
        wanted,
        builds: (worn?.builds ?? [{}]).map((items, i) => PLACES.map(place => ({ place, ...rules(i)[place], item: items[place] ?? null }))),
      },
      status: activity(),
      aim: !config.autoAim ? t('手動', 'manual') : last?.battle ? last.stat.target ?? '-' : '-',
      stats: [[t('關卡', 'Stage'), stageText],
        [t('金幣', 'Gold'), last ? short(last.gold) : '-'], [t('傷害', 'Damage'), last ? short(last.damage) : '-'], [t('堅韌', 'Toughness'), last ? short(last.toughness) : '-'],
        [t('生命', 'HP'), last?.battle ? short(last.hp) : '-'], [t('速度', 'Speed'), t(`${config.gameSpeed} 倍`, `${config.gameSpeed}x`)], [t('背包', 'Bag'), last ? t(`${last.items} 件`, `${last.items} items`) : '-']],
      tutorial: tutorial ? t(...LESSONS[tutorial]) : null,
    }),
  });
}

const game = await attach({ onRestart: () => log(t('遊戲已開但沒有除錯埠，關閉後重新開啟', 'The game is open without a debug port; closing and reopening it')) });
game.onClose(() => { log(t('遊戲關閉，bot 停止', 'Game closed, bot stopping')); rmSync(path('bot.pid'), { force: true }); process.exit(0); });
// The last few errors of the game page, written beside a stuck screen to tell why it stopped.
const pageErrors = [];
const noteError = text => { pageErrors.push(String(text).split('\n').slice(0, 3).join(' ').slice(0, 300)); if (pageErrors.length > 5) pageErrors.shift(); };
game.on('Runtime.exceptionThrown', ({ exceptionDetails: e }) => noteError(e.exception?.description || e.text));
game.on('Runtime.consoleAPICalled', e => { if (e.type === 'error') noteError(e.args.map(x => x.description ?? x.value).join(' ')); });
await game.send('Runtime.enable');

// Hooks the game page and starts the in-page driver; again after the page has been reloaded.
let hooked = false;
async function setup() {
  await game.send('Debugger.disable'); // enabling afresh lists the page's scripts again
  if ((await installHook(game)).usedBackup) log(t('自動瞄準切換為舊版瞄準，速度更快', 'Auto-aim switched to the older aim, which is faster'));
  await game.send('Emulation.setFocusEmulationEnabled', { enabled: !racing });
  await game.evaluate(`window.__kdrEn = ${lang.en}, window.__kdrPaused = ${mode !== 'run'}, window.__kdrGear = ${JSON.stringify(gear)}`);
  await game.evaluate(`${readFileSync(path('inpage.js'), 'utf8').trim()}(${JSON.stringify(config)})`);
  hooked = true;
}
await setup();

// Closing the console window must not leave the in-game driver playing on its own.
for (const signal of ['SIGINT', 'SIGHUP', 'SIGBREAK']) {
  process.on(signal, async () => {
    try { await game.evaluate('clearInterval(window.__kdrTimer); window.__kdrPaused = true'); } catch { /* game gone */ }
    rmSync(path('bot.pid'), { force: true });
    process.exit(0);
  });
}

const api = (call) => game.evaluate(`__kdrApi.${call}`);
const click = selector => game.evaluate(
  `(()=>{if(window.__kdrApi?.racing())return false;const e=[...document.querySelectorAll(${JSON.stringify(selector)})].find(e=>e.offsetParent&&!e.disabled);e?.click();return !!e})()`);
// Tells the in-page driver whether it may act; resolves once the game page knows.
const applyMode = () => game.evaluate(`window.__kdrPaused = ${mode !== 'run'}`);
const inBattle = () => game.evaluate(`!!document.querySelector('.hud-pause')?.offsetParent`);
const captured = () => game.evaluate(`!!window.__kdr`);
// Screens between sieges that only need dismissing. Store, ad and race buttons are deliberately absent.
// A royal chest offers a choice of reward; the first one is taken.
const DISMISS = ['letter-take', 'chest-pick', 'result-continue', 'close-results', 'cards-continue', 'close-cards', 'close-card', 'close-modal']
  .map(act => `[data-act=${act}]`).concat('.cw-comic-skip').join(',');

// King of Kings: stop everything and only name the card to take, in this window. With raceAim or raceCards
// the in-page driver still aims and throws, or takes the card.
async function watchRace() {
  try {
    // The in-page driver also learns of a language switch here.
    const now = await game.evaluate(`window.__kdrEn = ${lang.en}, window.__kdrGear = ${JSON.stringify(gear)}, window.__kdrWant = ${wanted}, __kdrApi.race(${mode !== 'stop'})`);
    worn = now.gear ?? worn;
    // Done, or no such set: the request is dropped, so a later switch made in the game stays.
    if (wanted !== null && worn && (worn.active === wanted || wanted >= worn.builds.length)) wanted = null;
    if (now.racing !== racing) {
      racing = now.racing;
      if (racing) {
        mode = 'stop';
        const aim = config.raceAim === true, cards = config.raceCards === true;
        const [what, found] = aim && cards ? [['自動瞄準與選卡', 'auto aim and cards'], ['bot 只自動瞄準投擲並選卡', 'the bot only aims, throws and takes the cards']]
          : aim ? [['自動瞄準＋選卡提示', 'auto aim and card hints'], ['bot 只自動瞄準投擲，並在「眾神之禮」提示', 'the bot only aims and throws, and advises on Gifts of the Gods']]
            : cards ? [['自動選卡', 'automatic cards'], ['bot 停手，只自動選卡', 'the bot stops and only takes the cards']]
              : [['只提示選卡', 'card hints only'], ['bot 停手，只在「眾神之禮」提示', 'the bot stops and only advises on Gifts of the Gods']];
        activity = () => t(`王中之王：${what[0]}`, `King of Kings: ${what[1]}`);
        log(t(`偵測到王中之王：${found[0]}`, `King of Kings found: ${found[1]}`));
      }
      else { activity = () => t('已停止', 'Stopped'); log(t('王中之王結束，按開始恢復自動遊玩', 'King of Kings is over; press start to resume')); }
      await applyMode(); // the in-page driver lets go at once, not on the main loop's next round
      // Normal focus behaviour (a pause when the window is left) stays with the player during a race.
      await game.send('Emulation.setFocusEmulationEnabled', { enabled: !racing });
    }
    if (now.picked) log(now.picked);
    if (racing && now.hint && now.hint.key !== hinted) { const { text } = now.hint; activity = () => text; log(text); }
    hinted = now.hint?.key ?? '';
  } catch { /* page busy or reloading */ }
  setTimeout(watchRace, 300);
}

// Evidence for an unexpected screen: its buttons, state, errors and a picture, kept in logs\. Only the
// first failure of a spell is reported. A screen still stuck at the third is reloaded, unless the player
// has the game.
let stuck = 0;
async function reportStuck() {
  if (++stuck === 1) {
    const buttons = await game.evaluate(`JSON.stringify([...document.querySelectorAll('[data-act]')].filter(e=>e.offsetParent).map(e=>e.dataset.act).slice(0,30))`);
    const state = await game.evaluate(`JSON.stringify((() => {
      const view = window.__kdr?.view, middle = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
      return { page: document.visibilityState, loop: view?.loop?.running, siege: view?.sim?.state, time: view?.sim?.time, hp: view?.sim?.hp,
        top: middle && middle.tagName + '.' + middle.className, body: [...document.body.querySelectorAll(':scope > *, :scope > * > *')].filter(e => e.getClientRects().length).map(e => e.id || e.className).filter(Boolean).slice(0, 20) };
    })())`);
    const { data } = await game.send('Page.captureScreenshot', { format: 'png' });
    const shot = `logs/stuck-${new Date().toISOString().replace(/[:.]/g, '-')}.png`;
    writeFileSync(path(shot), Buffer.from(data, 'base64'));
    log(t(`畫面卡住，截圖 ${shot}，按鈕 ${buttons}`, `Screen stuck, picture ${shot}, buttons ${buttons}`));
    log(t(`卡住時狀態 ${state}`, `State while stuck ${state}`));
    if (pageErrors.length) log(t(`遊戲錯誤 ${pageErrors.join(' | ')}`, `Game errors ${pageErrors.join(' | ')}`));
  }
  // While the player has the game the count starts over, so the next spell is reported again.
  if (halted() || racing) { if (stuck >= 3) stuck = 0; } else if (stuck >= 3) await reloadGame();
}

// The last way out of a frozen screen. The siege under way is lost.
async function reloadGame() {
  log(t('連續卡住 3 次，重新載入遊戲畫面', 'Stuck three times in a row, reloading the game page'));
  stuck = 0;
  hooked = false;
  pageErrors.length = 0;
  await game.send('Page.reload');
  for (let i = 0; i < 30; i++) {
    await sleep(1000);
    try { if (await game.evaluate(`document.readyState === 'complete' && !!document.querySelector('[data-act]')`)) break; } catch { /* still loading */ }
  }
  await setup();
}

async function toArmory() {
  for (let i = 0; i < 20; i++) {
    if (await game.evaluate(`!!document.querySelector('[data-act=start]')?.offsetParent && !document.querySelector(${JSON.stringify(DISMISS)})?.offsetParent`)) { stuck = 0; return true; }
    // The tutorial holds the player on the Kingdom page until the highlighted building is bought.
    if (!await click(DISMISS)) {
      if (await click('.kd-node.is-step')) { log(t('新手教學：購買高亮的王國建築', 'Tutorial: buying the highlighted Kingdom building')); await sleep(1500); }
      await click('button[data-screen=armory]');
    }
    await sleep(1000);
  }
  await reportStuck();
  return false;
}

// The first-ever siege is itself the first lesson, so it is played, not abandoned.
// The game's coach also hands out hints (a full vault, a new shop); only these are the tutorial.
const LESSONS = { aim: ['投擲', 'throwing'], kingdom: ['王國建築', 'Kingdom buildings'], wear: ['穿裝備', 'wearing gear'] };
async function noteLesson() {
  const step = await api('lesson()'), now = LESSONS[step] ? step : null;
  if (now !== tutorial && now) log(t(`新手教學步驟：${LESSONS[now][0]}`, `Tutorial step: ${LESSONS[now][1]}`));
  tutorial = now;
}

async function manage() {
  activity = () => t('整備中', 'Preparing');
  await noteLesson();
  for (const line of await api('prepare()')) log(line);
  const status = await api('status()');
  const income = Math.max(0, status.gold - funds.gold);
  funds.forge = status.canForge ? Math.min(status.gold, funds.forge + income * config.forgeShare) : 0;
  funds.gamble = status.canGamble ? Math.min(status.gold - funds.forge, funds.gamble + income * config.gambleShare) : 0;

  // The Kingdom takes everything outside the two purses, in the ranked order. A level worth less per
  // gold than forging gives its turn to the Forge, and so does all the gold once nothing is left to build.
  let free = status.gold - funds.forge - funds.gamble;
  let floor = 0, deferred = null, built = false;
  for (let i = 0; i < 40; i++) {
    const answer = await api('kingdomNext()'), next = answer.next;
    ({ floor, deferred } = answer);
    if (!next) { built = true; break; }
    if (next.cost > free) { log(t(`王國存錢中：下一個 ${next.name} Lv${next.level} 要 ${short(next.cost)} 金，目前可用 ${short(free)}`, `Kingdom saving up: ${next.name} Lv${next.level} costs ${short(next.cost)} gold, ${short(free)} free`)); break; }
    const result = await api(`buyKingdom(${JSON.stringify(next.id)})`);
    if (!result.ok) { log(t(`王國升級失敗：${result.message}`, `Kingdom upgrade failed: ${result.message}`)); break; }
    free -= next.cost;
    log(t(`王國升級 ${next.name} Lv${next.level}，${short(next.cost)} 金`, `Kingdom upgrade ${next.name} Lv${next.level}, ${short(next.cost)} gold`));
  }

  const extra = built || floor ? Math.max(0, free) : 0;
  if (deferred) log(t(`王國 ${deferred} 每金幣效益不如鍛造，先鍛造`, `Kingdom ${deferred} gives less per gold than forging; forging first`));
  const spent = await api(`spend(${funds.forge}, ${funds.gamble}, ${extra}, ${floor})`);
  for (const line of spent.log) log(line);
  funds.forge -= spent.forged;
  funds.gamble -= spent.gambled;
  funds.gold = (await api('status()')).gold;
  writeFileSync(fundsFile, JSON.stringify(funds));
  await visitHoard();
}

// New legendaries get a real visit to the Hoard, as a player would pay; the caller returns to the armory.
async function visitHoard() {
  const fresh = await api('unseen()');
  if (!fresh.length || !await click('button[data-screen=hoard]')) return;
  log(t(`到珍藏殿看新到手的：${fresh.join('、')}`, `Visiting the Hoard for new finds: ${fresh.join(', ')}`));
  // The page reveals them one by one.
  for (let i = 0; i < 20 && !halted() && (await api('unseen()')).length; i++) await sleep(1000);
  await sleep(2000);
}

async function endSiege() {
  // Hold the driver's auto-resume, otherwise it closes the pause menu before "abandon" is clicked.
  await game.evaluate('window.__kdrHold = true');
  try {
    for (let i = 0; i < 5 && await inBattle(); i++) {
      if (!await click('[data-act=abandon]')) await click('.hud-pause');
      await sleep(1000);
    }
  } finally { await game.evaluate('window.__kdrHold = false'); }
}

// Freezes the running siege until the player presses start or stop. Returns the time spent.
async function holdSiege() {
  const from = Date.now();
  activity = () => t('已暫停', 'Paused');
  await applyMode();
  await click('.hud-pause');
  while (mode === 'pause' && !existsSync(path('stop'))) await sleep(500);
  if (mode === 'run') {
    await applyMode();
    await click('[data-act=resume]');
    activity = () => t('圍攻中', 'Under siege');
  }
  return Date.now() - from;
}

async function siege(step) {
  const before = await captured() ? await api('status()') : null;
  const startGold = before?.gold ?? null;
  // The dragon's hall has its own button once the dragon is ready; try it every sixth siege.
  const dragon = config.autoDragon !== false && before?.dragon && history.length % 6 === 5 && await click('[data-act=dragon]');
  if (dragon) log(t('挑戰龍之側廳', 'Challenging the dragon hall'));
  else if (!await click('[data-act=start]')) throw new Error('start button not found');
  await sleep(3000);
  if (!await captured()) throw new Error('hook did not capture the battle (game updated?)');
  activity = () => t('圍攻中', 'Under siege');
  const began = Date.now(), samples = [];
  const goldBefore = startGold ?? (await api('status()')).gold;
  let reason = null, lastStatus, paused = 0;
  const elapsed = () => (Date.now() - began - paused) / 60000;
  while (!existsSync(path('stop')) && mode !== 'stop') {
    if (mode === 'pause') { paused += await holdSiege(); continue; }
    if (!await inBattle()) break;
    // Refresh the panel every second; judge efficiency every five.
    for (let i = 0; i < 5 && !halted(); i++) {
      await sleep(1000);
      last = lastStatus = await api('status()');
      if (!lastStatus.battle) break;
    }
    if (halted() || !lastStatus) continue;
    samples.push({ minutes: elapsed(), gold: lastStatus.gold });
    const retreat = config.autoAim && shouldRetreat(samples, config);
    if (retreat) { reason = retreat; log(t(`撤退：${retreat}`, `Retreat: ${retreat}`)); await endSiege(); break; }
  }
  const cut = existsSync(path('stop')) || mode === 'stop';
  if (cut) await endSiege();
  // Claiming while the siege screen is still up ends the siege underneath it, so require the armory.
  if (!await toArmory()) throw new Error('siege did not return to the armory');
  for (const line of await api('claim()')) log(line);
  if (cut) return; // a cut-short siege is not a stage sample
  const minutes = elapsed();
  reason ??= t('國王陣亡', 'the king fell');
  const gold = (await api('status()')).gold - goldBefore;
  const run = { step: dragon ? 'dragon' : step, speed: config.gameSpeed, save: before.save, rating: before.rating, minutes: +minutes.toFixed(2), gold, goldPerMinute: +(gold / minutes).toFixed(1), reason };
  history.push(run);
  appendFileSync(historyFile, JSON.stringify(run) + '\n');
  const stat = lastStatus?.stat;
  log(t(`第 ${step + 1} 關結束：${run.minutes} 分，+${short(gold)} 金（${short(run.goldPerMinute)}/分），${reason}`,
    `Stage ${step + 1} over: ${run.minutes} min, +${short(gold)} gold (${short(run.goldPerMinute)}/min), ${reason}`)
    + (stat ? t(`；優先怪瞄準 ${stat.priority}/${stat.aims}`, `; priority aim ${stat.priority}/${stat.aims}`) + (stat.errors ? t(`；錯誤 ${stat.errors} ${stat.lastError}`, `; errors ${stat.errors} ${stat.lastError}`) : '') : ''));
}

log(t(`KDRBot ${VERSION} 啟動 - Created by QQ7 ❤️`, `KDRBot ${VERSION} started - Created by QQ7 ❤️`));
await watchRace();
if (await inBattle()) await endSiege();
while (!existsSync(path('stop'))) {
  // One failed round must not end an unattended session.
  try {
    if (!hooked) await setup(); // a reload that went wrong is tried again
    await applyMode();
    if (mode !== 'run') {
      if (!racing) activity = mode === 'pause' ? () => t('已暫停', 'Paused') : () => t('已停止', 'Stopped');
      await sleep(500);
      continue;
    }
    if (!await toArmory()) {
      if (await inBattle()) await endSiege();
      else { log(t('不認得的畫面，等待中', 'Unknown screen, waiting')); await sleep(10_000); }
      continue;
    }
    let step = 0;
    if (await captured()) {
      await manage();
      if (halted() || !await toArmory()) continue;
      const { home, start } = await api('stages()');
      const { save, rating } = await api('status()');
      // Only this save's sieges count; a reset save starts sampling afresh.
      const pick = chooseStage(history.filter(r => r.speed === config.gameSpeed && r.save === save), home, config.pushEvery, rating);
      step = pick.step;
      if (step !== start) await api(`setStage(${step})`);
      stageText = `${step + 1}/${home + 1}`;
      log(t(`選第 ${step + 1} 關（共 ${home + 1} 關）：${pick.why}`, `Playing stage ${step + 1} of ${home + 1}: ${pick.why}`));
      await siege(step);
    } else {
      // First siege only teaches the bot where the game objects are.
      await click('[data-act=start]');
      await sleep(3000);
      if (!await captured()) throw new Error('hook did not capture the battle (game updated?)');
      await noteLesson();
      if (tutorial !== 'aim' && !(await api('status()')).fresh) await endSiege();
      else {
        log(t('第一場是投擲教學，讓它打完', 'The first siege teaches throwing; letting it finish'));
        while (await inBattle() && !existsSync(path('stop'))) await sleep(1000);
      }
    }
  } catch (error) {
    log(t(`出錯，30 秒後重試：${error.message.split('\n')[0]}`, `Error, retrying in 30 s: ${error.message.split('\n')[0]}`));
    await sleep(30_000);
  }
}
await game.evaluate('clearInterval(window.__kdrTimer); window.__kdrPaused = true'); // hands the mouse back
log(t('使用者停止', 'Stopped by the user'));
rmSync(path('bot.pid'), { force: true });
rmSync(path('stop'), { force: true });
process.exit(0);
