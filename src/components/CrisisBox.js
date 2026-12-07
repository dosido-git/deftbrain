/**
 * CrisisBox — who to call when a life may be at risk (T14, audit/DEFECT-TYPES.md).
 *
 * <CrisisBox /> (App.js): pinned to the screen the moment a visitor's words say
 *   so, before any answer arrives. Works for every tool (utils/crisisText.js).
 * <CrisisBox inline message region />: the same lines at the top of an answer
 *   whose model judged it a crisis. It replaces the pinned box.
 * Numbers come from the confirmed table, never from the model.
 */
import React, { useEffect, useState } from 'react';
import { useTranslation } from '../i18n/useTranslation';
import { CRISIS_LINES, clearCrisis, onCrisis } from '../utils/crisisText';

const digits = (n) => n.replace(/\s/g, '');

function Help({ message, region }) {
  const { t } = useTranslation();
  const line = CRISIS_LINES[region];
  return (
    <>
      <p className="crisis-title">{t('crisis_title')}</p>
      <p className="crisis-lines">
        {line && <a className="crisis-call" href={`tel:${digits(line.call)}`}>{t('crisis_call', { n: line.call })}</a>}
        {line?.text && <a className="crisis-call" href={`sms:${digits(line.text)}`}>{t('crisis_text', { n: line.text })}</a>}
        {line && <a className="crisis-call" href={`tel:${digits(line.emergency)}`}>{t('crisis_emergency', { n: line.emergency })}</a>}
      </p>
      <p>{message || t('crisis_body')}</p>
      <p>
        {!line && <>{t('crisis_local')} </>}
        <a href="https://findahelpline.com/" target="_blank" rel="noopener noreferrer">{t('crisis_find')}</a>
      </p>
    </>
  );
}

export default function CrisisBox({ inline = false, message, region }) {
  const { t } = useTranslation();
  const [pinned, setPinned] = useState(null);
  useEffect(() => {
    if (inline) { clearCrisis(); return undefined; }
    return onCrisis(setPinned);
  }, [inline]);

  if (inline) return <div className="crisis-box" role="alert"><Help message={message} region={region} /></div>;
  if (!pinned) return null;
  return (
    <div className="crisis-pinned" data-print-hide>
      <div className="crisis-box" role="alert">
        <Help region={pinned.region} />
        <button type="button" className="crisis-close" aria-label={t('crisis_close')} onClick={() => setPinned(null)}>×</button>
      </div>
    </div>
  );
}
