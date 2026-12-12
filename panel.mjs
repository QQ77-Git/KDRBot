// Window showing what the bot is doing, with start / pause / stop buttons. Served on localhost only.
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';

export function openWindow(url, onError = () => {}) {
  const edge = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles]
    .filter(Boolean).map(base => join(base, 'Microsoft', 'Edge', 'Application', 'msedge.exe')).find(existsSync);
  const [command, args] = edge ? [edge, [`--app=${url}`, '--window-size=520,760']] : ['explorer.exe', [url]];
  spawn(command, args, { detached: true, stdio: 'ignore', cwd: dirname(command === edge ? edge : process.execPath) })
    .on('error', onError).unref();
}

export function startPanel({ port, open, state, control, onError }) {
  const host = `127.0.0.1:${port}`, url = `http://${host}/`;
  // Each window holds one connection open; closing the last one ends the bot.
  // Unlike polling, this is not slowed down while the window is minimized.
  let windows = 0, leaving = null;
  const server = createServer((request, response) => {
    // Rejecting other host names stops web pages from reading this through DNS rebinding.
    if (request.headers.host !== host) { response.writeHead(403).end(); return; }
    if (request.method === 'POST') {
      // A page from another origin cannot send this header without a preflight, which is never granted.
      const action = /^\/control\/(run|pause|stop|quit|lang-zh|lang-en|build-[0-4]|set-[A-Za-z]+-(?:on|off|\d+(?:\.\d+)?)|gear-[0-4]-(?:head|weapon|offhand|mantle|boots|amulet|ring1|ring2)-(?:on|off|any|fire|frost|poison|lightning|guard|blades|spirits))$/.exec(request.url)?.[1];
      if (!action || request.headers['x-kdr'] !== '1') { response.writeHead(403).end(); return; }
      control(action);
      response.writeHead(204).end();
    } else if (request.url === '/alive') {
      // Only this page may count as a window, or any web page could end the bot by visiting.
      if (request.headers['sec-fetch-site'] !== 'same-origin') { response.writeHead(403).end(); return; }
      response.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
      response.write(':\n\n');
      windows++;
      clearTimeout(leaving);
      response.on('close', () => {
        // A short wait, so that reloading the page is not taken for closing it.
        if (--windows === 0) leaving = setTimeout(() => control('quit'), 4000);
      });
    } else if (request.url === '/state') {
      response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      response.end(JSON.stringify(state()));
    } else {
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      response.end(readFileSync(join(import.meta.dirname, 'panel.html')));
    }
  });
  server.on('error', onError);
  server.listen(port, '127.0.0.1', () => {
    if (open) openWindow(url, onError);
  });
  server.unref();
}
