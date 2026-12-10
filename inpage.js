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
      stat.target = urgent ? `優先怪：${urgent.definition.name}` : '自動瞄準';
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

  const equipBest = log => {
    const m = model();
    for (let pass = 0; pass < 20; pass++) {
      let best = null, bestScore = score() + 0.002;
      for (const item of m.state.inventory) {
        const equipment = m.state.equipment;
        if (Object.values(equipment).includes(item.id)) continue;
        for (const slot of slotsFor(item)) {
          const value = scoreWith({ ...equipment, [slot]: item.id });
          if (value > bestScore) { best = { item, slot }; bestScore = value; }
        }
      }
      if (!best) return;
      const gain = bestScore - score();
      if (!m.equip(best.item.id, best.slot).ok) return;
      log.push(`換裝 ${best.slot}：${best.item.name}（綜合戰力 +${(gain * 100).toFixed(1)}%）`);
    }
  };

  const claim = log => {
    for (const name of ['collectLeftSieges', 'claimTreasury', 'collectPiles']) {
      const before = model().state.gold;
      try { model()[name](); } catch (error) { log.push(`領獎 ${name} 失敗：${error.message}`); }
      if (model().state.gold > before) log.push(`領獎 ${name} +${model().state.gold - before} 金`);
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
      if (m.buyMarketItem(stall.stall).ok) log.push(`市場買入 ${item.name}，${stall.price} 金（傷害 +${((Math.exp(damage) - 1) * 100).toFixed(1)}%）`);
    }
  };

  // The score with a normal gem (or nothing) put in one hole, leaving the save as it was.
  const withGem = (state, socket, gem) => {
    const trial = Array.isArray(state.throne) ? [...state.throne] : [];
    trial[socket] = gem && typeof trial.find(Boolean) === 'string' ? gem.id : gem;
    return trial;
  };

  // Gold holes take a legendary gem or a normal one. Every round the two are weighed again, so a better
  // find replaces what is there. A legendary whose effect the power rating cannot see counts above a
  // normal gem and below any legendary it can see.
  const legendGems = log => {
    const m = model();
    for (let socket = 0; socket < (m.getThrone().gold ?? 0); socket++) {
      const state = m.state, throne = state.throne, legends = state.royal.legendGems;
      const set = m.getThrone().legend ?? [];
      const rate = (legend, gem) => {
        const trial = Array.from({ length: m.getThrone().gold }, (_, i) => (i === socket ? legend : set[i]) ?? null);
        state.royal.legendGems = trial;
        state.throne = withGem(state, socket, gem);
        try { return score(); } finally { state.royal.legendGems = legends; state.throne = throne; }
      };
      let options;
      try {
        const empty = rate(null, null);
        const own = Array.isArray(throne) ? throne[socket] : null;
        const kept = typeof own === 'string' ? state.gems.find(g => g.id === own) : own;
        const normal = [kept, ...state.gems].filter(Boolean).reduce((best, gem) => Math.max(best, rate(null, gem)), empty);
        options = [{ id: null, tier: 1, value: normal }];
        for (const entry of m.getEconomy().catalog.filter(c => c.kind === 'gem' && c.found && (c.id === set[socket] || !set.includes(c.id)))) {
          const value = rate(entry.id, null);
          if (value <= empty + 1e-9) options.push({ id: entry.id, tier: 2, value: entry.factor ?? 1 });
          else options.push({ id: entry.id, tier: value > normal ? 3 : 0, value });
        }
      } catch { continue; /* a gem the game cannot rate: leave the hole alone */ }
      const now = options.find(o => o.id === (set[socket] ?? null));
      const best = options.reduce((a, b) => (b.tier - a.tier || b.value - a.value) > 0 ? b : a);
      // Only a real gain moves a gem, or two near equals would swap every round.
      if (now && (best.tier < now.tier || (best.tier === now.tier && best.value <= now.value + 0.002))) continue;
      if (best.id) {
        if (m.setLegendGem(socket, best.id).ok) log.push(`王座金孔鑲入傳奇寶石 ${best.id}`);
      } else if (set[socket] && m.takeLegendGem(socket).ok) log.push(`王座金孔取下傳奇寶石 ${set[socket]}，一般寶石較強`);
    }
  };

  const gems = log => {
    const m = model();
    const combined = m.combineAllGems();
    if (combined.ok && combined.combined) log.push(`合成寶石 x${combined.combined}`);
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
      if (best && m.setThroneGem(best.id, socket).ok) log.push(`鑲寶石 ${best.type} ${best.tier} 階到王座第 ${socket + 1} 孔`);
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
    const junk = Object.values(bySlot).flatMap(list => list.sort((a, b) => b.value - a.value).slice(config.keepPerSlot))
      .map(x => x.item).filter(item => config.sellRarities.includes(item.rarity) && !m.isLocked(item.id)).map(item => item.id);
    if (!junk.length) return;
    const before = m.state.gold, result = m.sellItems(junk);
    log.push(result.ok ? `賣掉 ${junk.length} 件用不到的裝備，+${m.state.gold - before} 金` : `販賣失敗：${result.message}`);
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
  // worth more than `floor`, the value of the Kingdom level put off for them, and is used first.
  // Returns the gold taken from the forging fund.
  const forge = (log, budget, extra = 0, floor = 0) => {
    const m = model();
    let fund = budget, spare = extra;
    for (let i = 0; i < 50; i++) {
      const next = forgeOptions()[0];
      if (!next) break;
      const usable = next.rate > floor ? spare : 0;
      if (next.cost > Math.min(fund + usable, m.state.gold) || !m.upgradeItem(next.id).ok) break;
      const taken = Math.min(usable, next.cost);
      spare -= taken;
      fund -= next.cost - taken;
      log.push(`鍛造 ${m.getItem(next.id).name}（每金幣戰力最高的部位），${next.cost} 金`);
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
      if (!result.ok) { log.push(`賭裝失敗：${result.message}`); break; }
      spent += price;
      log.push(`賭裝 ${slot}，${price} 金`);
      equipBest(log);
    }
    return spent;
  };

  // The Hoard (shards): new legendaries are forged, owned ones are ranked up by buying copies.
  // A rank-up the power rating can see is weighed by rating gained per shard. A spare piece is only
  // ranked up when the shards in hand lift it above what the king uses now.
  const hoardId = item => item.legendaryId ?? item.setPieceId ?? item.templateId;
  // {k, gain} for buying k copies; null if that would not pay off; undefined if the rating cannot see it.
  const rankValue = (c, shards) => {
    const m = model(), state = m.state, kept = state.royal.copies, worn = state.equipment;
    const trials = [];
    if (c.kind === 'gem') {
      if ((m.getThrone().legend ?? []).includes(c.id)) trials.push(worn);
    } else for (const item of state.inventory.filter(i => hoardId(i) === c.id)) {
      if (Object.values(worn).includes(item.id)) trials.push(worn);
      else for (const slot of slotsFor(item)) trials.push({ ...worn, [slot]: item.id });
    }
    if (!trials.length) return;
    const inUse = trials.includes(worn), best = () => Math.max(...trials.map(scoreWith));
    try {
      const now = score(), before = best();
      let k = c.need, seen = false;
      for (let rank = 0; rank < 5; rank++) {
        if (!inUse && k * c.shards > shards) break;
        state.royal.copies = { ...kept, [c.id]: (kept?.[c.id] ?? 0) + k };
        const after = best(), floor = Math.max(before, now);
        if (after > before + 1e-9) seen = true;
        if (after > floor + (inUse ? 1e-9 : 0.002)) return { k, gain: after - floor };
        if (inUse) break;
        const further = m.getEconomy().catalog.find(x => x.id === c.id).need;
        if (!(further > 0)) break;
        k += further;
      }
      return seen || (!inUse && k * c.shards > shards) ? null : undefined;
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
      if (!result.ok) { log.push(`珍藏殿失敗：${result.message}`); return; }
      log.push(next.rankUp ? `珍藏殿升階 ${next.c.id}（複製一份，${next.c.shards} 碎片）` : `珍藏殿鍛造 ${next.c.id}，${next.c.shards} 碎片`);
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
      寶石販賣() {
        if (!m.canSell() || !(m.getSpareGemsValue() > 0)) return;
        const before = m.state.gold;
        if (m.sellSpareGems().ok) log.push(`賣掉用不到的寶石 +${m.state.gold - before} 金`);
      },
      教學穿裝() {
        const step = window.__kdrUi?.coach();
        if (step?.id !== 'wear') return;
        const item = m.getItem(step.item), slot = item && slotsFor(item).find(id => !m.state.equipment[id]);
        if (slot && m.equip(item.id, slot).ok) log.push(`新手教學：穿上 ${item.name}`);
      },
      名人堂碎片() {
        const result = m.gloryPile() > 0 && m.collectGlory();
        if (result?.ok) log.push(`收取名人堂碎片 +${result.shards}`);
      },
      周目禮物() { if (m.getEconomy().circleGift?.shards > 0 && m.openCircleGift().ok) log.push('打開周目禮物'); },
      外觀() {
        // Only a newly unlocked one is put on, so a manual choice is left alone.
        const seen = JSON.parse(localStorage.getItem('kdrbot-looks') || '{}');
        const wearNew = (key, ids, apply, label) => {
          const fresh = Array.isArray(seen[key]) ? ids.filter(id => !seen[key].includes(id)) : [];
          if (fresh.length && apply(fresh.at(-1))?.ok) log.push(`換上新${label} ${fresh.at(-1)}`);
          seen[key] = ids;
        };
        wearNew('title', Object.keys(m.getFame().won), id => m.wearTitle(id), '稱號');
        wearNew('head', m.getKingHeads().filter(h => h.open && h.id !== 'friend').map(h => h.id), id => m.setKingHead(id), '造型');
        wearNew('throne', m.getThrones().map(t => t.id), id => m.seatThrone(id), '王座');
        localStorage.setItem('kdrbot-looks', JSON.stringify(seen));
      },
    };
    for (const [name, task] of Object.entries(tasks)) {
      try { task(); } catch (error) { log.push(`${name}失敗：${error.message}`); }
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
    might: [8, '傷害直接提高'], haste: [8, '出手更快，清怪更多'], burst: [8.5, '爆炸帶走成群敵人'], bones: [8.5, '飛行骷髏貫穿整排敵人'],
    headsman: [7.5, '殺菁英順便清掉周圍'], thirst: [7.5, '擊殺越多回血越多'], reach: [7, '一次打到更多敵人'], crits: [6.5, '提高平均傷害'],
    hex: [6.5, '殘血敵人直接死亡'], vigor: [5.5, '生命上限增加，撐更久'], bulwark: [5, '受傷減少，撐更久'], renewal: [5, '持續回血'],
    tribute: [5, '每次擊殺骷髏更多'], sack: [4, '多一個自動攻擊'], rage: [3.5, '要殘血才有高傷害'], glass: [3, '傷害高但生命減半'],
  };
  const SURVIVAL = ['thirst', 'vigor', 'bulwark', 'renewal'];
  const raceHint = () => {
    const view = raceView(), gifts = view?.attempt?.gifts, offer = gifts?.offer;
    if (!offer) return null;
    const health = view.sim.hp / view.sim.build.hp, low = health < 0.5;
    const best = offer.cards.map((card, i) => {
      let [value, why] = GIFTS[card.id] ?? [0, '沒有資料的新卡'];
      if (card.id === 'tribute' && offer.index < 4) value = 8; // early skull bonus counts for the whole run
      if (card.rank > 1) value += 0.5;
      if (low && SURVIVAL.includes(card.id)) { value += 4; why = `血量偏低，${why}`; }
      if (low && card.id === 'glass') value -= 3;
      const name = document.querySelector(`.gc-card[data-pick="${i}"] .gc-name`)?.textContent || card.id;
      return { i, value, why, name, rank: card.rank };
    }).filter(x => !offer.taken.includes(x.i)).sort((a, b) => b.value - a.value)[0];
    if (!best) return null;
    return {
      key: `${offer.index}:${offer.cards.map(c => c.id)}:${offer.taken}`,
      text: `建議第 ${best.i + 1} 張「${best.name}」（第 ${best.rank} 級，血量 ${Math.round(health * 100)}%）：${best.why}`,
    };
  };

  // While the bot is running or paused, the ways into a race are closed so the two cannot mix.
  // The block lapses by itself a few seconds after the bot stops renewing it, so a dead bot locks nothing.
  const RACE_DOORS = '[data-act=race], [data-act=race-go], [data-act=race-end-again]';
  const notice = () => {
    const box = document.getElementById('kdr-notice') ?? document.body.appendChild(Object.assign(document.createElement('div'), { id: 'kdr-notice' }));
    box.textContent = 'KDRBot 執行中：要打王中之王，請先按判斷視窗的「停止」';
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
      const log = [];
      claim(log); gems(log); extras(log); equipBest(log); buyMarket(log); equipBest(log); sellJunk(log);
      return log;
    },
    spend(forgeFund, gambleFund, extra, floor) {
      const log = [], forged = forge(log, forgeFund, extra, floor), gambled = gamble(log, gambleFund);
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
