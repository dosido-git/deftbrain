"""IRS 990 e-file zips -> irs-raw.tsv lines: revenue, filer name, website (appends; one zip per run).
Usage: python3 irs_sites.py <zip or folder of XML files>
(Some IRS zips use Deflate64: run with ~/.venvs/xlsx/bin/python, which has zipfile-deflate64.)"""
import html, os, re, sys
try:
    import zipfile_deflate64 as zipfile  # reads the Deflate64 zips too (05A, 05B, 11B in 2025); ~/.venvs/xlsx has it
except ImportError:
    import zipfile
NAME = re.compile(r'<Filer>.*?<BusinessNameLine1Txt>([^<]*)', re.S)
WEB = re.compile(r'<WebsiteAddressTxt>([^<]*)')
REV = re.compile(r'<(?:CYTotalRevenueAmt|TotalRevenueAmt)>(-?\d+)')
x = '<Filer><BusinessName><BusinessNameLine1Txt>A &amp; B</BusinessNameLine1Txt></BusinessName></Filer><WebsiteAddressTxt>ab.org</WebsiteAddressTxt><CYTotalRevenueAmt>5</CYTotalRevenueAmt>'
assert (NAME.search(x).group(1), WEB.search(x).group(1), REV.search(x).group(1)) == ('A &amp; B', 'ab.org', '5')
n = 0
src = sys.argv[1]
def docs():
    if os.path.isdir(src):
        for root, _, files in os.walk(src):
            for f in files:
                if f.endswith('.xml'): yield open(os.path.join(root, f), 'rb').read()
    else:
        with zipfile.ZipFile(src) as z:
            for m in z.namelist(): yield z.read(m)
with open('irs-raw.tsv', 'a') as out:
    for b in docs():
        t = b.decode('utf-8', 'replace')
        w, nm = WEB.search(t), NAME.search(t)
        if not w or not nm or w.group(1).strip().upper() in ('', 'N/A', 'NA', 'NONE', '0'): continue
        r = REV.search(t)
        out.write(f"{r.group(1) if r else 0}\t{html.unescape(nm.group(1)).strip()}\t{w.group(1).strip()}\n"); n += 1
print(sys.argv[1], n, 'with website')
