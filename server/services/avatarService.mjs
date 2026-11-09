// Illustrated default avatars (DiceBear "Notionists" by Zoish, CC0 1.0), limited to calm, friendly variations.
import { createAvatar } from '@dicebear/core';
import * as notionists from '@dicebear/notionists';

const range = (from, to, skip = []) => {
  const out = [];
  for (let i = from; i <= to; i += 1) if (!skip.includes(i)) out.push(`variant${String(i).padStart(2, '0')}`);
  return out;
};

export const OPTIONS = {
  hair: range(1, 63, [14, 42, 50, 51]),
  lips: ['variant03', 'variant05', 'variant06', 'variant08', 'variant12', 'variant14', 'variant19', 'variant20', 'variant23', 'variant24', 'variant25', 'variant30'],
  body: range(1, 25, [18]),
  brows: range(4, 13),
  eyes: range(1, 5, [2]),
  glassesProbability: 0,
  beardProbability: 8,
  gestureProbability: 0,
  bodyIconProbability: 0,
};

export function avatarSvg(seed) {
  return createAvatar(notionists, { seed: String(seed), ...OPTIONS }).toString();
}
