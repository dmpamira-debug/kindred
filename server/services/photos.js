'use strict';
/**
 * App photography, served from client/assets/photos (no external image services).
 *
 * The app asks for /photos/<slot>?w=<width>. Each slot (where a photo appears) points to one photo file;
 * several slots can share a photo. Files are named <photo>-480.jpg and <photo>-960.jpg.
 *
 * To change a photo: replace the two files for that photo (same names), or add a new photo's files and point a
 * slot at it in SLOTS below. Use portrait or landscape JPEGs at least 960px wide if you can.
 */
const fs = require('fs');
const path = require('path');

const PHOTO_DIR = path.resolve(process.env.PHOTO_DIR || path.join(__dirname, '..', '..', 'client', 'assets', 'photos'));
const WIDTHS = [480, 960];

// Slot used by the app  ->  photo file name (without size).
const SLOTS = {
  hero: 'gathering', // Home slideshow, landing, sign-in
  family: 'gathering',
  'family-2': 'video-call',
  friends: 'friends-circle',
  'friends-2': 'cards',
  couples: 'picnic',
  'couples-2': 'chess',
  colleagues: 'phone-call',
  'colleagues-2': 'sofa',
  faith: 'gathering', // no faith-specific photo yet: add one and point these three slots at it
  'faith-2': 'friends-circle',
  'faith-3': 'video-call',
  memories: 'picnic',
  community: 'friends-circle',
};

function fileFor(slot, w) {
  const base = SLOTS[slot];
  // Requested size first, then the nearest other size that exists.
  const order = [...WIDTHS].sort((a, b) => Math.abs(a - w) - Math.abs(b - w) || b - a);
  for (const size of order) {
    const file = path.join(PHOTO_DIR, `${base}-${size}.jpg`);
    if (fs.existsSync(file)) return file;
  }
  return null;
}

/** Express handler for GET /photos/:key */
function serve(req, res) {
  const slot = req.params.key;
  if (!Object.prototype.hasOwnProperty.call(SLOTS, slot)) return res.status(404).end();
  const w = Number(req.query.w) || 960;
  const file = fileFor(slot, w);
  if (!file) return res.status(404).end();
  res.set('Cache-Control', 'public, max-age=86400');
  return res.sendFile(file);
}

module.exports = { SLOTS, WIDTHS, PHOTO_DIR, serve };
