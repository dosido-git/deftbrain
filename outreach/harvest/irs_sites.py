"""IRS 990 e-file zips -> irs-raw.tsv lines: revenue, filer name, website (appends; one zip per run).
Usage: python3 irs_sites.py <zip>"""
import html, re, sys, zipfile
NAME = re.compile(r'<Filer>.*?<BusinessNameLine1Txt>([^<]*)', re.S)
WEB = re.compile(r'<WebsiteAddressTxt>([^<]*)')
REV = re.compile(r'<(?:CYTotalRevenueAmt|TotalRevenueAmt)>(-?\d+)')
x = '<Filer><BusinessName><BusinessNameLine1Txt>A &amp; B</BusinessNameLine1Txt></BusinessName></Filer><WebsiteAddressTxt>ab.org</WebsiteAddressTxt><CYTotalRevenueAmt>5</CYTotalRevenueAmt>'
assert (NAME.search(x).group(1), WEB.search(x).group(1), REV.search(x).group(1)) == ('A &amp; B', 'ab.org', '5')
n = 0
with zipfile.ZipFile(sys.argv[1]) as z, open('irs-raw.tsv', 'a') as out:
    for m in z.namelist():
        t = z.read(m).decode('utf-8', 'replace')
        w, nm = WEB.search(t), NAME.search(t)
        if not w or not nm or w.group(1).strip().upper() in ('', 'N/A', 'NA', 'NONE', '0'): continue
        r = REV.search(t)
        out.write(f"{r.group(1) if r else 0}\t{html.unescape(nm.group(1)).strip()}\t{w.group(1).strip()}\n"); n += 1
print(sys.argv[1], n, 'with website')
