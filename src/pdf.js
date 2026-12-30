/** Just enough of a PDF writer: pages with text, boxes and JPEG pictures. Measures are points from the top left corner. */
const ODD = { '–': 0x96, '—': 0x97, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '…': 0x85, '′': 0x27, '″': 0x22 };
const lit = (s) => [...String(s)].map((c) => { const k = ODD[c] || c.codePointAt(0); return k > 255 ? '?' : k < 32 || k > 126 || '()\\'.includes(c) ? `\\${k.toString(8).padStart(3, '0')}` : String.fromCharCode(k); }).join('');
const rgb = (hex) => [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(3)).join(' ');
const f = (v) => v.toFixed(2);
let pen = null;

export class Pdf {
  constructor(w = 792, h = 612) { this.w = w; this.h = h; this.pages = []; this.images = []; } // US Letter, lying down
  page() { this.at = { ops: [], images: new Set() }; this.pages.push(this.at); return this; }
  /** Width of a text. Arial has the widths of Helvetica, the font every PDF reader brings. */
  width(s, size, bold) { pen = pen || document.createElement('canvas').getContext('2d'); pen.font = `${bold ? 'bold ' : ''}100px Arial, Helvetica, sans-serif`; return (pen.measureText(s).width * size) / 100; }
  text(x, y, s, { size = 10, bold = false, color = '#2b221d', align = 'left' } = {}) {
    if (align === 'right') x -= this.width(s, size, bold);
    this.at.ops.push(`BT /${bold ? 'B' : 'R'} ${size} Tf ${rgb(color)} rg ${f(x)} ${f(this.h - y)} Td (${lit(s)}) Tj ET`);
  }
  /** Text in lines no wider than `w`; returns how many it took. */
  lines(x, y, w, s, o = {}) {
    const size = o.size || 10, out = [];
    for (const word of String(s).split(' ')) { const next = out.length ? `${out[out.length - 1]} ${word}` : word; if (out.length && this.width(next, size, o.bold) <= w) out[out.length - 1] = next; else out.push(word); }
    out.forEach((l, i) => this.text(x, y + i * size * 1.25, l, o));
    return out.length;
  }
  rect(x, y, w, h, color) { this.at.ops.push(`${rgb(color)} rg ${f(x)} ${f(this.h - y - h)} ${f(w)} ${f(h)} re f`); }
  image(img, x, y, w, h) {
    let n = this.images.indexOf(img);
    if (n < 0) n = this.images.push(img) - 1;
    this.at.images.add(n);
    this.at.ops.push(`q ${f(w)} 0 0 ${f(h)} ${f(x)} ${f(this.h - y - h)} cm /I${n} Do Q`);
  }
  /** `img`: { bytes, w, h } of a JPEG. */
  blob(title) {
    const enc = new TextEncoder(), parts = [], starts = [];
    let size = 0;
    const put = (p) => { const b = typeof p === 'string' ? enc.encode(p) : p; parts.push(b); size += b.length; };
    const I0 = 5, P0 = I0 + this.images.length, count = P0 + this.pages.length * 2;
    const obj = (n, head, body) => { starts[n] = size; put(`${n} 0 obj\n${head}\n`); if (body) { put('stream\n'); put(body); put('\nendstream\n'); } put('endobj\n'); };
    put('%PDF-1.4\n');
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, `<< /Type /Pages /Count ${this.pages.length} /Kids [${this.pages.map((_, i) => `${P0 + i * 2} 0 R`).join(' ')}] >>`);
    obj(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    obj(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    this.images.forEach((m, i) => obj(I0 + i, `<< /Type /XObject /Subtype /Image /Width ${m.w} /Height ${m.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${m.bytes.length} >>`, m.bytes));
    this.pages.forEach((p, i) => {
      const body = enc.encode(p.ops.join('\n')), n = P0 + i * 2;
      obj(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${this.w} ${this.h}] /Contents ${n + 1} 0 R /Resources << /Font << /R 3 0 R /B 4 0 R >> /XObject << ${[...p.images].map((k) => `/I${k} ${I0 + k} 0 R`).join(' ')} >> >> >>`);
      obj(n + 1, `<< /Length ${body.length} >>`, body);
    });
    obj(count, `<< /Title (${lit(title)}) /Creator (Tea House Designer) >>`);
    const at = size;
    put(`xref\n0 ${count + 1}\n0000000000 65535 f \n${Array.from({ length: count }, (_, i) => `${String(starts[i + 1]).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${count + 1} /Root 1 0 R /Info ${count} 0 R >>\nstartxref\n${at}\n%%EOF\n`);
    return new Blob(parts, { type: 'application/pdf' });
  }
}
