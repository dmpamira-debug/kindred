// Shared UI helpers: escaping, formatting, avatars, toasts, dialogs, forms, voice input.
import { icon } from './icons.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export const params = () => new URLSearchParams(location.search);

// ── Formatting ──
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** 'YYYY-MM-DD' → '12 Mar 2026' (calendar dates are never timezone-shifted). */
export function fmtYmd(ymd, { year = true } = {}) {
  if (!ymd) return '';
  const [y, m, d] = String(ymd).slice(0, 10).split('-').map(Number);
  return `${d} ${MONTHS[m - 1]}${year ? ` ${y}` : ''}`;
}
export function ymdParts(ymd) {
  const [, m, d] = String(ymd).slice(0, 10).split('-').map(Number);
  return { day: d, month: MONTHS[m - 1] };
}
export function fmtDateTime(iso) {
  const d = new Date(iso);
  return d.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}
export function fmtDate(iso) {
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}
export function ago(iso) {
  if (!iso) return '';
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  if (days < 14) return 'a week ago';
  if (days < 60) return `${Math.round(days / 7)} weeks ago`;
  if (days < 365) return `${Math.round(days / 30)} months ago`;
  return 'over a year ago';
}
export function inDays(n) {
  if (n === 0) return 'Today';
  if (n === 1) return 'Tomorrow';
  return `In ${n} days`;
}
export function todayYmd() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
/** Value for <input type="datetime-local"> from a Date. */
export function toLocalInput(date = new Date()) {
  const d = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return d.toISOString().slice(0, 16);
}

export const FREQUENCIES = [
  [3, 'Every few days'], [7, 'Weekly'], [14, 'Every two weeks'], [30, 'Monthly'], [90, 'Every few months'],
];
export function frequencyLabel(days) {
  const f = FREQUENCIES.find(([d]) => d === Number(days));
  return f ? f[1] : days ? `Every ${days} days` : 'Group default';
}
export const METHODS = { any: 'No preference', call: 'Phone call', message: 'Text message', whatsapp: 'WhatsApp', email: 'Email', video: 'Video call', in_person: 'In person' };
export const INTERACTION_TYPES = { call: 'Phone call', message: 'Message', video: 'Video call', in_person: 'Met in person', other: 'Other' };
export const INITIATORS = { me: 'I reached out', them: 'They reached out', mutual: 'We both did / planned it together', unknown: 'Not sure / skip' };
export const KIND_LABELS = { family: 'Family', friends: 'Friends', couples: 'Partner & couples', colleagues: 'Colleagues', faith: 'Faith & fellowship', general: 'Everyone', other: 'Other connections' };
export const KIND_ICONS = { family: 'family', friends: 'circle', couples: 'heart', colleagues: 'briefcase', faith: 'church', general: 'sparkle', other: 'users' };

/** Days until the next occurrence of a yyyy-mm-dd date (birthdays), in the device's calendar. Handles 29 Feb. */
export function daysUntilYmd(ymd) {
  if (!ymd) return null;
  const [, m, d] = String(ymd).slice(0, 10).split('-').map(Number);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const at = (y) => { const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0; return new Date(y, m - 1, m === 2 && d === 29 && !leap ? 28 : d); };
  let next = at(today.getFullYear());
  if (next < today) next = at(today.getFullYear() + 1);
  return Math.round((next - today) / 86400000);
}

