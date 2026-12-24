import { aiAnalysisParagraphs } from './AiAnalysisParagraphs';
import { formatBareLatexDisplay, formatLatexMathExpr, matchInlineMathAt } from '../state/LatexDisplayFormatter';

export type AiMarkdownBlockKind =
  'paragraph' | 'heading' | 'list' | 'table' | 'divider' | 'blockquote' | 'code' | 'math';

export interface AiMarkdownRun {
  id: number;
  text: string;
  bold: boolean;
  italic: boolean;
  strike: boolean;
  code: boolean;
}

export interface AiMarkdownCell {
  id: number;
  runs: AiMarkdownRun[];
}

export interface AiMarkdownRow {
  id: number;
  cells: AiMarkdownCell[];
}

export interface AiMarkdownBlock {
  id: number;
  key: string;
  kind: AiMarkdownBlockKind;
  heading: boolean;
  headingLevel: number;
  marker: string;
  indent: number;
  codeLang: string;
  runs: AiMarkdownRun[];
  rows: AiMarkdownRow[];
}

interface RawRun {
  text: string;
  bold: boolean;
  italic: boolean;
  strike: boolean;
  code: boolean;
}

interface InlineLinkMatch {
  label: string;
  url: string;
  nextIndex: number;
}

const SAFE_HTML_ENTITIES: Map<string, string> = new Map<string, string>([
  ['nbsp', ' '],
  ['lt', '<'],
  ['gt', '>'],
  ['amp', '&'],
  ['quot', '"'],
  ['#39', "'"],
  ['apos', "'"],
  ['le', '≤'],
  ['ge', '≥'],
  ['ne', '≠'],
  ['times', '×'],
  ['divide', '÷'],
  ['plusmn', '±']
]);

