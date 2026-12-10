// Starts the game with a localhost-only debug port and no background throttling.
import { spawn, execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname } from 'node:path';
import { connect } from './cdp.mjs';
import { t } from './i18n.mjs';

export const EXE = process.env.KDR_EXE
  || 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\King Dies Rich\\King Dies Rich.exe';
const sleep = ms => new Promise(r => setTimeout(r, ms));

// A game started from Steam has no debug port and cannot be joined from outside.
const running = () => execFileSync('tasklist', ['/FI', 'IMAGENAME eq King Dies Rich.exe', '/NH'], { windowsHide: true })
  .includes('King Dies');

// Asks the game to close, as its X button would, so it saves first.
async function closeGame() {
  try { execFileSync('taskkill', ['/IM', 'King Dies Rich.exe'], { windowsHide: true, stdio: 'ignore' }); } catch { /* reported below */ }
  for (let i = 0; i < 20 && running(); i++) await sleep(1000);
  if (running()) throw new Error(t('遊戲關不掉，請手動關閉後再啟動', 'The game would not close; close it yourself and start again'));
}

export async function attach({ mute = true, onRestart = () => {} } = {}) {
  try { return await connect(); } catch { /* not running with the port yet */ }
  if (!existsSync(EXE)) throw new Error(`game not found: ${EXE}`);
  if (running()) {
    onRestart();
    await closeGame();
  }
  spawn(EXE, [
    '--remote-debugging-port=9222', '--remote-debugging-address=127.0.0.1',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows', '--disable-features=CalculateNativeWinOcclusion',
    ...(mute ? ['--mute-audio'] : []),
  ], { detached: true, stdio: 'ignore', cwd: dirname(EXE), env: { ...process.env, SteamAppId: '5377410', SteamGameId: '5377410' } }).unref();
  for (let i = 0; i < 30; i++) {
    await sleep(1000);
    try {
      const game = await connect();
      for (let j = 0; j < 30; j++) {
        if (await game.evaluate(`!!document.querySelector('[data-act=start]')`)) break;
        await sleep(500);
      }
      return game;
    } catch { /* still starting */ }
  }
  throw new Error('Could not connect. Close the game (and check that Steam is running), then retry.');
}
