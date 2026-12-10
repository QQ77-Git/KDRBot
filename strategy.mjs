// Stage efficiency and retreat timing.
import { t } from './i18n.mjs';

const mean = list => list.reduce((a, b) => a + b, 0) / list.length;

// Gold per minute per stage: sample each unlocked stage twice, then farm the best,
// and every `pushEvery` runs go to the furthest one to keep progressing.
// A sample taken while the king was much weaker no longer says what a stage pays.
export function chooseStage(history, home, pushEvery, rating) {
  if (home <= 0) return { step: 0, why: t('只有一關', 'only one stage') };
  if (history.length && history.length % pushEvery === 0) return { step: home, why: t('定期推最高關', 'regular push of the furthest stage') };
  const rates = [];
  for (let step = home; step >= 0; step--) {
    const all = history.filter(r => r.step === step);
    if (all.length < 2) return { step, why: t('取樣中，還不知道效率', 'sampling, rate not known yet') };
    const recent = all.slice(-5).filter(r => rating <= r.rating * 1.25);
    if (!recent.length) return { step, why: t('戰力提升超過 25%，重新取樣', 'power up over 25%, sampling again') };
    rates.push({ step, rate: mean(recent.map(r => r.goldPerMinute)) });
  }
  const best = rates.sort((a, b) => b.rate - a.rate)[0];
  return { step: best.step, why: t(`效率最高，${best.rate.toFixed(0)} 金/分`, `best rate, ${best.rate.toFixed(0)} gold/min`) };
}

// samples: [{ minutes, gold }] for the current siege. Rate is measured over the last 3 minutes.
export function shouldRetreat(samples, config) {
  const now = samples.at(-1);
  if (!now) return null;
  if (now.minutes >= config.maxSiegeMinutes) return t('達時間上限', 'time limit reached');
  if (now.minutes < config.minSiegeMinutes) return null;
  const rate = i => {
    const then = samples.findLast(s => s.minutes <= samples[i].minutes - 3);
    return then ? (samples[i].gold - then.gold) / (samples[i].minutes - then.minutes) : 0;
  };
  const peak = Math.max(...samples.map((_, i) => rate(i)));
  return rate(samples.length - 1) < peak * config.retreatRateRatio ? t('金幣速率掉太多', 'gold rate fell too far') : null;
}