function decodeSafeHtmlEntities(text: string): string {
  if (!text.includes('&')) {
    return text;
  }
  return text.replace(/&(nbsp|lt|gt|amp|quot|#39|apos|le|ge|ne|times|divide|plusmn);/g,
    (full: string, entity: string): string => {
      const mapped = SAFE_HTML_ENTITIES.get(entity);
      return mapped !== undefined ? mapped : full;
    });
}

function isWordChar(ch: string): boolean {
  return (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || (ch >= '0' && ch <= '9') || ch === '_';
}

function isSpaceChar(ch: string): boolean {
  return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r';
}

function isEscapableMarkdownPunct(ch: string): boolean {
  return '*_`~[]()<>#|\\!-+=.'.includes(ch);
}

function findInlineCodeClose(text: string, start: number, tickCount: number): number {
  let i = start + tickCount;
  while (i < text.length) {
    if (text[i] === '`') {
      let count = 0;
      while (i + count < text.length && text[i + count] === '`') {
        count++;
      }
      if (count === tickCount) {
        return i;
      }
      i += count;
    } else {
      i++;
    }
  }
  return -1;
}

function trimCodeSpanContent(raw: string): string {
  if (raw.length >= 2 && raw.startsWith(' ') && raw.endsWith(' ') && raw.trim().length > 0) {
    return raw.slice(1, -1);
  }
  return raw;
}

function findInlineDelimiterClose(text: string, start: number, delim: string, checkWordBoundary: boolean): number {
  const len = delim.length;
  let i = start;
  while (i <= text.length - len) {
    const ch = text[i];
    if (ch === '\\' && i + 1 < text.length) {
      i += 2;
      continue;
    }
    if (ch === '`') {
      let ticks = 0;
      while (i + ticks < text.length && text[i + ticks] === '`') {
        ticks++;
      }
      const codeClose = findInlineCodeClose(text, i, ticks);
      if (codeClose >= 0) {
        i = codeClose + ticks;
        continue;
      }
      i += ticks;
      continue;
    }
    const math = matchInlineMathAt(text, i);
    if (math !== null) {
      i = math.end;
      continue;
    }
    if (text.startsWith(delim, i)) {
      if (len === 1 && i + 1 < text.length && text[i + 1] === delim) {
        // 遇到双符号（如 **）时跳过，避免把内层 * 误当外层 *
        i += 2;
        continue;
      }
      const prev = i > 0 ? text[i - 1] : '';
      const after = i + len < text.length ? text[i + len] : '';
      if (prev.length > 0 && !isSpaceChar(prev)) {
        if (!checkWordBoundary || after.length === 0 || !isWordChar(after)) {
          return i;
        }
      }
    }
    i++;
  }
  return -1;
}

function matchLinkAt(text: string, start: number): InlineLinkMatch | null {
  if (start >= text.length || text[start] !== '[') {
    return null;
  }
  let i = start + 1;
  let bracketDepth = 1;
  let labelEnd = -1;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '\n' || ch === '\r') {
      return null;
    }
    if (ch === '\\' && i + 1 < text.length) {
      i += 2;
      continue;
    }
    if (ch === '`') {
      let ticks = 0;
      while (i + ticks < text.length && text[i + ticks] === '`') {
        ticks++;
      }
      const close = findInlineCodeClose(text, i, ticks);
      if (close >= 0) {
        i = close + ticks;
        continue;
      }
      i += ticks;
      continue;
    }
    const math = matchInlineMathAt(text, i);
    if (math !== null) {
      i = math.end;
      continue;
    }
    if (ch === '[') {
      bracketDepth++;
    } else if (ch === ']') {
      bracketDepth--;
      if (bracketDepth === 0) {
        labelEnd = i;
        break;
      }
    }
    i++;
  }
  if (labelEnd < 0 || labelEnd + 1 >= text.length || text[labelEnd + 1] !== '(') {
    return null;
  }
  let j = labelEnd + 2;
  let parenDepth = 1;
  while (j < text.length) {
    const ch = text[j];
    if (ch === '\n' || ch === '\r') {
      return null;
    }
    if (ch === '\\' && j + 1 < text.length) {
      j += 2;
      continue;
    }
    if (ch === '(') {
      parenDepth++;
    } else if (ch === ')') {
      parenDepth--;
      if (parenDepth === 0) {
        const label = text.slice(start + 1, labelEnd);
        const url = text.slice(labelEnd + 2, j).trim();
        return { label, url, nextIndex: j + 1 };
      }
    }
    j++;
  }
  return null;
}

function matchBrTagAt(text: string, start: number): number {
  if (text[start] !== '<') {
    return -1;
  }
  const rest = text.slice(start, Math.min(text.length, start + 10));
  const match = /^<br\s*\/?>/i.exec(rest);
  return match !== null ? start + match[0].length : -1;
}

function pushRawRun(out: RawRun[], run: RawRun): void {
  if (run.text.length === 0) {
    return;
  }
  if (out.length > 0) {
    const last = out[out.length - 1];
    if (last.bold === run.bold && last.italic === run.italic && last.strike === run.strike && last.code === run.code) {
      last.text += run.text;
      return;
    }
  }
  out.push(run);
}

