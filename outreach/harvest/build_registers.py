"""UK Charity Commission + ACNC registers -> uk-reg.tsv / au-reg.tsv (arg nz: NZ Charities Services OData pages -> nz-reg.tsv; arg schools: NCES CCD school directory -> schools.tsv; arg irs: irs-raw.tsv -> irs-reg.tsv) (name, site, type), biggest income first,
one row per registrable domain, skipping domains any earlier scan covered."""
import csv, glob, json, re, sys
csv.field_size_limit(10**9)
SLD = re.compile(r'^(ac|co|com|org|net|gov|govt|edu|nhs|ltd|plc|sch|police|mod|gc|nsw|vic|qld|tas|act|health|school|iwi|maori|parliament|asn|id|csiro|mil|on|bc|ab|qc|ns|nb|mb|sk|web|nic)$')
def reg(h):  # same rule as export.py reg()
    h = (h or '').lower().strip().split('//')[-1].split('/')[0].split('?')[0]
    for p in ('www.', 'www2.', 'www1.'):
        if h.startswith(p): h = h[len(p):]
    p = h.split('.')
    if len(p) > 2 and (p[-1] in ('gov', 'us') or (len(p[-1]) == 2 and SLD.match(p[-2]))): return '.'.join(p[-3:])
    return '.'.join(p[-2:])
assert reg('https://www.foo.org.uk/x') == 'foo.org.uk' and reg('http://bar.com.au') == 'bar.com.au'
# Hosted pages, not the charity's own site.
HOSTED = re.compile(r'facebook|instagram|twitter|linkedin|google|wixsite|wordpress\.com|blogspot|justgiving|weebly|squarespace\.com|yell\.com|gov\.uk$|org\.uk/charity|churchofengland|achurchnearyou|nhs\.uk$|scouts\.org|girlguiding|methodist\.org|catholic', re.I)
scanned = set()
for f in glob.glob('*.jsonl'):
    for l in open(f):
        try: scanned.add(reg(json.loads(l).get('site')))
        except Exception: pass

def write(path, rows, typ):
    seen, out = set(scanned), []
    for inc, name, url in sorted(rows, key=lambda r: -r[0]):
        url = url.strip()
        if not re.search(r'[a-z0-9-]+\.[a-z]{2,}', url, re.I) or HOSTED.search(url): continue
        if not url.lower().startswith('http'): url = 'https://' + url.lstrip('/')
        d = reg(url)
        if d in seen: continue
        seen.add(d); out.append(f"{name.strip()}\t{url}\t{typ}")
    open(path, 'w').write('\n'.join(out) + '\n'); print(path, len(out))

uk = []
for r in csv.DictReader(open('orgs/uk/publicextract.charity.txt', encoding='utf-8-sig', errors='replace'), delimiter='\t'):
    if r['charity_registration_status'] == 'Registered' and r['linked_charity_number'] in ('0', '') and r['charity_contact_web']:
        uk.append((float(r['latest_income'] or 0), re.sub(r"'S\b", "'s", r['charity_name'].title()), r['charity_contact_web']))
au = [(0 if r['Charity_Size'] == 'Small' else 1 if r['Charity_Size'] == 'Medium' else 2, re.sub(r"'S\b", "'s", r['Charity_Legal_Name'].title()), r['Charity_Website'])
      for r in csv.DictReader(open('orgs/au/datadotgov_main.csv', encoding='utf-8-sig', errors='replace')) if r['Charity_Website']]
nz = [(0, r['Name'].strip(), r['WebSiteURL']) for p in sorted(glob.glob('orgs/nz/p*.json'))
      for r in json.load(open(p))['d'] if r.get('WebSiteURL')]
if len(sys.argv) > 1 and sys.argv[1] == 'irs':  # irs-raw.tsv from irs_sites.py
    rows = []
    for l in open('irs-raw.tsv'):
        p = l.rstrip('\n').split('\t')
        if len(p) == 3: rows.append((int(p[0] or 0), re.sub(r"'S\b", "'s", p[1].title()), p[2].lower()))
    write('irs-reg.tsv', rows, 'nonprofit')
elif len(sys.argv) > 1 and sys.argv[1] == 'schools':  # NCES CCD school directory (orgs/ccd-sch) -> schools.tsv, high schools first
    rank = {'High': 2, 'Middle': 1}
    rows = [(rank.get(r['LEVEL'], 0), r['SCH_NAME'].title(), r['WEBSITE'])
            for r in csv.DictReader(open(glob.glob('orgs/ccd-sch/ccd_sch_*.csv')[0], encoding='latin-1'))
            if r['WEBSITE'].strip() and r['SY_STATUS_TEXT'] in ('Open', 'New', 'Added', 'Reopened', 'Changed Boundary/Agency')]
    write('schools.tsv', rows, 'school')
elif len(sys.argv) > 1 and sys.argv[1] == 'nz': write('nz-reg.tsv', nz, 'nz-charity')  # uk/au already scanning; rebuilding them would reorder
else: write('uk-reg.tsv', uk, 'uk-charity'); write('au-reg.tsv', au, 'au-charity')
