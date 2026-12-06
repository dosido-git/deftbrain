import React, { useEffect, useRef, useState } from 'react';
import './PartnerCenter.css';

// A QR code drawn as one SVG path, with the standard four-module quiet zone.
// The encoder is loaded only when the launch kit opens.
export default function QrCode({ value, label, download: canDownload = true }) {
  const [path, setPath] = useState(null);
  const svgRef = useRef(null);
  useEffect(() => {
    let alive = true;
    import('qrcode-generator').then(({ default: qrcode }) => {
      const qr = qrcode(0, 'M');
      qr.addData(value);
      qr.make();
      const n = qr.getModuleCount();
      let d = '';
      for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + 4} ${r + 4}h1v1h-1z`;
      if (alive) setPath({ d, size: n + 8 });
    });
    return () => { alive = false; };
  }, [value]);
  const download = () => {
    const blob = new Blob([svgRef.current.outerHTML], { type: 'image/svg+xml' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'deftbrain-qr-code.svg';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  if (!path) return <div className="pc-qr pc-qr-loading" aria-hidden="true" />;
  return (
    <div className="pc-qr-wrap">
      <svg ref={svgRef} className="pc-qr" xmlns="http://www.w3.org/2000/svg" viewBox={`0 0 ${path.size} ${path.size}`} role="img" aria-label={label} shapeRendering="crispEdges">
        <rect width={path.size} height={path.size} fill="#fff" />
        <path d={path.d} fill="#000" />
      </svg>
      {canDownload && <button type="button" className="pc-qr-download pc-noprint" onClick={download}>Download QR code (SVG)</button>}
    </div>
  );
}