function scanInline(text: string, bold: boolean, italic: boolean, strike: boolean, out: RawRun[]): void {
  let pos = 0;
  let plain = '';

  const flushPlain = (): void => {
    if (plain.length > 0) {
      const formatted = formatBareLatexDisplay(decodeSafeHtmlEntities(plain));
      pushRawRun(out, { text: formatted, bold, italic, strike, code: false });
      plain = '';
    }
  };

  while (pos < text.length) {
    const ch = text[pos];

    // 1. Markdown 反斜杠转义（仅针对标点，保留 \alpha 等 LaTeX 命令给普通段处理）
    if (ch === '\\' && pos + 1 < text.length && isEscapableMarkdownPunct(text[pos + 1])) {
      // 保留 \[ 与 \( 给下方的行内公式扫描
      if (text[pos + 1] === '(' || text[pos + 1] === '[') {
        const mathCheck = matchInlineMathAt(text, pos);
        if (mathCheck !== null) {
          flushPlain();
          const rendered = formatLatexMathExpr(mathCheck.content);
          pushRawRun(out, { text: rendered, bold, italic, strike, code: false });
          pos = mathCheck.end;
          continue;
        }
      }
      plain += text[pos + 1];
      pos += 2;
      continue;
    }

    // 2. 行内代码 `...`
    if (ch === '`') {
      let ticks = 0;
      while (pos + ticks < text.length && text[pos + ticks] === '`') {
        ticks++;
      }
      const close = findInlineCodeClose(text, pos, ticks);
      if (close >= 0) {
        flushPlain();
        const codeContent = trimCodeSpanContent(text.slice(pos + ticks, close));
        pushRawRun(out, { text: codeContent, bold, italic, strike, code: true });
        pos = close + ticks;
        continue;
      }
      plain += text.slice(pos, pos + ticks);
      pos += ticks;
      continue;
    }

    // 3. 行内/行间公式 ($...$ / $$...$$ / \(...\) / \[...\])
    if (ch === '$' || ch === '\\') {
      const math = matchInlineMathAt(text, pos);
      if (math !== null) {
        flushPlain();
        const rendered = formatLatexMathExpr(math.content);
        pushRawRun(out, { text: rendered, bold, italic, strike, code: false });
        pos = math.end;
        continue;
      }
    }

    // 4. <br> 换行标签
    if (ch === '<') {
      const brEnd = matchBrTagAt(text, pos);
      if (brEnd >= 0) {
        flushPlain();
        pushRawRun(out, { text: '\n', bold, italic, strike, code: false });
        pos = brEnd;
        continue;
      }
    }

    // 5. 图片 ![alt](url) 与 链接 [label](url)
    if (ch === '!' && pos + 1 < text.length && text[pos + 1] === '[') {
      const img = matchLinkAt(text, pos + 1);
      if (img !== null) {
        flushPlain();
        const alt = img.label.trim();
        pushRawRun(out, { text: alt.length > 0 ? `[图片: ${alt}]` : '[图片]', bold, italic, strike, code: false });
        pos = img.nextIndex;
        continue;
      }
    }
    if (ch === '[') {
      const link = matchLinkAt(text, pos);
      if (link !== null) {
        flushPlain();
        scanInline(link.label, bold, italic, strike, out);
        pos = link.nextIndex;
        continue;
      }
    }

    // 6. 行内修饰：*** / ** / __ / ~~ / * / _
    if (text.startsWith('***', pos) && pos + 3 < text.length && !isSpaceChar(text[pos + 3])) {
      const close = findInlineDelimiterClose(text, pos + 3, '***', false);
      if (close > pos + 3) {
        flushPlain();
        scanInline(text.slice(pos + 3, close), true, true, strike, out);
        pos = close + 3;
        continue;
      }
    }
    if (text.startsWith('**', pos) && pos + 2 < text.length && !isSpaceChar(text[pos + 2])) {
      const close = findInlineDelimiterClose(text, pos + 2, '**', false);
      if (close > pos + 2) {
        flushPlain();
        scanInline(text.slice(pos + 2, close), true, italic, strike, out);
        pos = close + 2;
        continue;
      }
    }
    if (text.startsWith('__', pos) && pos + 2 < text.length && !isSpaceChar(text[pos + 2])) {
      const prevCh = pos > 0 ? text[pos - 1] : '';
      if (prevCh.length === 0 || !isWordChar(prevCh)) {
        const close = findInlineDelimiterClose(text, pos + 2, '__', true);
        if (close > pos + 2) {
          flushPlain();
          scanInline(text.slice(pos + 2, close), true, italic, strike, out);
          pos = close + 2;
          continue;
        }
      }
    }
    if (text.startsWith('~~', pos) && pos + 2 < text.length && !isSpaceChar(text[pos + 2])) {
      const close = findInlineDelimiterClose(text, pos + 2, '~~', false);
      if (close > pos + 2) {
        flushPlain();
        scanInline(text.slice(pos + 2, close), bold, italic, true, out);
        pos = close + 2;
        continue;
      }
    }
    if (ch === '*' && !text.startsWith('**', pos) && pos + 1 < text.length && !isSpaceChar(text[pos + 1])) {
      const close = findInlineDelimiterClose(text, pos + 1, '*', false);
      if (close > pos + 1) {
        flushPlain();
        scanInline(text.slice(pos + 1, close), bold, true, strike, out);
        pos = close + 1;
        continue;
      }
    }
    if (ch === '_' && !text.startsWith('__', pos) && pos + 1 < text.length && !isSpaceChar(text[pos + 1])) {
      const prevCh = pos > 0 ? text[pos - 1] : '';
      if (prevCh.length === 0 || !isWordChar(prevCh)) {
        const close = findInlineDelimiterClose(text, pos + 1, '_', true);
        if (close > pos + 1) {
          flushPlain();
          scanInline(text.slice(pos + 1, close), bold, true, strike, out);
          pos = close + 1;
          continue;
        }
      }
    }

    plain += ch;
    pos++;
  }
  flushPlain();
}

