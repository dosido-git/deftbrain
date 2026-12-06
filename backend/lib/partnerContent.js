// Organizations' own edits to their pages and materials (owner, 2026-11-30).
// What can be edited is src/data/partnerEditable.json (the forms read the same
// file). An edit goes live at once; every version is kept so the owner can undo
// one, and the owner is emailed about each change.
const { q } = require('./db');
const { isRealTool } = require('./toolCatalog');
const EDITABLE = require('../../src/data/partnerEditable.json').items;

const clip = (v, max) => String(v ?? '').replace(/\r\n/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, max);
const oneLine = (v, max) => clip(v, max).replace(/\s*\n\s*/g, ' ');
const PHONE_RE = /^[+()\d][\d\s().+-]{5,28}$/;
const HEX_RE = /^#[0-9a-f]{6}$/i;
const CIDR_RE = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\/(?:3[0-2]|[12]?\d))?$|^[0-9a-f:]+(?:\/(?:12[0-8]|1[01]\d|\d?\d))?$/i;

// Hosts a public link may point to: DeftBrain, and the organization's own
// domains (partners.json `domains`, plus each admin's email domain).
const regOf = h => String(h || '').toLowerCase().replace(/^www\./, '');
function linkOk(url, allowed) {
  let u;
  try { u = new URL(url); } catch (_) { return false; }
  if (u.protocol !== 'https:' || u.username || u.password) return false;
  const h = regOf(u.hostname);
  return [...allowed, 'deftbrain.com'].some(d => h === d || h.endsWith(`.${d}`));
}

// What the file's first bytes say it is (the data URI's own label is not trusted).
function imageType(b) {
  if (b.length > 8 && b[0] === 0x89 && b.toString('latin1', 1, 4) === 'PNG') return 'png';
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return null;
}

// An uploaded picture (data URI): type by its bytes, size limit. Returns { src } or { error }.
function picture(v, max) {
  const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(v));
  if (!m) return { error: 'a PNG, JPEG or WebP picture' };
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > max) return { error: `at most ${Math.round(max / 1000)} KB each` };
  if (imageType(buf) !== m[1]) return { error: 'a PNG, JPEG or WebP picture' };
  return { src: `data:image/${m[1]};base64,${buf.toString('base64')}` };
}