// ── Avatars ──
export function initials(name) {
  const parts = String(name || '?').trim().split(/\s+/).filter((w) => /^\p{L}/u.test(w));
  if (!parts.length) return '?';
  return ((parts[0] || '?')[0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}
/** Short opaque seed from a name, so the default picture stays the same without putting names in URLs. */
export function nameSeed(name) {
  let h = 0x811c9dc5;
  for (const ch of String(name || '').trim().toLowerCase()) { h ^= ch.codePointAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return `n${h.toString(36)}`;
}
/** Illustrated default pictures: 160 files in assets/avatars (DiceBear Notionists, CC0), picked by seed. */
export const AVATAR_COUNT = 160;
export function avatarUrl(seed) {
  let h = 0x811c9dc5;
  for (const ch of String(seed || '')) { h ^= ch.codePointAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return `assets/avatars/${String(h % AVATAR_COUNT).padStart(3, '0')}.svg`;
}
export const randomSeed = () => Math.random().toString(36).slice(2, 12).padEnd(8, '0');

/**
 * A person's picture: their photo if they have one, otherwise a friendly illustrated face.
 * `seed` is the illustration they chose (optional).
 */
export function avatar(name, picture, size = '', seed = null) {
  const cls = `avatar ${size ? `avatar-${size}` : ''}`;
  if (picture) return `<span class="${cls} has-photo"><img src="${esc(String(picture).replace(/^\/+/, ''))}" alt="" loading="lazy" decoding="async"></span>`;
  return `<span class="${cls} has-art" aria-hidden="true"><img class="art" src="${avatarUrl(seed || nameSeed(name))}" alt="" loading="lazy" decoding="async"></span>`;
}

/** Black-and-white scene illustrations (Open Doodles, CC0). */
export const ILLUSTRATIONS = ['loving', 'coffee', 'selfie', 'dancing', 'readingside', 'sittingreading', 'doggie', 'swinging', 'unboxing', 'jumping', 'strolling', 'chilling', 'laying', 'reading', 'plant', 'clumsy', 'sitting', 'petting', 'groovy', 'icecream', 'levitate'];
export function illustration(name, { cls = '', alt = '', eager = false } = {}) {
  return `<img class="art illus ${cls}" src="assets/illustrations/${esc(name)}.svg" alt="${esc(alt)}" ${alt ? '' : 'aria-hidden="true"'} ${eager ? '' : 'loading="lazy"'} decoding="async">`;
}

// Fade images in once they've loaded (load events don't bubble, so listen in the capture phase).
document.documentElement.classList.add('img-fade');
const markLoaded = (e) => { if (e.target && e.target.tagName === 'IMG') e.target.classList.add('is-loaded'); };
document.addEventListener('load', markLoaded, true);
document.addEventListener('error', markLoaded, true);
// Safety net: anything already loaded (from cache) before this ran.
new MutationObserver(() => {
  document.querySelectorAll('img:not(.is-loaded)').forEach((img) => { if (img.complete) img.classList.add('is-loaded'); });
}).observe(document.documentElement, { childList: true, subtree: true });

// ── Light / dark theme (saved on this device) ──
export function getThemeChoice() {
  try { return localStorage.getItem('kindred-theme') || 'system'; } catch { return 'system'; }
}
export function setThemeChoice(choice) {
  try { localStorage.setItem('kindred-theme', choice); } catch { /* storage unavailable */ }
  if (window.kindredApplyTheme) window.kindredApplyTheme();
  document.querySelectorAll('[data-theme-toggle]').forEach(updateThemeButton);
}
export const isDark = () => document.documentElement.getAttribute('data-theme') === 'dark';
export function updateThemeButton(btn) {
  const dark = isDark();
  btn.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
  btn.setAttribute('title', dark ? 'Light mode' : 'Dark mode');
  const label = btn.querySelector('.t-label');
  if (label) label.textContent = dark ? 'Light mode' : 'Dark mode';
  const ic = btn.querySelector('.t-icon');
  if (ic) ic.innerHTML = icon(dark ? 'sun' : 'moon');
}
export function themeButton(withLabel = false) {
  return `<button type="button" class="${withLabel ? '' : 'icon-btn'}" data-theme-toggle><span class="t-icon"></span>${withLabel ? '<span class="t-label"></span>' : ''}</button>`;
}
export function wireThemeButtons(root = document) {
  root.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
    updateThemeButton(btn);
    btn.addEventListener('click', () => setThemeChoice(isDark() ? 'light' : 'dark'));
  });
}

// ── Contact links (open the user's own apps; we never send anything ourselves) ──
export function phoneDigits(phone) {
  return String(phone || '').replace(/[^\d+]/g, '').replace(/^\+/, '');
}
export function contactLinks(c, text = '') {
  const links = [];
  if (c.phone) {
    links.push({ kind: 'call', label: 'Call', icon: 'phone', href: `tel:${String(c.phone).replace(/[^\d+]/g, '')}` });
    links.push({ kind: 'whatsapp', label: 'WhatsApp', icon: 'whatsapp', href: `https://wa.me/${phoneDigits(c.phone)}${text ? `?text=${encodeURIComponent(text)}` : ''}`, external: true });
    links.push({ kind: 'sms', label: 'Text', icon: 'message', href: `sms:${String(c.phone).replace(/[^\d+]/g, '')}${text ? `?&body=${encodeURIComponent(text)}` : ''}` });
  }
  if (c.email) links.push({ kind: 'email', label: 'Email', icon: 'mail', href: `mailto:${encodeURIComponent(c.email)}${text ? `?body=${encodeURIComponent(text)}` : ''}` });
  return links;
}
export function linkButton(l, cls = 'btn btn-secondary btn-sm') {
  return `<a class="${cls}" href="${esc(l.href)}" ${l.external ? 'target="_blank" rel="noopener"' : ''}>${icon(l.icon)}${esc(l.label)}</a>`;
}

// ── Toasts ──
function toastRegion() {
  let r = $('#toasts');
  if (!r) {
    r = document.createElement('div');
    r.id = 'toasts';
    r.className = 'toasts';
    r.setAttribute('role', 'status');
    r.setAttribute('aria-live', 'polite');
    document.body.appendChild(r);
  }
  return r;
}
export function toast(message, type = 'ok') {
  const t = document.createElement('div');
  t.className = `toast ${type === 'error' ? 'error' : ''}`;
  t.innerHTML = `${icon(type === 'error' ? 'info' : 'check')}<span>${esc(message)}</span>`;
  toastRegion().appendChild(t);
  setTimeout(() => t.remove(), type === 'error' ? 6000 : 3500);
}
export const toastError = (err) => toast(err && err.message ? err.message : 'Something went wrong. Please try again.', 'error');

// ── Dialogs ──
/**
 * Opens a modal <dialog>. `body` is trusted HTML built with esc(). Returns { dialog, close }.
 * onMount(dialog, close) wires behaviour.
 */
export function openModal({ title, body, footer = '', onMount, onClose, wide = false }) {
  const dialog = document.createElement('dialog');
  dialog.className = 'modal';
  if (wide) dialog.classList.add('wide');
  const titleId = `m-${Math.random().toString(36).slice(2, 8)}`;
  dialog.setAttribute('aria-labelledby', titleId);
  dialog.innerHTML = `
    <div class="modal-head"><h2 id="${titleId}">${esc(title)}</h2>
      <button type="button" class="icon-btn" data-close aria-label="Close">${icon('x')}</button></div>
    <div class="modal-body">${body}</div>
    ${footer ? `<div class="modal-foot">${footer}</div>` : ''}`;
  document.body.appendChild(dialog);
  const opener = document.activeElement;
  const close = () => {
    if (dialog.open) dialog.close();
  };
  dialog.addEventListener('close', () => {
    dialog.remove();
    if (onClose) onClose();
    if (opener && opener.focus) opener.focus();
  });
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) close();
    if (e.target.closest('[data-close]')) close();
  });
  dialog.showModal();
  const first = dialog.querySelector('[autofocus], .modal-body input:not([type=hidden]), .modal-body select, .modal-body textarea, .modal-body button');
  if (first) first.focus();
  if (onMount) onMount(dialog, close);
  return { dialog, close };
}

