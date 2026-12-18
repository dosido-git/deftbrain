"""Turn web-search results into new sites for harvest.mjs.

Usage: python3 search_sites.py urls.txt > search.tsv     (one result URL per line)
Keeps one line per organization, and only organizations no earlier scan or outreach file has seen.
"""
import glob, json, os, sys
from urllib.parse import urlparse

os.chdir(os.path.dirname(os.path.abspath(__file__)))
from export import reg
from invite_check import known_hosts

SKIP = {'wikipedia.org', 'medium.com', 'substack.com', 'amazon.com', 'youtube.com', 'reddit.com', 'facebook.com', 'linkedin.com', 'signnow.com', 'wsimg.com', 'google.com'}
seen = known_hosts() | SKIP
for f in glob.glob('*.jsonl'):
    if f.startswith('partners'): continue
    for line in open(f):
        s = json.loads(line).get('site') or ''
        try: seen.add(reg(urlparse(s if '//' in s else '//' + s).hostname))
        except ValueError: pass  # a malformed site address in an old list
n = 0
for u in open(sys.argv[1]):
    h = urlparse(u.strip()).hostname
    if not h or reg(h) in seen: continue
    seen.add(reg(h)); n += 1
    print(reg(h), 'https://' + h, 'search', sep='\t')
print(n, 'new sites', file=sys.stderr)