// Checks and cleans one item's data. Returns { data } or { error: 'field: why' }.
function clean(item, input, { allowedHosts = [] } = {}) {
  const spec = EDITABLE[item];
  if (!spec) return { error: 'unknown item' };
  const src = input && typeof input === 'object' ? input : {};
  const out = {};
  for (const f of spec.fields) {
    const v = src[f.key];
    if (v === undefined || v === null || v === '') continue;
    switch (f.type) {
      case 'text': out[f.key] = oneLine(v, f.max); break;
      case 'textarea': out[f.key] = clip(v, f.max); break;
      case 'number': {
        const n = Math.floor(Number(v));
        if (!Number.isFinite(n) || n < 0 || n > f.max) return { error: `${f.key}: a number from 0 to ${f.max}` };
        out[f.key] = n; break;
      }
      case 'phone': {
        const p = oneLine(v, 30);
        if (!PHONE_RE.test(p)) return { error: `${f.key}: not a phone number` };
        out[f.key] = p; break;
      }
      case 'color': {
        if (!HEX_RE.test(String(v))) return { error: `${f.key}: a color like #0f5c63` };
        out[f.key] = String(v).toLowerCase(); break;
      }
      case 'lines': {
        const lines = (Array.isArray(v) ? v : String(v).split('\n')).map(l => oneLine(l, f.lineMax)).filter(Boolean);
        if (lines.length > f.max) return { error: `${f.key}: at most ${f.max} lines` };
        out[f.key] = lines; break;
      }
      case 'cidrs': {
        const list = (Array.isArray(v) ? v : String(v).split(/[\s,]+/)).map(s => s.trim()).filter(Boolean);
        if (list.length > f.max) return { error: `${f.key}: at most ${f.max} ranges` };
        const bad = list.find(s => !CIDR_RE.test(s));
        if (bad) return { error: `${f.key}: "${bad.slice(0, 40)}" is not an IP range` };
        out[f.key] = list; break;
      }
      case 'tools': {
        const ids = [...new Set((Array.isArray(v) ? v : []).map(String))];
        if (ids.length > f.max) return { error: `${f.key}: at most ${f.max} tools` };
        if (ids.some(id => !isRealTool(id))) return { error: `${f.key}: unknown tool` };
        out[f.key] = ids; break;
      }
      case 'contacts': {
        const list = Array.isArray(v) ? v : [];
        if (list.length > f.max) return { error: `${f.key}: at most ${f.max}` };
        const rows = [];
        for (const c of list) {
          const row = { label: oneLine(c && c.label, 120) };
          if (!row.label) continue;
          if (c.phone) { row.phone = oneLine(c.phone, 30); if (!PHONE_RE.test(row.phone)) return { error: `${f.key}: "${row.phone}" is not a phone number` }; }
          if (c.url) {
            row.url = oneLine(c.url, 300);
            if (spec.public && !linkOk(row.url, allowedHosts)) return { error: `${f.key}: links must start with https:// and go to your own website or DeftBrain` };
            if (c.urlText) row.urlText = oneLine(c.urlText, 40);
          }
          if (c.hours) row.hours = oneLine(c.hours, 40);
          if (!row.phone && !row.url) return { error: `${f.key}: each one needs a phone number or a link` };
          rows.push(row);
        }
        out[f.key] = rows; break;
      }
      case 'link': {
        const u = oneLine(v, 300);
        if (spec.public ? !linkOk(u, allowedHosts) : !/^https:\/\//.test(u)) return { error: `${f.key}: must start with https:// and go to your own website` };
        out[f.key] = u; break;
      }
      case 'image': {
        // Only an upload (a data URI) is kept; the default logo's path comes back unchanged and is skipped.
        if (!/^data:/.test(String(v))) break;
        const r = picture(v, f.max);
        if (r.error) return { error: `${f.key}: ${r.error}` };
        out[f.key] = r.src; break;
      }
      case 'badges': {
        // Pictures for the footer (insurance marks, funders, social): an upload or one of DeftBrain's own files.
        const list = Array.isArray(v) ? v : [];
        if (list.length > f.max) return { error: `${f.key}: at most ${f.max}` };
        const rows = [];
        for (const b of list) {
          if (!b || !b.src) continue;
          let src = String(b.src);
          if (/^data:/.test(src)) { const r = picture(src, f.each); if (r.error) return { error: `${f.key}: ${r.error}` }; src = r.src; }
          else if (!/^\/partners\/[a-z0-9-]+\.(svg|png)$/.test(src)) return { error: `${f.key}: upload a picture` };
          const row = { src, alt: oneLine(b.alt, 80) };
          if (!row.alt) return { error: `${f.key}: describe each picture in a few words` };
          // Badges point to the issuer (ncua.gov, a funder's site), so any https link; the page opens it with noopener.
          if (b.url) { row.url = oneLine(b.url, 300); if (!/^https:\/\/[^\s/]+\.[^\s]+$/.test(row.url)) return { error: `${f.key}: links must start with https://` }; }
          rows.push(row);
        }
        out[f.key] = rows; break;
      }
      default: return { error: `${f.key}: unknown field type` };
    }
  }
  return { data: out };
}

async function readAll(partnerId, { publicOnly = false } = {}) {
  const r = await q('SELECT item, data, version, updated_by, updated_at FROM partner_content WHERE partner_id = $1', [partnerId]);
  const out = {};
  for (const row of r.rows) {
    if (publicOnly && !(EDITABLE[row.item] && EDITABLE[row.item].public)) continue;
    out[row.item] = publicOnly ? row.data : { data: row.data, version: row.version, updatedBy: row.updated_by, updatedAt: row.updated_at };
  }
  return out;
}

// Saves a new version (data null = back to DeftBrain's default). History keeps every version.
async function save(partnerId, item, data, by) {
  const cur = await q('SELECT version FROM partner_content_history WHERE partner_id = $1 AND item = $2 ORDER BY version DESC LIMIT 1', [partnerId, item]);
  const version = (cur.rows[0] ? cur.rows[0].version : 0) + 1;
  await q('INSERT INTO partner_content_history (partner_id, item, data, version, updated_by) VALUES ($1, $2, $3, $4, $5)', [partnerId, item, data === null ? null : JSON.stringify(data), version, by]);
  if (data === null) await q('DELETE FROM partner_content WHERE partner_id = $1 AND item = $2', [partnerId, item]);
  else {
    await q(`INSERT INTO partner_content (partner_id, item, data, version, updated_by, updated_at) VALUES ($1, $2, $3, $4, $5, now())
      ON CONFLICT (partner_id, item) DO UPDATE SET data = EXCLUDED.data, version = EXCLUDED.version, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [partnerId, item, JSON.stringify(data), version, by]);
  }
  return version;
}

// The newest version, kept or reset (a reset leaves no partner_content row).
// shortcut: check-then-save is not atomic; two saves in the same instant both
// land (history keeps both). Fine for a few admins per organization.
async function latest(partnerId, item) {
  const r = await q('SELECT version, updated_by, updated_at FROM partner_content_history WHERE partner_id = $1 AND item = $2 ORDER BY version DESC LIMIT 1', [partnerId, item]);
  return r.rows[0] || null;
}

// The same for every item, for the Admin page: what an editor starts from.
async function latestAll(partnerId) {
  const r = await q(`SELECT DISTINCT ON (item) item, version, updated_by, updated_at FROM partner_content_history
    WHERE partner_id = $1 ORDER BY item, version DESC`, [partnerId]);
  return Object.fromEntries(r.rows.map(x => [x.item, { version: x.version, by: x.updated_by, at: x.updated_at }]));
}

async function history(partnerId, item) {
  const r = await q('SELECT version, data, updated_by, updated_at FROM partner_content_history WHERE partner_id = $1 AND item = $2 ORDER BY version DESC LIMIT 50', [partnerId, item]);
  return r.rows;
}

// Puts an earlier version back (owner's undo), as a new version.
async function restore(partnerId, item, version, by) {
  const r = await q('SELECT data FROM partner_content_history WHERE partner_id = $1 AND item = $2 AND version = $3', [partnerId, item, version]);
  if (!r.rows[0]) return null;
  return save(partnerId, item, r.rows[0].data, by);
}

// A partner record with its own partner-page edit laid over it (the funder
// page's header and footer). Mirrors applyOwn in src/hooks/usePartnerContent.js.
function applyOwnPage(partner, page) {
  const out = { ...partner };
  for (const k of ['tools', 'logo', 'tagline', 'website', 'closed', 'hoursHeading', 'address', 'accent', 'accent2']) if (page[k] !== undefined) out[k] = page[k];
  if (page.serviceLabel || page.servicePhone) out.serviceLine = { label: page.serviceLabel || (partner.serviceLine || {}).label || 'Call us', phone: page.servicePhone || (partner.serviceLine || {}).phone || '' };
  return out;
}

module.exports = { applyOwnPage, clean, readAll, save, latest, latestAll, history, restore, linkOk, EDITABLE };
