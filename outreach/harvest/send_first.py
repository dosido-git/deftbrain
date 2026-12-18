"""Write a short "send these first" list from prospects already in the queue.

Usage: python3 send_first.py out.csv urls.txt   (urls.txt: prospect_url per line, best first)
Rows are copied unchanged from outreach/new-prospects-*.csv, so they may already be in
FileMaker: the list says what to send next, not what to import. Skips anyone in all-sent.csv.
"""
import csv, glob, io, os, sys
from export import COLS, read_csv_text

def pick(urls, queue, sent):
    by = {r['prospect_url']: r for r in queue}
    return [by[u] for u in urls if u in by and by[u]['To'].lower() not in sent], [u for u in urls if u not in by]

_q = [{'prospect_url': 'a', 'To': 'X@y.org'}, {'prospect_url': 'b', 'To': 'z@y.org'}]
assert pick(['b', 'a', 'c'], _q, {'x@y.org'}) == ([_q[1]], ['c'])

if __name__ == '__main__':
    out, src = sys.argv[1:]
    if os.path.exists(out): sys.exit(out + ' exists; not overwriting')
    rd = lambda p: list(csv.DictReader(io.StringIO(read_csv_text(p), newline='')))
    queue = [r for p in sorted(glob.glob('../new-prospects-*.csv')) if 'HOLD' not in p for r in rd(p)]
    sent = {r['To'].lower() for r in rd('../all-sent.csv')}
    rows, missing = pick([u.strip() for u in open(src) if u.strip()], queue, sent)
    buf = io.StringIO()
    w = csv.DictWriter(buf, COLS, extrasaction='ignore', lineterminator='\r\n'); w.writeheader(); w.writerows(rows)
    open(out, 'w', encoding='utf-8', newline='').write(buf.getvalue().rstrip('\r\n'))
    print(len(rows), 'written;', len(missing), 'not in the queue', missing)
