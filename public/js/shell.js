// App shell: auth guard, navigation (top bar on desktop, bottom bar on phones), notifications panel.
import { api, currentPage } from './api.js';
import { icon, BRAND_MARK } from './icons.js';
import { $, esc, avatar, openModal, toastError, ago, emptyHtml, themeButton, wireThemeButtons } from './ui.js';

// Every destination stays reachable. Phones show five tabs; "Reach out" lives in the top bar there.
const NAV = [
  { id: 'home', label: 'Home', href: 'dashboard.html', icon: 'home' },
  { id: 'circle', label: 'My Circle', href: 'circle.html', icon: 'circle' },
  { id: 'reconnect', label: 'Reach out', href: 'reconnect.html', icon: 'heart', desktopOnly: true },
  { id: 'memories', label: 'Memories', href: 'memories.html', icon: 'memory' },
  { id: 'connect', label: 'Games', href: 'games.html', icon: 'dice' },
];

export const ctx = { user: null, prefs: null };

export function applyPrefs(prefs) {
  const large = Boolean(prefs && prefs.large_text);
  document.documentElement.classList.toggle('large-text', large);
  try { localStorage.setItem('kindred-large-text', large ? '1' : '0'); } catch { /* storage unavailable */ }
}

const NOTIF_ICON = { birthday: 'cake', date: 'calendar', reminder: 'bell', reconnect: 'heart', followup: 'memory', game: 'dice' };

async function openNotifications(bells) {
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
      ? `<ul class="notif-list">${items.map((n) => `
          <li class="${n.is_read ? '' : 'unread'}">
            <span class="notif-icon">${icon(NOTIF_ICON[n.type] || 'bell')}</span>
            <div class="grow"><a class="title" href="${esc(n.link || '#')}" data-nid="${n.id}">${esc(n.title)}</a>
            <span class="meta">${esc(n.message)}</span><span class="subtle">${esc(ago(n.created_at))}</span></div>
            ${n.is_read ? '' : '<span class="sr-only">Unread</span>'}
          </li>`).join('')}</ul>`
      : emptyHtml({ iconName: 'bell', title: 'You’re all caught up', text: 'Gentle reminders about birthdays and people you care about will appear here.' }),
    footer: items.some((n) => !n.is_read) ? '<button class="btn btn-secondary" data-readall>Mark all as read</button>' : '',
    onMount(d, close) {
      d.addEventListener('click', async (e) => {
        const link = e.target.closest('[data-nid]');
        if (link) api.post(`/notifications/${link.dataset.nid}/read`).catch(() => {});
        if (e.target.closest('[data-readall]')) {
          await api.post('/notifications/read-all').catch(toastError);
          setBadge(bells, 0);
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
      else b.insertAdjacentHTML('beforeend', `<span class="badge-dot" aria-hidden="true">${n > 9 ? '9+' : n}</span>`);
      b.setAttribute('aria-label', `Notifications, ${n} unread`);
    } else {
      if (dot) dot.remove();
      b.setAttribute('aria-label', 'Notifications');
    }
  });
}

/**
 * Renders the shell around #app and ensures the user is signed in.
 * @param {{ active: string, requireOnboarding?: boolean, wide?: boolean }} opts
 */
export async function initShell({ active, requireOnboarding = true } = {}) {
  let me;
  try {
    me = await api.get('/auth/me');
  } catch (err) {
    document.body.innerHTML = `<main class="landing-error">${emptyHtml({ iconName: 'info', title: 'We can’t reach Kindred right now', text: err.message, action: '<a class="btn btn-primary" href="">Try again</a>' })}</main>`;
    throw err;
  }
  if (!me.user) {
    location.replace(`login.html?next=${encodeURIComponent(currentPage())}`);
    throw new Error('redirecting');
  }
  if (requireOnboarding && !me.user.onboarding_completed) {
    location.replace('onboarding.html');
    throw new Error('redirecting');
  }
  ctx.user = me.user;
  ctx.prefs = me.preferences;
  applyPrefs(me.preferences);

  const app = $('#app');
  const content = app.innerHTML;
  const cur = (id) => (id === active ? 'aria-current="page"' : '');
  const u = ctx.user;

  document.body.insertAdjacentHTML('afterbegin', '<a class="skip-link" href="#main">Skip to content</a>');
  app.outerHTML = `
    <div class="shell" data-page="${esc(active)}">
      <header class="topbar-wrap">
        <div class="topbar">
          <a class="brand" href="dashboard.html" aria-label="Kindred, home">${BRAND_MARK}<span class="brand-name">Kindred</span></a>
          <nav class="top-nav" aria-label="Main navigation">
            ${NAV.map((n) => `<a href="${n.href}" ${cur(n.id)}>${icon(n.icon)}<span>${esc(n.label)}</span></a>`).join('')}
          </nav>
          <div class="topbar-actions">
            <a class="icon-btn reach-btn" href="reconnect.html" aria-label="Reach out" title="Reach out" ${cur('reconnect')}>${icon('heart')}</a>
            ${themeButton()}
            <button type="button" class="icon-btn notif-btn" aria-label="Notifications">${icon('bell')}</button>
            <a class="me-btn" href="settings.html" ${cur('settings')} aria-label="Your profile and settings" title="Profile & settings">
              ${avatar(u.name, u.profile_picture, 'xs', u.avatar_seed)}<span class="me-name">${esc(u.name.split(' ')[0])}</span></a>
          </div>
        </div>
      </header>
      <main class="main" id="main" tabindex="-1"><div class="main-inner" id="app">${content}</div></main>
      <nav class="bottom-nav" aria-label="Main navigation">
        <div class="bottom-nav-inner">
          ${NAV.filter((n) => !n.desktopOnly).map((n) => `<a href="${n.href}" ${cur(n.id)}>${icon(n.icon)}<span>${esc(n.label)}</span></a>`).join('')}
          <a href="settings.html" ${cur('settings')}>${avatar(u.name, u.profile_picture, 'xs', u.avatar_seed)}<span>Profile</span></a>
        </div>
      </nav>
    </div>`;

  wireThemeButtons();
  const bar = document.querySelector('.topbar-wrap');
  const onScroll = () => bar.classList.toggle('is-scrolled', window.scrollY > 4);
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  const bells = Array.from(document.querySelectorAll('.notif-btn'));
  bells.forEach((b) => b.addEventListener('click', () => openNotifications(bells)));
  const refreshCount = () => api.get('/notifications').then((d) => setBadge(bells, d.unread)).catch(() => {});
  refreshCount();
  setInterval(() => { if (!document.hidden) refreshCount(); }, 60000);
  return ctx;
}

/** Page title in the document (the visible heading lives in each page). */
export function setTitle(text) {
  if (text) document.title = `${text} · Kindred`;
}

export async function logout() {
  await api.post('/auth/logout').catch(() => {});
  location.href = 'login.html';
}
