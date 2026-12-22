export function sanitizeText(value, maxLen = 500) {
  if (value === null || value === undefined) return '';
  return String(value).replace(/\u0000/g, '').trim().slice(0, maxLen);
}

export function isValidPhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  return digits.length >= 10 && digits.length <= 15;
}

export function normalizePhone(phone) {
  return String(phone || '').replace(/[^\d+]/g, '').slice(0, 20);
}

export function isValidEmail(email) {
  if (!email) return true; // optional in most forms
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email).trim());
}

const SAFE_IMAGE_DATA_URL_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/i;

export function isSafeImageDataUrl(url) {
  if (!url) return false;
  const trimmed = String(url).trim();
  return trimmed.length <= 2_000_000 && SAFE_IMAGE_DATA_URL_RE.test(trimmed);
}

export function isSafeUrl(url) {
  if (!url) return true;
  const trimmed = String(url).trim();
  if (isSafeImageDataUrl(trimmed)) return true;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function slugify(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100) || `item-${Date.now()}`;
}

export function toPositiveNumber(val, fallback = 0) {
  const num = Number(val);
  if (!Number.isFinite(num) || num < 0) return fallback;
  return Math.round(num * 100) / 100;
}

export function toPositiveInt(val, fallback = 1, max = 100) {
  const num = Number.parseInt(val, 10);
  if (!Number.isFinite(num) || num < 1) return fallback;
  return Math.min(num, max);
}

export function toBoolInt(val) {
  return val === true || val === 1 || val === '1' || val === 'true' ? 1 : 0;
}

export function validateCoord(val, min, max, fallback) {
  const num = Number(val);
  if (!Number.isFinite(num) || num < min || num > max) return fallback;
  return Math.round(num * 1000000) / 1000000;
}

export const ORDER_STATUSES = [
  'Placed',
  'Preparing',
  'Out for Delivery',
  'Delivered',
  'Cancelled',
];

export function formatCsvCell(value) {
  const str = String(value ?? '');
  const escaped = str.replace(/"/g, '""');
  // Prefix potential formula chars for spreadsheet safety
  const safe = /^[=+\-@\t\r]/.test(escaped) ? `'${escaped}` : escaped;
  return `"${safe}"`;
}
