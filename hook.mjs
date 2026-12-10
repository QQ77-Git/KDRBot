// Grabs the live battle view and the game's own aim/throw heuristics with a
// breakpoint condition that never pauses. No game file is changed.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export async function installHook(game) {
  const scripts = [];
  game.on('Debugger.scriptParsed', s => { if (/\/assets\/main-[^/]*\.js$/.test(s.url)) scripts.push(s); });
  await game.send('Debugger.enable');
  const script = scripts[0];
  if (!script) throw new Error('main script not found');
  const { scriptSource } = await game.send('Debugger.getScriptSource', { scriptId: script.scriptId });

  const id = '[\\w$]+';
  const find = (pattern, name) => {
    const match = new RegExp(pattern).exec(scriptSource);
    if (!match) throw new Error(`game build changed: ${name} not found`);
    return match;
  };
  // Built-in test bot: aim function, throw function and its wrapper.
  let quiet, aim, act, usedBackup = false;
  try {
    [, quiet, aim] = find(`const ${id}=(${id})\\(\\(\\)=>(${id})\\(${id}\\)\\);${id}&&${id}\\.setAim`, 'aim');
    [, act] = find(`(${id})\\(t\\)\\{var ${id};const ${id}=t\\.sim,`, 'throw');
  } catch {
    // An update removed them: use the copy taken from an earlier build.
    await game.evaluate(readFileSync(join(import.meta.dirname, 'backup', 'aim', 'aim-backup.js'), 'utf8'));
    [quiet, aim, act] = ['quiet', 'aim', 'act'].map(name => `window.__kdrAimBackup.${name}`);
    usedBackup = true;
  }
  // Battle start: `<view>.start(),<audio>.play("siege",.7)`; race flag is in `race:<M>?{...<M>,onScore`.
  const start = find(`(${id})\\.start\\(\\),${id}\\.play\\("siege",\\.7\\)`, 'battle start');
  const [, race] = find(`race:(${id})\\?\\{\\.\\.\\.\\1,onScore`, 'race flag');

  const [, model] = find(`equipment:(${id}),library:`, 'save model');
  const [, power] = find(`=t=>\\{const e=(${id})\\(t\\);return\\(Math\\.log10\\(Math\\.max\\(0,e\\.offense`, 'power rating');

  const breakAt = (index, condition) => {
    const before = scriptSource.slice(0, index).split('\n');
    return game.send('Debugger.setBreakpoint', {
      location: { scriptId: script.scriptId, lineNumber: before.length - 1, columnNumber: before.at(-1).length }, condition,
    });
  };
  await breakAt(start.index, `window.__kdr={view:${start[1]},aim:${aim},act:${act},quiet:${quiet},race:!!${race},model:${model},power:${power}},false`);
  // The tutorial: the menu's coach() names the lesson step the game is on.
  const coach = find(`coach\\(\\)\\{var [^;]+;`, 'coach');
  await breakAt(coach.index + coach[0].length, 'window.__kdrUi=this,false');
  return { usedBackup };
}

