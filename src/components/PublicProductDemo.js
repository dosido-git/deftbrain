import React from 'react';
import { useTheme } from '../hooks/useTheme';
import { useLocation } from 'react-router-dom';
import { getToolById } from '../data/tools';
import { PROTOTYPE_TOOLS, CONTENT_FIRST_TOOLS, nutshellStyle } from '../data/toolSchemes';
import Caret from './Caret';

// Public, reviewed demonstration shared with the static/prerendered tool page
// through tools.js. Only tools with exampleOutput render anything here.
// Every heading says "Example" (owner, 2026-12-18): a section label alone, like
// "Your test result", reads as the visitor's own to anyone who scrolls into it.
// variant="nutshell" (PROTOTYPE): the shared In-a-nutshell colour, via the
// --nut-* variables ToolPageWrapper sets.
const PublicProductDemo = ({ tool, variant, lead }) => {
  const { isDark } = useTheme();
  const x = tool?.exampleOutput;
  if (!x) return null;

  const text = isDark ? 'text-zinc-50' : 'text-gray-900';
  const secondary = isDark ? 'text-zinc-300' : 'text-gray-600';
  const muted = isDark ? 'text-zinc-400' : 'text-gray-500';
  const toneClass = {
    red: isDark ? 'border-red-800/60 bg-red-900/15' : 'border-red-200 bg-red-50',
    yellow: isDark ? 'border-amber-800/60 bg-amber-900/15' : 'border-amber-200 bg-amber-50',
    green: isDark ? 'border-emerald-800/60 bg-emerald-900/15' : 'border-emerald-200 bg-emerald-50',
    neutral: isDark ? 'border-zinc-700 bg-zinc-800' : 'border-zinc-200 bg-zinc-50',
  };

  const notYours = 'Everything in this box is an example. None of it comes from anything you entered.';
  const body = (secs, withNext) => (<>
    {secs.map((section, i) => <div key={i} className={`p-4 rounded-xl border ${toneClass[section.tone] || toneClass.neutral}`}><p className={`text-sm font-black mb-1 ${text}`}>Example · {section.label}</p>{section.text && <p className={`text-sm leading-relaxed ${secondary}`}>{section.text}</p>}{section.items?.length > 0 && <ul className={`list-disc ps-5 space-y-1.5 text-sm ${secondary}`}>{section.items.map((item, j) => <li key={j}>{item}</li>)}</ul>}</div>)}
    {withNext && x.nextStep && <div><p className={`text-sm font-black mb-1 ${text}`}>{x.nextStepLabel}</p><p className={`text-sm leading-relaxed ${secondary}`}>{x.nextStep}</p></div>}
    {withNext && x.disclaimer && <p className={`text-xs leading-relaxed ${muted}`}>{x.disclaimer}</p>}
    {withNext && <p className={`text-xs font-bold uppercase tracking-wider ${muted}`}>End of example</p>}
  </>);
  const sample = <div><p className={`text-xs font-bold uppercase tracking-wider mb-2 ${muted}`}>{x.sampleLabel}</p><blockquote className={`p-4 rounded-xl border-s-4 ${isDark ? 'bg-zinc-900/60 border-zinc-500 text-zinc-200' : 'bg-zinc-50 border-zinc-400 text-gray-800'} text-sm leading-relaxed`}>{x.sampleText}</blockquote>{x.context && <p className={`text-xs mt-2 ${muted}`}>{x.context}</p>}</div>;

  // Content-first: open, the first `leadCount` sections showing, the rest one tap away.
  if (lead) {
    const n = x.leadCount || x.sections?.length || 0;
    const rest = x.sections?.slice(n) || [];
    return (
      // Sits right under the tool, so it must never read as the visitor's own results (owner, 2026-12-17).
      <section data-print-hide aria-label="Example, not your results" className="bg-[var(--nut-bg)] border-2 border-dashed border-[var(--nut-line)] rounded-2xl mt-6 p-5 space-y-4">
        <div><p className="text-xs font-bold uppercase tracking-wider mb-1 text-[var(--nut-label)]">Example · not your results</p><h2 className="text-base font-black text-[var(--nut-head)]">{x.title}</h2><p className="text-sm mt-1 font-bold text-[var(--nut-text)]">{notYours}</p><p className="text-sm mt-1 text-[var(--nut-text)]">{x.intro}</p></div>
        {sample}
        {body(x.sections?.slice(0, n) || [], !rest.length)}
        {rest.length > 0 && (
          <details className="group">
            <summary className="cursor-pointer list-none text-sm font-bold text-[var(--nut-label)] [&::-webkit-details-marker]:hidden">{x.restLabel || 'See the rest of this example'} <Caret groupOpen /></summary>
            <div className="space-y-4 mt-4">{body(rest, true)}</div>
          </details>
        )}
      </section>
    );
  }

  return (
    <details data-print-hide className={`${variant === 'nutshell' ? 'bg-[var(--nut-bg)] border border-[var(--nut-line)]' : `${isDark ? 'bg-amber-950/20 border-amber-800/50' : 'bg-amber-50/60 border-amber-200'} border-2 border-dashed`} rounded-2xl overflow-hidden mt-6`}>
      <summary className={`cursor-pointer list-none p-5 flex items-center justify-between gap-4 ${variant === 'nutshell' ? '' : isDark ? 'hover:bg-amber-900/20' : 'hover:bg-amber-100/40'}`}>
        <div><p className={`text-base font-black ${variant === 'nutshell' ? 'text-[var(--nut-head)]' : text}`}>{x.title}</p><p className={`text-sm mt-1 ${variant === 'nutshell' ? 'text-[var(--nut-text)]' : secondary}`}>{x.intro}</p></div>
        <span className={`text-sm font-bold whitespace-nowrap ${variant === 'nutshell' ? 'text-[var(--nut-label)]' : isDark ? 'text-cyan-300' : 'text-cyan-700'}`}>{x.expandLabel}</span>
      </summary>
      <div className={`border-t border-dashed ${isDark ? 'border-amber-800/50' : 'border-amber-200'} p-5 space-y-4`}>
        <p className={`text-sm font-bold ${text}`}>{notYours}</p>
        {sample}
        {body(x.sections || [], true)}
      </div>
    </details>
  );
};
export default PublicProductDemo;

// PROTOTYPE tools: the sample answer is there for search engines more than
// visitors, so it sits last — after the FAQ and related links (App.js).
// position="top" (App.js, before the FAQ) serves CONTENT_FIRST_TOOLS, open;
// the default, after the related links, serves the rest, closed.
export function SiteTailDemo({ position }) {
  const { pathname } = useLocation();
  const { isDark } = useTheme();
  const id = pathname.replace(/^\/+/, '').split('/')[0];
  if (!PROTOTYPE_TOOLS.has(id)) return null;
  const top = CONTENT_FIRST_TOOLS.has(id);
  if (top !== (position === 'top')) return null;
  return (
    <div style={nutshellStyle(isDark, getToolById(id))} className="px-3 sm:px-4 mb-6">
      <div className="max-w-[1200px] mx-auto"><PublicProductDemo tool={getToolById(id)} variant="nutshell" lead={top} /></div>
    </div>
  );
}
