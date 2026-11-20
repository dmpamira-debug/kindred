// App photography helpers: responsive <img>, fade-in on load, crossfading slideshows, photos per relationship.
import { esc } from './ui.js';

// Which photo file (assets/photos/<file>-480.jpg / -960.jpg) each slot uses and where the faces are,
// so wide banners crop around people instead of cutting heads off.
const SLOT_FILE = {
  hero: 'gathering', family: 'gathering', 'family-2': 'video-call', friends: 'friends-circle', 'friends-2': 'cards',
  couples: 'picnic', 'couples-2': 'chess', colleagues: 'phone-call', 'colleagues-2': 'sofa',
  faith: 'gathering', 'faith-2': 'friends-circle', 'faith-3': 'video-call', memories: 'picnic', community: 'friends-circle',
};
const FOCUS = {
  gathering: '50% 40%', 'video-call': '50% 34%', 'friends-circle': '50% 32%', cards: '50% 42%',
  picnic: '50% 45%', chess: '50% 40%', 'phone-call': '50% 42%', sofa: '50% 38%',
};
const ALT_BY_FILE = {
  gathering: 'Friends celebrating around a table outdoors at sunset',
  'video-call': 'Someone on a video call with a smiling father and daughter',
  'friends-circle': 'Six friends lying in a circle, laughing up at the camera',
  cards: 'Friends laughing over a game of cards',
  picnic: 'A couple relaxing together on a picnic blanket',
  chess: 'Two people playing chess by candlelight, seen from above',
  'phone-call': 'A woman smiling on a phone call',
  sofa: 'Friends cheering on the sofa while playing a video game',
};
export const ALT = Object.fromEntries(Object.entries(SLOT_FILE).map(([k, f]) => [k, ALT_BY_FILE[f]]));

const BY_KIND = {
  family: ['family', 'family-2'],
  friends: ['friends', 'friends-2'],
  couples: ['couples', 'couples-2'],
  colleagues: ['colleagues-2', 'colleagues'],
  faith: ['faith', 'faith-2'],
  general: ['friends-2', 'hero'],
  other: ['community', 'memories'],
};

/** A photo for a relationship kind; `seed` picks a stable variant (e.g. a contact id). */
export function kindPhoto(kind, seed = 0) {
  const list = BY_KIND[kind] || BY_KIND.other;
  return list[Math.abs(Number(seed) || 0) % list.length];
}

export const photoUrl = (key, w = 960) => `assets/photos/${SLOT_FILE[key] || 'gathering'}-${w <= 480 ? 480 : 960}.jpg`;

/**
 * Responsive photo. Decorative by default (alt=""); pass alt: true to use the built-in description.
 * opts: { cls, sizes, eager, alt }
 */
export function photo(key, { cls = '', sizes = '100vw', eager = false, alt = false } = {}) {
  const altText = alt === true ? ALT[key] || '' : alt || '';
  const focus = FOCUS[SLOT_FILE[key]] || '50% 40%';
  return `<img class="photo ${cls}" src="${photoUrl(key, 960)}" srcset="${photoUrl(key, 480)} 480w, ${photoUrl(key, 960)} 736w"
    sizes="${esc(sizes)}" style="object-position:${focus}" alt="${esc(altText)}" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async">`;
}

// Every photo once, in a pleasant order (used to fill wide banners without repeating a picture).
const ORDER = ['hero', 'friends', 'couples', 'friends-2', 'family-2', 'couples-2', 'colleagues', 'colleagues-2'];

/** Up to `n` slots that show different photo files, starting with `primary`. */
export function photoSet(primary, n = 4) {
  const seen = new Set();
  const out = [];
  for (const k of [primary, ...ORDER]) {
    const f = SLOT_FILE[k];
    if (!f || seen.has(f)) continue;
    seen.add(f);
    out.push(k);
    if (out.length === n) break;
  }
  return out;
}

/** A banner: one photo at a time, crossfading through a few different photos (starting with `primary`). */
export const banner = (primary, opts = {}) => slideshow(photoSet(primary), opts);

/** Stacked photos that crossfade (with a slow zoom). Call startSlideshows() after inserting. */
export function slideshow(keys, { cls = '', sizes = '100vw' } = {}) {
  return `<div class="slideshow ${cls}" aria-hidden="true">${keys.map((k, i) => `
    <div class="slide ${i === 0 ? 'is-active' : ''}">${photo(k, { sizes, eager: i === 0 })}</div>`).join('')}</div>`;
}

const reduceMotion = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function startSlideshows(root = document, everyMs = 6500) {
  root.querySelectorAll('.slideshow').forEach((show) => {
    if (show.dataset.started) return;
    show.dataset.started = '1';
    const slides = Array.from(show.querySelectorAll('.slide'));
    if (slides.length < 2 || reduceMotion()) return;
    // Fetch the other photos now (they're hidden), so every change is a clean fade.
    slides.forEach((s) => { const img = s.querySelector('img'); if (img) img.loading = 'eager'; });
    let i = 0;
    const timer = setInterval(() => {
      if (!document.body.contains(show)) { clearInterval(timer); return; }
      if (document.hidden) return;
      const next = (i + 1) % slides.length;
      const img = slides[next].querySelector('img');
      // Only move on once the next photo has arrived, so we never fade to a blank frame.
      if (img && !(img.complete && img.naturalWidth)) return;
      const prev = slides[i];
      slides.forEach((s) => s.classList.remove('is-prev'));
      prev.classList.remove('is-active');
      prev.classList.add('is-prev');
      slides[next].classList.add('is-active');
      setTimeout(() => prev.classList.remove('is-prev'), 2600);
      i = next;
    }, everyMs);
  });
}

// Start any slideshow as soon as it appears on the page (banners on every page rotate, not only the home hero).
new MutationObserver(() => { if (document.querySelector('.slideshow:not([data-started])')) startSlideshows(); })
  .observe(document.documentElement, { childList: true, subtree: true });

// Fading in on load is handled for every <img> by ui.js (it adds .is-loaded). Hide photos that fail to load
// so the dark placeholder shows instead of a broken-image icon.
document.addEventListener('error', (e) => { if (e.target.tagName === 'IMG' && e.target.classList.contains('photo')) e.target.classList.add('is-missing'); }, true);
