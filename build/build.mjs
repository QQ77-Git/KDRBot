// Builds KDRBot.exe (Node single executable application). Run build.ps1, not this file.
// Created by QQ7 ❤️
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..'), out = join(import.meta.dirname, 'out');
const text = file => readFileSync(join(root, file), 'utf8').replace(/^﻿/, '');

if (process.argv[2] === 'fuse') {
  // Tells the copied node.exe that it carries an application.
  const exe = readFileSync(process.argv[3]);
  const mark = Buffer.from('NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2:0');
  const at = exe.indexOf(mark);
  if (at < 0) throw new Error('SEA fuse not found in node.exe');
  exe[at + mark.length - 1] = '1'.charCodeAt(0);
  // Mark it as a windowed program (subsystem 2), so no console opens; the panel is the interface.
  exe.writeUInt16LE(2, exe.readUInt32LE(0x3c) + 24 + 68);
  writeFileSync(process.argv[3], exe);
} else {
  // The modules are few and plain, so each becomes a function returning its exports.
  const modules = ['i18n', 'cdp', 'hook', 'launch', 'strategy', 'panel', 'bot'];
  const wrap = name => {
    const names = [];
    const code = text(`${name}.mjs`)
      .replace(/^import \{([^}]*)\} from '\.\/(\w+)\.mjs';$/gm, 'const {$1} = __$2;')
      .replace(/^import \{([^}]*)\} from 'node:([\w/]+)';$/gm, (_, list, id) => id === 'fs'
        ? `const {${list}} = __fs;` : `const {${list}} = require('node:${id}');`)
      .replace(/^export ((?:async )?function\*?|const|class) (\w+)/gm, (_, kind, id) => { names.push(id); return `${kind} ${id}`; })
      .replaceAll('import.meta.dirname', '__dir');
    if (/^(import|export) /m.test(code)) throw new Error(`${name}.mjs has an import or export the build cannot rewrite`);
    return name === 'bot'
      ? `(async () => {\n${code}\n})().catch(error => { console.error(error.message); setTimeout(() => process.exit(1), 30000); });`
      : `const __${name} = (() => {\n${code}\nreturn { ${names.join(', ')} };\n})();`;
  };
  // Code travels inside the exe. config.json stays outside; the kingdom order may be overridden by a copy beside it.
  const sealed = { 'inpage.js': 'inpage.js', 'panel.html': 'panel.html' };
  // The aim backup is the game's own code: it may sit in a private build, never in a published one.
  if (!process.env.KDR_PUBLIC) sealed['aim-backup.js'] = 'backup/aim/aim-backup.js';
  const settings = { 'kingdom-order.json': 'kingdom-order.json' };
  const pack = files => JSON.stringify(Object.fromEntries(Object.entries(files).filter(([, file]) => existsSync(join(root, file))).map(([key, file]) => [key, text(file)])));
  const prelude = `'use strict';
const __dir = require('node:path').dirname(process.execPath);
const __sealed = ${pack(sealed)}, __settings = ${pack(settings)};
const __real = require('node:fs');
const __fs = { ...__real, readFileSync(file, options) {
  const name = require('node:path').basename(String(file));
  const inside = __sealed[name] ?? (__settings[name] && !__real.existsSync(file) ? __settings[name] : undefined);
  if (inside === undefined) return __real.readFileSync(file, options);
  return options ? inside : Buffer.from(inside);
} };`;
  writeFileSync(join(out, 'bundle.cjs'), [prelude, ...modules.map(wrap)].join('\n'));
  writeFileSync(join(out, 'sea.json'), JSON.stringify({ main: join(out, 'bundle.cjs'), output: join(out, 'sea.blob'), disableExperimentalSEAWarning: true }));
}
