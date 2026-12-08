import { describe, expect, it } from 'vitest';
import { bordersCss, fontStack, shadingCss, spacingCss } from '../../src/core/model/css';
import { schema } from '../../src/core/model/schema';
import { openEditor } from './editorHelpers';

describe('paragraph spacing CSS', () => {
  it('keeps borders and shading inside the space before and after', () => {
    expect(spacingCss({ before: 240, after: 120 })).toEqual(['--ml-dx-sb: 12pt', '--ml-dx-sa: 6pt']);
    expect(bordersCss({ bottom: { val: 'single', sz: 8, space: 4, color: '000000' } })).toEqual(expect.arrayContaining(['--ml-dx-oa: 1', '--ml-dx-bbs: 4pt']));
    expect(shadingCss('EDF3FB')).toEqual(['background-color: #EDF3FB', '--ml-dx-ob: 1', '--ml-dx-oa: 1']);
    const dom = schema.nodes.paragraph.spec.toDOM!(schema.nodes.paragraph.create({ spacing: { after: 160 }, shading: 'EDF3FB' })) as [string, Record<string, string>];
    expect(dom[1].style).toContain('--ml-dx-sa: 8pt');
    expect(dom[1].style).toContain('--ml-dx-oa: 1');
  });
});

describe('values from the file in CSS', () => {
  it('keep only colours, known alignments and font names that stay inside their quotes', () => {
    const rule = '000;BACKGROUND-IMAGE:URL(//X.TEST/P)';
    expect(shadingCss(rule)).toEqual([]);
    const cell = schema.nodes.table_cell.spec.toDOM!(schema.nodes.table_cell.create({ shading: rule, vAlign: 'top;background:url(//x.test/v)' })) as [string, Record<string, string>];
    expect(cell[1].style).toBeUndefined();
    const mark = schema.marks.shading.spec.toDOM!(schema.marks.shading.create({ fill: rule }), true) as [string, Record<string, string>];
    expect(mark[1].style).toBe('background-color: transparent');
    expect(fontStack("X\n;background-image:url(//x.test/f);--a:'")).toBe(`"X;background-image:url(//x.test/f);--a:'", sans-serif`);
    expect(fontStack('Y\\')).toBe('"Y", sans-serif');
  });
});

describe('floating pictures', () => {
  it('sit on the margin; their distances only keep the text away', () => {
    const ed = openEditor();
    const anchor = { wrap: 'square', behindDoc: false, hAlign: 'right', hRelative: 'margin', vRelative: 'paragraph', vOffset: 0, distT: 0, distB: 0, distL: 114300, distR: 114300 };
    const image = schema.nodes.image.create({ width: 1143000, height: 1143000, anchor });
    ed.view.dispatch(ed.view.state.tr.insert(1, image));
    const el = ed.view.dom.querySelector<HTMLElement>('.ml-dx-image-wrap')!;
    expect(el.style.float).toBe('right');
    expect(parseFloat(el.style.marginRight)).toBe(0);
    expect(parseFloat(el.style.marginLeft)).toBe(9);
    ed.destroy();
  });

  it('with top-and-bottom wrapping sit at their offset unless aligned', () => {
    const ed = openEditor();
    const place = { wrap: 'topAndBottom', behindDoc: false, hRelative: 'column', vRelative: 'paragraph', vOffset: 0, distT: 0, distB: 0, distL: 0, distR: 0 };
    const offset = schema.nodes.image.create({ width: 1143000, height: 1143000, anchor: { ...place, hOffset: 457200 } });
    const centred = schema.nodes.image.create({ width: 1143000, height: 1143000, anchor: { ...place, hAlign: 'center' } });
    ed.view.dispatch(ed.view.state.tr.insert(1, [offset, centred]));
    const [a, b] = Array.from(ed.view.dom.querySelectorAll<HTMLElement>('.ml-dx-image-wrap'));
    expect(a.style.display).toBe('block');
    expect(a.style.marginLeft).toBe('48px');
    expect(b.style.marginLeft).toBe('auto');
    expect(b.style.marginRight).toBe('auto');
    ed.destroy();
  });
});
