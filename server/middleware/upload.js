'use strict';
/**
 * Safe image uploads: memory buffer -> magic-byte check -> random filename in uploads/<userId>/.
 * Files are served only to their owner through GET /media/:userId/:file.
 */
const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const config = require('../config/env');
const { badRequest } = require('../utils/errors');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.maxUploadBytes, files: 1 },
});

function detectImageType(buf) {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP') return 'webp';
  if (buf.slice(0, 6).toString('ascii') === 'GIF87a' || buf.slice(0, 6).toString('ascii') === 'GIF89a') return 'gif';
  return null;
}

/** Persist req.file (if any) and return its public media path, or null. */
async function saveImage(file, userId) {
  if (!file) return null;
  const ext = detectImageType(file.buffer);
  if (!ext) throw badRequest('Please choose a JPG, PNG, WebP or GIF image.');
  const dir = path.join(config.uploadDir, String(userId));
  await fs.mkdir(dir, { recursive: true });
  const name = `${crypto.randomBytes(16).toString('hex')}.${ext}`;
  await fs.writeFile(path.join(dir, name), file.buffer, { mode: 0o640 });
  return `/media/${userId}/${name}`;
}

async function deleteImage(mediaPath, userId) {
  if (!mediaPath) return;
  const m = /^\/media\/(\d+)\/([a-f0-9]{32}\.(?:jpg|png|webp|gif))$/.exec(mediaPath);
  if (!m || Number(m[1]) !== Number(userId)) return;
  await fs.unlink(path.join(config.uploadDir, m[1], m[2])).catch(() => {});
}

module.exports = { singleImage: (field) => upload.single(field), saveImage, deleteImage };
