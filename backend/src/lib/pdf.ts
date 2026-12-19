import PDFDocument from 'pdfkit';

type Col = { label: string; width: number; align?: 'left' | 'right' | 'center' };

const COLORS = { ink: '#16202a', muted: '#5b6773', line: '#d6dbe0', head: '#eef1f4', accent: '#c2410c' };

/** Production report PDF built from the overview analytics. */
export function buildReportPdf(data: any, meta: { title: string; scope: string; generatedBy: string }): PDFKit.PDFDocument {
  const doc = new PDFDocument({ size: 'A4', margin: 40, info: { Title: meta.title, Author: 'FactoryOS' } });
  const left = doc.page.margins.left;
  const usable = doc.page.width - doc.page.margins.left - doc.page.margins.right;

  const ensureSpace = (h: number) => {
    if (doc.y + h > doc.page.height - doc.page.margins.bottom) doc.addPage();
  };

  const heading = (text: string) => {
    ensureSpace(40);
    doc.moveDown(0.8).font('Helvetica-Bold').fontSize(12).fillColor(COLORS.ink).text(text, left);
    doc.moveTo(left, doc.y + 2).lineTo(left + usable, doc.y + 2).strokeColor(COLORS.accent).lineWidth(1).stroke();
    doc.moveDown(0.5);
  };

  const table = (cols: Col[], rows: (string | number | null)[][]) => {
    const rowH = 18;
    const drawRow = (cells: (string | number | null)[], header = false) => {
      ensureSpace(rowH + 2);
      const y = doc.y;
      if (header) doc.rect(left, y - 3, usable, rowH).fill(COLORS.head);
      let x = left;
      doc.font(header ? 'Helvetica-Bold' : 'Helvetica').fontSize(8.5).fillColor(header ? COLORS.ink : '#26313b');
      cells.forEach((cell, i) => {
        const c = cols[i];
        doc.text(cell === null || cell === undefined ? '—' : String(cell), x + 4, y, {
          width: c.width - 8,
          align: c.align ?? 'left',
          lineBreak: false,
          ellipsis: true,
        });
        x += c.width;
      });
      doc.moveTo(left, y + rowH - 4).lineTo(left + usable, y + rowH - 4).strokeColor(COLORS.line).lineWidth(0.5).stroke();
      doc.x = left;
      doc.y = y + rowH;
    };
    drawRow(cols.map((c) => c.label), true);
    if (!rows.length) {
      doc.font('Helvetica-Oblique').fontSize(8.5).fillColor(COLORS.muted).text('No data for this period.', left + 4);
      doc.moveDown(0.5);
    }
    rows.forEach((r) => drawRow(r));
  };

  const n = (v: number | null | undefined) => (v === null || v === undefined ? '—' : Number(v).toLocaleString('en-US'));
  const p = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${v}%`);

  // ---- header
  doc.rect(0, 0, doc.page.width, 70).fill(COLORS.ink);
  doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(18).text('FactoryOS', left, 22);
  doc.font('Helvetica').fontSize(10).fillColor('#c9d1d9').text(meta.title, left, 44);
  doc.y = 86;
  doc.fillColor(COLORS.muted).fontSize(9).font('Helvetica')
    .text(`Period: ${data.range.from} to ${data.range.to} (grouped by ${data.range.group})    Scope: ${meta.scope}`, left)
    .text(`Generated ${new Date().toISOString().replace('T', ' ').slice(0, 16)} UTC by ${meta.generatedBy}`, left);

  // ---- KPI grid
  const t = data.totals;
  const kpis: [string, string][] = [
    ['Target units', n(t.target_units)],
    ['Units produced', n(t.units_produced)],
    ['Efficiency', p(t.efficiency_pct)],
    ['Hours logged', n(t.hours_logged)],
    ['QC passed', n(t.qc_passed)],
    ['Defects / scrap', n(t.qc_defects)],
    ['QC pass rate', p(t.qc_pass_rate)],
    ['Material shortages', n(data.shortages.length)],
  ];
  doc.moveDown(1);
  const boxW = usable / 4;
  const boxH = 44;
  const top = doc.y;
  kpis.forEach(([label, value], i) => {
    const x = left + (i % 4) * boxW;
    const y = top + Math.floor(i / 4) * (boxH + 8);
    doc.rect(x + 2, y, boxW - 4, boxH).strokeColor(COLORS.line).lineWidth(0.8).stroke();
    doc.font('Helvetica').fontSize(8).fillColor(COLORS.muted).text(label.toUpperCase(), x + 10, y + 8, { width: boxW - 20 });
    doc.font('Helvetica-Bold').fontSize(14).fillColor(COLORS.ink).text(value, x + 10, y + 21, { width: boxW - 20 });
  });
  doc.x = left;
  doc.y = top + 2 * (boxH + 8);

  heading('Department performance');
  table(
    [
      { label: 'Department', width: 100 },
      { label: 'Target', width: 55, align: 'right' },
      { label: 'Produced', width: 60, align: 'right' },
      { label: 'Efficiency', width: 58, align: 'right' },
      { label: 'QC passed', width: 60, align: 'right' },
      { label: 'Defects', width: 50, align: 'right' },
      { label: 'Pass rate', width: 55, align: 'right' },
      { label: 'Hours', width: 77, align: 'right' },
    ],
    data.by_department.map((d: any) => [d.department_name, n(d.target), n(d.actual), p(d.efficiency_pct), n(d.passed), n(d.defects), p(d.pass_rate), n(d.hours)]),
  );

  heading(`Production by ${data.range.group}`);
  table(
    [
      { label: data.range.group === 'day' ? 'Date' : `${data.range.group[0].toUpperCase()}${data.range.group.slice(1)} of`, width: 80 },
      { label: 'Target', width: 60, align: 'right' },
      { label: 'Produced', width: 65, align: 'right' },
      { label: 'Efficiency', width: 60, align: 'right' },
      { label: 'QC passed', width: 65, align: 'right' },
      { label: 'Defects', width: 55, align: 'right' },
      { label: 'Pass rate', width: 60, align: 'right' },
      { label: 'Hours', width: 70, align: 'right' },
    ],
    data.series.map((s: any) => [s.period, n(s.target), n(s.actual), p(s.efficiency_pct), n(s.passed), n(s.defects), p(s.pass_rate), n(s.hours)]),
  );

  heading('Top defect reasons');
  table(
    [
      { label: 'Reason', width: 300 },
      { label: 'Defective units', width: 215, align: 'right' },
    ],
    data.defect_reasons.slice(0, 10).map((r: any) => [r.reason, n(r.qty)]),
  );

  heading('Raw material shortages');
  table(
    [
      { label: 'Material', width: 220 },
      { label: 'In stock', width: 100, align: 'right' },
      { label: 'Reorder level', width: 100, align: 'right' },
      { label: 'Requested', width: 95, align: 'right' },
    ],
    data.shortages.map((s: any) => [s.name, `${n(s.current_qty)} ${s.unit}`, `${n(s.reorder_level)} ${s.unit}`, `${n(s.requested_qty)} ${s.unit}`]),
  );

  heading('Bottlenecks & risks');
  if (!data.bottlenecks.length) {
    doc.font('Helvetica-Oblique').fontSize(9).fillColor(COLORS.muted).text('No bottlenecks detected for this period.', left);
  }
  for (const b of data.bottlenecks.slice(0, 15)) {
    ensureSpace(28);
    doc.font('Helvetica-Bold').fontSize(9).fillColor(b.severity === 'high' ? COLORS.accent : COLORS.ink).text(`• ${b.title}`, left);
    doc.font('Helvetica').fontSize(8.5).fillColor(COLORS.muted).text(b.detail, left + 10);
    doc.moveDown(0.3);
  }

  doc.end();
  return doc;
}