export function confirmDialog({ title, message, confirmText = 'Confirm', danger = false }) {
  return new Promise((resolve) => {
    let answered = false;
    openModal({
      title,
      body: `<p>${esc(message)}</p>`,
      footer: `<button type="button" class="btn btn-secondary" data-close>Cancel</button>
               <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-ok>${esc(confirmText)}</button>`,
      onMount(d, close) {
        d.querySelector('[data-ok]').addEventListener('click', () => { answered = true; resolve(true); close(); });
      },
      onClose() { if (!answered) resolve(false); },
    });
  });
}

/** Ask for a whole number in an app dialog (instead of window.prompt). Resolves to the number or null. */
export function numberDialog({ title, label, value = '', min = 1, max = 365, confirmText = 'Save' }) {
  return new Promise((resolve) => {
    let answered = false;
    openModal({
      title,
      body: `<form id="nd-form" novalidate><div class="field"><label for="nd-in">${esc(label)}</label>
        <input id="nd-in" name="n" type="number" inputmode="numeric" min="${min}" max="${max}" step="1" value="${esc(value)}" required>
        <p class="error" id="nd-err" role="alert" hidden></p></div></form>`,
      footer: `<button type="button" class="btn btn-secondary" data-close>Cancel</button>
               <button type="submit" form="nd-form" class="btn btn-primary">${esc(confirmText)}</button>`,
      onMount(d, close) {
        const input = d.querySelector('#nd-in');
        input.focus();
        input.select();
        d.querySelector('#nd-form').addEventListener('submit', (e) => {
          e.preventDefault();
          const n = Number(input.value);
          if (!Number.isInteger(n) || n < min || n > max) {
            const err = d.querySelector('#nd-err');
            err.textContent = `Please enter a whole number from ${min} to ${max}.`;
            err.hidden = false;
            input.setAttribute('aria-invalid', 'true');
            return;
          }
          answered = true;
          resolve(n);
          close();
        });
      },
      onClose() { if (!answered) resolve(null); },
    });
  });
}

