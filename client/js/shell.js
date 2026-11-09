// App shell: auth guard, sidebar / bottom navigation, notifications panel.
import { api } from './api.js';
import { icon, BRAND_MARK } from './icons.js';
import { $, esc, avatar, openModal, toastError, ago, emptyHtml, themeButton, wireThemeButtons } from './ui.js';

const NAV = [
  { id: 'home', label: 'Home', href: '/pages/dashboard.html', icon: 'home' },
  { id: 'circle', label: 'People', href: '/pages/circle.html', icon: 'circle' },
  { id: 'reconnect', label: 'Reach out', href: '/pages/reconnect.html', icon: 'heart' },
  { id: 'connect', label: 'Talk & Play', href: '/pages/games.html', icon: 'chat' },
  { id: 'memories', label: 'Memories', href: '/pages/memories.html', icon: 'memory' },
];

export const ctx = { user: null, prefs: null };

export function applyPrefs(prefs) {
  const large = Boolean(prefs && prefs.large_text);
  document.documentElement.classList.toggle('large-text', large);
  try { localStorage.setItem('kindred-large-text', large ? '1' : '0'); } catch { /* storage unavailable */ }
}

async function openNotifications(badge) {
  let data;
  try {
    data = await api.get('/notifications');
  } catch (err) {
    toastError(err);
    return;
  }
  const items = data.notifications;
  openModal({
    title: 'Notifications',
    body: items.length
      ? `<ul class="list notif-list">${items.map((n) => `
          <li class="${n.is_read ? '' : 'unread'}">
            <div class="grow"><a class="title" href="${esc(n.link || '#')}" data-nid="${n.id}">${esc(n.title)}</a>
            <span class="meta">${esc(n.message)}</span><br><span class="subtle">${esc(ago(n.created_at))}</span></div>
          </li>`).join('')}</ul>`
      : emptyHtml({ iconName: 'bell', title: 'You’re all caught up', text: 'Gentle reminders about birthdays and people you care about will appear here.' }),
    footer: items.some((n) => !n.is_read) ? '<button class="btn btn-secondary" data-readall>Mark all as read</button>' : '',
    onMount(d, close) {
      d.addEventListener('click', async (e) => {
        const link = e.target.closest('[data-nid]');
        if (link) api.post(`/notifications/${link.dataset.nid}/read`).catch(() => {});
        if (e.target.closest('[data-readall]')) {
          await api.post('/notifications/read-all').catch(toastError);
          setBadge(badge, 0);
          close();
        }
      });
    },
  });
}

function setBadge(els, n) {
  els.forEach((b) => {
    const dot = b.querySelector('.badge-dot');
    if (n > 0) {
      if (dot) dot.textContent = n > 9 ? '9+' : n;
      else b.insertAdjacentHTML('beforeend', `<span class="badge-dot">${n > 9 ? '9+' : n}</span>`);
      b.setAttribute('aria-label', `Notifications, ${n} unread`);
    } else {
      if (dot) dot.remove();
      b.setAttribute('aria-label', 'Notifications');
    }
  });
}

/**
 * Renders the shell around #app and ensures the user is signed in.
 * @param {{ active: string, requireOnboarding?: boolean }} opts
 */
export async function initShell({ active, requireOnboarding = true, hero = false } = {}) {
  let me;
  try {
    me = await api.get('/auth/me');
  } catch (err) {
    document.body.innerHTML = `<main class="landing">${emptyHtml({ iconName: 'info', title: 'We can’t reach Kindred right now', text: err.message, action: '<a class="btn btn-primary" href="">Try again</a>' })}</main>`;
    throw err;
  }
  if (!me.user) {
    location.replace(`/login.html?next=${encodeURIComponent(location.pathname + location.search)}`);
    throw new Error('redirecting');
  }
  if (requireOnboarding && !me.user.onboarding_completed) {
    location.replace('/onboarding.html');
    throw new Error('redirecting');
  }
  ctx.user = me.user;
  ctx.prefs = me.preferences;
  applyPrefs(me.preferences);

  const app = $('#app');
  const content = app.innerHTML;
  const navLinks = (cls = '') => NAV.map((n) => `
    <a href="${n.href}" class="${cls}" ${n.id === active ? 'aria-current="page"' : ''}>${icon(n.icon)}<span>${esc(n.short && cls ? n.short : n.label)}</span></a>`).join('');

  document.body.insertAdjacentHTML('afterbegin', '<a class="skip-link" href="#main">Skip to content</a>');
  const current = NAV.find((n) => n.id === active);
  const title = active === 'home' ? '' : active === 'settings' ? 'Settings' : current ? current.label : '';
  app.outerHTML = `
    <div class="shell ${hero ? 'has-hero' : ''}">
      <div class="topbar-wrap">
        <header class="topbar">
          ${title
            ? `<span class="topbar-title" id="topbar-title">${esc(title)}</span>`
            : `<a class="topbar-title" href="/pages/dashboard.html" aria-label="Kindred home">${BRAND_MARK}<span>Kindred</span></a>`}
          <div class="topbar-actions">
            ${themeButton()}
            <button type="button" class="icon-btn notif-btn" aria-label="Notifications">${icon('bell')}</button>
            <a class="icon-btn me-btn" href="/pages/settings.html" aria-label="Your profile and settings" ${active === 'settings' ? 'aria-current="page"' : ''}>${avatar(ctx.user.name, ctx.user.profile_picture, 'xs', ctx.user.avatar_seed)}</a>
          </div>
        </header>
      </div>
      <main class="main" id="main" tabindex="-1"><div class="main-inner" id="app">${content}</div></main>
      <nav class="bottom-nav" aria-label="Main navigation"><div class="bottom-nav-inner">${navLinks('b')}</div></nav>
    </div>`;

  wireThemeButtons();
  if (hero) {
    // Top bar floats over the photo, then turns solid once you scroll past it.
    const bar = document.querySelector('.topbar-wrap');
    const onScroll = () => bar.classList.toggle('is-solid', window.scrollY > 80);
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  }
  const bells = Array.from(document.querySelectorAll('.notif-btn'));
  bells.forEach((b) => b.addEventListener('click', () => openNotifications(bells)));
  const refreshCount = () => api.get('/notifications').then((d) => setBadge(bells, d.unread)).catch(() => {});
  refreshCount();
  setInterval(refreshCount, 60000);
  return ctx;
}

/** Replace the title in the top bar (e.g. with a person's name). */
export function setTitle(text) {
  const t = document.getElementById('topbar-title');
  if (t) t.textContent = text;
}

export async function logout() {
  await api.post('/auth/logout').catch(() => {});
  location.href = '/login.html';
}