function inlineRuns(text: string): AiMarkdownRun[] {
  const raw: RawRun[] = [];
  scanInline(text, false, false, false, raw);
  const runs: AiMarkdownRun[] = [];
  for (let i = 0; i < raw.length; i++) {
    runs.push({
      id: i,
      text: raw[i].text,
      bold: raw[i].bold,
      italic: raw[i].italic,
      strike: raw[i].strike,
      code: raw[i].code
    });
  }
  return runs;
}

function tableCells(line: string): string[] {
  // 仅由顶层未转义且不在行内代码或行内公式中的 `|` 拆列
  const cells: string[] = [];
  const trimmed = line.trim();
  let start = 0;
  let pos = 0;
  let hasPipe = false;
  while (pos < trimmed.length) {
    const ch = trimmed[pos];
    if (ch === '\\' && pos + 1 < trimmed.length) {
      pos += 2;
      continue;
    }
    if (ch === '`') {
      let ticks = 0;
      while (pos + ticks < trimmed.length && trimmed[pos + ticks] === '`') {
        ticks++;
      }
      const close = findInlineCodeClose(trimmed, pos, ticks);
      if (close >= 0) {
        pos = close + ticks;
        continue;
      }
      pos += ticks;
      continue;
    }
    if (ch === '$' || ch === '\\') {
      const math = matchInlineMathAt(trimmed, pos);
      if (math !== null) {
        pos = math.end;
        continue;
      }
    }
    if (ch === '|') {
      hasPipe = true;
      cells.push(trimmed.slice(start, pos).trim());
      start = pos + 1;
    }
    pos++;
  }
  if (!hasPipe) {
    return [];
  }
  if (trimmed.startsWith('|')) {
    cells.shift();
  }
  if (start < trimmed.length) {
    cells.push(trimmed.slice(start).trim());
  }
  return cells;
}

function tableRow(id: number, cells: string[]): AiMarkdownRow {
  return {
    id,
    cells: cells.map((cell: string, index: number): AiMarkdownCell => {
      return { id: index, runs: inlineRuns(cell) };
    })
  };
}

function normalizeTableRowCells(raw: string[], width: number): string[] {
  if (raw.length === width) {
    return raw;
  }
  if (raw.length < width) {
    const padded = raw.slice();
    while (padded.length < width) {
      padded.push('');
    }
    return padded;
  }
  return raw.slice(0, width);
}

