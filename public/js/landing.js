import { api } from './api.js';
import { BRAND_MARK, icon } from './icons.js';
import { $, esc, themeButton, wireThemeButtons } from './ui.js';
import { photo, slideshow, startSlideshows } from './photos.js';

const HERO = ['hero', 'friends', 'couples', 'friends-2', 'couples-2', 'family-2'];
const FEATURES = [
  { key: 'family-2', title: 'Your people, in one place', text: 'Family, friends, your partner, colleagues and church friends, with notes, memories and dates only you can see.' },
  { key: 'couples', title: 'Gentle ideas to reach out', text: 'Choose how often you’d like to talk with each person. Kindred suggests who to contact when you usually have time.' },
  { key: 'friends-2', title: 'Games for real time together', text: 'Conversation games, Bible trivia and icebreakers. Friends join from their phones with a QR code.' },
];

(async () => {
  const me = await api.get('/auth/me').catch(() => ({ user: null }));
  if (me.user) {
    location.replace(me.user.onboarding_completed ? 'dashboard.html' : 'onboarding.html');
    return;
  }
  $('#app').outerHTML = `
  <div class="landing">
    <header class="landing-nav">
      <a class="brand" href="./">${BRAND_MARK}<span class="brand-name">Kindred</span></a>
      <nav class="btn-row" aria-label="Account">
        ${themeButton()}
        <a class="btn btn-quiet" href="join.html">Join a game</a>
        <a class="btn btn-secondary btn-sm" href="login.html">Sign in</a>
      </nav>
    </header>
    <main id="main" class="landing-hero">
      <div class="landing-copy reveal">
        <p class="eyebrow">A personal space for meaningful relationships</p>
        <h1 class="display">Your people. <em>Your moments.</em> Your connections.</h1>
        <p class="lead">Life gets busy. Kindred remembers birthdays and the things people told you, then suggests a good moment to reach out. No guilt, no scores — and it never messages anyone for you.</p>
        <div class="btn-row"><a class="btn btn-primary btn-lg" href="register.html">Create your free account</a><a class="btn btn-secondary btn-lg" href="login.html">I have an account</a></div>
      </div>
      <div class="landing-media">${slideshow(HERO, { sizes: '(min-width: 960px) 50vw, 100vw' })}
        <div class="landing-note n1" aria-hidden="true"><span class="ln-icon">${icon('cake')}</span><span><strong>A birthday is coming up</strong><span>A short call would make their day.</span></span></div>
        <div class="landing-note n2" aria-hidden="true"><span class="ln-icon">${icon('chat')}</span><span><strong>Ask how the interview went</strong><span>From a moment you saved</span></span></div>
      </div>
    </main>
  </div>
  <section class="landing-features" aria-label="What Kindred does">
    ${FEATURES.map((f) => `<div class="tile scrim-bottom">${photo(f.key, { sizes: '(min-width: 900px) 33vw, 100vw' })}
      <div class="tile-label"><strong>${esc(f.title)}</strong><p>${esc(f.text)}</p></div></div>`).join('')}
  </section>
  <footer class="footer">Kindred works with the apps you already use. Your notes and memories are private to you.</footer>`;
  wireThemeButtons();
  startSlideshows();
})();