// ── Forms ──
export function formData(form) {
  const out = {};
  for (const el of form.elements) {
    if (!el.name || el.disabled) continue;
    if (el.type === 'checkbox') {
      if (el.dataset.multi !== undefined) {
        out[el.name] = out[el.name] || [];
        if (el.checked) out[el.name].push(Number.isNaN(Number(el.value)) ? el.value : Number(el.value));
      } else out[el.name] = el.checked;
    } else if (el.type === 'radio') {
      if (el.checked) out[el.name] = el.value;
    } else if (el.type === 'file') {
      continue;
    } else out[el.name] = el.value;
  }
  return out;
}

export function clearErrors(form) {
  $$('.error', form).forEach((e) => e.remove());
  $$('[aria-invalid]', form).forEach((e) => e.removeAttribute('aria-invalid'));
  const fe = $('.form-error', form);
  if (fe) fe.remove();
}

/** Shows server validation errors next to fields (falls back to a message at the top of the form). */
export function showErrors(form, err) {
  clearErrors(form);
  const fields = (err && err.details && err.details.fields) || {};
  let placed = false;
  for (const [name, msg] of Object.entries(fields)) {
    const input = form.elements[name.split('.')[0]];
    if (input && input.closest) {
      const field = input.closest('.field') || input.parentElement;
      input.setAttribute('aria-invalid', 'true');
      const p = document.createElement('p');
      p.className = 'error';
      p.id = `${input.id || name}-err`;
      p.textContent = msg;
      input.setAttribute('aria-describedby', p.id);
      field.appendChild(p);
      if (!placed) input.focus();
      placed = true;
    }
  }
  if (!placed) {
    const box = document.createElement('div');
    box.className = 'form-error';
    box.setAttribute('role', 'alert');
    box.textContent = (err && err.message) || 'Something went wrong. Please try again.';
    form.prepend(box);
  }
}

/** Runs an async action with a busy button. */
export async function busy(button, fn) {
  if (!button) return fn();
  const label = button.innerHTML;
  button.setAttribute('aria-busy', 'true');
  button.disabled = true;
  try {
    return await fn();
  } finally {
    button.disabled = false;
    button.removeAttribute('aria-busy');
    button.innerHTML = label;
  }
}

