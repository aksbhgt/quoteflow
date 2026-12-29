import type { BusinessProfile } from '@/features/business-profile/types';
import type { Invoice } from '@/features/invoices/types';
import type { Quotation } from '@/features/quotations/types';

export type PdfRenderOptions = {
  includeWatermark?: boolean;
};

type PdfColor = readonly [number, number, number];

type PdfPageOp =
  | {
      kind: 'text';
      x: number;
      y: number;
      text: string;
      size: number;
      bold: boolean;
      color: PdfColor;
    }
  | {
      kind: 'line';
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      width: number;
      color: PdfColor;
    }
  | {
      kind: 'rect';
      x: number;
      y: number;
      width: number;
      height: number;
      fill?: PdfColor;
      stroke?: PdfColor;
      lineWidth?: number;
    };

// ─── Shared visual language ─────────────────────────────────────────────────

const PAGE_WIDTH = 595;
const PAGE_HEIGHT = 842;
const MARGIN_LEFT = 40;
const MARGIN_RIGHT = PAGE_WIDTH - 40;
const CONTENT_WIDTH = MARGIN_RIGHT - MARGIN_LEFT;
const PAGE_TOP = 792;
const CONTENT_BOTTOM = 68;
const FOOTER_RULE_Y = 46;
const FOOTER_TEXT_Y = 32;

const COLORS = {
  text: [0.063, 0.094, 0.157] as PdfColor,
  textSecondary: [0.4, 0.43, 0.45] as PdfColor,
  muted: [0.51, 0.54, 0.56] as PdfColor,
  accent: [0, 0.294, 0.251] as PdfColor,
  money: [0.141, 0.486, 0.184] as PdfColor,
  border: [0.843, 0.906, 0.855] as PdfColor,
  hairline: [0.89, 0.92, 0.89] as PdfColor,
  surface: [0.969, 0.976, 0.969] as PdfColor,
  headerBg: [0.898, 0.945, 0.929] as PdfColor,
  white: [1, 1, 1] as PdfColor,
  warningBg: [1, 0.973, 0.914] as PdfColor,
  warningBorder: [0.851, 0.718, 0.478] as PdfColor,
  warningText: [0.384, 0.294, 0.125] as PdfColor,
  draftBg: [1, 0.961, 0.961] as PdfColor,
  draftBorder: [0.722, 0.361, 0.361] as PdfColor,
  draftText: [0.541, 0.122, 0.122] as PdfColor,
} as const;

const FONT_REGULAR = 8.8;

// Helvetica advance widths (1/1000 em) for printable ASCII. Approximate
// bold widths are derived in measureText; this keeps wrapping predictable
// without adding a font-measurement dependency.
const HELVETICA_WIDTHS: Record<string, number> = {
  ' ': 278, '!': 278, '"': 355, '#': 556, '$': 556, '%': 889, '&': 667,
  "'": 191, '(': 333, ')': 333, '*': 389, '+': 584, ',': 278, '-': 333,
  '.': 278, '/': 278, '0': 556, '1': 556, '2': 556, '3': 556, '4': 556,
  '5': 556, '6': 556, '7': 556, '8': 556, '9': 556, ':': 278, ';': 278,
  '<': 584, '=': 584, '>': 584, '?': 556, '@': 1015, 'A': 667, 'B': 667,
  'C': 722, 'D': 722, 'E': 667, 'F': 611, 'G': 778, 'H': 722, 'I': 278,
  'J': 500, 'K': 667, 'L': 556, 'M': 833, 'N': 722, 'O': 778, 'P': 667,
  'Q': 778, 'R': 722, 'S': 667, 'T': 611, 'U': 722, 'V': 667, 'W': 944,
  'X': 667, 'Y': 667, 'Z': 611, '[': 278, '\\': 278, ']': 278, '^': 469,
  '_': 556, '`': 333, 'a': 556, 'b': 556, 'c': 500, 'd': 556, 'e': 556,
  'f': 278, 'g': 556, 'h': 556, 'i': 222, 'j': 222, 'k': 500, 'l': 222,
  'm': 833, 'n': 556, 'o': 556, 'p': 556, 'q': 556, 'r': 333, 's': 500,
  't': 278, 'u': 556, 'v': 500, 'w': 722, 'x': 500, 'y': 500, 'z': 500,
  '{': 334, '|': 260, '}': 334, '~': 584,
};

function toPdfAscii(value: string): string {
  return value
    .replace(/₹/g, 'INR ')
    .replace(/[—–−]/g, '-')
    .replace(/·/g, '|')
    .replace(/…/g, '...')
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E]/g, ' ');
}

