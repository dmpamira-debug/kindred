// Profile, preferences, notifications, accessibility, privacy and account.
import { api } from './api.js';
import { initShell, ctx, logout, applyPrefs } from './shell.js';
import { icon } from './icons.js';
import { pictureDialog } from './forms.js';
import { $, esc, avatar, toast, toastError, busy, formData, showErrors, confirmDialog, openModal, getThemeChoice, setThemeChoice } from './ui.js';

const sw = (name, label, text, prefs) => `<label class="switch"><span class="txt"><strong>${label}</strong><span>${text}</span></span><input type="checkbox" data-pref="${name}" ${prefs[name] ? 'checked' : ''}></label>`;

function timezones(current) {
  let zones = [];
  try { zones = Intl.supportedValuesOf('timeZone'); } catch { zones = [current, 'UTC']; }
  if (!zones.includes(current)) zones.unshift(current);
  return zones.map((z) => `<option ${z === current ? 'selected' : ''}>${esc(z)}</option>`).join('');
}

function render() {
  const { user, prefs } = ctx;
  const hhmm = (t) => (t ? String(t).slice(0, 5) : '');
  $('#app').innerHTML = `
    <header class="page-head"><div><h1>Settings</h1><p>Make Kindred work the way you like.</p></div></header>
    <div class="grid-2">
      <div class="stack">
        <section class="panel" aria-labelledby="p-h">
          <h2 id="p-h">Your profile</h2>
          <div class="btn-row" style="margin-bottom:var(--space-4)">${avatar(user.name, user.profile_picture, 'lg', user.avatar_seed)}
            <div><button type="button" class="btn btn-secondary btn-sm" id="change-pic">${icon('camera')}Change picture</button></div></div>
          <form id="profile" novalidate>
            <div class="field"><label for="s-name">Name</label><input class="input" id="s-name" name="name" maxlength="100" value="${esc(user.name)}"></div>
            <div class="field"><label for="s-email">Email</label><input class="input" id="s-email" name="email" type="email" value="${esc(user.email)}"></div>
            <div class="field"><label for="s-tz">Timezone</label><select class="select" id="s-tz" name="timezone">${timezones(user.timezone)}</select><p class="hint">Used for birthdays, reminders and “this evening”.</p></div>
            <button class="btn btn-primary" type="submit">Save profile</button>
          </form>
        </section>
        <section class="panel" aria-labelledby="f-h">
          <h2 id="f-h">What Kindred helps with</h2>
          ${sw('gentle_reminders', 'Gentle reconnect suggestions', 'Ideas for people you haven’t spoken to in a while.', prefs)}
          ${sw('birthday_reminders', 'Birthday reminders', 'Shown a few days before each birthday.', prefs)}
          ${sw('conversation_suggestions', 'Conversation suggestions', 'Conversation starters on profiles and in Talk & Play.', prefs)}
          ${sw('games_enabled', 'Games and activities', 'Show game ideas on Home.', prefs)}
          <div class="field" style="margin-top:var(--space-4)"><label for="maxs">Suggestions on Home each day</label>
            <select class="select" id="maxs" data-pref-select="max_daily_suggestions">${[1, 2, 3, 4, 5, 7, 10].map((n) => `<option ${n === prefs.max_daily_suggestions ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
        </section>
        <section class="panel" aria-labelledby="n-h">
          <h2 id="n-h">Notifications</h2>
          ${sw('notifications_enabled', 'Notifications', 'In-app notifications under the bell.', prefs)}
          <div id="notif-cats" ${prefs.notifications_enabled ? '' : 'hidden'}>
            ${sw('notify_reconnect', 'People to reach out to', 'At most one a day, during your usual free time.', prefs)}
            ${sw('notify_dates', 'Birthdays and important dates', 'Before each date, as you chose.', prefs)}
            ${sw('notify_reminders', 'Your reminders', 'When a reminder is due.', prefs)}
            ${sw('notify_followups', 'Follow-ups', 'When it’s time to ask how something went.', prefs)}
            ${sw('notify_games', 'Game invitations', 'When someone invites you to play.', prefs)}
            <div class="form-grid" style="margin-top:var(--space-4)">
              <div class="field"><label for="qs">Quiet hours start</label><input class="input" type="time" id="qs" value="${hhmm(prefs.quiet_start)}"></div>
              <div class="field"><label for="qe">Quiet hours end</label><input class="input" type="time" id="qe" value="${hhmm(prefs.quiet_end)}"></div>
            </div>
            <button class="btn btn-secondary btn-sm" id="save-quiet">Save quiet hours</button>
            <p class="hint" style="margin-top:var(--space-3)">Email and phone push notifications are planned for a future version.</p>
          </div>
        </section>
      </div>
      <div class="stack">
        <section class="panel" aria-labelledby="a-h">
          <h2 id="a-h">Appearance</h2>
          <p class="label" id="theme-l" style="font-weight:600;margin-bottom:8px">Colours</p>
          <div class="seg" role="group" aria-labelledby="theme-l">
            ${[['light', 'Light'], ['dark', 'Dark'], ['system', 'Same as my device']].map(([v, l]) => `<button type="button" data-theme-choice="${v}" aria-pressed="${getThemeChoice() === v}">${l}</button>`).join('')}
          </div>
          <p class="hint" style="margin:8px 0 var(--space-4)">Saved on this device.</p>
          ${sw('large_text', 'Larger text', 'Makes everything in Kindred bigger and easier to read.', prefs)}
          <p class="hint">Voice input appears on note fields when your browser supports it.</p>
        </section>
        <section class="panel" aria-labelledby="pr-h">
          <h2 id="pr-h">Privacy</h2>
          <p>Your circle, notes, memories and recorded conversations are private to you. Kindred never reads your messages or calls, and never contacts anyone for you.</p>
          ${sw('ai_consent', 'AI-assisted conversation ideas', 'Not available yet. If added, it will stay off unless you turn it on, and private notes would never be shared.', prefs)}
          <div class="btn-row" style="margin-top:var(--space-4)"><a class="btn btn-secondary" href="/api/account/export" download>${icon('download')}Download my data</a></div>
        </section>
        <section class="panel" aria-labelledby="ac-h">
          <h2 id="ac-h">Account</h2>
          <div class="btn-row"><button class="btn btn-secondary" id="pw">Change password</button><button class="btn btn-secondary" id="out">${icon('logout')}Sign out</button></div>
          <hr><h3>Delete account</h3><p class="muted">Permanently deletes your account and everything in it.</p>
          <button class="btn btn-danger" id="del">${icon('trash')}Delete my account</button>
        </section>
      </div>
    </div>`;
  wire();
}

async function savePref(body, msg = 'Saved') {
  try {
    const { preferences } = await api.patch('/account/preferences', body);
    ctx.prefs = preferences;
    applyPrefs(preferences);
    toast(msg);
  } catch (err) { toastError(err); }
}

function wire() {
  // The AI option has no backend provider configured in this version.
  const ai = document.querySelector('[data-pref="ai_consent"]');
  if (ai && !ai.checked) ai.disabled = true;

  $('#app').onchange = (e) => {
    const p = e.target.dataset.pref;
    if (p) {
      savePref({ [p]: e.target.checked });
      if (p === 'notifications_enabled') $('#notif-cats').hidden = !e.target.checked;
    }
    const s = e.target.dataset.prefSelect;
    if (s) savePref({ [s]: Number(e.target.value) });
  };
  document.querySelectorAll('[data-theme-choice]').forEach((b) => {
    b.onclick = () => {
      setThemeChoice(b.dataset.themeChoice);
      document.querySelectorAll('[data-theme-choice]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    };
  });
  $('#save-quiet').onclick = () => savePref({ quiet_start: $('#qs').value, quiet_end: $('#qe').value }, 'Quiet hours saved');
  const pf = $('#profile');
  pf.onsubmit = async (e) => {
    e.preventDefault();
    await busy(pf.querySelector('[type=submit]'), async () => {
      try { const { user } = await api.patch('/account', formData(pf)); ctx.user = user; toast('Profile saved'); } catch (err) { showErrors(pf, err); }
    });
  };
  $('#change-pic').onclick = () => pictureDialog({
    title: 'Your picture',
    name: ctx.user.name, picture: ctx.user.profile_picture, seed: ctx.user.avatar_seed,
    saveSeed: async (seed) => {
      if (ctx.user.profile_picture) await api.del('/account/avatar');
      ctx.user = (await api.patch('/account', { avatar_seed: seed })).user;
      render();
    },
    uploadPhoto: async (fd) => { ctx.user = (await api.upload('/account/avatar', fd)).user; render(); },
    removePhoto: async () => { ctx.user = (await api.del('/account/avatar')).user; render(); },
  });
  $('#out').onclick = logout;
  $('#pw').onclick = () => openModal({
    title: 'Change password',
    body: `<form id="pwf" novalidate><div class="field"><label for="cp">Current password</label><input class="input" type="password" id="cp" name="current_password" autocomplete="current-password"></div>
      <div class="field"><label for="np">New password</label><input class="input" type="password" id="np" name="new_password" autocomplete="new-password"><p class="hint">At least 8 characters. Other devices will be signed out.</p></div></form>`,
    footer: '<button class="btn btn-secondary" data-close>Cancel</button><button class="btn btn-primary" type="submit" form="pwf">Change password</button>',
    onMount(d, close) {
      const f = $('#pwf', d);
      f.onsubmit = async (e) => {
        e.preventDefault();
        try { await api.post('/account/password', formData(f)); toast('Password changed'); close(); } catch (err) { showErrors(f, err); }
      };
    },
  });
  $('#del').onclick = async () => {
    if (!(await confirmDialog({ title: 'Delete your account?', message: 'Your circle, notes, memories, reminders and history will be permanently deleted. This can’t be undone.', confirmText: 'Continue', danger: true }))) return;
    openModal({
      title: 'Confirm with your password',
      body: '<form id="delf" novalidate><div class="field"><label for="dp">Password</label><input class="input" type="password" id="dp" name="password" autocomplete="current-password"></div></form>',
      footer: '<button class="btn btn-secondary" data-close>Cancel</button><button class="btn btn-danger" type="submit" form="delf">Delete everything</button>',
      onMount(d) {
        const f = $('#delf', d);
        f.onsubmit = async (e) => {
          e.preventDefault();
          try { await api.del('/account', formData(f)); location.href = '/'; } catch (err) { showErrors(f, err); }
        };
      },
    });
  };
}

initShell({ active: 'settings' }).then(render).catch((e) => { if (e.message !== 'redirecting') toastError(e); });
