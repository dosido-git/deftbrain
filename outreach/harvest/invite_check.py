"""Check candidate "suggest a resource" pages before they go in a partner web-form batch.

Usage: python3 invite_check.py urls.txt      (one URL per line)
Per page: KNOWN (organization already in any outreach file), the invitation wording, followed and
nofollow outside links, noindex, forms and form links, emails, and links that look like a submission page.
"""
import csv, glob, html as H, os, re, sys
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urljoin, urlparse

HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
from export import read_csv_text, reg
from linkcheck import fetch

OUT = os.path.dirname(HERE)
INVITE = re.compile(r"(suggest|submit|recommend|share|add|send)\w*\s+(us\s+)?(a|an|your|any|other|another|new|additional)?\s*(\w+\s+)?(resource|link|website|tool|listing)s?\b"
                    r"|know (of )?(a|any|another|other|an)\b[^.?!<]{0,40}(resource|site|tool|organi[sz]ation)"
                    r"|(miss(ed|ing)|should (be )?(add|includ|list))[^.?!<]{0,40}(resource|link|site)?|resources?[^.?!<]{0,40}(miss(ed|ing)|should (be )?(add|includ|list))", re.I)
SUBMIT = re.compile(r'(submit|suggest|add|recommend|share)[-_ /]?(a|your|an)?[-_ ]?(new|missing)?[-_ ]?(resource|link|listing|tool|site)|forms\.gle|docs\.google\.com/forms|jotform|wufoo|typeform|airtable\.com|formstack|tfaforms|cognitoforms|/contact', re.I)
SOCIAL = re.compile(r'facebook|twitter|x\.com|linkedin|instagram|youtube|youtu\.be|pinterest|tiktok|google\.|apple\.com|wordpress|squarespace|wix')

assert INVITE.search("Know a Resource We're Missing?") and INVITE.search('Submit a Resource')
assert INVITE.search('If you know of a resource that should be added') and not INVITE.search('Our resources are free')


def known_hosts():
    """Registrable domains of every page, form and address in every outreach file, sent or not."""
    hosts = {reg(l.strip()) for l in open(os.path.join(HERE, 'known_hosts.txt')) if l.strip()}
    for f in glob.glob(OUT + '/*.csv') + glob.glob(OUT + '/archive/*.csv') + glob.glob(OUT + '/archive/*/*.csv'):
        t = read_csv_text(f)
        hosts |= {reg(h) for h in re.findall(r'https?://([\w.-]+)', t)} if 'new-prospects' not in f and 'all-sent' not in f else set()
        hosts |= {reg(h) for h in re.findall(r'@([\w-]+(?:\.[\w-]+)+)', t)}
        for r in csv.DictReader(t.splitlines()):
            for k in ('prospect_url', 'form_url'):
                if (r.get(k) or '').startswith('http'): hosts.add(reg(urlparse(r[k]).hostname))
    return hosts - {'gmail.com', 'google.com', 'forms.gle', 'jotform.com', 'wufoo.com', 'airtable.com', 'typeform.com'}


def check(url):
    page = fetch(url)
    if page is None: return url, None
    mine = reg(urlparse(url).hostname); out = {'follow': set(), 'nofollow': set()}; sub = {}
    for tag, text in re.findall(r'(<a\b[^>]*>)(.*?)</a>', page, re.I | re.S):
        m = re.search(r'href\s*=\s*["\']([^"\'#][^"\']*)', tag)
        if not m: continue
        u = urljoin(url, H.unescape(m[1].strip())); h = urlparse(u).hostname or ''
        text = ' '.join(re.sub(r'<[^>]+>', ' ', text).split())[:60]
        if SUBMIT.search(u) or INVITE.search(text): sub[u] = text
        if h and reg(h) != mine and not SOCIAL.search(h):
            rel = re.search(r'rel\s*=\s*["\']([^"\']*)', tag, re.I)
            out['nofollow' if rel and re.search('nofollow|ugc|sponsored', rel[1], re.I) else 'follow'].add(reg(h))
    body = re.sub(r'(?is)<(script|style|svg|noscript)\b.*?</\1>', ' ', page)
    text = ' '.join(H.unescape(re.sub(r'<[^>]+>', ' ', body)).split())
    quotes = []
    for m in INVITE.finditer(text):
        q = text[max(0, m.start() - 70):m.end() + 130]
        if not quotes or q[:60] not in quotes[-1]: quotes.append(q)
    return url, {'title': ' '.join((re.search(r'<title[^>]*>(.*?)</title>', page, re.I | re.S) or ['', ''])[1].split())[:90],
                 'noindex': bool(re.search(r'<meta[^>]+robots[^>]+noindex', page, re.I)), 'follow': out['follow'], 'nofollow': len(out['nofollow']),
                 'forms': len(re.findall(r'<form\b', page, re.I)), 'quotes': quotes[:4], 'submit': list(sub.items())[:8],
                 'emails': sorted(set(re.findall(r'[\w.+-]+@[\w-]+\.[\w.-]*[a-z]', text)))[:4], 'text': text}


if __name__ == '__main__':
    known = known_hosts()
    urls = list(dict.fromkeys(l.strip() for l in open(sys.argv[1]) if l.strip()))
    fresh = [u for u in urls if reg(urlparse(u).hostname) not in known]
    for u in urls:
        if u not in fresh: print('KNOWN', u)
    with ThreadPoolExecutor(16) as ex:
        for u, r in ex.map(check, fresh):
            if r is None: print('\nDID NOT LOAD', u); continue
            print(f"\n## {u}\n{r['title']}{'  NOINDEX' if r['noindex'] else ''} | followed sites {len(r['follow'])}: {', '.join(sorted(r['follow'])[:14])} | nofollow {r['nofollow']} | forms {r['forms']} | {r['emails']}")
            for q in r['quotes']: print('  >', q)
            for s, t in r['submit']: print('  ->', t, s)
