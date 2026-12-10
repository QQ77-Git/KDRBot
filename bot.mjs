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

export const VERSION = '1.4.0';
const here = import.meta.dirname;
const path = name => join(here, name);
if (process.argv.includes('--help') || process.argv.includes('--version')) {
  console.log(`KDRBot ${VERSION} - Created by QQ7 ❤️\nKDRBot.exe 或 node bot.mjs；按判斷視窗 X 結束`);
  process.exit(0);
}

// The user's own file beside the program. Without a console, a mistake in it is shown in a message box.
function readConfig() {
  try {
    return JSON.parse(readFileSync(path('config.json'), 'utf8').replace(/^\uFEFF/, ''));
  } catch (error) {
    const message = `KDRBot 讀不到 config.json（要放在 KDRBot.exe 旁邊）：${error.message}`;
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
let activity = '啟動中', stageText = '-', last = null;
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
  console.log(`KDRBot 已經在執行（PID ${running}）。`);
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
const control = action => {
  if (action === 'quit') { writeFileSync(path('stop'), ''); return log('結束 bot'); }
  if (action === 'run' && racing) return log('王中之王進行中，bot 不接手');
  if (action === mode) return;
  mode = action;
  log({ run: '開始自動遊玩', pause: '暫停', stop: '停止（可手動遊玩）' }[action]);
};
if (config.panel) {
  startPanel({
    ...config.panel,
    onError: error => log(`判斷視窗開不起來：${error.message}`),
    control,
    state: () => ({
      version: VERSION,
      mode,
      lines: recent,
      stats: [['狀態', activity], ['關卡', stageText], ['瞄準', !config.autoAim ? '手動' : last?.battle ? last.stat.target ?? '-' : '-'],
        ['金幣', last?.gold ?? '-'], ['傷害', last?.damage ?? '-'], ['堅韌', last?.toughness ?? '-'],
        ['生命', last?.battle ? Math.round(last.hp) : '-'], ['速度', `${config.gameSpeed} 倍`], ['背包', last ? `${last.items} 件` : '-'], ['教學', tutorial ?? '無']],
    }),
  });
}

const game = await attach({ onRestart: () => log('遊戲已開但沒有除錯埠，關閉後重新開啟') });
game.onClose(() => { log('遊戲關閉，bot 停止'); rmSync(path('bot.pid'), { force: true }); process.exit(0); });
if ((await installHook(game)).usedBackup) log('遊戲已沒有內建瞄準函式，改用 backup\\aim 的備份');
await game.send('Emulation.setFocusEmulationEnabled', { enabled: true });
await game.evaluate(`${readFileSync(path('inpage.js'), 'utf8').trim()}(${JSON.stringify(config)})`);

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

// King of Kings: stop everything and only name the card to take, in this window.
async function watchRace() {
  try {
    const now = await api(`race(${mode !== 'stop'})`);
    if (now.racing !== racing) {
      racing = now.racing;
      if (racing) { mode = 'stop'; activity = '王中之王：只提示選卡'; log('偵測到王中之王：bot 停手，只在「眾神之禮」提示'); }
      else { activity = '已停止'; log('王中之王結束，按開始恢復自動遊玩'); }
      await applyMode(); // the in-page driver lets go at once, not on the main loop's next round
      // Normal focus behaviour (a pause when the window is left) stays with the player during a race.
      await game.send('Emulation.setFocusEmulationEnabled', { enabled: !racing });
    }
    if (racing && now.hint && now.hint.key !== hinted) { activity = now.hint.text; log(now.hint.text); }
    hinted = now.hint?.key ?? '';
  } catch { /* page busy or reloading */ }
  setTimeout(watchRace, 300);
}

// Evidence for an unexpected screen: its buttons and a picture, kept in logs\.
async function reportStuck() {
  const buttons = await game.evaluate(`JSON.stringify([...document.querySelectorAll('[data-act]')].filter(e=>e.offsetParent).map(e=>e.dataset.act).slice(0,30))`);
  const { data } = await game.send('Page.captureScreenshot', { format: 'png' });
  const shot = `logs/stuck-${new Date().toISOString().replace(/[:.]/g, '-')}.png`;
  writeFileSync(path(shot), Buffer.from(data, 'base64'));
  log(`畫面卡住，截圖 ${shot}，按鈕 ${buttons}`);
}

async function toArmory() {
  for (let i = 0; i < 20; i++) {
    if (await game.evaluate(`!!document.querySelector('[data-act=start]')?.offsetParent && !document.querySelector(${JSON.stringify(DISMISS)})?.offsetParent`)) return true;
    // The tutorial holds the player on the Kingdom page until the highlighted building is bought.
    if (!await click(DISMISS)) {
      if (await click('.kd-node.is-step')) { log('新手教學：購買高亮的王國建築'); await sleep(1500); }
      await click('button[data-screen=armory]');
    }
    await sleep(1000);
  }
  await reportStuck();
  return false;
}

// The first-ever siege is itself the first lesson, so it is played, not abandoned.
// The game's coach also hands out hints (a full vault, a new shop); only these are the tutorial.
const LESSONS = { aim: '投擲', kingdom: '王國建築', wear: '穿裝備' };
async function noteLesson() {
  const step = await api('lesson()'), now = LESSONS[step] ?? null;
  if (now !== tutorial && now) log(`新手教學步驟：${now}`);
  tutorial = now;
}

async function manage() {
  activity = '整備中';
  await noteLesson();
  for (const line of await api('prepare()')) log(line);
  const status = await api('status()');
  const income = Math.max(0, status.gold - funds.gold);
  funds.forge = status.canForge ? Math.min(status.gold, funds.forge + income * config.forgeShare) : 0;
  funds.gamble = status.canGamble ? Math.min(status.gold - funds.forge, funds.gamble + income * config.gambleShare) : 0;

  // The Kingdom takes everything outside the two purses, in the ranked order. A level worth less per
  // gold than forging gives its turn to the Forge.
  let free = status.gold - funds.forge - funds.gamble;
  let floor = 0, deferred = null;
  for (let i = 0; i < 40; i++) {
    const answer = await api('kingdomNext()'), next = answer.next;
    ({ floor, deferred } = answer);
    if (!next) break;
    if (next.cost > free) { log(`王國存錢中：下一個 ${next.name} Lv${next.level} 要 ${next.cost} 金，目前可用 ${Math.floor(free)}`); break; }
    const result = await api(`buyKingdom(${JSON.stringify(next.id)})`);
    if (!result.ok) { log(`王國升級失敗：${result.message}`); break; }
    free -= next.cost;
    log(`王國升級 ${next.name} Lv${next.level}，${next.cost} 金`);
  }

  const extra = floor ? Math.max(0, free) : 0;
  if (deferred) log(`王國 ${deferred} 每金幣效益不如鍛造，先鍛造`);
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
  log(`到珍藏殿看新到手的：${fresh.join('、')}`);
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
  activity = '已暫停';
  await applyMode();
  await click('.hud-pause');
  while (mode === 'pause' && !existsSync(path('stop'))) await sleep(500);
  if (mode === 'run') {
    await applyMode();
    await click('[data-act=resume]');
    activity = '圍攻中';
  }
  return Date.now() - from;
}

async function siege(step) {
  const before = await captured() ? await api('status()') : null;
  const startGold = before?.gold ?? null;
  // The dragon's hall has its own button once the dragon is ready; try it every sixth siege.
  const dragon = before?.dragon && history.length % 6 === 5 && await click('[data-act=dragon]');
  if (dragon) log('挑戰龍之側廳');
  else if (!await click('[data-act=start]')) throw new Error('start button not found');
  await sleep(3000);
  if (!await captured()) throw new Error('hook did not capture the battle (game updated?)');
  activity = '圍攻中';
  const began = Date.now(), samples = [];
  const goldBefore = startGold ?? (await api('status()')).gold;
  let reason = '國王陣亡', lastStatus, paused = 0;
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
    if (retreat) { reason = retreat; log(`撤退：${retreat}`); await endSiege(); break; }
  }
  const cut = existsSync(path('stop')) || mode === 'stop';
  if (cut) await endSiege();
  // Claiming while the siege screen is still up ends the siege underneath it, so require the armory.
  if (!await toArmory()) throw new Error('siege did not return to the armory');
  for (const line of await api('claim()')) log(line);
  if (cut) return; // a cut-short siege is not a stage sample
  const minutes = elapsed();
  const gold = (await api('status()')).gold - goldBefore;
  const run = { step: dragon ? 'dragon' : step, speed: config.gameSpeed, save: before.save, rating: before.rating, minutes: +minutes.toFixed(2), gold, goldPerMinute: +(gold / minutes).toFixed(1), reason };
  history.push(run);
  appendFileSync(historyFile, JSON.stringify(run) + '\n');
  const stat = lastStatus?.stat;
  log(`第 ${step + 1} 關結束：${run.minutes} 分，+${gold} 金（${run.goldPerMinute}/分），${reason}`
    + (stat ? `；優先怪瞄準 ${stat.priority}/${stat.aims}${stat.errors ? `；錯誤 ${stat.errors} ${stat.lastError}` : ''}` : ''));
}

log(`KDRBot ${VERSION} 啟動 - Created by QQ7 ❤️`);
await watchRace();
if (await inBattle()) await endSiege();
while (!existsSync(path('stop'))) {
  // One failed round must not end an unattended session.
  try {
    await applyMode();
    if (mode !== 'run') {
      if (!racing) activity = mode === 'pause' ? '已暫停' : '已停止';
      await sleep(500);
      continue;
    }
    if (!await toArmory()) {
      if (await inBattle()) await endSiege();
      else { log('不認得的畫面，等待中'); await sleep(10_000); }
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
      log(`選第 ${step + 1} 關（共 ${home + 1} 關）：${pick.why}`);
      await siege(step);
    } else {
      // First siege only teaches the bot where the game objects are.
      await click('[data-act=start]');
      await sleep(3000);
      if (!await captured()) throw new Error('hook did not capture the battle (game updated?)');
      await noteLesson();
      if (tutorial !== LESSONS.aim && !(await api('status()')).fresh) await endSiege();
      else {
        log('第一場是投擲教學，讓它打完');
        while (await inBattle() && !existsSync(path('stop'))) await sleep(1000);
      }
    }
  } catch (error) {
    log(`出錯，30 秒後重試：${error.message.split('\n')[0]}`);
    await sleep(30_000);
  }
}
await game.evaluate('clearInterval(window.__kdrTimer); window.__kdrPaused = true'); // hands the mouse back
log('使用者停止');
rmSync(path('bot.pid'), { force: true });
rmSync(path('stop'), { force: true });
process.exit(0);