function escapePdfText(value: string): string {
  return toPdfAscii(value)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function measureText(value: string, size: number, bold = false): number {
  const clean = toPdfAscii(value);
  let width = 0;
  for (const char of clean) {
    width += HELVETICA_WIDTHS[char] ?? 556;
  }
  return (width / 1000) * size * (bold ? 1.04 : 1);
}

function wrapTextByWidth(
  value: string,
  maxWidth: number,
  size: number,
  bold = false
): string[] {
  const raw = String(value ?? '').trim();
  if (!raw) return ['-'];
  const safeWidth = Math.max(maxWidth, size * 3);
  const lines: string[] = [];

  // Split first: toPdfAscii turns newlines into spaces.
  for (const paragraph of raw.split(/\r\n?|\n/).map(toPdfAscii)) {
    const words = paragraph.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push('');
      continue;
    }
    let current = '';
    for (const word of words) {
      if (measureText(word, size, bold) > safeWidth) {
        if (current) {
          lines.push(current);
          current = '';
        }
        let chunk = '';
        for (const char of word) {
          if (chunk && measureText(chunk + char, size, bold) > safeWidth) {
            lines.push(chunk);
            chunk = char;
          } else {
            chunk += char;
          }
        }
        if (chunk) current = chunk;
        continue;
      }
      const next = current ? `${current} ${word}` : word;
      if (measureText(next, size, bold) > safeWidth) {
        lines.push(current);
        current = word;
      } else {
        current = next;
      }
    }
    if (current) lines.push(current);
  }

  return lines.length > 0 ? lines : ['-'];
}

function formatPdfMoney(value: number): string {
  const abs = Math.abs(value);
  const formatted = abs.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return value < 0 ? `-INR ${formatted}` : `INR ${formatted}`;
}