export function loadingHtml(text = 'Loading…') {
  return `<div class="loading" role="status"><span class="spinner" aria-hidden="true"></span>${esc(text)}</div>`;
}
const EMPTY_ART = { circle: 'selfie', search: 'clumsy', check: 'chilling', memory: 'unboxing', bell: 'laying', chat: 'coffee', dice: 'jumping', users: 'dancing', info: 'sitting', sparkle: 'readingside' };
export function emptyHtml({ iconName = 'sparkle', title, text = '', action = '', art }) {
  const pic = art || EMPTY_ART[iconName];
  return `<div class="empty">${pic ? illustration(pic, { cls: 'empty-art' }) : icon(iconName)}<h3>${esc(title)}</h3>${text ? `<p>${esc(text)}</p>` : ''}${action}</div>`;
}
export function errorHtml(err, retryId = 'retry') {
  return `<div class="empty" role="alert">${icon('info')}<h3>That didn’t load</h3><p>${esc(err.message)}</p><button class="btn btn-secondary" id="${retryId}">Try again</button></div>`;
}

// ── Voice input (Web Speech API, where supported) ──
const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
export const voiceSupported = Boolean(Speech);

export function micButton(targetId) {
  if (!voiceSupported) return '';
  return `<button type="button" class="icon-btn mic-btn" data-mic="${esc(targetId)}" aria-label="Speak instead of typing">${icon('mic')}</button>`;
}

export function wireMics(root = document) {
  if (!voiceSupported) return;
  $$('[data-mic]', root).forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = document.getElementById(btn.dataset.mic);
      if (!target) return;
      const rec = new Speech();
      rec.lang = document.documentElement.lang || 'en';
      rec.interimResults = false;
      btn.classList.add('listening');
      btn.setAttribute('aria-label', 'Listening… tap to stop');
      rec.onresult = (e) => {
        const text = Array.from(e.results).map((r) => r[0].transcript).join(' ');
        target.value = target.value ? `${target.value.trim()} ${text}` : text;
        target.dispatchEvent(new Event('input'));
      };
      const done = () => { btn.classList.remove('listening'); btn.setAttribute('aria-label', 'Speak instead of typing'); };
      rec.onend = done;
      rec.onerror = () => { done(); toast('Voice input isn’t available right now.', 'error'); };
      rec.start();
      btn.onclick = () => rec.stop();
    }, { once: false });
  });
}

/** Simple popover menu; items: [{ label, icon, onClick }]. */
export function attachMenu(button, items) {
  button.setAttribute('aria-haspopup', 'menu');
  button.setAttribute('aria-expanded', 'false');
  button.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = $('.menu', button.parentElement);
    if (open) { open.remove(); button.setAttribute('aria-expanded', 'false'); return; }
    const menu = document.createElement('div');
    menu.className = 'menu';
    menu.setAttribute('role', 'menu');
    menu.innerHTML = items.map((it, i) => `<button type="button" role="menuitem" data-i="${i}">${it.icon ? icon(it.icon) : ''}${esc(it.label)}</button>`).join('');
    button.parentElement.appendChild(menu);
    button.setAttribute('aria-expanded', 'true');
    menu.querySelector('button').focus();
    const closeMenu = () => { menu.remove(); button.setAttribute('aria-expanded', 'false'); document.removeEventListener('click', closeMenu); };
    menu.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-i]');
      if (b) { closeMenu(); items[Number(b.dataset.i)].onClick(); }
    });
    menu.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') { closeMenu(); button.focus(); }
      if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
        ev.preventDefault();
        const btns = $$('button', menu);
        const i = btns.indexOf(document.activeElement);
        btns[(i + (ev.key === 'ArrowDown' ? 1 : -1) + btns.length) % btns.length].focus();
      }
    });
    setTimeout(() => document.addEventListener('click', closeMenu), 0);
  });
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast('Copied');
  } catch {
    toast('Copy isn’t available here. Select the text and copy it instead.', 'error');
  }
}
