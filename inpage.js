// Runs inside the game page. __kdr (view, model, bot functions) comes from hook.mjs.
(config => {
  window.__kdrConfig = config; // the window changes settings here while the bot runs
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
  // Big numbers the way the game writes them: three figures and a unit, scientific from 1e36.
  const short = n => {
    if (!Number.isFinite(n) || Math.abs(n) < 1000) return `${Math.floor(n)}`;
    if (Math.abs(n) >= 1e36) return n.toExponential(2);
    const [digits, power] = n.toExponential(2).split('e');
    return `${(digits * 10 ** (power % 3)).toFixed(2 - power % 3)}${['K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc', 'No', 'Dc'][Math.floor(power / 3) - 1]}`;
  };
  const driving = () => config.autoAim && !window.__kdrPaused;
  // King of Kings: the bot reads and touches nothing, unless raceAim opts in to aiming and throwing.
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
  // Its own switch: a race forces stop mode, so __kdrPaused cannot tell. It lapses when the bot stops
  // polling, so a quit or dead bot lets go.
  const raceAiming = () => config.raceAim === true && isRace() && Date.now() < window.__kdrRaceAimUntil;
  // The game's own auto-aim setting is the player's switch: the bot aims only while it is on, and then with
  // the older, faster aim in place of the game's own step.
  const taking = () => (driving() || raceAiming()) && !!window.__kdr?.view?.auto?.on;
  const lockAim = sim => {
    if (sim.kdrLocked) return;
    const setAim = sim.setAim.bind(sim);
    sim.setAim = (x, y) => { if (window.__kdrActing || !taking()) setAim(x, y); };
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
      if (isRace() && !raceAiming()) return loop.kdrStep(dt);
      const sim = bot.view.sim;
      if (sim !== last) { last = sim; nextAct = 0; }
      lockAim(sim);
      const auto = bot.view.auto;
      if (auto) {
        auto.kdrStep ??= auto.step;
        auto.step = taking() ? () => {} : auto.kdrStep;
      }
      if (taking() && sim.state === 'running' && sim.time >= nextAct) { nextAct = sim.time + 0.1; act(bot, sim); }
      else if (driving() && !isRace() && !taking()) stat.target = t('手動（遊戲的自動瞄準未開）', 'manual (the game\'s auto-aim is off)');
      return loop.kdrStep(dt);
    };
    loop.speed = () => config.gameSpeed > 1 && !window.__kdrPaused && !isRace() ? config.gameSpeed : loop.kdrSpeed();
    if (loop.running) loop.frame = loop.request(loop.tick);
    loop.kdrDriver = stat;
  };

  window.__kdrTimer = setInterval(() => {
    const bot = window.__kdr;
    if (!bot) return;
    // In a race only the loop is ever taken, and only for raceAim: no resume or ceremony click.
    if (isRace()) {
      if (config.raceCards === true && Date.now() < window.__kdrRaceAimUntil) autoPick();
      const loop = bot.view?.loop;
      if (!raceAiming()) return release(loop);
      if (loop && loop.kdrDriver !== stat) attachLoop(bot, loop);
      return;
    }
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

  // Choices go by the game's own power rating. Drop what earlier versions kept for simulated sieges.
  clearTimeout(window.__kdrSimTimer);
  for (const key of ['', '-2', '-3', '-4', '-5', '-6'].map(n => `kdrbot-verdicts${n}`).concat('kdrbot-crushed', 'kdrbot-picked')) localStorage.removeItem(key);

  const hoardId = item => item.legendaryId ?? item.setPieceId ?? item.templateId;
  const schoolOf = item => (item ? model()._schoolOf?.(item) ?? item.school?.id ?? null : null);
  const itemIn = id => (id ? model().getItem(id) : null);
  const schoolCounts = equipment => {
    const counts = {};
    for (const school of Object.values(equipment).map(id => schoolOf(itemIn(id)))) if (school) counts[school] = (counts[school] ?? 0) + 1;
    return counts;
  };

  // The game's equipment sets. The one in use lives in state.equipment; its saved copy may be old.
  const buildIndex = () => model().state.build ?? 0;
  const builds = () => {
    const state = model().state, active = buildIndex();
    return state.builds?.length ? state.builds.map((build, i) => (i === active ? state.equipment : build.equipment)) : [state.equipment];
  };
  // What the player allows each place of each set, chosen in the window: whether it may change at all,
  // and the one school it must hold. A place left alone allows everything.
  const rule = slot => window.__kdrGear?.[buildIndex()]?.[slot] ?? { on: true, school: '' };
  // Does the work for every set in turn, the one in use last, and leaves that one in use.
  const everyBuild = (log, work) => {
    const m = model(), home = buildIndex(), count = builds().length;
    if (count < 2) return work(log);
    for (let i = 0; i < count; i++) {
      if (i === home) continue;
      const answer = m.switchBuild(i);
      if (!answer.ok) { log.push(t(`切換到裝備組 ${i + 1} 失敗：${answer.message}`, `Could not switch to set ${i + 1}: ${answer.message}`)); continue; }
      const lines = [];
      try { work(lines); } finally {
        const back = m.switchBuild(home);
        log.push(...lines.map(line => t(`裝備組 ${i + 1}：${line}`, `Set ${i + 1}: ${line}`)));
        if (!back.ok) log.push(t(`切回裝備組 ${home + 1} 失敗：${back.message}`, `Could not switch back to set ${home + 1}: ${back.message}`));
      }
      if (buildIndex() !== home) return;
    }
    work(log);
  };
  const allowed = (slot, item) => rule(slot).on && (!rule(slot).school || schoolOf(item) === rule(slot).school);
  // A place limited to a school takes the best of it in the bag, even at a lower rating.
  const obey = log => {
    const m = model();
    for (const slot of Object.keys(m.state.equipment)) {
      const { on, school } = rule(slot), worn = itemIn(m.state.equipment[slot]);
      if (!on || !school || schoolOf(worn) === school) continue;
      let best = null;
      for (const item of m.state.inventory) {
        if (Object.values(m.state.equipment).includes(item.id) || !slotsFor(item).includes(slot) || schoolOf(m.getItem(item.id)) !== school) continue;
        const value = scoreWith({ ...m.state.equipment, [slot]: item.id });
        if (!best || value > best.value) best = { item, value };
      }
      if (best && m.equip(best.item.id, slot).ok) log.push(t(`換裝 ${slot}：${best.item.name}（限定 ${school}）`, `Equip ${slot}: ${best.item.name} (${school} only)`));
    }
  };
  const equipBest = log => {
    const m = model();
    obey(log);
    for (let pass = 0; pass < 20; pass++) {
      let best = null, bestScore = score() + 0.002;
      for (const item of m.state.inventory) {
        const equipment = m.state.equipment;
        if (Object.values(equipment).includes(item.id)) continue;
        for (const slot of slotsFor(item)) {
          if (!allowed(slot, m.getItem(item.id))) continue;
          const value = scoreWith({ ...equipment, [slot]: item.id });
          if (value > bestScore) { best = { item, slot }; bestScore = value; }
        }
      }
      if (!best) return;
      const gain = bestScore - score();
      if (!m.equip(best.item.id, best.slot).ok) return;
      log.push(t(`換裝 ${best.slot}：${best.item.name}（綜合戰力 +${(gain * 100).toFixed(1)}%）`, `Equip ${best.slot}: ${best.item.name} (power +${(gain * 100).toFixed(1)}%)`));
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
        if (!allowed(slot, item)) continue;
        const next = { ...equipment, [slot]: item.id };
        const value = scoreWith(next);
        if (!best || value > best.value) best = { next, value };
      }
    }
    return best;
  };
  // The places a loadout does not need for itself get the best thing for them, once each.
  const refit = (equipment, fixed, owned) => {
    const next = { ...equipment };
    for (const slot of Object.keys(next)) {
      if (fixed.has(slot)) continue;
      let value = scoreWith(next);
      for (const item of owned) {
        if (Object.values(next).includes(item.id) || !slotsFor(item).includes(slot) || !allowed(slot, item)) continue;
        const trial = { ...next, [slot]: item.id }, rated = scoreWith(trial);
        if (rated > value) { next[slot] = item.id; value = rated; }
      }
    }
    return next;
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
        if (!equipment) continue;
        const fixed = new Set(Object.keys(equipment).filter(slot => schoolOf(itemIn(equipment[slot])) === school));
        list.push({ name: () => t(`${school} ${need} 件`, `${school} ${need}-piece`), equipment: refit(equipment, fixed, owned) });
      }
    }
    for (const set of m.getSetSummary()) {
      if (set.equipped === set.total || set.pieces.some(piece => piece.status === 'missing')) continue;
      let equipment = { ...worn };
      const used = new Set();
      for (const piece of set.pieces) {
        const item = owned.find(x => hoardId(x) === piece.id);
        if (!item) { equipment = null; break; }
        const open = slotsFor(item).filter(slot => !used.has(slot) && (equipment[slot] === item.id || allowed(slot, item)));
        const slot = open.find(x => equipment[x] === item.id) ?? open
          .map(x => ({ x, value: scoreWith({ ...equipment, [x]: item.id }) })).sort((a, b) => b.value - a.value)[0]?.x;
        if (!slot) { equipment = null; break; }
        for (const other of Object.keys(equipment)) if (other !== slot && equipment[other] === item.id) equipment[other] = worn[slot];
        used.add(slot);
        equipment[slot] = item.id;
      }
      if (equipment) list.push({ name: set.name, equipment: refit(equipment, used, owned) });
    }
    // The way out of a worn set: one swap loses its whole bonus, so every piece is replaced at once.
    for (const set of m.getSetSummary()) {
      if (set.equipped !== set.total) continue;
      const inSet = item => !!item && set.pieces.some(piece => piece.id === hoardId(item));
      const rest = owned.filter(item => !inSet(item));
      const count = equipment => Object.values(equipment).filter(id => inSet(itemIn(id))).length;
      let equipment = worn;
      while (equipment && count(equipment)) {
        const now = equipment;
        equipment = bestSwap(now, rest.filter(item => slotsFor(item).some(slot => inSet(itemIn(now[slot])))))?.next;
        if (equipment && count(equipment) >= count(now)) equipment = null;
      }
      if (equipment) list.push({ name: () => t(`不穿 ${set.name}`, `without ${set.name}`), equipment: refit(equipment, new Set(), rest) });
    }
    return list;
  };
  const loadouts = log => {
    const m = model(), worn = { ...m.state.equipment };
    let best = null, bestScore = score() + 0.002;
    for (const option of candidates()) {
      if (Object.entries(option.equipment).some(([slot, id]) => id !== worn[slot] && !allowed(slot, itemIn(id)))) continue;
      const value = scoreWith(option.equipment);
      if (value > bestScore) { best = option; bestScore = value; }
    }
    if (!best) return;
    const gain = bestScore - score();
    for (const [slot, id] of Object.entries(best.equipment)) {
      if (!id || id === m.state.equipment[slot] || m.equip(id, slot).ok) continue;
      for (const [back, old] of Object.entries(worn)) if (old && m.state.equipment[back] !== old) m.equip(old, back);
      log.push(t(`整組換裝 ${say(best.name)} 失敗，換回原裝備`, `Loadout ${say(best.name)} failed; old gear put back`));
      return;
    }
    log.push(t(`整組換裝：${say(best.name)}（綜合戰力 +${(gain * 100).toFixed(1)}%）`, `Loadout: ${say(best.name)} (power +${(gain * 100).toFixed(1)}%)`));
  };

  const claim = log => {
    for (const name of ['collectLeftSieges', 'claimTreasury', 'collectPiles']) {
      const before = model().state.gold;
      try { model()[name](); } catch (error) { log.push(t(`領獎 ${name} 失敗：${error.message}`, `Claim ${name} failed: ${error.message}`)); }
      if (model().state.gold > before) log.push(t(`領獎 ${name} +${short(model().state.gold - before)} 金`, `Claim ${name} +${short(model().state.gold - before)} gold`));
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
          if (!allowed(slot, item)) continue;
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
      if (m.buyMarketItem(stall.stall).ok) log.push(t(`市場買入 ${item.name}，${short(stall.price)} 金（傷害 +${((Math.exp(damage) - 1) * 100).toFixed(1)}%）`, `Market bought ${item.name}, ${short(stall.price)} gold (damage +${((Math.exp(damage) - 1) * 100).toFixed(1)}%)`));
    }
  };

  // The score with a normal gem (or nothing) put in one hole, leaving the save as it was.
  const withGem = (state, socket, gem) => {
    const trial = Array.isArray(state.throne) ? [...state.throne] : [];
    trial[socket] = gem && typeof trial.find(Boolean) === 'string' ? gem.id : gem;
    return trial;
  };

  // Gold holes take a legendary gem or a normal one, whichever the rating puts highest.
  const legendGems = log => {
    const m = model();
    for (let socket = 0; socket < (m.getThrone().gold ?? 0); socket++) {
      const state = m.state, throne = state.throne, legends = state.royal.legendGems;
      const set = m.getThrone().legend ?? [];
      const rated = option => {
        state.royal.legendGems = Array.from({ length: m.getThrone().gold }, (_, i) => (i === socket ? option.id : set[i]) ?? null);
        state.throne = withGem(state, socket, option.gem);
        try { return score(); } finally { state.royal.legendGems = legends; state.throne = throne; }
      };
      try {
        const own = Array.isArray(throne) ? throne[socket] : null;
        const kept = typeof own === 'string' ? state.gems.find(g => g.id === own) : own;
        const normal = [kept, ...state.gems].filter(Boolean).map(gem => ({ id: null, gem }));
        const held = m.getEconomy().catalog.filter(c => c.kind === 'gem' && c.found && (c.id === set[socket] || !set.includes(c.id)))
          .map(c => ({ id: c.id, gem: null }));
        const current = set[socket] ? { id: set[socket], gem: null } : kept ? { id: null, gem: kept } : null;
        let chosen = null, best = current ? rated(current) + 0.002 : -Infinity;
        for (const option of [...held, ...normal]) {
          const value = rated(option);
          if (value > best) { chosen = option; best = value; }
        }
        // Normal gems among themselves are left to the loop below.
        if (!chosen || (!chosen.id && !set[socket])) continue;
        if (chosen.id) {
          if (m.setLegendGem(socket, chosen.id).ok) log.push(t(`王座金孔鑲入傳奇寶石 ${chosen.id}`, `Legendary gem ${chosen.id} set in a gold socket`));
        } else if (m.takeLegendGem(socket).ok) log.push(t(`王座金孔取下傳奇寶石 ${set[socket]}，一般寶石戰力較高`, `Legendary gem ${set[socket]} taken out: a normal gem rates higher`));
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
    // The game itself would sell what another set wears, so every set's things are left out.
    // Every saved copy counts too, the old one of the set in use included, so a failed switch costs nothing.
    const worn = new Set([m.state.equipment, ...(m.state.builds ?? []).map(build => build.equipment)].flatMap(equipment => Object.values(equipment)));
    const bySlot = {};
    for (const item of m.state.inventory) {
      if (worn.has(item.id)) continue;
      const value = Math.max(...slotsFor(item).map(slot => scoreWith({ ...m.state.equipment, [slot]: item.id })));
      (bySlot[item.slot] ??= []).push({ item, value });
    }
    // Things of a school some place of any set is limited to are kept for it.
    const wanted = item => builds().some((_, i) => slotsFor(item).some(slot => {
      const only = window.__kdrGear?.[i]?.[slot];
      return only && only.on && only.school && only.school === schoolOf(item);
    }));
    const junk = Object.values(bySlot).flatMap(list => list.sort((a, b) => b.value - a.value).slice(config.keepPerSlot))
      .map(x => x.item).filter(item => config.sellRarities.includes(item.rarity) && !m.isLocked(item.id) && !wanted(m.getItem(item.id))).map(item => item.id);
    if (!junk.length) return;
    const before = m.state.gold, result = m.sellItems(junk);
    log.push(result.ok ? t(`賣掉 ${junk.length} 件用不到的裝備，+${short(m.state.gold - before)} 金`, `Sold ${junk.length} unused items, +${short(m.state.gold - before)} gold`) : t(`販賣失敗：${result.message}`, `Sale failed: ${result.message}`));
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
      log.push(t(`鍛造 ${m.getItem(next.id).name}（每金幣戰力最高的部位），${short(next.cost)} 金`, `Forged ${m.getItem(next.id).name} (most power per gold), ${short(next.cost)} gold`));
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
      const best = Object.keys(worn).filter(slot => rule(slot).on).map(slot => ({ slot, price: m.getGamblePrice(slot) }))
        .filter(x => x.price > 0 && x.price <= budget - spent && x.price <= m.state.gold)
        .sort((a, b) => weakness(b.slot) / b.price - weakness(a.slot) / a.price)[0];
      if (!best) break;
      const { slot, price } = best;
      const result = m.gamble(slot);
      if (!result.ok) { log.push(t(`賭裝失敗：${result.message}`, `Gamble failed: ${result.message}`)); break; }
      spent += price;
      log.push(t(`賭裝 ${slot}，${short(price)} 金`, `Gambled ${slot}, ${short(price)} gold`));
      equipBest(log);
    }
    return spent;
  };

  // The Hoard (shards): new legendaries are forged, owned ones are ranked up by buying copies.
  // A rank-up the power rating can see is weighed by rating gained per shard. A spare piece is only
  // ranked up when the shards in hand lift it above what the king uses now.
  // {k, gain} for buying k copies; null if that would not pay off;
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
      // A spare piece: rate wearing it at the next rank, if the shards for that are in hand.
      if (c.need * c.shards > shards) return null;
      const now = score();
      state.royal.copies = copies;
      let best = 0.002;
      for (const item of items) for (const slot of slotsFor(item).filter(slot => allowed(slot, m.getItem(item.id)))) best = Math.max(best, scoreWith({ ...worn, [slot]: item.id }) - now);
      return best > 0.002 ? { k: c.need, gain: best } : null;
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
        if (m.sellSpareGems().ok) log.push(t(`賣掉用不到的寶石 +${short(m.state.gold - before)} 金`, `Sold spare gems +${short(m.state.gold - before)} gold`));
      },
      [t('教學穿裝', 'Tutorial equip')]() {
        const step = window.__kdrUi?.coach();
        if (step?.id !== 'wear') return;
        const item = m.getItem(step.item), slot = item && slotsFor(item).find(id => !m.state.equipment[id] && allowed(id, item));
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
    might: ['傷害直接提高', 'more damage outright'], haste: ['出手更快，清怪更多', 'throws faster, clears more'], burst: ['爆炸帶走成群敵人', 'blasts take out packs'], bones: ['飛行骷髏貫穿整排敵人', 'flying skulls pierce whole rows'],
    headsman: ['殺菁英順便清掉周圍', 'elite kills clear those around'], thirst: ['擊殺越多回血越多', 'more kills, more healing'], reach: ['一次打到更多敵人', 'hits more enemies at once'], crits: ['提高平均傷害', 'raises average damage'],
    hex: ['殘血敵人直接死亡', 'finishes off wounded enemies'], vigor: ['生命上限增加，撐更久', 'more max HP, lasts longer'], bulwark: ['受傷減少，撐更久', 'less damage taken, lasts longer'], renewal: ['持續回血', 'steady healing'],
    tribute: ['每次擊殺骷髏更多', 'more skulls per kill'], sack: ['多一個自動攻擊', 'one more automatic attack'], rage: ['要殘血才有高傷害', 'high damage only when wounded'], glass: ['傷害高但生命減半', 'big damage but half HP'],
  };
  // Worth of each card at rank 1, 2 and 3, worked out from what the card does. The aim of King of Kings is the
  // most skulls: Tribute adds 15% to every skull per rank, so it comes first. Then what kills faster or kills more
  // per hit (Haste, Might, Headsman, Hex, Burst, Bone Storm, Crits); defence only keeps the king alive a little
  // longer, so it follows. Glass Crown halves the health and ranks last. The first rank counts most.
  const WEIGHTS = {
    tribute: [10, 9.5, 9], haste: [7.5, 7, 6.5], might: [7, 6.5, 6], headsman: [7, 6.5, 6], hex: [7, 6.5, 6],
    burst: [7, 6.5, 6], bones: [7, 6.5, 6], crits: [6.5, 6, 5.5], bulwark: [6.5, 6, 5.5], renewal: [6, 5.5, 5],
    vigor: [6, 5.5, 5], thirst: [6, 5.5, 5], sack: [5, 5, 5.5], rage: [4.5, 4, 3.5], reach: [4.5, 4, 3.5],
    glass: [2.5, 2, 1.5],
  };
  const bestCard = offer => offer.cards.map((card, i) => ({ i, card, value: WEIGHTS[card.id]?.[card.rank - 1] ?? 0 }))
    .filter(x => !offer.taken.includes(x.i)).sort((x, y) => y.value - x.value)[0] ?? null;
  const raceHint = () => {
    const view = raceView(), offer = view?.attempt?.gifts?.offer;
    const best = offer && bestCard(offer);
    if (!best) return null;
    const [zh, en] = GIFTS[best.card.id] ?? ['沒有資料的新卡', 'new card, nothing known'], why = t(zh, en);
    const name = document.querySelector(`.gc-card[data-pick="${best.i}"] .gc-name`)?.textContent || best.card.id;
    const health = Math.round(view.sim.hp / view.sim.build.hp * 100);
    return {
      key: `${offer.index}:${offer.cards.map(c => c.id)}:${offer.taken}`,
      text: t(`建議第 ${best.i + 1} 張「${name}」（第 ${best.card.rank} 級，血量 ${health}%）：${why}`, `Take card ${best.i + 1} "${name}" (rank ${best.card.rank}, HP ${health}%): ${why}`),
    };
  };
  // With raceCards on, the bot takes the card itself, once per offer, by pressing the card as a player would.
  const autoPick = () => {
    const offer = raceView()?.attempt?.gifts?.offer, best = offer && bestCard(offer);
    if (!best || !document.querySelector('.gc.is-choosing')) return;
    // A press the game did not take is tried again after a moment, up to three times for one offer.
    const key = `${offer.index}:${offer.taken}`, done = window.__kdrPicked?.key === key ? window.__kdrPicked : null;
    if (done && (done.n >= 3 || Date.now() - done.at < 1500)) return;
    const button = document.querySelector(`.gc-card[data-pick="${best.i}"]`);
    if (!button?.offsetParent || button.disabled) return;
    window.__kdrPicked = { key, at: Date.now(), n: (done?.n ?? 0) + 1 };
    button.click();
    window.__kdrPickNote = t(`自動選第 ${best.i + 1} 張（${best.card.id}，第 ${best.card.rank} 級）`, `Took card ${best.i + 1} (${best.card.id}, rank ${best.card.rank})`);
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
      window.__kdrRaceAimUntil = Date.now() + 3000;
      window.__kdrBlockRace = block ? Date.now() + 3000 : 0;
      // The set asked for in the window is put on as soon as no siege is running.
      const want = window.__kdrWant;
      if (window.__kdr?.model && Number.isInteger(want) && !racing() && !document.querySelector('.hud-pause')?.offsetParent
        && want < builds().length && want !== buildIndex()) model().switchBuild(want);
      const gear = window.__kdr?.model && { active: buildIndex(), builds: builds().map(equipment => Object.fromEntries(Object.entries(equipment).map(([slot, id]) => {
        const item = itemIn(id);
        return [slot, item ? { name: item.name, school: schoolOf(item) } : null];
      }))) };
      const picked = window.__kdrPickNote ?? null;
      window.__kdrPickNote = null;
      return { racing: racing(), hint: raceHint(), picked, gear };
    },
    racing,
    // Everything that costs nothing or improves the loadout. Runs only between sieges.
    lesson,
    // Hoard things obtained (or ranked up) since the Hoard was last looked at.
    unseen: () => Object.entries(model().state.hoard ?? {}).filter(([id, rank]) => (model().state.hoardShown ?? {})[id] !== rank).map(([id]) => id),
    prepare() {
      const log = [];
      // The game's own "reduced motion" setting follows config.json.
      const still = config.reducedMotion !== false;
      if (!!model().state.settings.reducedMotion !== still && model().setSetting('reducedMotion', still).ok !== false) log.push(t(`遊戲特效：${still ? '降低動態效果' : '一般動態效果'}`, `Game effects: ${still ? 'reduced motion' : 'normal motion'}`));
      claim(log); extras(log);
      everyBuild(log, lines => { gems(lines); equipBest(lines); loadouts(lines); buyMarket(lines); equipBest(lines); });
      sellJunk(log);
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
        time: sim?.time ?? 0, hp: sim?.hp ?? 0, stat,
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
