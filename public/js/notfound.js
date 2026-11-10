import { emptyHtml, $ } from './ui.js';

$('#app').outerHTML = `<main class="landing" id="main">${emptyHtml({
  iconName: 'search', title: 'We couldn’t find that page',
  text: 'The link may be old or mistyped.', action: '<a class="btn btn-primary" href="./">Go to Kindred</a>',
})}</main>`;
