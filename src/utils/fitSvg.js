// fitSvg — keep every label of a model-drawn SVG visible and readable.
//
// Owner's review of Doctor Visit Translator, 2026-12-16 (colonoscopy report):
// a legend cut off at the right edge ("Polyp site (remove"), and leader lines
// striking through their own labels ("Cecum: 1 polyp", "diverticula"). The
// model places text by guesswork, so a prompt rule alone cannot guarantee
// either. After the SVG is on the page:
//   1. every label moves to the top layer with a halo in the background
//      colour, so a line that passes under it no longer strikes it through;
//   2. the viewBox grows to the drawn content, so nothing past the edge is cut.
// Safe to call twice; does nothing where the browser cannot measure (tests).
//
//   useEffect(() => { fitSvg(ref.current); }, [html]);

const isLight = (rgb) => {
  const m = String(rgb || '').match(/\d+(\.\d+)?/g);
  if (!m || m.length < 3) return false;
  const [r, g, b] = m.map(Number);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.75;
};

export function fitSvg(root, { halo = '#ffffff', pad = 8 } = {}) {
  const svg = root?.querySelector?.('svg');
  if (!svg || typeof svg.getBBox !== 'function') return;
  try {
    // 1. Labels on top, with a halo. A label inside a transformed group stays
    // where it is (moving it would move it on screen) but still gets the halo.
    const texts = Array.from(svg.querySelectorAll('text')).filter(t => !t.closest('defs, clipPath, mask, pattern'));
    for (const t of texts) {
      const fill = window.getComputedStyle ? window.getComputedStyle(t).fill : '';
      // Light text sits on a dark badge; a light halo would blur it.
      if (!isLight(fill) && !t.getAttribute('stroke')) {
        t.setAttribute('paint-order', 'stroke');
        t.setAttribute('stroke', halo);
        t.setAttribute('stroke-width', '4.5');
        t.setAttribute('stroke-linejoin', 'round');
      }
      let movable = t.parentNode === svg;
      if (!movable) {
        movable = true;
        for (let n = t.parentNode; n && n !== svg; n = n.parentNode) {
          if (n.getAttribute?.('transform') || n.tagName?.toLowerCase() !== 'g') { movable = false; break; }
        }
      }
      if (movable && !isLight(fill) && t.parentNode !== svg) {
        // Leaving a plain <g>: keep what the label inherited from it.
        const cs = window.getComputedStyle(t);
        [['fill', cs.fill], ['font-size', cs.fontSize], ['font-weight', cs.fontWeight], ['font-family', cs.fontFamily], ['text-anchor', cs.textAnchor], ['opacity', cs.opacity]]
          .forEach(([k, v]) => { if (v && !t.getAttribute(k)) t.setAttribute(k, v); });
      }
      if (movable && !isLight(fill)) svg.appendChild(t);
    }

    // 2. Grow the viewBox to everything drawn, never shrink it.
    const box = svg.getBBox();
    if (!box || !box.width || !box.height) return;
    const vb = svg.viewBox?.baseVal;
    const x0 = vb && vb.width ? vb.x : box.x;
    const y0 = vb && vb.height ? vb.y : box.y;
    const x1 = vb && vb.width ? vb.x + vb.width : box.x + box.width;
    const y1 = vb && vb.height ? vb.y + vb.height : box.y + box.height;
    const nx0 = Math.min(x0, box.x - pad), ny0 = Math.min(y0, box.y - pad);
    const nx1 = Math.max(x1, box.x + box.width + pad), ny1 = Math.max(y1, box.y + box.height + pad);
    if (nx0 < x0 || ny0 < y0 || nx1 > x1 || ny1 > y1) {
      svg.setAttribute('viewBox', `${nx0} ${ny0} ${nx1 - nx0} ${ny1 - ny0}`);
    }
    svg.setAttribute('width', '100%');
    svg.removeAttribute('height');
    svg.style.height = 'auto';
    svg.style.maxWidth = '100%';
  } catch (e) {
    // Fail open: the unfitted drawing is still shown.
  }
}
