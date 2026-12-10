// Runs inside the game page. __kdr (view, model, bot functions) comes from hook.mjs.
(config => {
  if (window.__kdrTimer) clearInterval(window.__kdrTimer);
  const stat = window.__kdrStat = { aims: 0, priority: 0, throws: 0, resumes: 0, errors: 0, lastError: '' };
  const onField = e => e.x >= 0 && e.x <= 960 && e.y >= 0 && e.y <= 540;

  // Monster traits first; everything else keeps the game's own aim (candles, boss parts, clusters).
  // With a boss on the field only the listed mechanic monsters may take the aim away from it.
  const BOSS_PRIORITY = config.bossPriority ?? ['gargoyle', 'candle_bearer', 'marauder'];
  const priorityTarget = sim => {
    const boss = sim.enemies.some(e => !e.dead && e.boss);
    let best = null, bestScore = 0;
    for (const e of sim.enemies) {
      const weight = config.priority[e.kind];
      if (!weight || e.dead || (boss && !BOSS_PRIORITY.includes(e.kind)) || !onField(e) || !sim.reachable(e)) continue;
      // A gargoyle is worth leaving the others for only while it draws back: a hit then stops the dive.
      if (e.kind === 'gargoyle' && sim.hallFight?.flock?.members?.get(e)?.mode !== 'tell') continue;
      if (e.kind === 'marauder' && sim.hp < sim.build.hp * config.chaseMinHealth) continue;
      if (e.kind === 'spitter' && !e.attack) continue; // hit early and it hides
      const score = weight - Math.hypot(e.x - sim.king.x, e.y - sim.king.y) / 20;
      if (score > bestScore) { best = e; bestScore = score; }
    }
    return best;
  };

  // While the bot plays, only the bot moves the aim: the game's pointer handler would otherwise
  // drag it towards a mouse that merely passes over the window.
  // Log lines and notices in the language chosen in the window.
  const t = (zh, en) => (window.__kdrEn ? en : zh);
  const say = name => (typeof name === 'function' ? name() : name);
  const driving = () => config.autoAim && !window.__kdrPaused;
  // King of Kings is a person's own contest: the bot reads, and touches nothing.
  const isRace = () => !!(window.__kdr?.race || window.__kdr?.view?.attempt);
  const raceView = () => {
    const view = window.__kdr?.view;
    return view?.attempt && ['running', 'down'].includes(view.sim?.state) ? view : null;
  };
  // The second test covers a bot started in the middle of a race, before the hook has seen it.
  const racing = () => !!(raceView() || document.querySelector('.gc') && [...document.querySelectorAll('.hud-pause, [data-act=resume]')].some(e => e.offsetParent));
  // Hands the game loop back exactly as the game made it.
  const release = loop => {
    if (!loop?.kdrDriver) return;
    loop.cancel(loop.frame);
    Object.assign(loop, { step: loop.kdrStep, speed: loop.kdrSpeed, request: loop.kdrRequest, cancel: loop.kdrCancel, kdrDriver: null });
    if (loop.running) loop.frame = loop.request(loop.tick);
  };
  const lockAim = sim => {
    if (sim.kdrLocked) return;
    const setAim = sim.setAim.bind(sim);
    sim.setAim = (x, y) => { if (window.__kdrActing || !driving()) setAim(x, y); };
    sim.kdrLocked = true;
  };

  // Aim and throw on simulation time, so reactions stay the same at any game speed.
  const act = (bot, sim) => {
    window.__kdrActing = true;
    try {
      const urgent = priorityTarget(sim);
      const target = urgent ?? bot.quiet(() => bot.aim(sim));
      if (target) { sim.setAim(target.x, target.y); stat.aims++; if (urgent) stat.priority++; }
      stat.target = urgent ? t(`優先怪：${urgent.definition.name}`, `Priority: ${urgent.definition.name}`) : t('自動瞄準', 'auto aim');
      if (bot.quiet(() => bot.act(bot.view))) stat.throws++;
    } catch (error) { stat.errors++; stat.lastError = String(error?.stack || error).slice(0, 400); }
    finally { window.__kdrActing = false; }
  };

  const attachLoop = (bot, loop) => {
    loop.kdrRequest ??= loop.request;
    loop.kdrCancel ??= loop.cancel;
    // requestAnimationFrame stops while the window is minimized; drive the game loop with timers instead.
    loop.cancel(loop.frame);
    loop.request = tick => setTimeout(() => tick(performance.now()), 16);
    // Wrapped: the game calls these as loop methods, and a bare clearTimeout would throw "Illegal invocation".
    loop.cancel = id => clearTimeout(id);
    loop.kdrStep ??= loop.step;
    loop.kdrSpeed ??= loop.speed;
    let nextAct = 0, last = null;
    loop.step = dt => {
      if (isRace()) return loop.kdrStep(dt);
      const sim = bot.view.sim;
      if (sim !== last) { last = sim; nextAct = 0; }
      lockAim(sim);
      if (driving() && sim.state === 'running' && sim.time >= nextAct) { nextAct = sim.time + 0.1; act(bot, sim); }
      return loop.kdrStep(dt);
    };
    loop.speed = () => config.gameSpeed > 1 && !window.__kdrPaused && !isRace() ? config.gameSpeed : loop.kdrSpeed();
    if (loop.running) loop.frame = loop.request(loop.tick);
    loop.kdrDriver = stat;
  };

  window.__kdrTimer = setInterval(() => {
    const bot = window.__kdr;
    if (!bot) return;
    if (isRace()) return release(bot.view?.loop); // never play race / leaderboard modes
    const live = bot.view?.sim;
    if (live) sims.template = { Sim: live.constructor, modeDefinition: live.mode, encounter: live.encounter, beaten: live.beaten, throwSack: bot.view.throwSack };
    // 'School awakened' and rank-up scenes freeze the siege until clicked.
    if (driving()) document.querySelector('.rank-cer:not(.is-going)')?.click();
    // Losing window focus pauses the game; a running bot resumes it.
    // With autoAim off a person is playing, so a pause stays a pause.
    const resume = driving() && document.querySelector('[data-act=resume]');
    if (resume?.offsetParent) { if (!window.__kdrHold) { resume.click(); stat.resumes++; } return; }
    const loop = bot.view?.loop;
    if (loop && loop.kdrDriver !== stat) attachLoop(bot, loop);
  }, 50);

  const model = () => window.__kdr.model;
  const measure = () => {
    const build = model().getBuild(), p = window.__kdr.power(build);
    return { offense: Math.max(1, p.offense), survival: Math.max(1, p.survival), gold: 1 + (build.enemyGoldBonus || 0) };
  };
  // Damage counts double: more damage clears further stages, which pays more.
  const score = () => {
    const p = measure();
    return 2 * Math.log(p.offense) + Math.log(p.survival) + Math.log(p.gold);
  };
  // Score a hypothetical loadout without saving it.
  const scoreWith = equipment => {
    const state = model().state, kept = state.equipment;
    state.equipment = equipment;
    try { return score(); } finally { state.equipment = kept; }
  };
  const slotsFor = item => Object.keys(model().state.equipment).filter(id => id.replace(/\d$/, '') === item.slot);

  // ---- Simulated sieges ----
  // The game's power rating is blind to most of what legendary things do, so choices that involve one are
  // settled by playing sieges unseen, with the same seeds on both sides. They run a few milliseconds at a
  // time beside the real game. A verdict is kept until the things compared or the legendary, set and school things worn
  // beside them change, or the starting hall has moved more than ten from where it was reached.
  const SEEDS = [11, 22, 33, 44, 55, 66], SIM_SLICE = 12, SIM_REST = 4, SIM_MARGIN = 1.05, SIM_CAP = 900, SIM_QUEUE = 40, SIM_HALLS = 10, VERDICTS = 'kdrbot-verdicts-6';
  for (const old of ['kdrbot-verdicts', 'kdrbot-verdicts-2', 'kdrbot-verdicts-3', 'kdrbot-verdicts-4', 'kdrbot-verdicts-5']) localStorage.removeItem(old);
  // Rounds start simGapMinutes apart at least, and a round takes only what the prepare that opened it asks for;
  // a newly found legendary or set piece does not wait. A side that got under half the kills is not played again
  // until a new thing might change that, or simRetryMinutes have passed.
  const SIM_GAP = (config.simGapMinutes ?? 30) * 60e3, SIM_RETRY = (config.simRetryMinutes ?? 120) * 60e3, SIM_CRUSHED = 0.5, SIM_STRONGER = 1.2, DEAD = 'kdrbot-crushed';
  clearTimeout(window.__kdrSimTimer);
  // `played` holds finished sieges, so the loadout worn now is played once however many things it is compared with.
  const sims = { queue: [], template: null, notes: [], timer: null, played: new Map(), doneAt: 0, pass: 0, opened: -1, ordinary: false, seen: null, fresh: new Map() };
  const verdicts = () => { try { return JSON.parse(localStorage.getItem(VERDICTS)) ?? {}; } catch { return {}; } };
  const crushed = () => { try { return JSON.parse(localStorage.getItem(DEAD)) ?? {}; } catch { return {}; } };
  // Stores `value` under `key` in one of the two lists, or takes the key out when there is no value.
  const keep = (key, value, store = VERDICTS) => {
    const list = store === DEAD ? crushed() : verdicts();
    const all = Object.entries(list).filter(([k]) => k !== key).slice(-199);
    localStorage.setItem(store, JSON.stringify(Object.fromEntries(value ? [...all, [key, value]] : all)));
  };
  // What a simulation put on. The rating alone may not take it off again.
  const picked = () => { try { return JSON.parse(localStorage.getItem('kdrbot-picked')) ?? []; } catch { return []; } };
  const pick = ids => {
    const worn = Object.values(model().state.equipment);
    localStorage.setItem('kdrbot-picked', JSON.stringify([...new Set([...picked(), ...ids])].filter(id => worn.includes(id))));
  };
  // Legendary and set pieces found since the last prepare are compared at once, for one gap's length.
  const noticeFinds = () => {
    sims.pass++;
    const ids = model().state.inventory.filter(item => ['unique', 'set'].includes(model().getItem(item.id).rarity)).map(item => item.id);
    if (sims.seen) for (const id of ids) if (!sims.seen.has(id)) sims.fresh.set(id, Date.now());
    sims.seen = new Set(ids);
  };
  const urgent = ids => ids.some(id => Date.now() - sims.fresh.get(id) < SIM_GAP);
  // What a plain item has to offer, leaving the rating out of it: its level and every line on it.
  const traits = item => [['level', item.level ?? 0], ...(item.bonuses ?? []).map(b => [b.kind === 'school' ? b.param : b.stat, b.value])];
  const bestTraits = items => {
    const best = {};
    for (const item of items) for (const [name, value] of traits(item)) {
      const key = `${item.slot}.${name}`;
      best[key] = Math.max(best[key] ?? 0, value);
    }
    return best;
  };
  // A line not seen before, or a fifth stronger than any seen.
  const outclasses = (item, best) => traits(item).some(([name, value]) => !(value <= (best[`${item.slot}.${name}`] ?? 0) * SIM_STRONGER));
  // Each side is {k: kills per seed, g: gold bonus}. Kills decide: `other` must be 5% ahead on average and
  // lose at most one seed. Only when the two are within 5% of each other does a larger gold bonus decide.
  const mean = list => list.reduce((sum, x) => sum + x, 0) / list.length;
  const killRatio = (now, other) => (mean(now) > 0 ? mean(other) / mean(now) : 0);
  const judge = (now, other) => {
    const ratio = killRatio(now.k, other.k);
    const wins = other.k.filter((x, i) => x > now.k[i]).length;
    const stronger = ratio > SIM_MARGIN && wins >= now.k.length - 1;
    const richer = ratio >= 1 / SIM_MARGIN && ratio <= SIM_MARGIN && other.g > now.g;
    return { ratio, wins, better: stronger || richer };
  };
  // Two seeds not won rule out the five wins of six. A side with more gold may still be level, so it is
  // played out unless it is far behind.
  const hopeless = ({ results: [now, other], gold }) => now.length === other.length
    && other.filter((x, i) => !(x > now[i])).length >= 2 && (gold[1] <= gold[0] || killRatio(now, other) < 0.8);
  const outcome = ratio => (ratio > SIM_MARGIN ? t(`模擬擊殺 +${((ratio - 1) * 100).toFixed(0)}%`, `simulated kills +${((ratio - 1) * 100).toFixed(0)}%`) : t('模擬擊殺相近，金幣加成較高', 'simulated kills level, more gold bonus'));
  // What the throw of the sack needs of the battle screen, so that unseen sieges throw it too.
  const thrower = (sim, throwSack) => ({
    sim, throwSack, renderer: { fall: {}, sack: { refuse() {} } }, hud: { refuse() {} }, teachSack: () => false, endSackCall() {},
  });
  const schedule = delay => {
    if (sims.timer !== null || !sims.queue.length) return;
    sims.timer = window.__kdrSimTimer = setTimeout(slice, delay);
  };
  const slice = () => {
    sims.timer = null;
    const job = sims.queue[0];
    if (!job) return;
    if (racing() || window.__kdrPaused) return schedule(1000);
    try {
      const side = job.done % 2, seed = SEEDS[job.done >> 1], build = job.builds[side];
      const memo = job.marks[side] + seed;
      let result = sims.played.get(memo);
      if (result === undefined) {
        if (!job.run) {
          const { Sim, throwSack, ...options } = sims.template;
          const s = new Sim({ ...options, build, seed, procSeed: seed + 7 });
          s.start();
          if (job.start) s.beginIn(job.start.hall, job.start.clock);
          job.run = { s, from: s.time, next: 0, view: thrower(s, throwSack) };
        }
        const run = job.run, s = run.s, began = performance.now();
        const going = () => s.state === 'running' && s.time - run.from < SIM_CAP;
        while (going() && performance.now() - began < SIM_SLICE) {
          // The same moves as the live bot makes: priority monsters, the game's aim, then the sack.
          if (s.time >= run.next) {
            const bot = window.__kdr, aim = priorityTarget(s) ?? bot.quiet(() => bot.aim(s));
            if (aim) s.setAim(aim.x, aim.y);
            bot.quiet(() => bot.act(run.view));
            run.next = s.time + 0.1;
          }
          s.step(1 / 30);
        }
        if (going()) return schedule(SIM_REST);
        result = s.report.kills;
        if (sims.played.size >= 300) sims.played.delete(sims.played.keys().next().value);
        sims.played.set(memo, result);
      }
      job.results[side].push(result);
      job.run = null;
      if (++job.done === SEEDS.length * 2 || hopeless(job)) {
        sims.queue.shift();
        keep(job.key, { ...Object.fromEntries(job.tags.map((tag, i) => [tag, { k: job.results[i], g: job.gold[i] }])), hall: job.start?.hall ?? 0 });
        const crush = killRatio(...job.results) < SIM_CRUSHED;
        // Kept also for a loadout with a forced item, so later rounds go on naming the one that was played.
        keep(job.mark.key, crush || job.mark.entry.forced?.length ? { ...job.mark.entry, crushed: crush, at: Date.now() } : null, DEAD);
        const averages = job.names.map((name, i) => `${say(name)} ${t('平均擊殺', 'average kills')} ${Math.round(mean(job.results[i]))}`).join(t('，', ', '));
        sims.notes.push(t(`模擬完成（${job.results[0].length} 場）：${averages}`, `Simulated (${job.results[0].length} sieges): ${averages}`));
      }
    } catch (error) {
      sims.queue.shift();
      keep(job.key, { ...Object.fromEntries(job.tags.map(tag => [tag, { k: [0], g: 0 }])), hall: job.start?.hall ?? 0 });
      sims.notes.push(t(`模擬失敗：${error.message}`, `Simulation failed: ${error.message}`));
    }
    if (!sims.queue.length && sims.ordinary) { sims.doneAt = Date.now(); sims.ordinary = false; }
    schedule(SIM_REST);
  };
  // Is `other` clearly better than `now`? Each side is {tag, name, build()}. Returns null while unknown.
  // `beside` describes what stays on; `first` puts the comparison ahead of the ordinary ones.
  const compare = (now, other, beside, first = false) => {
    const start = model().siegeStart?.() ?? null;
    const key = [...[now.tag, other.tag].sort(), beside].join('|');
    const known = verdicts()[key];
    const markKey = [now.tag, other.base ?? other.tag, beside].join('|'), dead = crushed()[markKey];
    // A crushed side's time is up: the kept verdict no longer counts and it is played afresh.
    const due = !!dead?.crushed && !(Date.now() - dead.at < SIM_RETRY);
    if (known && !due && Math.abs((start?.hall ?? 0) - known.hall) <= SIM_HALLS) return judge(known[now.tag], known[other.tag]);
    if (config.simulate === false) return null;
    if (dead?.crushed && !other.fresh && !due) return { better: false, ratio: 0 };
    if (!sims.template || sims.queue.some(job => job.key === key)) return null;
    if (!sims.queue.length && Date.now() - sims.doneAt >= SIM_GAP) sims.opened = sims.pass;
    if (!other.urgent && sims.opened !== sims.pass) return null;
    first ||= !!other.urgent;
    if (sims.queue.length >= SIM_QUEUE) {
      if (!first || sims.queue.at(-1).first) return null;
      sims.queue.pop();
    }
    const builds = [now.build(), other.build()];
    const job = { key, first, start, mark: { key: markKey, entry: { ...other.memo } }, builds, gold: builds.map(build => build.enemyGoldBonus || 0), marks: builds.map(build => JSON.stringify([build, start])), tags: [now.tag, other.tag], names: [now.name, other.name], results: [[], []], done: 0, run: null };
    if (!other.urgent) sims.ordinary = true;
    // Never ahead of the comparison already being played.
    const at = first ? sims.queue.findIndex((queued, i) => i > 0 && !queued.first) : -1;
    if (at < 0) sims.queue.push(job); else sims.queue.splice(at, 0, job);
    schedule(SIM_REST);
    return null;
  };
  const notes = log => { log.push(...sims.notes.splice(0)); };

  const special = item => !!item && ['unique', 'set'].includes(item.rarity);
  const hoardId = item => item.legendaryId ?? item.setPieceId ?? item.templateId;
  const itemTag = item => special(item) ? `${hoardId(item)}@${model().state.royal?.copies?.[hoardId(item)] ?? 0}` : item.id;
  const schoolOf = item => (item ? model()._schoolOf?.(item) ?? item.school?.id ?? null : null);
  const itemIn = id => (id ? model().getItem(id) : null);
  const schoolCounts = equipment => {
    const counts = {};
    for (const school of Object.values(equipment).map(id => schoolOf(itemIn(id)))) if (school) counts[school] = (counts[school] ?? 0) + 1;
    return counts;
  };
  // A school gives its mastery at three things worn and more again at five.
  const tier = count => ((count ?? 0) >= 5 ? 2 : (count ?? 0) >= 3 ? 1 : 0);
  const tierChange = (from, to) => {
    const a = schoolCounts(from), b = schoolCounts(to);
    const steps = Object.keys({ ...a, ...b }).map(school => tier(b[school]) - tier(a[school]));
    return { changed: steps.some(step => step !== 0), gained: steps.some(step => step > 0) };
  };
  const rankTag = id => `${id}@${model().state.royal?.copies?.[id] ?? 0}`;
  // The legendary, set and school things worn on both sides, and the legendary gems left in place.
  const beside = (a, b, legend = model().getThrone().legend ?? []) => [
    ...Object.keys(a).filter(slot => a[slot] && a[slot] === b[slot]).map(slot => {
      const item = itemIn(a[slot]);
      return special(item) ? itemTag(item) : schoolOf(item);
    }).filter(Boolean).sort(),
    ...legend.filter(Boolean).map(rankTag),
  ].join(',');
  // The king as he would be with this equipment and these ranks.
  const wearing = (equipment, copies) => () => {
    const state = model().state, kept = state.equipment, ranks = state.royal?.copies;
    state.equipment = equipment;
    if (copies) state.royal.copies = copies;
    try { return model().getBuild(); } finally { state.equipment = kept; if (copies) state.royal.copies = ranks; }
  };

  const equipBest = log => {
    const m = model();
    for (let pass = 0; pass < 20; pass++) {
      let best = null, bestScore = score() + 0.002;
      for (const item of m.state.inventory) {
        const equipment = m.state.equipment;
        if (Object.values(equipment).includes(item.id)) continue;
        for (const slot of slotsFor(item)) {
          const next = { ...equipment, [slot]: item.id }, value = scoreWith(next);
          const worn = equipment[slot] ? m.getItem(equipment[slot]) : null, mine = m.getItem(item.id);
          // A legendary or set piece on either side, or a school mastery won or lost: the rating screens,
          // a simulation decides.
          const schools = tierChange(equipment, next);
          if (config.simulate !== false && worn && (special(mine) || ((special(worn) || picked().includes(worn.id) || schools.changed) && (value > bestScore || schools.gained)))) {
            const answer = compare({ tag: itemTag(worn), name: worn.name, build: wearing(equipment) },
              { tag: itemTag(mine), name: mine.name, build: wearing(next), urgent: urgent([item.id]) }, beside(equipment, next));
            if (answer?.better) { best = { item, slot, simulated: answer.ratio }; bestScore = Infinity; }
          } else if (value > bestScore) { best = { item, slot }; bestScore = value; }
        }
      }
      if (!best) return;
      const gain = bestScore - score();
      if (!m.equip(best.item.id, best.slot).ok) return;
      if (best.simulated) pick([best.item.id]);
      const why = best.simulated ? outcome(best.simulated) : t(`綜合戰力 +${(gain * 100).toFixed(1)}%`, `power +${(gain * 100).toFixed(1)}%`);
      log.push(t(`換裝 ${best.slot}：${best.item.name}（${why}）`, `Equip ${best.slot}: ${best.item.name} (${why})`));
    }
  };

  // ---- Whole loadouts ----
  // One swap at a time never reaches a school mastery or a set that needs several new pieces at once,
  // so each of those is also tried whole.
  const bestSwap = (equipment, items) => {
    let best = null;
    for (const item of items) {
      if (Object.values(equipment).includes(item.id)) continue;
      for (const slot of slotsFor(item)) {
        const next = { ...equipment, [slot]: item.id };
        const value = scoreWith(next);
        if (!best || value > best.value) best = { slot, item, next, value };
      }
    }
    return best;
  };
  const candidates = () => {
    const m = model(), worn = m.state.equipment, list = [];
    const owned = m.state.inventory.map(item => m.getItem(item.id));
    const counts = schoolCounts(worn);
    for (const school of new Set(owned.map(schoolOf).filter(Boolean))) {
      for (const need of [3, 5]) {
        if ((counts[school] ?? 0) >= need) continue;
        let equipment = worn;
        while (equipment && (schoolCounts(equipment)[school] ?? 0) < need) {
          const now = equipment;
          equipment = bestSwap(now, owned.filter(item => schoolOf(item) === school)
            .filter(item => slotsFor(item).some(slot => schoolOf(itemIn(now[slot])) !== school)))?.next;
          if (equipment && (schoolCounts(equipment)[school] ?? 0) <= (schoolCounts(now)[school] ?? 0)) equipment = null;
        }
        if (equipment) list.push({ name: () => t(`${school} ${need} 件`, `${school} ${need}-piece`), equipment, pool: owned.filter(item => !special(item) && schoolOf(item) === school) });
      }
    }
    for (const set of m.getSetSummary()) {
      if (set.equipped === set.total || set.pieces.some(piece => piece.status === 'missing')) continue;
      let equipment = { ...worn };
      const used = new Set();
      for (const piece of set.pieces) {
        const item = owned.find(x => hoardId(x) === piece.id);
        if (!item) { equipment = null; break; }
        const open = slotsFor(item).filter(slot => !used.has(slot));
        const slot = open.find(x => equipment[x] === item.id) ?? open
          .map(x => ({ x, value: scoreWith({ ...equipment, [x]: item.id }) })).sort((a, b) => b.value - a.value)[0]?.x;
        if (!slot) { equipment = null; break; }
        used.add(slot);
        equipment[slot] = item.id;
      }
      if (equipment) list.push({ name: set.name, equipment });
    }
    // The way out of a set being worn: the rating counts its bonus in full and would never try this.
    for (const set of m.getSetSummary()) {
      if (set.equipped !== set.total) continue;
      const inSet = item => !!item && set.pieces.some(piece => piece.id === hoardId(item));
      let equipment = worn;
      while (equipment && Object.values(equipment).some(id => inSet(itemIn(id)))) {
        const now = equipment;
        equipment = bestSwap(now, owned.filter(item => !inSet(item))
          .filter(item => slotsFor(item).some(slot => inSet(itemIn(now[slot])))))?.next;
        if (equipment && Object.values(equipment).filter(id => inSet(itemIn(id))).length >= Object.values(now).filter(id => inSet(itemIn(id))).length) equipment = null;
      }
      if (equipment) list.push({ name: () => t(`不穿 ${set.name}`, `without ${set.name}`), equipment, pool: owned.filter(item => !special(item)) });
    }
    return list;
  };
  // What a loadout is made of, so a better plain item does not call for a new comparison.
  const loadTag = equipment => Object.values(equipment).map(id => {
    const item = itemIn(id);
    return !item ? '-' : special(item) ? itemTag(item) : schoolOf(item) ?? 'x';
  }).join('+');
  // A crushed loadout is tried again with any plain item since found that outclasses what it had, put in
  // whatever the rating thinks of it.
  const retried = (option, tag, now, beside) => {
    const dead = crushed()[[now, tag, beside].join('|')], pool = option.pool ?? [];
    const schools = new Set(pool.map(schoolOf));
    const memo = { traits: bestTraits(pool), forced: dead?.forced ?? [], school: schools.size === 1 ? [...schools][0] : null };
    const found = dead ? pool.filter(item => outclasses(item, dead.traits ?? {})) : [];
    const equipment = { ...option.equipment }, used = new Set();
    for (const item of [...found, ...memo.forced.map(id => pool.find(x => x.id === id)).filter(Boolean)]) {
      if (Object.values(equipment).includes(item.id)) continue;
      const open = slotsFor(item).filter(slot => !used.has(slot));
      const slot = open.find(x => equipment[x] !== model().state.equipment[x]) ?? open[0];
      if (slot) { equipment[slot] = item.id; used.add(slot); }
    }
    memo.forced = pool.filter(item => (found.includes(item) || memo.forced.includes(item.id)) && Object.values(equipment).includes(item.id)).map(item => item.id).sort();
    return { equipment, memo, fresh: found.length > 0, tag: memo.forced.length ? `${tag}!${memo.forced.join(',')}` : tag };
  };
  const loadouts = log => {
    const m = model(), worn = { ...m.state.equipment };
    let best = null;
    if (config.simulate === false) return;
    for (const option of candidates()) {
      const base = loadTag(option.equipment), shared = beside(worn, option.equipment);
      const { equipment, memo, fresh, tag } = retried(option, base, loadTag(worn), shared);
      const answer = compare({ tag: loadTag(worn), name: () => t('目前裝備', 'current gear'), build: wearing(worn) },
        { tag, base, memo, fresh, name: option.name, build: wearing(equipment), urgent: urgent(Object.values(equipment)) }, shared, true);
      if (answer?.better && (!best || answer.ratio > best.ratio)) best = { name: option.name, equipment, ratio: answer.ratio };
    }
    if (!best) return;
    for (const [slot, id] of Object.entries(best.equipment)) {
      if (id === worn[slot] || m.equip(id, slot).ok) continue;
      for (const [back, old] of Object.entries(worn)) if (old && m.state.equipment[back] !== old) m.equip(old, back);
      log.push(t(`整組換裝 ${say(best.name)} 失敗，換回原裝備`, `Loadout ${say(best.name)} failed; old gear put back`));
      return;
    }
    pick(Object.entries(best.equipment).filter(([slot, id]) => id !== worn[slot]).map(([, id]) => id));
    log.push(t(`整組換裝：${say(best.name)}（${outcome(best.ratio)}）`, `Loadout: ${say(best.name)} (${outcome(best.ratio)})`));
  };

  const claim = log => {
    for (const name of ['collectLeftSieges', 'claimTreasury', 'collectPiles']) {
      const before = model().state.gold;
      try { model()[name](); } catch (error) { log.push(t(`領獎 ${name} 失敗：${error.message}`, `Claim ${name} failed: ${error.message}`)); }
      if (model().state.gold > before) log.push(t(`領獎 ${name} +${model().state.gold - before} 金`, `Claim ${name} +${model().state.gold - before} gold`));
    }
  };

  const buyMarket = log => {
    const m = model();
    if (!m.canBuyMarket()) return;
    for (const stall of m.getMarketStock()) {
      if (stall.sold || stall.price > m.state.gold) continue;
      const { item } = stall, state = m.state, kept = state.inventory;
      state.inventory = [...kept, item];
      let gain = 0, damage = 0;
      try {
        const now = score(), offense = measure().offense, worn = state.equipment;
        for (const slot of slotsFor(item)) {
          const equipment = { ...worn, [slot]: item.id };
          const value = scoreWith(equipment) - now;
          if (value <= gain) continue;
          gain = value;
          state.equipment = equipment;
          try { damage = Math.log(measure().offense / offense); } finally { state.equipment = worn; }
        }
      } finally { state.inventory = kept; }
      if (gain < config.marketMinGain) continue;
      // The market goes first, unless it gives under half the damage per gold of the Kingdom.
      if (damage / stall.price < armamentRate() / 2) continue;
      if (m.buyMarketItem(stall.stall).ok) log.push(t(`市場買入 ${item.name}，${stall.price} 金（傷害 +${((Math.exp(damage) - 1) * 100).toFixed(1)}%）`, `Market bought ${item.name}, ${stall.price} gold (damage +${((Math.exp(damage) - 1) * 100).toFixed(1)}%)`));
    }
  };

  // The score with a normal gem (or nothing) put in one hole, leaving the save as it was.
  const withGem = (state, socket, gem) => {
    const trial = Array.isArray(state.throne) ? [...state.throne] : [];
    trial[socket] = gem && typeof trial.find(Boolean) === 'string' ? gem.id : gem;
    return trial;
  };

  // Gold holes take a legendary gem or a normal one. An empty hole is filled at once by rating; what is
  // already there only gives way when simulated sieges say the other is clearly better.
  const legendGems = log => {
    const m = model();
    for (let socket = 0; socket < (m.getThrone().gold ?? 0); socket++) {
      const state = m.state, throne = state.throne, legends = state.royal.legendGems;
      const set = m.getThrone().legend ?? [];
      const under = (option, read) => {
        state.royal.legendGems = Array.from({ length: m.getThrone().gold }, (_, i) => (i === socket ? option.id : set[i]) ?? null);
        state.throne = withGem(state, socket, option.gem);
        try { return read(); } finally { state.royal.legendGems = legends; state.throne = throne; }
      };
      const side = option => ({
        tag: option.id ? `${option.id}@${state.royal.copies?.[option.id] ?? 0}` : `${option.gem.type}${option.gem.tier}`,
        name: option.id ?? (() => t(`${option.gem.type} ${option.gem.tier} 階`, `${option.gem.type} tier ${option.gem.tier}`)),
        build: () => under(option, () => m.getBuild()),
      });
      try {
        const own = Array.isArray(throne) ? throne[socket] : null;
        const kept = typeof own === 'string' ? state.gems.find(g => g.id === own) : own;
        const normal = [kept, ...state.gems].filter(Boolean)
          .map(gem => ({ id: null, gem, value: under({ id: null, gem }, score) })).sort((a, b) => b.value - a.value)[0];
        const held = m.getEconomy().catalog.filter(c => c.kind === 'gem' && c.found && (c.id === set[socket] || !set.includes(c.id)))
          .map(c => ({ id: c.id, gem: null }));
        const current = set[socket] ? { id: set[socket], gem: null } : kept ? { id: null, gem: kept } : null;
        let chosen = null;
        if (!current) chosen = held[0] ?? null;
        else for (const option of [normal, ...held].filter(Boolean)) {
          if (option.id === current.id && (option.id || (option.gem.type === current.gem.type && option.gem.tier === current.gem.tier))) continue;
          // Normal gems among themselves go by the rating, below.
          if (!option.id && !current.id) continue;
          const others = set.filter((_, i) => i !== socket);
          if (compare(side(current), side(option), beside(state.equipment, state.equipment, others))?.better) { chosen = option; break; }
        }
        if (!chosen) continue;
        if (chosen.id) {
          if (m.setLegendGem(socket, chosen.id).ok) log.push(t(`王座金孔鑲入傳奇寶石 ${chosen.id}`, `Legendary gem ${chosen.id} set in a gold socket`));
        } else if (set[socket] && m.takeLegendGem(socket).ok) log.push(t(`王座金孔取下傳奇寶石 ${set[socket]}，模擬中一般寶石較強`, `Legendary gem ${set[socket]} taken out: a normal gem simulated stronger`));
      } catch { continue; /* a gem the game cannot weigh: leave the hole alone */ }
    }
  };

  const gems = log => {
    const m = model();
    const combined = m.combineAllGems();
    if (combined.ok && combined.combined) log.push(t(`合成寶石 x${combined.combined}`, `Combined gems x${combined.combined}`));
    legendGems(log);
    const open = m.getThrone().open;
    for (let socket = 0; socket < open; socket++) {
      if (m.getThrone().legend?.[socket]) continue; // its normal-gem list shows the hole as empty
      let best = null, bestScore = score() + 0.002;
      const empty = !m.getThrone().sockets[socket];
      for (const gem of [...m.state.gems].sort((a, b) => b.tier - a.tier)) {
        const state = m.state, kept = state.throne;
        state.throne = withGem(state, socket, gem);
        let value = -Infinity;
        try { value = score(); } catch { /* unusable gem */ } finally { state.throne = kept; }
        if (value > bestScore) { best = gem; bestScore = value; }
        else if (empty && !best) best = gem;
      }
      if (best && m.setThroneGem(best.id, socket).ok) log.push(t(`鑲寶石 ${best.type} ${best.tier} 階到王座第 ${socket + 1} 孔`, `Set ${best.type} tier ${best.tier} gem in throne socket ${socket + 1}`));
    }
  };

  // Only plain unlocked items that are not among the best few for their slot. Sold items can be bought back.
  const sellJunk = log => {
    const m = model();
    if (!m.canSell()) return;
    const worn = new Set(Object.values(m.state.equipment));
    const bySlot = {};
    for (const item of m.state.inventory) {
      if (worn.has(item.id)) continue;
      const value = Math.max(...slotsFor(item).map(slot => scoreWith({ ...m.state.equipment, [slot]: item.id })));
      (bySlot[item.slot] ??= []).push({ item, value });
    }
    // A piece that would bring a crushed loadout back for another try is held until that round.
    const marks = Object.values(crushed()).filter(mark => mark.school);
    const wanted = item => marks.some(mark => mark.school === schoolOf(m.getItem(item.id)) && outclasses(m.getItem(item.id), mark.traits));
    const junk = Object.values(bySlot).flatMap(list => list.sort((a, b) => b.value - a.value).slice(config.keepPerSlot))
      .map(x => x.item).filter(item => config.sellRarities.includes(item.rarity) && !m.isLocked(item.id) && !wanted(item)).map(item => item.id);
    if (!junk.length) return;
    const before = m.state.gold, result = m.sellItems(junk);
    log.push(result.ok ? t(`賣掉 ${junk.length} 件用不到的裝備，+${m.state.gold - before} 金`, `Sold ${junk.length} unused items, +${m.state.gold - before} gold`) : t(`販賣失敗：${result.message}`, `Sale failed: ${result.message}`));
  };

  // Rating gained per gold by changing one record of the save, leaving it as it was.
  const rate = (key, id, cost) => {
    const state = model().state, kept = state[key], now = score();
    state[key] = { ...kept, [id]: (kept?.[id] || 0) + 1 };
    try { return (score() - now) / cost; } finally { state[key] = kept; }
  };
  // The next blow on each worn place, best value first. The game keeps forging on the place, not the
  // item; where it does not, the cheapest comes first.
  const forgeOptions = () => {
    const m = model();
    if (!m.canUpgrade()) return [];
    return Object.entries(m.state.equipment).filter(([, id]) => id)
      .map(([slot, id]) => ({ id, cost: m.getUpgradeCost(id), kind: slot.replace(/\d$/, '') }))
      .filter(x => Number.isFinite(x.cost) && x.cost > 0)
      .map(x => ({ ...x, rate: m.forgesKinds ? rate('forgePlus', x.kind, x.cost) : 0 }))
      .sort((a, b) => b.rate - a.rate || a.cost - b.cost);
  };

  // Forges the best-value place while the money lasts. `extra` is Kingdom money, used only for blows
  // worth more than `floor`, the value of the Kingdom level put off for them, and is used first. With
  // nothing put off (the Kingdom is complete) it is used for any blow.
  // Returns the gold taken from the forging fund.
  const forge = (log, budget, extra = 0, floor = 0) => {
    const m = model();
    let fund = budget, spare = extra;
    for (let i = 0; i < 50; i++) {
      const next = forgeOptions()[0];
      if (!next) break;
      const usable = !floor || next.rate > floor ? spare : 0;
      if (next.cost > Math.min(fund + usable, m.state.gold) || !m.upgradeItem(next.id).ok) break;
      const taken = Math.min(usable, next.cost);
      spare -= taken;
      fund -= next.cost - taken;
      log.push(t(`鍛造 ${m.getItem(next.id).name}（每金幣戰力最高的部位），${next.cost} 金`, `Forged ${m.getItem(next.id).name} (most power per gold), ${next.cost} gold`));
    }
    return budget - fund;
  };

  // Smith's random piece for a chosen place, once the Forge is built. Places take turns.
  const gamble = (log, budget) => {
    const m = model();
    let spent = 0;
    for (let i = 0; i < 20 && m.canGamble(); i++) {
      // The weakest place first: empty, low rarity or far below the best level worn.
      const worn = Object.fromEntries(Object.entries(m.state.equipment).map(([slot, id]) => [slot, id && m.getItem(id)]));
      const top = Math.max(1, ...Object.values(worn).map(item => item?.level || 0));
      const weakness = slot => {
        const item = worn[slot];
        return item ? (1 + top - (item.level || 1)) * ({ normal: 4, magic: 3, rare: 2 }[item.rarity] ?? 1) : 100 * top;
      };
      const best = Object.keys(worn).map(slot => ({ slot, price: m.getGamblePrice(slot) }))
        .filter(x => x.price > 0 && x.price <= budget - spent && x.price <= m.state.gold)
        .sort((a, b) => weakness(b.slot) / b.price - weakness(a.slot) / a.price)[0];
      if (!best) break;
      const { slot, price } = best;
      const result = m.gamble(slot);
      if (!result.ok) { log.push(t(`賭裝失敗：${result.message}`, `Gamble failed: ${result.message}`)); break; }
      spent += price;
      log.push(t(`賭裝 ${slot}，${price} 金`, `Gambled ${slot}, ${price} gold`));
      equipBest(log);
    }
    return spent;
  };

  // The Hoard (shards): new legendaries are forged, owned ones are ranked up by buying copies.
  // A rank-up the power rating can see is weighed by rating gained per shard. A spare piece is only
  // ranked up when the shards in hand lift it above what the king uses now.
  // {k, gain} for buying k copies; null if that would not pay off (or is still being simulated);
  // undefined if there is nothing to measure.
  const rankValue = (c, shards) => {
    const m = model(), state = m.state, kept = state.royal.copies, worn = state.equipment;
    const items = c.kind === 'gem' ? [] : state.inventory.filter(i => hoardId(i) === c.id);
    const inUse = c.kind === 'gem' ? (m.getThrone().legend ?? []).includes(c.id) : items.some(i => Object.values(worn).includes(i.id));
    const copies = { ...kept, [c.id]: (kept?.[c.id] ?? 0) + c.need };
    try {
      if (inUse) {
        const now = score();
        state.royal.copies = copies;
        const gain = score() - now;
        return gain > 1e-9 ? { k: c.need, gain } : undefined;
      }
      if (!items.length) return;
      // A spare piece: simulate wearing it at the next rank, if the shards for that are in hand.
      if (c.need * c.shards > shards) return null;
      let best = null;
      for (const item of items) for (const slot of slotsFor(item)) {
        const current = worn[slot] && m.getItem(worn[slot]);
        if (!current) continue;
        const mine = m.getItem(item.id);
        const answer = compare({ tag: itemTag(current), name: current.name, build: wearing(worn) },
          { tag: `${c.id}@${copies[c.id]}`, name: mine.name, build: wearing({ ...worn, [slot]: item.id }, copies), urgent: urgent([item.id]) },
          beside(worn, { ...worn, [slot]: item.id }));
        // Shards are only spent for kills, not for a level result with more gold.
        if (answer?.better && answer.ratio > SIM_MARGIN && (!best || answer.ratio > best.ratio)) best = answer;
      }
      return best ? { k: c.need, gain: 2 * Math.log(best.ratio) } : null;
    } catch { return undefined; } finally { state.royal.copies = kept; }
  };
  // Estimate: (how much the king uses it) x (power gained) / (shards it takes). It decides between forging
  // something new and ranking up; among rank-ups those with a visible gain come first.
  const hoardChoice = () => {
    const m = model();
    const worn = Object.values(m.state.equipment).filter(Boolean).map(id => m.getItem(id));
    const wornIds = new Set([...worn.map(hoardId), ...(m.getThrone().legend ?? []).filter(Boolean)]);
    const schools = new Set(worn.map(item => item.school?.id).filter(Boolean));
    const use = c => wornIds.has(c.id) ? 1 : schools.has(c.school) ? 0.3 : 0.1;
    const shards = m.getEconomy().shards;
    const options = (m.getEconomy().catalog ?? []).flatMap(c => {
      if (c.found) {
        // `need` is the number of copies still missing for the next rank.
        const gain = Math.log(c.nextFactor / c.factor);
        if (!(gain > 0 && c.need > 0)) return [];
        const value = rankValue(c, shards), estimate = use(c) * gain / (c.need * c.shards);
        if (value === null) return [];
        if (value) return [{ c, rankUp: true, tier: 2, use: 1, estimate, worth: value.gain / (value.k * c.shards) }];
        return [{ c, rankUp: true, tier: 1, use: use(c), estimate, worth: estimate }];
      }
      // A thing not yet owned counts as one whole step.
      return m.canForgeHoardItem(c.id) === true ? [{ c, rankUp: false, tier: 0, use: use(c), worth: use(c) / c.shards }] : [];
    }).sort((a, b) => b.tier - a.tier || b.worth - a.worth);
    const rankUp = options.find(o => o.rankUp), forge = options.find(o => !o.rankUp);
    return forge && !(rankUp?.estimate >= forge.worth) ? forge : rankUp;
  };
  const legendary = log => {
    const m = model();
    if (!config.forgeLegendary) return;
    for (let i = 0; i < 30; i++) {
      const next = hoardChoice();
      if (!next) return;
      const shards = m.getEconomy().shards;
      // Wait for the best option; shards go to things he does not use only once they pile up.
      if (shards < next.c.shards || (next.use < 0.3 && shards < 2000)) return;
      const result = next.rankUp ? m.forgeCopy(next.c.id) : m.forgeLegendary(next.c.id);
      if (!result.ok) { log.push(t(`珍藏殿失敗：${result.message}`, `Hoard failed: ${result.message}`)); return; }
      log.push(next.rankUp ? t(`珍藏殿升階 ${next.c.id}（複製一份，${next.c.shards} 碎片）`, `Hoard rank-up ${next.c.id} (one copy, ${next.c.shards} shards)`) : t(`珍藏殿鍛造 ${next.c.id}，${next.c.shards} 碎片`, `Hoard forged ${next.c.id}, ${next.c.shards} shards`));
      equipBest(log);
    }
  };

  // A purchase attempted with an empty purse fails without side effects and names the price.
  const price = id => {
    const m = model(), state = m.state, gold = state.gold, kingdom = state.kingdom;
    state.gold = 0;
    try {
      const answer = m.buyKingdom(id);
      const cost = Number(/Need ([\d,]+) more gold/.exec(answer.message || '')?.[1].replace(/,/g, ''));
      return !answer.ok && cost > 0 ? cost : null;
    } finally { state.gold = gold; state.kingdom = kingdom; }
  };

  // Damage per gold of the next Royal Armament level (a1); 0 once it is complete.
  const armamentRate = () => {
    const state = model().state, kingdom = state.kingdom, cost = price('a1');
    if (!cost) return 0;
    const now = measure().offense;
    state.kingdom = { ...kingdom, a1: (kingdom.a1 || 0) + 1 };
    try { return Math.log(measure().offense / now) / cost; } finally { state.kingdom = kingdom; }
  };

  // Next building of the ranked order. A purchase attempted with an empty purse fails
  // without side effects and names the price. A level whose gain the rating can see, but which gives
  // less per gold than forging, is put off. One the rating cannot see is bought in its turn.
  const kingdomNext = () => {
    const m = model(), state = m.state;
    const nodes = Object.fromEntries(m.getKingdomNodes().map(n => [n.id, n]));
    const choice = (id, cost) => ({ id, cost, name: nodes[id].name, level: (state.kingdom[id] || 0) + 1 });
    const forging = forgeOptions()[0]?.rate ?? 0;
    let floor = 0, deferred = null;
    const putOff = (id, cost) => {
      const value = rate('kingdom', id, cost);
      if (!(value > 1e-12 && value < forging)) return false;
      if (value > floor) { floor = value; deferred = nodes[id].name; }
      return true;
    };
    const answer = next => ({ next, floor, deferred });
    for (const step of config.kingdomOrder) {
      const [id, target] = step.split(':');
      if (!nodes[id] || (state.kingdom[id] || 0) >= Number(target)) continue;
      const cost = price(id);
      if (cost && !putOff(id, cost)) return answer(choice(id, cost));
    }
    // The order is finished: take the cheapest level that is left.
    const cheapest = Object.keys(nodes).map(id => ({ id, cost: price(id) })).filter(x => x.cost)
      .sort((a, b) => a.cost - b.cost).find(x => !putOff(x.id, x.cost));
    return answer(cheapest ? choice(cheapest.id, cheapest.cost) : null);
  };

  // Rewards and looks that need no judgement. One failing must not stop the others.
  const extras = log => {
    const m = model();
    const tasks = {
      [t('寶石販賣', 'Gem sale')]() {
        if (!m.canSell() || !(m.getSpareGemsValue() > 0)) return;
        const before = m.state.gold;
        if (m.sellSpareGems().ok) log.push(t(`賣掉用不到的寶石 +${m.state.gold - before} 金`, `Sold spare gems +${m.state.gold - before} gold`));
      },
      [t('教學穿裝', 'Tutorial equip')]() {
        const step = window.__kdrUi?.coach();
        if (step?.id !== 'wear') return;
        const item = m.getItem(step.item), slot = item && slotsFor(item).find(id => !m.state.equipment[id]);
        if (slot && m.equip(item.id, slot).ok) log.push(t(`新手教學：穿上 ${item.name}`, `Tutorial: put on ${item.name}`));
      },
      [t('名人堂碎片', 'Glory shards')]() {
        const result = m.gloryPile() > 0 && m.collectGlory();
        if (result?.ok) log.push(t(`收取名人堂碎片 +${result.shards}`, `Collected glory shards +${result.shards}`));
      },
      [t('周目禮物', 'Circle gift')]() { if (m.getEconomy().circleGift?.shards > 0 && m.openCircleGift().ok) log.push(t('打開周目禮物', 'Opened the circle gift')); },
      [t('外觀', 'Looks')]() {
        // Only a newly unlocked one is put on, so a manual choice is left alone.
        const seen = JSON.parse(localStorage.getItem('kdrbot-looks') || '{}');
        const wearNew = (key, ids, apply, label) => {
          const fresh = Array.isArray(seen[key]) ? ids.filter(id => !seen[key].includes(id)) : [];
          if (fresh.length && apply(fresh.at(-1))?.ok) log.push(t(`換上新${label[0]} ${fresh.at(-1)}`, `Put on new ${label[1]} ${fresh.at(-1)}`));
          seen[key] = ids;
        };
        wearNew('title', Object.keys(m.getFame().won), id => m.wearTitle(id), ['稱號', 'title']);
        wearNew('head', m.getKingHeads().filter(h => h.open && h.id !== 'friend').map(h => h.id), id => m.setKingHead(id), ['造型', 'look']);
        wearNew('throne', m.getThrones().map(t => t.id), id => m.seatThrone(id), ['王座', 'throne']);
        localStorage.setItem('kdrbot-looks', JSON.stringify(seen));
      },
    };
    for (const [name, task] of Object.entries(tasks)) {
      try { task(); } catch (error) { log.push(t(`${name}失敗：${error.message}`, `${name} failed: ${error.message}`)); }
    }
  };

  // The game's own tutorial step, e.g. 'aim', 'wear', 'gem'; 'kingdom' while the first building is being taught.
  const lesson = () => {
    try {
      if (document.querySelector('.kd-node.is-step')?.offsetParent) return 'kingdom';
      return window.__kdrUi?.coach()?.id ?? null;
    } catch { return null; }
  };

  // Gifts of the Gods: which of the offered cards to take. Higher is better.
  const GIFTS = {
    might: [8, '傷害直接提高', 'more damage outright'], haste: [8, '出手更快，清怪更多', 'throws faster, clears more'], burst: [8.5, '爆炸帶走成群敵人', 'blasts take out packs'], bones: [8.5, '飛行骷髏貫穿整排敵人', 'flying skulls pierce whole rows'],
    headsman: [7.5, '殺菁英順便清掉周圍', 'elite kills clear those around'], thirst: [7.5, '擊殺越多回血越多', 'more kills, more healing'], reach: [7, '一次打到更多敵人', 'hits more enemies at once'], crits: [6.5, '提高平均傷害', 'raises average damage'],
    hex: [6.5, '殘血敵人直接死亡', 'finishes off wounded enemies'], vigor: [5.5, '生命上限增加，撐更久', 'more max HP, lasts longer'], bulwark: [5, '受傷減少，撐更久', 'less damage taken, lasts longer'], renewal: [5, '持續回血', 'steady healing'],
    tribute: [5, '每次擊殺骷髏更多', 'more skulls per kill'], sack: [4, '多一個自動攻擊', 'one more automatic attack'], rage: [3.5, '要殘血才有高傷害', 'high damage only when wounded'], glass: [3, '傷害高但生命減半', 'big damage but half HP'],
  };
  const SURVIVAL = ['thirst', 'vigor', 'bulwark', 'renewal'];
  const raceHint = () => {
    const view = raceView(), gifts = view?.attempt?.gifts, offer = gifts?.offer;
    if (!offer) return null;
    const health = view.sim.hp / view.sim.build.hp, low = health < 0.5;
    const best = offer.cards.map((card, i) => {
      let [value, zh, en] = GIFTS[card.id] ?? [0, '沒有資料的新卡', 'new card, nothing known'];
      let why = t(zh, en);
      if (card.id === 'tribute' && offer.index < 4) value = 8; // early skull bonus counts for the whole run
      if (card.rank > 1) value += 0.5;
      if (low && SURVIVAL.includes(card.id)) { value += 4; why = t(`血量偏低，${why}`, `low HP, ${why}`); }
      if (low && card.id === 'glass') value -= 3;
      const name = document.querySelector(`.gc-card[data-pick="${i}"] .gc-name`)?.textContent || card.id;
      return { i, value, why, name, rank: card.rank };
    }).filter(x => !offer.taken.includes(x.i)).sort((a, b) => b.value - a.value)[0];
    if (!best) return null;
    return {
      key: `${offer.index}:${offer.cards.map(c => c.id)}:${offer.taken}`,
      text: t(`建議第 ${best.i + 1} 張「${best.name}」（第 ${best.rank} 級，血量 ${Math.round(health * 100)}%）：${best.why}`, `Take card ${best.i + 1} "${best.name}" (rank ${best.rank}, HP ${Math.round(health * 100)}%): ${best.why}`),
    };
  };

  // While the bot is running or paused, the ways into a race are closed so the two cannot mix.
  // The block lapses by itself a few seconds after the bot stops renewing it, so a dead bot locks nothing.
  const RACE_DOORS = '[data-act=race], [data-act=race-go], [data-act=race-end-again]';
  const notice = () => {
    const box = document.getElementById('kdr-notice') ?? document.body.appendChild(Object.assign(document.createElement('div'), { id: 'kdr-notice' }));
    box.textContent = t('KDRBot 執行中：要打王中之王，請先按判斷視窗的「停止」', 'KDRBot is running: press Stop in its window before King of Kings');
    box.style.cssText = 'position:fixed;left:50%;top:14%;transform:translateX(-50%);z-index:2147483647;max-width:80%;padding:12px 18px;background:#17141a;color:#f2c75c;border:2px solid #f2c75c;border-radius:6px;font:bold 18px sans-serif;text-align:center;pointer-events:none';
    clearTimeout(window.__kdrNoticeTimer);
    window.__kdrNoticeTimer = setTimeout(() => box.remove(), 4000);
  };
  const DOOR_EVENTS = ['pointerdown', 'pointerup', 'click'];
  if (window.__kdrDoor) for (const type of DOOR_EVENTS) window.removeEventListener(type, window.__kdrDoor, true);
  window.__kdrDoor = event => {
    if (!(Date.now() < window.__kdrBlockRace) || !event.target.closest?.(RACE_DOORS)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    notice();
  };
  for (const type of DOOR_EVENTS) window.addEventListener(type, window.__kdrDoor, true);

  window.__kdrApi = {
    race: block => {
      window.__kdrBlockRace = block ? Date.now() + 3000 : 0;
      return { racing: racing(), hint: raceHint() };
    },
    racing,
    // Everything that costs nothing or improves the loadout. Runs only between sieges.
    lesson,
    // Hoard things obtained (or ranked up) since the Hoard was last looked at.
    unseen: () => Object.entries(model().state.hoard ?? {}).filter(([id, rank]) => (model().state.hoardShown ?? {})[id] !== rank).map(([id]) => id),
    prepare() {
      noticeFinds();
      const log = [];
      // The game's own "reduced motion" setting follows config.json.
      const still = config.reducedMotion !== false;
      if (!!model().state.settings.reducedMotion !== still && model().setSetting('reducedMotion', still).ok !== false) log.push(t(`遊戲特效：${still ? '降低動態效果' : '一般動態效果'}`, `Game effects: ${still ? 'reduced motion' : 'normal motion'}`));
      notes(log); claim(log); gems(log); extras(log); equipBest(log); loadouts(log); buyMarket(log); equipBest(log); sellJunk(log);
      return log;
    },
    spend(forgeFund, gambleFund, extra, floor) {
      const log = [];
      let forged = forge(log, forgeFund, extra, floor);
      // With every place forged to its limit, the Forge's gold goes to the Smith.
      const capped = model().canUpgrade() && !forgeOptions().length;
      let gambled = gamble(log, gambleFund + (capped ? forgeFund - forged + extra : 0));
      if (capped) forged += Math.min(forgeFund - forged, Math.max(0, gambled - gambleFund));
      gambled = Math.min(gambled, gambleFund);
      legendary(log); equipBest(log);
      return { log, forged, gambled };
    },
    kingdomNext,
    claim() { const log = []; claim(log); return log; },
    buyKingdom: id => model().buyKingdom(id),
    stages: () => ({ home: model().homeStep(), start: model().getLevels().start }),
    setStage: step => model().setStart(step),
    status: () => {
      const m = model(), p = window.__kdr.power(m.getBuild()), sim = window.__kdr.view?.sim;
      return {
        gold: m.state.gold, damage: Math.round(p.offense), toughness: Math.round(p.survival),
        items: m.state.inventory.length, save: String(m.state.royal?.seed ?? ''), rating: Math.round(measure().offense * measure().survival), canForge: m.canUpgrade(), fresh: !m.state.runs.length && !m.state.inventory.length, canGamble: m.canGamble(),
        dragon: m.dragonStatus() === 'ready' && m.dragonCalls(), battle: sim?.state === 'running' && !!document.querySelector('.hud-pause')?.offsetParent,
        time: sim?.time ?? 0, hp: sim?.hp ?? 0, stat, sims: sims.queue.length,
      };
    },
  };
  // Nothing that changes the game or the save runs during a race.
  for (const name of ['prepare', 'spend', 'claim', 'kingdomNext', 'buyKingdom', 'setStage']) {
    const run = window.__kdrApi[name];
    window.__kdrApi[name] = (...args) => { if (racing()) throw new Error('race'); return run(...args); };
  }
  return true;
})