function formatPdfDate(value: string | null | undefined): string {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function displayValue(value: string | null | undefined): string {
  const trimmed = value?.trim();
  return trimmed ? trimmed : '-';
}

// ─── Page layout engine ─────────────────────────────────────────────────────

type TextOptions = {
  size?: number;
  bold?: boolean;
  color?: PdfColor;
  align?: 'left' | 'right' | 'center';
};

type RectOptions = {
  fill?: PdfColor;
  stroke?: PdfColor;
  lineWidth?: number;
};

class PdfLayout {
  readonly pages: PdfPageOp[][] = [[]];
  y = PAGE_TOP;

  constructor(private readonly headerMeta: { title: string; number: string }) {}

  private get currentPage(): PdfPageOp[] {
    return this.pages[this.pages.length - 1];
  }

  /** `top` and the returned baseline are PDF coordinates (origin bottom-left). */
  private baseline(top: number, lineHeight: number, size: number): number {
    return top - (lineHeight - size) / 2 - size * 0.72;
  }

  addText(text: string, x: number, top: number, lineHeight: number, options: TextOptions = {}): void {
    const size = options.size ?? FONT_REGULAR;
    const bold = options.bold ?? false;
    const clean = toPdfAscii(text);
    const align = options.align ?? 'left';
    let drawX = x;
    if (align === 'right') {
      drawX = x - measureText(clean, size, bold);
    } else if (align === 'center') {
      drawX = x - measureText(clean, size, bold) / 2;
    }
    this.currentPage.push({
      kind: 'text',
      x: drawX,
      y: this.baseline(top, lineHeight, size),
      text: clean,
      size,
      bold,
      color: options.color ?? COLORS.text,
    });
  }

  addRule(x1: number, x2: number, y: number, color: PdfColor = COLORS.border, width = 0.75): void {
    this.currentPage.push({ kind: 'line', x1, y1: y, x2, y2: y, width, color });
  }

  addRect(x: number, top: number, width: number, height: number, options: RectOptions = {}): void {
    this.currentPage.push({
      kind: 'rect',
      x,
      y: top - height,
      width,
      height,
      fill: options.fill,
      stroke: options.stroke,
      lineWidth: options.lineWidth ?? 0.75,
    });
  }

  newPage(): void {
    this.pages.push([]);
    this.y = PAGE_TOP;
    if (this.pages.length <= 1) return;
    this.addText(
      `${this.headerMeta.title}  |  ${this.headerMeta.number}  (continued)`,
      MARGIN_LEFT,
      this.y,
      14,
      { size: 9.2, bold: true, color: COLORS.accent }
    );
    this.addText('QuoteFlow', MARGIN_RIGHT, this.y, 14, {
      size: 8.5,
      bold: true,
      color: COLORS.muted,
      align: 'right',
    });
    this.y -= 16;
    this.addRule(MARGIN_LEFT, MARGIN_RIGHT, this.y, COLORS.accent, 0.9);
    this.y -= 14;
  }

  ensureSpace(height: number): boolean {
    if (this.y - height < CONTENT_BOTTOM) {
      this.newPage();
      return true;
    }
    return false;
  }

  paragraph(
    text: string,
    options: {
      x?: number;
      width?: number;
      size?: number;
      lineHeight?: number;
      color?: PdfColor;
      bold?: boolean;
    } = {}
  ): void {
    const x = options.x ?? MARGIN_LEFT;
    const width = options.width ?? CONTENT_WIDTH;
    const size = options.size ?? FONT_REGULAR;
    const lineHeight = options.lineHeight ?? size * 1.4;
    const lines = wrapTextByWidth(text, width, size, options.bold ?? false);
    for (const line of lines) {
      this.ensureSpace(lineHeight);
      if (line) {
        this.addText(line, x, this.y, lineHeight, {
          size,
          bold: options.bold,
          color: options.color ?? COLORS.text,
        });
      }
      this.y -= lineHeight;
    }
  }
}

function drawSectionTitle(layout: PdfLayout, title: string): void {
  layout.ensureSpace(22);
  layout.addText(toPdfAscii(title).toUpperCase(), MARGIN_LEFT, layout.y, 12, {
    size: 8.3,
    bold: true,
    color: COLORS.textSecondary,
  });
  layout.y -= 12;
  layout.addRule(MARGIN_LEFT, MARGIN_RIGHT, layout.y, COLORS.border, 0.75);
  layout.y -= 9;
}

function drawHeader(
  layout: PdfLayout,
  spec: {
    title: string;
    subtitle: string;
    number: string;
    status: string;
    banner?: { message: string; bg: PdfColor; border: PdfColor; textColor: PdfColor };
  }
): void {
  const top = layout.y;
  layout.addText(spec.title, MARGIN_LEFT, top, 28, {
    size: 21,
    bold: true,
    color: COLORS.accent,
  });
  layout.addText(spec.subtitle, MARGIN_LEFT, top - 26, 13, {
    size: 9.2,
    color: COLORS.textSecondary,
  });

  layout.addText(spec.number, MARGIN_RIGHT, top, 18, {
    size: 12.5,
    bold: true,
    color: COLORS.text,
    align: 'right',
  });

  const pillText = toPdfAscii(spec.status).toUpperCase();
  const pillWidth = measureText(pillText, 7.4, true) + 18;
  const pillHeight = 18;
  const pillTop = top - 25;
  const pillX = MARGIN_RIGHT - pillWidth;
  layout.addRect(pillX, pillTop, pillWidth, pillHeight, {
    fill: COLORS.headerBg,
    stroke: COLORS.border,
    lineWidth: 0.75,
  });
  layout.addText(pillText, pillX + 9, pillTop, pillHeight, {
    size: 7.4,
    bold: true,
    color: COLORS.accent,
  });

  layout.y = top - 54;
  layout.addRule(MARGIN_LEFT, MARGIN_RIGHT, layout.y, COLORS.accent, 1.5);
  layout.y -= 15;

  if (spec.banner) {
    const bannerHeight = 23;
    layout.ensureSpace(bannerHeight + 10);
    const bannerTop = layout.y;
    layout.addRect(MARGIN_LEFT, bannerTop, CONTENT_WIDTH, bannerHeight, {
      fill: spec.banner.bg,
      stroke: spec.banner.border,
      lineWidth: 1,
    });
    layout.addText(spec.banner.message, MARGIN_LEFT + CONTENT_WIDTH / 2, bannerTop, bannerHeight, {
      size: 8.8,
      bold: true,
      color: spec.banner.textColor,
      align: 'center',
    });
    layout.y -= bannerHeight + 10;
  }
}

function drawWarningBox(
  layout: PdfLayout,
  message: string,
  palette: { bg: PdfColor; border: PdfColor; text: PdfColor } = {
    bg: COLORS.warningBg,
    border: COLORS.warningBorder,
    text: COLORS.warningText,
  }
): void {
  const size = 7.8;
  const lineHeight = 10.5;
  const padding = 8;
  const innerWidth = CONTENT_WIDTH - padding * 2;
  const lines = wrapTextByWidth(message, innerWidth, size, false);
  const boxHeight = padding * 2 + lines.length * lineHeight;
  layout.ensureSpace(boxHeight + 8);
  const boxTop = layout.y;
  layout.addRect(MARGIN_LEFT, boxTop, CONTENT_WIDTH, boxHeight, {
    fill: palette.bg,
    stroke: palette.border,
    lineWidth: 0.75,
  });
  let lineTop = boxTop - padding;
  for (const line of lines) {
    layout.addText(line, MARGIN_LEFT + padding, lineTop, lineHeight, {
      size,
      color: palette.text,
    });
    lineTop -= lineHeight;
  }
  layout.y = boxTop - boxHeight;
}

type PartyField = { label: string; value: string | null | undefined };

function measurePartyColumn(fields: PartyField[], width: number) {
  const size = 9.3;
  const lineHeight = 12.4;
  const labelHeight = 10.5;
  const rowGap = 4;
  return fields.map((field) => {
    const lines = wrapTextByWidth(displayValue(field.value), width, size, false);
    return {
      label: field.label,
      lines,
      height: labelHeight + lines.length * lineHeight + rowGap,
    };
  });
}

function drawPartyColumn(
  layout: PdfLayout,
  x: number,
  width: number,
  title: string,
  rows: ReturnType<typeof measurePartyColumn>,
  top: number
): void {
  layout.addText(toPdfAscii(title).toUpperCase(), x, top, 12, {
    size: 8.3,
    bold: true,
    color: COLORS.textSecondary,
  });
  layout.addRule(x, x + width, top - 12, COLORS.border, 0.75);
  let rowTop = top - 20;
  for (const row of rows) {
    layout.addText(row.label.toUpperCase(), x, rowTop, 10, {
      size: 6.9,
      bold: true,
      color: COLORS.muted,
    });
    rowTop -= 10.5;
    for (const line of row.lines) {
      layout.addText(line, x, rowTop, 12.4, {
        size: 9.3,
        color: line === '-' ? COLORS.muted : COLORS.text,
      });
      rowTop -= 12.4;
    }
    rowTop -= 4;
  }
}

function drawPartyGrid(
  layout: PdfLayout,
  left: { title: string; fields: PartyField[] },
  right: { title: string; fields: PartyField[] }
): void {
  const gap = 24;
  const colWidth = (CONTENT_WIDTH - gap) / 2;
  const leftRows = measurePartyColumn(left.fields, colWidth);
  const rightRows = measurePartyColumn(right.fields, colWidth);
  const leftHeight = 20 + leftRows.reduce((sum, row) => sum + row.height, 0);
  const rightHeight = 20 + rightRows.reduce((sum, row) => sum + row.height, 0);
  const blockHeight = Math.max(leftHeight, rightHeight);
  layout.ensureSpace(blockHeight + 10);
  const top = layout.y;
  drawPartyColumn(layout, MARGIN_LEFT, colWidth, left.title, leftRows, top);
  drawPartyColumn(layout, MARGIN_LEFT + colWidth + gap, colWidth, right.title, rightRows, top);
  layout.y = top - blockHeight - 12;
}

type InfoEntry = { label: string; value: string | null | undefined };

function drawInfoGrid(layout: PdfLayout, title: string, entries: InfoEntry[]): void {
  const padding = 10;
  const gap = 16;
  const innerWidth = CONTENT_WIDTH - padding * 2;
  const colWidth = (innerWidth - gap) / 2;
  const labelHeight = 10;
  const valueSize = 9.1;
  const valueLineHeight = 12;
  const rowGap = 6;

  const cells = entries.map((entry) => ({
    label: entry.label,
    lines: wrapTextByWidth(displayValue(entry.value), colWidth, valueSize, false),
  }));

  const rowHeights: number[] = [];
  for (let i = 0; i < cells.length; i += 2) {
    const leftHeight = labelHeight + cells[i].lines.length * valueLineHeight;
    const rightCell = cells[i + 1];
    const rightHeight = rightCell
      ? labelHeight + rightCell.lines.length * valueLineHeight
      : 0;
    rowHeights.push(Math.max(leftHeight, rightHeight));
  }
  const boxHeight =
    padding * 2 + rowHeights.reduce((sum, height) => sum + height, 0) + Math.max(0, rowHeights.length - 1) * rowGap;

  layout.ensureSpace(22 + boxHeight + 10);
  drawSectionTitle(layout, title);
  const boxTop = layout.y;
  layout.addRect(MARGIN_LEFT, boxTop, CONTENT_WIDTH, boxHeight, {
    fill: COLORS.surface,
    stroke: COLORS.border,
    lineWidth: 0.75,
  });

  let rowTop = boxTop - padding;
  for (let rowIndex = 0; rowIndex < cells.length; rowIndex += 2) {
    const leftCell = cells[rowIndex];
    const rightCell = cells[rowIndex + 1];
    const drawCell = (cell: typeof leftCell, x: number) => {
      layout.addText(cell.label.toUpperCase(), x, rowTop, 10, {
        size: 6.9,
        bold: true,
        color: COLORS.muted,
      });
      let valueTop = rowTop - labelHeight;
      for (const line of cell.lines) {
        layout.addText(line, x, valueTop, valueLineHeight, {
          size: valueSize,
          color: line === '-' ? COLORS.muted : COLORS.text,
        });
        valueTop -= valueLineHeight;
      }
    };
    drawCell(leftCell, MARGIN_LEFT + padding);
    if (rightCell) {
      drawCell(rightCell, MARGIN_LEFT + padding + colWidth + gap);
    }
    rowTop -= rowHeights[rowIndex / 2] + rowGap;
  }

  layout.y = boxTop - boxHeight - 14;
}

type TableColumn = {
  label: string;
  width: number;
  align: 'left' | 'right';
};

type TableRow = {
  cells: {
    lines: string[];
    sublines?: string[];
    color?: PdfColor;
    bold?: boolean;
  }[];
};

const CELL_PAD_X = 5;
const CELL_PAD_Y = 6;
const DESC_SIZE = 8.6;
const DESC_LINE_HEIGHT = 11.4;
const SUB_SIZE = 7.1;
const SUB_LINE_HEIGHT = 9.3;
const CELL_SIZE = 8.2;
const CELL_LINE_HEIGHT = 11;

function measureTableRow(row: TableRow): number {
  let maxHeight = 0;
  for (const cell of row.cells) {
    const mainHeight = cell.lines.length * (cell.bold ? DESC_LINE_HEIGHT : CELL_LINE_HEIGHT);
    const subHeight = (cell.sublines?.length ?? 0) * SUB_LINE_HEIGHT;
    maxHeight = Math.max(maxHeight, mainHeight + subHeight);
  }
  return Math.max(22, maxHeight + CELL_PAD_Y * 2);
}

function drawTableHeader(layout: PdfLayout, columns: TableColumn[]): void {
  const headerHeight = 23;
  layout.addRect(MARGIN_LEFT, layout.y, CONTENT_WIDTH, headerHeight, {
    fill: COLORS.headerBg,
  });
  let x = MARGIN_LEFT;
  for (const column of columns) {
    const align = column.align;
    const anchorX = align === 'right' ? x + column.width - CELL_PAD_X : x + CELL_PAD_X;
    layout.addText(column.label, anchorX, layout.y, headerHeight, {
      size: 7.2,
      bold: true,
      color: COLORS.textSecondary,
      align,
    });
    x += column.width;
  }
  layout.addRule(MARGIN_LEFT, MARGIN_RIGHT, layout.y - headerHeight, COLORS.border, 0.9);
  layout.y -= headerHeight;
}

function drawItemsTable(
  layout: PdfLayout,
  title: string,
  columns: TableColumn[],
  rows: TableRow[]
): void {
  drawSectionTitle(layout, title);
  const minimumSpace = 23 + 24;
  if (layout.y - minimumSpace < CONTENT_BOTTOM) {
    layout.newPage();
  }
  drawTableHeader(layout, columns);

  if (rows.length === 0) {
    layout.ensureSpace(24);
    layout.addText('No items', MARGIN_LEFT + CELL_PAD_X, layout.y, 24, {
      size: 8.6,
      color: COLORS.muted,
    });
    layout.y -= 24;
    layout.addRule(MARGIN_LEFT, MARGIN_RIGHT, layout.y, COLORS.hairline, 0.75);
    layout.y -= 12;
    return;
  }

  for (const row of rows) {
    const rowHeight = measureTableRow(row);
    if (layout.y - rowHeight < CONTENT_BOTTOM) {
      layout.newPage();
      drawTableHeader(layout, columns);
    }
    const rowTop = layout.y;
    let x = MARGIN_LEFT;
    for (let i = 0; i < columns.length; i++) {
      const column = columns[i];
      const cell = row.cells[i];
      const anchorX =
        column.align === 'right' ? x + column.width - CELL_PAD_X : x + CELL_PAD_X;
      let lineTop = rowTop - CELL_PAD_Y;
      const mainLineHeight = cell.bold ? DESC_LINE_HEIGHT : CELL_LINE_HEIGHT;
      const mainSize = cell.bold ? DESC_SIZE : CELL_SIZE;
      for (const line of cell.lines) {
        layout.addText(line, anchorX, lineTop, mainLineHeight, {
          size: mainSize,
          bold: cell.bold,
          color: cell.color ?? (line === '-' ? COLORS.muted : COLORS.text),
          align: column.align,
        });
        lineTop -= mainLineHeight;
      }
      for (const subline of cell.sublines ?? []) {
        layout.addText(subline, anchorX, lineTop, SUB_LINE_HEIGHT, {
          size: SUB_SIZE,
          color: COLORS.textSecondary,
          align: column.align,
        });
        lineTop -= SUB_LINE_HEIGHT;
      }
      x += column.width;
    }
    layout.addRule(MARGIN_LEFT, MARGIN_RIGHT, rowTop - rowHeight, COLORS.hairline, 0.65);
    layout.y = rowTop - rowHeight;
  }
  layout.y -= 12;
}

type TotalRow = {
  label: string;
  value: string;
  grand?: boolean;
};

function drawTotals(layout: PdfLayout, rows: TotalRow[]): void {
  const boxWidth = 252;
  const boxX = MARGIN_RIGHT - boxWidth;
  const padding = 8;
  const regularHeight = 18;
  const grandHeight = 26;
  const boxHeight =
    padding * 2 +
    rows.reduce((sum, row) => sum + (row.grand ? grandHeight : regularHeight), 0);
  layout.ensureSpace(boxHeight + 14);
  const boxTop = layout.y;
  layout.addRect(boxX, boxTop, boxWidth, boxHeight, {
    fill: COLORS.surface,
    stroke: COLORS.border,
    lineWidth: 0.75,
  });
  let rowTop = boxTop - padding;
  for (const row of rows) {
    const height = row.grand ? grandHeight : regularHeight;
    if (row.grand) {
      layout.addRule(boxX + 8, boxX + boxWidth - 8, rowTop, COLORS.accent, 1);
    }
    layout.addText(row.label, boxX + 10, rowTop, height, {
      size: row.grand ? 10 : 8.6,
      bold: row.grand ?? false,
      color: row.grand ? COLORS.text : COLORS.textSecondary,
    });
    layout.addText(row.value, boxX + boxWidth - 10, rowTop, height, {
      size: row.grand ? 10.8 : 8.6,
      bold: true,
      color: COLORS.money,
      align: 'right',
    });
    rowTop -= height;
  }
  layout.y = boxTop - boxHeight - 14;
}

function drawFooterPages(pages: PdfPageOp[][]): void {
  const footerText = 'Generated using QuoteFlow. Verify all details before sharing or relying on this document.';
  pages.forEach((page, index) => {
    page.push({
      kind: 'line',
      x1: MARGIN_LEFT,
      y1: FOOTER_RULE_Y,
      x2: MARGIN_RIGHT,
      y2: FOOTER_RULE_Y,
      width: 0.75,
      color: COLORS.border,
    });
    const cleanFooter = toPdfAscii(footerText);
    page.push({
      kind: 'text',
      x: MARGIN_LEFT,
      y: FOOTER_TEXT_Y,
      text: cleanFooter,
      size: 7,
      bold: false,
      color: COLORS.muted,
    });
    const pageLabel = `Page ${index + 1} of ${pages.length}`;
    page.push({
      kind: 'text',
      x: MARGIN_RIGHT - measureText(pageLabel, 7, false),
      y: FOOTER_TEXT_Y,
      text: pageLabel,
      size: 7,
      bold: false,
      color: COLORS.muted,
    });
  });
}

// ─── PDF byte rendering ─────────────────────────────────────────────────────

function colorCommand(color: PdfColor): string {
  return `${color[0]} ${color[1]} ${color[2]}`;
}

function renderPageOps(ops: PdfPageOp[], includeWatermark: boolean): string {
  const commands: string[] = [];

  if (includeWatermark) {
    const watermark = 'QuoteFlow';
    const size = 62;
    const angle = (32 * Math.PI) / 180;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const textWidth = measureText(watermark, size, true);
    const centerX = PAGE_WIDTH / 2;
    const centerY = PAGE_HEIGHT / 2;
    const startX = centerX - (textWidth / 2) * cos;
    const startY = centerY - (textWidth / 2) * sin;
    commands.push('q');
    commands.push('/GS1 gs');
    commands.push(`${colorCommand(COLORS.accent)} rg`);
    commands.push('BT');
    commands.push(`/F2 ${size} Tf`);
    commands.push(
      `${cos.toFixed(3)} ${sin.toFixed(3)} ${(-sin).toFixed(3)} ${cos.toFixed(3)} ${startX.toFixed(1)} ${startY.toFixed(1)} Tm`
    );
    commands.push(`(${escapePdfText(watermark)}) Tj`);
    commands.push('ET');
    commands.push('Q');
  }

  for (const op of ops) {
    if (op.kind === 'text') {
      const font = op.bold ? '/F2' : '/F1';
      commands.push('BT');
      commands.push(`${colorCommand(op.color)} rg`);
      commands.push(`${font} ${op.size.toFixed(2)} Tf`);
      commands.push(`1 0 0 1 ${op.x.toFixed(2)} ${op.y.toFixed(2)} Tm`);
      commands.push(`(${escapePdfText(op.text)}) Tj`);
      commands.push('ET');
    } else if (op.kind === 'line') {
      commands.push('q');
      commands.push(`${colorCommand(op.color)} RG`);
      commands.push(`${op.width.toFixed(2)} w`);
      commands.push(
        `${op.x1.toFixed(2)} ${op.y1.toFixed(2)} m ${op.x2.toFixed(2)} ${op.y2.toFixed(2)} l S`
      );
      commands.push('Q');
    } else {
      const x = op.x.toFixed(2);
      const y = op.y.toFixed(2);
      const width = op.width.toFixed(2);
      const height = op.height.toFixed(2);
      if (op.fill) {
        commands.push('q');
        commands.push(`${colorCommand(op.fill)} rg`);
        commands.push(`${x} ${y} ${width} ${height} re f`);
        commands.push('Q');
      }
      if (op.stroke) {
        commands.push('q');
        commands.push(`${colorCommand(op.stroke)} RG`);
        commands.push(`${(op.lineWidth ?? 0.75).toFixed(2)} w`);
        commands.push(`${x} ${y} ${width} ${height} re S`);
        commands.push('Q');
      }
    }
  }

  return commands.join('\n');
}

function buildPdfFromPages(pages: PdfPageOp[][], includeWatermark: boolean): Uint8Array {
  const objects: string[] = [];
  const addObject = (body: string): number => {
    objects.push(body);
    return objects.length;
  };

  const regularFontId = addObject('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const boldFontId = addObject('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');
  const transparencyId = addObject('<< /Type /ExtGState /ca 0.07 /CA 0.07 >>');
  const pagesId = addObject('');
  const pageIds: number[] = [];

  for (const pageOps of pages) {
    const stream = renderPageOps(pageOps, includeWatermark);
    const contentId = addObject(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    const pageId = addObject(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources << /Font << /F1 ${regularFontId} 0 R /F2 ${boldFontId} 0 R >> /ExtGState << /GS1 ${transparencyId} 0 R >> >> /Contents ${contentId} 0 R >>`
    );
    pageIds.push(pageId);
  }

  objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds
    .map((id) => `${id} 0 R`)
    .join(' ')}] /Count ${pageIds.length} >>`;
  const catalogId = addObject(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`);

  const chunks: string[] = ['%PDF-1.4\n'];
  const offsets: number[] = [0];
  let currentOffset = chunks[0].length;
  for (let i = 0; i < objects.length; i += 1) {
    offsets.push(currentOffset);
    const objectString = `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
    chunks.push(objectString);
    currentOffset += objectString.length;
  }

  const xrefOffset = currentOffset;
  chunks.push(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`);
  for (let i = 1; i <= objects.length; i += 1) {
    chunks.push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  chunks.push(
    `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  );

  const full = chunks.join('');
  const bytes = new Uint8Array(full.length);
  for (let i = 0; i < full.length; i += 1) {
    bytes[i] = full.charCodeAt(i) & 0xff;
  }
  return bytes;
}

// ─── Shared document sections ───────────────────────────────────────────────

function drawNotes(layout: PdfLayout, title: string, text: string | null | undefined): void {
  if (!text?.trim()) return;
  layout.ensureSpace(22 + 26);
  drawSectionTitle(layout, title);
  layout.paragraph(text, { size: 8.8, lineHeight: 12.6 });
  layout.y -= 10;
}

// ─── Quotation document ─────────────────────────────────────────────────────

const QUOTATION_TABLE_COLUMNS: TableColumn[] = [
  { label: '#', width: 24, align: 'left' },
  { label: 'Description', width: 206, align: 'left' },
  { label: 'Qty', width: 38, align: 'right' },
  { label: 'Rate', width: 82, align: 'right' },
  { label: 'Discount', width: 60, align: 'right' },
  { label: 'Amount', width: 105, align: 'right' },
];

export function buildQuotationPdfBytes(
  quotation: Quotation,
  businessProfile?: BusinessProfile | null,
  options: PdfRenderOptions = {}
): Uint8Array {
  const includeWatermark = options.includeWatermark === true;
  const layout = new PdfLayout({
    title: 'QUOTATION',
    number: quotation.quotationNumber,
  });

  drawHeader(layout, {
    title: 'QUOTATION',
    subtitle: 'Quotation document - not an invoice',
    number: quotation.quotationNumber,
    status: quotation.status,
  });

  const client = quotation.clientSnapshot;
  drawPartyGrid(
    layout,
    {
      title: 'From',
      fields: [
        { label: 'Business', value: businessProfile?.businessName },
        { label: 'Owner', value: businessProfile?.ownerName },
        { label: 'GSTIN', value: businessProfile?.gstin },
        { label: 'Address', value: businessProfile?.address },
        { label: 'State code', value: businessProfile?.stateCode },
      ],
    },
    {
      title: 'Prepared for',
      fields: [
        { label: 'Name', value: client?.name },
        { label: 'Business', value: client?.businessName },
        { label: 'Phone', value: client?.phone },
        { label: 'Email', value: client?.email },
        { label: 'Address', value: client?.billingAddress },
        { label: 'GSTIN', value: client?.gstin },
      ],
    }
  );

  drawInfoGrid(layout, 'Document details', [
    { label: 'Quotation number', value: quotation.quotationNumber },
    { label: 'Status', value: quotation.status },
    { label: 'Created', value: formatPdfDate(quotation.createdAt) },
    { label: 'Last updated', value: formatPdfDate(quotation.updatedAt) },
  ]);

  const descriptionWidth = QUOTATION_TABLE_COLUMNS[1].width - CELL_PAD_X * 2;
  const numericWidth = (columnIndex: number) =>
    QUOTATION_TABLE_COLUMNS[columnIndex].width - CELL_PAD_X * 2;
  const rows: TableRow[] = quotation.items.map((item, index) => ({
    cells: [
      { lines: [String(index + 1)] },
      { lines: wrapTextByWidth(item.description, descriptionWidth, DESC_SIZE, true), bold: true },
      { lines: wrapTextByWidth(String(item.quantity), numericWidth(2), CELL_SIZE, false) },
      { lines: wrapTextByWidth(formatPdfMoney(item.unitRate), numericWidth(3), CELL_SIZE, false) },
      { lines: wrapTextByWidth(`${item.discountPercent}%`, numericWidth(4), CELL_SIZE, false) },
      { lines: wrapTextByWidth(formatPdfMoney(item.total), numericWidth(5), CELL_SIZE, true), bold: true },
    ],
  }));
  drawItemsTable(layout, 'Items', QUOTATION_TABLE_COLUMNS, rows);

  const totalRows: TotalRow[] = [
    { label: 'Subtotal', value: formatPdfMoney(quotation.subtotal) },
  ];
  if (quotation.discountAmount > 0) {
    totalRows.push({
      label: `Discount (${quotation.discountPercent}%)`,
      value: `-${formatPdfMoney(quotation.discountAmount)}`,
    });
  }
  totalRows.push({
    label: 'Grand total',
    value: formatPdfMoney(quotation.grandTotal),
    grand: true,
  });
  drawTotals(layout, totalRows);

  drawNotes(layout, 'Notes', quotation.notes);
  drawFooterPages(layout.pages);
  return buildPdfFromPages(layout.pages, includeWatermark);
}

// ─── Invoice document ───────────────────────────────────────────────────────

const INVOICE_DOCUMENT_LABELS: Record<Invoice['documentType'], string> = {
  tax_invoice: 'TAX INVOICE',
  bill_of_supply: 'BILL OF SUPPLY',
  non_gst_invoice: 'NON-GST INVOICE',
};

const INVOICE_TABLE_COLUMNS: TableColumn[] = [
  { label: '#', width: 18, align: 'left' },
  { label: 'Description / HSN', width: 168, align: 'left' },
  { label: 'Qty', width: 30, align: 'right' },
  { label: 'Rate', width: 66, align: 'right' },
  { label: 'Disc.', width: 38, align: 'right' },
  { label: 'GST', width: 38, align: 'right' },
  { label: 'Taxable', width: 75, align: 'right' },
  { label: 'Total', width: 82, align: 'right' },
];

export function buildInvoicePdfBytes(
  invoice: Invoice,
  options: PdfRenderOptions = {}
): Uint8Array {
  const includeWatermark = options.includeWatermark === true;
  const documentLabel = INVOICE_DOCUMENT_LABELS[invoice.documentType];
  const numberLabel = invoice.invoiceNumber ?? 'DRAFT';
  const layout = new PdfLayout({ title: documentLabel, number: numberLabel });

  const subtitle =
    invoice.status === 'draft'
      ? 'Draft invoice preview'
      : invoice.status === 'cancelled'
        ? 'Cancelled invoice record'
        : 'Finalized invoice';
  const banner =
    invoice.status === 'draft'
      ? {
          message: 'DRAFT - NOT A TAX INVOICE',
          bg: COLORS.draftBg,
          border: COLORS.draftBorder,
          textColor: COLORS.draftText,
        }
      : invoice.status === 'cancelled'
        ? {
            message: 'CANCELLED - NUMBER RETAINED IN RECORD',
            bg: COLORS.warningBg,
            border: COLORS.warningBorder,
            textColor: COLORS.warningText,
          }
        : undefined;

  drawHeader(layout, {
    title: documentLabel,
    subtitle,
    number: numberLabel,
    status: invoice.status,
    banner,
  });

  if (invoice.status === 'draft') {
    drawWarningBox(
      layout,
      'Draft invoice. Finalize to assign a sequential invoice number before issuing to a client.'
    );
    layout.y -= 12;
  }

  const supplier = invoice.supplierSnapshot;
  const client = invoice.clientSnapshot;
  drawPartyGrid(
    layout,
    {
      title: 'Supplier',
      fields: [
        { label: 'Name', value: supplier?.name },
        { label: 'Business', value: supplier?.businessName },
        { label: 'GSTIN', value: supplier?.gstin },
        { label: 'Address', value: supplier?.address },
        { label: 'State code', value: supplier?.stateCode },
      ],
    },
    {
      title: 'Client',
      fields: [
        { label: 'Name', value: client?.name },
        { label: 'Business', value: client?.businessName },
        { label: 'Phone', value: client?.phone },
        { label: 'Email', value: client?.email },
        { label: 'GSTIN', value: client?.gstin },
        { label: 'Address', value: client?.billingAddress },
      ],
    }
  );

  drawInfoGrid(layout, 'Document and supply details', [
    { label: 'Document type', value: INVOICE_DOCUMENT_LABELS[invoice.documentType] },
    { label: 'Status', value: invoice.status },
    { label: 'Created', value: formatPdfDate(invoice.createdAt) },
    { label: 'Finalized', value: formatPdfDate(invoice.finalizedAt) },
    { label: 'Cancelled', value: formatPdfDate(invoice.cancelledAt) },
    { label: 'Place of supply', value: invoice.placeOfSupply },
    {
      label: 'Supply type',
      value: invoice.isInterState ? 'Inter-state - IGST' : 'Intra-state - CGST + SGST',
    },
    { label: 'Financial year', value: invoice.financialYear },
  ]);

  const descriptionWidth = INVOICE_TABLE_COLUMNS[1].width - CELL_PAD_X * 2;
  const numericWidth = (columnIndex: number) =>
    INVOICE_TABLE_COLUMNS[columnIndex].width - CELL_PAD_X * 2;
  const rows: TableRow[] = invoice.items.map((item, index) => {
    const sublines: string[] = [];
    const hsnLine = item.hsnSac ? `HSN/SAC: ${item.hsnSac}` : '';
    const treatmentLine = String(item.supplyTreatment).replace(/_/g, ' ');
    for (const sub of [hsnLine, treatmentLine]) {
      if (!sub) continue;
      sublines.push(...wrapTextByWidth(sub, descriptionWidth, SUB_SIZE, false));
    }
    return {
      cells: [
        { lines: [String(index + 1)] },
        {
          lines: wrapTextByWidth(item.description, descriptionWidth, DESC_SIZE, true),
          sublines,
          bold: true,
        },
        { lines: wrapTextByWidth(String(item.quantity), numericWidth(2), CELL_SIZE, false) },
        { lines: wrapTextByWidth(formatPdfMoney(item.unitRate), numericWidth(3), CELL_SIZE, false) },
        { lines: wrapTextByWidth(`${item.discountPercent}%`, numericWidth(4), CELL_SIZE, false) },
        { lines: wrapTextByWidth(`${item.gstRatePercent}%`, numericWidth(5), CELL_SIZE, false) },
        { lines: wrapTextByWidth(formatPdfMoney(item.taxableValue), numericWidth(6), CELL_SIZE, false) },
        {
          lines: wrapTextByWidth(formatPdfMoney(item.lineTotal), numericWidth(7), CELL_SIZE, true),
          bold: true,
        },
      ],
    };
  });
  drawItemsTable(layout, 'Line items', INVOICE_TABLE_COLUMNS, rows);

  const totalRows: TotalRow[] = [
    { label: 'Taxable value', value: formatPdfMoney(invoice.taxSummary.taxableTotal) },
  ];
  if (invoice.isInterState) {
    totalRows.push({ label: 'IGST', value: formatPdfMoney(invoice.taxSummary.totalIgst) });
  } else {
    totalRows.push({ label: 'CGST', value: formatPdfMoney(invoice.taxSummary.totalCgst) });
    totalRows.push({ label: 'SGST', value: formatPdfMoney(invoice.taxSummary.totalSgst) });
  }
  totalRows.push({ label: 'Total tax', value: formatPdfMoney(invoice.taxSummary.totalTax) });
  totalRows.push({
    label: 'Grand total',
    value: formatPdfMoney(invoice.taxSummary.grandTotal),
    grand: true,
  });
  drawTotals(layout, totalRows);

  drawNotes(layout, 'Notes', invoice.notes);
  drawNotes(layout, 'Terms & conditions', invoice.terms);
  drawWarningBox(
    layout,
    'GST treatment, tax calculations, and statutory validity should be reviewed by a qualified tax professional before filing. QuoteFlow does not provide e-invoicing, IRN, or QR verification.'
  );

  drawFooterPages(layout.pages);
  return buildPdfFromPages(layout.pages, includeWatermark);
}
