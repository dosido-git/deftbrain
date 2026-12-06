"""Check every sent prospect page (and earned link) for a link to DeftBrain; fill link_placed + link_checked.

Usage: python3 linkcheck.py [file.csv ...]   (default: all-sent.csv and earned-links.csv)

link_placed: follow | nofollow (rel has nofollow, ugc or sponsored) | removed (was
placed, now gone) | fixed elsewhere (dead_url is off the page, no DeftBrain link)
| blank (not there yet). link_checked: date of the last page
that loaded. A page that fails to load leaves both columns as they were.
"""
import csv, datetime, io, os, re, sys, unicodedata, urllib.request
from urllib.parse import urlparse
from concurrent.futures import ThreadPoolExecutor

OUT = '/Users/SRsr/Desktop/deftbrain/outreach/'
PATHS = sys.argv[1:] or [OUT + 'all-sent.csv', OUT + 'earned-links.csv']
UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36'
A_TAG = re.compile(r'<a\b[^>]*>', re.I | re.S)
HREF = re.compile(r'''href\s*=\s*["']?[^"'\s>]*deftbrain\.com''', re.I)
REL = re.compile(r'''rel\s*=\s*["']?([^"'>]*)''', re.I)
NOFOLLOW = {'nofollow', 'ugc', 'sponsored'}


def placed(html):
    """'follow' if any DeftBrain link is followed, 'nofollow' if all are tagged, '' if none."""
    kinds = []
    for tag in A_TAG.findall(html):
        if HREF.search(tag):
            m = REL.search(tag)
            kinds.append('nofollow' if m and NOFOLLOW & set(m.group(1).lower().split()) else 'follow')
    return 'follow' if 'follow' in kinds else ('nofollow' if kinds else '')


assert placed('<a href="https://deftbrain.com/BillRescue">x</a>') == 'follow'
assert placed("<a rel='nofollow noopener' href='https://www.deftbrain.com/'>x</a>") == 'nofollow'
assert placed('<a href="https://example.com/">x</a>') == ''


def still_dead_linked(html, dead):
    """The page still carries a dead link. Matches the last path segment, so relative
    hrefs count; hand-logged rows (several URLs, prose, no scheme) count if any URL matches,
    and rows with no URL to match are kept."""
    segs = [s for u in re.findall(r'[\w.-]+\.[a-z]{2,}/[^\s;,()]+', dead)
            for s in [urlparse('//' + u.split('://')[-1]).path.rstrip('/').rsplit('/', 1)[-1]] if len(s) > 5]
    return not segs or any(s in html for s in segs)


assert still_dead_linked('<a href="../old-page/">x</a>', 'https://ex.org/a/old-page/')
assert not still_dead_linked('<a href="/new">x</a>', 'https://ex.org/old/old-page/')


def fetch(url):
    try:
        req = urllib.request.Request(url, headers={'User-Agent': UA, 'Accept': 'text/html,*/*'})
        with urllib.request.urlopen(req, timeout=20) as r:
            return r.read(3_000_000).decode('utf-8', 'replace')
    except Exception:
        return None


def mac(s):
    out = []
    for ch in s:
        try: ch.encode('mac_roman'); out.append(ch)
        except UnicodeEncodeError: out.append(unicodedata.normalize('NFKD', ch).encode('ascii', 'ignore').decode() or ' ')
    return ''.join(out)


today = datetime.date.today()
stamp = f'{today.month}/{today.day}/{today:%y}'

if __name__ == '__main__':  # followups.py imports fetch/placed without running the check
    for PATH in PATHS:
        if not os.path.exists(PATH): continue
        rows = list(csv.DictReader(io.StringIO(open(PATH, 'rb').read().decode('mac_roman'), newline='')))
        cols = list(rows[0].keys())
        # Sent log: only rows that were sent and did not bounce. Earned-links log (no 'sent' column): every row.
        todo = [r for r in rows if r['prospect_url'].startswith('http') and ('sent' not in r or (r['sent'].strip() == '1' and r['bounced'].strip() != '1'))]
        pages = sorted({r['prospect_url'] for r in todo})
        with ThreadPoolExecutor(12) as ex:
            html = dict(zip(pages, ex.map(fetch, pages)))

        changed = []
        tally = {'follow': 0, 'nofollow': 0, 'removed': 0, 'fixed elsewhere': 0, 'not yet': 0, 'did not load': 0}
        counted = set()  # a page emailed twice has two rows; count and report it once
        for r in todo:
            url = r['prospect_url']
            first = url not in counted
            counted.add(url)
            h = html[url]
            if h is None:
                if first: tally['did not load'] += 1
                continue
            p = placed(h)
            if not p and r['link_placed'] in ('follow', 'nofollow', 'removed'): p = 'removed'
            # The broken link we reported is gone but no DeftBrain link replaced it.
            if not p and r.get('dead_url', '').strip() and not still_dead_linked(h, r['dead_url']): p = 'fixed elsewhere'
            if p != r['link_placed'] and first: changed.append(f"  {r['link_placed'] or 'none'} -> {p or 'none'}: {url}")
            r['link_placed'], r['link_checked'] = p, stamp
            if first: tally[p or 'not yet'] += 1

        buf = io.StringIO()
        w = csv.DictWriter(buf, fieldnames=cols, lineterminator='\r\n')
        w.writeheader(); w.writerows(rows)
        data = mac(buf.getvalue().rstrip('\r\n')).encode('mac_roman')  # built fully before the file is opened
        open(PATH, 'wb').write(data)
        print(os.path.basename(PATH) + ':', len(pages), 'pages checked:', ', '.join(f'{k} {v}' for k, v in tally.items()))
        if changed: print('\n'.join(changed))
