import { api } from './api.js';
import { BRAND_MARK } from './icons.js';
import { $, esc, formData, showErrors, busy, params, themeButton, wireThemeButtons } from './ui.js';
import { slideshow, startSlideshows } from './photos.js';

const isRegister = location.pathname.includes('register');

function safeNext() {
  const n = params().get('next') || '';
  return n.startsWith('/') && !n.startsWith('//') ? n : null;
}

(async () => {
  const me = await api.get('/auth/me').catch(() => ({ user: null }));
  if (me.user) {
    location.replace(safeNext() || '/pages/dashboard.html');
    return;
  }
  const next = safeNext();
  const nextQ = next ? `?next=${encodeURIComponent(next)}` : '';
  $('#app').outerHTML = `
  <div class="auth-page">
    <section class="auth-art scrim-bottom" aria-hidden="true">
      ${slideshow(isRegister ? ['community', 'hero', 'couples'] : ['hero', 'couples-2', 'friends-2'], { sizes: '(min-width: 860px) 50vw, 100vw' })}
      <a class="brand" href="/">${BRAND_MARK}<span class="brand-name">Kindred</span></a>
      <div style="flex:1"></div>
      <blockquote>${isRegister ? 'Let’s make staying connected easier.' : 'Welcome back. Who’s on your mind today?'}</blockquote>
      <p class="art-extra">A private place to remember the people who matter — and gentle nudges to reach out when life gets busy.</p>
    </section>
    <main class="auth-form-wrap" id="main">
      <form class="auth-form" id="auth-form" novalidate>
        <div style="display:flex;justify-content:flex-end">${themeButton()}</div>
        <h1>${isRegister ? 'Create your account' : 'Sign in'}</h1>
        <p class="muted">${isRegister ? 'It takes less than a minute.' : 'Good to see you again.'}</p>
        ${isRegister ? `<div class="field"><label for="name">Your name</label><input class="input" id="name" name="name" autocomplete="name" required maxlength="100"></div>` : ''}
        <div class="field"><label for="email">Email</label><input class="input" id="email" name="email" type="email" autocomplete="email" required></div>
        <div class="field"><label for="password">Password</label>
          <input class="input" id="password" name="password" type="password" autocomplete="${isRegister ? 'new-password' : 'current-password'}" required minlength="${isRegister ? 8 : 1}">
          ${isRegister ? '<p class="hint">At least 8 characters.</p>' : ''}
          <label class="check"><input type="checkbox" id="show-pw"><span>Show password</span></label></div>
        <button class="btn btn-primary btn-block" type="submit">${isRegister ? 'Create account' : 'Sign in'}</button>
        <p style="margin-top:var(--space-5)">${isRegister ? `Already have an account? <a href="/login.html${nextQ}">Sign in</a>` : `New to Kindred? <a href="/register.html${nextQ}">Create an account</a>`}</p>
        <p class="subtle">Just joining a game? <a href="/join.html">Join without an account</a>.</p>
      </form>
    </main>
  </div>`;

  wireThemeButtons();
  startSlideshows();
  $('#show-pw').addEventListener('change', (e) => { $('#password').type = e.target.checked ? 'text' : 'password'; });
  const form = $('#auth-form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = formData(form);
    delete data[''];
    const errors = {};
    if (isRegister && !data.name.trim()) errors.name = 'Please enter your name.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email.trim())) errors.email = 'Please enter a valid email address.';
    if (isRegister && data.password.length < 8) errors.password = 'Passwords need at least 8 characters.';
    if (!isRegister && !data.password) errors.password = 'Please enter your password.';
    if (Object.keys(errors).length) return showErrors(form, { details: { fields: errors } });
    if (isRegister) data.timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    await busy(form.querySelector('button[type=submit]'), async () => {
      try {
        const { user } = await api.post(isRegister ? '/auth/register' : '/auth/login', data);
        location.href = !user.onboarding_completed ? '/onboarding.html' : next || '/pages/dashboard.html';
      } catch (err) {
        showErrors(form, err);
      }
    });
  });
  void esc;
})();
