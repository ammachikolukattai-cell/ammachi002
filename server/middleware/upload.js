import fs from 'fs';
import path from 'path';
import multer from 'multer';

export const UPLOAD_DIR = process.env.VERCEL
  ? path.join('/tmp', 'ammachi-uploads')
  : path.resolve(process.cwd(), 'public', 'uploads');

export function ensureUploadDir() {
  try {
    if (!fs.existsSync(UPLOAD_DIR)) {
      fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    }
  } catch {
    // Serverless environments may be read-only outside /tmp
  }
}

export const ALLOWED_EXT = new Map([
  ['image/jpeg', '.jpg'],
  ['image/png', '.png'],
  ['image/webp', '.webp'],
]);

/**
 * Inspect buffer magic bytes to verify the uploaded file is genuinely a JPG, PNG, or WebP.
 */
export function detectImageMime(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }
  // WebP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

// Memory storage works identically on Vercel serverless and local dev
// so uploads can be pushed directly to Supabase Storage (or returned as a safe data URL fallback).
export const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024, // 5 MB
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_EXT.has(file.mimetype)) {
      return cb(new Error('Unsupported file format. Please upload JPG, PNG, or WebP.'));
    }
    return cb(null, true);
  },
});
