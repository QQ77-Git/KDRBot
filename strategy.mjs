// Stage efficiency and retreat timing.

const mean = list => list.reduce((a, b) => a + b, 0) / list.length;

// Gold per minute per stage: sample each unlocked stage twice, then farm the best,
// and every `pushEvery` runs go to the furthest one to keep progressing.
// A sample taken while the king was much weaker no longer says what a stage pays.
export function chooseStage(history, home, pushEvery, rating) {
  if (home <= 0) return { step: 0, why: '只有一關' };
  if (history.length && history.length % pushEvery === 0) return { step: home, why: '定期推最高關' };
  const rates = [];
  for (let step = home; step >= 0; step--) {
    const all = history.filter(r => r.step === step);
    if (all.length < 2) return { step, why: '取樣中，還不知道效率' };
    const recent = all.slice(-5).filter(r => rating <= r.rating * 1.25);
    if (!recent.length) return { step, why: '戰力提升超過 25%，重新取樣' };
    rates.push({ step, rate: mean(recent.map(r => r.goldPerMinute)) });
  }
  const best = rates.sort((a, b) => b.rate - a.rate)[0];
  return { step: best.step, why: `效率最高，${best.rate.toFixed(0)} 金/分` };
}

// samples: [{ minutes, gold }] for the current siege. Rate is measured over the last 3 minutes.
export function shouldRetreat(samples, config) {
  const now = samples.at(-1);
  if (!now) return null;
  if (now.minutes >= config.maxSiegeMinutes) return '達時間上限';
  if (now.minutes < config.minSiegeMinutes) return null;
  const rate = i => {
    const then = samples.findLast(s => s.minutes <= samples[i].minutes - 3);
    return then ? (samples[i].gold - then.gold) / (samples[i].minutes - then.minutes) : 0;
  };
  const peak = Math.max(...samples.map((_, i) => rate(i)));
  return rate(samples.length - 1) < peak * config.retreatRateRatio ? '金幣速率掉太多' : null;
}
