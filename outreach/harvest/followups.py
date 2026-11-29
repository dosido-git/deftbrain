"""Build the one follow-up wave from outreach/all-sent.csv.

Usage: python3 followups.py [min_days=7]
Writes outreach/followups-YYYY-MM-DD.csv (export.COLS, like every prospect file; UTF-8, CRLF, no trailing newline).

Keeps a row only if: sent, not bounced, no reply or outcome note, no link placed,
not already followed up, sent at least min_days ago, one row per address, and the
page still links to the dead URL (re-fetched now; pages that fail to load are kept).
Subject becomes "Re: <original subject>"; followup_date is set to today.
"""
import csv, datetime, io, re, sys
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urlparse

from export import COLS, segment
from linkcheck import fetch, placed

OUT = '/Users/SRsr/Desktop/deftbrain/outreach/'
min_days = int(sys.argv[1]) if len(sys.argv) > 1 else 7
today = datetime.date.today()
stamp = f'{today.month}/{today.day}/{today:%y}'


def sent_on(s):
    m, d, y = (int(p) for p in s.split('/'))
    return datetime.date(2000 + y if y < 100 else y, m, d)


def still_dead_linked(html, dead):
    """The page still carries a dead link. Matches the last path segment, so relative
    hrefs count; hand-logged rows (several URLs, prose, no scheme) count if any URL matches,
    and rows with no URL to match are kept."""
    segs = [s for u in re.findall(r'[\w.-]+\.[a-z]{2,}/[^\s;,()]+', dead)
            for s in [urlparse('//' + u.split('://')[-1]).path.rstrip('/').rsplit('/', 1)[-1]] if len(s) > 5]
    return not segs or any(s in html for s in segs)


assert still_dead_linked('<a href="../old-page/">x</a>', 'https://ex.org/a/old-page/')
assert not still_dead_linked('<a href="/new">x</a>', 'https://ex.org/old/old-page/')
assert still_dead_linked('<a href="x">', 'hud.gov/states/ohio/renting/tenantrights and 4 other retired HUD pages') is False
assert still_dead_linked('', 'retired HUD page')


raw = open(OUT + 'all-sent.csv', 'rb').read()
try: text = raw.decode('utf-8')
except UnicodeDecodeError: text = raw.decode('mac_roman')  # FileMaker exports may still be Mac Roman
rows = list(csv.DictReader(io.StringIO(text, newline='')))
seen, todo = set(), []
for r in rows:
    to = r['To'].strip().lower()
    if (r['sent'].strip() != '1' or r['bounced'].strip() == '1' or r['replied'].strip()
            or r['outcome'].strip() or r['link_placed'].strip() or r['followup_date'].strip()
            or not to or to in seen or not r['date_sent'].strip()
            or (today - sent_on(r['date_sent'])).days < min_days):
        continue
    seen.add(to); todo.append(r)

pages = sorted({r['prospect_url'] for r in todo})
with ThreadPoolExecutor(12) as ex:
    html = dict(zip(pages, ex.map(fetch, pages)))

keep, fixed, linked, unloaded = [], 0, 0, 0
for r in todo:
    h = html[r['prospect_url']]
    if h is None: unloaded += 1
    elif placed(h): linked += 1; continue
    elif not still_dead_linked(h, r['dead_url']): fixed += 1; continue
    keep.append({**{c: r.get(c, '') for c in COLS}, 'Subject': 'Re: ' + r['Subject'].removeprefix('Re: '),
                 'followup_date': stamp, 'sent': '', 'ps_segment': segment(r['To']),
                 'offer_desc': r['offer_desc'] or ("Renter's Deposit Saver" if 'RentersDepositSaver' in r['replacement_deftbrain']
                                                   else 'our free state-by-state table of security deposit rules')})

buf = io.StringIO()
w = csv.DictWriter(buf, fieldnames=COLS, lineterminator='\r\n', restval='')
w.writeheader(); w.writerows(keep)
data = (buf.getvalue().rstrip('\r\n')).encode('utf-8')  # built fully before the file is opened
path = OUT + f'followups-{today:%Y-%m-%d}.csv'
open(path, 'wb').write(data)
print(f'{len(keep)} follow-ups -> {path}  (skipped: {fixed} dead link gone, {linked} already link to us; '
      f'{unloaded} pages did not load, kept)')
