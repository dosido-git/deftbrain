"""Write a partner web-form batch: the owner's CSV plus the click-through page.

Usage: python3 webforms_build.py batch.json partner-web-forms-3 "Partner web forms 3" "Dec 18, 2026"
Writes outreach/<name>.csv and outreach/<title>.html. Refuses to overwrite either.
batch.json: a list of objects with the COLS keys below (rank is added; missing keys are left blank).
Email rows (form_url is an address) need a "Subject: ..." line in form_instructions; Open email pre-fills it and the message.
Line breaks inside a value are "\\n" in the JSON; the CSV gets FileMaker's vertical tab.
"""
import csv, html, io, json, os, re, sys
from urllib.parse import quote

COLS = ['rank', 'hold', 'organization', 'form_url', 'form_instructions', 'message', 'prospect_url', 'offer_desc', 'replacement_deftbrain', 'sent',
        'date_sent', 'replied', 'reply_date', 'outcome', 'link_placed', 'why_it_fits', 'what_they_ask', 'scope', 'followed_links_on_page']
OUT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STYLE = 'body{font:16px/1.5 system-ui;max-width:760px;margin:30px auto;padding:0 20px}section{border:1px solid #bbb;border-radius:8px;padding:8px 18px;margin:18px 0}h2{font-size:19px}pre,.ins{white-space:pre-wrap;font:inherit;overflow-wrap:anywhere}pre{background:#f4f4f4;padding:12px}.b,button{font:inherit;padding:7px 14px;border:1px solid #225;border-radius:6px;background:#fff;color:#225;text-decoration:none;cursor:pointer}.hold{color:#a00;font-weight:bold}.why{color:#555;font-size:14px}section:has(:checked){opacity:.45}'
SCRIPT = """document.querySelectorAll('button').forEach(b=>b.onclick=()=>{const t=document.createElement('textarea');t.value=b.closest('section').querySelector('pre').textContent;document.body.append(t);t.select();const ok=document.execCommand('copy');t.remove();b.focus({preventScroll:true});b.textContent=ok?'Copied':'Copy failed: select the text';setTimeout(()=>b.textContent='Copy message',2500)});
document.querySelectorAll('input').forEach(i=>{i.checked=localStorage[i.id]==='1';i.onchange=()=>localStorage[i.id]=i.checked?'1':''})
document.querySelectorAll('section').forEach(s=>{const k=s.querySelector('input').id+'-comment',l=document.createElement('label'),t=document.createElement('textarea');t.rows=2;t.style.cssText='display:block;box-sizing:border-box;width:100%;font:inherit;padding:6px';t.value=localStorage[k]||'';t.oninput=()=>localStorage[k]=t.value;l.append('Comment',t);l.style.cssText='display:block;margin:12px 0';s.append(l)})"""
e = html.escape
BTN = ' class="b"'
link = lambda u, t=None, c='': f'<a{c} href="{e(u)}" target="_blank" rel="noreferrer">{e(t or u)}</a>'


def linked(text):
    return ''.join(link(p) if p.startswith('http') else e(p) for p in re.split(r'(https?://[^\s)]+)', text))


def mailto(to, instructions, message):
    subject = re.search(r'^Subject: *(\S.*)$', instructions, re.M)
    assert subject, f'{to}: form_instructions needs a "Subject: ..." line'
    body = message.replace('\n', '\r\n')  # mailto line breaks are CRLF
    return f'mailto:{quote(to, safe="@")}?subject={quote(subject[1].strip(), safe="")}&body={quote(body, safe="")}'


def build(rows, key, title, found):
    for i, r in enumerate(rows, 1):
        bad = set(r) - set(COLS)
        assert not bad, f'unknown keys {bad}'
        assert all(r.get(k) for k in ('organization', 'form_url', 'form_instructions', 'message', 'prospect_url', 'offer_desc', 'replacement_deftbrain')), r
        r['rank'] = str(i)
    buf = io.StringIO()
    w = csv.DictWriter(buf, COLS, lineterminator='\r\n', restval=''); w.writeheader()
    w.writerows({k: str(v).replace('\n', '\x0b') for k, v in r.items()} for r in rows)
    secs = []
    for r in rows:
        u = r['form_url']; go = u if u.startswith('http') else mailto(u, r['form_instructions'], r['message'])
        secs.append(f'<section><h2><label><input type="checkbox" id="{key}-{r["rank"]}"> {r["rank"]}. {e(r["organization"])}</label></h2>\n'
                    + (f'<p class="hold">{e(r["hold"])}</p>' if r.get('hold') else '')
                    + f'<p><b>{e(r["offer_desc"])}</b></p><p class="why">{e(r.get("why_it_fits", ""))} · {e(r.get("scope", ""))}</p><p class="ins">{linked(r["form_instructions"])}</p>\n'
                    + f'<p>{link(go, "Open form" if go == u else "Open email", BTN)} <button>Copy message</button></p><pre>{e(r["message"])}</pre></section>')
    page = (f'<!doctype html><html lang="en"><meta charset="utf-8"><title>{e(title)}</title><style>{STYLE}</style><h1>{e(title)}</h1>'
            f'<p class="why">Found {e(found)}. Not yet sent or submitted. None of these organizations appear in all-sent.csv or the other outreach lists. Lines marked Guess are unconfirmed.</p>'
            + ''.join(secs) + f'<script>\n{SCRIPT}</script></html>')
    return buf.getvalue(), page


if __name__ == '__main__':
    src, name, title, found = sys.argv[1:5]
    data, page = build(json.load(open(src, encoding='utf-8')), 'pwf' + re.sub(r'\D', '', name), title, found)
    for path, text in ((f'{OUT}/{name}.csv', data), (f'{OUT}/{title}.html', page)):
        with open(path, 'x', encoding='utf-8', newline='') as f: f.write(text)
        print(path)