function fnv1aHash(text: string): string {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function buildBlock(id: number, kind: AiMarkdownBlockKind, headingLevel: number, marker: string, indent: number,
  codeLang: string, runs: AiMarkdownRun[], rows: AiMarkdownRow[]): AiMarkdownBlock {
  let sig = `${kind}:${headingLevel}:${marker}:${indent}:${codeLang}:`;
  for (const run of runs) {
    sig += `${run.bold ? 'b' : ''}${run.italic ? 'i' : ''}${run.strike ? 's' : ''}${run.code ? 'c' : ''}:${run.text}|`;
  }
  for (const row of rows) {
    for (const cell of row.cells) {
      for (const run of cell.runs) {
        sig += run.text + '|';
      }
    }
  }
  return {
    id,
    key: `${id}-${kind}-${fnv1aHash(sig)}`,
    kind,
    heading: kind === 'heading',
    headingLevel,
    marker,
    indent,
    codeLang,
    runs,
    rows
  };
}

function isDividerLine(line: string): boolean {
  return /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/.test(line);
}

function countIndentLevel(leadingSpace: string): number {
  let spaces = 0;
  for (const ch of leadingSpace) {
    spaces += ch === '\t' ? 2 : 1;
  }
  const level = Math.floor(spaces / 2);
  return level > 2 ? 2 : level;
}

function normalizeQuoteLines(lines: string[]): string {
  const out: string[] = [];
  for (const line of lines) {
    const list = /^ {0,3}([-+*]|\d{1,9}[.)])[ \t]+(.+)$/.exec(line);
    if (list !== null) {
      const m = list[1].length === 1 ? '•' : list[1];
      out.push(`${m} ${list[2]}`);
      continue;
    }
    const heading = /^ {0,3}#{1,6}[ \t]+(.+)$/.exec(line);
    if (heading !== null) {
      out.push(`**${heading[1].replace(/[ \t]+#+[ \t]*$/, '')}**`);
      continue;
    }
    out.push(line);
  }
  return out.join('\n');
}

