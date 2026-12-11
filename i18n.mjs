// The two languages of the window and the log, switched by the button in the window.
// Created by QQ7 ❤️
export const lang = { en: false };
export const t = (zh, en) => (lang.en ? en : zh);

// Big numbers the way the game writes them: three figures and a unit, scientific from 1e36.
export const short = n => {
  if (!Number.isFinite(n) || Math.abs(n) < 1000) return `${Math.floor(n)}`;
  if (Math.abs(n) >= 1e36) return n.toExponential(2);
  const [digits, power] = n.toExponential(2).split('e');
  return `${(digits * 10 ** (power % 3)).toFixed(2 - power % 3)}${['K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc', 'No', 'Dc'][Math.floor(power / 3) - 1]}`;
};
