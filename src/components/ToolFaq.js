/**
 * ToolFaq — the React mirror of the "Questions people ask" block that
 * scripts/prerender.js writes into each enriched tool's static HTML.
 * ──────────────────────────────────
 * Why this exists: the prerendered block lives INSIDE #root, so React replaces
 * it on mount. Nineteen tools carry FAQPage JSON-LD, and their Q&As used to
 * render in the guide sidebar — until the sidebar was distilled down to the
 * nutshell (3ca6667a, 68b8a7a0) and the FAQ went with it. From then on the
 * structured data described content that:
 *   - no human visitor could see, because React had wiped the static copy, and
 *   - Googlebot could not see either, because it renders JS and gets the same
 *     wiped page.
 * So 90 hand-written Q&As were dead weight in tools.js, and the markup was
 * making a claim about the page that the page did not support.
 *
 * This restores them as real, visible content — at the very bottom, after the
 * tool has done its job, rather than back in the sidebar the owner
 * deliberately stripped. Keep in sync with prerender.js (buildBodyContent).
 */

import React from 'react';
import { useLocation } from 'react-router-dom';
import { tools } from '../data/tools';
import { useTheme } from '../hooks/useTheme';
import { PROTOTYPE_TOOLS, CONTENT_FIRST_TOOLS, schemeStyle } from '../data/toolSchemes';
import Caret from './Caret';
import { linkParts } from '../utils/inlineLinks';

// [label](/path) and [label](https://...) links in answers — the same parser
// the static pages use (src/utils/inlineLinks.js), so both show the same links.
function withLinks(text, linkClass) {
  return linkParts(text).map((p, i) => (p.text !== undefined ? p.text : (
    <a key={i} href={p.href} className={linkClass} {...(p.external ? { target: '_blank', rel: 'noopener' } : {})}>{p.label}</a>
  )));
}

export default function ToolFaq() {
  const { pathname } = useLocation();
  const { isDark } = useTheme();

  // '' on the homepage, toolId on a tool page — same derivation RelatedLinks uses.
  const seg = pathname.replace(/^\/+/, '').split('/')[0];
  if (!seg) return null;

  const tool = tools.find(t => t.id === seg);
  const faq = tool && Array.isArray(tool.faq) ? tool.faq : null;
  if (!faq || !faq.length) return null;

  const c = {
    band: isDark ? 'bg-zinc-900' : 'bg-[#faf8f5]',
    head: isDark ? 'text-zinc-400' : 'text-[#6e675c]',
    q: isDark ? 'text-zinc-100' : 'text-[#1e293b]',
    a: isDark ? 'text-zinc-400' : 'text-[#4b5563]',
    border: isDark ? 'border-zinc-800' : 'border-[#e7e2d9]',
  };
  const linkStyle = PROTOTYPE_TOOLS.has(seg) ? 'text-[var(--sc-accent)] hover:text-[var(--sc-strong)] underline underline-offset-2' : isDark ? 'text-[#7fb3e0] hover:text-[#a9cdef] underline underline-offset-2' : 'text-[#142a43] hover:text-[#142a43] underline underline-offset-2';

  return (
    PROTOTYPE_TOOLS.has(seg) ? (
      // PROTOTYPE: outside the tool's envelope, in the tool's category colours.
      <section data-print-hide style={schemeStyle(tool, isDark) || undefined} className="px-3 sm:px-4 mt-4">
        <details open={CONTENT_FIRST_TOOLS.has(seg)} className="max-w-[1200px] mx-auto rounded-2xl border border-[var(--sc-line)] bg-[var(--sc-envelope)] px-5 py-4 group">
          <summary className="cursor-pointer list-none flex items-center justify-between text-base font-black text-[var(--sc-strong)] [&::-webkit-details-marker]:hidden">
            Questions people ask <span className="text-sm font-bold text-[var(--sc-accent)]">{faq.length} <Caret groupOpen /></span>
          </summary>
          <dl className="space-y-5 mt-4">
            {faq.map((f, i) => (
              <div key={i}>
                <dt className="text-sm font-bold text-[var(--sc-strong)] mb-1">{f.q}</dt>
                <dd className={`text-sm leading-relaxed ${c.a}`}>{withLinks(f.a, linkStyle)}</dd>
              </div>
            ))}
          </dl>
        </details>
      </section>
    ) : (
    <section data-print-hide className={`${c.band} border-t ${c.border}`}>
      <div className="max-w-3xl mx-auto px-4 py-10">
        <h2 className={`text-[11px] font-bold uppercase tracking-widest ${c.head} mb-5`}>
          Questions people ask
        </h2>
        <dl className="space-y-5">
          {faq.map((f, i) => (
            <div key={i}>
              <dt className={`text-sm font-bold ${c.q} mb-1`}>{f.q}</dt>
              <dd className={`text-sm leading-relaxed ${c.a}`}>{withLinks(f.a, linkStyle)}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
    )
  );
}