function isBlockBoundaryLine(line: string, nextLine: string | undefined): boolean {
  if (line.trim().length === 0) { return true; }
  if (isDividerLine(line)) { return true; }
  if (/^ {0,3}(~~~+|```+)/.test(line)) { return true; }
  if (/^ {0,3}(\$\$|\\\[)/.test(line)) { return true; }
  if (/^ {0,3}>/.test(line)) { return true; }
  if (/^ {0,3}#{1,6}[ \t]+/.test(line)) { return true; }
  if (/^[ \t]*([-+*]|\d{1,9}[.)])[ \t]+/.test(line)) { return true; }
  if (nextLine !== undefined) {
    const h = tableCells(line);
    const d = h.length >= 2 ? tableCells(nextLine) : [];
    if (h.length >= 2 && d.length === h.length && d.every((c: string): boolean => /^:?-+:?$/.test(c))) {
      return true;
    }
  }
  return false;
}

/**
 * 解析 AI Markdown 文本为原生渲染块列表。
 * 支持标题、段落、多级列表、表格（含公式竖线保护与 <br>）、分隔线、块级公式、围栏代码块与引用块。
 */
export function parseAiAnswerMarkdown(source: string): AiMarkdownBlock[] {
  const blocks: AiMarkdownBlock[] = [];
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  let paragraph: string[] = [];

  const flushParagraph = (): void => {
    if (paragraph.length > 0) {
      blocks.push(buildBlock(blocks.length, 'paragraph', 0, '', 0, '', inlineRuns(paragraph.join('\n')), []));
      paragraph = [];
    }
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.trim().length === 0) {
      flushParagraph();
      continue;
    }

    // 1. 围栏代码块（排除单行反引号如 ```code```）
    const fence = /^ {0,3}(~~~+|```+)(.*)$/.exec(line);
    if (fence !== null && !(fence[1][0] === '`' && fence[2].includes('`'))) {
      flushParagraph();
      const langParts = fence[2].trim().split(/\s+/);
      const codeLang = langParts.length > 0 ? langParts[0] : '';
      const bodyLines: string[] = [];
      let closed = false;
      while (i + 1 < lines.length) {
        const nextLine = lines[++i];
        const closing = nextLine.trim();
        if (closing.startsWith(fence[1]) && closing.split(fence[1][0]).join('').length === 0) {
          closed = true;
          break;
        }
        bodyLines.push(nextLine);
      }
      if (!closed && bodyLines.length === 0 && fence[2].trim().length > 0) {
        bodyLines.push(fence[2].trim());
      }
      blocks.push(buildBlock(blocks.length, 'code', 0, '', 0, codeLang,
        [{ id: 0, text: bodyLines.join('\n'), bold: false, italic: false, strike: false, code: true }], []));
      continue;
    }

    // 2. 块级公式 $$...$$ 与 \[...\]
    const singleDollarBlock = /^ {0,3}\$\$(.+?)\$\$[ \t]*$/.exec(line);
    if (singleDollarBlock !== null) {
      flushParagraph();
      const rendered = formatLatexMathExpr(singleDollarBlock[1]);
      blocks.push(buildBlock(blocks.length, 'math', 0, '', 0, '',
        [{ id: 0, text: rendered, bold: false, italic: false, strike: false, code: false }], []));
      continue;
    }
    const singleBracketBlock = /^ {0,3}\\\[(.+?)\\\][ \t]*$/.exec(line);
    if (singleBracketBlock !== null) {
      flushParagraph();
      const rendered = formatLatexMathExpr(singleBracketBlock[1]);
      blocks.push(buildBlock(blocks.length, 'math', 0, '', 0, '',
        [{ id: 0, text: rendered, bold: false, italic: false, strike: false, code: false }], []));
      continue;
    }
    const multiMathStart = /^ {0,3}(\$\$|\\\[)[ \t]*(.*)$/.exec(line);
    if (multiMathStart !== null &&
      !(multiMathStart[1] === '$$' && multiMathStart[2].includes('$$')) &&
      !(multiMathStart[1] === '\\[' && multiMathStart[2].includes('\\]'))) {
      const closeDelim = multiMathStart[1] === '$$' ? '$$' : '\\]';
      const collected: string[] = [];
      if (multiMathStart[2].trim().length > 0) {
        collected.push(multiMathStart[2]);
      }
      let endIdx = -1;
      for (let k = i + 1; k < lines.length; k++) {
        const closePos = lines[k].indexOf(closeDelim);
        if (closePos >= 0 && lines[k].slice(closePos + closeDelim.length).trim().length === 0) {
          const before = lines[k].slice(0, closePos);
          if (before.trim().length > 0) {
            collected.push(before);
          }
          endIdx = k;
          break;
        }
        collected.push(lines[k]);
      }
      if (endIdx >= 0) {
        flushParagraph();
        const rendered = formatLatexMathExpr(collected.join('\n'));
        blocks.push(buildBlock(blocks.length, 'math', 0, '', 0, '',
          [{ id: 0, text: rendered, bold: false, italic: false, strike: false, code: false }], []));
        i = endIdx;
        continue;
      }
    }

    // 3. GFM 表格（必须在分隔线之前检查，避免某天把表内 --- 误看）
    const header = tableCells(line);
    const divider = i + 1 < lines.length && header.length >= 2 ? tableCells(lines[i + 1]) : [];
    if (header.length >= 2 && divider.length === header.length &&
      divider.every((cell: string): boolean => /^:?-+:?$/.test(cell))) {
      flushParagraph();
      const rows: AiMarkdownRow[] = [tableRow(0, header)];
      i += 1;
      while (i + 1 < lines.length) {
        const candidate = lines[i + 1];
        if (candidate.trim().length === 0 || isDividerLine(candidate)) {
          break;
        }
        const nextCells = tableCells(candidate);
        if (nextCells.length === 0) {
          break;
        }
        rows.push(tableRow(rows.length, normalizeTableRowCells(nextCells, header.length)));
        i += 1;
      }
      blocks.push(buildBlock(blocks.length, 'table', 0, '', 0, '', [], rows));
      continue;
    }

    // 4. 分隔线 --- / *** / ___
    if (isDividerLine(line)) {
      flushParagraph();
      blocks.push(buildBlock(blocks.length, 'divider', 0, '', 0, '', [], []));
      continue;
    }

    // 5. 引用块 > ...
    const quote = /^ {0,3}>[ \t]?(.*)$/.exec(line);
    if (quote !== null) {
      flushParagraph();
      const quoteLines: string[] = [quote[1]];
      while (i + 1 < lines.length) {
        const nextQuote = /^ {0,3}>[ \t]?(.*)$/.exec(lines[i + 1]);
        if (nextQuote === null) {
          break;
        }
        quoteLines.push(nextQuote[1]);
        i += 1;
      }
      const normalized = normalizeQuoteLines(quoteLines);
      blocks.push(buildBlock(blocks.length, 'blockquote', 0, '', 0, '', inlineRuns(normalized), []));
      continue;
    }

    // 6. 标题 #..######
    const heading = /^ {0,3}(#{1,6})[ \t]+(.+)$/.exec(line);
    if (heading !== null) {
      flushParagraph();
      const content = heading[2].replace(/[ \t]+#+[ \t]*$/, '');
      blocks.push(buildBlock(blocks.length, 'heading', heading[1].length, '', 0, '', inlineRuns(content), []));
      continue;
    }

    // 7. 有序/无序（含嵌套缩进）列表
    const list = /^([ \t]*)([-+*]|\d{1,9}[.)])[ \t]+(.+)$/.exec(line);
    if (list !== null) {
      flushParagraph();
      const indent = countIndentLevel(list[1]);
      const marker = list[2].length === 1 ? (indent > 0 ? '◦' : '•') : list[2];
      const itemLines: string[] = [list[3]];
      while (i + 1 < lines.length) {
        const nextLine = lines[i + 1];
        if (!/^[ \t]{2,}\S/.test(nextLine) || isBlockBoundaryLine(nextLine, lines[i + 2])) {
          break;
        }
        itemLines.push(nextLine.trim());
        i += 1;
      }
      blocks.push(buildBlock(blocks.length, 'list', 0, marker, indent, '', inlineRuns(itemLines.join('\n')), []));
      continue;
    }

    paragraph.push(line);
  }
  flushParagraph();
  return blocks;
}

function hasBlockMarkdownStructure(text: string): boolean {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (isDividerLine(line) || /^ {0,3}(~~~+|```+)/.test(line) || /^ {0,3}(\$\$|\\\[)/.test(line) ||
      /^ {0,3}>/.test(line) || /^ {0,3}#{1,6}[ \t]+/.test(line) || /^[ \t]*([-+*]|\d{1,9}[.)])[ \t]+/.test(line)) {
      return true;
    }
    const header = tableCells(line);
    if (header.length >= 2 && i + 1 < lines.length) {
      const div = tableCells(lines[i + 1]);
      if (div.length === header.length && div.every((c: string): boolean => /^:?-+:?$/.test(c))) {
        return true;
      }
    }
  }
  return false;
}

/**
 * 练习页单题「AI 参考分析」总解析专用入口：
 * - 纯连续文本保持超 100 字智能分段（aiAnalysisParagraphs）并解析行内 Markdown 与 LaTeX；
 * - 含 Markdown 块结构时完整解析列表、表格、分隔线、公式块等。
 */
export function parseAiAnalysisMarkdown(analysis: string): AiMarkdownBlock[] {
  const trimmed = analysis.trim();
  if (trimmed.length === 0) {
    return [];
  }
  if (!hasBlockMarkdownStructure(trimmed)) {
    const blocks: AiMarkdownBlock[] = [];
    for (const para of aiAnalysisParagraphs(trimmed)) {
      blocks.push(buildBlock(blocks.length, 'paragraph', 0, '', 0, '', inlineRuns(para), []));
    }
    return blocks;
  }
  return parseAiAnswerMarkdown(trimmed);
}
