"""Pick sites for the twice-weekly broken-link scan: harvested once, no dead link found on
their first 20 or so topic pages, but more pages left to read.

Usage: python3 weekly_pick.py [N=1500] > weekly.tsv
then:  node harvest.mjs weekly.tsv extra-weekly-YYYY-MM-DD.jsonl --workers 24 --from 20 --pages 25
Needs no state file: a scanned site has a second line in an extra-*.jsonl, so it is never picked again.
"""
import collections, glob, json, os, sys

os.chdir(os.path.dirname(os.path.abspath(__file__)))
N = int(sys.argv[1]) if len(sys.argv) > 1 else 1500
scans, best, skip = collections.Counter(), {}, set()
for f in glob.glob('extra-*.jsonl') + ['results.jsonl', 'districts.jsonl', 'gov.jsonl', 'gov2.jsonl']:
    if 'intl' in f: continue
    for line in open(f):
        x = json.loads(line)
        s = x.get('site')
        if 'weekly' in f: skip.add(s)
        scans[s] += 1
        if x.get('status') == 'nohit':
            if x.get('pages', 0) >= 20: best[s] = x
        elif x.get('status') in ('prospect', 'noemail', 'known'): skip.add(s)
pool = [x for s, x in best.items() if s not in skip and scans[s] == 1]
# Sites that had on-topic outside links the first time give 10%+ hits on a deeper read, against 2% for the rest (Dec 2026).
pool.sort(key=lambda x: (-x.get('checked', 0), x['site']))
for x in pool[:N]: print(x['org'], x['site'], x.get('type') or '', sep='\t')
print(f'{len(pool)} sites left before this run', file=sys.stderr)
