export interface AiMarkdownRun {
  id: number;
  text: string;
  bold: boolean;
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
  heading: boolean;
  marker: string;
  runs: AiMarkdownRun[];
  rows: AiMarkdownRow[];
}

function inlineRuns(text: string): AiMarkdownRun[] {
  const runs: AiMarkdownRun[] = [];
  const tokens = /\\([*_\\|])|\*\*(?!\s)((?:\\.|[^*\n])+?)\*\*|__(?!\s)((?:\\.|[^_\n])+?)__/g;
  let position = 0;
  let plain = '';
  let match = tokens.exec(text);
  while (match !== null) {
    plain += text.slice(position, match.index);
    const strong = match[2] ?? match[3] ?? '';
    const embeddedUnderscores = match[3] !== undefined &&
      (/\w/.test(text.charAt(match.index - 1)) || /\w/.test(text.charAt(tokens.lastIndex)));
    if (match[1] !== undefined) {
      plain += match[1];
    } else if (embeddedUnderscores || strong.trimEnd() !== strong) {
      plain += match[0];
    } else {
      if (plain.length > 0) {
        runs.push({ id: runs.length, text: plain, bold: false });
        plain = '';
      }
      runs.push({ id: runs.length, text: strong.replace(/\\([*_\\|])/g, '$1'), bold: true });
    }
    position = tokens.lastIndex;
    match = tokens.exec(text);
  }
  plain += text.slice(position);
  if (plain.length > 0) {
    runs.push({ id: runs.length, text: plain, bold: false });
  }
  return runs;
}

function tableCells(line: string): string[] {
  // Only unescaped pipes split cells. Strip one outer pipe on each side.
  const cells: string[] = [];
  const separators = /\\.|[|]/g;
  const trimmed = line.trim();
  let start = 0;
  let match = separators.exec(trimmed);
  while (match !== null) {
    if (match[0] === '|') {
      cells.push(trimmed.slice(start, match.index).trim());
      start = separators.lastIndex;
    }
    match = separators.exec(trimmed);
  }
  if (cells.length === 0) {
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

// ponytail: 追问只排版常见格式。需要完整 GFM 时再替换解析器。
export function parseAiAnswerMarkdown(source: string): AiMarkdownBlock[] {
  const blocks: AiMarkdownBlock[] = [];
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  let paragraph: string[] = [];

  function flushParagraph(): void {
    if (paragraph.length > 0) {
      blocks.push({ id: blocks.length, heading: false, marker: '', runs: inlineRuns(paragraph.join('\n')), rows: [] });
      paragraph = [];
    }
  }

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.trim().length === 0) {
      flushParagraph();
      continue;
    }
    const fence = /^ {0,3}(~~~+|```+).*$/.exec(line);
    if (fence !== null) {
      flushParagraph();
      const literal = [line];
      while (i + 1 < lines.length) {
        const nextLine = lines[++i];
        literal.push(nextLine);
        const closing = nextLine.trim();
        if (closing.startsWith(fence[1]) && closing.split(fence[1][0]).join('').length === 0) {
          break;
        }
      }
      blocks.push({ id: blocks.length, heading: false, marker: '',
        runs: [{ id: 0, text: literal.join('\n'), bold: false }], rows: [] });
      continue;
    }
    const header = tableCells(line);
    const divider = i + 1 < lines.length && header.length >= 2 ? tableCells(lines[i + 1]) : [];
    if (header.length >= 2 && divider.length === header.length &&
      divider.every((cell: string): boolean => /^:?-+:?$/.test(cell))) {
      flushParagraph();
      const rows = [tableRow(0, header)];
      i += 1;
      while (i + 1 < lines.length) {
        const nextCells = tableCells(lines[i + 1]);
        if (nextCells.length !== header.length) {
          break;
        }
        rows.push(tableRow(rows.length, nextCells));
        i += 1;
      }
      blocks.push({ id: blocks.length, heading: false, marker: '', runs: [], rows });
      continue;
    }
    const heading = /^ {0,3}#{1,6}[ \t]+(.+)$/.exec(line);
    const list = /^ {0,3}([-+*]|\d{1,9}[.)])[ \t]+(.+)$/.exec(line);
    if (heading !== null || list !== null) {
      flushParagraph();
      const marker = list === null ? '' : (list[1].length === 1 ? '•' : list[1]);
      const content = heading !== null ? heading[1].replace(/[ \t]+#+[ \t]*$/, '') : (list?.[2] ?? '');
      blocks.push({ id: blocks.length, heading: heading !== null, marker, runs: inlineRuns(content), rows: [] });
    } else {
      paragraph.push(line);
    }
  }
  flushParagraph();
  return blocks;
}
