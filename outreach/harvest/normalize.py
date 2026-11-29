"""Give every undelivered prospect file the same columns (export.COLS, in order) and
recompute ps_segment with the current rule. Owner format: UTF-8, CRLF, no trailing newline.
Usage: python3 normalize.py [file.csv ...]   (default: outreach/new-prospects-*.csv, followups-*.csv)"""
import csv, glob, io, sys
from export import COLS, fold, read_csv_text, segment

OUT = '/Users/SRsr/Desktop/deftbrain/outreach/'
for path in sys.argv[1:] or sorted(glob.glob(OUT + 'new-prospects-*.csv') + glob.glob(OUT + 'followups-*.csv')):
    rows = list(csv.DictReader(io.StringIO(read_csv_text(path), newline='')))
    if not rows: continue
    changed = sum(r.get('ps_segment', '') != segment(r['To']) for r in rows if r['To'].strip())
    for r in rows:
        r['ps_segment'] = segment(r['To']) if r['To'].strip() else r.get('ps_segment', '')
    buf = io.StringIO()
    w = csv.DictWriter(buf, fieldnames=COLS, lineterminator='\r\n', restval='', extrasaction='raise')
    w.writeheader(); w.writerows({k: fold(v) if isinstance(v, str) else v for k, v in r.items()} for r in rows)
    data = buf.getvalue().rstrip('\r\n').encode('utf-8')  # built fully before the file is opened
    open(path, 'wb').write(data)
    print(f'{path.rsplit("/", 1)[-1]}: {len(rows)} rows, ps_segment set/changed on {changed}')
