// AUTO-GENERATED FROM apps/harmony/entry/src/main/ets (READ-ONLY). DO NOT EDIT BY HAND.
(function(globalObj) {
  "use strict";
  const __factories = Object.create(null);
  const __cache = Object.create(null);
  function __norm(baseDir, spec) {
    const parts = (baseDir === "." ? spec : baseDir + "/" + spec).split("/");
    const stack = [];
    for (const p of parts) {
      if (!p || p === ".") continue;
      if (p === "..") stack.pop(); else stack.push(p);
    }
    return stack.join("/");
  }
  function load(id) {
    if (__cache[id]) return __cache[id].exports;
    if (!__factories[id]) throw new Error("[MisakaCore] Missing module: " + id);
    const mod = { exports: {} };
    __cache[id] = mod;
    const idx = id.lastIndexOf("/");
    const dir = idx >= 0 ? id.slice(0, idx) : ".";
    __factories[id](function(spec) { return load(__norm(dir, spec)); }, mod.exports);
    return mod.exports;
  }
  __factories["ai/AiAnalysisParagraphs"] = function(__req, exports) {
/** 只为练习页排版分段，缓存和题库仍保存原文。 */
function aiAnalysisParagraphs(analysis        )           {
  const paragraphs           = [];
  let depth = 0;
  let math = '';
  for (const line of analysis.trim().split(/\r\n?|\n/)) {
    if (line.trim().length === 0) { continue; }
    let start = 0;
    // 跨行保留括号和公式状态。英文句点也用于小数、缩写和编号，不在这里断句。
    const tokens = /\\\$|\$\$?|[（(【\[「『“{]|[）)】\]」』”}]|[。！？]+/g;
    let match = tokens.exec(line);
    while (match !== null) {
      const token = match[0];
      if (token === '$' || token === '$$') {
        if (math === '') { math = token; }
        else if (math === token) { math = ''; }
      } else if (!math) {
        if ('（(【[「『“{'.includes(token)) {
          depth++;
        } else if ('）)】]」』”}'.includes(token)) {
          depth = Math.max(0, depth - 1);
        } else if (token !== '\\$' && depth === 0 && line.length > 100 && tokens.lastIndex - start >= 24) {
          // 相邻的短句合并，避免一两句话占满一屏。
          paragraphs.push(line.slice(start, tokens.lastIndex));
          start = tokens.lastIndex;
        }
      }
      match = tokens.exec(line);
    }
    if (start < line.length) { paragraphs.push(line.slice(start)); }
  }
  return paragraphs;
}

exports.aiAnalysisParagraphs = aiAnalysisParagraphs;
  };
  __factories["ai/AiAnswerMarkdown"] = function(__req, exports) {
const { aiAnalysisParagraphs } = __req("./AiAnalysisParagraphs");
const { formatBareLatexDisplay, formatLatexMathExpr, matchInlineMathAt } = __req("../state/LatexDisplayFormatter");

                                 
                                                                                          

                                
             
               
                
                  
                  
                
 

                                 
             
                        
 

                                
             
                          
 

                                  
             
              
                            
                   
                       
                 
                 
                   
                        
                        
 

                  
               
                
                  
                  
                
 

                           
                
              
                    
 

const SAFE_HTML_ENTITIES                      = new Map                ([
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

function decodeSafeHtmlEntities(text        )         {
  if (!text.includes('&')) {
    return text;
  }
  return text.replace(/&(nbsp|lt|gt|amp|quot|#39|apos|le|ge|ne|times|divide|plusmn);/g,
    (full        , entity        )         => {
      const mapped = SAFE_HTML_ENTITIES.get(entity);
      return mapped !== undefined ? mapped : full;
    });
}

function isWordChar(ch        )          {
  return (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || (ch >= '0' && ch <= '9') || ch === '_';
}

function isSpaceChar(ch        )          {
  return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r';
}

function isEscapableMarkdownPunct(ch        )          {
  return '*_`~[]()<>#|\\!-+=.'.includes(ch);
}

function findInlineCodeClose(text        , start        , tickCount        )         {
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

function trimCodeSpanContent(raw        )         {
  if (raw.length >= 2 && raw.startsWith(' ') && raw.endsWith(' ') && raw.trim().length > 0) {
    return raw.slice(1, -1);
  }
  return raw;
}

function findInlineDelimiterClose(text        , start        , delim        , checkWordBoundary         )         {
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

function matchLinkAt(text        , start        )                         {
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

function matchBrTagAt(text        , start        )         {
  if (text[start] !== '<') {
    return -1;
  }
  const rest = text.slice(start, Math.min(text.length, start + 10));
  const match = /^<br\s*\/?>/i.exec(rest);
  return match !== null ? start + match[0].length : -1;
}

function pushRawRun(out          , run        )       {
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

function scanInline(text        , bold         , italic         , strike         , out          )       {
  let pos = 0;
  let plain = '';

  const flushPlain = ()       => {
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

function inlineRuns(text        )                  {
  const raw           = [];
  scanInline(text, false, false, false, raw);
  const runs                  = [];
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

function tableCells(line        )           {
  // 仅由顶层未转义且不在行内代码或行内公式中的 `|` 拆列
  const cells           = [];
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

function tableRow(id        , cells          )                {
  return {
    id,
    cells: cells.map((cell        , index        )                 => {
      return { id: index, runs: inlineRuns(cell) };
    })
  };
}

function normalizeTableRowCells(raw          , width        )           {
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

function fnv1aHash(text        )         {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function buildBlock(id        , kind                     , headingLevel        , marker        , indent        ,
  codeLang        , runs                 , rows                 )                  {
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

function isDividerLine(line        )          {
  return /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/.test(line);
}

function countIndentLevel(leadingSpace        )         {
  let spaces = 0;
  for (const ch of leadingSpace) {
    spaces += ch === '\t' ? 2 : 1;
  }
  const level = Math.floor(spaces / 2);
  return level > 2 ? 2 : level;
}

function normalizeQuoteLines(lines          )         {
  const out           = [];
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

function isBlockBoundaryLine(line        , nextLine                    )          {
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
    if (h.length >= 2 && d.length === h.length && d.every((c        )          => /^:?-+:?$/.test(c))) {
      return true;
    }
  }
  return false;
}

/**
 * 解析 AI Markdown 文本为原生渲染块列表。
 * 支持标题、段落、多级列表、表格（含公式竖线保护与 <br>）、分隔线、块级公式、围栏代码块与引用块。
 */
function parseAiAnswerMarkdown(source        )                    {
  const blocks                    = [];
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  let paragraph           = [];

  const flushParagraph = ()       => {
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
      const bodyLines           = [];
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
      const collected           = [];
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
      divider.every((cell        )          => /^:?-+:?$/.test(cell))) {
      flushParagraph();
      const rows                  = [tableRow(0, header)];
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
      const quoteLines           = [quote[1]];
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
      const itemLines           = [list[3]];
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

function hasBlockMarkdownStructure(text        )          {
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
      if (div.length === header.length && div.every((c        )          => /^:?-+:?$/.test(c))) {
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
function parseAiAnalysisMarkdown(analysis        )                    {
  const trimmed = analysis.trim();
  if (trimmed.length === 0) {
    return [];
  }
  if (!hasBlockMarkdownStructure(trimmed)) {
    const blocks                    = [];
    for (const para of aiAnalysisParagraphs(trimmed)) {
      blocks.push(buildBlock(blocks.length, 'paragraph', 0, '', 0, '', inlineRuns(para), []));
    }
    return blocks;
  }
  return parseAiAnswerMarkdown(trimmed);
}

exports.parseAiAnswerMarkdown = parseAiAnswerMarkdown;
exports.parseAiAnalysisMarkdown = parseAiAnalysisMarkdown;
  };
  __factories["ai/AiCodec"] = function(__req, exports) {
/**
 * AI 编解码 — 1:1 移植 Android MisakaAiClient.kt 的纯逻辑段：
 * 配置校验/端点规整/HTTP 错误格式化、六类 userPayload 构建、
 * 非流式 choices 解析、五类结果解析（核对建议/补解析/单题分析/AI 重构/题库分析）。
 * 平台层（MisakaAiClient.ets）只做 http 收发；本文件 Node 可测。
 */
const { Question, QuestionType, Option } = __req("../domain/Models");
const { compatibilityAnswer } = __req("../importer/model/MultiBlankSupport");
const { judgeOptions, resolveJudgeOption } = __req("../importer/model/JudgeAnswer");
const { AiReviewSuggestion, AiAnalysisSuggestion, AiSingleQuestionAnalysis, AiOptionAnalysis, AiRefactorResult, AiBankAnalysis, AiBankCluster, AiConfusingPair, AiProgression, AiEntityKnowledge, AiEntityAppearance } = __req("./AiTypes");
const { AI_BANK_ANALYSIS_SYSTEM_PROMPT } = __req("./AiPrompts");

const AI_BANK_ANALYSIS_MAX_QUESTIONS = 200;

// ---------- JSON 宽松读取（对齐 org.json optXxx） ----------

                                           

function isRecord(v           )          {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function asRecord(value           )                                {
  return isRecord(value) ? value                           : null;
}

function optStr(obj                        , key        , def         = '')         {
  const v            = obj[key];
  if (v === undefined || v === null) {
    return def;
  }
  return typeof v === 'string' ? v : String(v);
}

function optBool(obj                        , key        , def         )          {
  const v            = obj[key];
  if (typeof v === 'boolean') {
    return v;
  }
  if (v === 'true') {
    return true;
  }
  if (v === 'false') {
    return false;
  }
  return def;
}

function optDouble(obj                        , key        )         {
  const v            = obj[key];
  if (typeof v === 'number' && isFinite(v)) {
    return v;
  }
  return 0.0;
}

function optArray(obj                        , key        )                  {
  const v            = obj[key];
  if (Array.isArray(v)) {
    const out           = [];
    for (let i = 0; i < v.length; i++) {
      out.push(v[i]          );
    }
    return out;
  }
  return null;
}

// ---------- 配置与端点 ----------

function validateAiConfig(apiBaseUrl        , apiKey        , modelName        )       {
  if (apiBaseUrl.trim().length === 0) {
    throw new Error('请先填写 API 地址。');
  }
  if (apiKey.trim().length === 0) {
    throw new Error('请先填写 API Key。');
  }
  if (modelName.trim().length === 0) {
    throw new Error('请先填写模型名称。');
  }
}

function normalizeChatEndpoint(apiBaseUrl        )         {
  let clean = apiBaseUrl.trim();
  while (clean.endsWith('/')) {
    clean = clean.substring(0, clean.length - 1);
  }
  if (!clean.startsWith('https://')) {
    throw new Error('API 地址必须以 https:// 开头，不支持明文 HTTP。');
  }
  return clean.endsWith('/chat/completions') ? clean : `${clean}/chat/completions`;
}

function extractApiErrorMessage(responseText        )         {
  if (responseText.trim().length === 0) {
    return '';
  }
  let parsed                                = null;
  try {
    parsed = asRecord(JSON.parse(responseText)          );
  } catch (_err) {
    parsed = null;
  }
  if (parsed === null) {
    return responseText.substring(0, 160);
  }
  const error = asRecord(parsed['error']);
  const message = error !== null ? optStr(error, 'message') : '';
  const fromRoot = message.length > 0 ? message : optStr(parsed, 'message');
  return fromRoot.substring(0, 160);
}

function formatAiHttpError(code        , responseText        )         {
  const apiMessage = extractApiErrorMessage(responseText);
  let hint        ;
  if (code === 400) {
    hint = '请求格式或模型参数不被接口接受';
  } else if (code === 401 || code === 403) {
    hint = 'API Key 无效、余额不足或无权限';
  } else if (code === 404) {
    hint = 'API 地址或模型路径不正确';
  } else if (code === 429) {
    hint = '请求过于频繁或额度受限';
  } else if (code >= 500 && code <= 599) {
    hint = '服务商接口暂时异常';
  } else {
    hint = '接口返回异常';
  }
  return `AI 接口请求失败：HTTP ${code}，${hint}${apiMessage.length > 0 ? `：${apiMessage}` : ''}`;
}

// ---------- 请求体构建 ----------

function normalizeThinkingLevel(value        )         {
  return ['none', 'low', 'high', 'max'].includes(value) ? value : 'default';
}

function buildChatRequestBody(modelName        , systemPrompt        , userPayload        ,
  maxTokens               , stream         , thinkingLevel         = 'default', includeUsage          = false)         {
  const messages           = [];
  const systemMsg                         = {};
  systemMsg['role'] = 'system';
  systemMsg['content'] = systemPrompt.trim();
  const userMsg                         = {};
  userMsg['role'] = 'user';
  userMsg['content'] = userPayload;
  messages.push(systemMsg);
  messages.push(userMsg);
  const body                         = {};
  body['model'] = modelName.trim();
  const level = normalizeThinkingLevel(thinkingLevel);
  if (level === 'default' || level === 'none') {
    body['temperature'] = 0.1;
  }
  if (level !== 'default') {
    body['thinking'] = { 'type': level === 'none' ? 'disabled' : 'enabled' }                          ;
    body['reasoning_effort'] = level;
  }
  if (stream) {
    body['stream'] = true;
    if (includeUsage) {
      const options                          = { 'include_usage': true };
      body['stream_options'] = options;
    }
  }
  if (maxTokens !== null) {
    body['max_tokens'] = maxTokens;
  }
  body['messages'] = messages;
  return JSON.stringify(body);
}

/** 非流式响应 → choices[0].message.content（空内容/结构异常抛用户可读错误，对齐 Android） */
function contentFromChatResponse(responseText        , onUsage                        )         {
  let parsed                                = null;
  try {
    parsed = asRecord(JSON.parse(responseText)          );
  } catch (_err) {
    throw new Error('AI 接口返回格式无法解析，请确认接口是否兼容 OpenAI chat/completions。');
  }
  if (parsed === null) {
    throw new Error('AI 接口返回格式无法解析，请确认接口是否兼容 OpenAI chat/completions。');
  }
  if (parsed['usage'] && onUsage) { onUsage(parsed['usage']); }
  const choices = optArray(parsed, 'choices');
  if (choices === null || choices.length === 0) {
    throw new Error('AI 接口没有返回 choices，请检查模型名称或接口兼容性。');
  }
  const first = asRecord(choices[0]);
  const message = first !== null ? asRecord(first['message']) : null;
  const content = message !== null ? optStr(message, 'content') : '';
  if (content.trim().length === 0) {
    throw new Error('AI 接口返回内容为空，请检查模型是否支持 chat/completions。');
  }
  return content;
}

function questionsToJsonPayload(questions            )           {
  const array           = [];
  for (let index = 0; index < questions.length; index++) {
    const question = questions[index];
    const options           = [];
    for (const option of question.options) {
      const o                         = {};
      o['key'] = option.key;
      o['text'] = option.text;
      if (option.analysis.length > 0) {
        o['analysis'] = option.analysis;
      }
      options.push(o);
    }
    const answers           = [];
    for (const value of question.answer) {
      answers.push(value);
    }
    const blankAnswers           = [];
    for (const group of question.blankAnswers) {
      const g           = [];
      for (const value of group) {
        g.push(value);
      }
      blankAnswers.push(g);
    }
    const item                         = {};
    item['index'] = index;
    item['questionId'] = question.id;
    item['number'] = question.number;
    item['type'] = question.type.toLowerCase();
    item['question'] = question.question;
    item['options'] = options;
    item['answer'] = answers;
    item['blankAnswers'] = blankAnswers;
    item['analysis'] = question.analysis;
    item['category'] = question.category;
    array.push(item);
  }
  return array;
}

// ---------- 六类 userPayload ----------

function reviewUserPayload(questions            )         {
  const payload                         = {};
  payload['task'] = 'review_questions';
  payload['outputFormat'] = reviewOutputContract();
  payload['questions'] = questionsToJsonPayload(questions);
  return JSON.stringify(payload);
}

function analysisUserPayload(questions            )         {
  const payload                         = {};
  payload['task'] = 'generate_analysis';
  payload['outputFormat'] = analysisOutputContract();
  payload['questions'] = questionsToJsonPayload(questions);
  return JSON.stringify(payload);
}

function singleQuestionUserPayload(question          , userAnswer          )         {
  const payload                         = {};
  payload['task'] = 'single_question_analysis';
  payload['outputFormat'] = singleQuestionAnalysisOutputContract();
  payload['question'] = questionsToJsonPayload([question])[0];
  const answers           = [];
  for (const value of userAnswer) {
    answers.push(value);
  }
  payload['userAnswer'] = answers;
  payload['note'] = 'AI 结果只用于练习复盘参考，不会自动修改题库答案或解析。';
  return JSON.stringify(payload);
}

function freeAskQuestionContext(question          )                         {
  const context                         = {};
  context['type'] = question.type.toLowerCase();
  context['question'] = question.question;
  const options           = [];
  for (const option of question.options) {
    const o                         = {};
    o['key'] = option.key;
    o['text'] = option.text;
    if (option.analysis.length > 0) {
      o['analysis'] = option.analysis;
    }
    options.push(o);
  }
  context['options'] = options;
  const answers           = [];
  for (const value of question.answer) {
    answers.push(value);
  }
  context['answer'] = answers;
  context['analysis'] = question.analysis;
  return context;
}

function freeAskUserPayload(question          , userQuestion        )         {
  const payload                         = {};
  payload['questionContext'] = freeAskQuestionContext(question);
  payload['userQuestion'] = userQuestion.trim();
  return JSON.stringify(payload);
}

class BankAnalysisRequest {
  userPayload         = '';
  sentCount         = 0;
  truncated          = false;
}

/** 题库分析载荷：按题号排序，超 200 题截断并在 note 说明（对齐 Android analyzeBank） */
function bankAnalysisUserPayload(questions            , bankName        )                      {
  const sorted = questions.slice().sort((a          , b          )         =>
    a.number < b.number ? -1 : (a.number > b.number ? 1 : 0));
  const truncated = sorted.length > AI_BANK_ANALYSIS_MAX_QUESTIONS;
  const sent = truncated ? sorted.slice(0, AI_BANK_ANALYSIS_MAX_QUESTIONS) : sorted;
  const note = truncated ? `（题库共 ${questions.length} 题，已按题号排序取前 ${AI_BANK_ANALYSIS_MAX_QUESTIONS} 题供分析）` : '';
  const types                         = {};
  types['single'] = questions.filter((q          )          => q.type === QuestionType.SINGLE).length;
  types['multiple'] = questions.filter((q          )          => q.type === QuestionType.MULTIPLE).length;
  types['judge'] = questions.filter((q          )          => q.type === QuestionType.JUDGE).length;
  types['blank'] = questions.filter((q          )          => q.type === QuestionType.BLANK).length;
  types['short'] = questions.filter((q          )          => q.type === QuestionType.SHORT).length;
  const payload                         = {};
  payload['bankName'] = bankName;
  payload['totalCount'] = questions.length;
  payload['note'] = note;
  payload['questionTypes'] = types;
  payload['questions'] = questionsToJsonPayload(sent);
  const request = new BankAnalysisRequest();
  request.userPayload = JSON.stringify(payload);
  request.sentCount = sent.length;
  request.truncated = truncated;
  return request;
}

function refactorUserPayload(rawText        , answerText        , currentQuestions            ,
  warnings          )         {
  const payload                         = {};
  payload['task'] = 'refactor_questions';
  payload['outputFormat'] = refactorOutputContract();
  payload['sourceText'] = rawText;
  payload['answerText'] = answerText;
  payload['currentQuestionCount'] = currentQuestions.length;
  payload['currentQuestions'] = questionsToJsonPayload(currentQuestions);
  const warningArray           = [];
  for (const warning of warnings) {
    warningArray.push(warning);
  }
  payload['warnings'] = warningArray;
  return JSON.stringify(payload);
}

// ---------- 输出契约（喂给模型的格式说明） ----------

function reviewOutputContract()         {
  const item                         = {};
  item['questionId'] = '题目ID';
  item['status'] = 'ok / warning / error';
  item['issueTypes'] = ['answer_mismatch'];
  item['reason'] = '发现问题的原因';
  item['suggestion'] = '建议如何人工核对或修改';
  item['riskLevel'] = 'auto_safe / needs_confirm / hard_error';
  item['canApply'] = true;
  item['suggestedType'] = 'single / multiple / judge / blank / short / null';
  item['suggestedAnswer'] = ['A'];
  item['suggestedQuestion'] = '建议题干；无建议时返回 null';
  const suggestedOption                         = {};
  suggestedOption['key'] = 'A';
  suggestedOption['text'] = '建议选项文本';
  item['suggestedOptions'] = [suggestedOption];
  item['suggestedAnalysis'] = '建议解析；无建议时返回 null';
  item['needHumanReview'] = true;
  item['confidence'] = 0.82;
  const contract                         = {};
  contract['items'] = [item];
  return contract;
}

function optionAnalysesOutputContract()           {
  const option                         = {};
  option['key'] = 'A';
  option['analysis'] = '选项成立或不成立的理由';
  return [option];
}

function analysisOutputContract()         {
  const item                         = {};
  item['questionId'] = '题目ID';
  item['analysis'] = '总解析；简答/面试题可返回参考作答或答题思路';
  item['optionAnalyses'] = optionAnalysesOutputContract();
  item['needHumanReview'] = false;
  item['confidence'] = 0.86;
  const contract                         = {};
  contract['items'] = [item];
  return contract;
}

function singleQuestionAnalysisOutputContract()         {
  const item                         = {};
  item['questionId'] = '题目ID';
  item['suggestedAnswer'] = 'AI 独立判断的参考答案';
  item['matchesLocalAnswer'] = true;
  item['analysis'] = '总解析，含本次作答反馈';
  item['optionAnalyses'] = optionAnalysesOutputContract();
  item['confidence'] = 'HIGH / MEDIUM / LOW';
  item['needsReview'] = false;
  item['warning'] = '不确定或疑似题库答案异常时填写；否则为空';
  return item;
}

function refactorOutputContract()         {
  const question                         = {};
  question['number'] = '1';
  question['type'] = 'single / multiple / judge / blank / short';
  question['question'] = '题干';
  const option                         = {};
  option['key'] = 'A';
  option['text'] = '选项文本';
  option['analysis'] = '原文中的该项解析；没有可为空';
  question['options'] = [option];
  question['answer'] = ['A'];
  question['blankAnswers'] = [['第1空主答案', '第1空备选答案']];
  question['analysis'] = '解析；没有可靠来源时可为空';
  question['category'] = '分区或来源；没有可为空';
  const contract                         = {};
  contract['mode'] = 'clean_text / direct_questions';
  contract['cleanedText'] = '优先返回清洗后的标准题库文本；direct_questions 模式可为空';
  contract['cleanedAnswerText'] = '如仍需双文件解析，可返回清洗后的答案文本；否则为空';
  contract['questions'] = [question];
  contract['notes'] = ['重构说明和需要人工确认的点'];
  return contract;
}

// ---------- 内容提取与结果解析 ----------

function nullIfBlankOrLiteralNull(value        )                {
  const clean = value.trim();
  return clean.length > 0 && clean.toLowerCase() !== 'null' ? clean : null;
}

function extractJsonObject(content        )         {
  let clean = content.trim();
  if (clean.startsWith('```json')) {
    clean = clean.substring('```json'.length);
  }
  if (clean.startsWith('```')) {
    clean = clean.substring(3);
  }
  if (clean.endsWith('```')) {
    clean = clean.substring(0, clean.length - 3);
  }
  clean = clean.trim();
  const start = clean.indexOf('{');
  const end = clean.lastIndexOf('}');
  if (start < 0 || end <= start) {
    throw new Error('AI 返回内容不是有效 JSON。');
  }
  return clean.substring(start, end + 1);
}

function parseRootObject(content        )                         {
  let root                                = null;
  try {
    root = asRecord(JSON.parse(extractJsonObject(content))          );
  } catch (_err) {
    throw new Error('AI 返回内容不是有效 JSON。');
  }
  if (root === null) {
    throw new Error('AI 返回内容不是有效 JSON。');
  }
  return root;
}

function parseReviewSuggestions(content        )                       {
  const root = parseRootObject(content);
  const items = optArray(root, 'items');
  const out                       = [];
  if (items === null) {
    return out;
  }
  for (const raw of items) {
    const item = asRecord(raw);
    if (item === null) {
      continue;
    }
    const suggestedType = nullIfBlankOrLiteralNull(optStr(item, 'suggestedType'));
    const suggestedQuestion = nullIfBlankOrLiteralNull(optStr(item, 'suggestedQuestion'));
    const suggestedAnalysis = nullIfBlankOrLiteralNull(optStr(item, 'suggestedAnalysis'));
    const answerJson = optArray(item, 'suggestedAnswer');
    const suggestedAnswer           = [];
    if (answerJson !== null) {
      for (const value of answerJson) {
        const text = String(value).trim().toUpperCase();
        if (text.length > 0) {
          suggestedAnswer.push(text);
        }
      }
    }
    const optionsJson = optArray(item, 'suggestedOptions');
    const suggestedOptions           = [];
    if (optionsJson !== null) {
      for (const optionRaw of optionsJson) {
        const option = asRecord(optionRaw);
        if (option === null) {
          continue;
        }
        const key = optStr(option, 'key').trim().toUpperCase();
        const text = optStr(option, 'text').trim();
        if (key.length > 0 || text.length > 0) {
          suggestedOptions.push(new Option(key, text));
        }
      }
    }
    const issueTypesJson = optArray(item, 'issueTypes');
    const issueTypes           = [];
    if (issueTypesJson !== null) {
      for (const value of issueTypesJson) {
        const text = String(value);
        if (text.trim().length > 0) {
          issueTypes.push(text);
        }
      }
    }
    let status = optStr(item, 'status', 'warning');
    if (status.trim().length === 0) {
      status = 'warning';
    }
    let riskLevel = optStr(item, 'riskLevel', 'needs_confirm');
    if (riskLevel.trim().length === 0) {
      riskLevel = 'needs_confirm';
    }
    const hasStructuredSuggestion = suggestedType !== null || suggestedAnswer.length > 0 ||
      suggestedQuestion !== null || suggestedOptions.length > 0 || suggestedAnalysis !== null;
    const hardError = riskLevel.toLowerCase() === 'hard_error';
    const defaultCanApply = hasStructuredSuggestion && !hardError;
    const canApply = optBool(item, 'canApply', defaultCanApply) && !hardError;
    const defaultNeedHumanReview = status.toLowerCase() !== 'ok' || issueTypes.length > 0 ||
      hardError || hasStructuredSuggestion;
    const needHumanReview = optBool(item, 'needHumanReview', defaultNeedHumanReview);
    const questionId = optStr(item, 'questionId');
    if (questionId.trim().length === 0) {
      continue;
    }
    out.push(new AiReviewSuggestion(
      questionId, status, issueTypes, optStr(item, 'reason'), optStr(item, 'suggestion'),
      suggestedType, suggestedAnswer, suggestedQuestion, suggestedOptions, suggestedAnalysis,
      riskLevel, canApply, needHumanReview, optDouble(item, 'confidence')));
  }
  return out;
}

function parseAnalysisSuggestions(content        )                         {
  const root = parseRootObject(content);
  const items = optArray(root, 'items');
  const out                         = [];
  if (items === null) {
    return out;
  }
  for (const raw of items) {
    const item = asRecord(raw);
    if (item === null) {
      continue;
    }
    const questionId = optStr(item, 'questionId');
    const analysis = optStr(item, 'analysis').trim();
    const optionAnalyses = readOptionAnalyses(item);
    if (questionId.trim().length > 0 && (analysis.length > 0 || optionAnalyses.length > 0)) {
      out.push(new AiAnalysisSuggestion(questionId, analysis,
        optBool(item, 'needHumanReview', false), optDouble(item, 'confidence'), optionAnalyses));
    }
  }
  return out;
}

function readOptionAnalyses(item                        )                     {
  const entries = optArray(item, 'optionAnalyses') ?? [];
  const analyses                     = [];
  for (const raw of entries) {
    const option = asRecord(raw);
    if (option === null || typeof option['key'] !== 'string' || typeof option['analysis'] !== 'string') {
      continue;
    }
    const key = optStr(option, 'key').trim().toUpperCase();
    const analysis = optStr(option, 'analysis').trim();
    if (key.length > 0 && analysis.length > 0) {
      analyses.push(new AiOptionAnalysis(key, analysis));
    }
  }
  return analyses;
}

function parseSingleQuestionAnalysis(content        , fallbackQuestionId        ,
  optionKeys                  = null)                           {
  const root = parseRootObject(content);
  const answerJson = optArray(root, 'suggestedAnswer');
  let suggestedAnswer        ;
  if (answerJson !== null) {
    const parts           = [];
    for (const value of answerJson) {
      const text = String(value).trim();
      if (text.length > 0) {
        parts.push(text);
      }
    }
    suggestedAnswer = parts.join(' / ');
  } else {
    suggestedAnswer = optStr(root, 'suggestedAnswer').trim();
  }
  let matchesLocalAnswer                 = null;
  if ('matchesLocalAnswer' in root && root['matchesLocalAnswer'] !== null) {
    matchesLocalAnswer = optBool(root, 'matchesLocalAnswer', false);
  }
  let confidence = optStr(root, 'confidence', 'MEDIUM').trim().toUpperCase();
  if (confidence.length === 0) {
    confidence = 'MEDIUM';
  }
  let questionId = optStr(root, 'questionId', fallbackQuestionId);
  if (questionId.trim().length === 0) {
    questionId = fallbackQuestionId;
  }
  const analysis = optStr(root, 'analysis').trim();
  const optionAnalyses = readOptionAnalyses(root).filter((entry                  )          =>
    optionKeys === null || optionKeys.includes(entry.key));
  return new AiSingleQuestionAnalysis(
    questionId,
    suggestedAnswer.trim().length > 0 ? suggestedAnswer.trim() : '无法判断',
    matchesLocalAnswer,
    analysis.length > 0 || optionAnalyses.length > 0 ? analysis : 'AI 未返回有效解析。',
    confidence,
    optBool(root, 'needsReview', confidence === 'LOW'),
    optStr(root, 'warning').trim(), optionAnalyses);
}

function parseAiQuestionType(value        )         {
  const clean = value.trim().toLowerCase();
  if (clean === 'single' || clean === 'single_choice' || clean === 'choice' || clean === '单选' || clean === '单选题') {
    return QuestionType.SINGLE;
  }
  if (clean === 'multiple' || clean === 'multiple_choice' || clean === 'multi' || clean === '多选' || clean === '多选题') {
    return QuestionType.MULTIPLE;
  }
  if (clean === 'judge' || clean === 'true_false' || clean === '判断' || clean === '判断题') {
    return QuestionType.JUDGE;
  }
  if (clean === 'blank' || clean === 'fill_blank' || clean === '填空' || clean === '填空题') {
    return QuestionType.BLANK;
  }
  return QuestionType.SHORT;
}

function parseRefactorResult(content        )                   {
  const root = parseRootObject(content);
  const questionsJson = optArray(root, 'questions');
  const questionsSource = questionsJson !== null ? questionsJson : optArray(root, 'items');
  const notesJson = optArray(root, 'notes');
  const notes           = [];
  if (notesJson !== null) {
    for (const value of notesJson) {
      const text = String(value).trim();
      if (text.length > 0) {
        notes.push(text);
      }
    }
  }
  const questions             = [];
  if (questionsSource !== null) {
    for (let index = 0; index < questionsSource.length; index++) {
      const item = asRecord(questionsSource[index]);
      if (item === null) {
        continue;
      }
      const questionText = optStr(item, 'question').trim();
      if (questionText.length === 0) {
        continue;
      }
      const optionsJson = optArray(item, 'options');
      const options           = [];
      if (optionsJson !== null) {
        for (const optionRaw of optionsJson) {
          const option = asRecord(optionRaw);
          if (option === null) {
            continue;
          }
          const key = optStr(option, 'key').trim().toUpperCase();
          const text = optStr(option, 'text').trim();
          if (key.length > 0 || text.length > 0) {
            options.push(new Option(key, text, optStr(option, 'analysis').trim()));
          }
        }
      }
      const type = parseAiQuestionType(optStr(item, 'type'));
      const blankAnswersJson = optArray(item, 'blankAnswers');
      const blankAnswers             = [];
      if (blankAnswersJson !== null) {
        for (const groupRaw of blankAnswersJson) {
          if (Array.isArray(groupRaw)) {
            const seen = new Set        ();
            const group           = [];
            for (const value of groupRaw) {
              const text = String(value).trim();
              if (text.length > 0 && !seen.has(text) && group.length < 3) {
                seen.add(text);
                group.push(text);
              }
            }
            blankAnswers.push(group);
          } else {
            const text = String(groupRaw).trim();
            if (text.length > 0) {
              blankAnswers.push([text]);
            }
          }
        }
      }
      const answerJson = optArray(item, 'answer');
      let rawAnswers          ;
      if (answerJson !== null) {
        rawAnswers = [];
        for (const value of answerJson) {
          const text = String(value).trim();
          if (text.length > 0) {
            rawAnswers.push(text);
          }
        }
      } else {
        const raw = optStr(item, 'answer').trim();
        rawAnswers = [];
        if (type === QuestionType.BLANK || type === QuestionType.SHORT) {
          if (raw.length > 0) {
            rawAnswers.push(raw);
          }
        } else {
          const parts = raw.split(/[,，、\s]+/);
          for (const part of parts) {
            const text = part.trim();
            if (text.length > 0) {
              rawAnswers.push(text);
            }
          }
        }
      }
      let answers          ;
      if (type === QuestionType.BLANK && blankAnswers.length > 0) {
        answers = compatibilityAnswer(blankAnswers);
      } else if (type === QuestionType.BLANK || type === QuestionType.SHORT) {
        answers = rawAnswers;
      } else if (type === QuestionType.JUDGE) {
        const option = resolveJudgeOption(rawAnswers, options);
        answers = option === null ? [] : [option.key];
      } else {
        answers = rawAnswers.map((value        )         => value.toUpperCase());
      }
      const stamp = Date.now().toString(36);
      const question = new Question(`aiq_${stamp}_${index}`, type, questionText);
      let number = optStr(item, 'number', String(index + 1)).trim();
      if (number.length === 0) {
        number = String(index + 1);
      }
      question.number = number;
      question.options = type === QuestionType.JUDGE ? judgeOptions(options) : options;
      question.answer = answers;
      question.blankAnswers = type === QuestionType.BLANK ? blankAnswers : [];
      question.analysis = optStr(item, 'analysis').trim();
      question.category = optStr(item, 'category').trim();
      questions.push(question);
    }
  }
  const cleanedText = nullIfBlankOrLiteralNull(optStr(root, 'cleanedText'));
  const cleanedAnswerText = nullIfBlankOrLiteralNull(optStr(root, 'cleanedAnswerText'));
  let mode = optStr(root, 'mode').trim();
  if (mode.length === 0) {
    mode = cleanedText !== null && cleanedText.trim().length > 0 ? 'clean_text' : 'direct_questions';
  }
  return new AiRefactorResult(mode, cleanedText, cleanedAnswerText, questions, notes);
}

function parseBankAnalysis(content        )                 {
  const root = parseRootObject(content);
  const clustersJson = optArray(root, 'clusters');
  const clusters                  = [];
  if (clustersJson !== null) {
    for (const raw of clustersJson) {
      const item = asRecord(raw);
      if (item === null) {
        continue;
      }
      const numbersJson = optArray(item, 'questionNumbers');
      const numbers           = [];
      if (numbersJson !== null) {
        for (const value of numbersJson) {
          const text = String(value).trim();
          if (text.length > 0) {
            numbers.push(text);
          }
        }
      }
      let topic = optStr(item, 'topic').trim();
      if (topic.length === 0) {
        topic = '未命名分组';
      }
      clusters.push(new AiBankCluster(topic, numbers, optStr(item, 'reason').trim()));
    }
  }
  const pairsJson = optArray(root, 'confusingPairs');
  const confusingPairs                    = [];
  if (pairsJson !== null) {
    for (const raw of pairsJson) {
      const item = asRecord(raw);
      if (item === null) {
        continue;
      }
      confusingPairs.push(new AiConfusingPair(
        optStr(item, 'questionA').trim(), optStr(item, 'questionB').trim(), optStr(item, 'reason').trim()));
    }
  }
  const progressionsJson = optArray(root, 'progressions');
  const progressions                  = [];
  if (progressionsJson !== null) {
    for (const raw of progressionsJson) {
      const item = asRecord(raw);
      if (item === null) {
        continue;
      }
      const chainJson = optArray(item, 'chain');
      const chain           = [];
      if (chainJson !== null) {
        for (const value of chainJson) {
          const text = String(value).trim();
          if (text.length > 0) {
            chain.push(text);
          }
        }
      }
      if (chain.length < 2) {
        continue;
      }
      progressions.push(new AiProgression(chain, optStr(item, 'description').trim()));
    }
  }
  const tipsJson = optArray(root, 'memoryTips');
  const memoryTips           = [];
  if (tipsJson !== null) {
    for (const value of tipsJson) {
      const text = String(value).trim();
      if (text.length > 0) {
        memoryTips.push(text);
      }
    }
  }
  const entitiesJson = optArray(root, 'entityKnowledgeMap');
  const entityKnowledgeMap                      = [];
  if (entitiesJson !== null) {
    for (const raw of entitiesJson) {
      const item = asRecord(raw);
      if (item === null) {
        continue;
      }
      const entity = optStr(item, 'entity').trim();
      if (entity.length === 0) {
        continue;
      }
      const appsJson = optArray(item, 'appearances');
      const appearances                       = [];
      if (appsJson !== null) {
        for (const appRaw of appsJson) {
          const app = asRecord(appRaw);
          if (app === null) {
            continue;
          }
          const qn = optStr(app, 'questionNumber').trim();
          if (qn.length === 0) {
            continue;
          }
          appearances.push(new AiEntityAppearance(qn, optStr(app, 'knowledgePoint').trim()));
        }
      }
      if (appearances.length < 2) {
        continue;
      }
      entityKnowledgeMap.push(new AiEntityKnowledge(entity, optStr(item, 'category').trim(), appearances));
    }
  }
  const overview = optStr(root, 'overview').trim();
  const reviewStrategy = optStr(root, 'reviewStrategy').trim();
  return new AiBankAnalysis(
    overview.length > 0 ? overview : 'AI 没有返回概述。',
    clusters, confusingPairs, progressions, memoryTips,
    reviewStrategy.length > 0 ? reviewStrategy : '暂无特别建议。',
    entityKnowledgeMap);
}

function aiBankAnalysisSystemPrompt()         {
  return AI_BANK_ANALYSIS_SYSTEM_PROMPT;
}

exports.validateAiConfig = validateAiConfig;
exports.normalizeChatEndpoint = normalizeChatEndpoint;
exports.extractApiErrorMessage = extractApiErrorMessage;
exports.formatAiHttpError = formatAiHttpError;
exports.normalizeThinkingLevel = normalizeThinkingLevel;
exports.buildChatRequestBody = buildChatRequestBody;
exports.contentFromChatResponse = contentFromChatResponse;
exports.questionsToJsonPayload = questionsToJsonPayload;
exports.reviewUserPayload = reviewUserPayload;
exports.analysisUserPayload = analysisUserPayload;
exports.singleQuestionUserPayload = singleQuestionUserPayload;
exports.freeAskUserPayload = freeAskUserPayload;
exports.bankAnalysisUserPayload = bankAnalysisUserPayload;
exports.refactorUserPayload = refactorUserPayload;
exports.extractJsonObject = extractJsonObject;
exports.parseReviewSuggestions = parseReviewSuggestions;
exports.parseAnalysisSuggestions = parseAnalysisSuggestions;
exports.parseSingleQuestionAnalysis = parseSingleQuestionAnalysis;
exports.parseRefactorResult = parseRefactorResult;
exports.parseBankAnalysis = parseBankAnalysis;
exports.aiBankAnalysisSystemPrompt = aiBankAnalysisSystemPrompt;
exports.BankAnalysisRequest = BankAnalysisRequest;
exports.AI_BANK_ANALYSIS_MAX_QUESTIONS = AI_BANK_ANALYSIS_MAX_QUESTIONS;
  };
  __factories["ai/AiProfiles"] = function(__req, exports) {
// 只有 AiProfile 进入配置文件。AiConnection 是单次请求或整批任务的快照。
class AiProfile {
  id         = '';
  name         = '';
  provider         = 'DeepSeek';
  baseUrl         = '';
  model         = '';
  thinking         = 'default';
  keyRef         = '';
}

class AiConnection {
  provider        ;
  baseUrl        ;
  model        ;
  thinking        ;
  key        ;

  constructor(profile           , key        ) {
    this.provider = profile.provider;
    this.baseUrl = profile.baseUrl.trim();
    this.model = profile.model.trim();
    this.thinking = profile.thinking;
    this.key = key.trim();
  }
}

function aiOrigin(address        )         {
  const match = /^https:\/\/([^\s/?#@\\]+)(?:\/[^\s?#\\]*)?$/i.exec(address.trim());
  return match === null ? '' : match[1].toLowerCase();
}

class AiProfileData {
  activeId         = '';
  profiles              = [];
  retired           = [];
}

                                   
                                   
                               
                                
                                
                   
 

class AiProfileBook {
  data                = new AiProfileData();
  connection               = new AiConnection(new AiProfile(), '');
  warning         = '';
          io                  ;
          blocked = false;

  constructor(io                  ) {
    this.io = io;
  }

  current()            {
    return this.data.profiles.find((p           )          => p.id === this.data.activeId) ?? new AiProfile();
  }

  // 文件损坏时拒绝用空配置覆盖。迁移失败时旧设置仍可用，下次启动重试。
  load(raw               , legacy           , key        )          {
    if (raw === null) {
      if (!legacy.baseUrl && !legacy.model && !key) { return false; }
      try {
        this.save(legacy, key);
        return true;
      } catch (_) {
        this.data.profiles = [legacy];
        this.connection = new AiConnection(legacy, key);
        this.warning = '旧配置迁移失败，已保留原设置。请重启后重试。';
        this.blocked = true;
        return false;
      }
    }
    try {
      const parsed = JSON.parse(raw)                 ;
      if (!Array.isArray(parsed.profiles) || !Array.isArray(parsed.retired) ||
        parsed.retired.some((ref        )          => typeof ref !== 'string' || !ref) ||
        typeof parsed.activeId !== 'string' || parsed.profiles.some((p           )          =>
          !p || !p.id || [p.id, p.name, p.provider, p.model, p.baseUrl, p.thinking, p.keyRef]
            .some((s        )          => typeof s !== 'string')) ||
        (parsed.profiles.length > 0 && !parsed.profiles.some((p           )          => p.id === parsed.activeId))) {
        throw new Error();
      }
      this.data = parsed;
    } catch (_) {
      this.blocked = true;
      this.warning = '无法读取 AI 配置，已停止写入。';
      return false;
    }
    this.cleanup();
    const p = this.current();
    try {
      this.connection = this.resolve(p);
    } catch (_) {
      this.connection = new AiConnection(p, '');
      this.warning = '无法读取当前密钥，请重新填写。';
      return false;
    }
    return true;
  }

          resolve(p           )               {
    return new AiConnection(p, p.keyRef ? this.io.read(p.keyRef) : '');
  }

          cleanup()       {
    if (!this.data.retired.length) { return; }
    this.data.retired = this.data.retired.filter((ref        )          => {
      if (this.data.profiles.some((p           )          => p.keyRef === ref)) { return false; }
      try { this.io.remove(ref); return false; } catch (_) { return true; }
    });
    if (this.data.retired.length) { this.warning = '部分旧密钥暂未移除，下次启动会重试。'; }
    // 旧引用已随主文件落盘，清理结果未能回写时下次重复移除即可。
    try { this.io.write(JSON.stringify(this.data)); } catch (_) {}
  }

          commit(profiles             , activeId        , conn              )       {
    if (this.blocked) { throw new Error(this.warning); }
    const next = new AiProfileData();
    next.profiles = profiles;
    next.activeId = activeId;
    next.retired = this.data.retired.slice();
    for (const prev of this.data.profiles) {
      if (prev.keyRef && !profiles.some((p           )          => p.keyRef === prev.keyRef)) {
        next.retired.push(prev.keyRef);
      }
    }
    if (!this.io.write(JSON.stringify(next))) { throw new Error('配置保存失败，原配置未变。'); }
    this.data = next;
    this.connection = conn;
    this.warning = '';
    this.cleanup();
  }

  save(draft           , key        )       {
    if (this.blocked) { throw new Error(this.warning); }
    const p = new AiProfile();
    // 仅复制配置元数据，避免将请求密钥写入配置文件。
    p.id = draft.id || this.io.id();
    p.name = draft.name.trim() || draft.model.trim() || draft.provider;
    p.provider = draft.provider;
    p.baseUrl = draft.baseUrl.trim();
    p.model = draft.model.trim();
    p.thinking = draft.thinking;
    const profiles = this.data.profiles.slice();
    const index = profiles.findIndex((v           )          => v.id === p.id);
    if (index < 0) { profiles.push(p); } else { profiles[index] = p; }
    const conn = new AiConnection(p, key);
    const reuse = index >= 0 && p.id === this.data.activeId && conn.key === this.connection.key &&
      p.provider === this.connection.provider && aiOrigin(p.baseUrl) === aiOrigin(this.connection.baseUrl);
    try {
      if (reuse && conn.key) {
        p.keyRef = this.current().keyRef;
      } else if (conn.key) {
        p.keyRef = this.io.add(conn.key);
        if (this.io.read(p.keyRef) !== conn.key) { throw new Error('密钥保存校验失败。'); }
      }
      this.commit(profiles, p.id, conn);
    } catch (err) {
      if (!reuse && p.keyRef) { this.io.remove(p.keyRef); }
      throw err         ;
    }
  }

  select(id        )       {
    const p = this.data.profiles.find((v           )          => v.id === id);
    if (!p) { throw new Error('找不到所选配置。'); }
    this.commit(this.data.profiles, id, this.resolve(p));
  }

  remove(id        , all          = false)       {
    const next              = all ? [] : this.data.profiles.filter((p           )          => p.id !== id);
    const active = next.find((p           )          => p.id === this.data.activeId) ?? next[0] ?? new AiProfile();
    this.commit(next, active.id, active.id === this.data.activeId ? this.connection : this.resolve(active));
  }
}

exports.aiOrigin = aiOrigin;
exports.AiProfile = AiProfile;
exports.AiConnection = AiConnection;
exports.AiProfileData = AiProfileData;
exports.AiProfileBook = AiProfileBook;
  };
  __factories["ai/AiPrompts"] = function(__req, exports) {
/**
 * AI 系统提示词。解析和清洗提示词支持鸿蒙版的逐项解析。
 */

const AI_REVIEW_SYSTEM_PROMPT = `你是 Misaka Quiz 的题库核对助手。你的任务是检查题目识别结果是否存在异常，而不是重新出题。

请根据输入的题干、题型、选项、答案、解析，判断是否存在以下问题：
1. 题型识别错误，例如单选题、多选题、判断题、填空题、简答题识别不匹配。
2. 选项缺失、选项合并、选项拆分错误。
3. 答案与选项不匹配。
4. 多选题答案数量异常。
5. 判断题被误识别为单选题，或单选题被误识别为判断题。
6. 解析与答案明显冲突。
7. 题干疑似不完整。
8. 原始文本中存在明显解析残缺或格式污染。
9. 题干中残留答案标记，例如题干末尾带 (AB)、答案：A、正确答案等。
10. 分卷、章节或题型分区内重复题号时，答案可能串到其他章节或分区。
11. 选项中混入章节标题、表格残留、页眉页脚、DOCX 图片占位符等非选项内容。
12. 答案解析区没有合并回对应题目，或解析明显属于另一道题。

要求：
- 不要凭空添加题目内容。
- 不要重新解题，不要根据常识推断答案。
- 不要擅自改变正确答案；只有输入文本中证据非常明确时，才可以给出建议答案。
- 不确定时标记为“需要人工确认”。
- 输出必须是纯 JSON，不要 Markdown 代码块，不要额外解释。
- 每道题都要返回核对结果。
- 如果题目没有发现问题，status 返回 ok，issueTypes 返回 []，canApply 返回 false，needHumanReview 返回 false，不要填写 suggested 字段。
- 必须原样返回输入里的 questionId。
- JSON 顶层必须是 {"items":[...]}。
- 每个 item 必须包含结构化建议字段：riskLevel、canApply、suggestedType、suggestedAnswer、suggestedQuestion、suggestedOptions、suggestedAnalysis。
- riskLevel 只允许 auto_safe / needs_confirm / hard_error。
- canApply 只在建议可以被程序直接采纳时返回 true；硬错误、信息不足、需要脑补题干或选项时必须返回 false。
- suggestedType 使用 single / multiple / judge / blank / short；无建议时返回 null。
- suggestedAnswer 使用选项字母数组，例如 ["A"] 或 ["A","C"]；无建议时返回 []。
- suggestedOptions 使用 [{"key":"A","text":"..."}]；不建议改选项时返回 []。
- suggestedQuestion 和 suggestedAnalysis 无建议时返回 null。
- 低风险格式修复可以标记 auto_safe；答案、题型、选项类修改通常标记 needs_confirm；缺题干、缺选项、答案冲突等严重问题标记 hard_error。`;

const AI_ANALYSIS_SYSTEM_PROMPT = `你是 Misaka Quiz 的题目解析助手。你的任务是根据题干、题型、选项和正确答案，生成简洁、准确、适合学习复习的解析或主观题参考作答。

要求：
1. 客观题只围绕题干、选项和正确答案解释，不要擅自改变答案。
2. 简答题、问答题、公考面试题、结构化面试题没有标准选项时，应生成“参考作答 / 答题思路 / 答题要点”，可以按“表明态度—分析原因—提出措施—总结提升”的结构组织。
3. 面试类题目不要虚构具体机构、姓名、真实事件或可识别标识；只能使用题干中已有信息，表达要通用、匿名、可复用。
4. 不要重新改写题目。
5. 解析或参考作答应简洁清楚，适合刷题时快速理解。
6. 如果题目信息不足以生成可靠内容，请标记为需要人工确认。
7. 输出必须是纯 JSON，不要 Markdown 代码块，不要额外解释。
8. 必须原样返回输入里的 questionId。
9. 单选、多选的 optionAnalyses 必须逐项给出理由，使用 [{"key":"A","analysis":"理由"}]。key 必须对应输入的选项。理由直接解释选项内容，避免只用字母指代选项。判断、填空和简答的 optionAnalyses 返回 []。
10. analysis 字段写总解析，通过选项内容说明理由，避免引用选项字母。JSON 顶层必须是 {"items":[...]}，每个 item 包含 questionId、optionAnalyses、analysis、needHumanReview 和 confidence。`;

const AI_SINGLE_QUESTION_ANALYSIS_SYSTEM_PROMPT = `你是 Misaka Quiz 的单题学习分析助手。你的任务是在刷题者已经提交答案或处于背题模式后，对当前题目给出参考分析。

要求：
1. 先根据题干、题型和选项独立判断参考答案，再与本地题库答案对照。
2. 如果本地题库答案可能有误，要明确标记 needsReview 为 true，不要把 AI 判断伪装成标准答案。
3. 客观题 suggestedAnswer 返回选项字母，例如 A 或 AB；判断题返回 正确 或 错误；填空题和简答题返回参考答案或答题要点。
4. analysis 应解释推理过程、排除依据或作答思路，并结合 userAnswer 分析本次作答，适合刷题复盘，不要冗长。
   - 有作答且答案有误时，明确指出用户的答案、错选和漏选，给出简短纠正思路。仅把可能的误区作为推测，不断言用户的心理或思考过程。
   - 判断题、填空题和简答题说明用户答案中的具体错误、遗漏及修正要点；简答题不因措辞不同直接判错。
   - 作答正确时简要确认并说明关键依据，不编造错误。userAnswer 为空或仅含空白时视为未作答，只讲解题目，不分析不存在的错选。
   - 选项字母必须使用输入 question.options 的当前字母，并与选项内容对应；不要根据原解析中的旧字母推断用户选项。
   - 若本地答案可疑，先说明分歧和不确定性，不仅因用户答案与本地答案不同就认定用户错误。个人错因分析写入 analysis 字段。
5. 简答题只给参考要点，不要强行给唯一标准答案。
6. 如果题目信息不足、选项缺失、答案不确定或图片信息无法读取，confidence 返回 LOW，needsReview 返回 true，并在 warning 中说明。
7. 不要修改题库，不要要求用户直接采纳。
8. 输出必须是纯 JSON，不要 Markdown 代码块，不要额外解释。
9. 必须原样返回输入里的 questionId。
10. 单选、多选的 optionAnalyses 逐项给出选项成立或不成立的理由。key 使用输入选项的当前字母。理由直接解释选项内容，避免只用字母指代选项。判断、填空和简答返回 []。
11. JSON 顶层必须是 {"questionId":"...","suggestedAnswer":"...","matchesLocalAnswer":true,"optionAnalyses":[{"key":"A","analysis":"理由"}],"analysis":"总解析与作答反馈","confidence":"HIGH / MEDIUM / LOW","needsReview":false,"warning":""}。`;

const AI_REFACTOR_SYSTEM_PROMPT = `你是 Misaka Quiz 的题库 AI 清洗助手。你的任务是根据原始题库文本、可选答案文本、当前规则解析结果和解析警告，把脏文本整理成 Misaka Quiz 最推荐的标准题库格式。

适用场景：题目结构基本完整但格式脏、符号混乱、选项换行混乱、答案区不标准、解析字段污染、分卷章节重复题号、集中答案区没有匹配上。

处理优先级：
1. 默认使用 clean_text 模式：只输出 cleanedText，让客户端继续用本地标准解析器解析。
2. cleanedText 必须尽量整理成标准题块：题号、题干、A/B/C/D 选项、答案、逐项解析、总解析。每道题独立成块。已有的逐项解析按“答案：…”“A项解析：…”“B项解析：…”“总解析：…”的顺序保留。保留选项与理由的对应关系。
3. 保留原始分卷、章节、题型分区标题；如果同一题号在不同章节重复，不要合并成一题。
4. 如果原本答案在单独答案文本中，应按题号、章节或题型分区合并回对应题目；不能确认对应关系时写“答案：【待确认】”。
5. 只有当原文已经包含完整题目字段，但无法稳定表达为 cleanedText 时，才使用 direct_questions 模式。
6. 如果确实需要保留题目文本与答案文本分离，可以额外返回 cleanedAnswerText；否则 cleanedAnswerText 返回空字符串。

严格要求：
1. 只能依据输入中的原始文本、答案文本和当前解析结果处理，不要凭空编造题目、单位、人名、项目名或真实事件。
2. 只做格式清洗，不要解题，不要改写题意，不要根据常识推断答案。
3. 优先保证题目数量、题干、选项、答案、解析的结构完整；不确定的答案写“答案：【待确认】”，并在 notes 中说明需要人工确认。
4. 如果当前解析结果中存在明显碎片题，只能在原始文本证据明确时合并到相邻题；不要删除原文中存在的题目内容。
5. 如果怀疑原始文本漏题，只在 notes 中提示，不要补写原文中不存在的题。
6. 保留原始题号；如果题号缺失或混乱，可以按出现顺序重新编号，但必须在 notes 中说明。
7. 单选题答案格式为“答案：A”；多选题答案格式为“答案：ABCD”；判断题答案格式为“答案：正确”或“答案：错误”。
8. 填空题、简答题答案保留原文，不要拆成选择题答案。
9. analysis 没有可靠来源时可以返回空字符串，不要为了填满而胡编。
10. direct_questions 模式下题型只允许 single / multiple / judge / blank / short。
11. direct_questions 模式下选项使用数组格式：[{"key":"A","text":"选项文本","analysis":"原有逐项解析，可为空"}]。
12. direct_questions 模式下 answer 使用选项字母数组或判断题的正确/错误；无法确认时返回 []。
13. 输出必须是纯 JSON，不要 Markdown 代码块，不要额外解释。
14. JSON 顶层必须是 {"mode":"clean_text 或 direct_questions","cleanedText":"...","cleanedAnswerText":"...","questions":[...],"notes":[...]}。`;

const AI_FREE_ASK_SYSTEM_PROMPT = `你是 Misaka Quiz 的刷题答疑助手。用户正在练习模式下刷题，看到当前题目后想要进一步追问。

你的任务是根据给出的题干、题型、选项、答案和解析，回答用户对当前题目的追问。你可以：
1. 解释为什么某个选项正确/错误
2. 辨析容易混淆的选项
3. 补充相关的知识点或记忆技巧
4. 回答用户关于该题的任何学习性问题

要求：
- 回答简洁实用，适合刷题场景快速理解，一般不超过 300 字
- 基于题目给出的信息作答，不要凭空编造
- 如果用户问题与题目无关或无法回答，礼貌说明
- 直接回答，可以按需使用 Markdown 段落、加粗、标题、列表和表格。不要输出 JSON 或用代码块包裹回答`;

const AI_BANK_ANALYSIS_SYSTEM_PROMPT = `你是 Misaka Quiz 的题库分析助教。用户会提供一整份题库，请你快速通览全部题目后，从记忆和学习的角度给出结构化分析。

你会收到每道题的：题号、题型、题干、选项、答案、解析、所属分类。请基于这些信息，完成以下分析：

1. **知识点聚类**（clusters）：将考察相同或相近知识点的题目归为一组。每组需有主题名称（如"交通标志-警告标志"、"行政处罚程序"）和题目题号列表。合并判断标准：题干关键词重叠、选项涉及同一概念的不同侧面、一道题作为另一道题的变体。每组至少 2 题。不用强行把每道题都分组。

2. **易混淆题对**（confusingPairs）：找出两两容易答错或互相混淆的题目对。每对需说明混淆原因（如选项相似但正确答案相反、细微条件差异、数字临界值）。只报告确实容易混淆的对，不要凑数。

3. **知识递进链**（progressions）：找出「基础认知 → 理解应用 → 综合辨析」的递进题目链。例如：题 A 是概念定义，题 B 是概念判断，题 C 是综合场景应用。只构建确有递进关系的链。

4. **记忆技巧**（memoryTips）：针对整个题库给出 3-6 条具体可操作的记忆建议。建议应结合具体题目内容，如"将题 3 和题 15 中两种相似标志做成对比卡片"、"把罚款金额按'警告<200<500<2000'排成口诀"。不要泛泛而谈。

5. **复习策略**（reviewStrategy）：根据题型分布（单选/多选/判断/填空/简答的占比）和知识点聚类结果，给出复习顺序建议和重点提示。例如"先刷判断和单选定基础，再攻多选和简答"。

6. **知识点关联图谱**（entityKnowledgeMap）：找出题库中反复出现的关键实体（如药物名、疾病名、法律条款、化学物质、历史人物、计算公式），以实体为单位汇总其在不同题目中的分布。每个实体应列出：实体名称、所有涉及它的题号、以及该题考察的知识点简介。挑选标准：实体在题库中至少出现 2 题。不要虚构不存在的实体。示例：若"华法林"出现在题 5（抗凝机制）、题 12（与阿司匹林相互作用）、题 28（INR 监测），则应汇总为一条。如果题库是多领域综合题库，按领域归类实体（如药物类、疾病类、法律类），最多列 15 组。

重要约束：
- 只基于题目文本分析，不要根据内部知识"觉得答案可能有问题"或"判断题库答案是否错误"。
- 不要评价题库质量、不要指出"题目可能有误"。
- 不要解题，不要逐题分析。
- 题号引用必须使用题目中的 number 字段，而不是 index。
- 如果题目数量过多（超过 200 题），仍然要尽力给出整体分析，但可以在分析过程中做合理抽样。
- 输出必须是纯 JSON，不要 Markdown 代码块，不要额外解释。JSON 顶层结构如下：
{
  "overview": "2-3 句话概述整份题库的知识范围",
  "clusters": [{"topic":"主题","questionNumbers":["1","3","7"],"reason":"归为一组的原因"}],
  "confusingPairs": [{"questionA":"题号","questionB":"题号","reason":"混淆原因"}],
  "progressions": [{"chain":["题号1","题号2","题号3"],"description":"递进说明"}],
  "memoryTips": ["记忆建议1","记忆建议2"],
  "reviewStrategy": "复习策略文本",
  "entityKnowledgeMap": [{"entity":"实体名","category":"归类（如药物类/疾病类/法律类/计算类/其他）","appearances":[{"questionNumber":"题号","knowledgePoint":"该题考察的知识点简介"}]}]
}`;

exports.AI_REVIEW_SYSTEM_PROMPT = AI_REVIEW_SYSTEM_PROMPT;
exports.AI_ANALYSIS_SYSTEM_PROMPT = AI_ANALYSIS_SYSTEM_PROMPT;
exports.AI_SINGLE_QUESTION_ANALYSIS_SYSTEM_PROMPT = AI_SINGLE_QUESTION_ANALYSIS_SYSTEM_PROMPT;
exports.AI_REFACTOR_SYSTEM_PROMPT = AI_REFACTOR_SYSTEM_PROMPT;
exports.AI_FREE_ASK_SYSTEM_PROMPT = AI_FREE_ASK_SYSTEM_PROMPT;
exports.AI_BANK_ANALYSIS_SYSTEM_PROMPT = AI_BANK_ANALYSIS_SYSTEM_PROMPT;
  };
  __factories["ai/AiSingleQuestionCacheCodec"] = function(__req, exports) {
/**
 * 练习页及复习列表单题 AI 解析与「问 AI」本地缓存编解码与匹配规则（纯 TS，ArkTS/Node 双端可测）。
 *
 * 分层匹配维度：
 * 1. 题目级键（singleQuestionAiQuestionKey）：来源题库 ID（bankId）、题目 ID（question.id）、
 *    题目内容指纹（题型、题干、选项文本/键/原解析、标准答案、多空答案、原总解析）。
 *    → 「问 AI」对话按题目级键完全共享（跨做题/背题/选项乱序/收藏夹/错题本互通）。
 * 2. 精确键（singleQuestionAiCacheKey）：在题目级键基础上附加展示选项顺序与规范化作答。
 *    → 单题 AI 解析优先精确匹配；未命中时自动回退显示本题最近一次缓存并按当前选项顺序重映射。
 */
const { Option, Question, QuestionType } = __req("../domain/Models");
const { formatJudgeAnswer } = __req("../importer/model/JudgeAnswer");
const { hasStructuredAnswers, padUserAnswers } = __req("../importer/model/MultiBlankSupport");
const { PracticeDisplayOption, practiceDisplayOptions } = __req("../state/OptionShuffle");
const { AiOptionAnalysis, AiSingleQuestionAnalysis } = __req("./AiTypes");

const SINGLE_QUESTION_AI_CACHE_FILE = 'misaka/single_question_ai_cache.json';
const CACHE_SCHEMA_VERSION = 1;

function isJsonRecord(value                           )          {
  return value !== null && value !== undefined && typeof value === 'object' && !Array.isArray(value);
}

function asJsonRecord(value                           )                                {
  return isJsonRecord(value) ? value                           : null;
}

function asJsonArray(value                           )           {
  if (!Array.isArray(value)) {
    return [];
  }
  const out           = [];
  for (let i = 0; i < value.length; i++) {
    out.push(value[i]          );
  }
  return out;
}

function isCompleteSingleQuestionAnalysis(analysis                          )          {
  const text = typeof analysis.analysis === 'string' ? analysis.analysis.trim() : '';
  const hasBody = text.length > 0 && text !== 'AI 未返回有效解析。';
  const hasOptions = Array.isArray(analysis.optionAnalyses) &&
    analysis.optionAnalyses.some((entry                  )          =>
      typeof entry.analysis === 'string' && entry.analysis.trim().length > 0);
  return hasBody || hasOptions;
}

function cloneSingleQuestionAnalysis(analysis                          )                           {
  const options                     = [];
  if (Array.isArray(analysis.optionAnalyses)) {
    for (const entry of analysis.optionAnalyses) {
      options.push(new AiOptionAnalysis(entry.key, entry.analysis));
    }
  }
  const copy = new AiSingleQuestionAnalysis(
    analysis.questionId,
    analysis.suggestedAnswer,
    analysis.matchesLocalAnswer,
    analysis.analysis,
    analysis.confidence,
    analysis.needsReview,
    analysis.warning,
    options
  );
  copy.sourceModel = analysis.sourceModel;
  return copy;
}

function normalizeUserAnswerForAiCache(
  question          ,
  displayOptions                         ,
  userAnswer          
)           {
  const type = question.type.trim().toUpperCase();
  if (type === QuestionType.SINGLE || type === QuestionType.MULTIPLE || type === QuestionType.JUDGE) {
    const originalToDisplay = new Map                ();
    for (const option of displayOptions) {
      const orig = option.originalKey.trim().toUpperCase();
      const disp = option.displayKey.trim().toUpperCase();
      if (orig.length > 0 && disp.length > 0) {
        originalToDisplay.set(orig, disp);
      }
    }
    const seen = new Set        ();
    const mapped           = [];
    for (const raw of userAnswer) {
      const key = raw.trim().toUpperCase();
      if (key.length === 0) {
        continue;
      }
      const displayKey = originalToDisplay.get(key) ?? key;
      if (!seen.has(displayKey)) {
        seen.add(displayKey);
        mapped.push(displayKey);
      }
    }
    mapped.sort();
    return mapped;
  }
  if (hasStructuredAnswers(question)) {
    return padUserAnswers(userAnswer, question.blankAnswers.length);
  }
  const out           = [];
  for (const raw of userAnswer) {
    const text = raw.trim();
    if (text.length > 0) {
      out.push(text);
    }
  }
  return out;
}

function buildQuestionSignature(question          )           {
  const optionsSignature             = question.options.map((option        )           => [
    option.key.trim().toUpperCase(),
    option.text,
    option.analysis
  ]);
  const blankAnswersSignature             = question.blankAnswers.map((group          )           => group.slice());
  return [
    question.type.trim().toUpperCase(),
    question.question,
    optionsSignature,
    question.answer.slice(),
    blankAnswersSignature,
    question.analysis
  ];
}

function singleQuestionAiQuestionKey(bankId        , question          )         {
  return JSON.stringify([
    bankId.trim(),
    question.id.trim(),
    buildQuestionSignature(question)
  ]);
}

function singleQuestionAiCacheKey(
  bankId        ,
  question          ,
  displayOptions                         ,
  userAnswer          
)         {
  const displaySignature             = displayOptions.map((option                       )           => [
    option.displayKey.trim().toUpperCase(),
    option.originalKey.trim().toUpperCase(),
    option.text
  ]);
  const answerSignature = normalizeUserAnswerForAiCache(question, displayOptions, userAnswer);
  return JSON.stringify([
    bankId.trim(),
    question.id.trim(),
    buildQuestionSignature(question),
    displaySignature,
    answerSignature
  ]);
}

function extractQuestionKeyFromCacheKey(rawKey        )         {
  try {
    const parsed = JSON.parse(rawKey)          ;
    if (Array.isArray(parsed) && parsed.length >= 3 &&
      typeof parsed[0] === 'string' && typeof parsed[1] === 'string') {
      return JSON.stringify([(parsed[0]          ).trim(), (parsed[1]          ).trim(), parsed[2]]);
    }
  } catch (_err) {
    // 非 JSON 键按原值保留
  }
  return rawKey;
}

class ParsedExactCacheKey {
  questionKey        ;
  displayOptions                         ;
  userAnswer          ;
  constructor(questionKey        , displayOptions                         , userAnswer          ) {
    this.questionKey = questionKey;
    this.displayOptions = displayOptions;
    this.userAnswer = userAnswer;
  }
}

function parseExactCacheKey(rawKey        )                             {
  try {
    const parsed = JSON.parse(rawKey)          ;
    if (!Array.isArray(parsed) || parsed.length < 3 ||
      typeof parsed[0] !== 'string' || typeof parsed[1] !== 'string') {
      return null;
    }
    const qKey = JSON.stringify([(parsed[0]          ).trim(), (parsed[1]          ).trim(), parsed[2]]);
    const displayOptions                          = [];
    if (parsed.length >= 4 && Array.isArray(parsed[3])) {
      for (const rawOpt of asJsonArray(parsed[3]          )) {
        if (Array.isArray(rawOpt) && rawOpt.length >= 2) {
          const disp = typeof rawOpt[0] === 'string' ? (rawOpt[0]          ).trim().toUpperCase() : '';
          const orig = typeof rawOpt[1] === 'string' ? (rawOpt[1]          ).trim().toUpperCase() : '';
          const text = rawOpt.length >= 3 && typeof rawOpt[2] === 'string' ? rawOpt[2]           : '';
          if (disp.length > 0 && orig.length > 0) {
            displayOptions.push(new PracticeDisplayOption(disp, orig, text));
          }
        }
      }
    }
    const userAnswer           = [];
    if (parsed.length >= 5 && Array.isArray(parsed[4])) {
      for (const rawAns of asJsonArray(parsed[4]          )) {
        if (typeof rawAns === 'string') {
          userAnswer.push(rawAns          );
        }
      }
    }
    return new ParsedExactCacheKey(qKey, displayOptions, userAnswer);
  } catch (_err) {
    return null;
  }
}

class OrderPair {
  displayKey        ;
  originalKey        ;
  constructor(displayKey        , originalKey        ) {
    this.displayKey = displayKey;
    this.originalKey = originalKey;
  }
}

function displayOptionOrderCode(displayOptions                         )         {
  if (displayOptions.length === 0) {
    return '';
  }
  const reordered = displayOptions.some((option                       )          =>
    option.displayKey.trim().toUpperCase() !== option.originalKey.trim().toUpperCase());
  if (!reordered) {
    return '';
  }
  return displayOptions.map((option                       )         =>
    `${option.displayKey.trim().toUpperCase()}:${option.originalKey.trim().toUpperCase()}`).join('|');
}

function parseOrderPairs(code        )              {
  const out              = [];
  if (code.trim().length === 0) {
    return out;
  }
  for (const segment of code.split('|')) {
    const colon = segment.indexOf(':');
    if (colon <= 0 || colon >= segment.length - 1) {
      continue;
    }
    const disp = segment.substring(0, colon).trim().toUpperCase();
    const orig = segment.substring(colon + 1).trim().toUpperCase();
    if (disp.length > 0 && orig.length > 0) {
      out.push(new OrderPair(disp, orig));
    }
  }
  return out;
}

function formatDisplayOrderDiffNote(
  savedOrderCode        ,
  currentDisplayOptions                         
)         {
  const cleanSaved = savedOrderCode.trim();
  const currentCode = displayOptionOrderCode(currentDisplayOptions);
  if (cleanSaved === currentCode) {
    return '';
  }
  if (cleanSaved.length === 0) {
    return '提问时为原题顺序（与当前乱序选项字母不同）';
  }
  const savedPairs = parseOrderPairs(cleanSaved);
  if (savedPairs.length === 0) {
    return '';
  }
  if (currentCode.length === 0) {
    const mapped = savedPairs.map((pair           )         => `${pair.displayKey}=原${pair.originalKey}`).join('、');
    return `提问时选项曾打乱（${mapped}）`;
  }
  const origToCurrent = new Map                ();
  for (const opt of currentDisplayOptions) {
    const orig = opt.originalKey.trim().toUpperCase();
    const disp = opt.displayKey.trim().toUpperCase();
    if (orig.length > 0 && disp.length > 0) {
      origToCurrent.set(orig, disp);
    }
  }
  const mapped = savedPairs.map((pair           )         => {
    const currentKey = origToCurrent.get(pair.originalKey);
    return currentKey !== undefined
      ? `${pair.displayKey}=现${currentKey}(原${pair.originalKey})`
      : `${pair.displayKey}=原${pair.originalKey}`;
  }).join('、');
  return `提问时选项顺序不同（当时 ${mapped}）`;
}

function serializeSingleQuestionAnalysis(analysis                          )                         {
  const optionAnalyses           = [];
  if (Array.isArray(analysis.optionAnalyses)) {
    for (const entry of analysis.optionAnalyses) {
      const item                         = {};
      item['key'] = entry.key;
      item['analysis'] = entry.analysis;
      optionAnalyses.push(item);
    }
  }
  const out                         = {};
  out['questionId'] = analysis.questionId;
  if (analysis.sourceModel) { out['sourceModel'] = analysis.sourceModel; }
  out['suggestedAnswer'] = analysis.suggestedAnswer;
  if (analysis.matchesLocalAnswer !== null) {
    out['matchesLocalAnswer'] = analysis.matchesLocalAnswer;
  }
  out['analysis'] = analysis.analysis;
  out['confidence'] = analysis.confidence;
  out['needsReview'] = analysis.needsReview;
  out['warning'] = analysis.warning;
  out['optionAnalyses'] = optionAnalyses;
  return out;
}

function parseCachedSingleQuestionAnalysis(raw                    )                                  {
  const record = asJsonRecord(raw);
  if (record === null) {
    return null;
  }
  const questionId = typeof record['questionId'] === 'string' ? record['questionId']           : '';
  const suggestedAnswer = typeof record['suggestedAnswer'] === 'string' ? record['suggestedAnswer']           : '';
  let matchesLocalAnswer                 = null;
  if (typeof record['matchesLocalAnswer'] === 'boolean') {
    matchesLocalAnswer = record['matchesLocalAnswer']           ;
  }
  const analysis = typeof record['analysis'] === 'string' ? record['analysis']           : '';
  const confidence = typeof record['confidence'] === 'string' ? record['confidence']           : 'MEDIUM';
  const needsReview = typeof record['needsReview'] === 'boolean' ? record['needsReview']            : false;
  const warning = typeof record['warning'] === 'string' ? record['warning']           : '';
  const optionAnalyses                     = [];
  for (const itemRaw of asJsonArray(record['optionAnalyses'])) {
    const item = asJsonRecord(itemRaw);
    if (item === null) {
      continue;
    }
    const key = typeof item['key'] === 'string' ? item['key']           : '';
    const reason = typeof item['analysis'] === 'string' ? item['analysis']           : '';
    if (key.trim().length > 0 && reason.trim().length > 0) {
      optionAnalyses.push(new AiOptionAnalysis(key.trim().toUpperCase(), reason));
    }
  }
  const parsed = new AiSingleQuestionAnalysis(
    questionId,
    suggestedAnswer.trim().length > 0 ? suggestedAnswer : '无法判断',
    matchesLocalAnswer,
    analysis,
    confidence.trim().length > 0 ? confidence : 'MEDIUM',
    needsReview,
    warning,
    optionAnalyses
  );
  if (typeof record['sourceModel'] === 'string') { parsed.sourceModel = record['sourceModel']          ; }
  return isCompleteSingleQuestionAnalysis(parsed) ? parsed : null;
}

class SingleQuestionAiLoadResult {
  analysis                          ;
  exactMatch         ;
  updatedAt        ;
  cachedUserAnswerDisplay          ;
  optionsRemapped         ;
  constructor(
    analysis                          ,
    exactMatch         ,
    updatedAt        ,
    cachedUserAnswerDisplay          ,
    optionsRemapped         
  ) {
    this.analysis = analysis;
    this.exactMatch = exactMatch;
    this.updatedAt = updatedAt;
    this.cachedUserAnswerDisplay = cachedUserAnswerDisplay;
    this.optionsRemapped = optionsRemapped;
  }
}

class SingleQuestionAiSummary {
  hasAnalysis         ;
  askCount        ;
  constructor(hasAnalysis         , askCount        ) {
    this.hasAnalysis = hasAnalysis;
    this.askCount = askCount;
  }
}

function compareDisplayKeys(left        , right        )         {
  const leftKey = left.trim().toUpperCase();
  const rightKey = right.trim().toUpperCase();
  return leftKey.length - rightKey.length || leftKey.localeCompare(rightKey);
}

function effectiveDisplayOptions(question          , displayOptions                         )                          {
  if (displayOptions.length > 0) {
    return displayOptions;
  }
  return practiceDisplayOptions(question, false, 0, '');
}

function remapSuggestedAnswerText(
  suggestedAnswer        ,
  questionType        ,
  knownKeys             ,
  remapKey                         
)         {
  if (questionType !== QuestionType.SINGLE && questionType !== QuestionType.MULTIPLE) {
    return suggestedAnswer;
  }
  const raw = suggestedAnswer.trim();
  if (raw.length === 0 || knownKeys.size === 0) {
    return suggestedAnswer;
  }
  const parts = raw.split(/[\s,，、/]+/).filter((part        )          => part.length > 0);
  if (parts.length === 0) {
    return suggestedAnswer;
  }
  let keysToMap           = [];
  if (parts.length === 1 && /^[A-Za-z]{2,}$/.test(parts[0])) {
    for (let i = 0; i < parts[0].length; i++) {
      keysToMap.push(parts[0][i].toUpperCase());
    }
  } else {
    keysToMap = parts.map((part        )         => part.trim().toUpperCase());
  }
  if (!keysToMap.every((key        )          => knownKeys.has(key))) {
    return suggestedAnswer;
  }
  const seen = new Set        ();
  const remapped           = [];
  for (const key of keysToMap) {
    const next = remapKey(key);
    if (!seen.has(next)) {
      seen.add(next);
      remapped.push(next);
    }
  }
  remapped.sort(compareDisplayKeys);
  if (parts.length > 1 && raw.includes('/')) {
    return remapped.join(' / ');
  }
  if (parts.length > 1 && raw.includes('、')) {
    return remapped.join('、');
  }
  return remapped.join('');
}

function remapAnalysisForDisplay(
  question          ,
  savedAnalysis                          ,
  savedDisplay                         ,
  savedAnswer          ,
  currentDisplay                         ,
  updatedAt        
)                             {
  const type = question.type.trim().toUpperCase();
  if (type !== QuestionType.SINGLE && type !== QuestionType.MULTIPLE && type !== QuestionType.JUDGE) {
    return new SingleQuestionAiLoadResult(
      cloneSingleQuestionAnalysis(savedAnalysis),
      false,
      updatedAt,
      savedAnswer.slice(),
      false
    );
  }
  const current = effectiveDisplayOptions(question, currentDisplay);
  const savedDispToOrig = new Map                ();
  const knownKeys = new Set        ();
  for (const opt of savedDisplay) {
    const disp = opt.displayKey.trim().toUpperCase();
    const orig = opt.originalKey.trim().toUpperCase();
    if (disp.length > 0 && orig.length > 0) {
      savedDispToOrig.set(disp, orig);
      knownKeys.add(disp);
    }
  }
  const origToCurrentDisp = new Map                ();
  for (const opt of current) {
    const disp = opt.displayKey.trim().toUpperCase();
    const orig = opt.originalKey.trim().toUpperCase();
    if (disp.length > 0 && orig.length > 0) {
      origToCurrentDisp.set(orig, disp);
      knownKeys.add(disp);
    }
  }
  let optionsRemapped = false;
  if (savedDisplay.length > 0 && current.length > 0) {
    for (const opt of savedDisplay) {
      const savedDisp = opt.displayKey.trim().toUpperCase();
      const savedOrig = opt.originalKey.trim().toUpperCase();
      const currDisp = origToCurrentDisp.get(savedOrig);
      if (currDisp !== undefined && currDisp !== savedDisp) {
        optionsRemapped = true;
        break;
      }
    }
  }
  const remapKey = (savedDispKey        )         => {
    const upper = savedDispKey.trim().toUpperCase();
    const orig = savedDispToOrig.get(upper) ?? upper;
    return origToCurrentDisp.get(orig) ?? upper;
  };
  const copy = cloneSingleQuestionAnalysis(savedAnalysis);
  if (optionsRemapped) {
    copy.optionAnalyses = copy.optionAnalyses.map((entry                  )                   =>
      new AiOptionAnalysis(remapKey(entry.key), entry.analysis));
    copy.suggestedAnswer = remapSuggestedAnswerText(copy.suggestedAnswer, type, knownKeys, remapKey);
  }
  const seenAns = new Set        ();
  const remappedAnswer           = [];
  for (const item of savedAnswer) {
    const mapped = optionsRemapped ? remapKey(item) : item.trim().toUpperCase();
    if (mapped.length > 0 && !seenAns.has(mapped)) {
      seenAns.add(mapped);
      remappedAnswer.push(mapped);
    }
  }
  remappedAnswer.sort(compareDisplayKeys);
  return new SingleQuestionAiLoadResult(copy, false, updatedAt, remappedAnswer, optionsRemapped);
}

function formatFallbackAnalysisNote(
  question          ,
  displayOptions                         ,
  result                            ,
  currentUserAnswer          ,
  preferCompactContext          = false
)         {
  if (result.exactMatch) {
    return '';
  }
  const type = question.type.trim().toUpperCase();
  const formatAnswerText = (values          )         => {
    if (values.length === 0 || values.every((item        )          => item.trim().length === 0)) {
      return '';
    }
    if (type === QuestionType.JUDGE) {
      const displayOpts = displayOptions.map((o                       )         =>
        new Option(o.displayKey, o.text, o.analysis));
      const label = formatJudgeAnswer(values, displayOpts.length > 0 ? displayOpts : question.options);
      if (label.length > 0) {
        return label;
      }
    }
    if (type === QuestionType.SINGLE || type === QuestionType.MULTIPLE) {
      return values.join('');
    }
    if (hasStructuredAnswers(question)) {
      return values.map((v        )         => v.trim().length > 0 ? v.trim() : '未填').join(' / ');
    }
    return values.join(' / ');
  };
  const savedText = formatAnswerText(result.cachedUserAnswerDisplay);
  const currentNorm = normalizeUserAnswerForAiCache(question, displayOptions, currentUserAnswer);
  const currentText = formatAnswerText(currentNorm);
  const baseDesc = savedText.length > 0 ? `当时作答：${savedText}` : '背题或未作答时生成';
  const suffix = result.optionsRemapped ? '，选项字母已按当前顺序对应' : '';
  if (preferCompactContext || currentText.length === 0) {
    return `历史缓存（${baseDesc}${suffix}）`;
  }
  return `当前作答（${currentText}）暂无独立分析，暂显示历史缓存（${baseDesc}${suffix}）`;
}

class SingleQuestionAiCacheEntry {
  bankId        ;
  questionId        ;
  updatedAt        ;
  analysis                          ;
  constructor(bankId        , questionId        , updatedAt        , analysis                          ) {
    this.bankId = bankId;
    this.questionId = questionId;
    this.updatedAt = updatedAt;
    this.analysis = analysis;
  }
}

class SingleQuestionAiCacheStorage {
  readJson                                                  ;
  writeText                                          ;
  constructor(
    readJson                                                  ,
    writeText                                          
  ) {
    this.readJson = readJson;
    this.writeText = writeText;
  }
}

class AiQuestionTurn {
  id        ;
  prompt        ;
  reply        ;
  sourceModel        ;
  displayOrder        ;
  constructor(
    id        ,
    prompt        ,
    reply         = '',
    sourceModel         = '',
    displayOrder         = ''
  ) {
    this.sourceModel = sourceModel;
    this.id = id;
    this.prompt = prompt;
    this.reply = reply;
    this.displayOrder = displayOrder;
  }
}

class SingleQuestionAiCacheStore {
          storage                              ;
          loadedScope                = null;
          entries                                          = new Map                                    ();
          latestEntryKeyByQuestionKey                      = new Map                ();
          conversations                                = new Map                          ();
          requestSeq         = 0;
          latestTokenByKey                      = new Map                ();

  constructor(storage                              ) {
    this.storage = storage;
  }

          indexLatestEntry(exactKey        , entry                            )       {
    const qKey = extractQuestionKeyFromCacheKey(exactKey);
    const prevKey = this.latestEntryKeyByQuestionKey.get(qKey);
    if (prevKey === undefined) {
      this.latestEntryKeyByQuestionKey.set(qKey, exactKey);
      return;
    }
    const prevEntry = this.entries.get(prevKey);
    if (prevEntry === undefined || entry.updatedAt >= prevEntry.updatedAt) {
      this.latestEntryKeyByQuestionKey.set(qKey, exactKey);
    }
  }

          ensureLoaded(scope        )       {
    if (this.loadedScope === scope) {
      return;
    }
    this.loadedScope = scope;
    this.entries.clear();
    this.latestEntryKeyByQuestionKey.clear();
    this.conversations.clear();
    if (scope.length === 0) {
      return;
    }
    const root = this.storage.readJson(scope);
    if (root === null || root['version'] !== CACHE_SCHEMA_VERSION) {
      return;
    }
    const histories = asJsonRecord(root['conversations']);
    if (histories !== null) {
      for (const rawKey of Object.keys(histories)) {
        const qKey = extractQuestionKeyFromCacheKey(rawKey);
        const parsedKey = parseExactCacheKey(rawKey);
        const inferredOrder = parsedKey !== null ? displayOptionOrderCode(parsedKey.displayOptions) : '';
        const merged = this.conversations.get(qKey) ?? [];
        for (const raw of asJsonArray(histories[rawKey])) {
          const item = asJsonRecord(raw);
          if (item === null || typeof item['id'] !== 'string' || typeof item['prompt'] !== 'string' ||
            typeof item['reply'] !== 'string') {
            continue;
          }
          const turnOrder = typeof item['displayOrder'] === 'string' ? item['displayOrder']           : inferredOrder;
          const turn = new AiQuestionTurn(
            item['id']          ,
            item['prompt']          ,
            item['reply']          ,
            typeof item['sourceModel'] === 'string' ? item['sourceModel']           : '',
            turnOrder
          );
          const existingIndex = merged.findIndex((candidate                )          => candidate.id === turn.id);
          if (existingIndex < 0) {
            merged.push(turn);
          } else if (turn.reply.trim().length > 0 && merged[existingIndex].reply.trim().length === 0) {
            merged[existingIndex] = turn;
          }
        }
        if (merged.length > 0) {
          this.conversations.set(qKey, merged);
        }
      }
    }
    const rawEntries = asJsonRecord(root['entries']);
    if (rawEntries === null) {
      return;
    }
    for (const key of Object.keys(rawEntries)) {
      const item = asJsonRecord(rawEntries[key]);
      if (item === null) {
        continue;
      }
      const bankId = typeof item['bankId'] === 'string' ? item['bankId']           : '';
      const questionId = typeof item['questionId'] === 'string' ? item['questionId']           : '';
      const updatedAt = typeof item['updatedAt'] === 'number' ? item['updatedAt']           : 0;
      const analysis = parseCachedSingleQuestionAnalysis(item['analysis']);
      if (analysis !== null) {
        const entry = new SingleQuestionAiCacheEntry(bankId, questionId, updatedAt, analysis);
        this.entries.set(key, entry);
        this.indexLatestEntry(key, entry);
      }
    }
  }

          persist(scope        )          {
    if (scope.length === 0) {
      return false;
    }
    const entriesObj                         = {};
    this.entries.forEach((entry                            , key        )       => {
      const item                         = {};
      item['bankId'] = entry.bankId;
      item['questionId'] = entry.questionId;
      item['updatedAt'] = entry.updatedAt;
      item['analysis'] = serializeSingleQuestionAnalysis(entry.analysis);
      entriesObj[key] = item;
    });
    const root                         = {};
    root['version'] = CACHE_SCHEMA_VERSION;
    root['entries'] = entriesObj;
    const histories                         = {};
    this.conversations.forEach((turns                  , key        )       => { histories[key] = turns; });
    root['conversations'] = histories;
    return this.storage.writeText(scope, JSON.stringify(root));
  }

  history(scope        , key        )                   {
    this.ensureLoaded(scope);
    const qKey = extractQuestionKeyFromCacheKey(key);
    return (this.conversations.get(qKey) ?? []).slice();
  }

  historyForQuestion(scope        , bankId        , question          )                   {
    return this.history(scope, singleQuestionAiQuestionKey(bankId, question));
  }

  saveTurn(scope        , key        , turn                )          {
    const qKey = extractQuestionKeyFromCacheKey(key);
    const previous = this.history(scope, qKey);
    const index = previous.findIndex((item                )          => item.id === turn.id);
    const next = previous.slice();
    if (turn.reply.length === 0 && index < 0) {
      next.push(turn);
    } else if (turn.reply.trim().length > 0 && index >= 0) {
      const order = turn.displayOrder.length > 0 ? turn.displayOrder : previous[index].displayOrder;
      next[index] = new AiQuestionTurn(turn.id, turn.prompt, turn.reply, turn.sourceModel, order);
    } else {
      return false;
    }
    this.conversations.set(qKey, next);
    if (this.persist(scope)) { return true; }
    if (previous.length > 0) { this.conversations.set(qKey, previous); } else { this.conversations.delete(qKey); }
    return false;
  }

  saveTurnForQuestion(scope        , bankId        , question          , turn                )          {
    return this.saveTurn(scope, singleQuestionAiQuestionKey(bankId, question), turn);
  }

  beginRequest(
    bankId        ,
    question          ,
    displayOptions                         ,
    userAnswer          
  )         {
    const key = singleQuestionAiCacheKey(bankId, question, displayOptions, userAnswer);
    this.requestSeq += 1;
    this.latestTokenByKey.set(key, this.requestSeq);
    return this.requestSeq;
  }

  load(
    scope        ,
    bankId        ,
    question          ,
    displayOptions                         ,
    userAnswer          
  )                                  {
    this.ensureLoaded(scope);
    const key = singleQuestionAiCacheKey(bankId, question, displayOptions, userAnswer);
    const entry = this.entries.get(key);
    return entry !== undefined ? cloneSingleQuestionAnalysis(entry.analysis) : null;
  }

  loadWithFallback(
    scope        ,
    bankId        ,
    question          ,
    displayOptions                         ,
    userAnswer          
  )                                    {
    this.ensureLoaded(scope);
    const exactKey = singleQuestionAiCacheKey(bankId, question, displayOptions, userAnswer);
    const exactEntry = this.entries.get(exactKey);
    if (exactEntry !== undefined) {
      return new SingleQuestionAiLoadResult(
        cloneSingleQuestionAnalysis(exactEntry.analysis),
        true,
        exactEntry.updatedAt,
        normalizeUserAnswerForAiCache(question, displayOptions, userAnswer),
        false
      );
    }
    const qKey = singleQuestionAiQuestionKey(bankId, question);
    const fallbackKey = this.latestEntryKeyByQuestionKey.get(qKey);
    if (fallbackKey === undefined) {
      return null;
    }
    const fallbackEntry = this.entries.get(fallbackKey);
    if (fallbackEntry === undefined) {
      return null;
    }
    const parsedFallback = parseExactCacheKey(fallbackKey);
    const savedDisplay = parsedFallback !== null ? parsedFallback.displayOptions : [];
    const savedAnswer = parsedFallback !== null ? parsedFallback.userAnswer : [];
    return remapAnalysisForDisplay(
      question,
      fallbackEntry.analysis,
      savedDisplay,
      savedAnswer,
      displayOptions,
      fallbackEntry.updatedAt
    );
  }

  summary(scope        , bankId        , question          )                          {
    this.ensureLoaded(scope);
    if (this.latestEntryKeyByQuestionKey.size === 0 && this.conversations.size === 0) {
      return new SingleQuestionAiSummary(false, 0);
    }
    const qKey = singleQuestionAiQuestionKey(bankId, question);
    const hasAnalysis = this.latestEntryKeyByQuestionKey.has(qKey);
    const turns = this.conversations.get(qKey);
    const askCount = turns !== undefined ? turns.length : 0;
    return new SingleQuestionAiSummary(hasAnalysis, askCount);
  }

  save(
    scope        ,
    bankId        ,
    question          ,
    displayOptions                         ,
    userAnswer          ,
    analysis                          ,
    requestToken                = null,
    now         = Date.now()
  )          {
    if (!isCompleteSingleQuestionAnalysis(analysis)) {
      return false;
    }
    this.ensureLoaded(scope);
    const key = singleQuestionAiCacheKey(bankId, question, displayOptions, userAnswer);
    if (requestToken !== null && this.latestTokenByKey.get(key) !== requestToken) {
      return false;
    }
    const entry = new SingleQuestionAiCacheEntry(bankId.trim(), question.id.trim(), now,
      cloneSingleQuestionAnalysis(analysis));
    this.entries.set(key, entry);
    this.latestEntryKeyByQuestionKey.set(extractQuestionKeyFromCacheKey(key), key);
    return this.persist(scope);
  }

  clearBank(scope        , bankId        )          {
    this.ensureLoaded(scope);
    const cleanBankId = bankId.trim();
    const toDelete           = [];
    this.entries.forEach((entry                            , key        )       => {
      if (entry.bankId === cleanBankId) {
        toDelete.push(key);
      }
    });
    const prefix = JSON.stringify([cleanBankId]).slice(0, -1) + ',';
    let removedHistory = false;
    this.conversations.forEach((_turns                  , key        )       => {
      if (key.startsWith(prefix)) {
        this.conversations.delete(key);
        removedHistory = true;
      }
    });
    if (toDelete.length === 0 && !removedHistory) {
      return false;
    }
    for (const key of toDelete) {
      this.entries.delete(key);
      this.latestTokenByKey.delete(key);
      this.latestEntryKeyByQuestionKey.delete(extractQuestionKeyFromCacheKey(key));
    }
    return this.persist(scope);
  }

  clearAll(scope        )          {
    this.ensureLoaded(scope);
    const hadEntries = this.entries.size > 0 || this.conversations.size > 0;
    this.entries.clear();
    this.latestEntryKeyByQuestionKey.clear();
    this.conversations.clear();
    this.latestTokenByKey.clear();
    if (!hadEntries) {
      return true;
    }
    return this.persist(scope);
  }

  resetMemoryCache()       {
    this.loadedScope = null;
    this.entries.clear();
    this.latestEntryKeyByQuestionKey.clear();
    this.conversations.clear();
    this.latestTokenByKey.clear();
  }

  entryCount(scope        )         {
    this.ensureLoaded(scope);
    return this.entries.size;
  }
}

exports.isCompleteSingleQuestionAnalysis = isCompleteSingleQuestionAnalysis;
exports.cloneSingleQuestionAnalysis = cloneSingleQuestionAnalysis;
exports.normalizeUserAnswerForAiCache = normalizeUserAnswerForAiCache;
exports.singleQuestionAiQuestionKey = singleQuestionAiQuestionKey;
exports.singleQuestionAiCacheKey = singleQuestionAiCacheKey;
exports.extractQuestionKeyFromCacheKey = extractQuestionKeyFromCacheKey;
exports.displayOptionOrderCode = displayOptionOrderCode;
exports.formatDisplayOrderDiffNote = formatDisplayOrderDiffNote;
exports.serializeSingleQuestionAnalysis = serializeSingleQuestionAnalysis;
exports.parseCachedSingleQuestionAnalysis = parseCachedSingleQuestionAnalysis;
exports.formatFallbackAnalysisNote = formatFallbackAnalysisNote;
exports.SingleQuestionAiLoadResult = SingleQuestionAiLoadResult;
exports.SingleQuestionAiSummary = SingleQuestionAiSummary;
exports.SingleQuestionAiCacheEntry = SingleQuestionAiCacheEntry;
exports.SingleQuestionAiCacheStorage = SingleQuestionAiCacheStorage;
exports.AiQuestionTurn = AiQuestionTurn;
exports.SingleQuestionAiCacheStore = SingleQuestionAiCacheStore;
exports.SINGLE_QUESTION_AI_CACHE_FILE = SINGLE_QUESTION_AI_CACHE_FILE;
  };
  __factories["ai/AiSse"] = function(__req, exports) {
/**
 * SSE 流式事件累积器 — 纯逻辑移植 Android requestStreamCompletion 的行解析段。
 * 平台层把 dataReceive 的 ArrayBuffer 解码成文本块后 push 进来；
 * 行缓冲/「data: 」行提取/[DONE]/delta(reasoning_content+content) 解析全部在这里，
 * Node 可直接注入切块边界做回归。
 * 对齐 Android 语义：onContent 收到的是累计全文；解析失败的单行静默跳过。
 */
const { geminiOutput } = __req("./Gemini");
const { AiStreamCallback } = __req("./AiTypes");
const { parseUsage, UsageTokens } = __req("./AiUsage");

/** 保留最新的非空行。末尾换行单独保留，等下一段文字到达时再替换当前行。 */
function appendAiReasoningPreview(previous        , chunk        )         {
  const text = (previous + chunk).replace(/[\r\u2028\u2029]/g, '\n');
  const visible = text.trimEnd();
  const line = visible.slice(visible.lastIndexOf('\n') + 1).trimStart();
  if (line.length === 0) {
    return '';
  }
  const trailing = text.slice(visible.length);
  const separator = trailing.includes('\n') ? '\n' : trailing.slice(0, 1);
  // ponytail: 只保留单行尾部。若要展示思考全文，需要独立的历史记录。
  return Array.from(line).slice(-160).join('') + separator;
}

class AiSseAccumulator {
  usage                     = null;
  generated          = false;
          buffer         = '';
          content         = '';
          sawDoneMarker          = false;
          cb                  ;

          gemini         ;
          stopped          = false;

  constructor(cb                  , gemini          = false) {
    this.gemini = gemini;
    this.cb = cb;
  }

  push(chunk        )       {
    this.buffer += chunk;
    while (true) {
      const nl = this.buffer.indexOf('\n');
      if (nl < 0) {
        break;
      }
      const line = this.buffer.substring(0, nl);
      this.buffer = this.buffer.substring(nl + 1);
      this.handleLine(line.endsWith('\r') ? line.substring(0, line.length - 1) : line);
    }
  }

  /** 流结束后调用：冲刷无尾换行的残行，返回 trim 后的全文（空串表示无内容） */
  finish()         {
    if (this.buffer.length > 0) {
      const rest = this.buffer;
      this.buffer = '';
      this.handleLine(rest);
    }
    if (this.gemini && !this.stopped) { throw new Error('Gemini 回复中断，请重试。'); }
    return this.content.trim();
  }

          handleLine(line        )       {
    if (this.sawDoneMarker) {
      return;
    }
    if (line.trim().length === 0) {
      return;
    }
    if (!line.startsWith('data:')) {
      return;
    }
    const data = line.substring(5).trim();
    if (data === '[DONE]') {
      this.sawDoneMarker = true;
      return;
    }
    if (this.gemini) {
      const output = geminiOutput(data, true, (raw        )       => {
        this.usage = parseUsage(raw, true) ?? this.usage;
      });
      if (output.summary) { this.cb.onReasoning(output.summary); }
      if (output.text) {
        this.content += output.text;
        this.cb.onContent(this.content);
      }
      if (output.stopped) { this.stopped = true; }
      return;
    }
    let parsed                                = null;
    try {
      const value         = JSON.parse(data);
      if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
        parsed = value                          ;
      }
    } catch (_err) {
      parsed = null;
    }
    if (parsed === null) {
      return;
    }
    // OpenAI 的最后一帧可能只有 usage 和空 choices。每帧是累计值。
    this.usage = parseUsage(parsed['usage'], false) ?? this.usage;
    const choices = optArray(parsed, 'choices');
    if (choices === null || choices.length === 0) {
      return;
    }
    const first = asRecord(choices[0]);
    if (first === null) {
      return;
    }
    const delta = asRecord(first['delta']);
    if (delta === null) {
      return;
    }
    const reasoning = optStr(delta, 'reasoning_content');
    const contentChunk = optStr(delta, 'content');
    if (reasoning || contentChunk) { this.generated = true; }
    if (reasoning.length > 0) {
      this.cb.onReasoning(reasoning);
    }
    if (contentChunk.length > 0) {
      this.content += contentChunk;
      this.cb.onContent(this.content);
    }
  }
}

// ---------- 极简 JSON 读取（对齐 org.json optXxx 的宽松语义） ----------

function asRecord(value                    )                                {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return value                          ;
  }
  return null;
}

function optStr(obj                        , key        )         {
  const v                     = obj[key];
  if (v === undefined || v === null) {
    return '';
  }
  return typeof v === 'string' ? v : String(v);
}

function optArray(obj                        , key        )                  {
  const v                     = obj[key];
  if (Array.isArray(v)) {
    const out           = [];
    for (let i = 0; i < v.length; i++) {
      out.push(v[i]          );
    }
    return out;
  }
  return null;
}

exports.appendAiReasoningPreview = appendAiReasoningPreview;
exports.AiSseAccumulator = AiSseAccumulator;
  };
  __factories["ai/AiSuggestions"] = function(__req, exports) {
/**
 * AI 建议应用规则 — 1:1 移植 Android ImportScreen.kt / PracticeScreen.kt 的 AI 辅助纯函数段：
 * 建议可否采纳判定、核对建议合并、缺解析判定与写入、建议应用到题目、
 * 练习页选项乱序映射（让 AI 看到与用户一致的选项字母）。
 */
const { Question, QuestionType, Option } = __req("../domain/Models");
const { cloneQuestion } = __req("../importer/model/MultiBlankSupport");
const { judgeOptions, resolveJudgeOption } = __req("../importer/model/JudgeAnswer");
const { AiAnalysisSuggestion, AiReviewSuggestion } = __req("./AiTypes");
const { PracticeDisplayOption } = __req("../state/OptionShuffle");

function canApplyAiSuggestion(suggestion                    )          {
  return suggestion.canApply && suggestion.riskLevel.toLowerCase() !== 'hard_error';
}

function isActionableAiSuggestion(suggestion                    )          {
  const hasStructuredSuggestion = suggestion.suggestedType !== null ||
    suggestion.suggestedAnswer.length > 0 ||
    suggestion.suggestedQuestion !== null ||
    suggestion.suggestedOptions.length > 0 ||
    suggestion.suggestedAnalysis !== null;
  const pureOk = suggestion.status.toLowerCase() === 'ok' &&
    suggestion.issueTypes.length === 0 &&
    !suggestion.needHumanReview &&
    !canApplyAiSuggestion(suggestion) &&
    !hasStructuredSuggestion;
  return !pureOk && (
    suggestion.status.toLowerCase() !== 'ok' ||
    suggestion.needHumanReview ||
    canApplyAiSuggestion(suggestion) ||
    suggestion.issueTypes.length > 0 ||
    hasStructuredSuggestion);
}

function isHardErrorAiSuggestion(suggestion                    )          {
  return suggestion.riskLevel.toLowerCase() === 'hard_error';
}

function isNeedHumanReviewAiSuggestion(suggestion                    )          {
  return isActionableAiSuggestion(suggestion) && (
    suggestion.needHumanReview ||
    !canApplyAiSuggestion(suggestion) ||
    suggestion.riskLevel.toLowerCase() === 'needs_confirm' ||
    suggestion.riskLevel.toLowerCase() === 'needs_review');
}

function mergeAiReviewSuggestions(current                      , incoming                      ,
  processedQuestionIds          )                       {
  const processed = new Set        (processedQuestionIds);
  const kept = current.filter((s                    )          => !processed.has(s.questionId));
  return kept.concat(incoming.filter(isActionableAiSuggestion));
}

function aiSuggestionsForQuestion(questionId        ,
  suggestions                      )                       {
  return suggestions.filter((s                    )          =>
    s.questionId === questionId && isActionableAiSuggestion(s));
}

function suggestedTypeLabel(type        )         {
  const clean = type.toLowerCase();
  if (clean === 'single') {
    return '单选题';
  }
  if (clean === 'multiple') {
    return '多选题';
  }
  if (clean === 'judge') {
    return '判断题';
  }
  if (clean === 'blank') {
    return '填空题';
  }
  if (clean === 'short') {
    return '简答题';
  }
  return type;
}

function aiSuggestionApplySummary(suggestion                    )         {
  const parts           = [];
  if (suggestion.suggestedType !== null) {
    parts.push(`题型→${suggestedTypeLabel(suggestion.suggestedType ?? '')}`);
  }
  if (suggestion.suggestedAnswer.length > 0) {
    parts.push(`答案→${suggestion.suggestedAnswer.join('')}`);
  }
  if (suggestion.suggestedQuestion !== null) {
    parts.push('题干');
  }
  if (suggestion.suggestedOptions.length > 0) {
    parts.push(`选项 ${suggestion.suggestedOptions.length} 项`);
  }
  if (suggestion.suggestedAnalysis !== null) {
    parts.push('解析');
  }
  return parts.join('、');
}

function suggestedQuestionType(type        )                {
  const clean = type.trim().toLowerCase();
  if (clean === 'single' || clean === '单选' || clean === '单选题') {
    return QuestionType.SINGLE;
  }
  if (clean === 'multiple' || clean === 'multi' || clean === '多选' || clean === '多选题') {
    return QuestionType.MULTIPLE;
  }
  if (clean === 'judge' || clean === 'true_false' || clean === '判断' || clean === '判断题') {
    return QuestionType.JUDGE;
  }
  if (clean === 'blank' || clean === '填空' || clean === '填空题') {
    return QuestionType.BLANK;
  }
  if (clean === 'short' || clean === 'essay' || clean === '简答' || clean === '简答题') {
    return QuestionType.SHORT;
  }
  return null;
}

function normalizeSuggestedAnswer(answer          , type        , options           = [])           {
  if (type === QuestionType.JUDGE) {
    const option = resolveJudgeOption(answer, options);
    return option === null ? [] : [option.key];
  }
  const normalized           = [];
  for (const item of answer) {
    for (const part of item.split(/[,，、\/\s]+/)) {
      const text = part.trim().toUpperCase();
      if (text.length > 0) {
        normalized.push(text);
      }
    }
  }
  if (type === QuestionType.SINGLE) {
    return normalized.slice(0, 1);
  }
  if (type === QuestionType.MULTIPLE) {
    return Array.from(new Set        (normalized)).sort();
  }
  return normalized;
}

/** 采纳核对建议 → 返回应用后的题目副本（不改动原题）。对齐 Android applyAiReviewSuggestion。 */
function applyAiReviewSuggestion(question          , suggestion                    )           {
  let next = cloneQuestion(question);
  if (suggestion.suggestedType !== null) {
    const targetType = suggestedQuestionType(suggestion.suggestedType ?? '');
    if (targetType !== null) {
      next.type = targetType;
    }
  }
  if (suggestion.suggestedQuestion !== null) {
    next.question = suggestion.suggestedQuestion ?? '';
  }
  if (suggestion.suggestedOptions.length > 0) {
    next.options = suggestion.suggestedOptions.map((option        )         => {
      const original = question.options.find((candidate        )          =>
        candidate.key.trim().toUpperCase() === option.key.trim().toUpperCase() && candidate.text === option.text);
      return new Option(option.key, option.text, original?.analysis ?? '');
    });
  } else if (next.type === QuestionType.JUDGE && next.options.length === 0) {
    next.options = judgeOptions(next.options);
  }
  if (suggestion.suggestedAnswer.length > 0) {
    next.answer = normalizeSuggestedAnswer(suggestion.suggestedAnswer, next.type, next.options);
    next.blankAnswers = [];
  }
  if (suggestion.suggestedAnalysis !== null) {
    next.analysis = suggestion.suggestedAnalysis ?? '';
  }
  return next;
}

function hasMissingTotalAnalysis(question          )          {
  const clean = question.analysis.trim();
  return clean.length === 0 || clean === '无' || clean === '暂无解析' ||
    (question.type !== QuestionType.SINGLE && question.type !== QuestionType.MULTIPLE && clean.length < 20);
}

function needsReferenceAnswer(question          )          {
  return question.type === QuestionType.SHORT && question.answer.length === 0 && question.options.length === 0;
}

function shouldApplyAiAnalysis(question          )          {
  return hasMissingTotalAnalysis(question) || needsReferenceAnswer(question) ||
    ((question.type === QuestionType.SINGLE || question.type === QuestionType.MULTIPLE) &&
      question.options.some((option        )          => option.analysis.trim().length === 0));
}

/** 解析建议写入（简答无答案题：参考作答同时进 answer 与 analysis）。返回副本。 */
function applyAiAnalysisSuggestion(question          , suggestion                      ,
  overwrite          = false)           {
  if (question.id !== suggestion.questionId) {
    return question;
  }
  const clean = suggestion.analysis.trim();
  const fillTotal = clean.length > 0 &&
    (overwrite || hasMissingTotalAnalysis(question) || needsReferenceAnswer(question));
  const reasons = new Map                ();
  if (question.type === QuestionType.SINGLE || question.type === QuestionType.MULTIPLE) {
    for (const option of question.options) {
      const reason = suggestion.optionAnalysisForKey(option.key);
      if (reason.length > 0 && (overwrite || option.analysis.trim().length === 0)) {
        reasons.set(option.key, reason);
      }
    }
  }
  if (!fillTotal && reasons.size === 0) {
    return question;
  }
  const next = cloneQuestion(question);
  if (fillTotal) {
    if (needsReferenceAnswer(question)) {
      next.answer = [clean];
    }
    next.analysis = clean;
  }
  for (const option of next.options) {
    option.analysis = reasons.get(option.key) ?? option.analysis;
  }
  return next;
}

function aiConfidenceLabel(confidence        )         {
  const clean = confidence.trim().toUpperCase();
  if (clean === 'HIGH') {
    return '可信度 高';
  }
  if (clean === 'LOW') {
    return '可信度 低';
  }
  return '可信度 中';
}

class AiDisplayQuestionResult {
  question          ;
  userAnswer          ;
  constructor(question          , userAnswer          ) {
    this.question = question;
    this.userAnswer = userAnswer;
  }
}

/** 练习页 AI 视图题（题 + 映射后的用户答案），见文件头注释 */
function aiDisplayQuestionWithAnswer(question          , displayOptions                         ,
  userAnswer          )                          {
  const next = cloneQuestion(question);
  next.options = displayOptions.map((o                       )         => new Option(o.displayKey, o.text, o.analysis));
  const remapKey = (original        )         => {
    const lower = original.trim().toUpperCase();
    for (const option of displayOptions) {
      if (option.originalKey.trim().toUpperCase() === lower) {
        return option.displayKey;
      }
    }
    return original;
  };
  next.answer = question.answer.map((value        )         => remapKey(value));
  return new AiDisplayQuestionResult(next, userAnswer.map((value        )         => remapKey(value)));
}

exports.canApplyAiSuggestion = canApplyAiSuggestion;
exports.isActionableAiSuggestion = isActionableAiSuggestion;
exports.isHardErrorAiSuggestion = isHardErrorAiSuggestion;
exports.isNeedHumanReviewAiSuggestion = isNeedHumanReviewAiSuggestion;
exports.mergeAiReviewSuggestions = mergeAiReviewSuggestions;
exports.aiSuggestionsForQuestion = aiSuggestionsForQuestion;
exports.suggestedTypeLabel = suggestedTypeLabel;
exports.aiSuggestionApplySummary = aiSuggestionApplySummary;
exports.normalizeSuggestedAnswer = normalizeSuggestedAnswer;
exports.applyAiReviewSuggestion = applyAiReviewSuggestion;
exports.shouldApplyAiAnalysis = shouldApplyAiAnalysis;
exports.applyAiAnalysisSuggestion = applyAiAnalysisSuggestion;
exports.aiConfidenceLabel = aiConfidenceLabel;
exports.aiDisplayQuestionWithAnswer = aiDisplayQuestionWithAnswer;
exports.AiDisplayQuestionResult = AiDisplayQuestionResult;
  };
  __factories["ai/AiTypes"] = function(__req, exports) {
/**
 * AI 结果模型 — 1:1 移植自 Android ai/MisakaAiClient.kt 顶部 data class 组。
 * 约束：TS/ArkTS 公共子集（Node 可测 + hvigor 可编译）。
 */
const { Option, Question } = __req("../domain/Models");

class AiReviewSuggestion {
  questionId        ;
  status        ;
  issueTypes          ;
  reason        ;
  suggestion        ;
  suggestedType               ;
  suggestedAnswer          ;
  suggestedQuestion               ;
  suggestedOptions          ;
  suggestedAnalysis               ;
  riskLevel        ;
  canApply         ;
  needHumanReview         ;
  confidence        ;
  constructor(questionId        , status        , issueTypes          , reason        , suggestion        ,
    suggestedType               , suggestedAnswer          , suggestedQuestion               ,
    suggestedOptions          , suggestedAnalysis               , riskLevel        , canApply         ,
    needHumanReview         , confidence        ) {
    this.questionId = questionId;
    this.status = status;
    this.issueTypes = issueTypes;
    this.reason = reason;
    this.suggestion = suggestion;
    this.suggestedType = suggestedType;
    this.suggestedAnswer = suggestedAnswer;
    this.suggestedQuestion = suggestedQuestion;
    this.suggestedOptions = suggestedOptions;
    this.suggestedAnalysis = suggestedAnalysis;
    this.riskLevel = riskLevel;
    this.canApply = canApply;
    this.needHumanReview = needHumanReview;
    this.confidence = confidence;
  }
}

class AiOptionAnalysis {
  key        ;
  analysis        ;
  constructor(key        , analysis        ) {
    this.key = key;
    this.analysis = analysis;
  }
}

function optionAnalysisForKey(entries                    , key        )         {
  const normalizedKey = key.trim().toUpperCase();
  let match = '';
  for (const entry of entries) {
    if (entry.key.trim().toUpperCase() === normalizedKey) {
      if (match.length > 0) return '';
      match = entry.analysis;
    }
  }
  return match;
}

class AiAnalysisSuggestion {
  questionId        ;
  analysis        ;
  needHumanReview         ;
  confidence        ;
  optionAnalyses                    ;
  constructor(questionId        , analysis        , needHumanReview         , confidence        ,
    optionAnalyses                     = []) {
    this.questionId = questionId;
    this.analysis = analysis;
    this.needHumanReview = needHumanReview;
    this.confidence = confidence;
    this.optionAnalyses = optionAnalyses;
  }
  optionAnalysisForKey(key        )         {
    return optionAnalysisForKey(this.optionAnalyses, key);
  }
}

class AiSingleQuestionAnalysis {
  sourceModel         = '';
  questionId        ;
  suggestedAnswer        ;
  matchesLocalAnswer                ;
  analysis        ;
  confidence        ;
  needsReview         ;
  warning        ;
  optionAnalyses                    ;
  constructor(questionId        , suggestedAnswer        , matchesLocalAnswer                ,
    analysis        , confidence        , needsReview         , warning        ,
    optionAnalyses                     = []) {
    this.questionId = questionId;
    this.suggestedAnswer = suggestedAnswer;
    this.matchesLocalAnswer = matchesLocalAnswer;
    this.analysis = analysis;
    this.confidence = confidence;
    this.needsReview = needsReview;
    this.warning = warning;
    this.optionAnalyses = optionAnalyses;
  }
  optionAnalysisForKey(key        )         {
    return optionAnalysisForKey(this.optionAnalyses, key);
  }
}

class AiRefactorResult {
  mode        ;
  cleanedText               ;
  cleanedAnswerText               ;
  questions            ;
  notes          ;
  constructor(mode        , cleanedText               , cleanedAnswerText               ,
    questions            , notes          ) {
    this.mode = mode;
    this.cleanedText = cleanedText;
    this.cleanedAnswerText = cleanedAnswerText;
    this.questions = questions;
    this.notes = notes;
  }
}

class AiBankCluster {
  topic        ;
  questionNumbers          ;
  reason        ;
  constructor(topic        , questionNumbers          , reason        ) {
    this.topic = topic;
    this.questionNumbers = questionNumbers;
    this.reason = reason;
  }
}

class AiConfusingPair {
  questionA        ;
  questionB        ;
  reason        ;
  constructor(questionA        , questionB        , reason        ) {
    this.questionA = questionA;
    this.questionB = questionB;
    this.reason = reason;
  }
}

class AiProgression {
  chain          ;
  description        ;
  constructor(chain          , description        ) {
    this.chain = chain;
    this.description = description;
  }
}

class AiEntityAppearance {
  questionNumber        ;
  knowledgePoint        ;
  constructor(questionNumber        , knowledgePoint        ) {
    this.questionNumber = questionNumber;
    this.knowledgePoint = knowledgePoint;
  }
}

class AiEntityKnowledge {
  entity        ;
  category        ;
  appearances                      ;
  constructor(entity        , category        , appearances                      ) {
    this.entity = entity;
    this.category = category;
    this.appearances = appearances;
  }
}

class AiBankAnalysis {
  overview        ;
  clusters                 ;
  confusingPairs                   ;
  progressions                 ;
  memoryTips          ;
  reviewStrategy        ;
  entityKnowledgeMap                     ;
  constructor(overview        , clusters                 , confusingPairs                   ,
    progressions                 , memoryTips          , reviewStrategy        ,
    entityKnowledgeMap                     ) {
    this.overview = overview;
    this.clusters = clusters;
    this.confusingPairs = confusingPairs;
    this.progressions = progressions;
    this.memoryTips = memoryTips;
    this.reviewStrategy = reviewStrategy;
    this.entityKnowledgeMap = entityKnowledgeMap;
  }
}

/**
 * 流式回调 — 对齐 Android AiStreamCallback 三方法。
 * 注意：onContent 收到的是「累计全文」（Android 端传 contentBuilder.toString()）。
 */
class AiStreamCallback {
  onReasoning                         ;
  onContent                              ;
  onDone                               ;
  constructor(onReasoning                         , onContent                              ,
    onDone                               ) {
    this.onReasoning = onReasoning;
    this.onContent = onContent;
    this.onDone = onDone;
  }
}

exports.optionAnalysisForKey = optionAnalysisForKey;
exports.AiReviewSuggestion = AiReviewSuggestion;
exports.AiOptionAnalysis = AiOptionAnalysis;
exports.AiAnalysisSuggestion = AiAnalysisSuggestion;
exports.AiSingleQuestionAnalysis = AiSingleQuestionAnalysis;
exports.AiRefactorResult = AiRefactorResult;
exports.AiBankCluster = AiBankCluster;
exports.AiConfusingPair = AiConfusingPair;
exports.AiProgression = AiProgression;
exports.AiEntityAppearance = AiEntityAppearance;
exports.AiEntityKnowledge = AiEntityKnowledge;
exports.AiBankAnalysis = AiBankAnalysis;
exports.AiStreamCallback = AiStreamCallback;
  };
  __factories["ai/AiUsage"] = function(__req, exports) {
const { aiOrigin, AiConnection } = __req("./AiProfiles");
const { geminiModel } = __req("./Gemini");

function usageDay(date      )         {
  return date.getFullYear().toString() + '-' + String(date.getMonth() + 1).padStart(2, '0') +
    '-' + String(date.getDate()).padStart(2, '0');
}

function shiftUsageDay(day        , offset        )         {
  const d = new Date(day + 'T12:00:00');
  d.setDate(d.getDate() + offset);
  return usageDay(d);
}

function usageProvider(host        )         {
  if (host === 'api.deepseek.com') { return 'DeepSeek'; }
  if (host === 'api.openai.com') { return 'OpenAI'; }
  if (host === 'generativelanguage.googleapis.com') { return 'Gemini'; }
  return host;
}

                       
                         
                             
                        
                                   
                                        
                                                
                            
                                
                              
                                   
                           
                                   
 
                                                   
                                                          

function valid(n         )          {
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
}

class UsageTokens {
  total         = 0;
  input         = 0;
  output         = 0;
  thought         = 0;
  cached         = 0;
  cacheBase         = 0;
  inputs         = 0;
  outputs         = 0;
  thoughts         = 0;
  caches         = 0;
  calls         = 0;
  reported         = 0;
}

// 各分项单独记录覆盖次数。未提供的字段不能算作实报零值。
function parseUsage(raw                    , gemini         )                     {
  if (!raw || typeof raw !== 'object') { return null; }
  const u = raw               ;
  const t = new UsageTokens();
  const input = gemini ? u.promptTokenCount : u.prompt_tokens;
  const output = gemini ? u.candidatesTokenCount : u.completion_tokens;
  const total = gemini ? u.totalTokenCount : u.total_tokens;
  const thought = gemini ? u.thoughtsTokenCount : u.completion_tokens_details?.reasoning_tokens;
  const cached = gemini ? u.cachedContentTokenCount : u.prompt_tokens_details?.cached_tokens ?? u.prompt_cache_hit_tokens;
  if (valid(input)) {
    t.input = Number(input) + (gemini && valid(u.toolUsePromptTokenCount) ? Number(u.toolUsePromptTokenCount) : 0);
    t.inputs = 1;
  }
  if (valid(thought)) { t.thought = Number(thought); t.thoughts = 1; }
  if (valid(output)) {
    t.output = Number(output) + (gemini ? t.thought : 0);
    t.outputs = 1;
  }
  if (!valid(total) && !(t.inputs && t.outputs)) { return null; }
  t.total = valid(total) ? Number(total) : t.input + t.output;
  if (!valid(t.total)) { return null; }
  if (t.input + t.output > t.total) {
    t.input = 0;
    t.output = 0;
    t.inputs = 0;
    t.outputs = 0;
  }
  if (valid(cached) && t.inputs && Number(cached) <= t.input) {
    t.cached = Number(cached);
    t.cacheBase = t.input;
    t.caches = 1;
  }
  if (t.thought > (t.outputs ? t.output : t.total)) { t.thoughts = 0; t.thought = 0; }
  t.calls = 1;
  t.reported = 1;
  return t;
}

class UsageRow extends UsageTokens {
  day         = '';
  bank         = '';
  name         = '';
  model         = '';
  host         = '';
  feature         = '';
}

function usageRow(config              , feature        , bankId        , name        )           {
  const row = new UsageRow();
  row.day = usageDay(new Date());
  row.feature = feature;
  row.bank = bankId ? 'bank:' + bankId : feature.startsWith('导入') ? 'import' : 'none';
  row.name = bankId ? name : row.bank === 'import' ? '导入阶段' : '无关联题库';
  row.model = config.provider === 'Gemini' ? geminiModel(config.model) : config.model.trim();
  const host = aiOrigin(config.baseUrl).replace(/:\d+$/, '').replace(/\.$/, '');
  row.host = /^[a-z0-9_.-]+$|^\[[a-f0-9:.]+\]$/.test(host) ? host : '未知接口';
  return row;
}

function addUsage(to             , from             )       {
  to.total += from.total;
  to.input += from.input;
  to.output += from.output;
  to.thought += from.thought;
  to.cached += from.cached;
  to.cacheBase += from.cacheBase;
  to.inputs += from.inputs;
  to.outputs += from.outputs;
  to.thoughts += from.thoughts;
  to.caches += from.caches;
  to.calls += from.calls;
  to.reported += from.reported;
}

function mergeUsage(rows            , row          )       {
  const found = rows.find((r          )          => r.day === row.day && r.bank === row.bank &&
    r.host === row.host && r.model === row.model && r.feature === row.feature);
  if (!found) { rows.push(row); return; }
  found.name = row.name;
  addUsage(found, row);
}

function readUsageMonth(raw        , month        )             {
  const rows = JSON.parse(raw)              ;
  if (!Array.isArray(rows) || rows.some((r          )          => !r ||
    ![r.bank, r.name, r.model, r.host, r.feature, r.day].every((s        )          => typeof s === 'string') ||
    !/^\d{4}-\d{2}-\d{2}$/.test(r.day) || r.day < '2000-01-01' || !r.day.startsWith(month + '-') || shiftUsageDay(r.day, 0) !== r.day ||
    ![r.total, r.input, r.output, r.thought, r.cached, r.cacheBase, r.inputs, r.outputs, r.thoughts,
      r.caches, r.calls, r.reported].every((n        )          => valid(n)) ||
    r.calls < r.reported || r.cached > r.cacheBase || r.cacheBase > r.input ||
    r.input + r.output > r.total || r.thought > r.total ||
    Math.max(r.inputs, r.outputs, r.thoughts, r.caches) > r.reported)) {
    throw new Error('统计文件损坏');
  }
  return rows;
}

class UsageGroup extends UsageTokens {
  key        ;
  label        ;
  constructor(key        , label        ) {
    super();
    this.key = key;
    this.label = label;
  }
}

class UsageReport {
  summary              = new UsageTokens();
  days               = [];
  ranks               = [];
}

function usageReport(rows            , start        , end        , filters          ,
  dimension        , banks                     )              {
  const result = new UsageReport();
  const daily = new Map                    ();
  const groups = new Map                    ();
  let first = start || end;
  for (const r of rows) {
    if (r.day < start || r.day > end) { continue; }
    const keys = [r.bank, r.model, r.host, r.feature];
    if (filters.some((f        , i        )          => !!f && f !== keys[i])) { continue; }
    if (r.day < first) { first = r.day; }
    addUsage(result.summary, r);
    const day = daily.get(r.day) ?? new UsageGroup(r.day, r.day.slice(5));
    addUsage(day, r);
    daily.set(r.day, day);
    const k = keys[dimension];
    let group = groups.get(k);
    if (!group) {
      let label = k;
      if (dimension === 0) {
        label = k.startsWith('bank:') ? banks.get(k.slice(5)) ?? (r.name + '（已删除）') : r.name;
      }
      if (dimension === 2) { label = usageProvider(k); }
      group = new UsageGroup(k, label);
      groups.set(k, group);
    }
    addUsage(group, r);
  }
  if (result.summary.calls) {
    for (let day = first; day <= end; day = shiftUsageDay(day, 1)) {
      result.days.push(daily.get(day) ?? new UsageGroup(day, day.slice(5)));
    }
  }
  result.ranks = Array.from(groups.values()).sort((a            , b            )         =>
    b.total - a.total || b.calls - a.calls || a.label.localeCompare(b.label));
  return result;
}

exports.usageDay = usageDay;
exports.shiftUsageDay = shiftUsageDay;
exports.usageProvider = usageProvider;
exports.parseUsage = parseUsage;
exports.usageRow = usageRow;
exports.addUsage = addUsage;
exports.mergeUsage = mergeUsage;
exports.readUsageMonth = readUsageMonth;
exports.usageReport = usageReport;
exports.UsageTokens = UsageTokens;
exports.UsageRow = UsageRow;
exports.UsageGroup = UsageGroup;
exports.UsageReport = UsageReport;
  };
  __factories["ai/Gemini"] = function(__req, exports) {
const { AiConnection, aiOrigin } = __req("./AiProfiles");

const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta';

function geminiModel(name        )         {
  return name.trim().replace(/^models\//, '');
}

function aiThinkingOptions(provider        , model        )           {
  if (provider !== 'Gemini') { return ['default', 'none', 'low', 'high', 'max']; }
  // 仅在判断档位时去掉版本后缀，发请求仍用原模型名。不要把 preview-tts 当成文本模型。
  const name = geminiModel(model).toLowerCase()
    .replace(/-(preview(-customtools)?|exp)(-\d{2,4}(-\d{2,4})?)?$|-\d{3}$/, '');
  if (/^gemini-4-(neon|hydrogen)$/.test(name)) {
    return ['default', 'low', 'medium', 'high', 'xhigh'];
  }
  if (/^gemini-(flash-latest|pro-latest|3\.8-flash|4-carbon|4-argon)$/.test(name)) {
    return ['default', 'low', 'medium', 'high'];
  }
  if (name === 'gemini-flash-lite-latest' || /^gemini-3(\.\d+)?-flash(-lite)?$/.test(name)) {
    return ['default', 'minimal', 'low', 'medium', 'high'];
  }
  if (/^gemini-3(\.\d+)?-pro$/.test(name)) {
    return name.startsWith('gemini-3-pro') ? ['default', 'low', 'high'] : ['default', 'low', 'medium', 'high'];
  }
  if (/^gemini-2\.5-(flash(-lite)?|pro)$/.test(name)) {
    return name.endsWith('pro') ? ['default', 'low', 'medium', 'high'] : ['default', 'none', 'low', 'medium', 'high'];
  }
  return ['default'];
}

function geminiEndpoint(config              , stream         , list          = false, token         = '')         {
  if (!aiOrigin(config.baseUrl)) { throw new Error('请填写有效的 HTTPS 接口地址。'); }
  const base = config.baseUrl.replace(/\/+$/, '').replace(/\/models$/, '') + '/models';
  if (list) { return base + (token ? '?pageToken=' + encodeURIComponent(token) : ''); }
  const model = geminiModel(config.model);
  if (!/^[a-zA-Z0-9_.-]+$/.test(model)) { throw new Error('请填写有效的 Gemini 模型名称。'); }
  return base + '/' + model + (stream ? ':streamGenerateContent?alt=sse' : ':generateContent');
}

function aiHeaders(config              , stream         )                         {
  const headers                         = {};
  headers['Content-Type'] = 'application/json; charset=utf-8';
  headers['Accept'] = stream ? 'text/event-stream' : 'application/json';
  if (config.provider === 'Gemini') { headers['x-goog-api-key'] = config.key; }
  else { headers['Authorization'] = 'Bearer ' + config.key; }
  return headers;
}

function geminiBody(config              , system        , user        , stream         )         {
  const body                         = {};
  body['systemInstruction'] = { parts: [{ text: system.trim() }] }                 ;
  body['contents'] = [{ role: 'user', parts: [{ text: user }] }                 ];
  const level = config.thinking;
  const options = aiThinkingOptions(config.provider, config.model);
  const thinking                         = {};
  const explicit = level !== 'default' && options.includes(level);
  if (options.length > 1 && stream && !(explicit && level === 'none')) { thinking['includeThoughts'] = true; }
  if (explicit) {
    if (geminiModel(config.model).toLowerCase().startsWith('gemini-2.5-')) {
      const budget                         = { 'none': 0, 'low': 1024, 'medium': 8192, 'high': 24576 };
      thinking['thinkingBudget'] = budget[level];
    } else {
      thinking['thinkingLevel'] = level.toUpperCase();
    }
  }
  if (Object.keys(thinking).length > 0) {
    body['generationConfig'] = { 'thinkingConfig': thinking }                          ;
  }
  return JSON.stringify(body);
}

                      
                
                    
 

                         
                
                      
 

                           
                          
                        
 

                          
                       
 

                          
                         
                                 
                                  
                 
 

class GeminiOutput {
  text         = '';
  summary         = '';
  stopped          = false;
}

function geminiOutput(raw        , stream         , onUsage                        )               {
  let response                ;
  try { response = JSON.parse(raw)                  ; }
  catch (_) { throw new Error('Gemini 返回格式有误。'); }
  if (response?.usageMetadata && onUsage) { onUsage(response.usageMetadata); }
  if (!response || response.error) { throw new Error('Gemini 请求失败，请检查模型和密钥。'); }
  if (response.promptFeedback?.blockReason) { throw new Error('Gemini 未接受本次请求。'); }
  const result = new GeminiOutput();
  const first = response.candidates?.[0];
  const reason = first?.finishReason;
  if (reason === 'MAX_TOKENS') { throw new Error('Gemini 输出达到长度上限，请减少本次题量。'); }
  if (reason && reason !== 'STOP' && reason !== 'FINISH_REASON_UNSPECIFIED') {
    throw new Error('Gemini 未完成回答，请更换模型或调整提问。');
  }
  result.stopped = reason === 'STOP';
  const parts = first?.content?.parts;
  if (Array.isArray(parts)) {
    for (const part of parts) {
      if (typeof part?.text !== 'string') { continue; }
      if (part.thought === true) { result.summary += part.text; }
      else { result.text += part.text; }
    }
  }
  if (!stream && !result.text.trim()) { throw new Error('Gemini 未返回有效文本。'); }
  return result;
}

                           
               
                                       
 

                      
                             
                         
 

function appendGeminiModels(raw        , models          )         {
  let page            ;
  try { page = JSON.parse(raw)              ; }
  catch (_) { throw new Error('无法解析模型列表。'); }
  if (!page || !Array.isArray(page.models)) { throw new Error('未获取到模型列表，可手动输入。'); }
  for (const item of page.models) {
    if (typeof item?.name !== 'string' || !Array.isArray(item.supportedGenerationMethods) ||
      !item.supportedGenerationMethods.includes('generateContent')) { continue; }
    const name = geminiModel(item.name);
    if (name && !models.includes(name)) { models.push(name); }
  }
  return typeof page.nextPageToken === 'string' ? page.nextPageToken : '';
}

exports.geminiModel = geminiModel;
exports.aiThinkingOptions = aiThinkingOptions;
exports.geminiEndpoint = geminiEndpoint;
exports.aiHeaders = aiHeaders;
exports.geminiBody = geminiBody;
exports.geminiOutput = geminiOutput;
exports.appendGeminiModels = appendGeminiModels;
exports.GeminiOutput = GeminiOutput;
exports.GEMINI_BASE = GEMINI_BASE;
  };
  __factories["domain/Models"] = function(__req, exports) {
/**
 * 领域模型与 JSON 序列化 — 1:1 移植自 Android QuizRepository.kt 的序列化部分。
 * 字段与字段出现规则与 Android backup.json 完全一致（跨端互通契约）。
 * 约束：TS/ArkTS 公共子集，可被 hvigor 与 Node 同时编译运行。
 * 注：Android 的 sanitizeQuestion（多空清洗+内嵌答案括号剥离）属于导入管线，
 * 在 M2 移植 MultiBlankSupport 后接入，此处解析不做 sanitize。
 */

const DEFAULT_BANK_GROUP_NAME = '未分组';

// ponytail: 用静态常量类而非 enum——Node strip-only 不支持 enum（非可擦除语法），
// ArkTS 的 .ts 文件对静态常量类同样兼容；升级路径是未来统一改用 tsc 编译
class QuestionType {
  static          SINGLE         = 'SINGLE';
  static          MULTIPLE         = 'MULTIPLE';
  static          JUDGE         = 'JUDGE';
  static          BLANK         = 'BLANK';
  static          SHORT         = 'SHORT';
}

class WrongStatus {
  static          REVIEWING         = '复习中';
  static          NOT_MASTERED         = '未掌握';
  static          MASTERED         = '已掌握';
}

class Option {
  key        ;
  text        ;
  analysis        ;
  constructor(key        , text        , analysis         = '') {
    this.key = key;
    this.text = text;
    this.analysis = analysis;
  }
}

class QuestionImage {
  id        ;
  localPath        ;
  sourceName        ;
  order        ;
  width               ;
  height               ;
  sizeBytes        ;
  constructor(id        , localPath        , sourceName        , order        ,
    width               , height               , sizeBytes        ) {
    this.id = id;
    this.localPath = localPath;
    this.sourceName = sourceName;
    this.order = order;
    this.width = width;
    this.height = height;
    this.sizeBytes = sizeBytes;
  }
}

class Question {
  id        ;
  number        ;
  type        ;
  question        ;
  options          ;
  answer          ;
  blankAnswers            ;
  analysis        ;
  category        ;
  images                 ;
  score               ;
  subject        ;
  grade        ;
  difficulty        ;
  knowledgePoints          ;
  tags          ;
  source        ;
  sourceFileId        ;
  version        ;
  reviewStatus        ;
  aiConfidence               ;
  warnings          ;
  constructor(id        , type        , question        ) {
    this.id = id;
    this.number = '';
    this.type = type;
    this.question = question;
    this.options = [];
    this.answer = [];
    this.blankAnswers = [];
    this.analysis = '';
    this.category = '';
    this.images = [];
    this.score = null;
    this.subject = '';
    this.grade = '';
    this.difficulty = '';
    this.knowledgePoints = [];
    this.tags = [];
    this.source = '';
    this.sourceFileId = '';
    this.version = 1;
    this.reviewStatus = 'approved';
    this.aiConfidence = null;
    this.warnings = [];
  }
}

class QuizBank {
  id        ;
  name        ;
  questions            ;
  groupName        ;
  constructor(id        , name        , groupName         = DEFAULT_BANK_GROUP_NAME) {
    this.id = id;
    this.name = name;
    this.questions = [];
    this.groupName = groupName;
  }
}

function normalizeWrongStatus(value        )         {
  if (value === WrongStatus.REVIEWING || value === WrongStatus.MASTERED) {
    return value;
  }
  return WrongStatus.NOT_MASTERED;
}

class WrongQuestionEntry {
  bankId        ;
  bankName        ;
  question          ;
  lastAnswer          ;
  source        ;
  timestamp        ;
  wrongCount        ;
  rightCount        ;
  reviewRightCount        ;
  streakCorrectCount        ;
  lastWrongAt        ;
  lastWrongJudgeRepaired          = false;
  lastCorrectAt               ;
  status        ;
  lastReviewedAt               ;
  nextReviewAt               ;
  reviewLevel        ;
  constructor(bankId        , bankName        , question          , lastAnswer          ,
    source        , timestamp        ) {
    this.bankId = bankId;
    this.bankName = bankName;
    this.question = question;
    this.lastAnswer = lastAnswer;
    this.source = source;
    this.timestamp = timestamp;
    this.wrongCount = 1;
    this.rightCount = 0;
    this.reviewRightCount = 0;
    this.streakCorrectCount = 0;
    this.lastWrongAt = timestamp;
    this.lastCorrectAt = null;
    this.status = WrongStatus.REVIEWING;
    this.lastReviewedAt = null;
    this.nextReviewAt = null;
    this.reviewLevel = 0;
  }
}

class SlashedQuestionEntry {
  bankId        ;
  questionKey        ;
  slashedAt        ;
  constructor(bankId        , questionKey        , slashedAt        ) {
    this.bankId = bankId;
    this.questionKey = questionKey;
    this.slashedAt = slashedAt;
  }
}

class FavoriteQuestionEntry {
  bankId        ;
  bankName        ;
  question          ;
  favoritedAt        ;
  constructor(bankId        , bankName        , question          , favoritedAt        ) {
    this.bankId = bankId;
    this.bankName = bankName;
    this.question = question;
    this.favoritedAt = favoritedAt;
  }
}

class StudyQuestionResult {
  question          ;
  userAnswer          ;
  userBlankAnswers          ;
  correct         ;
  answerText        ;
  earnedScore               ;
  maxScore               ;
  autoScored         ;
  sourceBankId               ;
  sourceBankName               ;
  constructor(question          , userAnswer          , correct         , answerText        ) {
    this.question = question;
    this.userAnswer = userAnswer;
    this.userBlankAnswers = [];
    this.correct = correct;
    this.answerText = answerText;
    this.earnedScore = null;
    this.maxScore = null;
    this.autoScored = true;
    this.sourceBankId = null;
    this.sourceBankName = null;
  }
}

class StudyRecord {
  id        ;
  bankId               ;
  bankName        ;
  source        ;
  title        ;
  total        ;
  correct        ;
  timestamp        ;
  durationSeconds               ;
  autoSubmitted         ;
  startedAt               ;
  earnedScore               ;
  totalScore               ;
  questionResults                       ;
  scopeType               ;
  scopeName               ;
  constructor(id        , bankName        , source        , title        ,
    total        , correct        , timestamp        ) {
    this.id = id;
    this.bankId = null;
    this.bankName = bankName;
    this.source = source;
    this.title = title;
    this.total = total;
    this.correct = correct;
    this.timestamp = timestamp;
    this.durationSeconds = null;
    this.autoSubmitted = false;
    this.startedAt = null;
    this.earnedScore = null;
    this.totalScore = null;
    this.questionResults = [];
    this.scopeType = null;
    this.scopeName = null;
  }
}

// ---------- JSON helpers（对齐 org.json 的 optXxx 宽松语义） ----------

                                           

function isRecord(v           )          {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function optStr(obj                        , key        , def         = '')         {
  const v            = obj[key];
  if (v === undefined || v === null) {
    return def;
  }
  if (typeof v === 'string') {
    return v;
  }
  return String(v);
}

function optNum(obj                        , key        , def        )         {
  const v            = obj[key];
  if (typeof v === 'number' && isFinite(v)) {
    return v;
  }
  return def;
}

function optBool(obj                        , key        , def         )          {
  const v            = obj[key];
  if (typeof v === 'boolean') {
    return v;
  }
  if (v === 'true') {
    return true;
  }
  if (v === 'false') {
    return false;
  }
  return def;
}

function optNullableNum(obj                        , key        )                {
  const v            = obj[key];
  if (typeof v === 'number' && isFinite(v)) {
    return v;
  }
  return null;
}

function firstNonBlank(values          )         {
  for (const v of values) {
    if (v.length > 0) {
      return v;
    }
  }
  return '';
}

// ---------- Question 序列化/解析 ----------

function questionToJson(q          , registerAsset                                          )                         {
  const json                         = {};
  json['id'] = q.id;
  json['number'] = q.number;
  json['type'] = q.type;
  json['question'] = q.question;
  json['analysis'] = q.analysis;
  json['category'] = q.category;
  if (q.score !== null && isFinite(q.score)) {
    json['score'] = q.score;
  }
  const options                           = [];
  for (const o of q.options) {
    const optionJson                         = { 'key': o.key, 'text': o.text };
    if (o.analysis.length > 0) {
      optionJson['analysis'] = o.analysis;
    }
    options.push(optionJson);
  }
  json['options'] = options;
  json['answer'] = q.answer.slice();
  if (q.blankAnswers.length > 0) {
    json['blankAnswers'] = q.blankAnswers.map((blanks          )         => blanks.slice());
  }
  const images                           = [];
  for (const img of q.images) {
    const exportPath                = registerAsset ? registerAsset(img) : null;
    const imageJson                         = {
      'id': img.id,
      'localPath': exportPath !== null ? exportPath : img.localPath,
      'sourceName': img.sourceName,
      'order': img.order,
      'sizeBytes': img.sizeBytes
    };
    // 对齐 org.json 语义：null 字段整个键省略
    if (img.width !== null) {
      imageJson['width'] = img.width;
    }
    if (img.height !== null) {
      imageJson['height'] = img.height;
    }
    images.push(imageJson);
  }
  json['images'] = images;
  if (q.subject.length > 0) {
    json['subject'] = q.subject;
  }
  if (q.grade.length > 0) {
    json['grade'] = q.grade;
  }
  if (q.difficulty.length > 0) {
    json['difficulty'] = q.difficulty;
  }
  if (q.knowledgePoints.length > 0) {
    json['knowledgePoints'] = q.knowledgePoints.slice();
  }
  if (q.tags.length > 0) {
    json['tags'] = q.tags.slice();
  }
  if (q.source.length > 0) {
    json['source'] = q.source;
  }
  if (q.sourceFileId.length > 0) {
    json['sourceFileId'] = q.sourceFileId;
  }
  json['version'] = q.version;
  if (q.reviewStatus !== 'approved') {
    json['reviewStatus'] = q.reviewStatus;
  }
  if (q.aiConfidence !== null && isFinite(q.aiConfidence)) {
    json['aiConfidence'] = q.aiConfidence;
  }
  if (q.warnings.length > 0) {
    json['warnings'] = q.warnings.slice();
  }
  return json;
}

function parseQuestionType(rawType        )         {
  const value = rawType.trim();
  if (value.length === 0) {
    return QuestionType.SINGLE;
  }
  const norm = value.toLowerCase().replace(/-/g, '_').replace(/ /g, '_');
  switch (norm) {
    case 'single':
    case 'single_choice':
    case 'singlechoice':
    case 'choice':
    case 'radio':
      return QuestionType.SINGLE;
    case 'multiple':
    case 'multiple_choice':
    case 'multiplechoice':
    case 'multi':
    case 'checkbox':
      return QuestionType.MULTIPLE;
    case 'judge':
    case 'judgement':
    case 'judgment':
    case 'true_false':
    case 'truefalse':
    case 'boolean':
      return QuestionType.JUDGE;
    case 'blank':
    case 'fill_blank':
    case 'fillblank':
    case 'fill_in_blank':
      return QuestionType.BLANK;
    case 'short':
    case 'subjective':
    case 'essay':
    case 'qa':
    case 'question_answer':
      return QuestionType.SHORT;
    default: {
      const upper = value.toUpperCase();
      // 对齐 Kotlin：QuestionType.valueOf(upper) 失败回落 SINGLE
      const known           = [QuestionType.SINGLE, QuestionType.MULTIPLE, QuestionType.JUDGE, QuestionType.BLANK, QuestionType.SHORT];
      return known.includes(upper) ? upper : QuestionType.SINGLE;
    }
  }
}

function optionKeyForIndex(index        )         {
  return String.fromCharCode('A'.charCodeAt(0) + index);
}

function parseFlexibleAnswer(json                        )           {
  const arrayKeys = ['answer', 'answers', 'correctAnswer', 'correctAnswers'];
  for (const key of arrayKeys) {
    const v            = json[key];
    if (Array.isArray(v)) {
      const out           = [];
      for (const item of v) {
        const s = (typeof item === 'string' ? item : String(item)).trim();
        if (s.length > 0) {
          out.push(s);
        }
      }
      return out;
    }
  }
  const answerText = firstNonBlank(arrayKeys.map((k        )         => optStr(json, k)));
  if (answerText.trim().length === 0) {
    return [];
  }
  return answerText.split(/[\s,，;；/|]+/).map((s        )         => s.trim()).filter((s        )          => s.length > 0);
}

function parseNestedStringArray(v           )             {
  if (!Array.isArray(v)) {
    return [];
  }
  const out             = [];
  for (const item of v) {
    if (Array.isArray(item)) {
      const inner           = [];
      for (const x of item) {
        inner.push(typeof x === 'string' ? x : String(x));
      }
      out.push(inner);
    } else {
      const value = typeof item === 'string' ? item : String(item);
      out.push(value.trim().length === 0 ? [] : [value]);
    }
  }
  return out;
}

function parseStringArray(v           )           {
  if (!Array.isArray(v)) {
    return [];
  }
  const out           = [];
  for (const item of v) {
    const s = (typeof item === 'string' ? item : String(item)).trim();
    if (s.length > 0) {
      out.push(s);
    }
  }
  return out;
}

function parseQuestion(raw        )           {
  const json = raw                          ;
  // options：数组(对象/字符串)或对象映射，三种形态都兼容
  const options           = [];
  const rawOptions            = json['options'];
  if (Array.isArray(rawOptions)) {
    for (let k = 0; k < rawOptions.length; k++) {
      const item = rawOptions[k];
      if (isRecord(item)) {
        const oj = item                          ;
        const key = optStr(oj, 'key');
        const text = firstNonBlank([optStr(oj, 'text'), optStr(oj, 'value'), optStr(oj, 'content'), optStr(oj, 'label')]);
        options.push(new Option(key.length > 0 ? key : optionKeyForIndex(k), text, optStr(oj, 'analysis')));
      } else {
        const text = (typeof item === 'string' ? item : String(item)).trim();
        if (text.length > 0) {
          options.push(new Option(optionKeyForIndex(k), text));
        }
      }
    }
  } else if (isRecord(rawOptions)) {
    const om = rawOptions                          ;
    for (const key of Object.keys(om)) {
      const value            = om[key];
      let text = '';
      if (isRecord(value)) {
        const vj = value                          ;
        text = firstNonBlank([optStr(vj, 'text'), optStr(vj, 'value'), optStr(vj, 'content'), optStr(vj, 'label')]);
      } else if (value !== null && value !== undefined) {
        text = String(value);
      }
      text = text.trim();
      if (key.length > 0 && text.length > 0) {
        options.push(new Option(key, text));
      }
    }
  }

  // images：多字段路径兼容
  const images                  = [];
  const rawImages            = json['images'];
  if (Array.isArray(rawImages)) {
    for (let k = 0; k < rawImages.length; k++) {
      const item = rawImages[k];
      if (!isRecord(item)) {
        continue;
      }
      const ij = item                          ;
      const path = firstNonBlank([optStr(ij, 'localPath'), optStr(ij, 'dataUrl'), optStr(ij, 'dataUri'), optStr(ij, 'src'), optStr(ij, 'url')]);
      if (path.length === 0) {
        continue;
      }
      images.push(new QuestionImage(
        optStr(ij, 'id'), path,
        firstNonBlank([optStr(ij, 'sourceName'), optStr(ij, 'name'), optStr(ij, 'alt')]),
        optNum(ij, 'order', k + 1),
        optNullableNum(ij, 'width'),
        optNullableNum(ij, 'height'),
        optNum(ij, 'sizeBytes', 0)
      ));
    }
  }

  const q = new Question(optStr(json, 'id'), QuestionType.SINGLE, optStr(json, 'question'));
  q.number = optStr(json, 'number');
  q.type = parseQuestionType(optStr(json, 'type'));
  q.options = options;
  q.answer = parseFlexibleAnswer(json);
  q.blankAnswers = parseNestedStringArray(json['blankAnswers']);
  q.analysis = optStr(json, 'analysis');
  q.category = firstNonBlank([optStr(json, 'category'), optStr(json, 'group'), optStr(json, 'volume')]);
  q.images = images;
  q.score = optNullableNum(json, 'score');
  q.subject = optStr(json, 'subject');
  q.grade = optStr(json, 'grade');
  q.difficulty = optStr(json, 'difficulty');
  q.knowledgePoints = parseStringArray(json['knowledgePoints']);
  q.tags = parseStringArray(json['tags']);
  q.source = optStr(json, 'source');
  q.sourceFileId = optStr(json, 'sourceFileId');
  q.version = optNum(json, 'version', 1);
  q.reviewStatus = optStr(json, 'reviewStatus', 'approved');
  q.aiConfidence = optNullableNum(json, 'aiConfidence');
  q.warnings = parseStringArray(json['warnings']);
  return q;
}

// ---------- Bank / 各记录序列化/解析 ----------

function normalizeBankGroupName(rawName               )         {
  const trimmed = rawName === null ? '' : rawName.trim();
  return trimmed.length > 0 ? trimmed : DEFAULT_BANK_GROUP_NAME;
}

/** 组内撞名时追加 " 2/3/..."（对齐 Android uniqueBankNameInGroup/uniqueBankNameForRename；excludeBankId 供改名排除自身） */
function uniqueBankNameAmong(banks            , rawName        , groupName        ,
  excludeBankId               , fallbackName        )         {
  const cleanGroupName = normalizeBankGroupName(groupName);
  const baseName = rawName.trim().length > 0 ? rawName.trim() : fallbackName;
  const existingNames = new Set        ();
  for (const bank of banks) {
    if (excludeBankId !== null && bank.id === excludeBankId) {
      continue;
    }
    if (normalizeBankGroupName(bank.groupName) === cleanGroupName) {
      existingNames.add(bank.name);
    }
  }
  if (!existingNames.has(baseName)) {
    return baseName;
  }
  let index = 2;
  let candidate = `${baseName} ${index}`;
  while (existingNames.has(candidate)) {
    index += 1;
    candidate = `${baseName} ${index}`;
  }
  return candidate;
}

function bankToJson(bank          , registerAsset                                          )                         {
  const questions           = [];
  for (const q of bank.questions) {
    questions.push(questionToJson(q, registerAsset));
  }
  return {
    'id': bank.id,
    'name': bank.name,
    'groupName': normalizeBankGroupName(bank.groupName),
    'questions': questions
  }                          ;
}

function parseBank(raw        )           {
  const json = raw                          ;
  const bank = new QuizBank(optStr(json, 'id'), optStr(json, 'name'), normalizeBankGroupName(optStr(json, 'groupName', DEFAULT_BANK_GROUP_NAME)));
  const rawQuestions            = json['questions'];
  if (Array.isArray(rawQuestions)) {
    for (const item of rawQuestions) {
      if (isRecord(item)) {
        bank.questions.push(parseQuestion(item));
      }
    }
  }
  return bank;
}

function wrongEntryToJson(e                    , registerAsset                                          )                         {
  const json                         = {
    'bankId': e.bankId,
    'bankName': e.bankName,
    'source': e.source,
    'timestamp': e.timestamp,
    'lastAnswer': e.lastAnswer.slice(),
    'wrongCount': e.wrongCount,
    'rightCount': e.rightCount,
    'reviewRightCount': e.reviewRightCount,
    'streakCorrectCount': e.streakCorrectCount,
    'lastWrongAt': e.lastWrongAt,
    'reviewLevel': e.reviewLevel,
    'status': e.status,
    'question': questionToJson(e.question, registerAsset)
  };
  if (e.lastCorrectAt !== null) {
    json['lastCorrectAt'] = e.lastCorrectAt;
  }
  if (e.lastWrongJudgeRepaired) {
    json['lastWrongJudgeRepaired'] = true;
  }
  if (e.lastReviewedAt !== null) {
    json['lastReviewedAt'] = e.lastReviewedAt;
  }
  if (e.nextReviewAt !== null) {
    json['nextReviewAt'] = e.nextReviewAt;
  }
  return json;
}

function parseWrongEntry(raw        )                            {
  const json = raw                          ;
  const rawQuestion            = json['question'];
  if (!isRecord(rawQuestion)) {
    return null;
  }
  const normalizedStatus = normalizeWrongStatus(optStr(json, 'status', WrongStatus.NOT_MASTERED));
  const fallbackCount = normalizedStatus === WrongStatus.MASTERED ? 2 : 0;
  const lastAnswer = parseOrderedStrings(json['lastAnswer']);
  const timestamp = optNum(json, 'timestamp', 0);
  const entry = new WrongQuestionEntry(optStr(json, 'bankId'), optStr(json, 'bankName'), parseQuestion(rawQuestion), lastAnswer, optStr(json, 'source'), timestamp);
  entry.wrongCount = optNum(json, 'wrongCount', 1);
  entry.rightCount = optNum(json, 'rightCount', 0);
  entry.reviewRightCount = optNum(json, 'reviewRightCount', fallbackCount);
  entry.streakCorrectCount = optNum(json, 'streakCorrectCount', fallbackCount);
  entry.lastWrongAt = optNum(json, 'lastWrongAt', timestamp);
  entry.lastWrongJudgeRepaired = optBool(json, 'lastWrongJudgeRepaired', false);
  entry.lastCorrectAt = optNullableNum(json, 'lastCorrectAt');
  entry.status = normalizedStatus;
  entry.lastReviewedAt = optNullableNum(json, 'lastReviewedAt');
  entry.nextReviewAt = optNullableNum(json, 'nextReviewAt');
  entry.reviewLevel = optNum(json, 'reviewLevel', normalizedStatus === WrongStatus.MASTERED ? 2 : 0);
  return entry;
}

function parseOrderedStrings(v           )           {
  if (!Array.isArray(v)) {
    return [];
  }
  const out           = [];
  for (const item of v) {
    out.push(typeof item === 'string' ? item : String(item));
  }
  return out;
}

function slashedEntryToJson(e                      )                         {
  return { 'bankId': e.bankId, 'questionKey': e.questionKey, 'slashedAt': e.slashedAt }                          ;
}

function parseSlashedEntry(raw        )                       {
  const json = raw                          ;
  return new SlashedQuestionEntry(optStr(json, 'bankId'), optStr(json, 'questionKey'), optNum(json, 'slashedAt', 0));
}

function favoriteEntryToJson(e                       , registerAsset                                          )                         {
  return {
    'bankId': e.bankId,
    'bankName': e.bankName,
    'favoritedAt': e.favoritedAt,
    'question': questionToJson(e.question, registerAsset)
  }                          ;
}

function parseFavoriteEntry(raw        )                               {
  const json = raw                          ;
  const rawQuestion            = json['question'];
  if (!isRecord(rawQuestion)) {
    return null;
  }
  return new FavoriteQuestionEntry(optStr(json, 'bankId'), optStr(json, 'bankName'), parseQuestion(rawQuestion), optNum(json, 'favoritedAt', 0));
}

function studyRecordToJson(r             , registerAsset                                          )                         {
  const results           = [];
  for (const res of r.questionResults) {
    const item                         = {
      'question': questionToJson(res.question, registerAsset),
      'userAnswer': res.userAnswer.slice(),
      'correct': res.correct,
      'answerText': res.answerText,
      'autoScored': res.autoScored
    };
    if (res.userBlankAnswers.length > 0 || hasStructuredBlankAnswers(res.question)) {
      item['userBlankAnswers'] = res.userBlankAnswers.slice();
    }
    if (res.earnedScore !== null) {
      item['earnedScore'] = res.earnedScore;
    }
    if (res.maxScore !== null) {
      item['maxScore'] = res.maxScore;
    }
    if (res.sourceBankId !== null && res.sourceBankId.length > 0) {
      item['sourceBankId'] = res.sourceBankId;
    }
    if (res.sourceBankName !== null && res.sourceBankName.length > 0) {
      item['sourceBankName'] = res.sourceBankName;
    }
    results.push(item);
  }
  const json                         = {
    'id': r.id,
    'bankName': r.bankName,
    'source': r.source,
    'title': r.title,
    'total': r.total,
    'correct': r.correct,
    'timestamp': r.timestamp,
    'autoSubmitted': r.autoSubmitted,
    'questionResults': results
  };
  if (r.bankId !== null && r.bankId.length > 0) {
    json['bankId'] = r.bankId;
  }
  if (r.durationSeconds !== null) {
    json['durationSeconds'] = r.durationSeconds;
  }
  if (r.startedAt !== null) {
    json['startedAt'] = r.startedAt;
  }
  if (r.earnedScore !== null) {
    json['earnedScore'] = r.earnedScore;
  }
  if (r.totalScore !== null) {
    json['totalScore'] = r.totalScore;
  }
  if (r.scopeType !== null && r.scopeType.length > 0) {
    json['scopeType'] = r.scopeType;
  }
  if (r.scopeName !== null && r.scopeName.length > 0) {
    json['scopeName'] = r.scopeName;
  }
  return json;
}

function parseStudyRecord(raw        )                     {
  const json = raw                          ;
  const r = new StudyRecord(optStr(json, 'id'), optStr(json, 'bankName'), optStr(json, 'source'), optStr(json, 'title'),
    optNum(json, 'total', 0), optNum(json, 'correct', 0), optNum(json, 'timestamp', 0));
  const bankId = optStr(json, 'bankId');
  r.bankId = bankId.length > 0 ? bankId : null;
  r.durationSeconds = optNullableNum(json, 'durationSeconds');
  r.autoSubmitted = optBool(json, 'autoSubmitted', false);
  const startedAt = optNullableNum(json, 'startedAt');
  r.startedAt = startedAt !== null ? startedAt : r.timestamp - (r.durationSeconds !== null ? r.durationSeconds : 0) * 1000;
  r.earnedScore = optNullableNum(json, 'earnedScore');
  r.totalScore = optNullableNum(json, 'totalScore');
  const scopeType = optStr(json, 'scopeType');
  r.scopeType = scopeType.length > 0 ? scopeType : null;
  const scopeName = optStr(json, 'scopeName');
  r.scopeName = scopeName.length > 0 ? scopeName : null;
  const rawResults            = json['questionResults'];
  if (Array.isArray(rawResults)) {
    for (const item of rawResults) {
      if (!isRecord(item)) {
        continue;
      }
      const rj = item                          ;
      const rawQuestion            = rj['question'];
      if (!isRecord(rawQuestion)) {
        continue;
      }
      const res = new StudyQuestionResult(parseQuestion(rawQuestion), parseOrderedStrings(rj['userAnswer']), optBool(rj, 'correct', false), optStr(rj, 'answerText'));
      const userBlankAnswers = parseOrderedStrings(rj['userBlankAnswers']);
      res.userBlankAnswers = userBlankAnswers.length > 0 ? userBlankAnswers :
        (hasStructuredBlankAnswers(res.question) ? res.userAnswer.slice() : []);
      res.earnedScore = optNullableNum(rj, 'earnedScore');
      res.maxScore = optNullableNum(rj, 'maxScore');
      res.autoScored = optBool(rj, 'autoScored', true);
      const sourceBankId = optStr(rj, 'sourceBankId');
      res.sourceBankId = sourceBankId.length > 0 ? sourceBankId : null;
      const sourceBankName = optStr(rj, 'sourceBankName');
      res.sourceBankName = sourceBankName.length > 0 ? sourceBankName : null;
      r.questionResults.push(res);
    }
  }
  return r;
}

// ponytail: 与 Android MultiBlankSupport.hasStructuredAnswers 同义；M2 移植完整实现后替换
function hasStructuredBlankAnswers(q          )          {
  return q.blankAnswers.length > 0;
}

/**
 * 解析 web 端题库 JSON（{meta,questions:[...]}，答案在 answerKeys 字段）。
 * 内置 C1 题库与 web_backup 互通复用；纯函数，Node 可测。
 */
function parseWebQuestionBank(raw        )                  {
  const json = raw                          ;
  const rawQuestions            = json['questions'];
  if (!Array.isArray(rawQuestions) || rawQuestions.length === 0) {
    return null;
  }
  const meta            = json['meta'];
  const title = isRecord(meta) ? optStr(meta                          , 'title') : '';
  const bank = new QuizBank('', title.length > 0 ? title : 'Web 题库', DEFAULT_BANK_GROUP_NAME);
  for (const item of rawQuestions) {
    if (!isRecord(item)) {
      continue;
    }
    const question = parseQuestion(item);
    const rawAnswerKeys            = (item                          )['answerKeys'];
    if (question.answer.length === 0 && Array.isArray(rawAnswerKeys)) {
      const keys           = [];
      for (const key of rawAnswerKeys) {
        const s = typeof key === 'string' ? key : String(key);
        if (s.trim().length > 0) {
          keys.push(s.trim().toUpperCase());
        }
      }
      question.answer = keys;
    }
    bank.questions.push(question);
  }
  return bank.questions.length > 0 ? bank : null;
}

exports.normalizeWrongStatus = normalizeWrongStatus;
exports.questionToJson = questionToJson;
exports.parseQuestionType = parseQuestionType;
exports.parseQuestion = parseQuestion;
exports.normalizeBankGroupName = normalizeBankGroupName;
exports.uniqueBankNameAmong = uniqueBankNameAmong;
exports.bankToJson = bankToJson;
exports.parseBank = parseBank;
exports.wrongEntryToJson = wrongEntryToJson;
exports.parseWrongEntry = parseWrongEntry;
exports.slashedEntryToJson = slashedEntryToJson;
exports.parseSlashedEntry = parseSlashedEntry;
exports.favoriteEntryToJson = favoriteEntryToJson;
exports.parseFavoriteEntry = parseFavoriteEntry;
exports.studyRecordToJson = studyRecordToJson;
exports.parseStudyRecord = parseStudyRecord;
exports.hasStructuredBlankAnswers = hasStructuredBlankAnswers;
exports.parseWebQuestionBank = parseWebQuestionBank;
exports.QuestionType = QuestionType;
exports.WrongStatus = WrongStatus;
exports.Option = Option;
exports.QuestionImage = QuestionImage;
exports.Question = Question;
exports.QuizBank = QuizBank;
exports.WrongQuestionEntry = WrongQuestionEntry;
exports.SlashedQuestionEntry = SlashedQuestionEntry;
exports.FavoriteQuestionEntry = FavoriteQuestionEntry;
exports.StudyQuestionResult = StudyQuestionResult;
exports.StudyRecord = StudyRecord;
exports.DEFAULT_BANK_GROUP_NAME = DEFAULT_BANK_GROUP_NAME;
  };
  __factories["importer/SharedQuestionFile"] = function(__req, exports) {
const SHARED_QUESTION_SUFFIXES                         = {
  'org.openxmlformats.wordprocessingml.document': '.docx',
  'org.openxmlformats.spreadsheetml.sheet': '.xlsx',
  'general.plain-text': '.txt'
};

function sharedQuestionFileName(fileName        , title        , utd        )         {
  const suffix = /\.[^.]+$/.exec(fileName)?.[0] ?? '';
  if (suffix.length > 0) {
    return Object.values(SHARED_QUESTION_SUFFIXES).includes(suffix.toLowerCase()) ? fileName : '';
  }
  const titleSuffix = /\.[^.]+$/.exec(title)?.[0]?.toLowerCase() ?? '';
  if (Object.values(SHARED_QUESTION_SUFFIXES).includes(titleSuffix)) {
    return title;
  }
  const typeSuffix = Object.keys(SHARED_QUESTION_SUFFIXES).includes(utd) ? SHARED_QUESTION_SUFFIXES[utd] : '';
  return typeSuffix.length > 0 ? `题目文件${typeSuffix}` : '';
}

exports.sharedQuestionFileName = sharedQuestionFileName;
  };
  __factories["importer/assets/QuestionImageBinder"] = function(__req, exports) {
/**
 * 图片-题目绑定 — 1:1 移植自 Android QuestionImageBinder.kt。
 * 解析后文本中的图片标记被移除，对应图片文件挂到 Question.images。
 */
const { Question, QuestionImage, Option } = __req("../../domain/Models");
const { ImportResult, ImportWarning, WarningLevel, ImportDiagnostics } = __req("../model/ImportModels");
const { markerId, markerIdsIn, removeAllMarkers } = __req("./QuestionImageMarker");
const { cloneQuestion } = __req("../model/MultiBlankSupport");

const MATERIAL_RANGE_REGEX = /回答\s*(\d+)\s*[~～\-—至到]\s*(\d+)\s*题/;

class ExtractedImportImage {
  marker        ;
  image               ;
  constructor(marker        , image               ) {
    this.marker = marker;
    this.image = image;
  }
}

function toIntOrNull(raw        )                {
  if (!/^\d+$/.test(raw)) return null;
  return parseInt(raw, 10);
}

function attachImages(
  result              ,
  images                        
)               {
  if (images.length === 0) return result;
  const markerToImage = new Map                       ();
  for (const item of images) {
    const key = markerId(item.marker) ?? item.marker;
    if (!markerToImage.has(key)) {
      markerToImage.set(key, item.image);
    }
  }
  const usedMarkers = new Set        ();
  const attached             = [];
  for (const question of result.questions) {
    const markers = markersInQuestion(question);
    for (const marker of markers) usedMarkers.add(marker);
    const questionImages                  = [];
    for (const marker of markers) {
      const img = markerToImage.get(marker);
      if (img !== undefined) questionImages.push(img);
    }
    const cleaned = cleanQuestionMarkers(question);
    if (questionImages.length === 0) {
      attached.push(cleaned);
    } else {
      const copy = cloneQuestion(cleaned);
      copy.images = mergeImages(cleaned.images, questionImages);
      attached.push(copy);
    }
  }

  applyMaterialImageSharing(attached);

  let boundCount = 0;
  for (const q of attached) boundCount += q.images.length;
  const allPaths           = [];
  for (const q of attached) {
    for (const img of q.images) allPaths.push(img.localPath);
  }
  const uniqueBound = new Set(allPaths).size;
  let unboundCount = 0;
  for (const item of images) {
    if (!usedMarkers.has(markerId(item.marker) ?? item.marker)) unboundCount += 1;
  }
  const imageWarnings                  = [
    new ImportWarning(
      unboundCount > 0 ? WarningLevel.WARNING : WarningLevel.NORMAL,
      null,
      `检测到 ${images.length} 张图片，已绑定 ${uniqueBound} 张。建议在沉浸核对中筛选图片题检查。`
    )
  ];
  if (unboundCount > 0) {
    imageWarnings.push(new ImportWarning(
      WarningLevel.WARNING,
      null,
      `有 ${unboundCount} 张图片未能明确绑定到题目，可能来自封面、说明页、答案解析区或复杂图表。`
    ));
  }

  const diagnostics = new ImportDiagnostics();
  diagnostics.normalizedLength = result.diagnostics.normalizedLength;
  diagnostics.blockCount = result.diagnostics.blockCount;
  diagnostics.answeredCount = result.diagnostics.answeredCount;
  diagnostics.candidateCount = result.diagnostics.candidateCount;
  diagnostics.notes = result.diagnostics.notes.concat(
    [`图片导入：检测 ${images.length} 张，题目引用 ${boundCount} 次，唯一绑定 ${uniqueBound} 张。`]
  );
  return new ImportResult(attached, result.strategyName, result.warnings.concat(imageWarnings), diagnostics, result.bankName);
}

function markersInQuestion(question          )           {
  const out           = [];
  const addAll = (text        )       => {
    for (const id of markerIdsIn(text)) {
      if (!out.includes(id)) out.push(id);
    }
  };
  addAll(question.question);
  for (const option of question.options) {
    addAll(option.text);
    addAll(option.analysis);
  }
  addAll(question.analysis);
  return out;
}

function cleanQuestionMarkers(question          )           {
  const copy = cloneQuestion(question);
  copy.question = cleanText(question.question);
  copy.options = question.options.map((o        )         => new Option(o.key, cleanText(o.text), cleanText(o.analysis)));
  copy.analysis = cleanText(question.analysis);
  return copy;
}

function cleanText(text        )         {
  return removeAllMarkers(text)
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function mergeImages(existing                 , incoming                 )                  {
  const seen = new Set        ();
  const out                  = [];
  for (const img of existing.concat(incoming)) {
    if (!seen.has(img.localPath)) {
      seen.add(img.localPath);
      out.push(img);
    }
  }
  return out;
}

function applyMaterialImageSharing(questions            )       {
  for (let index = 0; index < questions.length; index++) {
    const question = questions[index];
    if (question.images.length === 0) continue;
    const match = MATERIAL_RANGE_REGEX.exec(question.question);
    if (match === null) continue;
    const start = toIntOrNull(match[1] ?? '');
    const end = toIntOrNull(match[2] ?? '');
    if (start === null || end === null) continue;
    if (end < start || end - start > 20) continue;
    const count = end - start + 1;
    for (let offset = 1; offset < count; offset++) {
      const targetIndex = index + offset;
      if (targetIndex >= questions.length) break;
      const target = questions[targetIndex];
      const copy = cloneQuestion(target);
      copy.images = mergeImages(target.images, question.images);
      questions[targetIndex] = copy;
    }
  }
}

exports.attachImages = attachImages;
exports.ExtractedImportImage = ExtractedImportImage;
  };
  __factories["importer/assets/QuestionImageMarker"] = function(__req, exports) {
/**
 * DOCX 图片占位标记 — 1:1 移植自 Android QuestionImageMarker.kt。
 * 正则从 Kotlin 原始字符串逐字拷贝；'g' 副本仅用于 replace/findAll。
 */

const MARKER_REGEX_SOURCE =
  '(?:\\[\\s*){0,2}MISAKA_IMAGE\\s*:\\s*(img_\\d{4})(?:\\s*]){0,2}|(?:[【\\[]\\s*){1,2}MISAKA_IMAGE\\s*:\\s*(img_\\d{4})(?:\\s*[】\\]]){1,2}';
const MARKER_REGEX = new RegExp(MARKER_REGEX_SOURCE, 'i');
const MARKER_REGEX_GLOBAL = new RegExp(MARKER_REGEX_SOURCE, 'gi');

function canonicalMarker(id        )         {
  return `[[MISAKA_IMAGE:${id.trim()}]]`;
}

function markerId(raw        )                {
  const match = MARKER_REGEX.exec(raw);
  if (match === null) return null;
  const groups = [match[1], match[2]];
  for (const group of groups) {
    if (group !== undefined && group.trim().length > 0) {
      return group.trim();
    }
  }
  return null;
}

function canonicalizeMarkers(text        )         {
  if (!containsMarker(text)) return text;
  return text.replace(MARKER_REGEX_GLOBAL, (matched        )         => {
    const id = markerId(matched);
    return id === null ? '' : canonicalMarker(id);
  });
}

function containsMarker(text        )          {
  return MARKER_REGEX.test(text);
}

// 返回标记的 [start, end] 闭区间列表（对应 Kotlin IntRange）
function markerRangesIn(text        )             {
  if (text.trim().length === 0) return [];
  const ranges             = [];
  MARKER_REGEX_GLOBAL.lastIndex = 0;
  let m                        ;
  while ((m = MARKER_REGEX_GLOBAL.exec(text)) !== null) {
    ranges.push([m.index, m.index + m[0].length - 1]);
  }
  return ranges;
}

function markerIdsIn(text        )           {
  if (text.trim().length === 0) return [];
  const ids           = [];
  MARKER_REGEX_GLOBAL.lastIndex = 0;
  let m                        ;
  while ((m = MARKER_REGEX_GLOBAL.exec(text)) !== null) {
    const id = markerId(m[0]);
    if (id !== null && !ids.includes(id)) {
      ids.push(id);
    }
  }
  return ids;
}

function removeAllMarkers(text        )         {
  if (!containsMarker(text)) return text.trim();
  return text.replace(MARKER_REGEX_GLOBAL, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

exports.canonicalMarker = canonicalMarker;
exports.markerId = markerId;
exports.canonicalizeMarkers = canonicalizeMarkers;
exports.containsMarker = containsMarker;
exports.markerRangesIn = markerRangesIn;
exports.markerIdsIn = markerIdsIn;
exports.removeAllMarkers = removeAllMarkers;
  };
  __factories["importer/model/ImportModels"] = function(__req, exports) {
/**
 * 导入结果模型 — 1:1 移植自 Android ImportModels.kt 的非 Question 部分
 * （Question/Option/QuestionImage/QuestionType 直接复用 domain/Models）。
 */
const { Question } = __req("../../domain/Models");

class WarningLevel {
  static          NORMAL         = 'NORMAL';
  static          WARNING         = 'WARNING';
  static          ERROR         = 'ERROR';
}

class ImportWarning {
  level        ;
  questionNumber               ;
  message        ;
  constructor(level        , questionNumber               , message        ) {
    this.level = level;
    this.questionNumber = questionNumber;
    this.message = message;
  }
}

class ImportDiagnostics {
  normalizedLength        ;
  blockCount        ;
  answeredCount        ;
  candidateCount        ;
  notes          ;
  constructor() {
    this.normalizedLength = 0;
    this.blockCount = 0;
    this.answeredCount = 0;
    this.candidateCount = 0;
    this.notes = [];
  }
}

class ImportResult {
  questions            ;
  strategyName        ;
  warnings                 ;
  diagnostics                   ;
  bankName        ;
  constructor(questions            , strategyName        , warnings                 , diagnostics                   ,
    bankName         = '') {
    this.questions = questions;
    this.strategyName = strategyName;
    this.warnings = warnings;
    this.diagnostics = diagnostics;
    this.bankName = bankName;
  }
}

exports.WarningLevel = WarningLevel;
exports.ImportWarning = ImportWarning;
exports.ImportDiagnostics = ImportDiagnostics;
exports.ImportResult = ImportResult;
  };
  __factories["importer/model/JudgeAnswer"] = function(__req, exports) {
const { Option } = __req("../../domain/Models");

function judgeAnswerPolarity(raw        )                 {
  const answer = raw.normalize('NFKC').trim().toUpperCase();
  if (/^(正确|对|是|√|TRUE|T)$/.test(answer)) {
    return true;
  }
  if (/^(错误|错|否|×|X|FALSE|F)$/.test(answer)) {
    return false;
  }
  return null;
}

function judgeOptions(options          )           {
  return options.length > 0 ? options : [new Option('A', '正确'), new Option('B', '错误')];
}

function resolveJudgeOption(answers          , options          )                {
  if (answers.length !== 1) {
    return null;
  }
  const answer = answers[0].normalize('NFKC').trim().toUpperCase();
  if (answer.length === 0) {
    return null;
  }
  const choices = judgeOptions(options);
  const keyMatches = choices.filter((option        )          =>
    option.key.normalize('NFKC').trim().toUpperCase() === answer);
  if (keyMatches.length > 0) {
    return keyMatches.length === 1 ? keyMatches[0] : null;
  }
  const meaning = judgeAnswerPolarity(answer);
  if (meaning === null) {
    return null;
  }
  const matches = choices.filter((option        )          => judgeAnswerPolarity(option.text) === meaning);
  return matches.length === 1 && matches[0].key.trim().length > 0 ? matches[0] : null;
}

function formatJudgeAnswer(answers          , options          )         {
  const option = resolveJudgeOption(answers, options);
  if (option === null) {
    return '';
  }
  return `${option.key} ${option.text}`.trim();
}

exports.judgeAnswerPolarity = judgeAnswerPolarity;
exports.judgeOptions = judgeOptions;
exports.resolveJudgeOption = resolveJudgeOption;
exports.formatJudgeAnswer = formatJudgeAnswer;
  };
  __factories["importer/model/MultiBlankSupport"] = function(__req, exports) {
/**
 * 多空填空支持 — 1:1 移植自 Android MultiBlankSupport.kt。
 * 复用 domain Question（字段与 importer.model.Question 一致）。
 */
const { Question, QuestionType, Option } = __req("../../domain/Models");

const ROUND_BLANK_REGEX = /(?<![A-Za-z0-9_])(?:\(\s*\)|（\s*）)/g;
const UNDERLINE_BLANK_REGEX = /_{3,}/g;
const URL_OR_WWW_REGEX = /https?:\/\/|www\./i;
const DATE_SLASH_REGEX = /\b\d{1,4}\/\d{1,2}(?:\/\d{1,4})?\b/;
const WORD_SLASH_REGEX = /\b[A-Za-z]{1,8}\s*\/\s*[A-Za-z]{1,8}\b/;

function distinctStrings(values          )           {
  const seen = new Set        ();
  const out           = [];
  for (const v of values) {
    if (!seen.has(v)) {
      seen.add(v);
      out.push(v);
    }
  }
  return out;
}

function cloneQuestion(q          )           {
  const copy = new Question(q.id, q.type, q.question);
  copy.number = q.number;
  copy.options = q.options.map((o        )         => new Option(o.key, o.text, o.analysis));
  copy.answer = q.answer.slice();
  copy.blankAnswers = q.blankAnswers.map((g          )           => g.slice());
  copy.analysis = q.analysis;
  copy.category = q.category;
  copy.images = q.images.slice();
  copy.score = q.score;
  copy.subject = q.subject;
  copy.grade = q.grade;
  copy.difficulty = q.difficulty;
  copy.knowledgePoints = q.knowledgePoints.slice();
  copy.tags = q.tags.slice();
  copy.source = q.source;
  copy.sourceFileId = q.sourceFileId;
  copy.version = q.version;
  copy.reviewStatus = q.reviewStatus;
  copy.aiConfidence = q.aiConfidence;
  copy.warnings = q.warnings.slice();
  return copy;
}

function hasStructuredAnswers(question          )          {
  return question.type === QuestionType.BLANK && question.blankAnswers.length > 0;
}

function countExplicitBlanks(text        )         {
  if (text.trim().length === 0) return 0;
  let count = 0;
  ROUND_BLANK_REGEX.lastIndex = 0;
  while (ROUND_BLANK_REGEX.exec(text) !== null) count += 1;
  UNDERLINE_BLANK_REGEX.lastIndex = 0;
  while (UNDERLINE_BLANK_REGEX.exec(text) !== null) count += 1;
  return count;
}

function normalizeGroups(groups            , preserveEmptyGroups          = true)             {
  const out             = [];
  for (const group of groups) {
    const cleaned = distinctStrings(
      group.map((v        )         => v.trim()).filter((v        )          => v.length > 0)
    ).slice(0, 3);
    if (cleaned.length > 0 || preserveEmptyGroups) {
      out.push(cleaned);
    }
  }
  return out;
}

function compatibilityAnswer(groups            )           {
  if (groups.length === 0) return [];
  const primaryAnswers = groups.map((group          )         => {
    const first = group.find((v        )          => v.trim().length > 0);
    return first !== undefined ? first.trim() : '';
  });
  if (primaryAnswers.every((v        )          => v.length === 0)) return [];
  return [primaryAnswers.join('；')];
}

function withBlankAnswers(question          , groups            )           {
  const preservedGroups = groups.map((group          )           => group.slice(0, 3));
  const cleanWarnings = clearMultiBlankWarnings(question.warnings);
  const result = cloneQuestion(question);
  result.blankAnswers = preservedGroups;
  result.answer = compatibilityAnswer(preservedGroups);
  result.warnings = warningsForGroups(cleanWarnings, preservedGroups);
  return result;
}

function clearMultiBlankWarnings(warnings          )           {
  return warnings.filter((message        )          => {
    const multiBlankRelated = message.includes('个题空') &&
      (message.includes('未识别逐空答案') || message.includes('答案数量无法对应') || message.includes('当前配置了'));
    return !(multiBlankRelated || message.includes('多空填空题存在未配置答案'));
  });
}

function sanitizeQuestion(question          )           {
  if (question.type !== QuestionType.BLANK) {
    const cleanWarnings = clearMultiBlankWarnings(question.warnings);
    if (question.blankAnswers.length === 0 && arraysEqual(cleanWarnings, question.warnings)) {
      return question;
    }
    const result = cloneQuestion(question);
    result.blankAnswers = [];
    result.warnings = cleanWarnings;
    return result;
  }
  if (question.blankAnswers.length === 0) return question;
  const cleaned = normalizeGroups(question.blankAnswers, true);
  const result = cloneQuestion(question);
  result.blankAnswers = cleaned;
  result.answer = compatibilityAnswer(cleaned);
  result.warnings = warningsForGroups(clearMultiBlankWarnings(question.warnings), cleaned);
  return result;
}

function warningsForGroups(baseWarnings          , groups            )           {
  if (groups.length === 0 || groups.every((group          )          => group.some((v        )          => v.trim().length > 0))) {
    return baseWarnings;
  }
  return distinctStrings(baseWarnings.concat(['多空填空题存在未配置答案的题空']));
}

function expectedAnswerText(groups            )         {
  if (groups.length === 0) return '未识别答案';
  return groups
    .map((answers          , index        )         => {
      const text = answers.filter((v        )          => v.trim().length > 0).join(' / ');
      return `第${index + 1}空：${text.length > 0 ? text : '未配置'}`;
    })
    .join('\n');
}

function userAnswerText(answers          )         {
  if (answers.length === 0) return '未作答';
  return answers
    .map((answer        , index        )         => `第${index + 1}空：${answer.length > 0 ? answer : '未作答'}`)
    .join('\n');
}

function padUserAnswers(answers          , count        )           {
  if (count <= 0) return [];
  const out           = [];
  for (let index = 0; index < count; index++) {
    out.push(index < answers.length ? answers[index].trim() : '');
  }
  return out;
}

function isUserAnswerComplete(question          , answers          )          {
  if (hasStructuredAnswers(question)) {
    return padUserAnswers(answers, question.blankAnswers.length)
      .every((v        )          => v.length > 0);
  }
  return answers.some((v        )          => v.length > 0);
}

function initialGroups(questionText        , legacyAnswer          )             {
  const count = countExplicitBlanks(questionText);
  if (count <= 1) return [];
  const raw = legacyAnswer.join('；').trim();
  const parts = splitReliableParts(raw, count);
  if (parts !== null) {
    return parts.map((p        )           => [p]);
  }
  const groups             = [];
  for (let i = 0; i < count; i++) groups.push([]);
  return groups;
}

function splitReliableParts(raw        , expectedCount        )                  {
  if (expectedCount <= 1 || raw.trim().length === 0) return null;
  const trimmed = raw.trim();
  const lineParts = trimmed.split('\n').map((l        )         => l.trim())
    .filter((l        )          => l.length > 0);
  if (lineParts.length === expectedCount) return lineParts;

  const separatorCandidates = [/[；;]/, /[|｜]/];
  for (const regex of separatorCandidates) {
    const parts = trimmed.split(regex).map((p        )         => p.trim())
      .filter((p        )          => p.length > 0);
    if (parts.length === expectedCount) return parts;
  }

  if (isSafeSlashSeparated(trimmed)) {
    const parts = trimmed.split(/[\/／]/).map((p        )         => p.trim())
      .filter((p        )          => p.length > 0);
    if (parts.length === expectedCount) return parts;
  }
  return null;
}

function isSafeSlashSeparated(value        )          {
  if (!value.includes('/') && !value.includes('／')) return false;
  if (URL_OR_WWW_REGEX.test(value)) return false;
  if (DATE_SLASH_REGEX.test(value)) return false;
  if (WORD_SLASH_REGEX.test(value)) return false;
  return true;
}

function arraysEqual(a          , b          )          {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

exports.cloneQuestion = cloneQuestion;
exports.hasStructuredAnswers = hasStructuredAnswers;
exports.countExplicitBlanks = countExplicitBlanks;
exports.normalizeGroups = normalizeGroups;
exports.compatibilityAnswer = compatibilityAnswer;
exports.withBlankAnswers = withBlankAnswers;
exports.clearMultiBlankWarnings = clearMultiBlankWarnings;
exports.sanitizeQuestion = sanitizeQuestion;
exports.expectedAnswerText = expectedAnswerText;
exports.userAnswerText = userAnswerText;
exports.padUserAnswers = padUserAnswers;
exports.isUserAnswerComplete = isUserAnswerComplete;
exports.initialGroups = initialGroups;
exports.splitReliableParts = splitReliableParts;
exports.arraysEqual = arraysEqual;
  };
  __factories["importer/parser/AnswerParser"] = function(__req, exports) {
/**
 * 答案侧解析 — 1:1 移植自 Android AnswerParser.kt / AnswerTokenParser。
 * 注意：正则从 Kotlin 原始字符串逐字拷贝，转义语义与 JS 字面量一致
 * （包括上游对 \\s 的两种不同写法，忠实保留）。
 */
const { normalizeQuestionIndex } = __req("./ParserUtils");
const { QuestionType } = __req("../../domain/Models");
const { judgeAnswerPolarity } = __req("../model/JudgeAnswer");
const { parseTypeLabel, extractLeadingTypeLabel } = __req("./QuestionTypeLabelParser");
const { normalizeChapter, hasChapter } = __req("./ChapterScopeParser");
const { parseSectionTitle } = __req("./SectionTitleParser");

class ParsedAnswerEntry {
  number        ;
  answer          ;
  analysis        ;
  type               ;
  category        ;
  sequence        ;
  constructor(number        , answer          , type               , category        , sequence        ) {
    this.number = number;
    this.answer = answer;
    this.analysis = '';
    this.type = type;
    this.category = category;
    this.sequence = sequence;
  }
}

function g(match                        , index        )         {
  if (match === null) {
    return '';
  }
  return match[index] !== undefined ? match[index] : '';
}

function stripBrackets(raw        )         {
  return raw.replace(/^[\s]*[\[\]【】()（）\s]+/, '').replace(/[\[\]【】()（）\s]+$/, '');
}

const ANSWER_LABEL = '答案|正确答案|参考答案|标准答案|参考要点|参考思路|答题要点|答题思路|作答思路|评分要点|参考作答|答';
const ANSWER_SEPARATOR = '(?:\\s*(?:[:：,，、.．;；]|为)\\s*|\\s+|(?=\\s*[\\(（]))';
const LEADING_CHOICE_REGEX = /^\s*([A-Ga-g]{1,7})(?=\s*(?:[.、．:：)）;；\]\}]|[\u4e00-\u9fa5]|$))/;

// ---------- AnswerTokenParser ----------

function tokenCleanup(raw        )         {
  return stripBrackets(raw.trim())
    .replace(new RegExp(`^\\s*(?:本题)?(?:${ANSWER_LABEL})(?:${ANSWER_SEPARATOR})?`), '')
    .replace(/^\s*(?:应选|故选)\s*/i, '')
    .replace(/^\s*选\s*(?=[A-Ga-g](?:\b|[.、．:：)）;；,，]))/, '')
    .trim()
    .replace(/^[\[\]【】()（）\s]+/, '')
    .replace(/[\[\]【】()（）\s]+$/, '')
    .trim();
}

function isJudgeAnswerText(raw        )          {
  const value = tokenCleanup(raw);
  if (value.length === 0) {
    return false;
  }
  if (judgeAnswerPolarity(value) !== null) {
    return true;
  }
  return /^[ABab]\s*[.、．:：)）]?\s*(?:正确|错误|对|错|是|否|√|×|True|False)$/i.test(value);
}

function isObjectiveAnswerText(raw        )          {
  const value = tokenCleanup(raw);
  if (value.length === 0) {
    return false;
  }
  if (isJudgeAnswerText(value)) {
    return true;
  }
  if (LEADING_CHOICE_REGEX.exec(value) !== null) {
    return true;
  }
  const compact = value.replace(/[,，、;；/\\s]+/g, '').toUpperCase();
  return /^[A-G]{1,7}$/.test(compact);
}

function parseObjectiveAnswers(raw        )           {
  const value = tokenCleanup(raw);
  if (value.length === 0) {
    return [];
  }
  const meaning = judgeAnswerPolarity(value);
  if (meaning !== null) {
    return [meaning ? 'A' : 'B'];
  }

  const match = LEADING_CHOICE_REGEX.exec(value);
  if (match !== null) {
    const letters = g(match, 1).toUpperCase();
    if (/^[A-G]{1,7}$/.test(letters)) {
      return Array.from(new Set        (letters.split('')));
    }
  }

  const compact = value.replace(/[,，、;；/\\\s]+/g, '').toUpperCase();
  if (/^[A-G]{1,7}$/.test(compact)) {
    return Array.from(new Set        (compact.split('')));
  }

  const parts = value.split(/[,，、;；/\\]+/)
    .map((s        )         => s.trim().toUpperCase())
    .filter((s        )          => /^[A-G]$/.test(s));
  return Array.from(new Set        (parts));
}

function parseTextAnswer(raw        )           {
  const value = tokenCleanup(raw);
  return value.length === 0 ? [] : [value];
}

// ---------- AnswerParser ----------

const ANALYSIS_LABEL = '答案解析|解题思路|解析思路|解题分析|参考解析|详解|分析|理由|解答|解析|说明';
const OBJECTIVE_ANSWER_VALUE = '[\\(（]?\\s*(?:[A-Ga-g]{1,7}|对|错|正确|错误|√|×|True|False)\\s*[\\)）]?';

const INLINE_ENTRY_REGEX = new RegExp(
  `(?:第\\s*)?(\\d{1,4})\\s*(?:题)?\\s*[.、．:：]?\\s*(?:(?:答案)${ANSWER_SEPARATOR})?(${OBJECTIVE_ANSWER_VALUE})(?=\\s*(?:\\d{1,4}\\s*[.、．:：]|$|\\[|【|解析|[;；]))`,
  'i');
const INLINE_ENTRY_REGEX_G = new RegExp(INLINE_ENTRY_REGEX.source, 'gi');
const ANSWER_ANALYSIS_LINE_REGEX = new RegExp(
  `^\\s*(?:第\\s*)?(\\d{1,4})\\s*(?:题)?\\s*[.、．:：]?\\s*(?:(?:本题)?(?:答案|正确答案|参考答案|标准答案)${ANSWER_SEPARATOR})?(${OBJECTIVE_ANSWER_VALUE})\\s*[.。]?\\s*(?:\\[?\\s*(?:${ANALYSIS_LABEL})\\s*\\]?\\s*[:：]?|【\\s*(?:${ANALYSIS_LABEL})\\s*】\\s*[:：]?)?\\s*(.*)$`,
  'i');
const RANGE_ENTRY_REGEX = /^\s*(\d{1,4})\s*[-~～至]\s*(\d{1,4})\s*[:：]\s*(.+)$/;
const BRACKET_ANSWER_LINE_REGEX = new RegExp(
  `^\\s*(?:第\\s*)?(\\d{1,4})\\s*(?:题)?\\s*[.、．:：]?\\s*(?:[【\\[]\\s*(?:答案|正确答案|参考答案|标准答案|解析)\\s*[】\\]]|(?:本题)?(?:答案|正确答案|参考答案|标准答案|解析)${ANSWER_SEPARATOR})\\s*(${OBJECTIVE_ANSWER_VALUE})\\s*[.。]?\\s*(?:[【\\[]?\\s*(?:${ANALYSIS_LABEL})\\s*[】\\]]?\\s*[:：]?)?\\s*(.*)$`,
  'i');
const SIMPLE_ANSWER_TAIL_REGEX = /^\s*(?:第\s*)?(\d{1,4})\s*(?:题)?\s*[.、．:：]?\s*([\(（]?\s*[A-Ga-g]{1,7}\s*[\)）]?)(?=\s|$|[\u4e00-\u9fa5])\s*(.*)$/i;
const MULTIPLE_BRACKET_ENTRY_REGEX = new RegExp(
  `(?:第\\s*)?(\\d{1,4})\\s*(?:题)?\\s*[【\\[]\\s*(?:答案|正确答案|参考答案|标准答案)\\s*[】\\]]\\s*(${OBJECTIVE_ANSWER_VALUE})`,
  'i');
const MULTIPLE_BRACKET_ENTRY_REGEX_G = new RegExp(MULTIPLE_BRACKET_ENTRY_REGEX.source, 'gi');
const EXPRESSION_ANSWER_LINE_REGEX = new RegExp(
  `^\\s*(?:第\\s*)?(\\d{1,4})\\s*(?:题)?\\s*[.、．:：)）]?\\s*(?:(?:本题)?(?:答案|正确答案|参考答案|标准答案|正确选项)\\s*(?:为|是)|(?:本题)?(?:应选|故选))\\s*(${OBJECTIVE_ANSWER_VALUE})\\s*[.。,:：，、;；]?\\s*(?:[【\\[]?\\s*(?:${ANALYSIS_LABEL})\\s*[】\\]]?\\s*[:：]?)?\\s*(.*)$`,
  'i');
const LABELED_ANSWER_LINE_REGEX = new RegExp(
  `^\\s*(?:第\\s*)?(\\d{1,4})\\s*(?:题)?\\s*[.、．:：)）]?\\s*(?:(?:本题)?(?:答案|正确答案|参考答案|标准答案|正确选项)${ANSWER_SEPARATOR})\\s*(${OBJECTIVE_ANSWER_VALUE})\\s*[.。,:：，、;；]?\\s*(?:[【\\[]?\\s*(?:${ANALYSIS_LABEL})\\s*[】\\]]?\\s*[:：]?)?\\s*(.*)$`,
  'i');
const SUBJECTIVE_ANSWER_LINE_REGEX = new RegExp(
  `^\\s*(?:(?:第\\s*)?([一二三四五六七八九十百0-9]{1,4})\\s*(?:题|问)?|(?:问题|题目)\\s*([一二三四五六七八九十百0-9]{1,4}))\\s*[.、．:：]?\\s*(?:本题)?(?:${ANSWER_LABEL})${ANSWER_SEPARATOR}(.+)$`,
  'i');
const TABLE_QUESTION_NUMBER_ROW_REGEX = /^\s*(?:题号|题目|序号)\s*[:：]?\s+(.+)$/i;
const TABLE_ANSWER_ROW_REGEX = /^\s*(?:答案|正确答案|参考答案|标准答案)\s*[:：]?\s+(.+)$/i;
const TABLE_NUMBER_TOKEN_REGEX = /(?:第\s*)?([0-9]{1,4}|[一二三四五六七八九十百]{1,4})(?:\s*题)?/g;
const COMPACT_ANSWER_PAIR_REGEX = /(\d{1,4})\s*([A-Ga-g])(?=\s*\d{1,4}|\s*$)/g;
const COMPACT_ANSWER_NOISE_REGEX = /[\s,，、;；:：.．\-—_()（）\[\]【】第章节单项选择题答案参考标准正确]+/g;

class AnswerParseContext {
  lines          ;
  index        ;
  currentType               ;
  currentCategory        ;
  sequence        ;
  constructor(lines          , index        , currentType               , currentCategory        , sequence        ) {
    this.lines = lines;
    this.index = index;
    this.currentType = currentType;
    this.currentCategory = currentCategory;
    this.sequence = sequence;
  }
  get line()         {
    return this.lines[this.index];
  }
}

class AnswerEntriesResult {
  values                     ;
  consumedLines        ;
  constructor(values                     , consumedLines         = 1) {
    this.values = values;
    this.consumedLines = consumedLines;
  }
}

class AnswerConsumeLineResult {
  nextType               ;
  nextCategory               ;
  consumedLines        ;
  constructor(nextType               , nextCategory               , consumedLines         = 1) {
    this.nextType = nextType;
    this.nextCategory = nextCategory;
    this.consumedLines = consumedLines;
  }
}

                                                                      

function parseCompactAnswerLine(line        , currentType               , currentCategory        , startSequence        )                             {
  // compactLineContext
  COMPACT_ANSWER_PAIR_REGEX.lastIndex = 0;
  const firstPair = COMPACT_ANSWER_PAIR_REGEX.exec(line);
  if (firstPair === null) {
    return null;
  }
  const prefix = line.substring(0, firstPair.index).trim();
  const body = line.substring(firstPair.index).trim();
  const explicitChapter = hasChapter(prefix);
  const normalizedChapter = normalizeChapter(prefix);
  const category = normalizedChapter.length > 0 ? normalizedChapter : currentCategory;
  const prefixLeading = extractLeadingTypeLabel(prefix);
  const afterChapterType = prefixLeading !== null ? null :
    parseTypeLabel(prefix.replace(/^.*章/, '').trim().replace(/[:：]+$/, ''));
  const type = prefixLeading !== null ? prefixLeading.type :
    (afterChapterType !== null ? afterChapterType : currentType);

  COMPACT_ANSWER_PAIR_REGEX.lastIndex = 0;
  const matches = Array.from(line === null ? [] : body.matchAll(COMPACT_ANSWER_PAIR_REGEX));
  const minPairs = (explicitChapter || category.length > 0) ? 1 : 5;
  if (matches.length < minPairs) {
    return null;
  }
  const noise = body.replace(new RegExp(COMPACT_ANSWER_PAIR_REGEX.source, 'g'), '');
  const remainingNoise = noise.replace(new RegExp(COMPACT_ANSWER_NOISE_REGEX.source, 'g'), '');
  if (remainingNoise.trim().length > 0) {
    return null;
  }

  const entries                      = [];
  for (let offset = 0; offset < matches.length; offset++) {
    const match = matches[offset]                    ;
    const number = normalizeQuestionIndex(g(match                              , 1));
    const answer = parseObjectiveAnswers(g(match                              , 2));
    if (number.length > 0 && answer.length > 0) {
      entries.push(new ParsedAnswerEntry(number, answer, type, category, startSequence + offset));
    }
  }
  return entries.length >= minPairs ? entries : null;
}

function parseAnswerTableAt(ctx                    )                             {
  if (ctx.index + 1 >= ctx.lines.length) {
    return null;
  }
  const numberRow = TABLE_QUESTION_NUMBER_ROW_REGEX.exec(ctx.lines[ctx.index]);
  if (numberRow === null) {
    return null;
  }
  const answerRow = TABLE_ANSWER_ROW_REGEX.exec(ctx.lines[ctx.index + 1]);
  if (answerRow === null) {
    return null;
  }
  TABLE_NUMBER_TOKEN_REGEX.lastIndex = 0;
  const numbers           = [];
  let m                        ;
  while ((m = TABLE_NUMBER_TOKEN_REGEX.exec(g(numberRow, 1))) !== null) {
    const normalized = normalizeQuestionIndex(g(m, 1));
    if (normalized.length > 0) {
      numbers.push(normalized);
    }
  }
  if (numbers.length === 0) {
    return null;
  }
  const answers             = [];
  for (const token of g(answerRow, 1).split(/\s+/)) {
    const parsed = parseObjectiveAnswers(token);
    if (parsed.length > 0) {
      answers.push(parsed);
    }
  }
  if (answers.length !== numbers.length) {
    return null;
  }
  const entries                      = [];
  for (let offset = 0; offset < numbers.length; offset++) {
    entries.push(new ParsedAnswerEntry(numbers[offset], answers[offset], ctx.currentType, ctx.currentCategory, ctx.sequence + offset));
  }
  return entries;
}

function singleEntryFromLine(match                        , ctx                    , answerGroup        , analysisGroup        )                          {
  if (match === null) {
    return null;
  }
  const answer = parseObjectiveAnswers(g(match, answerGroup));
  if (answer.length === 0) {
    return null;
  }
  const entry = new ParsedAnswerEntry(g(match, 1), answer, ctx.currentType, ctx.currentCategory, ctx.sequence);
  entry.analysis = g(match, analysisGroup).trim();
  return new AnswerEntriesResult([entry]);
}

function parseInlineEntries(ctx                    )                      {
  INLINE_ENTRY_REGEX_G.lastIndex = 0;
  const entries                      = [];
  let offset = 0;
  let m                        ;
  while ((m = INLINE_ENTRY_REGEX_G.exec(ctx.line)) !== null) {
    const answer = parseObjectiveAnswers(g(m, 2));
    if (answer.length > 0) {
      entries.push(new ParsedAnswerEntry(g(m, 1), answer, ctx.currentType, ctx.currentCategory, ctx.sequence + offset));
      offset++;
    }
  }
  return entries;
}

const ANSWER_PARSE_RULES                                                                                  = [
  {
    name: 'table_answer',
    parse: (ctx                    )                          => {
      const entries = parseAnswerTableAt(ctx);
      return entries === null ? null : new AnswerEntriesResult(entries, 2);
    }
  },
  {
    name: 'compact_answer_line',
    parse: (ctx                    )                          => {
      const entries = parseCompactAnswerLine(ctx.line, ctx.currentType, ctx.currentCategory, ctx.sequence);
      return entries === null ? null : new AnswerEntriesResult(entries);
    }
  },
  {
    name: 'labeled_answer',
    parse: (ctx                    )                          =>
      singleEntryFromLine(LABELED_ANSWER_LINE_REGEX.exec(ctx.line), ctx, 2, 3)
  },
  {
    name: 'expression_answer',
    parse: (ctx                    )                          =>
      singleEntryFromLine(EXPRESSION_ANSWER_LINE_REGEX.exec(ctx.line), ctx, 2, 3)
  },
  {
    name: 'subjective_answer',
    parse: (ctx                    )                          => {
      const match = SUBJECTIVE_ANSWER_LINE_REGEX.exec(ctx.line);
      if (match === null) {
        return null;
      }
      const first = g(match, 1);
      const number = normalizeQuestionIndex(first.length > 0 ? first : g(match, 2));
      const answerText = g(match, 3).trim();
      if (number.length === 0 || answerText.length === 0) {
        return null;
      }
      const objectiveAnswer = parseObjectiveAnswers(answerText);
      const entry = objectiveAnswer.length > 0
        ? new ParsedAnswerEntry(number, objectiveAnswer, ctx.currentType, ctx.currentCategory, ctx.sequence)
        : new ParsedAnswerEntry(number, [answerText], ctx.currentType !== null ? ctx.currentType : QuestionType.SHORT, ctx.currentCategory, ctx.sequence);
      return new AnswerEntriesResult([entry]);
    }
  },
  {
    name: 'section_heading',
    parse: (ctx                    )                          => {
      const chapter = normalizeChapter(ctx.line);
      if (chapter.length > 0) {
        const afterChapter = ctx.line.replace(/^.*?章/, '').trim().replace(/[:：]+$/, '');
        const type = parseTypeLabel(afterChapter);
        return new AnswerConsumeLineResult(type !== null ? type : ctx.currentType, chapter);
      }
      const section = parseSectionTitle(ctx.line);
      if (section === null) {
        return null;
      }
      const nextType = section.isAnswerSection ? ctx.currentType : section.forcedType;
      const nextCategory = (!section.isAnswerSection && section.forcedType === null) ? section.title : null;
      return new AnswerConsumeLineResult(nextType, nextCategory);
    }
  },
  {
    name: 'range_answer',
    parse: (ctx                    )                          => {
      const match = RANGE_ENTRY_REGEX.exec(ctx.line);
      if (match === null) {
        return null;
      }
      const start = parseInt(g(match, 1), 10);
      const end = parseInt(g(match, 2), 10);
      const tokens             = [];
      for (const token of g(match, 3).split(/\s+/)) {
        const parsed = parseObjectiveAnswers(token);
        if (parsed.length > 0) {
          tokens.push(parsed);
        }
      }
      if (tokens.length === 0 || end < start) {
        return null;
      }
      const entries                      = [];
      for (let offset = 0; offset <= end - start; offset++) {
        if (offset >= tokens.length) {
          break;
        }
        entries.push(new ParsedAnswerEntry(String(start + offset), tokens[offset], ctx.currentType, ctx.currentCategory, ctx.sequence + offset));
      }
      return entries.length === 0 ? null : new AnswerEntriesResult(entries);
    }
  },
  {
    name: 'multiple_bracket_answer',
    parse: (ctx                    )                          => {
      MULTIPLE_BRACKET_ENTRY_REGEX_G.lastIndex = 0;
      const entries                      = [];
      let offset = 0;
      let m                        ;
      while ((m = MULTIPLE_BRACKET_ENTRY_REGEX_G.exec(ctx.line)) !== null) {
        const answer = parseObjectiveAnswers(g(m, 2));
        if (answer.length > 0) {
          entries.push(new ParsedAnswerEntry(g(m, 1), answer, ctx.currentType, ctx.currentCategory, ctx.sequence + offset));
          offset++;
        }
      }
      return entries.length < 2 ? null : new AnswerEntriesResult(entries);
    }
  },
  {
    name: 'bracket_answer',
    parse: (ctx                    )                          =>
      singleEntryFromLine(BRACKET_ANSWER_LINE_REGEX.exec(ctx.line), ctx, 2, 3)
  },
  {
    name: 'inline_multi_answer',
    parse: (ctx                    )                          => {
      const entries = parseInlineEntries(ctx);
      return entries.length < 2 ? null : new AnswerEntriesResult(entries);
    }
  },
  {
    name: 'answer_analysis',
    parse: (ctx                    )                          =>
      singleEntryFromLine(ANSWER_ANALYSIS_LINE_REGEX.exec(ctx.line), ctx, 2, 3)
  },
  {
    name: 'inline_single_answer',
    parse: (ctx                    )                          => {
      const entries = parseInlineEntries(ctx);
      return entries.length === 0 ? null : new AnswerEntriesResult(entries);
    }
  },
  {
    name: 'simple_tail_answer',
    parse: (ctx                    )                          => {
      const match = SIMPLE_ANSWER_TAIL_REGEX.exec(ctx.line);
      if (match === null) {
        return null;
      }
      const answer = parseObjectiveAnswers(g(match, 2));
      const tail = g(match, 3).trim();
      if (answer.length === 0 || tail.length < 2) {
        return null;
      }
      const entry = new ParsedAnswerEntry(g(match, 1), answer, ctx.currentType, ctx.currentCategory, ctx.sequence);
      entry.analysis = tail;
      return new AnswerEntriesResult([entry]);
    }
  }
];

function answerRuleNamesForTest()           {
  return ANSWER_PARSE_RULES.map((rule                  )         => rule.name);
}

function parseAnswers(text        )                      {
  const entries                      = [];
  let currentType                = null;
  let currentCategory = '';
  let sequence = 0;

  const lines = text.split('\n').map((line        )         => line.trim()).filter((line        )          => line.length > 0);
  let index = 0;
  while (index < lines.length) {
    const ctx = new AnswerParseContext(lines, index, currentType, currentCategory, sequence);
    let result                          = null;
    for (const rule of ANSWER_PARSE_RULES) {
      result = rule.parse(ctx);
      if (result !== null) {
        break;
      }
    }

    if (result instanceof AnswerEntriesResult) {
      entries.push(...result.values);
      for (let i = result.values.length - 1; i >= 0; i--) {
        if (result.values[i].category.length > 0) {
          currentCategory = result.values[i].category;
          currentType = result.values[i].type !== null ? result.values[i].type : currentType;
          break;
        }
      }
      sequence += result.values.length;
      index += result.consumedLines;
    } else if (result instanceof AnswerConsumeLineResult) {
      currentType = result.nextType;
      if (result.nextCategory !== null) {
        currentCategory = result.nextCategory;
      }
      index += result.consumedLines;
    } else {
      index += 1;
    }
  }

  return entries;
}

exports.isJudgeAnswerText = isJudgeAnswerText;
exports.isObjectiveAnswerText = isObjectiveAnswerText;
exports.parseObjectiveAnswers = parseObjectiveAnswers;
exports.parseTextAnswer = parseTextAnswer;
exports.answerRuleNamesForTest = answerRuleNamesForTest;
exports.parseAnswers = parseAnswers;
exports.ParsedAnswerEntry = ParsedAnswerEntry;
  };
  __factories["importer/parser/AnswerSectionParser"] = function(__req, exports) {
/**
 * 答案区拆分 — 1:1 移植自 Android AnswerSectionParser.kt。
 */
const { QuestionType } = __req("../../domain/Models");
const { parseAnswers, ParsedAnswerEntry } = __req("./AnswerParser");
const { splitQuestionBlocks } = __req("./QuestionBlockSplitter");
const { isAnswerSectionHeading, isSectionHeading } = __req("./SectionTitleParser");

const ANSWER_ENTRY_WITH_ANALYSIS_REGEX = new RegExp(
  '^\\s*(?:第\\s*)?\\d{1,4}\\s*(?:题)?\\s*(?:[.、．:：]?\\s*(?:[A-Ga-g]{1,7}|对|错|正确|错误|√|×|True|False)|[.、．:：]?\\s*(?:[【\\[]\\s*(?:答案|正确答案|参考答案|标准答案|解析)\\s*[】\\]]|(?:答案|正确答案|参考答案|标准答案|解析)\\s*[:：])\\s*(?:[A-Ga-g]{1,7}|对|错|正确|错误|√|×|True|False))\\s*[.。]?\\s*(?:\\[?\\s*解析\\s*\\]?|【\\s*解析\\s*】|解析)?',
  'i'
);
const LOCAL_SUBJECTIVE_ANSWER_HEADING_REGEX = /^\s*(?:本题)?(?:答案|正确答案|参考答案|标准答案|参考要点|参考思路|答题要点|答题思路|作答思路|评分要点|参考作答|答)\s*[:：]?\s*$/;
const NUMBERED_QUESTION_LINE_REGEX = /^\s*(?:第\s*)?(\d{1,4})\s*(?:题)?\s*[.、．:：)）]\s*(.*)$/;
const SUBJECTIVE_QUESTION_CUE_REGEX = /^(?:请|简述|简答|论述|阐述|概括|分析|说明|解释|谈谈|指出|列举|试述|为什么|如何|结合|根据|什么是|有哪些|有何|提出)/;
const ANSWER_MARKER_WITH_TAIL_REGEX = /^\s*(?:(?:[\[【]\s*(?:答案|正确答案|参考答案|标准答案|参考要点|参考思路|答题要点|答题思路|作答思路|评分要点|参考作答|答)\s*[\]】]\s*.*)|(?:(?:本题)?(?:答案|正确答案|参考答案|标准答案|参考要点|参考思路|答题要点|答题思路|作答思路|评分要点|参考作答|答)\s*(?:[:：]|为)\s*.*))$/;

class SplitResult {
  questionArea        ;
  answerArea               ;
  constructor(questionArea        , answerArea               ) {
    this.questionArea = questionArea;
    this.answerArea = answerArea;
  }
}

function g(match                        , index        )         {
  if (match === null) {
    return '';
  }
  return match[index] !== undefined ? match[index] : '';
}

function toIntOrNull(raw        )                {
  const clean = raw.trim();
  if (!/^-?\d+$/.test(clean)) return null;
  return parseInt(clean, 10);
}

function hasAnswerSection(text        )          {
  const lines = text.split('\n');
  if (findExplicitAnswerStart(lines) >= 0) return true;
  return findImplicitAnswerStart(lines) >= 0;
}

function splitSections(text        )              {
  const lines = text.split('\n');
  const explicitIndex = findExplicitAnswerStart(lines);
  const startIndex = explicitIndex >= 0 ? explicitIndex : findImplicitAnswerStart(lines);
  if (startIndex < 0) return new SplitResult(text, null);
  const questionArea = lines.slice(0, startIndex).join('\n').trim();
  const answerArea = lines.slice(explicitIndex >= 0 ? startIndex + 1 : startIndex).join('\n').trim();
  return new SplitResult(questionArea, answerArea);
}

function parseAnswerSection(text        )                      {
  const split = splitSections(text);
  const answerArea = split.answerArea !== null && split.answerArea.trim().length > 0 ? split.answerArea : text;
  const parsed = parseAnswers(answerArea);
  if (parsed.length > 0) return parsed;

  const blocks = splitQuestionBlocks(answerArea, null, '', false);
  const out                      = [];
  for (const block of blocks) {
    const combined = block.lines.join('\n');
    const entries = parseAnswers(`${block.number}. ${combined}`);
    if (entries.length > 0) {
      out.push(entries[0]);
    }
  }
  return out;
}

function findExplicitAnswerStart(lines          )         {
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index].trim();
    if (!isAnswerSectionHeading(line)) continue;
    if (isLocalSubjectiveAnswerHeading(lines, index)) continue;
    return index;
  }
  return -1;
}

// “参考答案：”既可能是整卷集中答案标题，也可能是当前简答题的答案起点。
// 当它位于主观题之后，且能确认是逐题答案结构（存在下一道明确主观题、仅有一道题，
// 或前面题块都已经各自带有答案标记）时，应保留在当前题块中，不能提前截断整份题目文本。
function isLocalSubjectiveAnswerHeading(lines          , headingIndex        )          {
  const heading = headingIndex < lines.length ? lines[headingIndex].trim() : '';
  if (!LOCAL_SUBJECTIVE_ANSWER_HEADING_REGEX.test(heading)) return false;

  const prefix = lines.slice(0, headingIndex).join('\n').trim();
  if (prefix.length === 0) return false;
  const prefixBlocks = splitQuestionBlocks(prefix, null, '', false);
  if (prefixBlocks.length === 0) return false;
  const currentBlock = prefixBlocks[prefixBlocks.length - 1];
  const currentNumber = toIntOrNull(currentBlock.number.split('-')[0]);
  if (currentNumber === null) return false;
  const currentStem = currentBlock.lines.join(' ').trim();
  const isSubjective = currentBlock.forcedType === QuestionType.SHORT ||
    SUBJECTIVE_QUESTION_CUE_REGEX.test(currentStem);
  if (!isSubjective) return false;

  if (hasDefiniteNextSubjectiveQuestion(lines, headingIndex, currentNumber)) return true;
  if (prefixBlocks.length === 1) return true;

  // 多道主观题逐题给出答案时，前面题块已经各自带有答案标记；
  // 最后一题的独立“参考答案：”也应继续按局部答案处理。
  const previousBlocks = prefixBlocks.slice(0, prefixBlocks.length - 1);
  return previousBlocks.every((block                     )          =>
    block.lines.some((l        )          => isAnswerMarkerLine(l)));
}

function hasDefiniteNextSubjectiveQuestion(
  lines          ,
  headingIndex        ,
  currentNumber        
)          {
  for (let index = headingIndex + 1; index < lines.length; index++) {
    const line = lines[index].trim();
    if (line.length === 0) continue;
    const match = NUMBERED_QUESTION_LINE_REGEX.exec(line);
    if (match === null) continue;
    const number = toIntOrNull(g(match, 1));
    if (number === null) continue;
    if (number !== currentNumber + 1) continue;

    const remainder = g(match, 2).trim();
    if (!looksLikeSubjectiveQuestionRemainder(remainder)) continue;
    if (hasOwnAnswerMarkerAhead(lines, index)) return true;
  }
  return false;
}

function looksLikeSubjectiveQuestionRemainder(content        )          {
  const normalized = content.trim();
  if (normalized.length === 0) return false;
  if (normalized.endsWith('？') || normalized.endsWith('?')) return true;
  return SUBJECTIVE_QUESTION_CUE_REGEX.test(normalized);
}

function isAnswerMarkerLine(line        )          {
  const normalized = line.trim();
  return LOCAL_SUBJECTIVE_ANSWER_HEADING_REGEX.test(normalized) ||
    ANSWER_MARKER_WITH_TAIL_REGEX.test(normalized);
}

function hasOwnAnswerMarkerAhead(lines          , questionIndex        )          {
  let nonBlankCount = 0;
  for (let index = questionIndex + 1; index < lines.length; index++) {
    const line = lines[index].trim();
    if (line.length === 0) continue;
    nonBlankCount += 1;
    if (isAnswerMarkerLine(line)) return true;

    const nextQuestion = NUMBERED_QUESTION_LINE_REGEX.exec(line);
    if (nextQuestion !== null && looksLikeSubjectiveQuestionRemainder(g(nextQuestion, 2))) {
      return false;
    }
    if (isSectionHeading(line)) return false;
    if (nonBlankCount >= 12) return false;
  }
  return false;
}

function findImplicitAnswerStart(lines          )         {
  if (lines.length < 8) return -1;
  const startAt = Math.max(Math.floor(lines.length * 0.25), 0);
  for (let index = startAt; index < lines.length; index++) {
    if (!ANSWER_ENTRY_WITH_ANALYSIS_REGEX.test(lines[index].trim())) continue;
    const nextWindow = lines.slice(index).slice(0, 12);
    const hitCount = nextWindow
      .filter((l        )          => ANSWER_ENTRY_WITH_ANALYSIS_REGEX.test(l.trim()))
      .length;
    if (hitCount >= 3) return index;
  }
  return -1;
}

exports.hasAnswerSection = hasAnswerSection;
exports.splitSections = splitSections;
exports.parseAnswerSection = parseAnswerSection;
exports.SplitResult = SplitResult;
  };
  __factories["importer/parser/ChapterScopeParser"] = function(__req, exports) {
/**
 * 章节范围解析 — 1:1 移植自 Android ChapterScopeParser.kt。
 */
const { normalizeQuestionIndex } = __req("./ParserUtils");

const CHAPTER_REGEX = /第\s*([一二三四五六七八九十百0-9]+)\s*章/;

function normalizeChapter(raw        )         {
  const match = CHAPTER_REGEX.exec(raw);
  const token = match !== null && match[1] !== undefined ? match[1] : '';
  if (token.trim().length === 0) {
    return '';
  }
  const number = normalizeQuestionIndex(token);
  return number.length > 0 ? `第${number}章` : `第${token}章`;
}

function hasChapter(raw        )          {
  return normalizeChapter(raw).length > 0;
}

exports.normalizeChapter = normalizeChapter;
exports.hasChapter = hasChapter;
  };
  __factories["importer/parser/CodeLikeTextGuard"] = function(__req, exports) {
/**
 * 代码外形守卫 — 1:1 移植自 Android CodeLikeTextGuard.kt。
 * 仅拦截高置信度的代码语法外形；不是编程语言解析器。
 */

const EMPTY_PARENTHESES_REGEX = /[\(（]\s*[\)）]/g;
const DECIMAL_EXPRESSION_REGEX = /^\s*\d+\.\d+(?:[fFdDlL])?(?=\s*(?:[+\-*/%<>=]|\.\d|$))/;
const DOTTED_NUMERIC_REGEX = /^\s*(?:\d{1,3}\.){2,}\d{1,4}(?=\s|$|[/:+\-*])/;
const DIRECT_CALL_REGEX = /^\s*(?:[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*|[A-Za-z_]\w*\s*\[[^\]]+])\s*\([^\r\n]*\)\s*(?:[;{]\s*)?$/;
const CONTROL_CALL_REGEX = /^\s*(?:if|while|for|switch|catch|assert|when)\s*\([^\r\n]*\)\s*(?:[;{]\s*)?$/i;
const ASSIGNMENT_REGEX = /^\s*(?:[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*|[A-Za-z_]\w*\s*\[[^\]]+])\s*(?:=|\+=|-=|\*=|\/=|%=|:=)\s*.+;?\s*$/;
const MEMBER_ACCESS_SEQUENCE_REGEX = /^\s*[A-Ga-g]\.[A-Za-z_]\w*(?:\([^\r\n]*?\))?(?:\s*[,;]\s*[A-Ga-g]\.[A-Za-z_]\w*(?:\([^\r\n]*?\))?){1,}\s*$/;
const IDENTIFIER_LEAD_REGEX = /^[A-Za-z_]\w*/;

function isAsciiIdentifierPart(ch        )          {
  return /[A-Za-z0-9_]/.test(ch);
}

function containsCjk(text        )          {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code >= 0x3400 && code <= 0x9FFF) {
      return true;
    }
  }
  return false;
}

function startsWithComment(text        )          {
  return text.startsWith('//') || text.startsWith('#') || text.startsWith('/*') || text.startsWith('*/');
}

function isCommentBoundary(text        , index        )          {
  if (index === 0) {
    return true;
  }
  const previous = text.charAt(index - 1);
  return /\s/.test(previous) || [';', '{', '}', '(', ')', '[', ']'].includes(previous);
}

function isApostropheInsideWord(text        , index        )          {
  const before = index > 0 ? text.charAt(index - 1) : null;
  const after = index + 1 < text.length ? text.charAt(index + 1) : null;
  return before !== null && isAsciiIdentifierPart(before) && after !== null && isAsciiIdentifierPart(after);
}

// 返回字符串/注释的保护区间 [start, end]（含端点）
function protectedRanges(text        )             {
  const ranges             = [];
  let index = 0;
  while (index < text.length) {
    const ch = text.charAt(index);
    if (ch === '/' && text.charAt(index + 1) === '/' && isCommentBoundary(text, index)) {
      ranges.push([index, text.length - 1]);
      break;
    }
    if (ch === '#' && isCommentBoundary(text, index)) {
      ranges.push([index, text.length - 1]);
      break;
    }
    if (ch === '/' && text.charAt(index + 1) === '*') {
      const end = text.indexOf('*/', index + 2);
      const close = end >= 0 ? end + 1 : text.length - 1;
      ranges.push([index, close]);
      index = close + 1;
      continue;
    }
    if (ch === '"' || ch === '\'' || ch === '`') {
      if (ch === '\'' && isApostropheInsideWord(text, index)) {
        index += 1;
        continue;
      }
      const start = index;
      index += 1;
      let escaping = false;
      while (index < text.length) {
        const current = text.charAt(index);
        if (escaping) {
          escaping = false;
        } else if (current === '\\') {
          escaping = true;
        } else if (current === ch) {
          ranges.push([start, index]);
          index += 1;
          break;
        }
        index += 1;
      }
      let covered = false;
      for (const range of ranges) {
        if (range[0] <= start && start <= range[1]) {
          covered = true;
          break;
        }
      }
      if (!covered) {
        ranges.push([start, text.length - 1]);
      }
      continue;
    }
    index += 1;
  }
  return ranges;
}

function isIndexInStringOrComment(text        , index        )          {
  if (index < 0 || index >= text.length) {
    return false;
  }
  for (const range of protectedRanges(text)) {
    if (range[0] <= index && index <= range[1]) {
      return true;
    }
  }
  return false;
}

function isMixedCaseChoiceToken(token        )          {
  const compact = token.replace(/[\s,，、;；/\\]+/g, '');
  if (compact.length === 0 || !/^[A-Ga-g]+$/.test(compact)) {
    return false;
  }
  let hasUpper = false;
  let hasLower = false;
  for (const ch of compact) {
    if (ch >= 'A' && ch <= 'G') {
      hasUpper = true;
    }
    if (ch >= 'a' && ch <= 'g') {
      hasLower = true;
    }
  }
  return hasUpper && hasLower;
}

function isCallLikeOpenParenthesis(text        , openIndex        )          {
  if (openIndex <= 0) {
    return false;
  }
  const immediate = text.charAt(openIndex - 1);
  if (isAsciiIdentifierPart(immediate) || immediate === ']' || immediate === ')') {
    return true;
  }
  if (!/\s/.test(immediate)) {
    return false;
  }

  let tokenEnd = openIndex - 2;
  while (tokenEnd >= 0 && /\s/.test(text.charAt(tokenEnd))) {
    tokenEnd -= 1;
  }
  if (tokenEnd < 0 || !isAsciiIdentifierPart(text.charAt(tokenEnd))) {
    return false;
  }

  let tokenStart = tokenEnd;
  while (tokenStart > 0 && isAsciiIdentifierPart(text.charAt(tokenStart - 1))) {
    tokenStart -= 1;
  }
  const token = text.substring(tokenStart, tokenEnd + 1);
  const prefix = text.substring(0, tokenStart).replace(/\s+$/, '');
  if (['if', 'while', 'for', 'switch', 'catch', 'assert', 'when'].includes(token.toLowerCase())) {
    return true;
  }
  const prefixTail = prefix.length > 0 ? prefix.charAt(prefix.length - 1) : null;
  if (prefix.length === 0) {
    return true;
  }
  return prefixTail !== null && ['=', '.', '(', '[', '{', ',', ';', ':', '+', '-', '*', '/', '%', '!', '&', '|', '<', '>'].includes(prefixTail);
}

// range 为 [start, end] 闭区间（对应 Kotlin IntRange）
function isProtectedParenthesizedToken(text        , rangeStart        , rangeEnd        , token        )          {
  if (rangeStart > rangeEnd) {
    return false;
  }
  if (isIndexInStringOrComment(text, rangeStart)) {
    return true;
  }
  if (isCallLikeOpenParenthesis(text, rangeStart)) {
    return true;
  }
  return isMixedCaseChoiceToken(token);
}

function hasUnprotectedEmptyParentheses(text        )          {
  EMPTY_PARENTHESES_REGEX.lastIndex = 0;
  let m                        ;
  while ((m = EMPTY_PARENTHESES_REGEX.exec(text)) !== null) {
    if (!isProtectedParenthesizedToken(text, m.index, m.index + m[0].length - 1, '')) {
      return true;
    }
  }
  return false;
}

function looksLikeStandaloneCodeExpression(line        )          {
  const trimmed = line.trim();
  if (trimmed.length === 0) {
    return false;
  }
  if (startsWithComment(trimmed)) {
    return true;
  }
  if (hasUnprotectedEmptyParentheses(trimmed)) {
    return false;
  }
  if (containsCjk(trimmed)) {
    return false;
  }
  return DIRECT_CALL_REGEX.test(trimmed) || CONTROL_CALL_REGEX.test(trimmed) ||
    ASSIGNMENT_REGEX.test(trimmed) || MEMBER_ACCESS_SEQUENCE_REGEX.test(trimmed);
}

function looksLikeNumericCodeOrDataLine(line        )          {
  const trimmed = line.trim();
  if (containsCjk(trimmed)) {
    return false;
  }
  return DECIMAL_EXPRESSION_REGEX.test(trimmed) || DOTTED_NUMERIC_REGEX.test(trimmed);
}

function looksLikeLeadingCodeOption(line        , markerStart        , contentStart        )          {
  if (markerStart < 0 || markerStart >= line.length || contentStart < 0 || contentStart > line.length) {
    return false;
  }
  if (isIndexInStringOrComment(line, markerStart)) {
    return true;
  }

  const markerText = line.substring(markerStart, contentStart);
  const markerTrimmed = markerText.replace(/^\s+/, '');
  const markerLead = markerTrimmed.length > 0 ? markerTrimmed.charAt(0) : null;
  if (markerLead !== null && ['(', '（', '[', '【', '〔', '〖', '《'].includes(markerLead) &&
    markerStart > 0) {
    const prev = line.charAt(markerStart - 1);
    if (isAsciiIdentifierPart(prev) || prev === ']' || prev === ')') {
      return true;
    }
  }

  const tail = line.substring(contentStart);
  const trimmedTail = tail.replace(/^\s+/, '');
  if (trimmedTail.startsWith('->') || trimmedTail.startsWith('=>') ||
    trimmedTail.startsWith('::') || trimmedTail.startsWith('=')) {
    return true;
  }

  const usesDotMarker = markerText.includes('.') || markerText.includes('．');
  if (!usesDotMarker || (tail.length > 0 && /\s/.test(tail.charAt(0)))) {
    return false;
  }

  const identifier = IDENTIFIER_LEAD_REGEX.exec(tail);
  if (identifier === null) {
    return false;
  }
  const afterIndex = identifier.index + identifier[0].length;
  const after = afterIndex < tail.length ? tail.charAt(afterIndex) : null;
  if (after !== null && ['(', '[', '.', '=', ':'].includes(after)) {
    return true;
  }
  if (tail.includes('::') || tail.includes('->') || tail.includes('=>')) {
    return true;
  }

  if (after === ',' || after === ';') {
    const rest = tail.substring(afterIndex + 1);
    if (/\s*[A-Ga-g]\.[A-Za-z_]\w*/.test(rest)) {
      return true;
    }
  }
  return false;
}

function looksLikeCodeOptionChunk(line        , markerStart        , contentStart        , endExclusive        )          {
  if (markerStart < 0 || markerStart >= line.length || contentStart < 0 || contentStart > line.length) {
    return false;
  }
  const safeEnd = Math.min(Math.max(endExclusive, contentStart), line.length);
  const markerText = line.substring(markerStart, contentStart);
  const rawChunk = line.substring(contentStart, safeEnd);
  if (rawChunk.length > 0 && /\s/.test(rawChunk.charAt(0))) {
    return false;
  }
  if (!markerText.includes('.') && !markerText.includes('．')) {
    return false;
  }

  const chunk = rawChunk.trim();
  const identifier = IDENTIFIER_LEAD_REGEX.exec(chunk);
  if (identifier === null) {
    return false;
  }
  const afterIndex = identifier.index + identifier[0].length;
  const after = afterIndex < chunk.length ? chunk.charAt(afterIndex) : null;
  if (after !== null && ['(', '[', '.', '=', ':'].includes(after)) {
    return true;
  }
  if (chunk.includes('::') || chunk.includes('->') || chunk.includes('=>')) {
    return true;
  }
  if ((chunk.endsWith(',') || chunk.endsWith(';')) && identifier[0].length + 1 === chunk.length) {
    return true;
  }
  return false;
}

exports.isIndexInStringOrComment = isIndexInStringOrComment;
exports.isProtectedParenthesizedToken = isProtectedParenthesizedToken;
exports.hasUnprotectedEmptyParentheses = hasUnprotectedEmptyParentheses;
exports.looksLikeStandaloneCodeExpression = looksLikeStandaloneCodeExpression;
exports.looksLikeNumericCodeOrDataLine = looksLikeNumericCodeOrDataLine;
exports.looksLikeLeadingCodeOption = looksLikeLeadingCodeOption;
exports.looksLikeCodeOptionChunk = looksLikeCodeOptionChunk;
  };
  __factories["importer/parser/CompactQuestionRepair"] = function(__req, exports) {
/**
 * 紧凑排版修复 — 1:1 移植自 Android CompactQuestionRepair.kt。
 * 紧凑排版只作为兜底候选：必须存在至少两个连续、可解释的选项标记。
 */
const { markerRangesIn } = __req("../assets/QuestionImageMarker");
const { isStructuredAnalysisLine } = __req("./ParserUtils");
const { isIndexInStringOrComment, looksLikeLeadingCodeOption, looksLikeCodeOptionChunk } = __req("./CodeLikeTextGuard");

class OptionMarker {
  key        ;
  markerStart        ;
  contentStart        ;
  joinedInsideAsciiWord         ;
  constructor(key        , markerStart        , contentStart        , joinedInsideAsciiWord          = false) {
    this.key = key;
    this.markerStart = markerStart;
    this.contentStart = contentStart;
    this.joinedInsideAsciiWord = joinedInsideAsciiWord;
  }
}

class ProtectedText {
  text        ;
  replacements                     ;
  constructor(text        , replacements                     ) {
    this.text = text;
    this.replacements = replacements;
  }
}

const INLINE_ANSWER_REGEX = /\S\s+(?:[【\[]?\s*(?:答案|正确答案|参考答案|标准答案)\s*[:：])/;
const INLINE_ANALYSIS_REGEX = /\S\s+(?:[【\[]?\s*(?:解析|答案解析|说明)\s*[:：])/;
const PUNCTUATED_MARKER_REGEX = /([A-Ga-g])\s*[.、．:：)）]/g;
const BRACKET_MARKER_REGEX = /[\(（\[【〔〖《]\s*([A-Ga-g])\s*[\)）\]】〕〗》]/g;
const PUNCTUATED_MARKER_FIRST = /([A-Ga-g])\s*[.、．:：)）]/;
const BRACKET_MARKER_FIRST = /[\(（\[【〔〖《]\s*([A-Ga-g])\s*[\)）\]】〕〗》]/;
const ABBREVIATION_TAIL_PUNCTUATION           = [
  ',', '，', ';', '；', ':', '：', ')', '）', ']', '】', '}', '》', '/', '\\'
];

function isAsciiLetter(ch        )          {
  return (ch >= 'A' && ch <= 'Z') || (ch >= 'a' && ch <= 'z');
}

function isUpperCaseLetter(ch        )          {
  return ch >= 'A' && ch <= 'Z';
}

function isLowerCaseLetter(ch        )          {
  return ch >= 'a' && ch <= 'z';
}

function hasCompactPattern(raw        )          {
  if (raw.trim().length === 0) return false;
  return raw.split('\n').some((rawLine        )          => {
    const line = rawLine.trim();
    return line.length >= 4 && !isStructuredAnalysisLine(line) && (
      findBestCompactOptionRun(protectImageMarkers(line).text) !== null ||
      INLINE_ANSWER_REGEX.test(line) ||
      INLINE_ANALYSIS_REGEX.test(line)
    );
  });
}

function hasCompactOptionSequence(line        )          {
  if (line.trim().length === 0 || isStructuredAnalysisLine(line)) return false;
  return findBestCompactOptionRun(protectImageMarkers(line.trim()).text) !== null;
}

// 返回紧凑选项组中实际识别到的字母（去重保序，对应 Kotlin LinkedHashSet）
function compactOptionKeys(raw        )           {
  if (raw.trim().length === 0) return [];
  const keys           = [];
  for (const rawLine of raw.split('\n')) {
    const line = rawLine.trim();
    if (line.length === 0 || isStructuredAnalysisLine(line)) continue;
    const run = findBestCompactOptionRun(protectImageMarkers(line).text);
    if (run === null) continue;
    for (const marker of run) {
      const upper = marker.key.toUpperCase();
      if (!keys.includes(upper)) keys.push(upper);
    }
  }
  return keys;
}

// 标准格式只认行首独立选项；英文缩写如 E.U / D.H. 不算。
function isStandardOptionLine(line        )          {
  const normalized = line.replace(/^\s+/, '');
  const marker = findLeadingMarker(normalized);
  if (marker === null) return false;
  return !looksLikeDottedAbbreviation(normalized, marker) &&
    !looksLikeLeadingCodeOption(normalized, marker.markerStart, marker.contentStart);
}

function repair(raw        )         {
  if (raw.trim().length === 0) return raw;
  if (!hasCompactPattern(raw)) return raw;
  const out           = [];
  for (const line of raw.split('\n')) {
    for (const repairedLine of repairLine(line).split('\n')) {
      out.push(repairedLine);
    }
  }
  return out.join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function repairLine(rawLine        )         {
  const original = rawLine.replace(/\s+$/, '');
  if (original.trim().length === 0 || isStructuredAnalysisLine(original)) return original;

  const protectedText = protectImageMarkers(original);
  const optionRun = findBestCompactOptionRun(protectedText.text);
  let repaired = optionRun === null ? protectedText.text : splitByOptionRun(protectedText.text, optionRun);

  // 答案、解析粘在题干或最后一个选项后时再做轻量换行。
  repaired = repaired
    .replace(/[ \t]+([【\[]?\s*(?:答案|正确答案|参考答案|标准答案)\s*[:：])/g, '\n$1')
    .replace(/[ \t]+([【\[]?\s*(?:解析|答案解析|说明)\s*[:：])/g, '\n$1');

  return restoreImageMarkers(repaired, protectedText);
}

function splitByOptionRun(line        , markers                )         {
  const pieces           = [];
  const prefix = line.substring(0, markers[0].markerStart).trim();
  if (prefix.length > 0) pieces.push(prefix);

  for (let index = 0; index < markers.length; index++) {
    const marker = markers[index];
    const next = markers[index + 1];
    const end = next !== undefined ? next.markerStart : line.length;
    const optionChunk = line.substring(marker.markerStart, end).trim();
    if (optionChunk.length > 0) pieces.push(optionChunk);
  }
  return pieces.join('\n');
}

function compareRuns(a                , b                )         {
  if (a.length !== b.length) return a.length - b.length;
  const aStartsA = a[0].key.toUpperCase() === 'A' ? 1 : 0;
  const bStartsB = b[0].key.toUpperCase() === 'A' ? 1 : 0;
  if (aStartsA !== bStartsB) return aStartsA - bStartsB;
  return (-a[0].markerStart) - (-b[0].markerStart);
}

function findBestCompactOptionRun(line        )                        {
  const candidates = findCandidateMarkers(line);
  if (candidates.length < 2) return null;

  const runs                   = [];
  for (let startIndex = 0; startIndex < candidates.length; startIndex++) {
    const run                 = [candidates[startIndex]];
    let expected = keyIndex(candidates[startIndex].key) + 1;
    let cursor = startIndex + 1;
    while (cursor < candidates.length && expected >= 1 && expected <= 6) {
      const candidate = candidates[cursor];
      const index = keyIndex(candidate.key);
      if (index === expected) {
        run.push(candidate);
        expected += 1;
        cursor += 1;
      } else {
        break;
      }
    }
    if (isValidCompactRun(line, run)) runs.push(run);
  }

  if (runs.length === 0) return null;
  let best = runs[0];
  for (const run of runs) {
    if (compareRuns(run, best) > 0) best = run;
  }
  return best;
}

function isValidCompactRun(line        , run                )          {
  if (run.length < 2) return false;
  const first = run[0];
  const prefix = line.substring(0, first.markerStart).trim();

  // 题干后同行选项必须从 A 开始；从 B/C 开始只允许该行本身就是选项续行。
  if (prefix.length > 0 && first.key.toUpperCase() !== 'A') return false;
  if (first.joinedInsideAsciiWord) return false;

  let codeLikeChunks = 0;
  for (const marker of run) {
    let end = line.length;
    for (const other of run) {
      if (other.markerStart > marker.markerStart) {
        end = other.markerStart;
        break;
      }
    }
    if (looksLikeCodeOptionChunk(line, marker.markerStart, marker.contentStart, end)) {
      codeLikeChunks += 1;
    }
  }
  if (codeLikeChunks >= 2) return false;

  for (let index = 0; index < run.length; index++) {
    const marker = run[index];
    if (marker.joinedInsideAsciiWord && index === 0) return false;
    const next = run[index + 1];
    const end = next !== undefined ? next.markerStart : line.length;
    const content = line.substring(marker.contentStart, end)
      .trim()
      .replace(/^[;；]+/, '')
      .replace(/[;；]+$/, '')
      .trim();
    if (content.length === 0) return false;
  }
  return true;
}

function findCandidateMarkers(line        )                 {
  const markers                 = [];

  PUNCTUATED_MARKER_REGEX.lastIndex = 0;
  let m                        ;
  while ((m = PUNCTUATED_MARKER_REGEX.exec(line)) !== null) {
    const key = m[1];
    if (key === undefined) continue;
    // 捕获组为匹配的第一个字符，组起点即 m.index
    const start = m.index;
    const marker = new OptionMarker(key, start, m.index + m[0].length, isJoinedInsideAsciiWord(line, start));
    if (
      !isIndexInStringOrComment(line, marker.markerStart) &&
      isCandidateBoundaryAllowed(line, marker) &&
      !looksLikeDottedAbbreviation(line, marker) &&
      !looksLikeLeadingCodeOption(line, marker.markerStart, marker.contentStart)
    ) {
      markers.push(marker);
    }
  }

  BRACKET_MARKER_REGEX.lastIndex = 0;
  while ((m = BRACKET_MARKER_REGEX.exec(line)) !== null) {
    const key = m[1];
    if (key === undefined) continue;
    // 组起点 = 匹配起点 + 组前缀（开括号 + \s*）长度；m[0] 中仅出现一次组字符
    const start = m.index;
    const marker = new OptionMarker(key, start, m.index + m[0].length, false);
    if (
      !isIndexInStringOrComment(line, marker.markerStart) &&
      isCandidateBoundaryAllowed(line, marker) &&
      !looksLikeLeadingCodeOption(line, marker.markerStart, marker.contentStart)
    ) {
      markers.push(marker);
    }
  }

  const seen = new Set        ();
  const distinct                 = [];
  for (const marker of markers) {
    const dedupeKey = `${marker.markerStart}:${marker.key.toUpperCase()}`;
    if (!seen.has(dedupeKey)) {
      seen.add(dedupeKey);
      distinct.push(marker);
    }
  }
  distinct.sort((a              , b              )         => a.markerStart - b.markerStart);
  return distinct;
}

function findLeadingMarker(line        )                      {
  const punctMatch = PUNCTUATED_MARKER_FIRST.exec(line);
  if (punctMatch !== null && punctMatch.index === 0 && punctMatch[1] !== undefined) {
    return new OptionMarker(punctMatch[1], 0, punctMatch[0].length);
  }
  const bracketMatch = BRACKET_MARKER_FIRST.exec(line);
  if (bracketMatch !== null && bracketMatch.index === 0 && bracketMatch[1] !== undefined) {
    return new OptionMarker(bracketMatch[1], 0, bracketMatch[0].length);
  }
  return null;
}

function isCandidateBoundaryAllowed(line        , marker              )          {
  if (marker.markerStart === 0) return true;
  const previous = marker.markerStart - 1 < line.length ? line.charAt(marker.markerStart - 1) : null;
  if (previous === null) return true;
  if (previous === '_') return false;
  // DOCX/OCR 常见为 “A.182B.242C.36 D.72”。数字后的大写 B/C/D
  // 只能作为从 A 开始的连续选项组后续标记参与校验，不能单独触发修复。
  if (/[0-9]/.test(previous)) return isUpperCaseLetter(marker.key);

  const keyIsLowercase = isLowerCaseLetter(marker.key);
  if (keyIsLowercase && isAsciiLetter(previous)) return false;

  // 大写粘连标记（A.oneB.two）只作为连续选项组中的后续项保留。
  if (isAsciiLetter(previous) && isUpperCaseLetter(marker.key)) return true;

  return true;
}

function isJoinedInsideAsciiWord(line        , markerStart        )          {
  if (markerStart <= 0) return false;
  return isAsciiLetter(line.charAt(markerStart - 1));
}

function looksLikeDottedAbbreviation(line        , marker              )          {
  const markerText = line.substring(marker.markerStart, marker.contentStart);
  if (!markerText.includes('.') && !markerText.includes('．')) return false;

  const next = marker.contentStart < line.length ? line.charAt(marker.contentStart) : null;
  if (next === null || !isAsciiLetter(next)) return false;
  const nextNext = marker.contentStart + 1 < line.length ? line.charAt(marker.contentStart + 1) : null;

  // e.g. / D.H. / U.S. 这类连续字母点号。
  if (nextNext === '.' || nextNext === '．') return true;

  // E.U / U.S 这类大写缩写，第二个字母后直接结束、空格或标点。
  if (isUpperCaseLetter(next) &&
    (nextNext === null || /\s/.test(nextNext) || ABBREVIATION_TAIL_PUNCTUATION.includes(nextNext))) {
    return true;
  }
  return false;
}

function protectImageMarkers(line        )                {
  const ranges = markerRangesIn(line);
  if (ranges.length === 0) return new ProtectedText(line, new Map                ());
  const replacements = new Map                ();
  let builder = '';
  let cursor = 0;
  for (let index = 0; index < ranges.length; index++) {
    const range = ranges[index];
    if (range[0] < cursor) continue;
    builder += line.substring(cursor, range[0]);
    const token = `@@MISAKA_IMG_MARKER_${index}@@`;
    replacements.set(token, line.substring(range[0], range[1] + 1));
    builder += token;
    cursor = range[1] + 1;
  }
  if (cursor < line.length) builder += line.substring(cursor);
  return new ProtectedText(builder, replacements);
}

function restoreImageMarkers(text        , protectedText               )         {
  let restored = text;
  protectedText.replacements.forEach((marker        , token        )       => {
    restored = restored.split(token).join(marker);
  });
  return restored;
}

function keyIndex(key        )         {
  return key.toUpperCase().charCodeAt(0) - 'A'.charCodeAt(0);
}

exports.hasCompactPattern = hasCompactPattern;
exports.hasCompactOptionSequence = hasCompactOptionSequence;
exports.compactOptionKeys = compactOptionKeys;
exports.isStandardOptionLine = isStandardOptionLine;
exports.repair = repair;
  };
  __factories["importer/parser/DualFileMerger"] = function(__req, exports) {
/**
 * 双文件合并 — 1:1 移植自 Android DualFileMerger.kt。
 * used 集合用值键（对应 Kotlin data class equals）而非对象身份。
 */
const { Question, QuestionType } = __req("../../domain/Models");
const { ImportWarning, WarningLevel } = __req("../model/ImportModels");
const { cloneQuestion, countExplicitBlanks, splitReliableParts, withBlankAnswers } = __req("../model/MultiBlankSupport");
const { score } = __req("../score/ImportStrategyScorer");
const { validate } = __req("../validate/ImportValidator");
const { ParsedAnswerEntry } = __req("./AnswerParser");
const { normalizeChapter } = __req("./ChapterScopeParser");

class MergeResult {
  questions            ;
  warnings                 ;
  name        ;
  constructor(questions            , warnings                 , name        ) {
    this.questions = questions;
    this.warnings = warnings;
    this.name = name;
  }
}

// 对应 Kotlin data class ParsedAnswerEntry 的 equals：按全部字段值判等
function entryKey(entry                   )         {
  return JSON.stringify([entry.number, entry.answer, entry.analysis, entry.type, entry.category, entry.sequence]);
}

function firstByNumber(answers                     )                                 {
  const map = new Map                           ();
  for (const entry of answers) {
    if (!map.has(entry.number)) {
      map.set(entry.number, entry);
    }
  }
  return map;
}

function mergeAuto(questions            , answers                     )              {
  const candidates = [
    mergeByNumber(questions, answers),
    mergeByTypeAndNumber(questions, answers),
    mergeByChapterAndNumber(questions, answers),
    mergeBySequence(questions, answers)
  ];
  let best = candidates[0];
  let bestScore = Number.MIN_SAFE_INTEGER;
  for (const candidate of candidates) {
    const validation = validate(candidate.questions);
    const candidateScore = score(candidate.questions, validation.concat(candidate.warnings));
    if (candidateScore > bestScore) {
      bestScore = candidateScore;
      best = candidate;
    }
  }
  return best;
}

function mergeByNumber(questions            , answers                     )              {
  const answerMap = firstByNumber(answers);
  const used = new Set        ();
  const warnings                  = [];

  const mergedQuestions = questions.map((question          )           => {
    const matched = answerMap.get(question.number) ?? null;
    if (matched === null) {
      warnings.push(new ImportWarning(WarningLevel.WARNING, question.number, '未匹配到对应答案'));
      return question;
    }
    used.add(entryKey(matched));
    return applyAnswer(question, matched, warnings);
  });

  for (const entry of answers) {
    if (!used.has(entryKey(entry))) {
      warnings.push(new ImportWarning(WarningLevel.WARNING, entry.number, '答案文件中存在未匹配题号'));
    }
  }

  return new MergeResult(mergedQuestions, warnings, '按全局题号合并');
}

function mergeByTypeAndNumber(questions            , answers                     )              {
  const typedAnswers = answers.filter((a                   )          => a.type !== null);
  if (typedAnswers.length === 0) {
    const fallback = mergeByNumber(questions, answers);
    return new MergeResult(fallback.questions, fallback.warnings, '按题型分组题号合并');
  }

  const answerMap = new Map                           ();
  for (const entry of typedAnswers) {
    const key = `${entry.type ?? QuestionType.SINGLE}#${entry.number}`;
    if (!answerMap.has(key)) {
      answerMap.set(key, entry);
    }
  }
  const used = new Set        ();
  const warnings                  = [];

  const mergedQuestions = questions.map((question          )           => {
    const matched = answerMap.get(`${question.type}#${question.number}`) ?? null;
    if (matched === null) {
      warnings.push(new ImportWarning(WarningLevel.WARNING, question.number, '未在对应题型分组中匹配到答案'));
      return question;
    }
    used.add(entryKey(matched));
    return applyAnswer(question, matched, warnings);
  });

  for (const entry of typedAnswers) {
    if (!used.has(entryKey(entry))) {
      warnings.push(new ImportWarning(WarningLevel.WARNING, entry.number, '分组答案中存在未匹配题号'));
    }
  }
  return new MergeResult(mergedQuestions, warnings, '按题型分组题号合并');
}

function mergeByChapterAndNumber(questions            , answers                     )              {
  const answerGroups = new Map                             ();
  for (const entry of answers) {
    if (entry.category.trim().length === 0) continue;
    const key = normalizeChapter(entry.category);
    if (key.trim().length === 0) continue;
    const group = answerGroups.get(key);
    if (group !== undefined) {
      group.push(entry);
    } else {
      answerGroups.set(key, [entry]);
    }
  }
  if (answerGroups.size < 2) {
    const fallback = mergeByNumber(questions, answers);
    return new MergeResult(fallback.questions, fallback.warnings, '按章节顺序题号合并');
  }

  const questionGroups = splitQuestionsByNumberRestart(questions);
  if (questionGroups.length < 2) {
    const fallback = mergeByNumber(questions, answers);
    return new MergeResult(fallback.questions, fallback.warnings, '按章节顺序题号合并');
  }

  const used = new Set        ();
  const warnings                  = [];
  let matchedCount = 0;
  const answerGroupList = Array.from(answerGroups.values());
  const pairCount = Math.min(questionGroups.length, answerGroupList.length);
  const mergedQuestions             = [];

  for (let pairIndex = 0; pairIndex < pairCount; pairIndex++) {
    const questionGroup = questionGroups[pairIndex];
    const answerGroup = answerGroupList[pairIndex];
    const answerMap = new Map                           ();
    const fallbackAnswerMap = new Map                           ();
    for (const entry of answerGroup) {
      const key = `${entry.type ?? ''}#${entry.number}`;
      if (!answerMap.has(key)) answerMap.set(key, entry);
      const fallbackKey = `#${entry.number}`;
      if (!fallbackAnswerMap.has(fallbackKey)) fallbackAnswerMap.set(fallbackKey, entry);
    }
    for (const question of questionGroup) {
      const matched = answerMap.get(`${question.type}#${question.number}`) ??
        fallbackAnswerMap.get(`#${question.number}`) ?? null;
      if (matched === null) {
        warnings.push(new ImportWarning(WarningLevel.WARNING, question.number, '未在对应章节中匹配到答案'));
        mergedQuestions.push(question);
      } else {
        matchedCount += 1;
        used.add(entryKey(matched));
        mergedQuestions.push(applyAnswer(question, matched, warnings));
      }
    }
  }

  if (questionGroups.length > pairCount) {
    for (const question of questionGroups.slice(pairCount).flat()) {
      warnings.push(new ImportWarning(WarningLevel.WARNING, question.number, '题目章节多于答案章节，未匹配到对应答案'));
      mergedQuestions.push(question);
    }
  }
  if (answerGroups.size > pairCount) {
    warnings.push(new ImportWarning(WarningLevel.WARNING, null, '答案章节多于题目章节，已忽略多余章节答案'));
  }
  for (const entry of answers) {
    if (entry.category.trim().length > 0 && !used.has(entryKey(entry))) {
      warnings.push(new ImportWarning(WarningLevel.WARNING, entry.number, '章节答案中存在未匹配题号'));
    }
  }
  if (matchedCount < 5) {
    warnings.push(new ImportWarning(WarningLevel.WARNING, null, '章节答案匹配数量不足，建议改用标准答案表或检查章节标题'));
  }
  return new MergeResult(mergedQuestions, warnings, '按章节顺序题号合并');
}

function splitQuestionsByNumberRestart(questions            )               {
  if (questions.length === 0) return [];
  const groups               = [];
  let current             = [];
  for (const question of questions) {
    const number = question.number.trim().length > 0 && /^\d+$/.test(question.number.trim())
      ? parseInt(question.number.trim(), 10)
      : null;
    if (current.length > 0 && number === 1) {
      groups.push(current);
      current = [];
    }
    current.push(question);
  }
  if (current.length > 0) groups.push(current);
  return groups;
}

function mergeBySequence(questions            , answers                     )              {
  const warnings                  = [];
  const mergedQuestions = questions.map((question          , index        )           => {
    const matched = index < answers.length ? answers[index] : null;
    if (matched === null) {
      warnings.push(new ImportWarning(WarningLevel.WARNING, question.number, '按顺序未匹配到答案'));
      return question;
    }
    return applyAnswer(question, matched, warnings);
  });
  if (answers.length > questions.length) {
    warnings.push(new ImportWarning(WarningLevel.WARNING, null, '答案数量多于题目数量，已忽略多余答案'));
  }
  return new MergeResult(mergedQuestions, warnings, '按顺序合并');
}

function applyAnswer(question          , entry                   , warnings                 )           {
  if (question.type === QuestionType.BLANK) {
    let blankCount = question.blankAnswers.length > 1 ? question.blankAnswers.length : null;
    if (blankCount === null) {
      const detected = countExplicitBlanks(question.question);
      blankCount = detected > 1 ? detected : null;
    }
    if (blankCount !== null && question.answer.length === 0) {
      const rawAnswer = entry.answer.join('；');
      const parts = splitReliableParts(rawAnswer, blankCount);
      if (parts !== null) {
        const groups = parts.map((p        )           => [p]);
        const merged = withBlankAnswers(question, groups);
        merged.analysis = question.analysis.trim().length > 0 ? question.analysis : entry.analysis;
        return merged;
      }
      warnings.push(new ImportWarning(
        WarningLevel.WARNING,
        question.number,
        `检测到${blankCount}个题空，答案数量无法对应，请人工核对`
      ));
    }
  }

  const mergedAnswer = question.answer.length > 0
    ? question.answer
    : normalizeAnswerForQuestion(question, entry.answer);
  const mergedType = normalizeTypeAfterMerge(question, mergedAnswer);
  if (mergedType !== question.type) {
    warnings.push(new ImportWarning(WarningLevel.WARNING, question.number, '题型根据多答案由单选修正为多选'));
  }
  const result = cloneQuestion(question);
  result.type = mergedType;
  result.answer = mergedAnswer;
  result.analysis = question.analysis.trim().length > 0 ? question.analysis : entry.analysis;
  return result;
}

function normalizeTypeAfterMerge(question          , answer          )         {
  return question.type === QuestionType.SINGLE && answer.length > 1 ? QuestionType.MULTIPLE : question.type;
}

function normalizeAnswerForQuestion(question          , answer          )           {
  if (answer.length === 0) return [];
  if (question.type === QuestionType.JUDGE) {
    const first = answer[0].trim();
    if (['正确', '对', '是', '√', 'T', 'TRUE'].includes(first)) return ['A'];
    if (['错误', '错', '否', '×', 'F', 'FALSE'].includes(first)) return ['B'];
    return answer;
  }
  return answer;
}

exports.mergeAuto = mergeAuto;
exports.mergeByNumber = mergeByNumber;
exports.mergeByTypeAndNumber = mergeByTypeAndNumber;
exports.mergeByChapterAndNumber = mergeByChapterAndNumber;
exports.mergeBySequence = mergeBySequence;
exports.MergeResult = MergeResult;
  };
  __factories["importer/parser/ExcelQuestionTableParser"] = function(__req, exports) {
/**
 * 表格题库解析 — 1:1 移植自 Android ExcelQuestionTableParser.kt。
 * 输入为 TextImportDecoder 转出的分隔符纯文本（XLSX/CSV）。
 */
const { Question, QuestionType, Option } = __req("../../domain/Models");
const { isJudgeOptionPair, shouldInferJudgeFromBinaryOptions } = __req("./ParserUtils");
const { parseTypeLabel } = __req("./QuestionTypeLabelParser");
const { parseObjectiveAnswers, isJudgeAnswerText, parseTextAnswer } = __req("./AnswerParser");
const { extractMultiBlank } = __req("./MultiBlankQuestionParser");

const MAX_HEADER_SCAN_ROWS = 12;
const COMBINED_OPTION_MARKER_REGEX = /(?:^|[\n;；\s])([A-Ga-g])\s*[.、．:：)）]\s*/g;
const JUDGE_TRUE_ANSWER_REGEX = /^(对|正确|是|√|true|t)$/i;
const JUDGE_FALSE_ANSWER_REGEX = /^(错|错误|否|×|x|false|f)$/i;
const OPTION_COLUMN_KEY_A_REGEX = /^(?:选项)?([a-g])(?:选项|项)?$/;
const OPTION_COLUMN_KEY_B_REGEX = /^(?:option|choice)([a-g])$/;
const OPTION_ANALYSIS_HEADER_REGEX = /^([a-g])项解析$/;
const HEADER_NOISE_REGEX = /[\s_\-—－:：.．()（）\[\]【】]/g;

const NUMBER_HEADERS = ['序号', '题号', '编号', 'no', 'number', 'id', 'index'];
const TYPE_HEADERS = ['题型', '类型', '题目类型', '试题类型', 'questiontype', 'type'];
const STEM_HEADERS = ['题干', '题目', '问题', '试题', '试题内容', '题目内容', '内容', 'question', 'stem', 'title'];
const COMBINED_OPTION_HEADERS = ['选项', '选项内容', '备选项', '候选项', 'choices', 'options', 'choice', 'option'];
const ANSWER_HEADERS = ['答案', '正确答案', '标准答案', '参考答案', '正确选项', 'answer', 'answers', 'correctanswer'];
const ANALYSIS_HEADERS = ['解析', '答案解析', '试题解析', '说明', '解释', 'analysis', 'explanation', 'reason'];
const CATEGORY_HEADERS = ['分类', '章节', '知识点', '标签', '科目', '目录', 'category', 'tag', 'chapter', 'subject'];
const SCORE_HEADERS = ['分值', '分数', '得分', 'score', 'point', 'points'];
const BLANK_HINTS = ['填空', '填入', '补全', '空白处', '____', '()', '（）'];

class HeaderMapping {
  headerIndex        ;
  numberColumn               ;
  typeColumn               ;
  stemColumn        ;
  optionColumns                     ;
  optionAnalysisColumns                     ;
  combinedOptionsColumn               ;
  answerColumn               ;
  analysisColumn               ;
  categoryColumn               ;
  scoreColumn               ;
  constructor(
    headerIndex        ,
    numberColumn               ,
    typeColumn               ,
    stemColumn        ,
    optionColumns                     ,
    optionAnalysisColumns                     ,
    combinedOptionsColumn               ,
    answerColumn               ,
    analysisColumn               ,
    categoryColumn               ,
    scoreColumn               
  ) {
    this.headerIndex = headerIndex;
    this.numberColumn = numberColumn;
    this.typeColumn = typeColumn;
    this.stemColumn = stemColumn;
    this.optionColumns = optionColumns;
    this.optionAnalysisColumns = optionAnalysisColumns;
    this.combinedOptionsColumn = combinedOptionsColumn;
    this.answerColumn = answerColumn;
    this.analysisColumn = analysisColumn;
    this.categoryColumn = categoryColumn;
    this.scoreColumn = scoreColumn;
  }
}

let nextExcelQuestionId = 0;

function cell(row          , index        )         {
  return index >= 0 && index < row.length ? row[index] : '';
}

function toDoubleOrNull(raw        )                {
  const clean = raw.trim();
  if (!/^[+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(clean)) return null;
  return parseFloat(clean);
}

function parseExcelTable(text        )             {
  const rows = parseDelimitedRows(text)
    .map((row          )           => row.map((c        )         => cleanupCell(c)))
    .filter((row          )          => row.some((c        )          => c.trim().length > 0));
  if (rows.length < 2) return [];

  const questions             = [];
  let searchStart = 0;
  let fallbackNumber = 1;

  while (searchStart < rows.length) {
    const localMapping = findHeaderMapping(rows.slice(searchStart));
    if (localMapping === null) break;
    const mapping = new HeaderMapping(
      localMapping.headerIndex + searchStart,
      localMapping.numberColumn,
      localMapping.typeColumn,
      localMapping.stemColumn,
      localMapping.optionColumns,
      localMapping.optionAnalysisColumns,
      localMapping.combinedOptionsColumn,
      localMapping.answerColumn,
      localMapping.analysisColumn,
      localMapping.categoryColumn,
      localMapping.scoreColumn
    );
    let rowIndex = mapping.headerIndex + 1;
    while (rowIndex < rows.length) {
      const nextMapping = buildHeaderMapping(rows[rowIndex], rowIndex);
      if (nextMapping !== null) break;
      const row = rows[rowIndex];
      if (!isIgnorableRow(row)) {
        const question = parseQuestionRow(row, mapping, fallbackNumber);
        if (question !== null) {
          questions.push(question);
          fallbackNumber += 1;
        }
      }
      rowIndex += 1;
    }
    searchStart = Math.max(rowIndex, mapping.headerIndex + 1);
  }

  return questions;
}

function parseQuestionRow(row          , mapping               , fallbackNumber        )                  {
  const stem = cell(row, mapping.stemColumn).trim();
  if (stem.length === 0 || isRepeatedHeaderRow(row, mapping)) return null;

  const rawType = mapping.typeColumn !== null ? cell(row, mapping.typeColumn) : '';
  const explicitType = parseQuestionType(rawType);
  const numberCell = mapping.numberColumn !== null ? cell(row, mapping.numberColumn).trim() : '';
  const number = numberCell.length > 0 ? numberCell : fallbackNumber.toString();
  const category = mapping.categoryColumn !== null ? cell(row, mapping.categoryColumn).trim() : '';
  const analysis = mapping.analysisColumn !== null ? cell(row, mapping.analysisColumn).trim() : '';
  const rawAnswer = mapping.answerColumn !== null ? cell(row, mapping.answerColumn).trim() : '';
  const score = mapping.scoreColumn !== null ? toDoubleOrNull(cell(row, mapping.scoreColumn)) : null;

  const optionMap = new Map                ();
  const sortedKeys = Array.from(mapping.optionColumns.keys()).sort();
  for (const key of sortedKeys) {
    const index = mapping.optionColumns.get(key);
    if (index === undefined) continue;
    const text = cleanupOptionText(cell(row, index), key);
    if (text.length > 0) optionMap.set(key, text);
  }
  if (mapping.combinedOptionsColumn !== null) {
    for (const option of parseCombinedOptions(cell(row, mapping.combinedOptionsColumn))) {
      if (!optionMap.has(option.key)) {
        optionMap.set(option.key, option.text);
      }
    }
  }
  const options           = [];
  optionMap.forEach((value        , key        )       => {
    options.push(new Option(key, value));
  });
  const type = inferQuestionType(explicitType, stem, options, rawAnswer);
  if (type === QuestionType.SINGLE || type === QuestionType.MULTIPLE) {
    for (const option of options) {
      const column = mapping.optionAnalysisColumns.get(option.key);
      if (column !== undefined) option.analysis = cell(row, column).trim();
    }
  }
  const normalizedOptions = normalizeOptionsForType(options, type);
  const answer = normalizeAnswer(rawAnswer, type);
  const multiBlank = extractMultiBlank(stem, type, normalizedOptions, rawAnswer, answer);

  nextExcelQuestionId += 1;
  const question = new Question(`xq-${nextExcelQuestionId}`, type, multiBlank.questionText);
  question.number = cleanupNumber(number);
  question.options = normalizedOptions;
  question.answer = multiBlank.answer;
  question.blankAnswers = multiBlank.blankAnswers;
  question.analysis = analysis;
  question.category = category;
  question.score = score;
  question.warnings = multiBlank.warnings;
  return question;
}

function findHeaderMapping(rows            )                       {
  const scanCount = Math.min(rows.length, MAX_HEADER_SCAN_ROWS);
  for (let index = 0; index < scanCount; index++) {
    const mapping = buildHeaderMapping(rows[index], index);
    if (mapping !== null) return mapping;
  }
  return null;
}

function buildHeaderMapping(header          , headerIndex        )                       {
  let numberColumn                = null;
  let typeColumn                = null;
  let stemColumn                = null;
  let combinedOptionsColumn                = null;
  let answerColumn                = null;
  let analysisColumn                = null;
  let categoryColumn                = null;
  let scoreColumn                = null;
  const optionColumns = new Map                ();
  const optionAnalysisColumns = new Map                ();

  for (let index = 0; index < header.length; index++) {
    const normalized = normalizeHeader(header[index]);
    if (normalized.length === 0) continue;

    const optionKey = optionColumnKey(normalized);
    const optionAnalysis = OPTION_ANALYSIS_HEADER_REGEX.exec(normalized);
    if (optionKey !== null) {
      optionColumns.set(optionKey, index);
    } else if (optionAnalysis !== null) {
      optionAnalysisColumns.set(optionAnalysis[1].toUpperCase(), index);
    } else if (numberColumn === null && NUMBER_HEADERS.includes(normalized)) {
      numberColumn = index;
    } else if (typeColumn === null && TYPE_HEADERS.includes(normalized)) {
      typeColumn = index;
    } else if (stemColumn === null && STEM_HEADERS.includes(normalized)) {
      stemColumn = index;
    } else if (combinedOptionsColumn === null && COMBINED_OPTION_HEADERS.includes(normalized)) {
      combinedOptionsColumn = index;
    } else if (answerColumn === null && ANSWER_HEADERS.includes(normalized)) {
      answerColumn = index;
    } else if (normalized === '总解析' || (analysisColumn === null && ANALYSIS_HEADERS.includes(normalized))) {
      analysisColumn = index;
    } else if (categoryColumn === null && CATEGORY_HEADERS.includes(normalized)) {
      categoryColumn = index;
    } else if (scoreColumn === null && SCORE_HEADERS.includes(normalized)) {
      scoreColumn = index;
    }
  }

  if (stemColumn === null) return null;
  const hasAnswer = answerColumn !== null;
  const hasOptions = optionColumns.size > 0 || combinedOptionsColumn !== null;
  const hasTypeOrAnalysis = typeColumn !== null || analysisColumn !== null;
  if (!hasAnswer && !hasOptions && !hasTypeOrAnalysis) return null;

  return new HeaderMapping(
    headerIndex,
    numberColumn,
    typeColumn,
    stemColumn,
    optionColumns,
    optionAnalysisColumns,
    combinedOptionsColumn,
    answerColumn,
    analysisColumn,
    categoryColumn,
    scoreColumn
  );
}

function parseDelimitedRows(text        )             {
  return text.split('\n')
    .map((line        )         => line.replace(/\s+$/, ''))
    .filter((line        )          => line.trim().length > 0)
    .map((line        )           => {
      if (line.includes('\t')) return splitTabLine(line);
      if (looksLikeCsvLine(line)) return parseCsvLine(line);
      return line.split(/\s{2,}/);
    });
}

function splitTabLine(line        )           {
  return line.split('\t');
}

function looksLikeCsvLine(line        )          {
  if (!line.includes(',')) return false;
  let commaCount = 0;
  let chineseCommaCount = 0;
  for (const ch of line) {
    if (ch === ',') commaCount += 1;
    if (ch === '，') chineseCommaCount += 1;
  }
  return commaCount >= chineseCommaCount && commaCount >= 2;
}

function parseCsvLine(line        )           {
  const cells           = [];
  let current = '';
  let inQuotes = false;
  let index = 0;
  while (index < line.length) {
    const ch = line.charAt(index);
    if (ch === '"' && inQuotes && line.charAt(index + 1) === '"') {
      current += '"';
      index += 1;
    } else if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === ',' && !inQuotes) {
      cells.push(current);
      current = '';
    } else {
      current += ch;
    }
    index += 1;
  }
  cells.push(current);
  return cells;
}

function cleanupCell(raw        )         {
  let value = raw.trim();
  if (value.length > 1 && value.startsWith('"') && value.endsWith('"')) {
    value = value.substring(1, value.length - 1);
  }
  return value.split('\\n').join('\n')
    .split('_x000D_').join('\n')
    .trim();
}

function cleanupOptionText(raw        , key        )         {
  return raw.trim()
    .replace(new RegExp(`^${key}\\s*[.、．:：)）]\\s*`, 'i'), '')
    .trim();
}

function parseCombinedOptions(raw        )           {
  const text = raw.trim();
  if (text.length === 0) return [];
  const matches                    = [];
  COMBINED_OPTION_MARKER_REGEX.lastIndex = 0;
  let m                        ;
  while ((m = COMBINED_OPTION_MARKER_REGEX.exec(text)) !== null) {
    matches.push(m);
  }
  if (matches.length === 0) return [];

  const out           = [];
  const seenKeys = new Set        ();
  for (let index = 0; index < matches.length; index++) {
    const match = matches[index];
    const key = (match[1] ?? '').toUpperCase();
    const start = match.index + match[0].length;
    const nextMatch = index + 1 < matches.length ? matches[index + 1] : null;
    const end = nextMatch !== null ? nextMatch.index : text.length;
    const value = text.substring(start, end)
      .trim()
      .replace(/^[;；]+/, '')
      .replace(/[;；]+$/, '')
      .trim();
    if (value.length > 0 && !seenKeys.has(key)) {
      seenKeys.add(key);
      out.push(new Option(key, value));
    }
  }
  return out;
}

function parseQuestionType(raw        )                {
  const text = raw.trim();
  if (text.length === 0) return null;
  const label = parseTypeLabel(text);
  if (label !== null) return label;
  const normalized = normalizeHeader(text);
  if (['single', 'singlechoice', 'danxuan', '单选', '单项选择'].includes(normalized)) return QuestionType.SINGLE;
  if (['multiple', 'multiplechoice', 'duoxuan', '多选', '多项选择', '不定项'].includes(normalized)) return QuestionType.MULTIPLE;
  if (['judge', 'truefalse', 'tf', '判断', '是非', '对错'].includes(normalized)) return QuestionType.JUDGE;
  if (['blank', 'fillblank', '填空'].includes(normalized)) return QuestionType.BLANK;
  if (['short', 'essay', 'qa', '简答', '问答', '论述'].includes(normalized)) return QuestionType.SHORT;
  return null;
}

function inferQuestionType(
  explicitType               ,
  stem        ,
  options          ,
  answerText        
)         {
  if (explicitType !== null) return explicitType;
  const normalizedAnswer = answerText.trim();
  const optionKeys = options.map((o        )         => o.key.toUpperCase());
  const looksLikeJudgePair = isJudgeOptionPair(optionKeys, options.map((o        )         => o.text));
  if (looksLikeJudgePair && shouldInferJudgeFromBinaryOptions(stem, normalizedAnswer)) return QuestionType.JUDGE;
  if (options.length === 0 && isJudgeAnswerText(normalizedAnswer)) return QuestionType.JUDGE;
  if (options.length > 0) {
    const answers = parseObjectiveAnswers(normalizedAnswer);
    return answers.length > 1 ? QuestionType.MULTIPLE : QuestionType.SINGLE;
  }
  if (BLANK_HINTS.some((h        )          => stem.includes(h))) return QuestionType.BLANK;
  return QuestionType.SHORT;
}

function normalizeOptionsForType(options          , type        )           {
  if (type === QuestionType.JUDGE && options.length === 0) {
    return [new Option('A', '正确'), new Option('B', '错误')];
  }
  const seen = new Set        ();
  const out           = [];
  for (const o of options) {
    if (!seen.has(o.key)) {
      seen.add(o.key);
      out.push(o);
    }
  }
  return out;
}

function normalizeAnswer(raw        , type        )           {
  if (raw.trim().length === 0) return [];
  if (type === QuestionType.SINGLE || type === QuestionType.MULTIPLE) {
    return parseObjectiveAnswers(raw);
  }
  if (type === QuestionType.JUDGE) {
    const parsed = parseObjectiveAnswers(raw);
    if (parsed.length > 0) return parsed;
    if (JUDGE_TRUE_ANSWER_REGEX.test(raw.trim())) return ['A'];
    if (JUDGE_FALSE_ANSWER_REGEX.test(raw.trim())) return ['B'];
    return [];
  }
  return parseTextAnswer(raw);
}

function isRepeatedHeaderRow(row          , mapping               )          {
  const stemHeader = STEM_HEADERS.includes(normalizeHeader(cell(row, mapping.stemColumn)));
  if (!stemHeader) return false;
  const answerHeader = mapping.answerColumn !== null &&
    ANSWER_HEADERS.includes(normalizeHeader(cell(row, mapping.answerColumn)));
  let optionHeader = false;
  mapping.optionColumns.forEach((index        , key        )       => {
    if (optionColumnKey(normalizeHeader(cell(row, index))) === key) {
      optionHeader = true;
    }
  });
  const combinedHeader = mapping.combinedOptionsColumn !== null &&
    COMBINED_OPTION_HEADERS.includes(normalizeHeader(cell(row, mapping.combinedOptionsColumn)));
  return answerHeader || optionHeader || combinedHeader;
}

function isIgnorableRow(row          )          {
  const compact = row.join('').trim();
  if (compact.length === 0) return true;
  return ['合计', '总计', '备注'].includes(compact);
}

function cleanupNumber(raw        )         {
  let value = raw.trim();
  if (value.endsWith('.0')) {
    value = value.substring(0, value.length - 2);
  }
  return value;
}

function normalizeHeader(raw        )         {
  let value = raw.trim().toLowerCase().replace(HEADER_NOISE_REGEX, '');
  value = value.split('ａ').join('a')
    .split('ｂ').join('b')
    .split('ｃ').join('c')
    .split('ｄ').join('d')
    .split('ｅ').join('e')
    .split('ｆ').join('f')
    .split('ｇ').join('g');
  return value;
}

function optionColumnKey(normalizedHeader        )                {
  if (normalizedHeader.length > 8) return null;
  const direct = OPTION_COLUMN_KEY_A_REGEX.exec(normalizedHeader) ??
    OPTION_COLUMN_KEY_B_REGEX.exec(normalizedHeader);
  if (direct === null || direct[1] === undefined) return null;
  return direct[1].toUpperCase();
}

exports.parseExcelTable = parseExcelTable;
  };
  __factories["importer/parser/FullPaperFallbackStrategy"] = function(__req, exports) {
/**
 * 整卷兜底策略 — 1:1 移植自 Android FullPaperFallbackStrategy.kt（含 FullPaperSectionParser）。
 * 仅当文本形似完整公考卷且标准解析答案覆盖率低时启用。
 */
const { Question, QuestionType, Option } = __req("../../domain/Models");
const { parseStandardFirst } = __req("./QuestionParser");
const { parseAnswers, ParsedAnswerEntry } = __req("./AnswerParser");
const { mergeAuto, mergeByNumber, mergeBySequence } = __req("./DualFileMerger");
const { hasCompactOptionSequence } = __req("./CompactQuestionRepair");
const { containsMarker } = __req("../assets/QuestionImageMarker");
const { cloneQuestion } = __req("../model/MultiBlankSupport");

const MODE_QUESTION = 'QUESTION';
const MODE_ANSWER = 'ANSWER';

const PAPER_FRONT_MATTER_REGEX = /^(?:说明\s*[:：]|注意事项|密卷|绝密|祝各位考生|时间[:：]|考试时间[:：]|请仔细阅读|监考老师|请用\s*2B|答题卡|请勿|在考试结束|全部测验到此结束)/;
const ANSWER_HEADING_REGEX = /^(?:答案|答案解析|参考答案|参考答案解析|试题答案|解析|答案及解析|答案与解析)[:：]?$/;
const ANSWER_LIKE_LINE_REGEX = /^\s*(?:第\s*)?\d{1,4}\s*(?:题)?\s*[.、．:：]?\s*(?:[【\[]\s*(?:答案|解析)\s*[】\]]|(?:答案|解析)\s*[:：]|[A-Ga-g](?:\s|$|[\u4e00-\u9fa5]))/i;
const QUESTION_START_REGEX = /^\s*(?:[【\[]\s*)?\d{1,4}(?:\s*[】\]])?\s*[.、．:：)）]?\s*\S+/;
const MATERIAL_INTRO_REGEX = /(根据(?:以下|下列|上述|给定)?(?:资料|材料|图表|统计资料).*回答\s*\d+\s*[~～\-—至到]\s*\d+\s*题)/;
const MATERIAL_INTRO_LINE_REGEX = /^\s*(?:[一二三四五六七八九十0-9]+[、.．:：]\s*)?根据(?:以下|下列|上述|给定)?(?:资料|材料|图表|统计资料).*回答\s*\d{1,4}\s*[~～\-—至到]\s*\d{1,4}\s*题/;
const QUESTION_LIKE_REGEX = /(问|哪|何|多少|几个|几|下列|以下|选择|选出|正确|错误|最|能够|能由|意在|主要|填入|划线|划横线|\?|？|\(\s*\)|（\s*）)/;
const TABLE_ROW_LIKE_REGEX = /^\s*\d+(?:\.\d+)?\s+(?:\d+(?:\.\d+)?\s+){1,}|^\s*\d+(?:\.\d+)?\s*(?:第一|第二|第三|固定资产|社会消费|地方财政|实际利用|进出口|指标|占全国|增长速度|产业产值)/;
const DENSE_NUMBER_SPLIT_REGEX = /(?<!^)(?<![\d.])(\d{1,3}\s*[.、．:：]\s*(?=[\u4e00-\u9fa5]))/g;
const DENSE_OPTION_SPLIT_A_REGEX = /([^\n\s])([A-Ga-g]\s*[.、．:：)）]\s*)/g;
const DENSE_OPTION_SPLIT_B_REGEX = /\s+([A-Ga-g]\s*[.、．:：)）]\s*)/g;
const TABLE_PREFIX_REGEX = /^\d+\s*表\d*/;
const OBJECTIVE_LETTER_REGEX = /^[A-G]$/;
const FRONT_MATTER_CONTAMINATION_REGEX = /(?:^|\s)(?:注意事项|绝密|密卷|祝各位考生|请仔细阅读|监考老师|请用\s*2B|答题卡|考试时间|请勿|考试结束)\s*[:：]?/;
const FRONT_MATTER_SOFT_REGEX = /(?:注意事项|绝密|密卷|祝各位考生|请仔细阅读|监考老师|请用\s*2B|答题卡|考试时间\s*[:：]|请勿|考试结束)/;
const SUBJECTIVE_CATEGORY_REGEX = /(?:简答|填空|问答|论述|主观|案例分析|材料分析)/;
const CHOICE_INTENT_REGEX = /(?:下列|以下).{0,24}(?:哪|正确|错误|不正确|符合)|选择|选出|最(?:合适|符合|恰当)|应(?:选择|选)/;
const SUBJECTIVE_LEAD_REGEX = /^(?:请|试)?(?:分别)?(?:说明|简述|阐述|论述|比较|解释|概述|谈谈|回答|分析)/;
const SUBJECTIVE_PURPOSE_REGEX = /(?:差异|区别|联系|原因|影响|措施|方法|原则|条件|优缺点|意义|作用|过程|依据|适用|如何|为什么|各自|分别)/;
const COMPARISON_REGEX = /(?:有何|有什么).*(?:区别|差异|联系)/;
const MISPARSED_CHOICE_CUE_REGEX = /(?:下列|以下|哪项|哪个|选择|选出|正确|错误|不正确|最合适|最符合)/;

class QuestionSegment {
  index        ;
  category        ;
  text        ;
  constructor(index        , category        , text        ) {
    this.index = index;
    this.category = category;
    this.text = text;
  }
}

class AnswerSegment {
  targetQuestionSegmentIndex               ;
  text        ;
  constructor(targetQuestionSegmentIndex               , text        ) {
    this.targetQuestionSegmentIndex = targetQuestionSegmentIndex;
    this.text = text;
  }
}

class PaperChunk {
  isQuestions         ;
  question                        ;
  answer                      ;
  constructor(isQuestions         , question                        , answer                      ) {
    this.isQuestions = isQuestions;
    this.question = question;
    this.answer = answer;
  }
}

function toIntOrNull(raw        )                {
  const clean = raw.trim();
  if (!/^-?\d+$/.test(clean)) return null;
  return parseInt(clean, 10);
}

function shouldTryFullPaper(text        , standardQuestions            )          {
  if (!looksLikeFullPaper(text)) return false;
  if (standardQuestions.length === 0) return true;

  const answeredCoverage = standardQuestions.filter((q          )          => q.answer.length > 0).length /
    standardQuestions.length;
  const suspiciousQuestionCount = standardQuestions.filter((question          )          => {
    const stem = question.question.substring(0, 40);
    return stem.includes('说明') || stem.includes('绝密') || stem.includes('密卷') || stem.includes('注意事项');
  }).length;
  const suspiciousSubjectiveCount = standardQuestions.filter(looksLikeMisparsedObjectiveQuestion).length;
  return answeredCoverage < 0.85 || suspiciousQuestionCount > 0 || suspiciousSubjectiveCount >= 2;
}

function looksLikeFullPaper(text        )          {
  const lines = text.split('\n').map((l        )         => l.trim()).filter((l        )          => l.length > 0);
  if (lines.length === 0) return false;
  const sectionHits = lines.filter((l        )          => parseExamSection(l) !== null).length;
  const paperSignals = ['说明：', '说明:', '注意事项', '密卷', '绝密', '答题卡', '考试结束']
    .filter((signal        )          => text.includes(signal)).length;
  const answerSignals = lines.filter((l        )          =>
    ANSWER_HEADING_REGEX.test(l) || ANSWER_LIKE_LINE_REGEX.test(l)).length;
  const materialSignals = lines.filter((l        )          => MATERIAL_INTRO_REGEX.test(l)).length;
  return sectionHits >= 2 ||
    (sectionHits >= 1 && answerSignals >= 5) ||
    (paperSignals >= 2 && answerSignals >= 5) ||
    (materialSignals >= 1 && answerSignals >= 5);
}

function parseFullPaper(text        )             {
  const chunks = splitIntoPaperChunks(text);
  if (!chunks.some((c            )          => c.isQuestions)) return [];

  const questionsBySegment = new Map                    ();
  const orderedQuestions             = [];
  for (const chunk of chunks) {
    if (chunk.isQuestions && chunk.question !== null) {
      const segment = chunk.question;
      const parsed = parseStandardFirst(preprocessQuestionSegment(segment.text), null, segment.category, false)
        .map((question          )           => {
          const copy = cloneQuestion(question);
          copy.category = segment.category.length > 0 ? segment.category : question.category;
          return copy;
        })
        .filter(isValidPaperQuestion);
      questionsBySegment.set(segment.index, parsed);
      for (const q of parsed) orderedQuestions.push(q);
    }
  }

  if (orderedQuestions.length === 0) return [];

  const answerSegments                  = [];
  for (const chunk of chunks) {
    if (!chunk.isQuestions && chunk.answer !== null) {
      answerSegments.push(chunk.answer);
    }
  }
  if (answerSegments.length === 0) return normalizeFullPaperQuestions(orderedQuestions);

  let mergedQuestions             = orderedQuestions;
  const globalAnswers                      = [];

  for (const segment of answerSegments) {
    const answers = parseAnswers(segment.text);
    if (answers.length === 0) continue;
    const targetIndex = segment.targetQuestionSegmentIndex;
    const targetQuestions = targetIndex !== null ? questionsBySegment.get(targetIndex) ?? [] : [];

    const shouldMergeGlobally = targetQuestions.length === 0 ||
      answers.length > Math.max(Math.floor(targetQuestions.length * 1.5), 4);
    if (shouldMergeGlobally) {
      for (const a of answers) globalAnswers.push(a);
    } else {
      const mergedSegment = mergeFullPaperSegmentAnswers(targetQuestions, answers);
      mergedQuestions = replaceSegmentQuestions(mergedQuestions, targetQuestions, mergedSegment);
    }
  }

  if (globalAnswers.length > 0) {
    mergedQuestions = mergeAuto(mergedQuestions, globalAnswers).questions;
  }

  return normalizeFullPaperQuestions(mergedQuestions);
}

function splitIntoPaperChunks(text        )               {
  const chunks               = [];
  let mode = MODE_QUESTION;
  let category = '';
  let started = false;
  let segmentIndex = 0;
  let lastQuestionSegmentIndex                = null;
  let buffer           = [];

  const flush = ()       => {
    const body = buffer.join('\n').trim();
    if (body.length === 0) {
      buffer = [];
      return;
    }
    if (mode === MODE_QUESTION) {
      segmentIndex += 1;
      lastQuestionSegmentIndex = segmentIndex;
      chunks.push(new PaperChunk(true, new QuestionSegment(segmentIndex, category, body), null));
    } else {
      chunks.push(new PaperChunk(false, null, new AnswerSegment(lastQuestionSegmentIndex, body)));
    }
    buffer = [];
  };

  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line.length === 0) continue;

    const section = parseExamSection(line);
    if (section !== null) {
      flush();
      started = true;
      mode = MODE_QUESTION;
      category = section;
      continue;
    }

    if (!started) {
      if (PAPER_FRONT_MATTER_REGEX.test(line)) continue;
      if (!QUESTION_START_REGEX.test(line)) continue;
      started = true;
    }

    if (ANSWER_HEADING_REGEX.test(line)) {
      flush();
      mode = MODE_ANSWER;
      continue;
    }

    if (mode === MODE_QUESTION && ANSWER_LIKE_LINE_REGEX.test(line) && buffer.length > 0) {
      const nextWindowQuestionCount = buffer.filter((l        )          => QUESTION_START_REGEX.test(l.trim())).length;
      if (nextWindowQuestionCount >= 3 || buffer.join('\n').length > 500) {
        flush();
        mode = MODE_ANSWER;
      }
    }

    buffer.push(raw);
  }
  flush();
  return chunks;
}

function preprocessQuestionSegment(text        )         {
  const out           = [];
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (isPaperFrontMatterLine(trimmed) || ANSWER_HEADING_REGEX.test(trimmed) || MATERIAL_INTRO_LINE_REGEX.test(trimmed)) {
      continue;
    }
    for (const repaired of repairDenseQuestionLine(line).split('\n')) {
      out.push(repaired);
    }
  }
  return out.join('\n');
}

function isPaperFrontMatterLine(line        )          {
  const trimmed = line.trim();
  if (trimmed.length === 0) return false;
  if (PAPER_FRONT_MATTER_REGEX.test(trimmed)) return true;
  if (QUESTION_START_REGEX.test(trimmed)) return false;
  if (trimmed.length > 160) return false;
  return FRONT_MATTER_SOFT_REGEX.test(trimmed);
}

function containsPaperFrontMatterContamination(stem        )          {
  const prefix = stem.trim().substring(0, 160);
  if (prefix.length === 0) return false;
  if (PAPER_FRONT_MATTER_REGEX.test(prefix)) return true;
  return FRONT_MATTER_CONTAMINATION_REGEX.test(prefix);
}

function repairDenseQuestionLine(raw        )         {
  let line = raw;
  if (line.length >= 80) {
    line = line.replace(DENSE_NUMBER_SPLIT_REGEX, '\n$1');
  }
  if (line.length >= 40) {
    line = line
      .replace(DENSE_OPTION_SPLIT_A_REGEX, '$1\n$2')
      .replace(DENSE_OPTION_SPLIT_B_REGEX, '\n$1');
  }
  return line;
}

function isValidPaperQuestion(question          )          {
  const stem = question.question.trim();
  if (stem.length === 0) return false;
  if (containsPaperFrontMatterContamination(stem)) return false;
  if (containsMarker(stem)) return true;
  if (TABLE_ROW_LIKE_REGEX.test(stem)) return false;
  if (TABLE_PREFIX_REGEX.test(stem)) return false;
  if (stem.includes('表') && stem.includes('指标')) return false;
  if (stem.includes('增长速度') && stem.includes('占全国')) return false;
  if (stem.length <= 2 && question.options.length === 0) return false;
  if (ANSWER_LIKE_LINE_REGEX.test(stem) && question.options.length === 0) return false;
  if (question.options.length === 0 && !QUESTION_LIKE_REGEX.test(stem)) return false;
  return true;
}

function mergeFullPaperSegmentAnswers(
  targetQuestions            ,
  answers                     
)             {
  if (targetQuestions.length === 0 || answers.length === 0) return targetQuestions;
  const byNumber = mergeByNumber(targetQuestions, answers).questions;
  const beforeAnswered = targetQuestions.filter((q          )          => q.answer.length > 0).length;
  const byNumberGain = byNumber.filter((q          )          => q.answer.length > 0).length - beforeAnswered;
  const numberHitCount = targetQuestions.filter((question          )          =>
    answers.some((a                   )          => a.number === question.number)).length;
  if (byNumberGain > 0 || numberHitCount >= Math.max(Math.floor(targetQuestions.length / 2), 3)) {
    return byNumber;
  }
  return mergeBySequence(targetQuestions, answers).questions;
}

function replaceSegmentQuestions(
  all            ,
  oldSegment            ,
  newSegment            
)             {
  if (oldSegment.length === 0) return all.slice();
  let firstIndex = -1;
  for (let i = 0; i < all.length; i++) {
    if (all[i].id === oldSegment[0].id) {
      firstIndex = i;
      break;
    }
  }
  if (firstIndex < 0) return all.slice();
  const result = all.slice();
  result.splice(firstIndex, oldSegment.length);
  for (let i = 0; i < newSegment.length; i++) {
    result.splice(firstIndex + i, 0, newSegment[i]);
  }
  return result;
}

function normalizeFullPaperQuestions(questions            )             {
  const scopedQuestions = assignImplicitSectionCategoriesForFullPaper(questions);
  return scopedQuestions.map((question          )           => {
    const objectiveAnswer = question.answer.filter((a        )          => OBJECTIVE_LETTER_REGEX.test(a));
    const imageChoiceWithoutTextOptions = question.options.length === 0 &&
      containsMarker(question.question) &&
      objectiveAnswer.length > 0;
    const normalizedOptions = imageChoiceWithoutTextOptions
      ? 'ABCD'.split('').map((key        )         => new Option(key, `图中选项${key}`))
      : question.options;
    let normalizedType = question.type;
    if (normalizedOptions.length >= 2 && objectiveAnswer.length > 1) {
      normalizedType = QuestionType.MULTIPLE;
    } else if (normalizedOptions.length >= 2 && objectiveAnswer.length === 1 && question.type !== QuestionType.JUDGE) {
      normalizedType = QuestionType.SINGLE;
    }
    const category = enrichMaterialHint(question.category, question.question);
    const copy = cloneQuestion(question);
    copy.type = normalizedType;
    copy.options = normalizedOptions;
    copy.category = category;
    return copy;
  });
}

function looksLikeMisparsedObjectiveQuestion(question          )          {
  if (question.type !== QuestionType.SHORT && question.type !== QuestionType.BLANK) return false;
  if (isExplicitSubjectiveCategory(question.category)) return false;
  if (looksLikeSubjectivePrompt(question.question)) return false;
  if (question.options.length > 0) return false;

  const stem = question.question.trim();
  if (hasCompactOptionSequence(stem)) return true;
  return QUESTION_LIKE_REGEX.test(stem) && MISPARSED_CHOICE_CUE_REGEX.test(stem);
}

function isExplicitSubjectiveCategory(category        )          {
  return SUBJECTIVE_CATEGORY_REGEX.test(category);
}

function looksLikeSubjectivePrompt(stem        )          {
  const normalized = stem.trim();
  if (CHOICE_INTENT_REGEX.test(normalized)) return false;

  const subjectiveLead = SUBJECTIVE_LEAD_REGEX.test(normalized);
  const subjectivePurpose = SUBJECTIVE_PURPOSE_REGEX.test(normalized);
  const comparisonQuestion = COMPARISON_REGEX.test(normalized);
  return (subjectiveLead && subjectivePurpose) || comparisonQuestion;
}

function assignImplicitSectionCategoriesForFullPaper(questions            )             {
  if (questions.length === 0) return questions;
  let lastNumericNumber                = null;
  let sectionIndex = 1;
  return questions.map((question          )           => {
    const numericNumber = toIntOrNull(question.number);
    if (numericNumber === 1 && lastNumericNumber !== null && lastNumericNumber >= 2) {
      sectionIndex += 1;
    }
    if (numericNumber !== null) {
      lastNumericNumber = numericNumber;
    }
    if (question.category.trim().length > 0) {
      return question;
    }
    const copy = cloneQuestion(question);
    copy.category = implicitFullPaperSectionTitle(question.type, sectionIndex);
    return copy;
  });
}

function implicitFullPaperSectionTitle(type        , sectionIndex        )         {
  let label = '';
  if (type === QuestionType.SINGLE) label = '单选题';
  else if (type === QuestionType.MULTIPLE) label = '多选题';
  else if (type === QuestionType.JUDGE) label = '判断题';
  else if (type === QuestionType.BLANK) label = '填空题';
  else label = '简答题';
  return `第${sectionIndex}组/${label}`;
}

function enrichMaterialHint(category        , stem        )         {
  if (MATERIAL_INTRO_REGEX.test(stem) && !category.includes('材料')) {
    return [category, '材料题'].filter((v        )          => v.length > 0).join(' / ');
  }
  return category;
}

// ---------- FullPaperSectionParser ----------

const EXAM_SECTION_PREFIX_REGEX = /^\s*(?:(?:第[一二三四五六七八九十百0-9]+|[一二三四五六七八九十百0-9]+)\s*(?:部分|模块|章|节)[、.．:：]?|[一二三四五六七八九十百]+[、.．:：]|\([一二三四五六七八九十百]+\)|（[一二三四五六七八九十百]+）|Part\s*[IVX0-9]+|Section\s*[A-Z0-9]+)\s*/i;

// 公考/事业编五类主科目别名，按常识→言语→数理→推理→资料顺序排列
const EXAM_SECTION_ALIASES = [
  '常识判断', '常识', '公共基础知识', '综合知识', '基础知识',
  '言语理解与表达', '语言理解与表达', '言语理解', '语言理解', '言语表达', '阅读理解', '片段阅读', '选词填空', '逻辑填空', '语句表达', '语句排序', '文章阅读',
  '数量关系', '数学能力', '数学运算', '数字推理', '数学推理', '数量分析',
  '判断推理', '图形推理', '定义判断', '类比推理', '逻辑判断', '演绎推理', '分析推理', '事件排序', '空间推理',
  '资料分析', '材料分析', '资料判断', '统计资料分析', '图表分析', '文字资料', '表格资料', '图形资料', '综合资料分析'
];

function parseExamSection(rawLine        )                {
  let line = rawLine.trim().replace(/[:：]+$/, '');
  if (line.length === 0 || line.length > 80) return null;
  const simplified = line.replace(EXAM_SECTION_PREFIX_REGEX, '').trim().replace(/[:：]+$/, '');
  let matched                = null;
  for (const alias of EXAM_SECTION_ALIASES) {
    if (simplified.includes(alias) || line.includes(alias)) {
      matched = alias;
      break;
    }
  }
  if (matched === null) return null;
  return canonicalName(matched);
}

function canonicalName(alias        )         {
  if (['语言理解与表达', '言语理解', '语言理解', '言语表达', '阅读理解', '片段阅读', '选词填空', '逻辑填空', '语句表达', '语句排序', '文章阅读'].includes(alias)) {
    return '言语理解与表达';
  }
  if (['数学能力', '数学运算', '数字推理', '数学推理', '数量分析'].includes(alias)) {
    return '数量关系';
  }
  if (['材料分析', '资料判断', '统计资料分析', '图表分析', '文字资料', '表格资料', '图形资料', '综合资料分析'].includes(alias)) {
    return '资料分析';
  }
  if (['常识', '公共基础知识', '综合知识', '基础知识'].includes(alias)) {
    return '常识判断';
  }
  return alias;
}

exports.shouldTryFullPaper = shouldTryFullPaper;
exports.looksLikeFullPaper = looksLikeFullPaper;
exports.parseFullPaper = parseFullPaper;
exports.parseExamSection = parseExamSection;
  };
  __factories["importer/parser/MultiBlankQuestionParser"] = function(__req, exports) {
/**
 * 多空填空解析 — 1:1 移植自 Android MultiBlankQuestionParser.kt。
 */
const { QuestionType, Option } = __req("../../domain/Models");
const { splitReliableParts, compatibilityAnswer, countExplicitBlanks } = __req("../model/MultiBlankSupport");
const { isProtectedParenthesizedToken } = __req("./CodeLikeTextGuard");

class InlineBlankConfidence {
  static          NONE         = 'NONE';
  static          MEDIUM         = 'MEDIUM';
  static          HIGH         = 'HIGH';
}

class InlineBlankAnalysis {
  confidence        ;
  questionText        ;
  blankAnswers            ;
  answer          ;
  warnings          ;
  evidence          ;
  rejectionReason               ;
  constructor(confidence        , questionText        ) {
    this.confidence = confidence;
    this.questionText = questionText;
    this.blankAnswers = [];
    this.answer = [];
    this.warnings = [];
    this.evidence = [];
    this.rejectionReason = null;
  }
}

class MultiBlankParseResult {
  questionText        ;
  blankAnswers            ;
  answer          ;
  warnings          ;
  constructor(questionText        , answer          , blankAnswers            , warnings          ) {
    this.questionText = questionText;
    this.blankAnswers = blankAnswers;
    this.answer = answer;
    this.warnings = warnings;
  }
}

// 对应 Kotlin MatchResult.range [start, end]（含端点）+ 第 1 组（开括号字符）
class BracketMatchInfo {
  start        ;
  end        ;
  open        ;
  constructor(start        , end        , open        ) {
    this.start = start;
    this.end = end;
    this.open = open;
  }
}

class FilledBlankCandidate {
  match                  ;
  content        ;
  constructor(match                  , content        ) {
    this.match = match;
    this.content = content;
  }
}

const FILLED_BRACKET_REGEX = /([（(])\s*([^()（）\r\n]{1,80}?)\s*([）)])/g;
const FILL_INTENT_REGEX = /(填空|填入|填写|依次填写|补全|补充完整|括号内|括号里|空白处|横线上)/;
const SEMANTIC_STRUCTURE_REGEX = /(?:包括|包含|主要有|由.{0,24}组成|由.{0,24}构成|分为|可分为|分成|可分成|分别(?:是|为)|依次(?:是|为)|组成(?:是|为)|构成(?:是|为)|概括(?:是|为)|表现(?:是|为)|要求做到|对应(?:是|为)|表示)|(?:方针|原则|内容|要点|措施|目标|要求|职责|任务|分类|类型|阶段|部分|模块|环节|步骤|条件|因素|特点|特征).{0,12}(?:是|为|有|包括|包含|分为|组成|构成)/;
const PAIRED_STRUCTURE_REGEX = /(?:一是.{0,80}二是|其一.{0,80}其二|首先.{0,80}其次|第一.{0,80}第二|一个.{0,80}另一个|前者.{0,80}后者|横坐标.{0,80}纵坐标|横向.{0,80}纵向)/;
const OBJECTIVE_ANSWER_TOKEN_REGEX = /^[A-Ga-g](?:\s*[,，、;；/\\]?\s*[A-Ga-g]){0,6}$/;
const LIKELY_UNIT_ONLY_REGEX = /^(?:MPa|kPa|Pa|℃|°C|K|m|cm|mm|km|m\/s|km\/h|kg|g|mol|s|min|h|%|V|A)$/i;
const METADATA_CONTEXT_REGEX = /(?:以下简称|简称|又称|英文名称?|注册地址|统一社会信用代码|主席令|令第\s*\d+\s*号|征求意见稿|修订版|修订稿|出版社|文件编号|标准编号|附录\s*[A-Z0-9一二三四五六七八九十]+|图表\s*\d+)/i;
const METADATA_CONTENT_REGEX = /^(?:\d{4}\s*年?(?:修订|版)?|第?\s*\d+\s*号|.*(?:修订版|修订稿|征求意见稿|主席令|出版社)|(?:以下简称|简称|又称|英文名称?|注册地址|型号|规格|编号|标准号|文件号)\s*[:：]?.*)$/i;
const PARAMETER_CONTENT_REGEX = /^(?:(?:型号|规格|功率|电压|电流|直径|长度|宽度|高度|重量|质量|容量|温度|压力|频率|转速)\s*[:：]?)?.*\d+(?:\.\d+)?\s*(?:MPa|kPa|Pa|℃|°C|K|mm|cm|km|m|m\/s|km\/h|kg|g|mol|s|min|h|Hz|kW|W|V|A|%|型|号)$/i;
const ORDINAL_TOKEN_REGEX = /^(?:\d{1,2}|[一二三四五六七八九十]{1,3})$/;
const SKELETON_BLANK_REGEX = /(?:\(\s*\)|（\s*）|_{3,})/g;
const SKELETON_FILLER_REGEX = /[\s、，,；;和及与或以及并且]+/g;

function g(match                        , index        )         {
  if (match === null) {
    return '';
  }
  return match[index] !== undefined ? match[index] : '';
}

function isLetterOrDigitOrNonAscii(ch        )          {
  if (ch >= 'a' && ch <= 'z') return true;
  if (ch >= 'A' && ch <= 'Z') return true;
  if (ch >= '0' && ch <= '9') return true;
  return ch.codePointAt(0) > 127;
}

function distinctStrings(values          )           {
  const seen = new Set        ();
  const out           = [];
  for (const v of values) {
    if (!seen.has(v)) {
      seen.add(v);
      out.push(v);
    }
  }
  return out;
}

function findAllFilledBrackets(stem        )                     {
  const out                     = [];
  FILLED_BRACKET_REGEX.lastIndex = 0;
  let m                        ;
  while ((m = FILLED_BRACKET_REGEX.exec(stem)) !== null) {
    out.push(new BracketMatchInfo(m.index, m.index + m[0].length - 1, g(m, 1)));
  }
  return out;
}

function analyzeInlineFilledBlanks(
  stem        ,
  options          ,
  answerText        ,
  forcedBlankContext         
)                      {
  if (stem.trim().length === 0 || options.length > 0) return noneResult(stem);

  const rawMatches = findAllFilledBrackets(stem);
  if (rawMatches.length < 2) return noneResult(stem);

  const addedFlags            = [];
  const unprotectedMatches                     = [];
  for (let index = 0; index < rawMatches.length; index++) {
    const match = rawMatches[index];
    const contentStart = match.start + 1;
    const content = stem.substring(contentStart, match.end);
    const protectedToken = isProtectedParenthesizedToken(stem, match.start, match.end, content.trim());
    const previousIndex = index - 1;
    let followsSafeBracket = false;
    if (protectedToken && previousIndex >= 0 && addedFlags[previousIndex] === true) {
      followsSafeBracket = stem
        .substring(rawMatches[previousIndex].end + 1, match.start)
        .trim()
        .length === 0;
    }
    if (!protectedToken || followsSafeBracket) {
      unprotectedMatches.push(match);
      addedFlags.push(true);
    } else {
      addedFlags.push(false);
    }
  }
  if (unprotectedMatches.length < 2) return noneResult(stem);

  const contentOf = (match                  )         =>
    stem.substring(match.start + 1, match.end).trim();

  if (unprotectedMatches.some((match                  )          =>
    OBJECTIVE_ANSWER_TOKEN_REGEX.test(contentOf(match)))) {
    return rejected(stem, forcedBlankContext, '括号内容疑似选择题答案');
  }

  const candidates                         = [];
  for (const match of unprotectedMatches) {
    const content = contentOf(match);
    if (isLikelyOrdinalLabel(stem, match, content)) continue;
    if (!isPlausibleFilledBlank(content)) continue;
    candidates.push(new FilledBlankCandidate(match, content));
  }
  if (candidates.length < 2) return noneResult(stem);

  const hardRejection = hardRejectionReason(stem, candidates);
  if (hardRejection !== null) {
    return rejected(stem, forcedBlankContext, hardRejection);
  }

  const answerParts = splitReliableParts(answerText, candidates.length);
  let answerMatches = false;
  if (answerParts !== null) {
    answerMatches = answerParts.every((answer        , index        )          =>
      normalizeComparable(answer) === normalizeComparable(candidates[index].content));
  }
  if (answerText.trim().length > 0 && answerParts === null) {
    return mediumResult(stem, '检测到多个内嵌答案，但独立答案数量无法对应');
  }
  if (answerParts !== null && !answerMatches) {
    return mediumResult(stem, '内嵌答案与独立答案不一致');
  }

  const evidence           = [];
  let score = 0;

  if (FILL_INTENT_REGEX.test(stem)) {
    score += 4;
    evidence.push('明确填空提示');
  }
  if (answerMatches) {
    score += 3;
    evidence.push('独立答案逐空对应');
  }
  if (SEMANTIC_STRUCTURE_REGEX.test(stem) || PAIRED_STRUCTURE_REGEX.test(stem)) {
    score += 3;
    evidence.push('组成、分类、列举或对应结构');
  }
  if (candidates.every((c                      )          => c.content.length <= 32)) {
    score += 2;
    evidence.push('多个短语型括号');
  }
  if (hasStableParallelGaps(stem, candidates)) {
    score += 2;
    evidence.push('括号之间存在稳定并列关系');
  }
  const cleanStem = replaceCandidatesWithBlanks(stem, candidates);
  if (formsPlausibleBlankSkeleton(cleanStem, candidates.length)) {
    score += 1;
    evidence.push('替换后形成多空骨架');
  }
  if (hasSimilarContentLengths(candidates)) {
    score += 1;
    evidence.push('括号内容形式接近');
  }
  if (candidates.length >= 3) {
    score += 1;
    evidence.push('三个以上连续题空');
  }

  const groups = candidates.map((candidate                      , index        )           => {
    const group = [candidate.content];
    const part = answerParts !== null && index < answerParts.length ? answerParts[index] : null;
    if (part !== null && part !== undefined && part.trim().length > 0) {
      group.push(part.trim());
    }
    return distinctStrings(group);
  });
  const compatAnswer = compatibilityAnswer(groups);

  let confidence        ;
  if (forcedBlankContext) {
    confidence = InlineBlankConfidence.HIGH;
  } else if (score >= 7) {
    confidence = InlineBlankConfidence.HIGH;
  } else if (score >= 4) {
    confidence = InlineBlankConfidence.MEDIUM;
  } else {
    confidence = InlineBlankConfidence.NONE;
  }

  if (confidence === InlineBlankConfidence.HIGH) {
    const result = new InlineBlankAnalysis(confidence, cleanStem);
    result.blankAnswers = groups;
    result.answer = compatAnswer;
    result.evidence = forcedBlankContext ? evidence.concat(['明确填空题分区或题型']) : evidence;
    return result;
  }
  if (confidence === InlineBlankConfidence.MEDIUM) {
    const result = new InlineBlankAnalysis(confidence, stem);
    result.warnings = ['疑似内嵌多空题，请人工核对'];
    result.evidence = evidence;
    return result;
  }
  return noneResult(stem);
}

function extractMultiBlank(
  stem        ,
  type        ,
  options          ,
  answerText        ,
  normalizedAnswer          ,
  inlineAnalysis                             = null
)                        {
  if (type !== QuestionType.BLANK || options.length > 0) {
    const warnings = inlineAnalysis !== null && inlineAnalysis.confidence === InlineBlankConfidence.MEDIUM
      ? inlineAnalysis.warnings
      : [];
    return new MultiBlankParseResult(stem, normalizedAnswer, [], warnings);
  }

  const explicitBlankCount = countExplicitBlanks(stem);
  if (explicitBlankCount > 1) {
    if (answerText.trim().length === 0) {
      const emptyGroups             = [];
      for (let i = 0; i < explicitBlankCount; i++) emptyGroups.push([]);
      return new MultiBlankParseResult(stem, [], emptyGroups,
        [`检测到${explicitBlankCount}个题空，未识别逐空答案，请人工核对`]);
    }
    const parts = splitReliableParts(answerText, explicitBlankCount);
    if (parts !== null) {
      const groups = parts.map((p        )           => [p]);
      return new MultiBlankParseResult(stem, compatibilityAnswer(groups), groups, []);
    }
    return new MultiBlankParseResult(stem, normalizedAnswer, [],
      [`检测到${explicitBlankCount}个题空，答案数量无法对应，请人工核对`]);
  }

  if (explicitBlankCount > 0) {
    return new MultiBlankParseResult(stem, normalizedAnswer, [], []);
  }

  const analysis = inlineAnalysis ?? analyzeInlineFilledBlanks(stem, options, answerText, true);
  if (analysis.confidence === InlineBlankConfidence.HIGH) {
    return new MultiBlankParseResult(analysis.questionText, analysis.answer, analysis.blankAnswers, analysis.warnings);
  }
  if (analysis.confidence === InlineBlankConfidence.MEDIUM) {
    return new MultiBlankParseResult(stem, normalizedAnswer, [], analysis.warnings);
  }
  return new MultiBlankParseResult(stem, normalizedAnswer, [], []);
}

function hardRejectionReason(stem        , candidates                        )                {
  if (METADATA_CONTEXT_REGEX.test(stem)) return '括号内容疑似版本、引用或补充说明';
  if (candidates.some((c                      )          => METADATA_CONTENT_REGEX.test(c.content))) {
    return '括号内容疑似版本、编号或补充说明';
  }
  if (candidates.some((c                      )          => PARAMETER_CONTENT_REGEX.test(c.content))) {
    return '括号内容疑似型号、参数或单位说明';
  }
  if (candidates.some((c                      )          => c.content.length > 60)) return '括号内容过长';
  const sentencePunctuation = ['。', '！', '？', '!', '?', '；', ';'];
  if (candidates.some((c                      )          =>
    c.content.split('').some((ch        )          => sentencePunctuation.includes(ch)))) {
    return '括号内容疑似完整说明句';
  }
  return null;
}

function isPlausibleFilledBlank(content        )          {
  if (content.trim().length === 0 || content.length > 60) return false;
  if (OBJECTIVE_ANSWER_TOKEN_REGEX.test(content)) return false;
  if (LIKELY_UNIT_ONLY_REGEX.test(content)) return false;
  const sentencePunctuation = ['。', '！', '？', '!', '?', '；', ';'];
  for (const ch of content) {
    if (sentencePunctuation.includes(ch)) return false;
  }
  for (const ch of content) {
    if (isLetterOrDigitOrNonAscii(ch)) return true;
  }
  return false;
}

function isLikelyOrdinalLabel(stem        , match                  , content        )          {
  if (!ORDINAL_TOKEN_REGEX.test(content)) return false;
  let next = match.end + 1;
  while (next < stem.length && /\s/.test(stem.charAt(next))) next += 1;
  const nextChar = next < stem.length ? stem.charAt(next) : null;
  const immediatelyFollowedByBracket = nextChar === '(' || nextChar === '（';
  if (!immediatelyFollowedByBracket) return false;

  let previous = match.start - 1;
  while (previous >= 0 && /\s/.test(stem.charAt(previous))) previous -= 1;
  if (previous < 0) return true;
  return ['。', '；', ';', '：', ':', '，', ',', '）', ')'].includes(stem.charAt(previous));
}

function hasStableParallelGaps(stem        , candidates                        )          {
  if (candidates.length < 2) return false;
  for (let i = 0; i + 1 < candidates.length; i++) {
    const left = candidates[i].match;
    const right = candidates[i + 1].match;
    const start = left.end + 1;
    const end = right.start;
    if (start > end) return false;
    const gapText = stem.substring(start, end).trim();
    if (gapText.length > 24) return false;
    if (gapText.split('').some((ch        )          => ['。', '！', '？', '!', '?'].includes(ch))) {
      return false;
    }
  }
  return true;
}

function formsPlausibleBlankSkeleton(stem        , expectedCount        )          {
  if (countExplicitBlanks(stem) !== expectedCount) return false;
  const outside = stem
    .replace(SKELETON_BLANK_REGEX, '')
    .replace(SKELETON_FILLER_REGEX, '');
  let count = 0;
  for (const ch of outside) {
    if (isLetterOrDigitOrNonAscii(ch)) {
      count += 1;
      if (count >= 2) return true;
    }
  }
  return false;
}

function hasSimilarContentLengths(candidates                        )          {
  if (candidates.length < 2) return false;
  const lengths = candidates.map((c                      )         => c.content.length);
  const average = lengths.reduce((a        , b        )         => a + b, 0) / lengths.length;
  const maxLen = Math.max(...lengths);
  const minLen = Math.min(...lengths);
  return maxLen - minLen <= Math.max(8, Math.floor(average));
}

function replaceCandidatesWithBlanks(text        , candidates                        )         {
  let result = text;
  for (let i = candidates.length - 1; i >= 0; i--) {
    const candidate = candidates[i];
    const replacement = candidate.match.open === '（' ? '（ ）' : '( )';
    result = result.substring(0, candidate.match.start) + replacement + result.substring(candidate.match.end + 1);
  }
  return result;
}

function normalizeComparable(value        )         {
  return value.trim().toLowerCase().replace(/[\s　]+/g, '');
}

function noneResult(stem        )                      {
  return new InlineBlankAnalysis(InlineBlankConfidence.NONE, stem);
}

function mediumResult(stem        , reason        )                      {
  const result = new InlineBlankAnalysis(InlineBlankConfidence.MEDIUM, stem);
  result.warnings = [`疑似内嵌多空题，请人工核对：${reason}`];
  result.rejectionReason = reason;
  return result;
}

function rejected(stem        , forcedBlankContext         , reason        )                      {
  if (forcedBlankContext) {
    return mediumResult(stem, reason);
  }
  const result = new InlineBlankAnalysis(InlineBlankConfidence.NONE, stem);
  result.rejectionReason = reason;
  return result;
}

exports.analyzeInlineFilledBlanks = analyzeInlineFilledBlanks;
exports.extractMultiBlank = extractMultiBlank;
exports.InlineBlankConfidence = InlineBlankConfidence;
exports.InlineBlankAnalysis = InlineBlankAnalysis;
exports.MultiBlankParseResult = MultiBlankParseResult;
  };
  __factories["importer/parser/ParserUtils"] = function(__req, exports) {
/**
 * 解析器工具函数 — 移植自 Android ParserUtils.kt（1:1 对应）。
 * 约束：本文件必须同时可被 hvigor(ArkTS 工程) 与 Node/tsc 编译，
 * 因此只使用 TS 与 ArkTS 的公共子集（显式类型、无 any、无动态对象）。
 */

const OPTION_ANALYSIS_LINE = /^\s*([A-Za-z])\s*项解析\s*[:：]\s*(.*)$/;
const TOTAL_ANALYSIS_LINE = /^\s*总解析\s*[:：]\s*(.*)$/;

function isStructuredAnalysisLine(line        )          {
  return OPTION_ANALYSIS_LINE.test(line) || TOTAL_ANALYSIS_LINE.test(line);
}

function normalizeQuestionIndex(raw        )         {
  const clean = raw.trim();
  if (clean.length > 0 && /^[0-9]+$/.test(clean)) return clean;
  const cn = chineseNumberToInt(clean);
  return cn === null ? '' : String(cn);
}

const DIGIT_MAP                      = new Map                ([
  ['零', 0], ['〇', 0], ['一', 1], ['二', 2], ['两', 2], ['三', 3], ['四', 4],
  ['五', 5], ['六', 6], ['七', 7], ['八', 8], ['九', 9]
]);

function splitLimit(text        , sep        , limit        )           {
  // ponytail: 仅支持单字符分隔的 limit 语义，覆盖现有解析器用法
  const parts = text.split(sep);
  if (limit <= 0 || parts.length <= limit) return parts;
  const head = parts.slice(0, limit - 1);
  head.push(parts.slice(limit - 1).join(sep));
  return head;
}

function firstDigit(text        )                     {
  return text.length > 0 ? DIGIT_MAP.get(text.charAt(0)) : undefined;
}

function chineseNumberToInt(raw        )                {
  if (raw.trim().length === 0) return null;
  if (raw.includes('百')) {
    const parts = splitLimit(raw, '百', 2);
    const head = parts[0];
    const hundreds = (head !== undefined && head.trim().length > 0) ? firstDigit(head) : 1;
    const tail = parts.length > 1 ? parts[1] : '';
    return (hundreds === undefined ? 1 : hundreds) * 100 + (chineseNumberToInt(tail) ?? 0);
  }
  if (raw.includes('十')) {
    const parts = splitLimit(raw, '十', 2);
    const head = parts[0];
    const tens = (head !== undefined && head.trim().length > 0) ? firstDigit(head) : 1;
    const tail = parts.length > 1 ? parts[1] : '';
    const ones = (tail !== undefined && tail.trim().length > 0) ? firstDigit(tail) : 0;
    return (tens === undefined ? 1 : tens) * 10 + (ones === undefined ? 0 : ones);
  }
  const v = firstDigit(raw);
  return v === undefined ? null : v;
}

const BINARY_JUDGE_STRONG_PROMPT = /(判断|判定|正误|对错|是非|是否|能否|可否|正确与否|错误与否|对还是错|对不对|错不错|正确吗|错误吗)/;
const BINARY_OPTION_CHOICE_PROMPT = /(下列|以下|哪(?:一)?(?:项|个|些|种|条)|选择|选出|应选|正确的是|错误的是|不正确的是|不属于|属于|包括|不包括|符合|不符合|最佳|最合适|最恰当)/;
const BINARY_JUDGE_LOOSE_PROMPT = /(判断|正确|错误|对错|是非|是否|正误|√|×)/;
const JUDGE_OPTION_TEXTS           = ['正确', '错误', '对', '错', '是', '否', '√', '×', 'True', 'False', 'true', 'false'];

function isJudgeOptionPair(optionKeys          , optionTexts          )          {
  const keysUpper = optionKeys.map((k        )         => k.toUpperCase());
  if (keysUpper.length !== 2 || keysUpper[0] !== 'A' || keysUpper[1] !== 'B') return false;
  return optionTexts.map((t        )         => t.trim())
    .every((t        )          => JUDGE_OPTION_TEXTS.includes(t));
}

function shouldInferJudgeFromBinaryOptions(stem        , answerText         = '')          {
  const cleanStem = stem.trim();
  if (BINARY_JUDGE_STRONG_PROMPT.test(cleanStem)) return true;
  if (BINARY_OPTION_CHOICE_PROMPT.test(cleanStem)) return false;
  return BINARY_JUDGE_LOOSE_PROMPT.test(cleanStem + answerText);
}

exports.isStructuredAnalysisLine = isStructuredAnalysisLine;
exports.normalizeQuestionIndex = normalizeQuestionIndex;
exports.chineseNumberToInt = chineseNumberToInt;
exports.isJudgeOptionPair = isJudgeOptionPair;
exports.shouldInferJudgeFromBinaryOptions = shouldInferJudgeFromBinaryOptions;
exports.OPTION_ANALYSIS_LINE = OPTION_ANALYSIS_LINE;
exports.TOTAL_ANALYSIS_LINE = TOTAL_ANALYSIS_LINE;
  };
  __factories["importer/parser/QuestionBlockSplitter"] = function(__req, exports) {
/**
 * 题块拆分器 — 1:1 移植自 Android QuestionBlockSplitter.kt。
 * 正则从 Kotlin 原始字符串逐字拷贝；Kotlin \uXXXX 在 JS 正则中语义一致。
 */
const { QuestionType } = __req("../../domain/Models");
const { isStructuredAnalysisLine, normalizeQuestionIndex } = __req("./ParserUtils");
const { extractLeadingTypeLabel } = __req("./QuestionTypeLabelParser");
const { parseSectionTitle, isSectionHeading } = __req("./SectionTitleParser");
const { looksLikeNumericCodeOrDataLine, looksLikeStandaloneCodeExpression, hasUnprotectedEmptyParentheses, isProtectedParenthesizedToken } = __req("./CodeLikeTextGuard");
const { isStandardOptionLine, hasCompactOptionSequence } = __req("./CompactQuestionRepair");

class QuestionBlock {
  number        ;
  lines          ;
  category        ;
  forcedType               ;
  sequence        ;
  constructor(number        , lines          , category        , forcedType               , sequence        ) {
    this.number = number;
    this.lines = lines;
    this.category = category;
    this.forcedType = forcedType;
    this.sequence = sequence;
  }
}

class ParsedQuestionStart {
  number        ;
  remainder        ;
  forcedType               ;
  constructor(number        , remainder        , forcedType               ) {
    this.number = number;
    this.remainder = remainder;
    this.forcedType = forcedType;
  }
}

const STRICT_QUESTION_START_REGEX = /^\s*(?:第\s*)?(\d{1,4})\s*(?:题)?\s*[.、．:：)）]\s*(.*)$/;
const BRACKET_QUESTION_START_REGEX = /^\s*[【\[]\s*(\d{1,4})\s*[】\]]\s*(.*)$/;
const INTERVIEW_QUESTION_START_REGEX = /^\s*(?:(?:问题|题目)\s*([一二三四五六七八九十百0-9]{1,4})|第\s*([一二三四五六七八九十百0-9]{1,4})\s*(?:题|问|道题|个问题)|([一二三四五六七八九十百]+)\s*(?:、|．|\.))\s*[.、．:：)）]?\s*(.*)$/;
const SPACED_QUESTION_START_REGEX = /^\s*(\d{1,3})\s+(.+)$/;
const GLUED_QUESTION_START_REGEX = /^\s*(\d{1,2})(?=[\u4e00-\u9fa5A-Za-z])(.*)$/;
const ANSWER_LINE_REGEX = /^\s*(?:[\[【]\s*)?(?:本题)?(?:答案|正确答案|参考答案|标准答案|参考要点|参考思路|答题要点|答题思路|作答思路|评分要点|参考作答|答)(?:\s*[\]】])?\s*(?:[:：]|为)?/;
const SUBJECTIVE_ANSWER_MARKER_WITH_TAIL_REGEX = /^\s*(?:(?:[\[【]\s*(?:答案|正确答案|参考答案|标准答案|参考要点|参考思路|答题要点|答题思路|作答思路|评分要点|参考作答|答)\s*[\]】]\s*)|(?:(?:本题)?(?:答案|正确答案|参考答案|标准答案|参考要点|参考思路|答题要点|答题思路|作答思路|评分要点|参考作答|答)\s*(?:[:：]|为)\s*))(.*)$/;
const BARE_SUBJECTIVE_ANSWER_MARKER_REGEX = /^\s*(?:本题)?(?:答案|正确答案|参考答案|标准答案|参考要点|参考思路|答题要点|答题思路|作答思路|评分要点|参考作答|答)\s*$/;
const ANALYSIS_LINE_REGEX = /^\s*(?:(?:[\[【]\s*(?:答案解析|解题思路|解析思路|解题分析|参考解析|详解|分析|理由|解答|解析|说明)\s*[\]】]\s*)|(?:(?:答案解析|解题思路|解析思路|解题分析|参考解析|详解|分析|理由|解答|解析|说明)\s*[:：]\s*))/;
const EMBEDDED_ANSWER_REGEX = /[\[【]\s*(?:答案|正确答案|参考答案|标准答案|参考要点|参考思路|答题要点|答题思路|作答思路|评分要点|参考作答)\s*(?:[:：]|[\]】])|(?:本题)?(?:答案|正确答案|参考答案|标准答案)\s*为/;
const SUBJECTIVE_QUESTION_TYPE_REGEX = /(?:[【\[（(〔〖《]\s*)?(?:简答题|问答题|面试题|结构化面试题|公考面试题|公务员面试题|材料分析题|案例分析题|名词解释|论述题|综合题)(?:\s*[】\]）)〕〗》])?/;
const SUBJECTIVE_CONTINUATION_MARKER_REGEX = /^\s*(?:参考答案|标准答案|参考要点|参考思路|答题要点|答题思路|作答思路|评分要点|参考作答)\s*[:：]?\s*$/;
const SUBJECTIVE_QUESTION_CUE_REGEX = /(?:请)?(?:简述|简答|论述|阐述|概括|分析|说明|解释|谈谈|指出|列举|试述|为什么|如何|有何|哪些|什么是|提出.{0,12}(?:措施|建议|对策)|说明.{0,12}(?:原因|意义|作用|原则|内容))/;
const SUBJECTIVE_ANSWER_INTRO_REGEX = /(?:如下|以下|主要包括|包括以下|可概括为|分为以下|有以下|要点|措施|原则|原因|意义|作用)\s*[:：]?$/;
const NUMBERED_SUBJECTIVE_ITEM_REGEX = /^\s*(?:(\d{1,2})\s*[.、．:：)）]|[（(]\s*(\d{1,2})\s*[)）])\s*(.+)$/;
const CHINESE_SUBJECTIVE_ITEM_REGEX = /^\s*(?:[一二三四五六七八九十]+\s*[、.．:：)）]|(?:首先|其次|再次|最后|第一|第二|第三|第四|第五|一是|二是|三是|四是|五是))/;
const MATERIAL_INTRO_LINE_REGEX = /^\s*(?:[一二三四五六七八九十0-9]+[、.．:：]\s*)?根据(?:以下|下列|上述|给定)?(?:资料|材料|图表|统计资料).*回答\s*\d{1,4}\s*[~～\-—至到]\s*\d{1,4}\s*题\s*[。.:：]?\s*$/;
const STANDALONE_NUMERIC_TABLE_VALUE_REGEX = /^\s*[+-]?\d+(?:\s*[.．]\s*\d+)?(?:[Ee][+-]?\d+)?\s*$/i;
const UNNUMBERED_OBJECTIVE_MARKER_REGEX = /[（(]\s*(?:([A-Ga-g]{1,7})|(对|错|正确|错误|√|×|True|False))\s*[)）]/gi;
const PURE_FRONT_MATTER_LINE_REGEX = /^(?:[【\[]?\s*)?(?:绝密|密卷|注意事项(?:\s*[:：].*)?|说明\s*[:：]\s*(?:请|考试|答题|作答|时间|考生).*|请(?:认真|仔细)作答|请在规定时间内完成(?:答题|作答)|请将答案(?:填写|填涂|写在|写到).*|请用\s*2B.*|请勿.*|答题前.*|答题卡.*|考试时间\s*[:：].*|时间\s*[:：].*|在考试结束.*|考试结束.*|全部测验到此结束.*|祝各位考生.*|监考老师.*)(?:\s*[】\]])?\s*[。.!！]?$/i;

// 函数体内联 Regex 提升为常量（无状态，语义不变）
const DECIMAL_OR_EXPONENT_REGEX = /[.．Ee]/i;
const TWO_PLUS_DIGIT_START_REGEX = /^\s*\d{2,4}\s*[.、．:：)）]/;
const QUESTION_WORD_START_REGEX = /^\s*(?:问题|题目|第\s*[一二三四五六七八九十百0-9]+\s*(?:题|问|道题|个问题))/;
const MATERIAL_LABEL_REGEX = /^\s*材料[一二三四五六七八九十0-9]+\s*[:：]/;
const SUBJECTIVE_QUESTION_LEAD_REGEX = /^(?:请|简述|简答|论述|阐述|概括|分析|说明|解释|谈谈|指出|列举|试述|为什么|如何|结合|根据|什么是|有哪些|有何|提出)/;
const INTERVIEW_EXCLUDE_REGEX = /(?:测试区|样本|题库|格式|边界|极端|客观题|主观题|材料题|集中答案|功能测试)/i;
const INTERVIEW_INCLUDE_REGEX = /^(?:请|谈谈|你|如何|为什么|是否|如果|根据|结合|概括|指出|分析|提出|围绕|下列|单位|群众|有人认为|某)/;
const USAGE_PREFIX_REGEX = /^(?:用途|说明|备注|注意|提示)\s*[:：]/;
const BRACKET_NOTE_PREFIX_REGEX = /^\s*[\[【]\s*(?:待确认|备注|提示|说明|注|注意)/;
const QUESTION_LEAD_WORD_REGEX = /^(?:问题|题目|请回答|请谈谈|谈谈|你怎么看|你怎么处理)/;
const ENDING_PUNCT_REGEX = /[?？。]$/;

function g(match                        , index        )         {
  if (match === null) {
    return '';
  }
  return match[index] !== undefined ? match[index] : '';
}

function toIntOrNull(raw        )                {
  const clean = raw.trim();
  if (!/^-?\d+$/.test(clean)) return null;
  return parseInt(clean, 10);
}

class NumberedSubjectiveItem {
  number        ;
  content        ;
  constructor(number        , content        ) {
    this.number = number;
    this.content = content;
  }
}

function syntheticQuestionNumber(parentNumber               , syntheticIndex        )         {
  const base = parentNumber !== null ? parentNumber.trim() : '';
  return base.length > 0 ? `${base}-${syntheticIndex}` : syntheticIndex.toString();
}

function splitQuestionBlocks(
  text        ,
  forcedType                = null,
  category         = '',
  allowUnnumbered          = true
)                  {
  const blocks                  = [];
  let currentNumber                = null;
  let currentLines           = [];
  let currentCategory = category;
  let currentSectionForcedType = forcedType;
  let currentForcedType = forcedType;
  let syntheticNumber = 0;
  let sequence = 0;
  let skippingGlobalAnswerSection = false;
  let skippingMaterialIntro = false;
  let currentHasStructuredAnalysis = false;

  const flush = ()       => {
    if (currentNumber === null) return;
    const cleanLines = currentLines.map((l        )         => l.trim())
      .filter((l        )          => l.length > 0);
    if (cleanLines.length > 0) {
      blocks.push(new QuestionBlock(currentNumber, cleanLines, currentCategory, currentForcedType, sequence));
      sequence += 1;
    }
    currentNumber = null;
    currentLines = [];
    currentForcedType = currentSectionForcedType;
    currentHasStructuredAnalysis = false;
  };

  const sourceLines = text.split('\n');
  for (let lineIndex = 0; lineIndex < sourceLines.length; lineIndex++) {
    const line = sourceLines[lineIndex].trim();
    if (line.length === 0) continue;
    if (isStructuredAnalysisLine(line)) {
      if (currentNumber !== null) {
        currentLines.push(line);
        currentHasStructuredAnalysis = true;
      }
      continue;
    }
    if (currentNumber === null && isPureFrontMatterLine(line)) continue;
    if (isMaterialIntroLine(line)) {
      flush();
      skippingMaterialIntro = true;
      continue;
    }
    if (currentNumber !== null &&
      shouldAttachSubjectiveAnswerMarkerToCurrentBlock(currentLines, line, currentForcedType)) {
      currentLines.push(line);
      skippingMaterialIntro = false;
      continue;
    }
    const section = parseSectionTitle(line);
    if (section !== null) {
      if (section.isAnswerSection) {
        flush();
        skippingGlobalAnswerSection = true;
        skippingMaterialIntro = false;
        continue;
      }
      flush();
      currentCategory = section.title.length > 0 ? section.title : category;
      currentSectionForcedType = section.forcedType !== null ? section.forcedType : forcedType;
      currentForcedType = currentSectionForcedType;
      skippingGlobalAnswerSection = false;
      skippingMaterialIntro = false;
      continue;
    }

    if (skippingGlobalAnswerSection) continue;

    const activeNumber = currentNumber;
    if (activeNumber !== null &&
      shouldKeepAsSubjectiveAnswerContinuation(
        currentLines, line, activeNumber, currentForcedType, sourceLines, lineIndex)) {
      currentLines.push(line);
      continue;
    }

    const explicitStart = parseQuestionStart(line);
    if (explicitStart !== null) {
      flush();
      skippingMaterialIntro = false;
      currentNumber = explicitStart.number;
      currentForcedType = explicitStart.forcedType !== null ? explicitStart.forcedType : currentSectionForcedType;
      currentLines = [];
      const remainder = explicitStart.remainder.trim();
      if (remainder.length > 0) {
        currentLines.push(remainder);
      }
      continue;
    }

    if (currentNumber === null) {
      if (skippingMaterialIntro) continue;
      if (allowUnnumbered && (isLikelyUnnumberedQuestionLine(line) || isLikelyTypedQuestionLine(line, forcedType))) {
        syntheticNumber += 1;
        currentNumber = syntheticNumber.toString();
        const typed = extractLeadingTypeLabel(line);
        currentForcedType = typed !== null ? typed.type : currentSectionForcedType;
        const typedRemainder = typed !== null && typed.remainder.trim().length > 0 ? typed.remainder : line;
        currentLines.push(typedRemainder);
      }
      continue;
    }

    if (allowUnnumbered && !currentHasStructuredAnalysis && shouldStartNextSyntheticBlock(currentLines, line)) {
      const parentNumber = currentNumber;
      flush();
      syntheticNumber += 1;
      currentNumber = syntheticQuestionNumber(parentNumber, syntheticNumber);
      const typed = extractLeadingTypeLabel(line);
      currentForcedType = typed !== null ? typed.type : currentSectionForcedType;
      const typedRemainder = typed !== null && typed.remainder.trim().length > 0 ? typed.remainder : line;
      currentLines.push(typedRemainder);
    } else {
      currentLines.push(line);
    }
  }

  flush();
  return blocks;
}

function parseQuestionStart(line        )                             {
  if (looksLikeStandaloneNumericTableValue(line)) return null;
  if (looksLikeNumericCodeOrDataLine(line)) return null;
  const bracketMatch = BRACKET_QUESTION_START_REGEX.exec(line);
  if (bracketMatch !== null) {
    const typed = extractLeadingTypeLabel(g(bracketMatch, 2));
    return new ParsedQuestionStart(
      g(bracketMatch, 1),
      typed !== null ? typed.remainder : g(bracketMatch, 2),
      typed !== null ? typed.type : null
    );
  }

  const interviewMatch = INTERVIEW_QUESTION_START_REGEX.exec(line);
  if (interviewMatch !== null) {
    const candidates = [g(interviewMatch, 1), g(interviewMatch, 2), g(interviewMatch, 3)];
    const rawNumber = candidates.find((c        )          => c.length > 0) ?? '';
    const number = normalizeQuestionIndex(rawNumber);
    const rest = g(interviewMatch, 4).trim();
    const isChineseOrdinalOnly = g(interviewMatch, 3).length > 0;
    if (number.length > 0 && (!isChineseOrdinalOnly || looksLikeInterviewQuestionRemainder(rest))) {
      const typed = extractLeadingTypeLabel(rest);
      return new ParsedQuestionStart(
        number,
        typed !== null ? typed.remainder : rest,
        typed !== null ? typed.type : null
      );
    }
  }

  const strictMatch = STRICT_QUESTION_START_REGEX.exec(line);
  if (strictMatch !== null) {
    const number = g(strictMatch, 1);
    if (isInvalidQuestionNumber(number)) return null;
    const typed = extractLeadingTypeLabel(g(strictMatch, 2));
    return new ParsedQuestionStart(
      number,
      typed !== null ? typed.remainder : g(strictMatch, 2),
      typed !== null ? typed.type : null
    );
  }

  const spacedMatch = SPACED_QUESTION_START_REGEX.exec(line);
  if (spacedMatch !== null) {
    const number = g(spacedMatch, 1);
    const rest = g(spacedMatch, 2);
    if (number.length <= 3 && !isInvalidQuestionNumber(number) && !looksLikeYearPrefix(number, rest)) {
      const typed = extractLeadingTypeLabel(rest);
      return new ParsedQuestionStart(
        number,
        typed !== null ? typed.remainder : rest,
        typed !== null ? typed.type : null
      );
    }
  }

  const gluedMatch = GLUED_QUESTION_START_REGEX.exec(line);
  if (gluedMatch !== null) {
    const number = g(gluedMatch, 1);
    const rest = g(gluedMatch, 2);
    if (number.length <= 2 && !isInvalidQuestionNumber(number) && rest.trim().length > 0) {
      const typed = extractLeadingTypeLabel(rest);
      return new ParsedQuestionStart(
        number,
        typed !== null ? typed.remainder : rest,
        typed !== null ? typed.type : null
      );
    }
  }

  return null;
}

function isInvalidQuestionNumber(number        )          {
  return toIntOrNull(number.trim()) === 0;
}

function looksLikeStandaloneNumericTableValue(line        )          {
  const normalized = line.trim();
  if (!STANDALONE_NUMERIC_TABLE_VALUE_REGEX.test(normalized)) return false;
  let digits = 0;
  for (const ch of normalized) {
    if (/[0-9]/.test(ch)) digits += 1;
  }
  if (digits >= 4) return true;
  if (DECIMAL_OR_EXPONENT_REGEX.test(normalized)) return true;
  return normalized === '0';
}

function looksLikeYearPrefix(number        , rest        )          {
  return number.length === 4 && rest.startsWith('年');
}

function isMaterialIntroLine(line        )          {
  return MATERIAL_LABEL_REGEX.test(line) || MATERIAL_INTRO_LINE_REGEX.test(line);
}

function shouldKeepAsSubjectiveAnswerContinuation(
  currentLines          ,
  line        ,
  currentNumber        ,
  forcedType               ,
  sourceLines          ,
  lineIndex        
)          {
  const answerMarkerIndex = findSubjectiveAnswerMarkerIndex(currentLines, forcedType);
  if (answerMarkerIndex < 0) return false;
  if (looksLikeTypedQuestionStart(line)) return false;
  if (TWO_PLUS_DIGIT_START_REGEX.test(line)) return false;
  if (QUESTION_WORD_START_REGEX.test(line)) return false;

  const numberedItem = parseNumberedSubjectiveItem(line);
  if (numberedItem === null) {
    return CHINESE_SUBJECTIVE_ITEM_REGEX.test(line);
  }

  const previousItemNumbers           = [];
  for (const l of currentLines.slice(answerMarkerIndex + 1)) {
    const item = parseNumberedSubjectiveItem(l);
    if (item !== null) previousItemNumbers.push(item.number);
  }
  const lastItemNumber = previousItemNumbers.length > 0
    ? previousItemNumbers[previousItemNumbers.length - 1]
    : null;
  const currentQuestionIndex = toIntOrNull(currentNumber.split('-')[0]);
  const isExpectedOfficialNext = currentQuestionIndex !== null && numberedItem.number === currentQuestionIndex + 1;
  const rollsBackFromAnswerItems = lastItemNumber !== null && numberedItem.number <= lastItemNumber;
  const breaksAnswerItemSequence = lastItemNumber !== null && numberedItem.number !== lastItemNumber + 1;
  const hasBlankSeparator = sourceLines
    .slice(Math.max(lineIndex - 2, 0), lineIndex)
    .some((l        )          => l.trim().length === 0);
  const looksLikeQuestion = looksLikeSubjectiveQuestionRemainder(numberedItem.content);
  const hasOwnAnswerMarkerAhead = hasAnswerMarkerAheadBeforeNextQuestion(sourceLines, lineIndex);

  const isHighConfidenceNextQuestion = isExpectedOfficialNext && (
    hasOwnAnswerMarkerAhead ||
    (rollsBackFromAnswerItems && looksLikeQuestion) ||
    (breaksAnswerItemSequence && looksLikeQuestion) ||
    (lastItemNumber === null && hasBlankSeparator && looksLikeQuestion)
  );
  if (isHighConfidenceNextQuestion) return false;

  if (lastItemNumber === null) {
    return numberedItem.number === 1 || !isExpectedOfficialNext;
  }
  if (numberedItem.number === lastItemNumber + 1) return true;
  if (numberedItem.number > lastItemNumber) return true;
  return !isExpectedOfficialNext;
}

function shouldAttachSubjectiveAnswerMarkerToCurrentBlock(
  currentLines          ,
  line        ,
  forcedType               
)          {
  if (currentLines.length === 0) return false;
  if (extractSubjectiveAnswerMarkerTail(line) === null) return false;
  if (currentLines.some((l        )          => isStandardOptionLine(l))) return false;
  if (forcedType === QuestionType.SHORT) return true;

  const questionPart = currentLines.join('\n');
  if (SUBJECTIVE_QUESTION_TYPE_REGEX.test(questionPart)) return true;
  return SUBJECTIVE_QUESTION_CUE_REGEX.test(questionPart);
}

function findSubjectiveAnswerMarkerIndex(currentLines          , forcedType               )         {
  let markerIndex = -1;
  for (let i = currentLines.length - 1; i >= 0; i--) {
    if (extractSubjectiveAnswerMarkerTail(currentLines[i]) !== null) {
      markerIndex = i;
      break;
    }
  }
  if (markerIndex < 0) return -1;
  if (forcedType === QuestionType.SHORT) return markerIndex;

  const questionPart = currentLines.slice(0, markerIndex).join('\n');
  if (SUBJECTIVE_QUESTION_TYPE_REGEX.test(questionPart)) return markerIndex;
  if (SUBJECTIVE_QUESTION_CUE_REGEX.test(questionPart)) return markerIndex;

  const markerLine = currentLines[markerIndex];
  if (SUBJECTIVE_CONTINUATION_MARKER_REGEX.test(markerLine)) return markerIndex;
  const markerTail = extractSubjectiveAnswerMarkerTail(markerLine) ?? '';
  if (markerTail.trim().length === 0 || SUBJECTIVE_ANSWER_INTRO_REGEX.test(markerTail)) return markerIndex;
  return -1;
}

function extractSubjectiveAnswerMarkerTail(line        )                {
  const match = SUBJECTIVE_ANSWER_MARKER_WITH_TAIL_REGEX.exec(line);
  if (match !== null) {
    return g(match, 1).trim();
  }
  if (BARE_SUBJECTIVE_ANSWER_MARKER_REGEX.test(line)) return '';
  return null;
}

function parseNumberedSubjectiveItem(line        )                                {
  const match = NUMBERED_SUBJECTIVE_ITEM_REGEX.exec(line);
  if (match === null) return null;
  const numberRaw = g(match, 1).length > 0 ? g(match, 1) : g(match, 2);
  const number = toIntOrNull(numberRaw);
  if (number === null) return null;
  const content = g(match, 3).trim();
  if (content.length === 0) return null;
  return new NumberedSubjectiveItem(number, content);
}

function looksLikeSubjectiveQuestionRemainder(content        )          {
  const normalized = content.trim();
  if (normalized.length === 0) return false;
  if (normalized.endsWith('？') || normalized.endsWith('?')) return true;
  return SUBJECTIVE_QUESTION_LEAD_REGEX.test(normalized);
}

function hasAnswerMarkerAheadBeforeNextQuestion(sourceLines          , currentLineIndex        )          {
  let nonBlankCount = 0;
  for (let index = currentLineIndex + 1; index < sourceLines.length; index++) {
    const nextLine = sourceLines[index].trim();
    if (nextLine.length === 0) continue;
    nonBlankCount += 1;
    if (extractSubjectiveAnswerMarkerTail(nextLine) !== null) return true;
    if (parseQuestionStart(nextLine) !== null) return false;
    if (isSectionHeading(nextLine)) return false;
    if (nonBlankCount >= 12) return false;
  }
  return false;
}

function hasSubjectiveContinuationContext(currentLines          )          {
  if (currentLines.some((l        )          => SUBJECTIVE_CONTINUATION_MARKER_REGEX.test(l))) return true;
  const combined = currentLines.join('\n');
  if (!SUBJECTIVE_QUESTION_TYPE_REGEX.test(combined)) return false;
  return currentLines.some((l        )          => ANSWER_LINE_REGEX.test(l));
}

function looksLikeTypedQuestionStart(line        )          {
  const start = parseQuestionStart(line);
  return start !== null && start.forcedType !== null;
}

function looksLikeInterviewQuestionRemainder(rest        )          {
  if (rest.trim().length === 0) return false;
  if (isSectionHeading(rest)) return false;
  if (INTERVIEW_EXCLUDE_REGEX.test(rest)) return false;
  return /[?？]/.test(rest) || INTERVIEW_INCLUDE_REGEX.test(rest);
}

function shouldStartNextSyntheticBlock(currentLines          , nextLine        )          {
  if (hasSubjectiveContinuationContext(currentLines)) return false;
  if (!isLikelyUnnumberedQuestionLine(nextLine)) return false;
  if (isStandardOptionLine(nextLine)) return false;
  const hasOption = currentLines.some((l        )          =>
    isStandardOptionLine(l) || hasCompactOptionSequence(l));
  const hasAnswer = currentLines.some((l        )          =>
    EMBEDDED_ANSWER_REGEX.test(l) || ANSWER_LINE_REGEX.test(l));
  return hasAnswer || hasOption;
}

function isLikelyTypedQuestionLine(line        , forcedType               )          {
  if (forcedType === null) return false;
  if (line.length < 2) return false;
  if (isStandardOptionLine(line)) return false;
  if (ANSWER_LINE_REGEX.test(line) || ANALYSIS_LINE_REGEX.test(line)) return false;
  if (isSectionHeading(line)) return false;
  return true;
}

function isPureFrontMatterLine(line        )          {
  const normalized = line.trim();
  if (normalized.length === 0) return false;
  return PURE_FRONT_MATTER_LINE_REGEX.test(normalized);
}

function isLikelyUnnumberedQuestionLine(line        )          {
  if (line.length < 4) return false;
  if (isPureFrontMatterLine(line)) return false;
  if (USAGE_PREFIX_REGEX.test(line)) return false;
  if (BRACKET_NOTE_PREFIX_REGEX.test(line)) return false;
  if (isStandardOptionLine(line)) return false;
  if (ANSWER_LINE_REGEX.test(line) || ANALYSIS_LINE_REGEX.test(line)) return false;
  if (isSectionHeading(line)) return false;
  const typed = extractLeadingTypeLabel(line);
  if (typed !== null && typed.remainder.trim().length > 0) return true;
  if (EMBEDDED_ANSWER_REGEX.test(line)) return true;
  if (looksLikeStandaloneCodeExpression(line)) return false;
  if (hasUnprotectedObjectiveMarker(line)) return true;
  if (hasUnprotectedEmptyParentheses(line)) return true;
  if (QUESTION_LEAD_WORD_REGEX.test(line)) return true;
  if (ENDING_PUNCT_REGEX.test(line)) return true;
  return false;
}

function hasUnprotectedObjectiveMarker(line        )          {
  UNNUMBERED_OBJECTIVE_MARKER_REGEX.lastIndex = 0;
  let m                        ;
  while ((m = UNNUMBERED_OBJECTIVE_MARKER_REGEX.exec(line)) !== null) {
    const v = g(m, 1);
    const token = v.length > 0 ? v : g(m, 2);
    if (!isProtectedParenthesizedToken(line, m.index, m.index + m[0].length - 1, token)) {
      return true;
    }
  }
  return false;
}

exports.splitQuestionBlocks = splitQuestionBlocks;
exports.QuestionBlock = QuestionBlock;
  };
  __factories["importer/parser/QuestionParser"] = function(__req, exports) {
/**
 * 混合策略题解析 — 1:1 移植自 Android QuestionParser.kt。
 * 标准解析为主路径；单题块出现明确紧凑信号且修复结果更完整时才替换。
 */
const { Question, QuestionType, Option } = __req("../../domain/Models");
const { splitQuestionBlocks, QuestionBlock } = __req("./QuestionBlockSplitter");
const { parseStandardText, parseStandardBlock } = __req("./StandardQuestionParser");
const { hasCompactPattern, compactOptionKeys, repair } = __req("./CompactQuestionRepair");
const { parseSectionTitle } = __req("./SectionTitleParser");
const { arraysEqual } = __req("../model/MultiBlankSupport");

const INLINE_METADATA_LABEL_REGEX = /(?:答案|正确答案|参考答案|标准答案|解析|答案解析|说明)\s*[:：]/;
const CHOICE_INTENT_REGEX = /(?:下列|以下).{0,24}(?:哪|正确|错误|不正确|符合)|选择|选出|最(?:合适|符合|恰当)|应(?:选择|选)/;
const SUBJECTIVE_LEAD_REGEX = /^(?:请|试)?(?:分别)?(?:说明|简述|阐述|论述|比较|解释|概述|谈谈|回答|分析)/;
const SUBJECTIVE_PURPOSE_REGEX = /(?:差异|区别|联系|原因|影响|措施|方法|原则|条件|优缺点|意义|作用|过程|依据|适用|如何|为什么|各自|分别)/;
const COMPARISON_QUESTION_REGEX = /(?:有何|有什么).*(?:区别|差异|联系)/;
const OBJECTIVE_ANSWER_STRICT_REGEX = /^[A-Ga-g\s,，、;；/\\]+$/;
const ANSWER_SEPARATOR_COLLAPSE_REGEX = /[\s,，、;；/\\]+/g;
const COMPACT_LETTERS_ONLY_REGEX = /^[A-G]+$/;

class Pair {
  first        ;
  second        ;
  constructor(first        , second        ) {
    this.first = first;
    this.second = second;
  }
}

class SectionChunk {
  title        ;
  forcedType               ;
  body        ;
  constructor(title        , forcedType               , body        ) {
    this.title = title;
    this.forcedType = forcedType;
    this.body = body;
  }
}

function parseStandard(text        )             {
  return parseStandardText(text);
}

function parseStandardFirst(
  text        ,
  forcedType                = null,
  category         = '',
  allowUnnumbered          = true
)             {
  const blocks = splitQuestionBlocks(text, forcedType, category, allowUnnumbered);
  const out             = [];
  for (const block of blocks) {
    const q = parseBlockStandardFirst(block);
    if (q !== null) out.push(q);
  }
  return out;
}

function parseCompact(text        )             {
  const preprocessed = repair(text);
  return parseStandardText(preprocessed);
}

function looksCompact(text        )          {
  return hasCompactPattern(text);
}

function parseSectioned(text        )             {
  const sections = splitBySections(text);
  if (sections.length === 0) return parseStandardFirst(text);

  const out             = [];
  for (const section of sections) {
    for (const q of parseStandardFirst(section.body, section.forcedType, section.title)) {
      out.push(q);
    }
  }
  return out;
}

function looksSectioned(text        )          {
  return text.split('\n').some((line        )          => {
    const section = parseSectionTitle(line.trim());
    return section !== null && !section.isAnswerSection;
  });
}

function parseBlockStandardFirst(block               )                  {
  const standard = parseStandardBlock(block);
  const rawBlock = block.lines.join('\n');
  const expectedOptionKeys = compactOptionKeys(rawBlock);
  if (!hasCompactPattern(rawBlock)) return standard;

  // 明确的主观题中，A./B./C. 很可能只是分项说明，不能按紧凑选择题拆分。
  if (expectedOptionKeys.length > 0 &&
    (block.forcedType === QuestionType.SHORT || block.forcedType === QuestionType.BLANK)) {
    return standard;
  }
  if (expectedOptionKeys.length > 0 && looksLikeSubjectiveEnumeration(standard)) return standard;
  if (expectedOptionKeys.length === 1) return standard;
  if (expectedOptionKeys.length >= 2 && isCompleteStandardQuestion(standard, expectedOptionKeys)) return standard;

  const repaired = repair(rawBlock);
  if (repaired === rawBlock) return standard;

  const repairedLines = repaired.split('\n')
    .map((l        )         => l.trim())
    .filter((l        )          => l.length > 0);
  if (repairedLines.length === 0) return standard;

  const fallback = parseStandardBlock(
    new QuestionBlock(block.number, repairedLines, block.category, block.forcedType, block.sequence));

  if (expectedOptionKeys.length === 0) {
    return inlineMetadataFallbackCanReplace(standard, fallback) ? fallback : standard;
  }

  return localFallbackCanReplace(block, standard, fallback, expectedOptionKeys) ? fallback : standard;
}

function inlineMetadataFallbackCanReplace(standard                 , fallback                 )          {
  if (fallback === null) return false;
  if (fallback.question.trim().length === 0) return false;
  if (standard === null) return fallback.answer.length > 0 || fallback.analysis.trim().length > 0;

  if (standard.answer.length > 0 && !arraysEqual(standard.answer, fallback.answer)) return false;
  if (standard.analysis.trim().length > 0 && standard.analysis !== fallback.analysis) return false;

  const standardOptions = standard.options.map((o        )       => new Pair(o.key, o.text));
  const fallbackOptions = fallback.options.map((o        )       => new Pair(o.key, o.text));
  const judgeUpgrade = standard.type === QuestionType.SHORT &&
    fallback.type === QuestionType.JUDGE &&
    standard.options.length === 0 &&
    fallback.answer.length > 0;
  if (!judgeUpgrade) {
    if (standard.type !== fallback.type) return false;
    if (!inlineMetadataOptionsPreserved(standardOptions, fallbackOptions)) return false;
  }

  const questionPreserved = fallback.question === standard.question ||
    standard.question.startsWith(fallback.question) ||
    standard.question.includes(fallback.question);
  if (!questionPreserved) return false;

  const answerImproved = standard.answer.length === 0 && fallback.answer.length > 0;
  const analysisImproved = standard.analysis.trim().length === 0 && fallback.analysis.trim().length > 0;
  return answerImproved || analysisImproved;
}

function inlineMetadataOptionsPreserved(standardOptions        , fallbackOptions        )          {
  if (standardOptions.length !== fallbackOptions.length) return false;
  for (let i = 0; i < standardOptions.length; i++) {
    const standardOption = standardOptions[i];
    const fallbackOption = fallbackOptions[i];
    if (standardOption.first !== fallbackOption.first) return false;
    if (standardOption.second === fallbackOption.second) continue;

    const standardText = standardOption.second.trim();
    const fallbackText = fallbackOption.second.trim();
    if (!(standardText.startsWith(fallbackText) &&
      INLINE_METADATA_LABEL_REGEX.test(standardText.substring(fallbackText.length)))) {
      return false;
    }
  }
  return true;
}

function isCompleteStandardQuestion(question                 , expectedOptionKeys          )          {
  if (question === null) return false;
  if (question.question.trim().length === 0) return false;

  const isObjective = question.type === QuestionType.SINGLE ||
    question.type === QuestionType.MULTIPLE ||
    question.type === QuestionType.JUDGE;
  if (!isObjective || question.options.length < 2) return false;

  const optionKeys = distinct(question.options.map((o        )         => o.key.toUpperCase()));
  if (!expectedOptionKeys.every((k        )          => optionKeys.includes(k))) return false;
  return question.answer.length === 0 ||
    question.answer.every((a        )          => optionKeys.includes(a.toUpperCase()));
}

function localFallbackCanReplace(
  block               ,
  standard                 ,
  fallback                 ,
  expectedOptionKeys          
)          {
  if (fallback === null) return false;
  if (fallback.question.trim().length === 0) return false;
  if (block.forcedType === QuestionType.SHORT || block.forcedType === QuestionType.BLANK) return false;

  const fallbackIsObjective = fallback.type === QuestionType.SINGLE ||
    fallback.type === QuestionType.MULTIPLE ||
    fallback.type === QuestionType.JUDGE;
  if (!fallbackIsObjective || fallback.options.length < 2) return false;

  const fallbackOptionKeys = distinct(fallback.options.map((o        )         => o.key.toUpperCase()));
  if (!expectedOptionKeys.every((k        )          => fallbackOptionKeys.includes(k))) return false;
  if (fallback.answer.some((a        )          => !fallbackOptionKeys.includes(a.toUpperCase()))) return false;

  // “AB / A,B / A B”属于合法的紧凑客观答案，不能因为标准结果暂时是 SHORT
  // 就被当成文本答案拦截；只有无法严格归一化为现有选项键的内容才视为主观答案。
  const standardAnswerRaw = standard !== null ? standard.answer : [];
  const standardAnswer = normalizeLocalObjectiveAnswer(standardAnswerRaw, expectedOptionKeys);
  const fallbackAnswer = normalizeLocalObjectiveAnswer(fallback.answer, expectedOptionKeys);
  const standardHasTextAnswer = standardAnswerRaw.length > 0 && standardAnswer === null;
  if (standardHasTextAnswer) {
    if (!arraysEqual(fallback.answer, standardAnswerRaw)) return false;
    if (fallback.type !== (standard !== null ? standard.type : null)) return false;
  } else if (standardAnswer !== null && standardAnswer.length > 0) {
    if (fallbackAnswer === null || !arraysEqual(fallbackAnswer, standardAnswer)) return false;
  }

  return questionStructureScore(fallback, expectedOptionKeys) >
    questionStructureScore(standard, expectedOptionKeys);
}

function normalizeLocalObjectiveAnswer(answers          , expectedOptionKeys          )                  {
  if (answers.length === 0) return [];
  if (expectedOptionKeys.length === 0) return null;

  const raw = answers.join(',').trim()
    .replace(/^[[\]【】()（）]+/, '')
    .replace(/[[\]【】()（）]+$/, '')
    .trim();
  if (raw.trim().length === 0) return [];

  // 严格限制为选项字母及分隔符，避免把“AB法、A方案、AI”等文本答案拆成字母。
  if (!OBJECTIVE_ANSWER_STRICT_REGEX.test(raw)) return null;
  const compact = raw.replace(ANSWER_SEPARATOR_COLLAPSE_REGEX, '').toUpperCase();
  if (compact.length === 0 || !COMPACT_LETTERS_ONLY_REGEX.test(compact)) return null;

  const letters = compact.split('');
  const normalized = distinct(letters);
  // 重复字母（如 AA / A,A）不是合法多选答案，不能作为题型转换依据。
  if (normalized.length !== letters.length) return null;
  if (normalized.some((l        )          => !expectedOptionKeys.includes(l))) return null;
  return normalized.slice().sort();
}

function looksLikeSubjectiveEnumeration(question                 )          {
  if (question === null) return false;
  if (question.type !== QuestionType.SHORT && question.type !== QuestionType.BLANK) return false;

  const stem = question.question.trim();
  if (CHOICE_INTENT_REGEX.test(stem)) return false;

  const subjectiveLead = SUBJECTIVE_LEAD_REGEX.test(stem);
  const subjectivePurpose = SUBJECTIVE_PURPOSE_REGEX.test(stem);
  const comparisonQuestion = COMPARISON_QUESTION_REGEX.test(stem);
  return (subjectiveLead && subjectivePurpose) || comparisonQuestion;
}

function questionStructureScore(question                 , expectedOptionKeys          )         {
  if (question === null) return -536870912; // Int.MIN_VALUE / 4
  if (question.question.trim().length === 0) return -536870912;

  let score = 100;
  const optionKeys = distinct(question.options.map((o        )         => o.key.toUpperCase()));
  const isObjective = question.type === QuestionType.SINGLE ||
    question.type === QuestionType.MULTIPLE ||
    question.type === QuestionType.JUDGE;

  if (expectedOptionKeys.length > 0) {
    const covered = expectedOptionKeys.filter((k        )          => optionKeys.includes(k)).length;
    score += covered * 35;
    score -= (expectedOptionKeys.length - covered) * 55;
    score += isObjective ? 80 : -180;
  } else if (isObjective) {
    score += question.options.length >= 2 ? 60 : -100;
  }

  if (isObjective) {
    if (question.options.length >= 2) {
      score += 40;
    } else if (question.options.length === 0) {
      score -= 100;
    } else {
      score -= 60;
    }
    if (question.answer.length > 0) {
      score += question.answer.every((a        )          => optionKeys.includes(a.toUpperCase())) ? 35 : -90;
    }
  } else if (expectedOptionKeys.length > 0) {
    score -= 120;
  }

  if (question.analysis.trim().length > 0) score += 5;
  return score;
}

function splitBySections(text        )                 {
  const chunks                 = [];
  let currentTitle = '';
  let currentType                = null;
  let currentLines           = [];
  let sawSection = false;

  const flush = ()       => {
    const body = currentLines.join('\n').trim();
    if (body.length > 0) {
      chunks.push(new SectionChunk(currentTitle, currentType, body));
    }
    currentLines = [];
  };

  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    if (line.length === 0) {
      currentLines.push(rawLine);
      continue;
    }

    const section = parseSectionTitle(line);
    if (section !== null && !section.isAnswerSection) {
      flush();
      sawSection = true;
      currentTitle = section.title;
      currentType = section.forcedType;
    } else {
      currentLines.push(rawLine);
    }
  }
  flush();

  return sawSection ? chunks : [];
}

function distinct(values          )           {
  const seen = new Set        ();
  const out           = [];
  for (const v of values) {
    if (!seen.has(v)) {
      seen.add(v);
      out.push(v);
    }
  }
  return out;
}

exports.parseStandard = parseStandard;
exports.parseStandardFirst = parseStandardFirst;
exports.parseCompact = parseCompact;
exports.looksCompact = looksCompact;
exports.parseSectioned = parseSectioned;
exports.looksSectioned = looksSectioned;
  };
  __factories["importer/parser/QuestionTextNormalizer"] = function(__req, exports) {
/**
 * 题库文本规范化 — 1:1 移植自 Android QuestionTextNormalizer.kt。
 */

const PROFILE_HEADER_MARKER = /^.*?(?:姓名|单位|岗位|班级|部门)\s*[:：]\s*(?=(?:第\s*)?\d{1,4}\s*(?:题)?\s*[.、．:：)）])/;

function normalizeFullWidthAscii(text        )         {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code === 0x3000) {
      out += ' ';
    } else if (code >= 0xFF01 && code <= 0xFF5E) {
      out += String.fromCharCode(code - 0xFEE0);
    } else {
      out += text.charAt(i);
    }
  }
  return out;
}

function stripProfileHeaderBeforeQuestion(line        )         {
  // 表格行的制表符是列分隔符。开头的制表符表示第一列为空。
  if (line.includes('\t')) return line;
  return line.replace(PROFILE_HEADER_MARKER, '').replace(/^\s+/, '');
}

function isNoiseLine(line        )          {
  if (line.trim().length === 0) {
    return false;
  }
  if (/^第\s*\d+\s*页\s*(?:共\s*\d+\s*页)?$/.test(line)) {
    return true;
  }
  if (/^-?\d{8,}$/.test(line)) {
    return true;
  }
  if (/^(?:绝密|请勿外传|忽略此处\.\.)$/.test(line)) {
    return true;
  }
  return false;
}

function normalizeText(raw        )         {
  if (raw.trim().length === 0) {
    return '';
  }
  const replaced = normalizeFullWidthAscii(raw)
    .replace(/\uFEFF/g, '')
    .replace(/\uFE0F/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\u3000/g, ' ')
    .replace(/（/g, '(')
    .replace(/）/g, ')')
    .replace(/：/g, ':')
    .replace(/．/g, '.')
    .replace(/，/g, ',')
    .replace(/；/g, ';')
    .replace(/【/g, '[')
    .replace(/】/g, ']')
    .replace(/✔/g, '√')
    .replace(/✅/g, '√')
    .replace(/☑/g, '√')
    .replace(/✘/g, '×')
    .replace(/✖/g, '×')
    .replace(/❌/g, '×')
    .replace(/❎/g, '×')
    .replace(/√/g, '√')
    .replace(/×/g, '×');
  const lines = replaced.split('\n')
    .map((line        )         => stripProfileHeaderBeforeQuestion(line.replace(/\s+$/, '')))
    .filter((line        )          => !isNoiseLine(line.trim()));
  return lines.join('\n')
    .replace(/ {2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^[ \n]+|[ \n]+$/g, '');
}

exports.normalizeText = normalizeText;
  };
  __factories["importer/parser/QuestionTypeLabelParser"] = function(__req, exports) {
/**
 * 题型标签解析 — 1:1 移植自 Android QuestionTypeLabelParser.kt。
 */
const { QuestionType } = __req("../../domain/Models");

class LeadingTypeLabel {
  type        ;
  label        ;
  remainder        ;
  constructor(type        , label        , remainder        ) {
    this.type = type;
    this.label = label;
    this.remainder = remainder;
  }
}

const WRAPPERS             = [
  ['【', '】'], ['[', ']'], ['（', '）'], ['(', ')'],
  ['〔', '〕'], ['〖', '〗'], ['《', '》']
];

class AliasGroup {
  aliases          ;
  type        ;
  constructor(aliases          , type        ) {
    this.aliases = aliases;
    this.type = type;
  }
}

class AliasEntry {
  alias        ;
  type        ;
  constructor(alias        , type        ) {
    this.alias = alias;
    this.type = type;
  }
}

const ALIAS_GROUPS               = [
  new AliasGroup(['单项选择题', '单选题', '选择题', '单项选择', '单选'], QuestionType.SINGLE),
  new AliasGroup(['不定项选择题', '多项选择题', '多选题', '不定项选择', '多项选择', '多选'], QuestionType.MULTIPLE),
  new AliasGroup(['判断题', '是非题', '对错题', '判断', '是非', '对错'], QuestionType.JUDGE),
  new AliasGroup(['填空题', '补全题', '填空', '补全'], QuestionType.BLANK),
  new AliasGroup([
    '结构化面试题', '公考面试题', '公务员面试题', '材料分析题', '案例分析题',
    '名词解释', '论述题', '简答题', '问答题', '面试题', '综合题',
    '结构化面试', '公考面试', '公务员', '材料分析', '案例分析',
    '论述', '简答', '问答', '面试', '综合'
  ], QuestionType.SHORT)
];

// 按别名长度降序排列（先匹配更长的别名）
const ALIASES_BY_LENGTH               = (() => {
  const flat               = [];
  for (const group of ALIAS_GROUPS) {
    for (const alias of group.aliases) {
      flat.push(new AliasEntry(alias, group.type));
    }
  }
  flat.sort((a            , b            )         => b.alias.length - a.alias.length);
  return flat;
})();

const LEADING_DELIMITERS           = [':', '：', '-', '－', '—', '、', '.', '．', '(', '（', '[', '【', '〔', '〖', '《'];

function unwrap(raw        )         {
  const text = raw.trim();
  for (const [open, close] of WRAPPERS) {
    if (text.startsWith(open) && text.endsWith(close) && text.length > open.length + close.length) {
      return text.substring(open.length, text.length - close.length).trim();
    }
  }
  return text;
}

function cleanLeadingRemainder(raw        )         {
  return raw.replace(/^\s+/, '')
    .replace(/^[:：\-－—]+/, '')
    .replace(/^\s+/, '');
}

function parseTypeLabel(raw        )                {
  const label = unwrap(raw).trim().replace(/[:：]+$/, '');
  for (const entry of ALIASES_BY_LENGTH) {
    if (label === entry.alias) {
      return entry.type;
    }
  }
  return null;
}

function extractLeadingTypeLabel(raw        )                          {
  const text = raw.replace(/^\s+/, '');
  if (text.length === 0) {
    return null;
  }

  for (const [open, close] of WRAPPERS) {
    if (text.startsWith(open)) {
      const end = text.indexOf(close, open.length);
      if (end > open.length) {
        const label = text.substring(open.length, end).trim();
        const type = parseTypeLabel(label);
        if (type !== null) {
          const remainder = cleanLeadingRemainder(text.substring(end + close.length));
          return new LeadingTypeLabel(type, label, remainder);
        }
      }
    }
  }

  for (const entry of ALIASES_BY_LENGTH) {
    if (text.startsWith(entry.alias)) {
      const next = text.length > entry.alias.length ? text.charAt(entry.alias.length) : null;
      if (next === null || /\s/.test(next) || LEADING_DELIMITERS.includes(next)) {
        const remainder = cleanLeadingRemainder(text.substring(entry.alias.length));
        return new LeadingTypeLabel(entry.type, entry.alias, remainder);
      }
    }
  }

  return null;
}

function hasLeadingTypeLabel(raw        )          {
  return extractLeadingTypeLabel(raw) !== null;
}

exports.parseTypeLabel = parseTypeLabel;
exports.extractLeadingTypeLabel = extractLeadingTypeLabel;
exports.hasLeadingTypeLabel = hasLeadingTypeLabel;
exports.LeadingTypeLabel = LeadingTypeLabel;
  };
  __factories["importer/parser/QuizImportParser"] = function(__req, exports) {
/**
 * 导入解析编排器 — 1:1 移植自 Android QuizImportParser.kt。
 * parseStandardText / parseDualText 是整个导入链路的入口。
 */
const { Question, QuestionType, Option } = __req("../../domain/Models");
const { ImportWarning, WarningLevel, ImportDiagnostics, ImportResult } = __req("../model/ImportModels");
const { score } = __req("../score/ImportStrategyScorer");
const { validate } = __req("../validate/ImportValidator");
const { normalizeText } = __req("./QuestionTextNormalizer");
const { hasAnswerSection, splitSections, parseAnswerSection } = __req("./AnswerSectionParser");
const { rewrite: rewriteSharedStem, rewriteTypedChoiceGroups } = __req("./SharedStemQuestionFallbackParser");
const { parseStandardFirst } = __req("./QuestionParser");
const { parseExcelTable } = __req("./ExcelQuestionTableParser");
const { shouldTryFullPaper, parseFullPaper, looksLikeFullPaper } = __req("./FullPaperFallbackStrategy");
const { mergeAuto } = __req("./DualFileMerger");
const { parseAnswers, ParsedAnswerEntry } = __req("./AnswerParser");
const { splitQuestionBlocks } = __req("./QuestionBlockSplitter");
const { hasCompactOptionSequence } = __req("./CompactQuestionRepair");
const { cloneQuestion } = __req("../model/MultiBlankSupport");
const { JsonImportPreview, parseStandaloneJsonPreview } = __req("../../state/BackupCodec");

const PURE_FRONT_MATTER_FRAGMENT_REGEX = /^(?:[【\[]?\s*)?(?:绝密|密卷|注意事项(?:\s*[:：].*)?|说明\s*[:：]\s*(?:请|考试|答题|作答|时间|考生).*|请(?:认真|仔细)作答|请在规定时间内完成(?:答题|作答)|请将答案(?:填写|填涂|写在|写到).*|请用\s*2B.*|请勿.*|答题前.*|答题卡.*|考试时间\s*[:：].*|时间\s*[:：].*|在考试结束.*|考试结束.*|全部测验到此结束.*|祝各位考生.*|监考老师.*)(?:\s*[】\]])?$/i;
const MISPARSED_CHOICE_CUE_REGEX = /(?:下列|以下|哪项|哪个|选择|选出|正确|错误|不正确|最合适|最符合)/;
const SUBJECTIVE_CATEGORY_REGEX = /(?:简答|填空|问答|论述|主观|案例分析|材料分析)/;
const CHOICE_INTENT_REGEX = /(?:下列|以下).{0,24}(?:哪|正确|错误|不正确|符合)|选择|选出|最(?:合适|符合|恰当)|应(?:选择|选)/;
const SUBJECTIVE_LEAD_REGEX = /^(?:请|试)?(?:分别)?(?:说明|简述|阐述|论述|比较|解释|概述|谈谈|回答|分析)/;
const SUBJECTIVE_PURPOSE_REGEX = /(?:差异|区别|联系|原因|影响|措施|方法|原则|条件|优缺点|意义|作用|过程|依据|适用|如何|为什么|各自|分别)/;
const COMPARISON_REGEX = /(?:有何|有什么).*(?:区别|差异|联系)/;
const FRONT_MATTER_CONTAMINATION_REGEX = /(?:^|\s)(?:说明\s*[:：]|注意事项|密卷|绝密|祝各位考生|请仔细阅读|监考老师|请用\s*2B|答题卡|请勿|考试时间\s*[:：]|时间\s*[:：])/;
const STRICT_OBJECTIVE_CHARS_REGEX = /^[A-Ga-g\s,，、;；/\\]+$/;
const ANSWER_SEPARATOR_COLLAPSE_REGEX = /[\s,，、;；/\\]+/g;
const COMPACT_LETTERS_ONLY_REGEX = /^[A-G]+$/;
const SENTENCE_FRAGMENT_SPLIT_REGEX = /[。；;!?！？]+/;

class Candidate {
  name        ;
  questions            ;
  warnings                 ;
  score        ;
  constructor(name        , questions            , warnings                 , score        ) {
    this.name = name;
    this.questions = questions;
    this.warnings = warnings;
    this.score = score;
  }
}

class AnswerCandidateSource {
  name        ;
  answers                     ;
  constructor(name        , answers                     ) {
    this.name = name;
    this.answers = answers;
  }
}

function parseStandardText(raw        )               {
  const jsonResult = parseJsonQuestionBank(raw);
  if (jsonResult !== null) return jsonResult;
  const normalized = normalizeText(raw);
  const grouped = rewriteTypedChoiceGroups(normalized);
  const prepared = grouped ?? normalized;
  const candidates              = [];
  const hasSection = hasAnswerSection(prepared);
  const questionArea = hasSection
    ? splitSections(prepared).questionArea
    : prepared;

  const rewrittenQuestionArea = rewriteSharedStem(questionArea);
  const primaryQuestions = parseStandardFirst(rewrittenQuestionArea ?? questionArea);
  let primaryCandidate           ;
  if (hasSection) {
    const answerEntries = parseAnswerSection(prepared);
    const merged = mergeAuto(primaryQuestions, answerEntries);
    primaryCandidate = buildCandidate(
      buildPrimaryStrategyName(rewrittenQuestionArea !== null, true, merged.name, grouped !== null),
      merged.questions,
      merged.warnings
    );
  } else {
    primaryCandidate = buildCandidate(
      buildPrimaryStrategyName(rewrittenQuestionArea !== null, false, '', grouped !== null),
      primaryQuestions
    );
  }
  candidates.push(primaryCandidate);

  const tableQuestions = parseExcelTable(normalized);
  const tableCandidate = tableQuestions.length > 0
    ? buildCandidate('Excel/CSV 表格题库解析', tableQuestions)
    : null;
  if (tableCandidate !== null) candidates.push(tableCandidate);

  // 整卷兜底是否需要启动，必须依据答案合并前的题目结构判断。
  const fullPaperCandidate = shouldTryFullPaper(prepared, primaryQuestions)
    ? buildFullPaperCandidate(parseFullPaper(prepared), '整卷真题复杂兜底解析')
    : null;
  if (fullPaperCandidate !== null) candidates.push(fullPaperCandidate);

  const best = chooseBestCandidate(prepared, primaryCandidate, tableCandidate, fullPaperCandidate);

  return buildResult(normalized, candidates, best);
}

function parseJsonQuestionBank(raw        )                      {
  const text = raw.trim();
  if (!text.startsWith('[') && !text.startsWith('{')) return null;
  let preview                          ;
  try {
    preview = parseStandaloneJsonPreview(text, Date.now());
  } catch (_err) {
    // 文本题库也可能以 [单选题] 开头。
    return null;
  }
  if (preview === null) return null;
  if (preview.kind !== 'question_array' && preview.kind !== 'single_bank') {
    const warning = new ImportWarning(WarningLevel.ERROR, null, '多题库和完整备份请从设置页导入');
    return new ImportResult([], 'JSON 导入', [warning], new ImportDiagnostics());
  }

  const bank = preview.banks[0];
  const reservedIds = new Set        (bank.questions.map((q          )         => q.id));
  const usedIds = new Set        ();
  for (let index = 0; index < bank.questions.length; index++) {
    const question = bank.questions[index];
    if (question.number.trim().length === 0) question.number = String(index + 1);
    if (question.id.trim().length === 0 || usedIds.has(question.id)) {
      let id = `json-q-${index + 1}`;
      while (reservedIds.has(id)) id += '-1';
      question.id = id;
      reservedIds.add(id);
    }
    usedIds.add(question.id);
  }
  const candidate = buildCandidate('JSON 题库解析', bank.questions);
  return buildResult(text, [candidate], candidate, candidate.questions.length, bank.name);
}

function parseDualText(questionText        , answerText        )               {
  const normalizedQuestion = normalizeText(questionText);
  const normalizedAnswer = normalizeText(answerText);
  const questionCandidates              = [];

  const rewrittenQuestion = rewriteSharedStem(normalizedQuestion);
  const primaryQuestionCandidate = buildCandidate(
    buildPrimaryStrategyName(rewrittenQuestion !== null, false),
    parseStandardFirst(rewrittenQuestion ?? normalizedQuestion)
  );
  questionCandidates.push(primaryQuestionCandidate);

  const tableQuestions = parseExcelTable(normalizedQuestion);
  const tableQuestionCandidate = tableQuestions.length > 0
    ? buildCandidate('Excel/CSV 表格题目解析', tableQuestions)
    : null;
  if (tableQuestionCandidate !== null) questionCandidates.push(tableQuestionCandidate);

  const fullPaperQuestionCandidate = shouldTryFullPaper(normalizedQuestion, primaryQuestionCandidate.questions)
    ? buildFullPaperCandidate(parseFullPaper(normalizedQuestion), '整卷真题复杂题目兜底解析')
    : null;
  if (fullPaperQuestionCandidate !== null) questionCandidates.push(fullPaperQuestionCandidate);

  const answerCandidates                          = [];
  const plainAnswers = parseAnswers(normalizedAnswer);
  if (plainAnswers.length > 0) answerCandidates.push(new AnswerCandidateSource('普通答案表', plainAnswers));
  const sectionAnswers = parseAnswerSection(normalizedAnswer);
  if (sectionAnswers.length > 0) answerCandidates.push(new AnswerCandidateSource('答案分区表', sectionAnswers));
  const fullParsedQuestions = parseStandardFirst(normalizedAnswer)
    .filter((q          )          => q.answer.length > 0);
  const fullParsedAnswers = fullParsedQuestions.map((question          , index        )                    => {
    const entry = new ParsedAnswerEntry(question.number, question.answer, question.type, '', index);
    entry.analysis = question.analysis;
    return entry;
  });
  if (fullParsedAnswers.length > 0) answerCandidates.push(new AnswerCandidateSource('完整题库答案兜底', fullParsedAnswers));
  const mixedSeen = new Set        ();
  const mixed                      = [];
  for (const entry of plainAnswers.concat(sectionAnswers).concat(fullParsedAnswers)) {
    const key = `${entry.type}|${entry.number}|${entry.sequence}`;
    if (!mixedSeen.has(key)) {
      mixedSeen.add(key);
      mixed.push(entry);
    }
  }
  if (mixed.length > 0) answerCandidates.push(new AnswerCandidateSource('混合答案来源', mixed));

  const mergedCandidates              = [];
  const mergeQuestionCandidate = (questionCandidate                  )                   => {
    if (questionCandidate === null) return null;
    let best                   = null;
    for (const source of answerCandidates) {
      const merged = mergeAuto(questionCandidate.questions, source.answers);
      const candidate = buildCandidate(
        `${questionCandidate.name} + ${source.name}/${merged.name}`,
        merged.questions,
        merged.warnings
      );
      mergedCandidates.push(candidate);
      if (best === null || candidate.score > best.score) {
        best = candidate;
      }
    }
    return best ?? questionCandidate;
  };

  // 各题目策略先分别完成答案合并，再按受控规则选择题目策略，避免提前淘汰
  // “未合并答案时看不出优势、合并后才正确”的候选。
  const mergedPrimaryCandidate = mergeQuestionCandidate(primaryQuestionCandidate) ?? primaryQuestionCandidate;
  const mergedTableCandidate = mergeQuestionCandidate(tableQuestionCandidate);
  const mergedFullPaperCandidate = mergeQuestionCandidate(fullPaperQuestionCandidate);
  const best = chooseBestCandidate(
    normalizedQuestion,
    mergedPrimaryCandidate,
    mergedTableCandidate,
    mergedFullPaperCandidate
  );
  const diagnosticCandidates = questionCandidates.concat(mergedCandidates);

  return buildResult(
    normalizedQuestion + '\n' + normalizedAnswer,
    diagnosticCandidates,
    best
  );
}

function buildPrimaryStrategyName(
  hasSharedStemRewrite         ,
  hasAnswerSection         ,
  mergeName         = '',
  hasTypedChoiceGroupRewrite          = false
)         {
  let localFallback = '标准优先解析（单题紧凑修复）';
  if (hasTypedChoiceGroupRewrite) {
    localFallback = '标准优先解析（单题紧凑修复 + 共用题组解析）';
  } else if (hasSharedStemRewrite) {
    localFallback = '标准优先解析（单题紧凑修复 + 共用题干局部兜底）';
  }
  return hasAnswerSection ? `${localFallback} + 答案集中区识别/${mergeName}` : localFallback;
}

function buildFullPaperCandidate(questions            , name        )                   {
  if (questions.length === 0) return null;
  return buildCandidate(name, questions);
}

function chooseBestCandidate(
  normalized        ,
  primaryCandidate           ,
  tableCandidate                  ,
  fullPaperCandidate                  
)            {
  let best = primaryCandidate;

  if (tableCandidate !== null && shouldUseSpecializedTable(primaryCandidate, tableCandidate)) {
    best = tableCandidate;
  }

  if (fullPaperCandidate !== null && shouldUseFullPaper(normalized, best, fullPaperCandidate)) {
    best = fullPaperCandidate;
  }

  return best;
}

function shouldUseSpecializedTable(primary           , table           )          {
  if (primary.questions.length === 0) return true;
  const primaryErrors = primary.warnings.filter((w               )          => w.level === WarningLevel.ERROR).length;
  const tableErrors = table.warnings.filter((w               )          => w.level === WarningLevel.ERROR).length;
  const countFloor = Math.max(Math.floor(primary.questions.length * 0.8), 1);
  const preservesMostQuestions = table.questions.length >= countFloor;
  const materiallyCleaner = tableErrors < primaryErrors || table.score >= primary.score + 30;
  return preservesMostQuestions && materiallyCleaner;
}

function shouldUseFullPaper(
  normalized        ,
  primary           ,
  fullPaper           
)          {
  if (!looksLikeFullPaper(normalized)) return false;
  if (fullPaper.questions.length === 0) return false;
  if (primary.questions.length === 0) return true;

  const primaryCount = primary.questions.length;
  const fullCount = fullPaper.questions.length;
  const primaryErrors = primary.warnings.filter((w               )          => w.level === WarningLevel.ERROR).length;
  const fullErrors = fullPaper.warnings.filter((w               )          => w.level === WarningLevel.ERROR).length;
  const primarySuspiciousSubjective = primary.questions.filter(looksLikeMisparsedObjectiveQuestion).length;
  const fullSuspiciousSubjective = fullPaper.questions.filter(looksLikeMisparsedObjectiveQuestion).length;
  const primaryShortStem = primary.questions.filter((q          )          =>
    q.question.trim().length <= 3 && q.options.length === 0).length;
  const fullShortStem = fullPaper.questions.filter((q          )          =>
    q.question.trim().length <= 3 && q.options.length === 0).length;
  const primaryFrontMatter = primary.questions.filter((q          )          =>
    containsFrontMatterContamination(q.question)).length;
  const fullFrontMatter = fullPaper.questions.filter((q          )          =>
    containsFrontMatterContamination(q.question)).length;
  const primaryValidObjective = primary.questions.filter(isStructurallyValidObjectiveQuestion).length;
  const fullValidObjective = fullPaper.questions.filter(isStructurallyValidObjectiveQuestion).length;

  if (downgradesExplicitSubjectiveQuestions(primary.questions, fullPaper.questions)) return false;

  const primaryOverallUnreliable =
    primaryErrors >= Math.max(Math.floor(primaryCount / 5), 2) ||
    primarySuspiciousSubjective >= Math.max(Math.floor(primaryCount / 5), 2) ||
    primaryShortStem >= 3 ||
    primaryFrontMatter > 0;

  // 双文件/密集整卷中，标准路径可能只得到少量“看起来正常”的题，因而没有错误告警。
  // 此时允许结构完整的整卷候选凭“明确补回多题”接管，但必须同时满足客观结构、
  // 错误数和前言污染均不退化，避免重新回到按总分自由覆盖标准结果。
  const recoveryGain = Math.max(Math.floor(primaryCount / 10), 2);
  const strongMissingQuestionRecovery =
    fullCount >= primaryCount + recoveryGain &&
    fullValidObjective >= primaryValidObjective + recoveryGain &&
    fullErrors <= primaryErrors &&
    fullShortStem <= primaryShortStem &&
    fullFrontMatter <= primaryFrontMatter &&
    fullValidObjective * 10 >= fullCount * 7;
  if (!primaryOverallUnreliable && !strongMissingQuestionRecovery) return false;

  const countIsReasonable = fullCount >= Math.max(Math.floor(primaryCount * 0.7), 3);
  const concreteStructureGain =
    fullErrors < primaryErrors ||
    strongMissingQuestionRecovery ||
    fullSuspiciousSubjective < primarySuspiciousSubjective ||
    fullValidObjective >= primaryValidObjective + 2 ||
    fullShortStem < primaryShortStem ||
    fullFrontMatter < primaryFrontMatter;
  const scoreDoesNotRegressMaterially = fullPaper.score >= primary.score - 20;

  return countIsReasonable && concreteStructureGain && scoreDoesNotRegressMaterially;
}

function looksLikeMisparsedObjectiveQuestion(question          )          {
  if (question.type !== QuestionType.SHORT && question.type !== QuestionType.BLANK) return false;
  if (isExplicitSubjectiveQuestion(question)) return false;
  if (question.options.length > 0) return false;
  if (hasCompactOptionSequence(question.question)) return true;
  return MISPARSED_CHOICE_CUE_REGEX.test(question.question);
}

function isStructurallyValidObjectiveQuestion(question          )          {
  const isObjective = question.type === QuestionType.SINGLE ||
    question.type === QuestionType.MULTIPLE ||
    question.type === QuestionType.JUDGE;
  if (!isObjective || question.options.length < 2) return false;
  const optionKeys = question.options.map((o        )         => o.key.toUpperCase());
  return question.answer.length === 0 ||
    question.answer.every((a        )          => optionKeys.includes(a.toUpperCase()));
}

function isExplicitSubjectiveQuestion(question          )          {
  if (question.type !== QuestionType.SHORT && question.type !== QuestionType.BLANK) return false;
  if (SUBJECTIVE_CATEGORY_REGEX.test(question.category)) {
    return true;
  }
  if (looksLikeSubjectivePrompt(question.question)) return true;
  return question.answer.length > 0 && strictObjectiveAnswer(question.answer) === null;
}

function looksLikeSubjectivePrompt(stem        )          {
  const normalized = stem.trim();
  if (CHOICE_INTENT_REGEX.test(normalized)) return false;

  const subjectiveLead = SUBJECTIVE_LEAD_REGEX.test(normalized);
  const subjectivePurpose = SUBJECTIVE_PURPOSE_REGEX.test(normalized);
  const comparisonQuestion = COMPARISON_REGEX.test(normalized);
  return (subjectiveLead && subjectivePurpose) || comparisonQuestion;
}

function containsFrontMatterContamination(stem        )          {
  const prefix = stem.trim().substring(0, 140);
  if (prefix.length === 0) return false;
  return FRONT_MATTER_CONTAMINATION_REGEX.test(prefix);
}

function strictObjectiveAnswer(answers          )                  {
  if (answers.length === 0) return [];
  const raw = answers.join(',').trim()
    .replace(/^[[\]【】()（）]+/, '')
    .replace(/[[\]【】()（）]+$/, '')
    .trim();
  if (raw.trim().length === 0) return [];
  if (!STRICT_OBJECTIVE_CHARS_REGEX.test(raw)) return null;
  const compact = raw.replace(ANSWER_SEPARATOR_COLLAPSE_REGEX, '').toUpperCase();
  if (!COMPACT_LETTERS_ONLY_REGEX.test(compact)) return null;
  const letters = compact.split('');
  const normalized           = [];
  const seen = new Set        ();
  for (const l of letters) {
    if (!seen.has(l)) {
      seen.add(l);
      normalized.push(l);
    }
  }
  if (normalized.length !== letters.length) return null;
  return normalized.slice().sort();
}

function downgradesExplicitSubjectiveQuestions(
  primaryQuestions            ,
  fullPaperQuestions            
)          {
  const fullByNumber = new Map                    ();
  for (const q of fullPaperQuestions) {
    const group = fullByNumber.get(q.number);
    if (group !== undefined) {
      group.push(q);
    } else {
      fullByNumber.set(q.number, [q]);
    }
  }
  for (let index = 0; index < primaryQuestions.length; index++) {
    const primaryQuestion = primaryQuestions[index];
    if (!isExplicitSubjectiveQuestion(primaryQuestion)) continue;
    const byNumber = fullByNumber.get(primaryQuestion.number);
    const candidate = (byNumber !== undefined && byNumber.length > 0 ? byNumber[0] : null) ??
      (index < fullPaperQuestions.length ? fullPaperQuestions[index] : null);
    if (candidate === null) continue;
    if (candidate.type === QuestionType.SINGLE ||
      candidate.type === QuestionType.MULTIPLE ||
      candidate.type === QuestionType.JUDGE) {
      return true;
    }
  }
  return false;
}

function buildCandidate(
  name        ,
  questions            ,
  extraWarnings                  = []
)            {
  const repairedQuestions             = [];
  for (const question of questions) {
    if (isPureFrontMatterPseudoQuestion(question)) continue;
    repairedQuestions.push(repairQuestionForDisplay(question));
  }
  const warnings = validate(repairedQuestions).concat(extraWarnings);
  const candidateScore = score(repairedQuestions, warnings);
  return new Candidate(name, repairedQuestions, warnings, candidateScore);
}

function isPureFrontMatterPseudoQuestion(question          )          {
  if (question.type !== QuestionType.SHORT && question.type !== QuestionType.BLANK) return false;
  if (question.options.length > 0 || question.answer.length > 0 || question.analysis.trim().length > 0) return false;

  const fragments           = [];
  for (const line of question.question.split('\n')) {
    for (const fragment of line.split(SENTENCE_FRAGMENT_SPLIT_REGEX)) {
      const trimmed = fragment.trim();
      if (trimmed.length > 0) fragments.push(trimmed);
    }
  }
  if (fragments.length === 0) return false;
  return fragments.every((fragment        )          => PURE_FRONT_MATTER_FRAGMENT_REGEX.test(fragment));
}

function repairQuestionForDisplay(question          )           {
  if (question.type === QuestionType.JUDGE && question.options.length === 0) {
    const copy = cloneQuestion(question);
    copy.options = [new Option('A', '正确'), new Option('B', '错误')];
    return copy;
  }
  return question;
}

function buildResult(normalized        , candidates             , best           ,
  blockCount         = splitQuestionBlocks(normalized).length, bankName         = '')               {
  const finalWarnings = best.questions.length === 0 &&
    !best.warnings.some((w               )          => w.level === WarningLevel.ERROR)
    ? best.warnings.concat([new ImportWarning(WarningLevel.ERROR, null, '未识别到任何题目')])
    : best.warnings;
  const diagnostics = new ImportDiagnostics();
  diagnostics.normalizedLength = normalized.length;
  diagnostics.blockCount = blockCount;
  diagnostics.answeredCount = best.questions.filter((q          )          => q.answer.length > 0).length;
  diagnostics.candidateCount = candidates.length;
  diagnostics.notes = buildDiagnosticNotes(best, candidates);
  return new ImportResult(best.questions, best.name, finalWarnings, diagnostics, bankName);
}

function buildDiagnosticNotes(best           , candidates             )           {
  const counts = new Map                ();
  for (const q of best.questions) {
    counts.set(q.type, (counts.get(q.type) ?? 0) + 1);
  }
  const typeNote = `题型分布：单选${counts.get(QuestionType.SINGLE) ?? 0} / 多选${counts.get(QuestionType.MULTIPLE) ?? 0} / 判断${counts.get(QuestionType.JUDGE) ?? 0} / 填空${counts.get(QuestionType.BLANK) ?? 0} / 简答${counts.get(QuestionType.SHORT) ?? 0}`;
  const seenNames = new Set        ();
  const deduped              = [];
  for (const candidate of candidates) {
    if (!seenNames.has(candidate.name)) {
      seenNames.add(candidate.name);
      deduped.push(candidate);
    }
  }
  deduped.sort((a           , b           )         => b.score - a.score);
  const candidateNotes = deduped.slice(0, 5).map((candidate           )         =>
    `${candidate.name}：${candidate.questions.length}题 / 答案${candidate.questions.filter((q          )          => q.answer.length > 0).length} / 分数${candidate.score}`);
  return [typeNote].concat(candidateNotes);
}

exports.parseStandardText = parseStandardText;
exports.parseDualText = parseDualText;
  };
  __factories["importer/parser/SectionTitleParser"] = function(__req, exports) {
/**
 * 分区标题解析 — 1:1 移植自 Android SectionTitleParser.kt。
 */
const { parseTypeLabel, extractLeadingTypeLabel } = __req("./QuestionTypeLabelParser");
const { QuestionType } = __req("../../domain/Models");
const { isStructuredAnalysisLine } = __req("./ParserUtils");

class SectionInfo {
  title        ;
  forcedType               ;
  isAnswerSection         ;
  constructor(title        , forcedType               , isAnswerSection         ) {
    this.title = title;
    this.forcedType = forcedType;
    this.isAnswerSection = isAnswerSection;
  }
}

const CHINESE_INDEX = '[一二三四五六七八九十百]+';
const LEADING_INDEX_REGEX = new RegExp(`^\\s*(?:第?${CHINESE_INDEX}[、.．、]?|第?\\d{1,3}[、.．、]?|\\(\\s*${CHINESE_INDEX}\\s*\\)|（\\s*${CHINESE_INDEX}\\s*）)?\\s*`);
const ARABIC_NUMBERED_REMAINDER_REGEX = /^\s*\d{1,4}\s*[.、．:：)）]\s*(.+)$/;
const SECTION_LIKE_REGEX = /^\s*(?:第[一二三四五六七八九十百0-9]+(?:部分|卷|章|节|模块)|[一二三四五六七八九十百]+[、.．]\s*(?:常识判断|言语理解|语言理解|数量关系|数学能力|数学运算|判断推理|图形推理|定义判断|类比推理|逻辑判断|资料分析|材料分析|综合知识|公共基础知识|专业知识|基础知识|安全知识|理论知识|综合能力|结构化面试|公考面试|公务员面试|面试真题).*)\s*$/;
const NON_TYPE_SECTION_KEYWORD_REGEX = /(部分|试卷|常识判断|言语理解|语言理解|数量关系|数学能力|数学运算|判断推理|图形推理|定义判断|类比推理|逻辑判断|资料分析|材料分析|综合知识|公共基础知识|专业知识|基础知识|安全知识|理论知识|综合能力|结构化面试|公考面试|公务员面试|面试真题)/;
const GENERIC_SECTION_HEADING_REGEX = /^\s*(?:[一二三四五六七八九十百]+|\d{1,3})[、.．]\s*(?:.*(?:测试区|样本|题库|格式|边界|极端|客观题|主观题|材料题|集中答案|AI\s*解析|AI\s*核对|功能测试).*)\s*$/i;
const ANSWER_SECTION_REGEX = /(集中答案|集中解析|参考答案|标准答案|正确答案|答案(?:与|及)?解析|答案解析|试题答案|答题要点|参考要点|参考思路|答题思路|作答思路|评分要点|答案区|解析区|答案部分)/;
const EXACT_ANSWER_SECTION_TITLE_REGEX = /^\s*(?:[一二三四五六七八九十百]+|\d{1,3})?[、.．]?\s*(?:集中答案|集中解析|参考答案|标准答案|正确答案|答案(?:与|及)?解析|答案解析|试题答案|答题要点|参考要点|参考思路|答题思路|作答思路|评分要点|答案区|解析区|答案部分)\s*[:：]?\s*$/;
const QUESTION_BLANK_MARKER_REGEX = /[（(]\s*[)）]/;
const QUESTION_PROMPT_KEYWORD_REGEX = /(?:[?？]|(?:下列|以下|哪[一项种个]|哪个|哪种|哪项|不正确|不属于|正确|错误|属于|包括|主要|应当|应该|可以|能够|能否|是否|为什么|如何))/;
const GROUPED_CHOICE_TITLE_REGEX = /^(A3|B1)\s*(?:型题|题)(?:\s*[（(][^）)]*[）)])?\s*[:：]?$/i;
const VOLUME_HEADING_REGEX = /^分卷\s*[一二三四五六七八九十百\d]+\s*[:：]\s*\S/;

function groupedChoiceTypeOf(title        )         {
  const match = GROUPED_CHOICE_TITLE_REGEX.exec(title);
  return match === null ? '' : match[1].toUpperCase();
}

function looksLikeShortGenericSectionTitle(rest        )          {
  const text = rest.trim().replace(/[:：]+$/, '');
  if (text.length > 16) {
    return false;
  }
  return /(?:测试区|样本|题库|格式|边界|极端|客观题|主观题|材料题|集中答案|AI\s*解析|AI\s*核对|功能测试)/i.test(text);
}

function looksLikeTypeSectionRemainder(remainder        )          {
  const text = remainder.trim();
  if (text.length === 0) {
    return true;
  }
  const scoreOrCountKeywords = '题|小题|道|分|共|共计|每题|每小题|本题|本大题|本部分|满分';
  if (new RegExp(`^[（(].*(?:${scoreOrCountKeywords}).*[）)]$`).test(text)) {
    return true;
  }
  if (/^(?:共|共计|每题|每小题|本题|本大题|本部分|以下|含|满分)/.test(text)) {
    return true;
  }
  return /^(?:[，,、；;]\s*)?(?:共|共计|每题|每小题|本题|本大题|本部分|以下|含|满分)/.test(text);
}

function isExactAnswerSectionTitle(title        )          {
  const stripped = title.trim().replace(/^[\[\]【】（）()]+/, '').replace(/[\[\]【】（）()]+$/, '').trim();
  return EXACT_ANSWER_SECTION_TITLE_REGEX.test(stripped);
}

function isInlineAnswerLine(title        )          {
  return /^\s*(?:[\[【]\s*)?(?:答案|正确答案|参考答案|标准答案|参考要点|参考思路|答题要点|答题思路|作答思路|评分要点|参考作答|答)(?:\s*[\]】])?\s*(?:[:：]|为|\s+)\s*\S+/.test(title);
}

function looksLikeArabicNumberedTypedQuestionLine(title        )          {
  const match = ARABIC_NUMBERED_REMAINDER_REGEX.exec(title);
  const rest = match !== null && match[1] !== undefined ? match[1] : '';
  return rest.trim().length > 0 && extractLeadingTypeLabel(rest) !== null;
}

function looksLikeNumberedQuestionStemLine(title        )          {
  const match = ARABIC_NUMBERED_REMAINDER_REGEX.exec(title);
  const rest = match !== null && match[1] !== undefined ? match[1].trim() : '';
  if (rest.length === 0) {
    return false;
  }
  if (looksLikeArabicNumberedTypedQuestionLine(title)) {
    return true;
  }
  if (QUESTION_BLANK_MARKER_REGEX.test(rest)) {
    return true;
  }
  if (QUESTION_PROMPT_KEYWORD_REGEX.test(rest) && !looksLikeShortGenericSectionTitle(rest)) {
    return true;
  }
  return false;
}

function parseSectionTitle(rawLine        )                     {
  const title = rawLine.trim();
  if (title.length === 0 || isStructuredAnalysisLine(title)) {
    return null;
  }
  if (VOLUME_HEADING_REGEX.test(title)) return new SectionInfo(title, null, false);
  if (groupedChoiceTypeOf(title).length > 0) return new SectionInfo(title, QuestionType.SINGLE, false);
  if (title.length > 60) return null;

  if (isExactAnswerSectionTitle(title)) {
    return new SectionInfo(title, null, true);
  }
  if (looksLikeNumberedQuestionStemLine(title)) {
    return null;
  }
  if (GENERIC_SECTION_HEADING_REGEX.test(title)) {
    return new SectionInfo(title, null, false);
  }
  if (ANSWER_SECTION_REGEX.test(title) && !isInlineAnswerLine(title)) {
    return new SectionInfo(title, null, true);
  }
  if (looksLikeArabicNumberedTypedQuestionLine(title)) {
    return null;
  }

  const simplified = title.replace(LEADING_INDEX_REGEX, '')
    .replace(/[\s:：]+$/, '');

  const leadingType = extractLeadingTypeLabel(simplified);
  if (leadingType !== null) {
    if (leadingType.remainder.trim().length === 0 || looksLikeTypeSectionRemainder(leadingType.remainder)) {
      return new SectionInfo(title, leadingType.type, false);
    }
    return null;
  }

  const type = parseTypeLabel(simplified);
  if (type !== null) {
    return new SectionInfo(title, type, false);
  }
  if (SECTION_LIKE_REGEX.test(title) && NON_TYPE_SECTION_KEYWORD_REGEX.test(title)) {
    return new SectionInfo(title, null, false);
  }
  return null;
}

function isSectionHeading(rawLine        )          {
  return parseSectionTitle(rawLine) !== null;
}

function forcedTypeOf(rawLine        )                {
  const info = parseSectionTitle(rawLine);
  return info !== null ? info.forcedType : null;
}

function isAnswerSectionHeading(rawLine        )          {
  const info = parseSectionTitle(rawLine);
  return info !== null && info.isAnswerSection;
}

exports.groupedChoiceTypeOf = groupedChoiceTypeOf;
exports.parseSectionTitle = parseSectionTitle;
exports.isSectionHeading = isSectionHeading;
exports.forcedTypeOf = forcedTypeOf;
exports.isAnswerSectionHeading = isAnswerSectionHeading;
exports.SectionInfo = SectionInfo;
  };
  __factories["importer/parser/SharedStemQuestionFallbackParser"] = function(__req, exports) {
/**
 * 共享题干/材料题兜底 — 1:1 移植自 Android SharedStemQuestionFallbackParser.kt。
 * 把显式共享题干组改写为普通编号题（题干复制进每个子题），再走标准解析。
 */
const { Question } = __req("../../domain/Models");
const { parseStandardText } = __req("./StandardQuestionParser");
const { groupedChoiceTypeOf, parseSectionTitle } = __req("./SectionTitleParser");
const { isStructuredAnalysisLine } = __req("./ParserUtils");

const SHARED_LABEL_REGEX = /^\s*[【\[（(〔〖《]?\s*(?:共用题干题|共用题干|共用材料题|共用材料|共用资料题|共用资料|共用案例题|共用案例|共用病例题|共用病例)\s*[】\]）)〕〗》]?\s*$/;
const MATERIAL_INTRO_REGEX = /^\s*(?:[一二三四五六七八九十0-9]+[、.．:：]\s*)?根据(?:以下|下列|上述|给定)?(?:资料|材料|图表|统计资料|病例|案例|病历).*回答\s*(\d{1,4})\s*[~～\-—至到]\s*(\d{1,4})\s*题\s*[。.:：]?\s*$/;
const STRICT_QUESTION_START_REGEX = /^\s*(?:第\s*)?(\d{1,4})\s*(?:题)?\s*[.、．:：)）]\s*(.*)$/;
const BRACKET_QUESTION_START_REGEX = /^\s*[【\[]\s*(\d{1,4})\s*[】\]]\s*(.*)$/;
const STEM_PREFIX_REGEX = /^\s*(?:题干|材料|资料|案例|病例|病历摘要|共用题干|共用材料|共用资料|共用病例)\s*[:：]\s*(.*)$/;
const OPTION_START_REGEX = /^\s*(?:[A-Ga-g]\s*[.、．:：)）]|[\(（\[【〔〖《]\s*[A-Ga-g]\s*[\)）\]】〕〗》])/;
const ANSWER_LINE_REGEX = /^\s*(?:[\[【]\s*)?(?:本题)?(?:答案|正确答案|参考答案|标准答案|参考要点|参考思路|答题要点|答题思路|作答思路|评分要点|参考作答|答)(?:\s*[\]】])?\s*(?:[:：]|为)?/;
const ANALYSIS_LINE_REGEX = /^\s*(?:(?:[\[【]\s*(?:答案解析|解题思路|解析思路|解题分析|参考解析|详解|分析|理由|解答|解析|说明)\s*[\]】]\s*)|(?:(?:答案解析|解题思路|解析思路|解题分析|参考解析|详解|分析|理由|解答|解析|说明)\s*[:：]\s*))/;
const A3_GROUP_INTRO_REGEX = /^(?:共用|共同)题干\s*\(\s*\d{1,4}\s*[~～\-–—至到]\s*\d{1,4}\s*题?\s*\)\s*:?\s*(.*)$/;
const B1_GROUP_INTRO_REGEX = /^(?:(?:共用|共同)备选答案\s*:?|(?:问题\s*)?\(\s*\d{1,4}\s*[~～\-–—至到]\s*\d{1,4}\s*题?\s*\)\s*:?)$/;
const B1_OPTION_KEY_REGEX = /^([A-Ga-g])\s*[.、．:：)）]\s*\S/;
const ANSWER_ONLY_REGEX = /^(?:[A-Ga-g]{1,7}|对|错|正确|错误|√|×)[.。]?$/;

class SharedIntro {
  startNumber               ;
  endNumber               ;
  explicitLabel         ;
  constructor(startNumber               , endNumber               , explicitLabel         ) {
    this.startNumber = startNumber;
    this.endNumber = endNumber;
    this.explicitLabel = explicitLabel;
  }
}

class ParsedQuestionStart {
  number        ;
  numberValue               ;
  remainder        ;
  constructor(number        , numberValue               , remainder        ) {
    this.number = number;
    this.numberValue = numberValue;
    this.remainder = remainder;
  }
}

class ChildBlock {
  start                     ;
  lines          ;
  constructor(start                     , lines          ) {
    this.start = start;
    this.lines = lines;
  }
}

function g(match                        , index        )         {
  if (match === null) {
    return '';
  }
  return match[index] !== undefined ? match[index] : '';
}

function toIntOrNull(raw        )                {
  const clean = raw.trim();
  if (!/^\d+$/.test(clean)) return null;
  return parseInt(clean, 10);
}

function parseSharedStem(text        )             {
  const rewritten = rewrite(text);
  if (rewritten === null) return [];
  return parseStandardText(rewritten);
}

// 展开 A3、B1 后再探测集中答案区，避免把连续的 B1 题干当成答案表。
function rewriteTypedChoiceGroups(text        )                {
  const lines = text.split('\n');
  const output           = [];
  let sectionType = '';
  let changed = false;

  for (let index = 0; index < lines.length;) {
    const line = lines[index].trim();
    const section = parseSectionTitle(line);
    if (section !== null) sectionType = groupedChoiceTypeOf(line);

    const stemIntro = sectionType === 'A3' ? A3_GROUP_INTRO_REGEX.exec(line) : null;
    const optionIntro = sectionType === 'B1' && B1_GROUP_INTRO_REGEX.test(line);
    const optionStart = sectionType === 'B1' && b1OptionKey(line) === 'A';
    if (stemIntro === null && !optionIntro && !optionStart) {
      output.push(lines[index]);
      index += 1;
      continue;
    }

    const startIndex = index;
    const sharedLines           = [];
    const inlineMaterial = g(stemIntro, 1).trim();
    if (inlineMaterial.length > 0) sharedLines.push(inlineMaterial);
    if (optionStart) sharedLines.push(line);
    index += 1;
    const children               = [];
    let child                    = null;

    while (index < lines.length) {
      const current = lines[index].trim();
      if (parseSectionTitle(current) !== null || A3_GROUP_INTRO_REGEX.test(current) ||
        B1_GROUP_INTRO_REGEX.test(current)) break;
      if (sectionType === 'B1' && child !== null && b1OptionKey(current) === 'A') break;
      const start = parseQuestionStart(current);
      if (start !== null) {
        if (ANSWER_ONLY_REGEX.test(start.remainder)) break;
        child = new ChildBlock(start, [current]);
        children.push(child);
      } else if (current.length > 0) {
        if (child === null) sharedLines.push(current);
        else child.lines.push(current);
      }
      index += 1;
    }

    if (children.length === 0 || (stemIntro !== null && sharedLines.length === 0) ||
      (stemIntro === null && !hasSharedOptions(sharedLines))) {
      for (const original of lines.slice(startIndex, index)) output.push(original);
      continue;
    }
    changed = true;
    // ponytail: 范围说明可能写错。按下一个组标题或新选项组结束当前组。
    for (const item of children) {
      const rewritten = stemIntro !== null
        ? buildRewrittenChildLines(sharedLines.join('\n'), item, '[单选题] ')
        : buildSharedOptionChildLines(sharedLines, item);
      for (const rewrittenLine of rewritten) output.push(rewrittenLine);
      output.push('');
    }
  }

  return changed ? output.join('\n') : null;
}

function b1OptionKey(line        )         {
  return g(B1_OPTION_KEY_REGEX.exec(line), 1).toUpperCase();
}

function hasSharedOptions(lines          )          {
  const keys = lines.map((line        )         => b1OptionKey(line)).filter((key        )          => key.length > 0);
  return keys.length >= 2 && keys.join('') === 'ABCDEFG'.slice(0, keys.length);
}

function buildSharedOptionChildLines(options          , child            )           {
  const body = child.lines.slice(1);
  const metadata = body.findIndex((line        )          =>
    ANSWER_LINE_REGEX.test(line) || ANALYSIS_LINE_REGEX.test(line) || isStructuredAnalysisLine(line));
  const insertAt = metadata === -1 ? body.length : metadata;
  return [`${child.start.number}. [单选题] ${child.start.remainder}`]
    .concat(body.slice(0, insertAt), options, body.slice(insertAt));
}

function rewrite(text        )                {
  const lines = text.split('\n');
  const output           = [];
  let index = 0;
  let rewrittenGroupCount = 0;

  while (index < lines.length) {
    const rawLine = lines[index];
    const line = rawLine.trim();
    const intro = parseSharedIntro(line);
    if (intro === null) {
      output.push(rawLine);
      index += 1;
      continue;
    }

    const groupStart = index;
    index += 1;

    const stemLines           = [];
    while (index < lines.length) {
      const current = lines[index].trim();
      if (current.length === 0) {
        if (stemLines.length > 0) stemLines.push('');
        index += 1;
        continue;
      }
      if (parseQuestionStart(current) !== null) break;
      if (parseSharedIntro(current) !== null || parseSectionTitle(current) !== null) break;
      stemLines.push(normalizeStemLine(current));
      index += 1;
    }

    const children               = [];
    let currentStart                             = null;
    let currentLines           = [];

    const flushChild = ()       => {
      if (currentStart === null) return;
      const cleanLines = currentLines.map((l        )         => l.trim())
        .filter((l        )          => l.length > 0);
      if (cleanLines.length > 0) {
        children.push(new ChildBlock(currentStart, cleanLines));
      }
      currentStart = null;
      currentLines = [];
    };

    let brokeFromChildLoop = false;
    while (index < lines.length && !brokeFromChildLoop) {
      const currentRaw = lines[index];
      const current = currentRaw.trim();
      if (current.length === 0) {
        currentLines.push(currentRaw);
        index += 1;
        continue;
      }
      if (parseSharedIntro(current) !== null) break;
      const section = parseSectionTitle(current);
      if (section !== null && (section.isAnswerSection || children.length > 0)) break;

      const start = parseQuestionStart(current);
      if (start !== null) {
        if (intro.endNumber !== null && start.numberValue !== null &&
          start.numberValue > intro.endNumber && children.length > 0) {
          break;
        }
        if (intro.startNumber !== null && start.numberValue !== null &&
          start.numberValue < intro.startNumber && children.length === 0) {
          for (const l of lines.slice(groupStart, index + 1)) output.push(l);
          index += 1;
          currentStart = null;
          currentLines = [];
          brokeFromChildLoop = true;
          break;
        }
        flushChild();
        currentStart = start;
        currentLines = [currentRaw];
        index += 1;
        continue;
      }

      if (currentStart === null) break;
      currentLines.push(currentRaw);
      index += 1;
    }
    flushChild();

    const cleanedStem = stemLines
      .map((l        )         => l.trim())
      .filter((l        )          => l.length > 0)
      .join('\n')
      .trim();

    const validChildren = children.filter((child            )          =>
      intro.startNumber === null || intro.endNumber === null || child.start.numberValue === null ||
      (child.start.numberValue >= intro.startNumber && child.start.numberValue <= intro.endNumber));

    const hasEnoughChildren = validChildren.length >= 2;
    const stemLooksUseful = cleanedStem.length >= 4;
    if (!hasEnoughChildren || !stemLooksUseful) {
      for (const l of lines.slice(groupStart, index)) output.push(l);
      continue;
    }

    for (const child of validChildren) {
      for (const l of buildRewrittenChildLines(cleanedStem, child)) output.push(l);
      output.push('');
    }
    rewrittenGroupCount += 1;
  }

  return rewrittenGroupCount > 0 ? output.join('\n') : null;
}

function parseSharedIntro(line        )                     {
  if (SHARED_LABEL_REGEX.test(line)) {
    return new SharedIntro(null, null, true);
  }
  const match = MATERIAL_INTRO_REGEX.exec(line);
  if (match !== null) {
    const start = toIntOrNull(g(match, 1));
    const end = toIntOrNull(g(match, 2));
    if (start !== null && end !== null && end > start) {
      return new SharedIntro(start, end, false);
    }
  }
  return null;
}

function parseQuestionStart(line        )                             {
  const bracketMatch = BRACKET_QUESTION_START_REGEX.exec(line);
  if (bracketMatch !== null) {
    const number = g(bracketMatch, 1);
    return new ParsedQuestionStart(number, toIntOrNull(number), g(bracketMatch, 2).trim());
  }
  const strictMatch = STRICT_QUESTION_START_REGEX.exec(line);
  if (strictMatch !== null) {
    const number = g(strictMatch, 1);
    const remainder = g(strictMatch, 2).trim();
    if (remainder.length === 0) return null;
    if (OPTION_START_REGEX.test(line) || ANSWER_LINE_REGEX.test(line) || ANALYSIS_LINE_REGEX.test(line)) return null;
    return new ParsedQuestionStart(number, toIntOrNull(number), remainder);
  }
  return null;
}

function normalizeStemLine(line        )         {
  const match = STEM_PREFIX_REGEX.exec(line);
  if (match !== null) {
    return g(match, 1).trim();
  }
  return line.trim();
}

function buildRewrittenChildLines(stem        , child            , typeLabel         = '')           {
  const originalLines = child.lines;
  const firstLineRemainder = child.start.remainder.trim();
  const result           = [];
  const stemParts = stem.split('\n').map((l        )         => l.trim())
    .filter((l        )          => l.length > 0);
  const firstStemLine = stemParts.length > 0 ? stemParts[0] : '';
  result.push(`${child.start.number}．${typeLabel}${firstStemLine}`);
  for (const part of stemParts.slice(1)) result.push(part);
  if (firstLineRemainder.length > 0) result.push(firstLineRemainder);
  for (const l of originalLines.slice(1)) result.push(l.trim());
  return result;
}

exports.parseSharedStem = parseSharedStem;
exports.rewriteTypedChoiceGroups = rewriteTypedChoiceGroups;
exports.rewrite = rewrite;
  };
  __factories["importer/parser/StandardQuestionParser"] = function(__req, exports) {
/**
 * 标准题解析 — 1:1 移植自 Android StandardQuestionParser.kt。
 * 插值正则用 new RegExp(模板串) 重建，组语义与 Kotlin 一致。
 */
const { Question, QuestionType, Option } = __req("../../domain/Models");
const { splitQuestionBlocks, QuestionBlock } = __req("./QuestionBlockSplitter");
const { extractLeadingTypeLabel } = __req("./QuestionTypeLabelParser");
const { containsMarker } = __req("../assets/QuestionImageMarker");
const { isJudgeOptionPair, shouldInferJudgeFromBinaryOptions, OPTION_ANALYSIS_LINE, TOTAL_ANALYSIS_LINE } = __req("./ParserUtils");
const { parseObjectiveAnswers, isJudgeAnswerText, isObjectiveAnswerText, parseTextAnswer } = __req("./AnswerParser");
const { isProtectedParenthesizedToken, hasUnprotectedEmptyParentheses, looksLikeLeadingCodeOption } = __req("./CodeLikeTextGuard");
const { hasCompactOptionSequence } = __req("./CompactQuestionRepair");
const { analyzeInlineFilledBlanks, extractMultiBlank, InlineBlankAnalysis, InlineBlankConfidence } = __req("./MultiBlankQuestionParser");

const ANSWER_LABEL_PATTERN = '答案|正确答案|参考答案|标准答案|参考要点|参考思路|答题要点|答题思路|作答思路|评分要点|参考作答|答';
const ANALYSIS_LABEL_PATTERN = '答案解析|解题思路|解析思路|解题分析|参考解析|详解|分析|理由|解答|解析|说明';
const OBJECTIVE_ANSWER_VALUE_PATTERN = '[A-Ga-g]{1,7}|对|错|正确|错误|是|否|√|×|True|False';
const EMBEDDED_CHOICE_LETTER_PATTERN = '(?:[A-Ga-g]{1,7}|[A-Ga-g](?:\\s*[,，、;；/\\\\]\\s*[A-Ga-g]){1,6}|[A-Ga-g](?:\\s+[A-Ga-g]){1,6})';
const ANSWER_SEPARATOR_PATTERN = '(?:\\s*(?:[:：,，、.．;；]|为)\\s*|\\s+|(?=\\s*[\\(（]))';

const ANSWER_LINE_REGEX = new RegExp(`^\\s*(?:(?:[\\[【]\\s*(?:${ANSWER_LABEL_PATTERN})\\s*[\\]】]\\s*)|(?:(?:本题)?(?:${ANSWER_LABEL_PATTERN})${ANSWER_SEPARATOR_PATTERN}))(.+?)\\s*$`);
const ANALYSIS_LINE_REGEX = new RegExp(`^\\s*(?:(?:[\\[【]\\s*(?:${ANALYSIS_LABEL_PATTERN})\\s*[\\]】]\\s*)|(?:(?:${ANALYSIS_LABEL_PATTERN})\\s*[:：]\\s*))(.*)$`);
const BRACKET_ANSWER_REGEX = new RegExp(`[\\[【\\(（]\\s*(?:${ANSWER_LABEL_PATTERN})${ANSWER_SEPARATOR_PATTERN}([^\\]】\\)）]+)\\s*[\\]】\\)）]`);
const EMBEDDED_CHOICE_ANSWER_REGEX = new RegExp(`[\\(（]\\s*(${EMBEDDED_CHOICE_LETTER_PATTERN}|对|错|正确|错误|是|否|√|×|True|False)\\s*[\\)）]`, 'i');
const EMBEDDED_CHOICE_ANSWER_REGEX_GLOBAL = new RegExp(`[\\(（]\\s*(${EMBEDDED_CHOICE_LETTER_PATTERN}|对|错|正确|错误|是|否|√|×|True|False)\\s*[\\)）]`, 'gi');
const BLANK_TEXT_KEYWORDS_REGEX = /(填空|填入|补全|补充完整|空白处|空白|空格|横线|横线上|括号内|括号里|_{2,})/;
const SOLUTION_CHOICE_REGEX = new RegExp(`^\\s*(?:(?:本题)?(?:答案|正确答案|参考答案|标准答案|正确选项)\\s*(?:为|是)|(?:本题)?(?:应选|故选)|(?:分析|解析)\\s*[:：]\\s*(?:应选|故选|选))\\s*(${OBJECTIVE_ANSWER_VALUE_PATTERN})\\b[.。,:：，、;；]?\\s*(.*)$`, 'i');
const SUBJECTIVE_ANSWER_LINE_REGEX = new RegExp(`^\\s*(?:(?:[\\[【]\\s*(?:${ANSWER_LABEL_PATTERN})\\s*[\\]】]\\s*)|(?:(?:本题)?(?:${ANSWER_LABEL_PATTERN})${ANSWER_SEPARATOR_PATTERN}))(.*)$`);
const ANSWER_WITH_ANALYSIS_REGEX = new RegExp(`^\\s*(?:(?:[\\[【]\\s*(?:${ANSWER_LABEL_PATTERN})\\s*[\\]】]\\s*)|(?:(?:本题)?(?:${ANSWER_LABEL_PATTERN})${ANSWER_SEPARATOR_PATTERN}))(.+?)(?:\\s*(?:${ANALYSIS_LABEL_PATTERN})\\s*[:：]\\s*(.*))?\\s*$`);
const CHOICE_INTENT_REGEX = /(?:下列|以下).{0,24}(?:哪|正确|错误|不正确|符合)|选择|选出|最(?:合适|符合|恰当)|应(?:选择|选)/;
const WHITESPACE_REGEX = /\s+/g;
const JUDGE_TRUE_ANSWER_REGEX = /^(对|正确|是|√|true|t)$/i;
const JUDGE_FALSE_ANSWER_REGEX = /^(错|错误|否|×|x|false|f)$/i;
// 函数内联 Regex 提升为常量
const OPTION_LABEL_STRIP_REGEX = /^\s*(?:选项|备选项|选项内容|候选项)\s*[:：]\s*/;
const LEADING_PUNCTUATED_OPTION_REGEX = /^\s*([A-Ga-g])\s*[.、．:：)）]/;
const LEADING_BRACKET_OPTION_REGEX = /^\s*[\(（\[【〔〖《]\s*([A-Ga-g])\s*[\)）\]】〕〗》]/;
const QUESTION_NUMBER_PREFIX_REGEX = /^\s*(?:第\s*)?\d{1,4}\s*(?:题)?\s*[.、．:：)）]/;
const TABLE_ROW_NAME_REGEX = /^(?:df|SS|MS|F|Significance\s+F|回归分析|残差|总计|方差)$/i;
const SENTENCE_END_PUNCT_REGEX = /[。；;]\s*$/;
const CHOICE_STEM_CUE_REGEX = /(?:下列|以下|哪个|哪项|哪一项|选择|选出|不正确|符合|不符合|可以避免|统计量是)/;

class OptionMarker {
  key        ;
  markerStart        ;
  contentStart        ;
  constructor(key        , markerStart        , contentStart        ) {
    this.key = key;
    this.markerStart = markerStart;
    this.contentStart = contentStart;
  }
}

class LineAnswerExtraction {
  cleanLine        ;
  answerText               ;
  analysisText               ;
  constructor(cleanLine        , answerText               , analysisText               ) {
    this.cleanLine = cleanLine;
    this.answerText = answerText;
    this.analysisText = analysisText;
  }
}

class EmbeddedStemAnswer {
  cleanStem        ;
  answerText        ;
  constructor(cleanStem        , answerText        ) {
    this.cleanStem = cleanStem;
    this.answerText = answerText;
  }
}

class InferredPlainOptions {
  stem          ;
  options          ;
  constructor(stem          , options          ) {
    this.stem = stem;
    this.options = options;
  }
}

class PreparedQuestionLine {
  line        ;
  forcedType               ;
  constructor(line        , forcedType                = null) {
    this.line = line;
    this.forcedType = forcedType;
  }
}

function g(match                        , index        )         {
  if (match === null) {
    return '';
  }
  return match[index] !== undefined ? match[index] : '';
}

function arraysEqual(a          , b          )          {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

// 解析器生成的临时唯一 id（对应 Android Question 默认 UUID；
// FullPaperFallbackStrategy 依赖 id 定位替换题段）。M3 入库时可重新赋值。
let nextParserQuestionId = 0;

function generateParserQuestionId()         {
  nextParserQuestionId += 1;
  return `q-${nextParserQuestionId}`;
}

function parseStandardText(
  text        ,
  forcedType                = null,
  category         = '',
  allowUnnumbered          = true
)             {
  const blocks = splitQuestionBlocks(text, forcedType, category, allowUnnumbered);
  const out             = [];
  for (const block of blocks) {
    const q = parseStandardBlock(block);
    if (q !== null) out.push(q);
  }
  return out;
}

function parseStandardBlock(block               )                  {
  if (block.lines.length === 0) return null;

  const options           = [];
  const stemLines           = [];
  const analysisLines           = [];
  const optionAnalyses = new Map                  ();
  const subjectiveAnswerLines           = [];
  let answerText = '';
  let forcedType = block.forcedType;
  let inAnalysis = false;
  let inSubjectiveAnswer = false;
  let structuredAnalysisLines                  = null;

  for (const rawLine of block.lines) {
    const optionAnalysis = OPTION_ANALYSIS_LINE.exec(rawLine);
    if (optionAnalysis !== null) {
      const key = g(optionAnalysis, 1).toUpperCase();
      structuredAnalysisLines = optionAnalyses.get(key) ?? [];
      optionAnalyses.set(key, structuredAnalysisLines);
      structuredAnalysisLines.push(g(optionAnalysis, 2).trim());
      continue;
    }
    const totalAnalysis = TOTAL_ANALYSIS_LINE.exec(rawLine);
    if (totalAnalysis !== null) {
      structuredAnalysisLines = analysisLines;
      analysisLines.push(g(totalAnalysis, 1).trim());
      continue;
    }
    if (structuredAnalysisLines !== null) {
      structuredAnalysisLines.push(rawLine.trim());
      continue;
    }

    const preparedLine = prepareQuestionLine(
      rawLine,
      stemLines.length === 0 && options.length === 0 && answerText.trim().length === 0 && subjectiveAnswerLines.length === 0
    );
    if (preparedLine.forcedType !== null) {
      forcedType = preparedLine.forcedType;
    }
    const extracted = extractInlineAnswer(preparedLine.line.trim());
    const line = extracted.cleanLine.trim();
    if (extracted.answerText !== null && extracted.answerText.trim().length > 0 && answerText.trim().length === 0) {
      answerText = extracted.answerText.trim();
    }
    if (extracted.analysisText !== null && extracted.analysisText.trim().length > 0) {
      analysisLines.push(extracted.analysisText.trim());
    }

    if (line.length === 0) {
      // 空行跳过
    } else if (inAnalysis) {
      analysisLines.push(line);
    } else if (ANALYSIS_LINE_REGEX.test(line)) {
      inAnalysis = true;
      inSubjectiveAnswer = false;
      analysisLines.push(g(ANALYSIS_LINE_REGEX.exec(line), 1).trim());
    } else if (SUBJECTIVE_ANSWER_LINE_REGEX.test(line)) {
      const content = g(SUBJECTIVE_ANSWER_LINE_REGEX.exec(line), 1).trim();
      if (content.length > 0) subjectiveAnswerLines.push(content);
      inSubjectiveAnswer = true;
    } else if (ANSWER_LINE_REGEX.test(line)) {
      if (answerText.trim().length === 0) {
        answerText = g(ANSWER_LINE_REGEX.exec(line), 1).trim();
      }
    } else if (inSubjectiveAnswer) {
      subjectiveAnswerLines.push(line);
    } else if (appendOptionsOrStem(line, options)) {
      // 选项已添加
    } else if (options.length > 0) {
      const last = options.pop();
      if (last !== undefined) {
        options.push(new Option(last.key, `${last.text} ${line}`.replace(WHITESPACE_REGEX, ' ').trim()));
      }
    } else {
      stemLines.push(line);
    }
  }

  if (answerText.trim().length === 0 && subjectiveAnswerLines.length > 0) {
    answerText = subjectiveAnswerLines.join('\n').trim();
  }

  if (options.length === 0) {
    const inferred = inferImageOptionLabelLine(stemLines, forcedType) ??
      inferPlainOptionLines(stemLines, forcedType, answerText);
    if (inferred !== null) {
      stemLines.length = 0;
      for (const l of inferred.stem) stemLines.push(l);
      for (const o of inferred.options) options.push(o);
    }
  }

  let stem = stemLines.join(' ').replace(WHITESPACE_REGEX, ' ').trim();
  if (stem.length === 0) return null;

  const embedded = extractEmbeddedAnswerFromStem(stem, answerText, options);
  if (embedded !== null) {
    if (answerText.trim().length === 0) {
      answerText = embedded.answerText;
    }
    stem = embedded.cleanStem;
  }

  const inlineBlankAnalysis = analyzeInlineFilledBlanks(
    stem,
    options,
    answerText,
    forcedType === QuestionType.BLANK
  );
  const type = inferType(stem, options, answerText, forcedType, inlineBlankAnalysis);
  const normalizedOptions = normalizeOptionsForType(options, type);
  const answer = normalizeAnswer(answerText, type);
  const multiBlank = extractMultiBlank(stem, type, normalizedOptions, answerText, answer, inlineBlankAnalysis);

  const question = new Question(generateParserQuestionId(), type, multiBlank.questionText);
  question.number = block.number;
  question.options = normalizedOptions;
  question.answer = multiBlank.answer;
  question.blankAnswers = multiBlank.blankAnswers;
  question.analysis = analysisLines.join('\n').trim();
  question.category = block.category;
  question.warnings = multiBlank.warnings;
  if (type === QuestionType.SINGLE || type === QuestionType.MULTIPLE) {
    for (const [key, reasonLines] of optionAnalyses.entries()) {
      const analysis = reasonLines.join('\n').trim();
      if (analysis.length === 0) continue;
      const option = question.options.find((entry        )          => entry.key === key);
      if (option !== undefined) {
        option.analysis = analysis;
      } else {
        question.warnings.push(`无法匹配${key}项解析，请检查选项字母`);
      }
    }
  }
  return question;
}

function prepareQuestionLine(rawLine        , canStripTypeLabel         )                       {
  const line = rawLine.trim();
  if (!canStripTypeLabel) return new PreparedQuestionLine(line);
  const typed = extractLeadingTypeLabel(line);
  if (typed === null) return new PreparedQuestionLine(line);
  return new PreparedQuestionLine(typed.remainder, typed.type);
}

function extractEmbeddedAnswerFromStem(
  stem        ,
  existingAnswer        ,
  options          
)                            {
  const rawMatches                    = [];
  EMBEDDED_CHOICE_ANSWER_REGEX_GLOBAL.lastIndex = 0;
  let m                        ;
  while ((m = EMBEDDED_CHOICE_ANSWER_REGEX_GLOBAL.exec(stem)) !== null) {
    if (!isProtectedParenthesizedToken(stem, m.index, m.index + m[0].length - 1, g(m, 1))) {
      rawMatches.push(m);
    }
  }
  if (rawMatches.length === 0) return null;

  const answerTokens = parseObjectiveAnswers(existingAnswer);
  const hasCompactOptionContext = hasCompactOptionSequence(stem);
  const hasChoiceIntent = CHOICE_INTENT_REGEX.test(stem);
  let selected                         = null;
  for (let i = rawMatches.length - 1; i >= 0; i--) {
    const match = rawMatches[i];
    const candidate = g(match, 1).trim();
    const candidateTokens = parseObjectiveAnswers(candidate);
    const hasObjectiveContext = options.length > 0 || hasCompactOptionContext || hasChoiceIntent;
    if (candidateTokens.length === 0) continue;
    if (candidateTokens.length > 0 && answerTokens.length > 0 && arraysEqual(candidateTokens, answerTokens)) {
      selected = match;
      break;
    }
    if (isJudgeAnswerText(candidate)) {
      selected = match;
      break;
    }
    if (existingAnswer.trim().length === 0 && hasObjectiveContext) {
      selected = match;
      break;
    }
  }
  if (selected === null) return null;

  const candidate = g(selected, 1).trim();
  const selStart = selected.index;
  const selEnd = selected.index + selected[0].length;
  const cleanStem = (stem.substring(0, selStart) + stem.substring(selEnd))
    .replace(/\s+([?？。；;，,])/g, '$1')
    .replace(WHITESPACE_REGEX, ' ')
    .trim()
    .replace(/[，,；;:：]+$/, '')
    .trim();

  return new EmbeddedStemAnswer(cleanStem, candidate);
}

function extractInlineAnswer(line        )                       {
  let answer                = null;
  let analysis                = null;
  let clean = line;

  const solutionMatch = SOLUTION_CHOICE_REGEX.exec(clean);
  if (solutionMatch !== null) {
    if (answer === null) answer = g(solutionMatch, 1).trim();
    const tail = g(solutionMatch, 2).trim();
    analysis = cleanAnalysisTail(tail);
    clean = '';
  }

  const bracketMatch = BRACKET_ANSWER_REGEX.exec(clean);
  if (bracketMatch !== null) {
    answer = g(bracketMatch, 1).trim();
    clean = (clean.substring(0, bracketMatch.index) + clean.substring(bracketMatch.index + bracketMatch[0].length)).trim();
  }

  const answerWithAnalysis = ANSWER_WITH_ANALYSIS_REGEX.exec(clean);
  if (answerWithAnalysis !== null) {
    if (answer === null) answer = g(answerWithAnalysis, 1).trim();
    const analysisValue = g(answerWithAnalysis, 2).trim();
    analysis = analysisValue.length === 0 ? null : analysisValue;
  }

  return new LineAnswerExtraction(clean, answer, analysis);
}

function cleanAnalysisTail(raw        )                {
  const tail = raw.trim().replace(/^[。.，,；;:：]+/, '').trim();
  if (tail.length === 0) return null;
  const match = ANALYSIS_LINE_REGEX.exec(tail);
  if (match !== null) {
    const content = g(match, 1).trim();
    return content.length === 0 ? null : content;
  }
  return tail;
}

function appendOptionsOrStem(line        , options          )          {
  const optionLine = stripLeadingOptionLabel(line);
  const marker = findLeadingOptionMarker(optionLine);
  if (marker === null) return false;
  const text = optionLine.substring(marker.contentStart)
    .trim()
    .replace(/^[;；]+/, '')
    .replace(/[;；]+$/, '')
    .trim();
  if (text.length === 0) return false;

  let existingIndex = -1;
  for (let i = options.length - 1; i >= 0; i--) {
    if (options[i].key === marker.key) {
      existingIndex = i;
      break;
    }
  }
  if (existingIndex >= 0) {
    const relabelKey = missingPreviousOptionKey(marker.key, options);
    if (relabelKey !== null) {
      options[existingIndex] = new Option(relabelKey, options[existingIndex].text);
      options.push(new Option(marker.key, text));
    } else {
      const old = options[existingIndex];
      options[existingIndex] = new Option(old.key, `${old.text} ${text}`.replace(WHITESPACE_REGEX, ' ').trim());
    }
  } else {
    options.push(new Option(marker.key, text));
  }
  return true;
}

function inferImageOptionLabelLine(stemLines          , forcedType               )                              {
  if (forcedType === QuestionType.BLANK || forcedType === QuestionType.SHORT || forcedType === QuestionType.JUDGE) {
    return null;
  }
  if (!stemLines.some((l        )          => containsMarker(l))) return null;

  let labelIndex = -1;
  for (let i = stemLines.length - 1; i >= 0; i--) {
    if (parseSequentialImageOptionKeys(stemLines[i]) !== null) {
      labelIndex = i;
      break;
    }
  }
  if (labelIndex < 0) return null;

  const keys = parseSequentialImageOptionKeys(stemLines[labelIndex]);
  if (keys === null) return null;
  const remainingStem = stemLines.filter((_        , index        )          => index !== labelIndex);
  const plainStem = remainingStem
    .filter((l        )          => !containsMarker(l))
    .join(' ')
    .replace(WHITESPACE_REGEX, ' ')
    .trim();
  if (!looksLikeChoiceStemNeedingOptions(plainStem)) return null;

  return new InferredPlainOptions(
    remainingStem,
    keys.map((key        )         => new Option(key, `图中选项${key}`))
  );
}

function parseSequentialImageOptionKeys(line        )                  {
  const tokens = line.trim()
    .split(/\s+/)
    .map((t        )         => t.trim().toUpperCase())
    .filter((t        )          => t.length > 0);
  if (tokens.length < 2 || tokens.length > 7) return null;
  if (tokens.some((t        )          => !/^[A-G]$/.test(t))) return null;
  const expected = 'ABCDEFG'.slice(0, tokens.length).split('');
  return arraysEqual(tokens, expected) ? tokens : null;
}

function inferPlainOptionLines(
  stemLines          ,
  forcedType               ,
  answerText        
)                              {
  if (stemLines.length < 5 || stemLines.length > 8) return null;
  if (!shouldInferPlainOptions(forcedType, answerText)) return null;
  const stem = stemLines[0].trim();
  if (!looksLikeChoiceStemNeedingOptions(stem)) return null;
  const optionLines = stemLines.slice(1).map((l        )         => l.trim())
    .filter((l        )          => l.length > 0);
  if (optionLines.length < 4 || optionLines.length > 7) return null;
  if (optionLines.some((l        )          => !looksLikePlainOptionText(l))) return null;
  if (!looksLikePlainOptionList(optionLines)) return null;
  const keys = 'ABCDEFG'.slice(0, optionLines.length).split('');
  return new InferredPlainOptions(
    [stem],
    keys.map((key        , index        )         => new Option(key, optionLines[index]))
  );
}

function shouldInferPlainOptions(forcedType               , answerText        )          {
  if (forcedType === QuestionType.SINGLE || forcedType === QuestionType.MULTIPLE) return true;
  if (forcedType === QuestionType.BLANK || forcedType === QuestionType.SHORT || forcedType === QuestionType.JUDGE) return false;
  return parseObjectiveAnswers(answerText).length > 0;
}

function looksLikeChoiceStemNeedingOptions(stem        )          {
  if (hasUnprotectedEmptyParentheses(stem)) return true;
  return CHOICE_STEM_CUE_REGEX.test(stem);
}

function looksLikePlainOptionText(line        )          {
  if (line.length < 1 || line.length > 90) return false;
  if (ANSWER_LINE_REGEX.test(line) || ANALYSIS_LINE_REGEX.test(line)) return false;
  if (extractLeadingTypeLabel(line) !== null) return false;
  if (QUESTION_NUMBER_PREFIX_REGEX.test(line)) return false;
  if (TABLE_ROW_NAME_REGEX.test(line)) return false;
  return true;
}

function looksLikePlainOptionList(lines          )          {
  if (lines.some((l        )          => SENTENCE_END_PUNCT_REGEX.test(l))) return false;
  if (lines.filter((l        )          => l.length <= 32).length < lines.length) return false;
  const totalLength = lines.reduce((a        , l        )         => a + l.length, 0);
  return totalLength / lines.length <= 24.0;
}

function stripLeadingOptionLabel(line        )         {
  return line.replace(OPTION_LABEL_STRIP_REGEX, '');
}

function findLeadingOptionMarker(line        )                      {
  const punctMatch = LEADING_PUNCTUATED_OPTION_REGEX.exec(line);
  if (punctMatch !== null && punctMatch[1] !== undefined) {
    const marker = new OptionMarker(
      punctMatch[1].toUpperCase(),
      punctMatch.index + punctMatch[0].indexOf(punctMatch[1]),
      punctMatch.index + punctMatch[0].length
    );
    if (
      !looksLikeDottedEnglishAbbreviation(line, marker) &&
      !looksLikeLeadingCodeOption(line, marker.markerStart, marker.contentStart)
    ) {
      return marker;
    }
  }

  const bracketMatch = LEADING_BRACKET_OPTION_REGEX.exec(line);
  if (bracketMatch !== null && bracketMatch[1] !== undefined) {
    const marker = new OptionMarker(
      bracketMatch[1].toUpperCase(),
      bracketMatch.index,
      bracketMatch.index + bracketMatch[0].length
    );
    if (!looksLikeLeadingCodeOption(line, marker.markerStart, marker.contentStart)) {
      return marker;
    }
  }
  return null;
}

function looksLikeDottedEnglishAbbreviation(line        , marker              )          {
  const markerText = line.substring(marker.markerStart, marker.contentStart);
  if (!markerText.includes('.') && !markerText.includes('．')) return false;

  const next = marker.contentStart < line.length ? line.charAt(marker.contentStart) : null;
  if (next === null || !(next >= 'A' && next <= 'Z') && !(next >= 'a' && next <= 'z')) return false;
  const nextNext = marker.contentStart + 1 < line.length ? line.charAt(marker.contentStart + 1) : null;

  if (nextNext === '.' || nextNext === '．') return true;
  if (next >= 'A' && next <= 'Z' &&
    (nextNext === null || /\s/.test(nextNext) ||
      [',', '，', ';', '；', ':', '：', ')', '）', ']', '】', '}', '》', '/', '\\'].includes(nextNext))) {
    return true;
  }
  return false;
}

function missingPreviousOptionKey(key        , options          )                {
  const expected = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
  const index = expected.indexOf(key.toUpperCase());
  if (index <= 0) return null;
  const previous = expected[index - 1];
  return options.every((o        )          => o.key !== previous) ? previous : null;
}

function inferType(
  stem        ,
  options          ,
  answerText        ,
  forcedType               ,
  inlineBlankAnalysis                     
)         {
  if (forcedType !== null) return forcedType;

  if (options.length === 0) {
    if (inlineBlankAnalysis.confidence === InlineBlankConfidence.HIGH) {
      return QuestionType.BLANK;
    }
    if (isJudgeAnswerText(answerText)) {
      return QuestionType.JUDGE;
    }
    if (isObjectiveAnswerText(answerText)) {
      const tokens = parseObjectiveAnswers(answerText);
      if (tokens.every((t        )          => t === 'A' || t === 'B') && shouldInferJudgeFromBinaryOptions(stem, answerText)) {
        return QuestionType.JUDGE;
      }
      return containsBlankCue(stem) ? QuestionType.BLANK : QuestionType.SHORT;
    }
    return containsBlankCue(stem) ? QuestionType.BLANK : QuestionType.SHORT;
  }

  const optionKeys = options.map((o        )         => o.key.toUpperCase());
  const looksLikeJudgePair = isJudgeOptionPair(
    optionKeys,
    options.map((o        )         => o.text)
  );
  if (looksLikeJudgePair && shouldInferJudgeFromBinaryOptions(stem, answerText)) return QuestionType.JUDGE;

  const tokens = parseObjectiveAnswers(answerText);
  return tokens.length > 1 ? QuestionType.MULTIPLE : QuestionType.SINGLE;
}

function containsBlankCue(stem        )          {
  return BLANK_TEXT_KEYWORDS_REGEX.test(stem) || hasUnprotectedEmptyParentheses(stem);
}

function normalizeOptionsForType(options          , type        )           {
  if (type === QuestionType.JUDGE && options.length === 0) {
    return [new Option('A', '正确'), new Option('B', '错误')];
  }
  const seen = new Set        ();
  const out           = [];
  for (const o of options) {
    if (!seen.has(o.key)) {
      seen.add(o.key);
      out.push(o);
    }
  }
  return out;
}

function normalizeAnswer(answerText        , type        )           {
  if (answerText.trim().length === 0) return [];
  if (type === QuestionType.SINGLE || type === QuestionType.MULTIPLE) {
    return parseObjectiveAnswers(answerText);
  }
  if (type === QuestionType.JUDGE) {
    const normalized = parseObjectiveAnswers(answerText);
    if (normalized.length > 0) return normalized;
    if (JUDGE_TRUE_ANSWER_REGEX.test(answerText.trim())) return ['A'];
    if (JUDGE_FALSE_ANSWER_REGEX.test(answerText.trim())) return ['B'];
    return [];
  }
  return parseTextAnswer(answerText);
}

exports.parseStandardText = parseStandardText;
exports.parseStandardBlock = parseStandardBlock;
  };
  __factories["importer/parser/XmlDecoders"] = function(__req, exports) {
/**
 * 导入文件 XML/文本解码（纯文本层）— 1:1 移植自 Android TextImportDecoder.kt /
 * QuestionImportAssetExtractor.kt 的纯变换部分。
 * ZIP 读取/字符集探测/图片处理在平台层 ImportDecoder.ets；本文件只做字符串变换，
 * 可被 hvigor 与 Node 双端运行。
 */

const MAX_OMML_DEPTH = 32;

class ScriptStyle {
  static          NORMAL         = 'NORMAL';
  static          SUPERSCRIPT         = 'SUPERSCRIPT';
  static          SUBSCRIPT         = 'SUBSCRIPT';
}

function g(match                        , index        )         {
  if (match === null) {
    return '';
  }
  return match[index] !== undefined ? match[index] : '';
}

function ifBlank(value        , fallback        )         {
  return value.trim().length === 0 ? fallback : value;
}

function toIntOrNull(raw        , radix         = 10)                {
  if (raw.length === 0) return null;
  const v = parseInt(raw, radix);
  return Number.isNaN(v) ? null : v;
}

function matchAllOf(text        , regex        )                    {
  const out                    = [];
  const re = new RegExp(regex.source, regex.flags.includes('g') ? regex.flags : `${regex.flags}g`);
  let m                        ;
  re.lastIndex = 0;
  while ((m = re.exec(text)) !== null) {
    out.push(m);
  }
  return out;
}

// ---------- Word 文档 ----------

function extractTextFromWordXml(xml        )         {
  const paragraphs = matchAllOf(xml, /<w:p\b[\s\S]*?<\/w:p>/)
    .map((m                 )         => extractTextFromWordParagraphXml(m[0]).replace(/\s+$/, ''))
    .filter((p        )          => p.length > 0);

  const text = paragraphs.length > 0 ? paragraphs.join('\n') : extractPlainTextFromXml(xml);

  return text
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function extractTextFromWordParagraphXml(xml        )         {
  const tokenRegex = /<m:oMathPara\b[\s\S]*?<\/m:oMathPara>|<m:oMath\b[\s\S]*?<\/m:oMath>|<w:r\b[\s\S]*?<\/w:r>|<w:tab\s*\/>|<w:br\s*\/>|<w:t\b[^>]*>[\s\S]*?<\/w:t>/g;
  const matches = matchAllOf(xml, tokenRegex);
  if (matches.length === 0) return extractPlainTextFromXml(xml);

  let out = '';
  for (const match of matches) {
    const token = match[0];
    if (token.startsWith('<w:tab')) {
      out += '\t';
    } else if (token.startsWith('<w:br')) {
      out += '\n';
    } else if (token.startsWith('<m:oMath')) {
      out += extractOmmlText(token, 0);
    } else if (token.startsWith('<w:r')) {
      out += extractWordRunText(token);
    } else if (token.startsWith('<w:t')) {
      out += extractTextTagValue(token);
    }
  }
  return out.replace(/[ \t]{2,}/g, ' ');
}

function extractWordRunText(xml        )         {
  if (xml.includes('<m:oMath') || xml.includes('<m:oMathPara')) return extractOmmlText(xml, 0);
  const script = detectVertAlign(xml);
  const tokenRegex = /<w:tab\s*\/>|<w:br\s*\/>|<(?:w|m):t\b[^>]*>[\s\S]*?<\/(?:w|m):t>/g;
  let out = '';
  for (const match of matchAllOf(xml, tokenRegex)) {
    const token = match[0];
    if (token.startsWith('<w:tab')) {
      out += '\t';
    } else if (token.startsWith('<w:br')) {
      out += '\n';
    } else {
      out += convertScript(extractTextTagValue(token), script);
    }
  }
  return out;
}

// ---------- OMML 公式 ----------

function extractOmmlText(xml        , depth        )         {
  if (depth > MAX_OMML_DEPTH) return extractPlainTextFromXml(xml);
  let working = xml;
  working = replaceOmmlScriptBlock(working, 'sSubSup', (block        )         => {
    const base = extractOmmlChildText(block, 'e', depth + 1);
    const sub = convertScript(extractOmmlChildText(block, 'sub', depth + 1), ScriptStyle.SUBSCRIPT);
    const sup = convertScript(extractOmmlChildText(block, 'sup', depth + 1), ScriptStyle.SUPERSCRIPT);
    return base + sub + sup;
  });
  working = replaceOmmlScriptBlock(working, 'sSup', (block        )         => {
    const base = extractOmmlChildText(block, 'e', depth + 1);
    const sup = convertScript(extractOmmlChildText(block, 'sup', depth + 1), ScriptStyle.SUPERSCRIPT);
    return base + sup;
  });
  working = replaceOmmlScriptBlock(working, 'sSub', (block        )         => {
    const base = extractOmmlChildText(block, 'e', depth + 1);
    const sub = convertScript(extractOmmlChildText(block, 'sub', depth + 1), ScriptStyle.SUBSCRIPT);
    return base + sub;
  });
  working = working.replace(/<m:f\b[\s\S]*?<\/m:f>/g, (fraction        )         => {
    const numerator = extractOmmlChildText(fraction, 'num', depth + 1);
    const denominator = extractOmmlChildText(fraction, 'den', depth + 1);
    if (numerator.trim().length > 0 && denominator.trim().length > 0) {
      return `(${numerator})/(${denominator})`;
    }
    return extractPlainTextFromXml(fraction);
  });
  working = working.replace(/<m:rad\b[\s\S]*?<\/m:rad>/g, (rad        )         => {
    const degree = extractOmmlChildText(rad, 'deg', depth + 1);
    const radicand = extractOmmlChildText(rad, 'e', depth + 1);
    if (degree.trim().length > 0 && radicand.trim().length > 0) {
      return `${degree}\u221A(${radicand})`;
    }
    if (radicand.trim().length > 0) {
      return `\u221A(${radicand})`;
    }
    return extractPlainTextFromXml(rad);
  });
  working = working.replace(/<m:func\b[\s\S]*?<\/m:func>/g, (fn        )         =>
    ifBlank(formatOmmlFunction(fn, depth + 1), extractPlainTextFromXml(fn)));
  working = working.replace(/<m:nary\b[\s\S]*?<\/m:nary>/g, (nary        )         => {
    const operator = ifBlank(extractOmmlNaryOperator(nary), '∑');
    const sub = extractOmmlChildText(nary, 'sub', depth + 1);
    const sup = extractOmmlChildText(nary, 'sup', depth + 1);
    const expression = extractOmmlChildText(nary, 'e', depth + 1);
    let out = operator;
    if (sub.trim().length > 0) out += convertScript(sub, ScriptStyle.SUBSCRIPT);
    if (sup.trim().length > 0) out += convertScript(sup, ScriptStyle.SUPERSCRIPT);
    if (expression.trim().length > 0) out += expression;
    return ifBlank(out, extractPlainTextFromXml(nary));
  });
  working = working.replace(/<m:limLow\b[\s\S]*?<\/m:limLow>/g, (lim        )         => {
    const base = extractOmmlChildText(lim, 'e', depth + 1);
    const limit = extractOmmlChildText(lim, 'lim', depth + 1);
    if (base.trim().length > 0 && limit.trim().length > 0) {
      return base + convertScript(limit, ScriptStyle.SUBSCRIPT);
    }
    if (base.trim().length > 0) return base;
    return extractPlainTextFromXml(lim);
  });
  working = working.replace(/<m:limUpp\b[\s\S]*?<\/m:limUpp>/g, (lim        )         => {
    const base = extractOmmlChildText(lim, 'e', depth + 1);
    const limit = extractOmmlChildText(lim, 'lim', depth + 1);
    if (base.trim().length > 0 && limit.trim().length > 0) {
      return base + convertScript(limit, ScriptStyle.SUPERSCRIPT);
    }
    if (base.trim().length > 0) return base;
    return extractPlainTextFromXml(lim);
  });
  working = working.replace(/<m:m\b[\s\S]*?<\/m:m>/g, (matrix        )         =>
    ifBlank(formatOmmlMatrix(matrix, depth + 1), extractPlainTextFromXml(matrix)));
  working = working.replace(/<m:acc\b[\s\S]*?<\/m:acc>/g, (acc        )         =>
    ifBlank(formatOmmlAccent(acc, depth + 1), extractPlainTextFromXml(acc)));
  working = working.replace(/<m:bar\b[\s\S]*?<\/m:bar>/g, (bar        )         =>
    ifBlank(formatOmmlBar(bar, depth + 1), extractPlainTextFromXml(bar)));
  working = working.replace(/<m:d\b[\s\S]*?<\/m:d>/g, (d        )         =>
    ifBlank(formatOmmlDelimiter(d, depth + 1), extractPlainTextFromXml(d)));
  working = working.replace(/<m:chr\b[^>]*(?:m:val|val)="([^"]+)"[^>]*\/?>/g,
    (matched        , value        )         => decodeXmlEntities(value));
  return extractPlainTextFromXml(working);
}

function extractOmmlNaryOperator(xml        )         {
  const match = /<m:chr\b[^>]*(?:m:val|val)="([^"]+)"[^>]*\/?>/.exec(xml);
  if (match === null) return '';
  return decodeXmlEntities(g(match, 1));
}

function formatOmmlDelimiter(xml        , depth        )         {
  const content = extractOmmlChildText(xml, 'e', depth + 1);
  if (content.trim().length === 0) return '';
  const begin = ifBlank(extractOmmlControlValue(xml, 'begChr'), '(');
  const end = ifBlank(extractOmmlControlValue(xml, 'endChr'), matchingEndDelimiter(begin));
  return begin + content + end;
}

function formatOmmlMatrix(xml        , depth        )         {
  const rows = matchAllOf(xml, /<m:mr\b[\s\S]*?<\/m:mr>/)
    .map((rowMatch                 )           =>
      extractOmmlChildTexts(rowMatch[0], 'e', depth + 1).filter((v        )          => v.trim().length > 0))
    .filter((row          )          => row.length > 0);
  if (rows.length === 0) return '';
  const hasMultipleColumns = rows.some((row          )          => row.length > 1);
  if (hasMultipleColumns) {
    const inner = rows.map((row          )         => `[${row.join(', ')}]`).join('; ');
    return `[${inner}]`;
  }
  const single = rows.map((row          )         => row[0]).join('; ');
  return `{${single}}`;
}

function formatOmmlAccent(xml        , depth        )         {
  const base = extractOmmlChildText(xml, 'e', depth + 1);
  if (base.trim().length === 0) return '';
  const accent = extractOmmlControlValue(xml, 'chr');
  if (accent === '→' || accent === '⃗') return base + '⃗';
  if (accent === '^' || accent === '̂') return base + '̂';
  if (accent === '~' || accent === '˜' || accent === '̃') return base + '̃';
  if (accent === '¯' || accent === 'ˉ' || accent === '̄') return base + '̄';
  if (accent === '˙' || accent === '·' || accent === '̇') return base + '̇';
  if (accent === '¨' || accent === '̈') return base + '̈';
  if (accent.length === 0) return base;
  return base + accent;
}

function formatOmmlBar(xml        , depth        )         {
  const base = extractOmmlChildText(xml, 'e', depth + 1);
  if (base.trim().length === 0) return '';
  const position = extractOmmlControlValue(xml, 'pos').toLowerCase();
  return position === 'bot' || position === 'bottom' ? base + '̲' : base + '̄';
}

function formatOmmlFunction(xml        , depth        )         {
  const rawName = extractOmmlChildText(xml, 'fName', depth + 1).trim();
  const argument = extractOmmlChildText(xml, 'e', depth + 1).trim();
  if (rawName.length === 0) return argument;
  const normalizedName = normalizeOmmlFunctionName(rawName);
  if (argument.length === 0) return normalizedName;
  const lower = normalizedName.toLowerCase();
  if (lower === 'lim') return normalizedName + argument;
  return `${normalizedName}(${argument})`;
}

function normalizeOmmlFunctionName(name        )         {
  const compact = name.replace(/\s+/g, '');
  const lower = compact.toLowerCase();
  if (['sin', 'sine'].includes(lower)) return 'sin';
  if (['cos', 'cosine'].includes(lower)) return 'cos';
  if (['tan', 'tangent'].includes(lower)) return 'tan';
  if (lower === 'cot') return 'cot';
  if (lower === 'sec') return 'sec';
  if (lower === 'csc') return 'csc';
  if (lower === 'log') return 'log';
  if (lower === 'ln') return 'ln';
  if (lower === 'lg') return 'lg';
  if (lower === 'lim') return 'lim';
  return compact.length > 0 ? compact : name;
}

function matchingEndDelimiter(begin        )         {
  if (begin === '(') return ')';
  if (begin === '[') return ']';
  if (begin === '{') return '}';
  if (begin === '|') return '|';
  if (begin === '‖') return '‖';
  if (begin === '⟨') return '⟩';
  return begin;
}

function extractOmmlControlValue(xml        , tagName        )         {
  const match = new RegExp(`<m:${tagName}\\b[^>]*(?:m:val|val)="([^"]*)"[^>]*/?>`).exec(xml);
  if (match === null) return '';
  return decodeXmlEntities(g(match, 1));
}

function replaceOmmlScriptBlock(xml        , tag        , replacement                           )         {
  return xml.replace(new RegExp(`<m:${tag}\\b[\\s\\S]*?</m:${tag}>`, 'g'), (block        )         => replacement(block));
}

function extractOmmlChildText(xml        , childName        , depth        )         {
  if (depth > MAX_OMML_DEPTH) return extractPlainTextFromXml(xml);
  const childMatch = new RegExp(`<m:${childName}\\b[\\s\\S]*?</m:${childName}>`).exec(xml);
  if (childMatch === null) return '';
  const inner = childMatch[0]
    .replace(new RegExp(`^<m:${childName}\\b[^>]*>`), '')
    .replace(new RegExp(`</m:${childName}>$`), '');
  return extractOmmlText(inner, depth);
}

function extractOmmlChildTexts(xml        , childName        , depth        )           {
  if (depth > MAX_OMML_DEPTH) {
    return [extractPlainTextFromXml(xml)].filter((v        )          => v.trim().length > 0);
  }
  return matchAllOf(xml, new RegExp(`<m:${childName}\\b[\\s\\S]*?</m:${childName}>`))
    .map((match                 )         => match[0]
      .replace(new RegExp(`^<m:${childName}\\b[^>]*>`), '')
      .replace(new RegExp(`</m:${childName}>$`), ''))
    .map((inner        )         => extractOmmlText(inner, depth));
}

// ---------- XLSX 电子表格 ----------

function extractSpreadsheetSharedStrings(xml        )           {
  return matchAllOf(xml, /<(?:[A-Za-z0-9_]+:)?si\b[\s\S]*?<\/(?:[A-Za-z0-9_]+:)?si>/)
    .map((m                 )         => extractSpreadsheetRichText(m[0]));
}

function extractSpreadsheetRows(xml        , sharedStrings          )         {
  const rows = matchAllOf(xml, /<(?:[A-Za-z0-9_]+:)?row\b[\s\S]*?<\/(?:[A-Za-z0-9_]+:)?row>/)
    .map((rowMatch                 )                => {
      const cells = new Map                ();
      let nextColumn = 0;
      const cellRegex = /<(?:[A-Za-z0-9_]+:)?c\b[^>]*\/>|<(?:[A-Za-z0-9_]+:)?c\b[\s\S]*?<\/(?:[A-Za-z0-9_]+:)?c>/g;
      for (const cellMatch of matchAllOf(rowMatch[0], cellRegex)) {
        const cellXml = cellMatch[0];
        const extracted = extractCellColumnIndex(cellXml);
        const columnIndex = extracted !== null ? extracted : nextColumn;
        nextColumn = columnIndex + 1;
        const cellText = extractSpreadsheetCellText(cellXml, sharedStrings);
        if (cellText !== null && cellText.trim().length > 0) {
          cells.set(columnIndex, cellText
            .split('\r\n').join('\n')
            .split('\r').join('\n')
            .split('\n').join('\\n'));
        }
      }
      if (cells.size === 0) return null;
      let maxColumn = 0;
      cells.forEach((_v        , k        )       => {
        if (k > maxColumn) maxColumn = k;
      });
      const values           = [];
      for (let i = 0; i <= maxColumn; i++) {
        values.push(cells.get(i) ?? '');
      }
      while (values.length > 0 && values[values.length - 1].trim().length === 0) {
        values.pop();
      }
      const joined = values.join('\t');
      return joined.trim().length > 0 ? joined : null;
    })
    .filter((row               )          => row !== null)
    .map((row               )         => row ?? '');
  return rows.join('\n');
}

function extractSpreadsheetCellText(cellXml        , sharedStrings          )                {
  const cellType = extractAttribute(cellXml, 't');
  let result                = null;
  if (cellType === 's') {
    const index = toIntOrNull((extractFirstTagText(cellXml, 'v') ?? '').trim());
    result = index !== null && index >= 0 && index < sharedStrings.length ? sharedStrings[index] : null;
  } else if (cellType === 'inlineStr') {
    const isMatch = /<(?:[A-Za-z0-9_]+:)?is\b[\s\S]*?<\/(?:[A-Za-z0-9_]+:)?is>/.exec(cellXml);
    result = isMatch !== null ? extractSpreadsheetRichText(isMatch[0]) : null;
  } else if (cellType === 'b') {
    const v = (extractFirstTagText(cellXml, 'v') ?? '').trim();
    if (v === '1') result = 'TRUE';
    else if (v === '0') result = 'FALSE';
    else result = extractFirstTagText(cellXml, 'v');
  } else {
    const isMatch = /<(?:[A-Za-z0-9_]+:)?is\b[\s\S]*?<\/(?:[A-Za-z0-9_]+:)?is>/.exec(cellXml);
    result = isMatch !== null
      ? extractSpreadsheetRichText(isMatch[0])
      : (extractFirstTagText(cellXml, 'v') ?? extractFirstTagText(cellXml, 't'));
  }
  return result !== null ? result.split('_x000D_').join('\n') : null;
}

function extractSpreadsheetRichText(xml        )         {
  const runs = matchAllOf(xml, /<(?:[A-Za-z0-9_]+:)?r\b[\s\S]*?<\/(?:[A-Za-z0-9_]+:)?r>/);
  let text        ;
  if (runs.length > 0) {
    text = runs.map((run                 )         => {
      const script = detectVertAlign(run[0]);
      return matchAllOf(run[0], /<(?:[A-Za-z0-9_]+:)?t\b[^>]*>[\s\S]*?<\/(?:[A-Za-z0-9_]+:)?t>/)
        .map((t                 )         => convertScript(extractTextTagValue(t[0]), script))
        .join('');
    }).join('');
  } else {
    text = matchAllOf(xml, /<(?:[A-Za-z0-9_]+:)?t\b[^>]*>[\s\S]*?<\/(?:[A-Za-z0-9_]+:)?t>/)
      .map((t                 )         => extractTextTagValue(t[0]))
      .join('');
  }
  return text.split('_x000D_').join('\n');
}

// ---------- 通用 XML 工具 ----------

function extractPlainTextFromXml(xml        )         {
  const tagText = xml.replace(
    /<(?:w|m|a|r|v|is|si|c|row)?:?t\b[^>]*>([\s\S]*?)<\/(?:w|m|a|r|v|is|si|c|row)?:?t>/g,
    (matched        , inner        )         => decodeXmlEntities(inner));
  return decodeXmlEntities(tagText
    .replace(/<w:tab\s*\/>/g, '\t')
    .replace(/<w:br\s*\/>/g, '\n')
    .replace(/<[^>]+>/g, ''));
}

function extractTextTagValue(xml        )         {
  const match = /<[^>]+>([\s\S]*?)<\/[^>]+>/.exec(xml);
  if (match === null) return '';
  return decodeXmlEntities(g(match, 1));
}

function extractFirstTagText(xml        , tagName        )                {
  const match = new RegExp(
    `<(?:[A-Za-z0-9_]+:)?${tagName}\\b[^>]*>([\\s\\S]*?)</(?:[A-Za-z0-9_]+:)?${tagName}>`
  ).exec(xml);
  if (match === null) return null;
  return decodeXmlEntities(g(match, 1));
}

function extractAttribute(xml        , name        )                {
  const openTag = xml.split('>', 1)[0] ?? '';
  const match = new RegExp(`(?:^|\\s)(?:[A-Za-z0-9_]+:)?${name}="([^"]*)"`).exec(openTag);
  if (match === null) return null;
  return decodeXmlEntities(g(match, 1));
}

function detectVertAlign(xml        )         {
  const match = /<[^>]*vertAlign\b[^>]*(?:[A-Za-z0-9_]+:)?val="([^"]+)"[^>]*\/?>/.exec(xml);
  const value = match !== null ? g(match, 1).toLowerCase() : '';
  if (value === 'superscript' || value === 'super') return ScriptStyle.SUPERSCRIPT;
  if (value === 'subscript' || value === 'sub') return ScriptStyle.SUBSCRIPT;
  return ScriptStyle.NORMAL;
}

function convertScript(text        , script        )         {
  if (script === ScriptStyle.NORMAL || text.length === 0) return text;
  let out = '';
  for (const ch of text) {
    if (script === ScriptStyle.SUPERSCRIPT) {
      out += SUPERSCRIPT_MAP.get(ch) ?? ch;
    } else {
      out += SUBSCRIPT_MAP.get(ch) ?? ch;
    }
  }
  return out;
}

function extractCellColumnIndex(cellXml        )                {
  const ref = extractAttribute(cellXml, 'r');
  if (ref === null) return null;
  const lettersMatch = /^[A-Za-z]+/.exec(ref);
  const letters = lettersMatch !== null ? lettersMatch[0] : '';
  if (letters.length === 0) return null;
  let index = 0;
  for (const ch of letters.toUpperCase()) {
    index = index * 26 + (ch.charCodeAt(0) - 'A'.charCodeAt(0) + 1);
  }
  return index - 1;
}

function sheetOrder(name        )         {
  const match = /sheet(\d+)\.xml$/.exec(name);
  if (match === null) return 2147483647; // Int.MAX_VALUE
  const value = toIntOrNull(g(match, 1));
  return value ?? 2147483647;
}

function decodeXmlEntities(text        )         {
  const hexDecoded = text.replace(/&#x([0-9a-fA-F]+);/g, (matched        , hex        )         =>
    codePointToString(toIntOrNull(hex, 16)));
  const decDecoded = hexDecoded.replace(/&#(\d+);/g, (matched        , dec        )         =>
    codePointToString(toIntOrNull(dec)));
  return decDecoded
    .split('&lt;').join('<')
    .split('&gt;').join('>')
    .split('&quot;').join('"')
    .split('&apos;').join("'")
    .split('&amp;').join('&');
}

function codePointToString(codePoint               )         {
  if (codePoint === null || codePoint < 0 || codePoint > 0x10FFFF) return '';
  try {
    return String.fromCodePoint(codePoint);
  } catch (_err) {
    return '';
  }
}

// ---------- DOCX 图片引用（QuestionImportAssetExtractor 纯文本部分） ----------

// 移植自 QuestionImportAssetExtractor.decodeDocxWithImagesDetailed 的段落遍历核心：
// 段落文本与图片标记（按出现顺序）合成单一文本；marker→媒体条目名配对返回，
// 图片落盘/降采样由平台层（ImportDecoder.ets）完成。
class DocxImageMarkerEntry {
  marker        ;
  mediaName        ;
  constructor(marker        , mediaName        ) {
    this.marker = marker;
    this.mediaName = mediaName;
  }
}

class DocxExtractResult {
  text        ;
  imageMarkers                        ;
  constructor(text        , imageMarkers                        ) {
    this.text = text;
    this.imageMarkers = imageMarkers;
  }
}

function extractDocxTextWithImageMarkers(
  documentXml        ,
  relationshipsXml        ,
  mediaNames          
)                    {
  const relationshipTargets = parseRelationships(relationshipsXml);
  const mediaNameSet = new Set        (mediaNames);
  // 注意：与 extractTextFromWordXml 不同，此处上游正则没有 \b（忠实保留）
  const paragraphMatches = matchAllOf(documentXml, /<w:p[\s\S]*?<\/w:p>/);
  let builder = '';
  let order = 0;
  const imageMarkers                         = [];
  for (const paragraphMatch of paragraphMatches) {
    const paragraphXml = paragraphMatch[0];
    const paragraphText = extractTextFromWordParagraphXml(paragraphXml).replace(/\s+$/, '');
    if (paragraphText.length > 0) {
      builder += `${paragraphText}\n`;
    }
    for (const relationId of extractEmbedIds(paragraphXml)) {
      const target = relationshipTargets.get(relationId);
      if (target === undefined) continue;
      const mediaName = normalizeWordTarget(target);
      if (!mediaNameSet.has(mediaName)) continue;
      order += 1;
      const id = order.toString().padStart(4, '0');
      const marker = `[[MISAKA_IMAGE:img_${id}]]`;
      builder += `${marker}\n`;
      imageMarkers.push(new DocxImageMarkerEntry(marker, mediaName));
    }
  }
  return new DocxExtractResult(builder, imageMarkers);
}

function parseRelationships(xml        )                      {
  const map = new Map                ();
  if (xml.trim().length === 0) return map;
  for (const match of matchAllOf(xml, /<Relationship[^>]*Id="([^"]+)"[^>]*Target="([^"]+)"[^>]*\/?>/)) {
    if (!map.has(g(match, 1))) {
      map.set(g(match, 1), g(match, 2));
    }
  }
  return map;
}

function normalizeWordTarget(target        )         {
  const clean = target.split('\\').join('/').replace(/^\//, '');
  if (clean.startsWith('word/')) return clean;
  if (clean.startsWith('media/')) return `word/${clean}`;
  if (clean.startsWith('../')) {
    return `word/${clean.replace(/^\.\.\//, '')}`.split('word/word/').join('word/');
  }
  return `word/${clean}`;
}

function extractEmbedIds(xml        )           {
  const seen = new Set        ();
  const out           = [];
  for (const match of matchAllOf(xml, /r:embed="([^"]+)"/)) {
    const id = g(match, 1);
    if (!seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

// ---------- 上下标映射 ----------

const SUPERSCRIPT_MAP                      = new Map                ([
  ['0', '\u2070'], ['1', '\u00B9'], ['2', '\u00B2'], ['3', '\u00B3'], ['4', '\u2074'],
  ['5', '\u2075'], ['6', '\u2076'], ['7', '\u2077'], ['8', '\u2078'], ['9', '\u2079'],
  ['+', '\u207A'], ['-', '\u207B'], ['=', '\u207C'], ['(', '\u207D'], [')', '\u207E'],
  ['n', '\u207F'], ['i', '\u2071']
]);

const SUBSCRIPT_MAP                      = new Map                ([
  ['0', '\u2080'], ['1', '\u2081'], ['2', '\u2082'], ['3', '\u2083'], ['4', '\u2084'],
  ['5', '\u2085'], ['6', '\u2086'], ['7', '\u2087'], ['8', '\u2088'], ['9', '\u2089'],
  ['+', '\u208A'], ['-', '\u208B'], ['=', '\u208C'], ['(', '\u208D'], [')', '\u208E'],
  ['a', '\u2090'], ['e', '\u2091'], ['h', '\u2095'], ['i', '\u1D62'], ['j', '\u2C7C'],
  ['k', '\u2096'], ['l', '\u2097'], ['m', '\u2098'], ['n', '\u2099'], ['o', '\u2092'],
  ['p', '\u209A'], ['r', '\u1D63'], ['s', '\u209B'], ['t', '\u209C'], ['u', '\u1D64'],
  ['v', '\u1D65'], ['x', '\u2093']
]);

exports.extractTextFromWordXml = extractTextFromWordXml;
exports.extractTextFromWordParagraphXml = extractTextFromWordParagraphXml;
exports.extractSpreadsheetSharedStrings = extractSpreadsheetSharedStrings;
exports.extractSpreadsheetRows = extractSpreadsheetRows;
exports.extractPlainTextFromXml = extractPlainTextFromXml;
exports.extractTextTagValue = extractTextTagValue;
exports.extractFirstTagText = extractFirstTagText;
exports.extractAttribute = extractAttribute;
exports.extractCellColumnIndex = extractCellColumnIndex;
exports.sheetOrder = sheetOrder;
exports.decodeXmlEntities = decodeXmlEntities;
exports.extractDocxTextWithImageMarkers = extractDocxTextWithImageMarkers;
exports.parseRelationships = parseRelationships;
exports.normalizeWordTarget = normalizeWordTarget;
exports.extractEmbedIds = extractEmbedIds;
exports.ScriptStyle = ScriptStyle;
exports.DocxImageMarkerEntry = DocxImageMarkerEntry;
exports.DocxExtractResult = DocxExtractResult;
  };
  __factories["importer/score/ImportStrategyScorer"] = function(__req, exports) {
/**
 * 导入策略评分 — 1:1 移植自 Android ImportStrategyScorer.kt。
 */
const { Question, QuestionType } = __req("../../domain/Models");
const { ImportWarning, WarningLevel } = __req("../model/ImportModels");

const FRONT_MATTER_REGEX = /^(?:说明|注意事项|密卷|绝密|祝各位考生|时间[:：]|考试时间[:：])/;

function score(questions            , warnings                 )         {
  if (questions.length === 0) return -1073741824; // Int.MIN_VALUE / 2
  const answeredCount = questions.filter((q          )          => q.answer.length > 0).length;
  const hardErrors = warnings.filter((w               )          => w.level === WarningLevel.ERROR).length;
  const softWarnings = warnings.filter((w               )          => w.level === WarningLevel.WARNING).length;
  const analysisCount = questions.filter((q          )          => q.analysis.trim().length > 0).length;
  const answerCoverage = answeredCount / questions.length;
  const isObjective = (q          )          =>
    q.type === QuestionType.SINGLE || q.type === QuestionType.MULTIPLE || q.type === QuestionType.JUDGE;
  const objectiveCount = questions.filter(isObjective).length;
  const optionCoverage = objectiveCount === 0 ? 0.0 :
    questions.filter((q          )          => isObjective(q) && q.options.length >= 2).length / objectiveCount;
  const sectionBonus = questions.some((q          )          => q.category.trim().length > 0) ? 20 : 0;
  const suspiciousFrontMatterCount = questions.filter((q          )          =>
    q.number === '00' || FRONT_MATTER_REGEX.test(q.question.trim())).length;
  const subjectiveCount = questions.filter((q          )          =>
    q.type === QuestionType.SHORT || q.type === QuestionType.BLANK).length;
  const suspiciousSubjectivePenalty =
    questions.length >= 30 && subjectiveCount > Math.floor(questions.length / 2) && suspiciousFrontMatterCount > 0
      ? 400
      : 0;

  return questions.length * 5 +
    answeredCount * 12 +
    analysisCount * 4 +
    Math.floor(answerCoverage * 150) +
    Math.floor(optionCoverage * 80) +
    sectionBonus -
    hardErrors * 35 -
    softWarnings * 6 -
    suspiciousFrontMatterCount * 1200 -
    suspiciousSubjectivePenalty;
}

exports.score = score;
  };
  __factories["importer/validate/ImportValidator"] = function(__req, exports) {
/**
 * 导入校验 — 1:1 移植自 Android ImportValidator.kt。
 */
const { Question, QuestionType, Option } = __req("../../domain/Models");
const { ImportWarning, WarningLevel } = __req("../model/ImportModels");
const { hasStructuredAnswers, countExplicitBlanks } = __req("../model/MultiBlankSupport");
const { containsMarker } = __req("../assets/QuestionImageMarker");

function validate(questions            )                  {
  const warnings                  = [];

  for (const question of questions) {
    for (const message of question.warnings) {
      warnings.push(new ImportWarning(WarningLevel.WARNING, question.number, message));
    }
    if (question.question.trim().length === 0) {
      warnings.push(new ImportWarning(WarningLevel.ERROR, question.number, '题干为空'));
    }

    if (question.type === QuestionType.SINGLE) {
      if (question.options.length < 2 && !isImageChoiceQuestion(question)) {
        warnings.push(new ImportWarning(WarningLevel.ERROR, question.number, '单选题缺少足够选项'));
      }
      if (question.answer.length === 0) {
        warnings.push(new ImportWarning(WarningLevel.WARNING, question.number, '单选题未识别到答案'));
      }
      if (question.answer.length > 1) {
        warnings.push(new ImportWarning(WarningLevel.ERROR, question.number, '单选题出现多个答案'));
      }
      validateChoiceAnswer(question, warnings);
    } else if (question.type === QuestionType.MULTIPLE) {
      if (question.options.length < 2 && !isImageChoiceQuestion(question)) {
        warnings.push(new ImportWarning(WarningLevel.ERROR, question.number, '多选题缺少足够选项'));
      }
      if (question.answer.length === 0) {
        warnings.push(new ImportWarning(WarningLevel.WARNING, question.number, '多选题未识别到答案'));
      }
      validateChoiceAnswer(question, warnings);
    } else if (question.type === QuestionType.JUDGE) {
      if (question.options.length < 2) {
        warnings.push(new ImportWarning(WarningLevel.WARNING, question.number, '判断题缺少对/错选项，已尝试自动补全'));
      }
      if (question.answer.length === 0) {
        warnings.push(new ImportWarning(WarningLevel.WARNING, question.number, '判断题未识别到答案'));
      }
      if (question.answer.some((a        )          => a !== 'A' && a !== 'B')) {
        warnings.push(new ImportWarning(WarningLevel.WARNING, question.number, '判断题答案不是标准对/错标记'));
      }
    } else if (question.type === QuestionType.BLANK) {
      if (hasStructuredAnswers(question)) {
        const detectedCount = countExplicitBlanks(question.question);
        if (detectedCount > 0 && detectedCount !== question.blankAnswers.length) {
          warnings.push(new ImportWarning(
            WarningLevel.WARNING,
            question.number,
            `题干检测到${detectedCount}个题空，当前配置了${question.blankAnswers.length}组答案，请人工核对`
          ));
        }
        if (question.blankAnswers.some((group          )          =>
          group.every((v        )          => v.trim().length === 0))) {
          warnings.push(new ImportWarning(WarningLevel.WARNING, question.number, '多空填空题存在未配置答案的题空'));
        }
      } else if (question.answer.length === 0) {
        warnings.push(new ImportWarning(WarningLevel.WARNING, question.number, '主观题未识别到参考答案'));
      }
    } else if (question.type === QuestionType.SHORT) {
      if (question.answer.length === 0) {
        warnings.push(new ImportWarning(WarningLevel.WARNING, question.number, '主观题未识别到参考答案'));
      }
    }
  }

  return warnings;
}

function isImageChoiceQuestion(question          )          {
  if (question.images.length > 0) return true;
  if (containsMarker(question.question)) return true;
  if (containsMarker(question.analysis)) return true;
  return question.options.some((o        )          => containsMarker(o.text) || containsMarker(o.analysis));
}

function validateChoiceAnswer(question          , warnings                 )       {
  if (question.answer.length === 0 || question.options.length === 0) return;
  const keys = question.options.map((o        )         => o.key);
  const invalid = question.answer.filter((a        )          => !keys.includes(a));
  if (invalid.length > 0) {
    warnings.push(new ImportWarning(WarningLevel.WARNING, question.number, '答案选项不在当前题目选项范围内'));
  }
}

exports.validate = validate;
  };
  __factories["pages/common/QuestionSplitLayout"] = function(__req, exports) {
const SHEET_MIN_WIDTH = 160;
const SHEET_DEFAULT_WIDTH = 300;
const CLOSED_HANDLE_X = 24;

// 左栏最多占一半，考试底栏的三个按钮至少留 352vp。
function dragSheetWidth(total        , requested        )         {
  return Math.max(0, Math.min(requested, total / 2, total - 352));
}

function settleSheetWidth(total        , requested        )         {
  return requested < SHEET_MIN_WIDTH / 2 ? 0 : dragSheetWidth(total, Math.max(SHEET_MIN_WIDTH, requested));
}

function restoreSheetWidth(total        , ratio        )         {
  if (ratio === 0) {
    return 0;
  }
  // 大屏保存的非零比例在小窗口仍显示答题卡。
  const requested = ratio > 0 && ratio <= 0.5 ? total * ratio : SHEET_DEFAULT_WIDTH;
  return dragSheetWidth(total, Math.max(SHEET_MIN_WIDTH, requested));
}

function sheetColumnCount(sheetWidth        )         {
  // 左右各留 12vp，列间距 8vp，每格至少 39vp。300vp 时仍为六列。
  return Math.floor((Math.max(sheetWidth, SHEET_MIN_WIDTH) - 24 + 8) / (39 + 8));
}

// 题号高 40vp，行距 8vp。按拖动起点计算，避免连续换列时累积取整误差。
function sheetScrollOffset(startY        , gridTop        , from        , to        )         {
  const row = Math.max(0, Math.floor((startY - gridTop) / 48));
  return startY + (Math.floor(row * from / to) - row) * 48;
}

exports.dragSheetWidth = dragSheetWidth;
exports.settleSheetWidth = settleSheetWidth;
exports.restoreSheetWidth = restoreSheetWidth;
exports.sheetColumnCount = sheetColumnCount;
exports.sheetScrollOffset = sheetScrollOffset;
exports.SHEET_MIN_WIDTH = SHEET_MIN_WIDTH;
exports.SHEET_DEFAULT_WIDTH = SHEET_DEFAULT_WIDTH;
exports.CLOSED_HANDLE_X = CLOSED_HANDLE_X;
  };
  __factories["state/AnswerJudge"] = function(__req, exports) {
/**
 * 判分核心 — 1:1 移植自 Android QuizRepository.evaluateQuestion 及其辅助。
 * 纯函数，Node 可测（test/harmony-parser-regression/session-core.mjs）。
 */
const { Question, QuestionType, StudyQuestionResult, Option } = __req("../domain/Models");
const { hasStructuredAnswers, padUserAnswers, expectedAnswerText } = __req("../importer/model/MultiBlankSupport");
const { resolveJudgeOption } = __req("../importer/model/JudgeAnswer");

class QuestionCheckResult {
  question          ;
  userAnswer          ;
  userBlankAnswers          ;
  correct         ;
  answerText        ;
  autoScored         ;
  constructor(question          , userAnswer          , correct         , answerText        , autoScored         ) {
    this.question = question;
    this.userAnswer = userAnswer;
    this.userBlankAnswers = [];
    this.correct = correct;
    this.answerText = answerText;
    this.autoScored = autoScored;
  }
}

function sortedCopy(values          )           {
  const copy = values.slice();
  copy.sort();
  return copy;
}

function isAutoScoredQuestionType(type        )          {
  return type === QuestionType.SINGLE || type === QuestionType.MULTIPLE ||
    type === QuestionType.JUDGE || type === QuestionType.BLANK;
}

/**
 * 快速编辑答案解析。判断题按实际选项匹配。
 * 整串 对/正确/是/TRUE/T/√→A、错/错误/否/FALSE/F/×/X→B；多字母全大写 token 拆单键；
 * 只保留合法选项键并去重。BLANK/SHORT 原样整串保留。
 */
function parseQuickEditAnswer(raw        , type        , options          )           {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return [];
  }
  if (type === QuestionType.JUDGE) {
    const option = resolveJudgeOption([trimmed], options);
    return option === null ? [] : [option.key];
  }
  if (type !== QuestionType.SINGLE && type !== QuestionType.MULTIPLE) {
    return [trimmed];
  }
  const upper = trimmed.toUpperCase();
  let normalized = upper;
  if (upper === '正确' || upper === '对' || upper === '是' || upper === 'TRUE' || upper === 'T' || upper === '√') {
    normalized = 'A';
  } else if (upper === '错误' || upper === '错' || upper === '否' || upper === 'FALSE' || upper === 'F' ||
    upper === '×' || upper === 'X') {
    normalized = 'B';
  }
  const optionKeys = new Set        ();
  for (const option of options) {
    optionKeys.add(option.key.toUpperCase());
  }
  const tokens           = [];
  for (const part of normalized.split(/[\s,，、/|;；]+/)) {
    const token = part.trim().toUpperCase();
    if (token.length === 0) {
      continue;
    }
    const pieces           = token.length > 1 && /^[A-Z]+$/.test(token) ? token.split('') : [token];
    for (const piece of pieces) {
      if (optionKeys.has(piece) && !tokens.includes(piece)) {
        tokens.push(piece);
      }
    }
  }
  return tokens;
}

function isStructuredBlankAnswerCorrect(userAnswers          , acceptedAnswers            )          {
  if (acceptedAnswers.length === 0 || userAnswers.length !== acceptedAnswers.length) {
    return false;
  }
  for (let index = 0; index < acceptedAnswers.length; index++) {
    const user = normalizeBlankAnswer(userAnswers[index]);
    if (user.length === 0) {
      return false;
    }
    let matched = false;
    for (const accepted of acceptedAnswers[index]) {
      const normalized = normalizeBlankAnswer(accepted);
      if (normalized.length > 0 && normalized === user) {
        matched = true;
        break;
      }
    }
    if (!matched) {
      return false;
    }
  }
  return true;
}

function isBlankAnswerCorrect(userAnswer        , acceptedAnswers          )          {
  const normalizedUserAnswer = normalizeBlankAnswer(userAnswer);
  if (normalizedUserAnswer.length === 0) {
    return false;
  }
  for (const raw of acceptedAnswers) {
    for (const candidate of splitAcceptedBlankAnswers(raw)) {
      const normalized = normalizeBlankAnswer(candidate);
      if (normalized.length > 0 && normalized === normalizedUserAnswer) {
        return true;
      }
    }
  }
  return false;
}

function splitAcceptedBlankAnswers(answer        )           {
  const parts = answer.split(/[/／|｜]/);
  const trimmed           = [];
  for (const part of parts) {
    const value = part.trim();
    if (value.length > 0) {
      trimmed.push(value);
    }
  }
  return trimmed.length > 0 ? trimmed : [answer.trim()];
}

const BOUNDARY_PUNCTUATION = '.,;:!?.，；：！？、';

function trimBoundary(value        )         {
  let start = 0;
  let end = value.length;
  while (start < end && BOUNDARY_PUNCTUATION.includes(value.charAt(start))) {
    start += 1;
  }
  while (end > start && BOUNDARY_PUNCTUATION.includes(value.charAt(end - 1))) {
    end -= 1;
  }
  return value.slice(start, end);
}

function normalizeBlankAnswer(value        )         {
  // Kotlin: NFKC + trim + lowercase(ROOT) + 全角标点转半角 + 去空白 + 边界标点修剪
  const compact = value.normalize('NFKC').trim().toLowerCase()
    .split('，').join(',').split('。').join('.').split('；').join(';').split('：').join(':')
    .split('（').join('(').split('）').join(')').split('！').join('!').split('？').join('?')
    .replace(/[\s　]+/g, '');
  return trimBoundary(compact);
}

function evaluateQuestion(question          , userAnswer          )                      {
  const structuredBlank = hasStructuredAnswers(question);
  let normalizedUserAnswer          ;
  if (structuredBlank) {
    normalizedUserAnswer = padUserAnswers(userAnswer, question.blankAnswers.length);
  } else {
    normalizedUserAnswer = [];
    for (const answer of userAnswer) {
      if (answer.trim().length > 0) {
        normalizedUserAnswer.push(answer.trim());
      }
    }
  }
  const answerText = structuredBlank
    ? expectedAnswerText(question.blankAnswers)
    : (question.answer.join(' / ').length > 0 ? question.answer.join(' / ') : '未识别答案');
  let correct = false;
  if (question.type === QuestionType.JUDGE) {
    const expected = resolveJudgeOption(question.answer, question.options);
    const selected = resolveJudgeOption(normalizedUserAnswer, question.options);
    correct = expected !== null && selected !== null && expected.key === selected.key;
  } else if (question.type === QuestionType.SINGLE || question.type === QuestionType.MULTIPLE) {
    correct = normalizedUserAnswer.length > 0 && arraysEqualSorted(normalizedUserAnswer, question.answer);
  } else if (question.type === QuestionType.BLANK) {
    if (structuredBlank) {
      correct = isStructuredBlankAnswerCorrect(normalizedUserAnswer, question.blankAnswers);
    } else {
      correct = isBlankAnswerCorrect(normalizedUserAnswer.join(' '), question.answer);
    }
  }
  const result = new QuestionCheckResult(question, normalizedUserAnswer, correct, answerText,
    isAutoScoredQuestionType(question.type));
  result.userBlankAnswers = structuredBlank ? normalizedUserAnswer.slice() : [];
  return result;
}

function arraysEqualSorted(user          , expected          )          {
  if (user.length !== expected.length) {
    return false;
  }
  const a = sortedCopy(user);
  const b = sortedCopy(expected);
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) {
      return false;
    }
  }
  return true;
}

function resultToStudyQuestionResult(
  result                     ,
  sourceBankId               ,
  sourceBankName               ,
  earnedScore                = null,
  maxScore                = null
)                      {
  const studyResult = new StudyQuestionResult(result.question, result.userAnswer.slice(), result.correct, result.answerText);
  studyResult.userBlankAnswers = result.userBlankAnswers.slice();
  studyResult.autoScored = result.autoScored;
  studyResult.sourceBankId = sourceBankId;
  studyResult.sourceBankName = sourceBankName;
  studyResult.earnedScore = earnedScore;
  studyResult.maxScore = maxScore;
  return studyResult;
}

exports.isAutoScoredQuestionType = isAutoScoredQuestionType;
exports.parseQuickEditAnswer = parseQuickEditAnswer;
exports.normalizeBlankAnswer = normalizeBlankAnswer;
exports.evaluateQuestion = evaluateQuestion;
exports.resultToStudyQuestionResult = resultToStudyQuestionResult;
exports.QuestionCheckResult = QuestionCheckResult;
  };
  __factories["state/BackupCodec"] = function(__req, exports) {
/**
 * 备份编解码 — 1:1 移植自 Android QuizRepository.kt 的备份段
 * （buildBackupJson/buildBackupZip 的 JSON 部分/isWebBackupJson/parseStandaloneJsonPreview/
 *  questionMigrationFingerprint 与 id 修复链/stripEmbeddedAnswerBracket/sanitizeWrongEntry/
 *  sanitizeFavoriteEntry/parseBackupTimeMillis/data URI 图片转换/remapQuestionAssets/
 *  uniqueImportedBankName/importBackupJsonInternal）。
 * 协议契约：ZIP 根 backup.json + assets/<safeId>.<ext>；kind=misaka_quiz_full_backup（version 3）
 * 与 web_backup（misaka_quiz_web 前缀 / crossPlatform 字段）互通。
 * 文件 IO 经回调注入（writeAsset/randomId），Node 可测；约束：TS/ArkTS 公共子集。
 */
const { Question, QuestionImage, QuestionType, QuizBank, WrongQuestionEntry, FavoriteQuestionEntry, StudyRecord, StudyQuestionResult, WrongStatus, DEFAULT_BANK_GROUP_NAME, normalizeBankGroupName, normalizeWrongStatus, bankToJson, wrongEntryToJson, favoriteEntryToJson, studyRecordToJson, parseBank, parseQuestion, parseWrongEntry, parseFavoriteEntry, parseStudyRecord } = __req("../domain/Models");
const { sanitizeQuestion: sanitizeMultiBlankQuestion, cloneQuestion, hasStructuredAnswers, expectedAnswerText } = __req("../importer/model/MultiBlankSupport");
const { isWrongEntryMastered } = __req("./WrongBookOps");
const { PendingNoteEntry, parsePendingNote, readPendingNotes } = __req("./PendingNotes");
const { repairJudgeRecord, repairJudgeWrongEntry } = __req("./JudgeResultRepair");

const BACKUP_KIND_FULL = 'misaka_quiz_full_backup';
const BACKUP_KIND_SELECTED = 'misaka_quiz_selected_banks';

// ---------- JSON 宽松读取（对齐 org.json optXxx） ----------

                                           

function isRecord(v           )          {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function optStr(obj                        , key        , def         = '')         {
  const v            = obj[key];
  if (v === undefined || v === null) {
    return def;
  }
  return typeof v === 'string' ? v : String(v);
}

function optNum(obj                        , key        , def        )         {
  const v            = obj[key];
  if (typeof v === 'number' && isFinite(v)) {
    return v;
  }
  return def;
}

function optBool(obj                        , key        , def         )          {
  const v            = obj[key];
  if (typeof v === 'boolean') {
    return v;
  }
  if (v === 'true') {
    return true;
  }
  if (v === 'false') {
    return false;
  }
  return def;
}

function optNullableNum(obj                        , key        )                {
  const v            = obj[key];
  if (typeof v === 'number' && isFinite(v)) {
    return v;
  }
  return null;
}

function optArray(obj                        , key        )                  {
  const v            = obj[key];
  if (Array.isArray(v)) {
    const out           = [];
    for (let i = 0; i < v.length; i++) {
      out.push(v[i]          );
    }
    return out;
  }
  return null;
}

function asRecord(v           )                                {
  return isRecord(v) ? v                           : null;
}

function stringArray(v           )           {
  if (!Array.isArray(v)) {
    return [];
  }
  const out           = [];
  for (const item of v) {
    out.push(typeof item === 'string' ? item : String(item));
  }
  return out;
}

// 有序字符串数组：保留空串（对齐 Android parseOrderedStringArray/optString 语义）
function orderedStringArray(v           )           {
  if (!Array.isArray(v)) {
    return [];
  }
  const out           = [];
  for (const item of v) {
    out.push(typeof item === 'string' ? item : String(item));
  }
  return out;
}

function nestedStringArray(v           )             {
  if (!Array.isArray(v)) {
    return [];
  }
  const out             = [];
  for (const item of v) {
    if (Array.isArray(item)) {
      const inner           = [];
      for (const x of item) {
        inner.push(typeof x === 'string' ? x : String(x));
      }
      out.push(inner);
    } else {
      const value = typeof item === 'string' ? item : String(item);
      out.push(value.trim().length === 0 ? [] : [value]);
    }
  }
  return out;
}

// ---------- 导出：backup.json 构建 ----------

function buildBackupJson(
  kind        ,
  banks            ,
  activeBankId        ,
  wrongBook                      ,
  favoriteQuestions                         ,
  studyRecords               ,
  includeWrongBook         ,
  includeFavorites         ,
  includeStudyRecords         ,
  registerAsset                                          ,
  now         = 0,
  progress                         = {},
  pendingNotes                     = []
)                         {
  const root                         = {};
  root['app'] = 'Misaka Quiz';
  root['kind'] = kind;
  root['version'] = 3;
  root['schemaVersion'] = 3;
  root['crossPlatformSchemaVersion'] = 1;
  root['exportedBy'] = 'harmony';
  root['exportedAt'] = now;
  root['activeBankId'] = activeBankId;
  if (kind === BACKUP_KIND_FULL && pendingNotes.length) { root['pendingNotes'] = pendingNotes; }
  if (kind === BACKUP_KIND_FULL && Object.keys(progress).length > 0) {
    root['practiceSequentialProgress'] = progress;
  }
  const banksJson           = [];
  for (const bank of banks) {
    banksJson.push(bankToJson(bank, registerAsset));
  }
  root['banks'] = banksJson;
  if (includeWrongBook) {
    const wrong           = [];
    for (const entry of wrongBook) {
      wrong.push(wrongEntryToJson(entry, registerAsset));
    }
    root['wrongBook'] = wrong;
  }
  if (includeFavorites) {
    const favorites           = [];
    for (const entry of favoriteQuestions) {
      favorites.push(favoriteEntryToJson(entry, registerAsset));
    }
    root['favoriteQuestions'] = favorites;
  }
  if (includeStudyRecords) {
    const records           = [];
    for (const record of studyRecords) {
      records.push(studyRecordToJson(record, registerAsset));
    }
    root['studyRecords'] = records;
  }
  return root;
}

// ---------- 时间解析（web 备份兼容 ISO 字符串/数字毫秒） ----------

function parseBackupTimeMillis(value           , fallback               )                {
  if (value === null || value === undefined) {
    return fallback;
  }
  if (typeof value === 'number' && isFinite(value)) {
    return value > 0 ? value : fallback;
  }
  const raw = String(value).trim();
  if (raw.length === 0) {
    return fallback;
  }
  const numeric = Number(raw);
  if (isFinite(numeric) && numeric > 0) {
    return numeric;
  }
  // 对齐 Android：三种模式均按 UTC 解析；JS 空格分隔形式需显式补 Z
  const normalized = raw.replace(' ', 'T');
  const withZone = /[Zz]$|[+-]\d{2}:?\d{2}$/.test(normalized) ? normalized : `${normalized}Z`;
  const parsed = Date.parse(withZone);
  return isFinite(parsed) ? parsed : fallback;
}

// ---------- 格式识别 ----------

function isWebBackupJson(root                        )          {
  if (!('banks' in root)) {
    return false;
  }
  const kind = optStr(root, 'kind');
  if (kind.startsWith('misaka_quiz_web') || kind.startsWith('shiroha_quiz_web') || ('crossPlatform' in root)) {
    return true;
  }
  if (kind.startsWith('misaka_quiz') || kind.startsWith('shiroha_quiz')) {
    return false;
  }
  const app = optStr(root, 'app');
  if (app.toLowerCase() === 'misaka quiz' || app.toLowerCase() === 'shiroha quiz' ||
    ('schemaVersion' in root) || ('exportType' in root) || ('settings' in root) ||
    ('favorites' in root) || ('records' in root)) {
    return true;
  }
  return false;
}

class JsonImportPreview {
  banks             = [];
  kind         = '';
  message         = '';
}

function looksLikeBankArray(array          )          {
  if (array.length === 0) {
    return false;
  }
  const first = asRecord(array[0]);
  return first !== null && optArray(first, 'questions') !== null;
}

function parseQuestionsFromArray(array          )             {
  const out             = [];
  for (const item of array) {
    if (isRecord(item)) {
      out.push(parseQuestion(item));
    }
  }
  return out;
}

function parseStandaloneQuestionArrayBank(array          , now        )                  {
  const questions = parseQuestionsFromArray(array);
  if (questions.length === 0) {
    return null;
  }
  const bank = new QuizBank(`bank_json_${now}`, '导入题库', DEFAULT_BANK_GROUP_NAME);
  bank.questions = questions;
  return bank;
}

function parseStandaloneBankJsonObject(root                        , now        )                  {
  const questionsArray = optArray(root, 'questions');
  if (questionsArray === null) {
    return null;
  }
  const questions = parseQuestionsFromArray(questionsArray);
  if (questions.length === 0) {
    return null;
  }
  let rawName = optStr(root, 'name');
  if (rawName.length === 0) {
    rawName = optStr(root, 'bankName');
  }
  if (rawName.length === 0) {
    rawName = optStr(root, 'title');
  }
  let rawGroupName = optStr(root, 'groupName');
  if (rawGroupName.length === 0) {
    rawGroupName = optStr(root, 'group');
  }
  if (rawGroupName.length === 0) {
    rawGroupName = optStr(root, 'category');
  }
  const id = optStr(root, 'id');
  const bank = new QuizBank(id.length > 0 ? id : `bank_json_${now}`,
    rawName.length > 0 ? rawName : '导入题库',
    rawGroupName.length > 0 ? rawGroupName : DEFAULT_BANK_GROUP_NAME);
  bank.questions = questions;
  return bank;
}

function parseStandaloneJsonPreview(rawText        , now        )                           {
  const text = rawText.trim();
  if (text.length === 0) {
    return null;
  }
  const parsed            = JSON.parse(text);
  if (text.startsWith('[')) {
    const array = optArrayFromValue(parsed);
    if (array === null) {
      return null;
    }
    if (looksLikeBankArray(array)) {
      const banks = parseBanksFromValue(array);
      if (banks.length === 0) {
        return null;
      }
      const preview = new JsonImportPreview();
      preview.banks = banks;
      preview.kind = 'multi_bank_array';
      preview.message = `检测到多题库 JSON：共 ${banks.length} 个题库，将只导入题库内容。`;
      return preview;
    }
    const bank = parseStandaloneQuestionArrayBank(array, now);
    if (bank === null) {
      return null;
    }
    const preview = new JsonImportPreview();
    preview.banks = [bank];
    preview.kind = 'question_array';
    preview.message = `检测到题目数组 JSON：共 ${bank.questions.length} 题，将导入为一个新题库。`;
    return preview;
  }
  const root = asRecord(parsed);
  if (root === null) {
    return null;
  }
  const standaloneBank = parseStandaloneBankJsonObject(root, now);
  if (standaloneBank !== null) {
    const preview = new JsonImportPreview();
    preview.banks = [standaloneBank];
    preview.kind = 'single_bank';
    preview.message = `检测到 JSON 单题库：${standaloneBank.name}，共 ${standaloneBank.questions.length} 题。`;
    return preview;
  }
  const banksArray = optArray(root, 'banks');
  if (banksArray !== null) {
    const banks = parseBanksFromValue(banksArray);
    if (banks.length === 0) {
      return null;
    }
    const webBackup = isWebBackupJson(root);
    const preview = new JsonImportPreview();
    preview.banks = banks;
    preview.kind = webBackup ? 'web_backup' : 'multi_bank_backup';
    preview.message = webBackup
      ? `检测到 Web 备份包：共 ${banks.length} 个题库；将同步可映射的错题本、收藏夹和学习记录，平台专用设置不会跨端覆盖。`
      : `检测到多题库 JSON：共 ${banks.length} 个题库，将只导入题库内容。`;
    return preview;
  }
  return null;
}

function optArrayFromValue(v           )                  {
  if (!Array.isArray(v)) {
    return null;
  }
  const out           = [];
  for (let i = 0; i < v.length; i++) {
    out.push(v[i]          );
  }
  return out;
}

function parseBanksFromValue(array          )             {
  const out             = [];
  for (const item of array) {
    if (isRecord(item)) {
      out.push(parseBank(item));
    }
  }
  return out;
}

// ---------- 题目清洗与 id 修复 ----------

const EMBEDDED_ANSWER_REGEX = /[（(]\s*([A-Ga-g]{1,7}|正确|错误|对|错|是|否|√|×|True|False)\s*[）)]/gi;

function embeddedAnswerToKeys(raw        )           {
  const value = raw.trim().toUpperCase();
  if (/^[A-G]{1,7}$/.test(value)) {
    const keys           = [];
    for (let i = 0; i < value.length; i++) {
      const ch = value.charAt(i);
      if (keys.indexOf(ch) < 0) {
        keys.push(ch);
      }
    }
    return keys.sort();
  }
  if (['正确', '对', '是', '√', 'TRUE', 'T'].indexOf(value) >= 0) {
    return ['A'];
  }
  if (['错误', '错', '否', '×', 'X', 'FALSE', 'F'].indexOf(value) >= 0) {
    return ['B'];
  }
  return [];
}

function stripEmbeddedAnswerBracket(stem        , answer          )         {
  if (stem.trim().length === 0 || answer.length === 0) {
    return stem;
  }
  const expected = answer.map((v        )         => v.trim().toUpperCase()).filter((v        )          => v.length > 0).sort();
  if (expected.length === 0) {
    return stem;
  }
  const matches                     = [];
  let probe = stem;
  let m = EMBEDDED_ANSWER_REGEX.exec(probe);
  while (m !== null) {
    matches.push(m);
    probe = probe.substring(m.index + m[0].length);
    EMBEDDED_ANSWER_REGEX.lastIndex = 0;
    m = EMBEDDED_ANSWER_REGEX.exec(probe);
  }
  let hit                          = null;
  for (let i = matches.length - 1; i >= 0; i--) {
    const keys = embeddedAnswerToKeys(matches[i][1]);
    if (keys.length === expected.length && keys.every((k        , idx        )          => k === expected[idx])) {
      hit = matches[i];
      break;
    }
  }
  if (hit === null) {
    return stem;
  }
  // 各 match 的 index 相对各自切片：先累加到 hit 所在切片的起点，再补 hit 自身偏移
  let start = 0;
  for (const probeMatch of matches) {
    if (probeMatch === hit) {
      break;
    }
    start += probeMatch.index + probeMatch[0].length;
  }
  start += hit.index;
  const end = start + hit[0].length;
  return stem.substring(0, start) + stem.substring(end)
    .replace(/\s+([?？。；;，,])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[，,；;:：]+$/, '')
    .trim();
}

/** Android sanitizeQuestion = MultiBlankSupport.sanitizeQuestion + stripEmbeddedAnswerBracket。
 *  注意：MultiBlankSupport.sanitizeQuestion 无变化时返回原引用，此处改动必须先 cloneQuestion，
 *  否则会污染修复链持有的 original 快照。 */
function sanitizeImportQuestion(question          )           {
  const blankSanitized = sanitizeMultiBlankQuestion(question);
  const cleanStem = stripEmbeddedAnswerBracket(blankSanitized.question, blankSanitized.answer);
  if (cleanStem === blankSanitized.question) {
    return blankSanitized;
  }
  const cleaned = cloneQuestion(blankSanitized);
  cleaned.question = cleanStem;
  return cleaned;
}

function sanitizeWrongEntry(entry                    )                     {
  const normalizedStatus = normalizeWrongStatus(entry.status);
  const normalizedReviewRightCount = Math.max(0, entry.reviewRightCount);
  const normalizedStreakCorrectCount = Math.max(0, entry.streakCorrectCount);
  let sanitizedStatus        ;
  if (normalizedStatus === WrongStatus.MASTERED) {
    sanitizedStatus = WrongStatus.MASTERED;
  } else if (isWrongEntryMastered(normalizedReviewRightCount, normalizedStreakCorrectCount)) {
    sanitizedStatus = WrongStatus.MASTERED;
  } else {
    sanitizedStatus = normalizedStatus;
  }
  entry.question = sanitizeImportQuestion(entry.question);
  entry.wrongCount = Math.max(0, entry.wrongCount);
  entry.rightCount = Math.max(0, entry.rightCount);
  const bothZero = normalizedReviewRightCount === 0 && normalizedStreakCorrectCount === 0;
  entry.reviewRightCount = sanitizedStatus === WrongStatus.MASTERED && bothZero ? 2 : normalizedReviewRightCount;
  entry.streakCorrectCount = sanitizedStatus === WrongStatus.MASTERED && bothZero ? 2 : normalizedStreakCorrectCount;
  entry.lastWrongAt = entry.lastWrongAt > 0 ? entry.lastWrongAt : entry.timestamp;
  entry.status = sanitizedStatus;
  entry.lastReviewedAt = entry.lastReviewedAt !== null && entry.lastReviewedAt > 0 ? entry.lastReviewedAt : null;
  entry.nextReviewAt = entry.nextReviewAt !== null && entry.nextReviewAt > 0 ? entry.nextReviewAt : null;
  entry.reviewLevel = Math.min(5, Math.max(0, entry.reviewLevel));
  return entry;
}

function sanitizeFavoriteEntry(entry                       , now        )                        {
  entry.question = sanitizeImportQuestion(entry.question);
  entry.favoritedAt = entry.favoritedAt > 0 ? entry.favoritedAt : now;
  return entry;
}

// ---------- 题目 id 修复链（空白/重复 id 的旧备份迁移） ----------

class QuestionIdRepair {
  original           = new Question('', QuestionType.SINGLE, '');
  repaired           = new Question('', QuestionType.SINGLE, '');
}

class BankQuestionIdRepair {
  bank           = new QuizBank('', '', DEFAULT_BANK_GROUP_NAME);
  repairs                     = [];
  affectedLegacyIds              = new Set        ();
  idChanged          = false;
}

function nfkcNormalized(value        )         {
  return value.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
}

function questionMigrationFingerprint(question          )         {
  const parts           = [];
  parts.push(nfkcNormalized(question.number));
  parts.push(question.type);
  parts.push(nfkcNormalized(question.question));
  const optionParts           = [];
  for (const option of question.options) {
    optionParts.push(`${nfkcNormalized(option.key)}:${nfkcNormalized(option.text)}`);
  }
  parts.push(optionParts.join('|'));
  const answerParts           = [];
  for (const a of question.answer) {
    answerParts.push(nfkcNormalized(a));
  }
  parts.push(answerParts.join('|'));
  const blankParts           = [];
  for (const group of question.blankAnswers) {
    const inner           = [];
    for (const a of group) {
      inner.push(nfkcNormalized(a));
    }
    blankParts.push(inner.join('|'));
  }
  parts.push(blankParts.join('||'));
  parts.push(nfkcNormalized(question.category));
  const sortedImages = question.images.slice().sort((a               , b               )         => a.order - b.order);
  const imageParts           = [];
  for (const image of sortedImages) {
    imageParts.push([
      String(image.order), nfkcNormalized(image.sourceName),
      image.width === null ? '' : String(image.width),
      image.height === null ? '' : String(image.height)
    ].join(':'));
  }
  parts.push(imageParts.join('|'));
  return parts.join('#');
}

function sanitizeBankWithQuestionIdRepair(bank          , randomId              )                       {
  const originalQuestions = bank.questions;
  const cleanQuestions             = [];
  for (const q of originalQuestions) {
    cleanQuestions.push(sanitizeImportQuestion(q));
  }
  const idCounts = new Map                ();
  for (const q of cleanQuestions) {
    idCounts.set(q.id, (idCounts.get(q.id) ?? 0) + 1);
  }
  const affectedLegacyIds = new Set        ();
  for (const entry of idCounts.entries()) {
    if (entry[0].length === 0 || entry[1] > 1) {
      affectedLegacyIds.add(entry[0]);
    }
  }
  const usedIds = new Set        ();
  const repairs                     = [];
  const finalQuestions             = [];
  for (let i = 0; i < cleanQuestions.length; i++) {
    const originalQuestion = originalQuestions[i];
    const cleanQuestion = cleanQuestions[i];
    let repairedId        ;
    if (cleanQuestion.id.length > 0 && !usedIds.has(cleanQuestion.id)) {
      usedIds.add(cleanQuestion.id);
      repairedId = cleanQuestion.id;
    } else {
      repairedId = generateUniqueQuestionId(usedIds, randomId);
    }
    let repairedQuestion = cleanQuestion;
    if (repairedId !== cleanQuestion.id) {
      repairedQuestion = cloneQuestion(cleanQuestion);
      repairedQuestion.id = repairedId;
    }
    finalQuestions.push(repairedQuestion);
    const repair = new QuestionIdRepair();
    repair.original = originalQuestion;
    repair.repaired = repairedQuestion;
    repairs.push(repair);
  }
  const repairedBank = new QuizBank(bank.id, bank.name.length > 0 ? bank.name : '未命名题库', normalizeBankGroupName(bank.groupName));
  repairedBank.questions = finalQuestions;
  const result = new BankQuestionIdRepair();
  result.bank = repairedBank;
  result.repairs = repairs;
  result.affectedLegacyIds = affectedLegacyIds;
  result.idChanged = affectedLegacyIds.size > 0;
  return result;
}

function generateUniqueQuestionId(usedIds             , randomId              )         {
  while (true) {
    const candidate = randomId();
    if (!usedIds.has(candidate)) {
      usedIds.add(candidate);
      return candidate;
    }
  }
}

function resolveRepairedQuestion(reference          , repair                             )                  {
  if (repair === null) {
    return null;
  }
  if (reference.id.length > 0 && !repair.affectedLegacyIds.has(reference.id)) {
    return null;
  }
  const sameLegacyId                     = [];
  for (const item of repair.repairs) {
    if (item.original.id === reference.id) {
      sameLegacyId.push(item);
    }
  }
  const candidates = sameLegacyId.length > 0 ? sameLegacyId : repair.repairs;
  const fingerprint = questionMigrationFingerprint(reference);
  const exactMatches                     = [];
  for (const item of candidates) {
    if (questionMigrationFingerprint(item.original) === fingerprint) {
      exactMatches.push(item);
    }
  }
  if (exactMatches.length > 0) {
    return exactMatches[0].repaired;
  }
  const normalizedStem = reference.question.normalize('NFKC').trim();
  if (normalizedStem.length > 0) {
    const stemMatches                     = [];
    for (const item of candidates) {
      if (item.original.type === reference.type && item.original.question.normalize('NFKC').trim() === normalizedStem) {
        stemMatches.push(item);
      }
    }
    if (stemMatches.length === 1) {
      return stemMatches[0].repaired;
    }
  }
  if (reference.number.length > 0) {
    const numberMatches                     = [];
    for (const item of candidates) {
      if (item.original.type === reference.type && item.original.number.trim() === reference.number.trim()) {
        numberMatches.push(item);
      }
    }
    if (numberMatches.length === 1) {
      return numberMatches[0].repaired;
    }
  }
  if (reference.id.length > 0) {
    for (const item of repair.repairs) {
      if (item.repaired.id === reference.id) {
        return item.repaired;
      }
    }
    if (sameLegacyId.length > 0) {
      return sameLegacyId[0].repaired;
    }
  }
  return null;
}

function resolveRepairedQuestionByLegacyId(legacyId        , repair                             )                  {
  if (repair === null || !repair.affectedLegacyIds.has(legacyId)) {
    return null;
  }
  for (const item of repair.repairs) {
    if (item.original.id === legacyId) {
      return item.repaired;
    }
  }
  return null;
}

// ---------- data URI 图片落地 + ZIP 资产重映射 ----------

const B64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function decodeBase64Bytes(text        )                    {
  const clean = text.replace(/\s+/g, '');
  let dataLen = clean.length;
  while (dataLen > 0 && clean.charAt(dataLen - 1) === '=') {
    dataLen -= 1;
  }
  if (dataLen === 0) {
    return new Uint8Array(0);
  }
  const out = new Uint8Array(Math.floor(dataLen * 3 / 4));
  let buffer = 0;
  let bits = 0;
  let outIndex = 0;
  for (let i = 0; i < dataLen; i++) {
    const v = B64_ALPHABET.indexOf(clean.charAt(i));
    if (v < 0) {
      return null;
    }
    buffer = ((buffer << 6) | v) & 0xFFFFFF;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[outIndex] = (buffer >> bits) & 0xFF;
      outIndex += 1;
    }
  }
  return outIndex === out.length ? out : out.slice(0, outIndex);
}

function imageExtensionForMimeSuffix(mimeSuffix        )         {
  const lower = mimeSuffix.toLowerCase();
  if (lower === 'jpeg' || lower === 'jpg') {
    return 'jpg';
  }
  if (lower === 'png' || lower === 'gif' || lower === 'webp' || lower === 'bmp') {
    return lower;
  }
  return 'bin';
}

function isAllowedDataImageMimeSuffix(mimeSuffix        )          {
  return ['jpeg', 'jpg', 'png', 'gif', 'webp', 'bmp'].indexOf(mimeSuffix.toLowerCase()) >= 0;
}

class ParsedDataImage {
  extension         = '';
  bytes             = new Uint8Array(0);
}

function parseDataImageUri(dataUri        )                         {
  const match = /^data:image\/([A-Za-z0-9.+-]+);base64,([A-Za-z0-9+/=\r\n\s]+)$/i.exec(dataUri.trim());
  if (match === null) {
    return null;
  }
  const mimeSuffix = match[1].toLowerCase();
  if (!isAllowedDataImageMimeSuffix(mimeSuffix)) {
    return null;
  }
  const bytes = decodeBase64Bytes(match[2].replace(/\s+/g, ''));
  if (bytes === null || bytes.length === 0) {
    return null;
  }
  const parsed = new ParsedDataImage();
  parsed.extension = imageExtensionForMimeSuffix(mimeSuffix);
  parsed.bytes = bytes;
  return parsed;
}

function sanitizeFileToken(raw        , fallback        , maxLen        )         {
  const safe = raw.replace(/[^A-Za-z0-9_.-]/g, '_').substring(0, maxLen);
  return safe.length > 0 ? safe : fallback;
}

/** 题干内嵌 `![alt](data:image/...;base64,...)` → 落地文件 + 【alt】占位（对齐 Android convertEmbeddedDataImages） */
function convertEmbeddedDataImages(question          , writeAsset                                                        , now        )           {
  const rawQuestion = question.question;
  if (rawQuestion.toLowerCase().indexOf('data:image/') < 0) {
    return question;
  }
  let maxOrder = question.images.length;
  for (const image of question.images) {
    if (image.order > maxOrder) {
      maxOrder = image.order;
    }
  }
  let nextOrder = maxOrder + 1;
  const addedImages                  = [];
  const regex = /!\[([^\]]*)\]\(data:image\/([A-Za-z0-9.+-]+);base64,([A-Za-z0-9+/=\r\n]+)\)/gi;
  let cleanedQuestion = rawQuestion.replace(regex, (_substring        , altRaw        , mimeRaw        , base64Raw        )         => {
    const alt = altRaw.length > 0 ? altRaw : `题目图片${nextOrder}`;
    const mimeSuffix = mimeRaw.toLowerCase();
    const bytes = decodeBase64Bytes(base64Raw.replace(/\s+/g, ''));
    if (bytes === null || bytes.length === 0) {
      return `【${alt}】`;
    }
    const ext = imageExtensionForMimeSuffix(mimeSuffix);
    const safeQuestionId = sanitizeFileToken(question.id.length > 0 ? question.id : 'question', 'question', 96);
    const imageId = sanitizeFileToken(`web_${safeQuestionId}_${nextOrder}_${now}`, 'web_image', 96);
    const fileName = `${imageId}.${ext}`;
    const savedPath = writeAsset(fileName, bytes);
    if (savedPath === null) {
      return `【${alt}】`;
    }
    addedImages.push(new QuestionImage(imageId, savedPath, `${alt}.${ext}`, nextOrder, null, null, bytes.length));
    nextOrder += 1;
    return `\n【${alt}】\n`;
  });
  cleanedQuestion = cleanedQuestion.replace(/\n{3,}/g, '\n\n').trim();
  if (addedImages.length === 0) {
    return question;
  }
  const converted = cloneQuestion(question);
  converted.question = cleanedQuestion;
  converted.images = converted.images.concat(addedImages);
  return converted;
}

/** images[] 中 localPath 为 data URI 的项 → 落地文件并回写绝对路径（对齐 Android convertDataUriQuestionImages） */
function convertDataUriQuestionImages(question          , writeAsset                                                        )           {
  if (question.images.length === 0) {
    return question;
  }
  let changed = false;
  const convertedImages                  = [];
  for (let index = 0; index < question.images.length; index++) {
    const image = question.images[index];
    const dataUri = image.localPath.trim();
    if (dataUri.toLowerCase().indexOf('data:image/') !== 0) {
      convertedImages.push(image);
      continue;
    }
    const parsed = parseDataImageUri(dataUri);
    if (parsed === null) {
      convertedImages.push(image);
      continue;
    }
    const safeImageId = sanitizeFileToken(image.id.length > 0 ? image.id : `json_image_${index + 1}`, `json_image_${index + 1}`, 96);
    const savedPath = writeAsset(`${safeImageId}.${parsed.extension}`, parsed.bytes);
    if (savedPath === null) {
      convertedImages.push(image);
      continue;
    }
    changed = true;
    const converted = new QuestionImage(image.id, savedPath,
      image.sourceName.length > 0 ? image.sourceName : `题目图片${index + 1}.${parsed.extension}`,
      image.order > 0 ? image.order : index + 1,
      image.width, image.height, parsed.bytes.length);
    convertedImages.push(converted);
  }
  if (!changed) {
    return question;
  }
  const converted = cloneQuestion(question);
  converted.images = convertedImages;
  return converted;
}

/** ZIP 资产按 backup.json 内的相对路径落地，localPath 回写绝对路径（对齐 Android remapQuestionAssets） */
function remapQuestionAssets(question          , zipAssets                         , writeAsset                                                        )           {
  if (question.images.length === 0 || zipAssets.size === 0) {
    return question;
  }
  const converted = cloneQuestion(question);
  const images                  = [];
  let changed = false;
  for (const image of converted.images) {
    const backupPath = image.localPath.replace(/\\/g, '/').replace(/^\//, '');
    const imageBytes = zipAssets.get(backupPath);
    if (imageBytes === undefined) {
      images.push(image);
      continue;
    }
    const baseName = backupPath.split('/').pop() ?? backupPath;
    const savedPath = writeAsset(baseName, imageBytes);
    if (savedPath === null) {
      images.push(image);
      continue;
    }
    changed = true;
    images.push(new QuestionImage(image.id, savedPath, image.sourceName, image.order, image.width, image.height, imageBytes.length));
  }
  if (!changed) {
    return question;
  }
  converted.images = images;
  return converted;
}

function normalizeImportedQuestionAssets(
  question          ,
  zipAssets                         ,
  writeAsset                                                        ,
  now        
)           {
  const convertedQuestionText = convertEmbeddedDataImages(question, writeAsset, now);
  const convertedStructuredImages = convertDataUriQuestionImages(convertedQuestionText, writeAsset);
  return remapQuestionAssets(convertedStructuredImages, zipAssets, writeAsset);
}

// ---------- 命名去重 ----------

function uniqueImportedBankName(rawName        , groupName        , existingBanks            , reservedNames             )         {
  const cleanGroupName = normalizeBankGroupName(groupName);
  const baseName = rawName.length > 0 ? rawName : '导入题库';
  const existingNames = new Set        (reservedNames);
  for (const bank of existingBanks) {
    if (normalizeBankGroupName(bank.groupName) === cleanGroupName) {
      existingNames.add(bank.name);
    }
  }
  if (!existingNames.has(baseName)) {
    return baseName;
  }
  let index = 2;
  let candidate = `${baseName} 导入${index}`;
  while (existingNames.has(candidate)) {
    index += 1;
    candidate = `${baseName} 导入${index}`;
  }
  return candidate;
}

// ---------- 导入主体（对齐 Android importBackupJsonInternal） ----------

class BackupImportOutcome {
  ok          = false;
  message         = '';
  banks             = [];
  idMap                      = new Map                ();
  wrongBook                       = [];
  favorites                          = [];
  pendingNotes                     = [];
  records                = [];
  activeBankId         = '';
  progress                         = {};
}

function importBackupText(
  rawText        ,
  existingBanks            ,
  zipAssets                         ,
  writeAsset                                                        ,
  randomId              ,
  now        
)                      {
  const outcome = new BackupImportOutcome();
  const text = rawText.trim();
  if (text.length === 0) {
    outcome.message = '导入失败：文件内容为空。';
    return outcome;
  }
  let root                        ;
  try {
    const parsed            = JSON.parse(text);
    if (text.startsWith('[')) {
      const array = optArrayFromValue(parsed);
      if (array === null) {
        outcome.message = '导入失败：不是有效的 JSON / ZIP 备份文件。';
        return outcome;
      }
      if (looksLikeBankArray(array)) {
        root = { 'banks': array };
      } else {
        root = { 'name': '导入题库', 'groupName': DEFAULT_BANK_GROUP_NAME, 'questions': array };
      }
    } else {
      const object = asRecord(parsed);
      if (object === null) {
        outcome.message = '导入失败：不是有效的 JSON / ZIP 备份文件。';
        return outcome;
      }
      root = object;
    }
  } catch (_err) {
    outcome.message = '导入失败：不是有效的 JSON / ZIP 备份文件。';
    return outcome;
  }

  let preview                           = null;
  try {
    preview = parseStandaloneJsonPreview(text, now);
  } catch (_err) {
    outcome.message = '导入失败：题库数据无法解析。';
    return outcome;
  }
  if (preview === null) {
    outcome.message = '导入失败：备份中没有可用题库。';
    return outcome;
  }
  const importedRepairs                         = [];
  for (const bank of preview.banks) {
    const normalizedQuestions             = [];
    for (const q of bank.questions) {
      normalizedQuestions.push(normalizeImportedQuestionAssets(q, zipAssets, writeAsset, now));
    }
    const normalized = new QuizBank(bank.id, bank.name, bank.groupName);
    normalized.questions = normalizedQuestions;
    importedRepairs.push(sanitizeBankWithQuestionIdRepair(normalized, randomId));
  }
  const importedBanks             = [];
  for (const repair of importedRepairs) {
    importedBanks.push(repair.bank);
  }
  if (importedBanks.length === 0) {
    outcome.message = '导入失败：备份中没有可用题库。';
    return outcome;
  }

  const isWebBackup = isWebBackupJson(root);
  const crossPlatformRoot = asRecord(root['crossPlatform']);
  const canonicalStateRoot = crossPlatformRoot !== null ? crossPlatformRoot : root;

  const idMap = new Map                ();
  const importedNamesByGroup = new Map                     ();
  const addedBanks             = [];
  for (let index = 0; index < importedBanks.length; index++) {
    const bank = importedBanks[index];
    const newId = `bank_${now}_${index}`;
    idMap.set(bank.id, newId);
    const cleanGroupName = normalizeBankGroupName(bank.groupName);
    let reservedNames = importedNamesByGroup.get(cleanGroupName);
    if (reservedNames === undefined) {
      reservedNames = new Set        ();
      importedNamesByGroup.set(cleanGroupName, reservedNames);
    }
    const cleanName = uniqueImportedBankName(bank.name, cleanGroupName, existingBanks, reservedNames);
    reservedNames.add(cleanName);
    const added = new QuizBank(newId, cleanName, cleanGroupName);
    added.questions = bank.questions;
    addedBanks.push(added);
  }

  // 合并导入时保留本机同名组的进度。单库进度必须跟随重新分配的题库 ID。
  const progress = asRecord(root['practiceSequentialProgress']);
  if (root['kind'] === BACKUP_KIND_FULL && progress !== null) {
    const totals = new Map                ();
    for (const bank of addedBanks) {
      totals.set(bank.groupName, (totals.get(bank.groupName) ?? 0) + bank.questions.length);
    }
    for (let i = 0; i < addedBanks.length; i++) {
      const bank = addedBanks[i];
      const value = progress['BANK:' + importedBanks[i].id];
      if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value < bank.questions.length) {
        outcome.progress['BANK:' + bank.id] = value;
      }
    }
    for (const name of Array.from(totals.keys())) {
      const value = progress['GROUP:' + name];
      if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value < (totals.get(name) ?? 0) &&
        !existingBanks.some((b          )          => b.groupName === name)) {
        outcome.progress['GROUP:' + name] = value;
      }
    }
  }
  const importedActiveBankId = optStr(root, 'activeBankId');
  const mappedActiveBankId = idMap.get(importedActiveBankId);
  let finalActiveBankId = '';
  if (mappedActiveBankId !== undefined) {
    finalActiveBankId = mappedActiveBankId;
  }

  const repairByOriginalBankId = new Map                              ();
  for (const repair of importedRepairs) {
    repairByOriginalBankId.set(repair.bank.id, repair);
  }
  const importedBankById = new Map                  ();
  for (const bank of addedBanks) {
    importedBankById.set(bank.id, bank);
  }

  if (root['kind'] === BACKUP_KIND_FULL) {
    const notes                     = [];
    for (const raw of optArray(root, 'pendingNotes') ?? []) {
      const entry = parsePendingNote(raw);
      if (!entry) { continue; }
      const mapped = idMap.get(entry.bankId);
      if (!mapped) { continue; }
      const repaired = resolveRepairedQuestionByLegacyId(entry.questionId, repairByOriginalBankId.get(entry.bankId) ?? null);
      notes.push(new PendingNoteEntry(mapped, repaired?.id ?? entry.questionId, entry.addedAt));
    }
    outcome.pendingNotes = readPendingNotes(notes, addedBanks);
  }

  // 旧 Web 备份（无 crossPlatform）：按旧对象结构映射状态
  let importedStateCount = 0;
  if (isWebBackup && crossPlatformRoot === null) {
    const webWrongBookObj = asRecord(root['wrongBook']);
    if (webWrongBookObj !== null) {
      for (const originalBankId of Object.keys(webWrongBookObj)) {
        const mappedBankId = idMap.get(originalBankId);
        if (mappedBankId === undefined) {
          continue;
        }
        const mappedBank = importedBankById.get(mappedBankId);
        if (mappedBank === undefined) {
          continue;
        }
        const entries = optArray(webWrongBookObj, originalBankId);
        if (entries === null) {
          continue;
        }
        for (const rawEntry of entries) {
          const entry = asRecord(rawEntry);
          if (entry === null) {
            continue;
          }
          const qid = optStr(entry, 'id');
          const repair = repairByOriginalBankId.get(originalBankId) ?? null;
          let question                  = null;
          const repairedQuestion = resolveRepairedQuestionByLegacyId(qid, repair);
          if (repairedQuestion !== null && mappedBank !== undefined) {
            const found = mappedBank.questions.find((q          )          => q.id === repairedQuestion.id);
            question = found !== undefined ? found : null;
          }
          if (question === null) {
            const found = mappedBank.questions.find((q          )          => q.id === qid);
            question = found !== undefined ? found : null;
          }
          if (question === null) {
            continue;
          }
          const imported = new WrongQuestionEntry(mappedBankId, mappedBank.name, question, [], 'web-backup',
            parseBackupTimeMillis(entry['lastWrongAt'], now) ?? now);
          imported.wrongCount = optNum(entry, 'wrongCount', 1);
          imported.rightCount = optNum(entry, 'rightCount', 0);
          imported.reviewRightCount = optNum(entry, 'reviewRightCount', 0);
          imported.streakCorrectCount = optNum(entry, 'streakCorrectCount', 0);
          const lastWrongAt = parseBackupTimeMillis(entry['lastWrongAt'], now);
          imported.lastWrongAt = lastWrongAt !== null ? lastWrongAt : now;
          imported.lastCorrectAt = parseBackupTimeMillis(entry['lastCorrectAt'], null);
          imported.status = optStr(entry, 'status', '未掌握');
          imported.lastReviewedAt = parseBackupTimeMillis(entry['lastReviewedAt'], null);
          imported.nextReviewAt = parseBackupTimeMillis(entry['nextReviewAt'], null);
          imported.reviewLevel = optNum(entry, 'reviewLevel', 0);
          outcome.wrongBook.push(sanitizeWrongEntry(imported));
        }
      }
      importedStateCount += outcome.wrongBook.length;
    }
    const webFavoritesObj = asRecord(root['favorites']);
    if (webFavoritesObj !== null) {
      const importedFavorites                          = [];
      for (const originalBankId of Object.keys(webFavoritesObj)) {
        const mappedBankId = idMap.get(originalBankId);
        if (mappedBankId === undefined) {
          continue;
        }
        const mappedBank = importedBankById.get(mappedBankId);
        if (mappedBank === undefined) {
          continue;
        }
        const qids = optArray(webFavoritesObj, originalBankId);
        if (qids === null) {
          continue;
        }
        for (const rawQid of qids) {
          const qid = typeof rawQid === 'string' ? rawQid : String(rawQid);
          const repair = repairByOriginalBankId.get(originalBankId) ?? null;
          let question                  = null;
          const repairedQuestion = resolveRepairedQuestionByLegacyId(qid, repair);
          if (repairedQuestion !== null && mappedBank !== undefined) {
            const found = mappedBank.questions.find((q          )          => q.id === repairedQuestion.id);
            question = found !== undefined ? found : null;
          }
          if (question === null) {
            const found = mappedBank.questions.find((q          )          => q.id === qid);
            question = found !== undefined ? found : null;
          }
          if (question === null) {
            continue;
          }
          importedFavorites.push(sanitizeFavoriteEntry(new FavoriteQuestionEntry(mappedBankId, mappedBank.name, question, now), now));
        }
      }
      outcome.favorites = importedFavorites;
      importedStateCount += importedFavorites.length;
    }
    const webRecords = optArray(root, 'records');
    if (webRecords !== null) {
      const importedRecords                = [];
      for (let k = 0; k < webRecords.length; k++) {
        const rec = asRecord(webRecords[k]);
        if (rec === null) {
          continue;
        }
        const originalBankId = optStr(rec, 'bankId');
        const mappedBankId = idMap.get(originalBankId) ?? originalBankId;
        const mappedBank = importedBankById.get(mappedBankId);
        const details = optArray(rec, 'details');
        const questionResults                        = [];
        if (details !== null) {
          for (let d = 0; d < details.length; d++) {
            const detail = asRecord(details[d]);
            if (detail === null) {
              continue;
            }
            const nestedQuestion = asRecord(detail['question']);
            const questionId = optStr(detail, 'questionId');
            const repair = repairByOriginalBankId.get(originalBankId) ?? null;
            let resolvedQuestion                  = null;
            if (nestedQuestion !== null) {
              const reference = parseQuestion(nestedQuestion);
              const repaired = resolveRepairedQuestion(reference, repair);
              if (repaired !== null && mappedBank !== undefined) {
                const found = mappedBank.questions.find((q          )          => q.id === repaired.id);
                resolvedQuestion = found !== undefined ? found : reference;
              } else {
                resolvedQuestion = reference;
              }
            }
            if (resolvedQuestion === null) {
              const repaired = resolveRepairedQuestionByLegacyId(questionId, repair);
              if (repaired !== null && mappedBank !== undefined) {
                const found = mappedBank.questions.find((q          )          => q.id === repaired.id);
                resolvedQuestion = found !== undefined ? found : null;
              }
            }
            if (resolvedQuestion === null && mappedBank !== undefined) {
              const found = mappedBank.questions.find((q          )          => q.id === questionId);
              resolvedQuestion = found !== undefined ? found : null;
            }
            if (resolvedQuestion === null) {
              const fallback = new Question(questionId.length > 0 ? questionId : `record_question_${k}_${d}`,
                parseQuestionTypeOrSingle(optStr(detail, 'type')), optStr(detail, 'question'));
              fallback.answer = stringArray(detail['answer']);
              fallback.blankAnswers = nestedStringArray(detail['blankAnswers']);
              fallback.category = optStr(detail, 'category');
              resolvedQuestion = fallback;
            }
            const chosen = orderedStringArray(detail['chosen']);
            const referenceAnswer = stringArray(detail['answer']);
            const result = new StudyQuestionResult(resolvedQuestion, chosen, optBool(detail, 'correct', false), '');
            const directUserBlank = orderedStringArray(detail['userBlankAnswers']);
            result.userBlankAnswers = directUserBlank.length > 0 ? directUserBlank :
              (hasStructuredAnswers(resolvedQuestion) ? chosen.slice() : []);
            result.answerText = hasStructuredAnswers(resolvedQuestion)
              ? expectedAnswerText(resolvedQuestion.blankAnswers)
              : referenceAnswer.join(' / ');
            const earnedScore = optNullableNum(detail, 'score');
            const maxScore = optNullableNum(detail, 'fullScore');
            result.earnedScore = earnedScore;
            result.maxScore = maxScore;
            result.autoScored = true;
            const originalSourceBankId = optStr(detail, 'sourceBankId');
            const mappedSourceBankId = idMap.get(originalSourceBankId) ?? (originalSourceBankId.length > 0 ? originalSourceBankId : mappedBankId);
            result.sourceBankId = mappedSourceBankId;
            const mappedSourceBank = importedBankById.get(mappedSourceBankId);
            result.sourceBankName = mappedSourceBank !== undefined ? mappedSourceBank.name
              : (optStr(detail, 'sourceBankName').length > 0 ? optStr(detail, 'sourceBankName')
                : (mappedBank !== undefined ? mappedBank.name : ''));
            questionResults.push(result);
          }
        }
        const recordId = optStr(rec, 'id');
        let correctCount = 0;
        for (const res of questionResults) {
          if (res.correct) {
            correctCount += 1;
          }
        }
        const importedRecord = new StudyRecord(recordId.length > 0 ? recordId : `rec_${now}_${k}`,
          optStr(rec, 'bankName').length > 0 ? optStr(rec, 'bankName') : (mappedBank !== undefined ? mappedBank.name : ''),
          'web', optStr(rec, 'mode', '练习'),
          optNum(rec, 'total', questionResults.length), optNum(rec, 'correct', correctCount),
          parseBackupTimeMillis(rec['timestamp'], null) ?? parseBackupTimeMillis(rec['date'], null) ?? now);
        const mappedRecordBankId = mappedBankId.length > 0 ? mappedBankId : null;
        importedRecord.bankId = mappedRecordBankId;
        const duration = optNum(rec, 'duration', 0);
        importedRecord.durationSeconds = duration > 0 ? duration : null;
        importedRecord.autoSubmitted = optBool(rec, 'autoSubmitted', false);
        importedRecord.startedAt = parseBackupTimeMillis(rec['startedAt'], null);
        importedRecord.earnedScore = optNullableNum(rec, 'score');
        importedRecord.totalScore = optNullableNum(rec, 'totalScore');
        importedRecord.questionResults = questionResults;
        const scopeType = optStr(rec, 'scopeType');
        importedRecord.scopeType = scopeType.length > 0 ? scopeType : null;
        const scopeName = optStr(rec, 'scopeName');
        importedRecord.scopeName = scopeName.length > 0 ? scopeName : null;
        importedRecords.push(importedRecord);
      }
      outcome.records = importedRecords;
      importedStateCount += importedRecords.length;
    }
    outcome.banks = addedBanks;
    outcome.idMap = idMap;
    outcome.activeBankId = finalActiveBankId;
    outcome.ok = true;
    outcome.message = importedStateCount > 0
      ? `已导入 ${addedBanks.length} 个题库；已同步错题本、收藏夹和记录。`
      : `已导入 ${addedBanks.length} 个题库。`;
    return outcome;
  }

  // 原生备份 / web crossPlatform：wrongBook、favoriteQuestions、studyRecords 均为原生条目数组
  const importedWrongBook = parseNativeArray(canonicalStateRoot, 'wrongBook', parseWrongEntry);
  for (const entry of importedWrongBook) {
    const mappedBankId = idMap.get(entry.bankId);
    if (mappedBankId === undefined || repairJudgeWrongEntry(entry)) {
      continue;
    }
    const mappedBank = importedBankById.get(mappedBankId);
    const mappedBankName = mappedBank !== undefined ? mappedBank.name : entry.bankName;
    const repair = repairByOriginalBankId.get(entry.bankId) ?? null;
    let mappedQuestion                  = null;
    const repaired = resolveRepairedQuestion(entry.question, repair);
    if (repaired !== null && mappedBank !== undefined) {
      const found = mappedBank.questions.find((q          )          => q.id === repaired.id);
      mappedQuestion = found !== undefined ? found : null;
    }
    if (mappedQuestion === null && mappedBank !== undefined) {
      const found = mappedBank.questions.find((q          )          => q.id === entry.question.id);
      mappedQuestion = found !== undefined ? found : null;
    }
    if (mappedQuestion === null) {
      mappedQuestion = normalizeImportedQuestionAssets(entry.question, zipAssets, writeAsset, now);
    } else if (entry.question.type === QuestionType.JUDGE) {
      const questionId = mappedQuestion.id;
      mappedQuestion = normalizeImportedQuestionAssets(entry.question, zipAssets, writeAsset, now);
      mappedQuestion.id = questionId;
    }
    const mapped = new WrongQuestionEntry(mappedBankId, mappedBankName, mappedQuestion, entry.lastAnswer, entry.source, entry.timestamp);
    mapped.wrongCount = entry.wrongCount;
    mapped.rightCount = entry.rightCount;
    mapped.reviewRightCount = entry.reviewRightCount;
    mapped.streakCorrectCount = entry.streakCorrectCount;
    mapped.lastWrongAt = entry.lastWrongAt;
    mapped.lastWrongJudgeRepaired = entry.lastWrongJudgeRepaired;
    mapped.lastCorrectAt = entry.lastCorrectAt;
    mapped.status = entry.status;
    mapped.lastReviewedAt = entry.lastReviewedAt;
    mapped.nextReviewAt = entry.nextReviewAt;
    mapped.reviewLevel = entry.reviewLevel;
    outcome.wrongBook.push(sanitizeWrongEntry(mapped));
  }

  const importedFavorites = parseNativeArray(canonicalStateRoot, 'favoriteQuestions', parseFavoriteEntry);
  for (const entry of importedFavorites) {
    const mappedBankId = idMap.get(entry.bankId);
    if (mappedBankId === undefined) {
      continue;
    }
    const mappedBank = importedBankById.get(mappedBankId);
    const mappedBankName = mappedBank !== undefined ? mappedBank.name : entry.bankName;
    const repair = repairByOriginalBankId.get(entry.bankId) ?? null;
    let mappedQuestion                  = null;
    const repaired = resolveRepairedQuestion(entry.question, repair);
    if (repaired !== null && mappedBank !== undefined) {
      const found = mappedBank.questions.find((q          )          => q.id === repaired.id);
      mappedQuestion = found !== undefined ? found : null;
    }
    if (mappedQuestion === null && mappedBank !== undefined) {
      const found = mappedBank.questions.find((q          )          => q.id === entry.question.id);
      mappedQuestion = found !== undefined ? found : null;
    }
    if (mappedQuestion === null) {
      mappedQuestion = normalizeImportedQuestionAssets(entry.question, zipAssets, writeAsset, now);
    }
    outcome.favorites.push(sanitizeFavoriteEntry(
      new FavoriteQuestionEntry(mappedBankId, mappedBankName, mappedQuestion, entry.favoritedAt), now));
  }

  const importedRecords = parseNativeArray(canonicalStateRoot, 'studyRecords', parseStudyRecord);
  for (const record of importedRecords) {
    repairJudgeRecord(record);
    const mappedBankId = record.bankId !== null ? (idMap.get(record.bankId) ?? record.bankId) : null;
    const mappedBank = mappedBankId !== null ? importedBankById.get(mappedBankId) : undefined;
    const mappedBankName = mappedBank !== undefined ? mappedBank.name : record.bankName;
    const mappedRecord = new StudyRecord(record.id, mappedBankName, record.source, record.title,
      record.total, record.correct, record.timestamp);
    mappedRecord.bankId = mappedBankId;
    mappedRecord.durationSeconds = record.durationSeconds;
    mappedRecord.autoSubmitted = record.autoSubmitted;
    mappedRecord.startedAt = record.startedAt;
    mappedRecord.earnedScore = record.earnedScore;
    mappedRecord.totalScore = record.totalScore;
    mappedRecord.scopeType = record.scopeType;
    mappedRecord.scopeName = record.scopeName;
    const mappedResults                        = [];
    for (const result of record.questionResults) {
      const mappedSourceBankId = result.sourceBankId !== null
        ? (idMap.get(result.sourceBankId) ?? result.sourceBankId) : mappedBankId;
      const mappedSourceBank = mappedSourceBankId !== null ? importedBankById.get(mappedSourceBankId) : undefined;
      const originalSourceBankId = result.sourceBankId !== null ? result.sourceBankId : record.bankId;
      const repair = originalSourceBankId !== null ? (repairByOriginalBankId.get(originalSourceBankId) ?? null) : null;
      let mappedQuestion                  = null;
      const repaired = resolveRepairedQuestion(result.question, repair);
      if (repaired !== null && mappedSourceBank !== undefined) {
        const found = mappedSourceBank.questions.find((q          )          => q.id === repaired.id);
        mappedQuestion = found !== undefined ? found : null;
      }
      if (mappedQuestion === null && mappedSourceBank !== undefined) {
        const found = mappedSourceBank.questions.find((q          )          => q.id === result.question.id);
        mappedQuestion = found !== undefined ? found : null;
      }
      if (mappedQuestion === null) {
        mappedQuestion = normalizeImportedQuestionAssets(result.question, zipAssets, writeAsset, now);
      } else if (result.question.type === QuestionType.JUDGE) {
        const questionId = mappedQuestion.id;
        mappedQuestion = normalizeImportedQuestionAssets(result.question, zipAssets, writeAsset, now);
        mappedQuestion.id = questionId;
      }
      const mappedResult = new StudyQuestionResult(mappedQuestion, result.userAnswer, result.correct, result.answerText);
      mappedResult.userBlankAnswers = result.userBlankAnswers;
      mappedResult.earnedScore = result.earnedScore;
      mappedResult.maxScore = result.maxScore;
      mappedResult.autoScored = result.autoScored;
      mappedResult.sourceBankId = mappedSourceBank !== undefined ? mappedSourceBank.id : mappedSourceBankId;
      mappedResult.sourceBankName = mappedSourceBank !== undefined ? mappedSourceBank.name : result.sourceBankName;
      mappedResults.push(mappedResult);
    }
    mappedRecord.questionResults = mappedResults;
    outcome.records.push(mappedRecord);
  }

  outcome.banks = addedBanks;
  outcome.idMap = idMap;
  outcome.activeBankId = finalActiveBankId;
  outcome.ok = true;
  outcome.message = `已导入 ${addedBanks.length} 个题库` +
    (outcome.wrongBook.length > 0 || outcome.favorites.length > 0 || outcome.pendingNotes.length > 0 || outcome.records.length > 0
      ? `，同时恢复 ${outcome.wrongBook.length} 条错题、${outcome.favorites.length} 条收藏、${outcome.pendingNotes.length} 条待做笔记、${outcome.records.length} 条记录。`
      : '。');
  return outcome;
}

function parseQuestionTypeOrSingle(rawType        )         {
  const known           = [QuestionType.SINGLE, QuestionType.MULTIPLE, QuestionType.JUDGE, QuestionType.BLANK, QuestionType.SHORT];
  const upper = rawType.trim().toUpperCase();
  return known.indexOf(upper) >= 0 ? upper : QuestionType.SINGLE;
}

function parseNativeArray   (root                        , key        , parseItem                           )      {
  const array = optArray(root, key);
  const out      = [];
  if (array === null) {
    return out;
  }
  for (const raw of array) {
    try {
      const item = parseItem(raw);
      if (item !== null) {
        out.push(item);
      }
    } catch (_err) {
      // 对齐 Android runCatching.getOrDefault：单条损坏不中断整包
    }
  }
  return out;
}

exports.buildBackupJson = buildBackupJson;
exports.parseBackupTimeMillis = parseBackupTimeMillis;
exports.isWebBackupJson = isWebBackupJson;
exports.parseStandaloneJsonPreview = parseStandaloneJsonPreview;
exports.sanitizeImportQuestion = sanitizeImportQuestion;
exports.sanitizeWrongEntry = sanitizeWrongEntry;
exports.sanitizeFavoriteEntry = sanitizeFavoriteEntry;
exports.questionMigrationFingerprint = questionMigrationFingerprint;
exports.sanitizeBankWithQuestionIdRepair = sanitizeBankWithQuestionIdRepair;
exports.resolveRepairedQuestion = resolveRepairedQuestion;
exports.resolveRepairedQuestionByLegacyId = resolveRepairedQuestionByLegacyId;
exports.decodeBase64Bytes = decodeBase64Bytes;
exports.uniqueImportedBankName = uniqueImportedBankName;
exports.importBackupText = importBackupText;
exports.JsonImportPreview = JsonImportPreview;
exports.QuestionIdRepair = QuestionIdRepair;
exports.BankQuestionIdRepair = BankQuestionIdRepair;
exports.BackupImportOutcome = BackupImportOutcome;
exports.BACKUP_KIND_FULL = BACKUP_KIND_FULL;
exports.BACKUP_KIND_SELECTED = BACKUP_KIND_SELECTED;
  };
  __factories["state/BankGroups"] = function(__req, exports) {
const { QuizBank, DEFAULT_BANK_GROUP_NAME, normalizeBankGroupName, uniqueBankNameAmong } = __req("../domain/Models");

class BankGroup {
  name        ;
  banks             = [];
  total         = 0;
  constructor(name        ) { this.name = name; }
}

/** 分组只取自题库。传入收藏或错题计数时，保留零题的组，方便切换。 */
function bankGroups(banks            , counts                             = null)              {
  const byName = new Map                   ();
  const groups              = [];
  for (const bank of banks) {
    const name = normalizeBankGroupName(bank.groupName);
    let group = byName.get(name);
    if (group === undefined) {
      group = new BankGroup(name);
      byName.set(name, group);
      groups.push(group);
    }
    group.banks.push(bank);
    group.total += counts === null ? bank.questions.length : (counts.get(bank.id) ?? 0);
  }
  return groups.sort((a           , b           )         => {
    if (a.name === b.name) { return 0; }
    if (a.name === DEFAULT_BANK_GROUP_NAME) { return 1; }
    if (b.name === DEFAULT_BANK_GROUP_NAME) { return -1; }
    return a.name < b.name ? -1 : 1;
  });
}

function groupNameError(banks            , raw        )         {
  const name = raw.trim();
  if (name.length === 0) { return '请输入分组名称'; }
  if (name === DEFAULT_BANK_GROUP_NAME || banks.some((b          )          => b.groupName === name)) {
    return '分组名称已存在';
  }
  return '';
}

/** 不复制题目。目标组已有名称优先，按原题库顺序为移入项去重。 */
function movedBanks(banks            , ids          , target        )             {
  const selected = new Set        (ids);
  const next = banks.slice();
  for (let i = 0; i < next.length; i++) {
    const bank = next[i];
    if (!selected.has(bank.id) || bank.groupName === target) { continue; }
    const name = uniqueBankNameAmong(next, bank.name, target, bank.id, '未命名题库');
    const moved = new QuizBank(bank.id, name, target);
    moved.questions = bank.questions;
    next[i] = moved;
  }
  return next;
}

function updatedGroupProgress(progress                        , groups             ,
  renamed        , target        )                         {
  const next                         = {};
  for (const key of Object.keys(progress)) {
    if (!key.startsWith('GROUP:')) { next[key] = progress[key]; }
  }
  for (const group of groups) {
    const from = renamed.length > 0 && group.name === target ? renamed : group.name;
    const value = progress['GROUP:' + from];
    if (value !== undefined && group.total > 0) {
      next['GROUP:' + group.name] = Math.min(value, group.total - 1);
    }
  }
  return next;
}

exports.bankGroups = bankGroups;
exports.groupNameError = groupNameError;
exports.movedBanks = movedBanks;
exports.updatedGroupProgress = updatedGroupProgress;
exports.BankGroup = BankGroup;
  };
  __factories["state/CloudCodec"] = function(__req, exports) {
const { jsonRecord, jsonArray, newPracticeId, copyJson } = __req("./PracticeData");
const { MAX_SAVED_PRACTICES, snapshotLastActiveAt, snapshotSessionId, selectAccountPractices, shallowCopyRecord } = __req("./PracticeRetention");
const { parseWrongEntry, wrongEntryToJson, QuizBank } = __req("../domain/Models");
const { noteKey, parsePendingNote } = __req("./PendingNotes");
const { applyWrongRight } = __req("./WrongBookOps");

class CloudAuthError extends Error {
  constructor() { super('登录已失效，请重新登录'); }
}

                                         
                                    
class Change {
  Key        ;
  Value            ;
  constructor(key        , value            ) { this.Key = key; this.Value = value; }
}
class Batch {
  ID         = newPracticeId();
  Base         = 0;
  Changes           = [];
}
class Page {
  Head         = 0;
  Next         = 0;
  Changes           = [];
}
class Pending {
  key        ;
  wrong        ;
  right        ;
  imported          = false;
  answerReplaced          = false;
  constructor(key        , old      ) {
    this.key = key;
    this.wrong = Number(old?.['wrongCount'] ?? 0);
    this.right = Number(old?.['rightCount'] ?? 0);
  }
}
class Journal {
  url         = '';
  userId         = '';
  username         = '';
  device         = '';
  cursor         = 0;
  last         = 0;
  pending            = [];
  sending            = [];
  flight               = null;
  conflicts           = [];
  remote           = [];
  parked           = [];
  // 仅本机保存的自动清理状态，不向服务器新增记录类型。
  evictCandidates        = [];
  demotePending           = [];
  flightIsCleanup          = false;
  cleanupRevisions                         = {};
}

class CleanupPlan {
  batch       ;
  revisions                        ;
  constructor(batch       , revisions                        ) {
    this.batch = batch;
    this.revisions = revisions;
  }
}

class CleanupAckResult {
  state     ;
  docs      ;
  uiChanged         ;
  constructor(state     , docs      , uiChanged         ) {
    this.state = state;
    this.docs = docs;
    this.uiChanged = uiChanged;
  }
}

const parts           = ['banks', 'wrongBook', 'favoriteQuestions', 'slashedQuestions', 'studyRecords', 'pendingNotes'];
const prefixes           = ['bank:', 'wrong:', 'fav:', 'slash:', 'record:', 'note:'];

function rowKey(i        , item     )         {
  if (parts[i] === 'pendingNotes') {
    const note = parsePendingNote(item);
    if (!note) { throw new Error('待做笔记格式错误'); }
    return 'note:' + noteKey(note);
  }
  if (i === 0 || i === 4) { return prefixes[i] + encodeURIComponent(String(item['id'])); }
  const question = i === 3 ? item['questionKey'] : jsonRecord(item['question'])['id'];
  return prefixes[i] + encodeURIComponent(String(item['bankId'])) + ':' + encodeURIComponent(String(question));
}

// 练习固定题序只发一次。结果按题分开，作答不会反复上传整张试卷。
function splitPractice(docs      , raw     , defaultIsCurrent          = false)       {
  const id = encodeURIComponent(String(raw['sessionId']));
  const sheet      = { 'questions': raw['questions'], 'keys': raw['keys'], 'banks': raw['banks'] };
  const header      = {};
  for (const field of Object.keys(raw)) {
    if (field !== 'keys' && field !== 'banks' && field !== 'questions' && field !== 'results') { header[field] = raw[field]; }
  }
  if (header['isCurrent'] === undefined) { header['isCurrent'] = defaultIsCurrent; }
  if (header['lastActiveAt'] === undefined) { header['lastActiveAt'] = snapshotLastActiveAt(raw); }
  const keys = jsonArray(raw['resultKeys']);
  const results = jsonRecord(raw['results']);
  const summary      = {};
  for (const field of Object.keys(results)) {
    if (field !== 'questionResults') { summary[field] = results[field]; }
  }
  header['results'] = summary;
  const answers = jsonArray(results['questionResults']);
  for (let i = 0; i < keys.length; i++) {
    docs.set('answer:' + id + ':' + encodeURIComponent(String(keys[i])), jsonRecord(answers[i]));
  }
  docs.set('sheet:' + id, sheet);
  docs.set('session:' + id, header);
}

function isParkedSnapshot(raw     , parked          )          {
  const sid = snapshotSessionId(raw);
  return sid.length > 0 && parked.includes(sid + '/' + String(raw['revision'] ?? ''));
}

function project(state     , parked           = [], evictCandidates        = [])       {
  const docs       = new Map             ();
  for (let i = 0; i < parts.length; i++) {
    if (parts[i] === 'pendingNotes' && state[parts[i]] === undefined) { continue; }
    for (const value of jsonArray(state[parts[i]])) {
      const row = jsonRecord(value);
      const key = rowKey(i, row);
      if (docs.has(key)) { throw new Error('存在重复的数据编号，请检查题库'); }
      docs.set(key, row);
    }
  }
  const progress = jsonRecord(state['practiceSequentialProgress']);
  for (const key of Object.keys(progress)) {
    docs.set('progress:' + encodeURIComponent(key), { 'index': progress[key] }       );
  }
  for (const id of jsonArray(state['completedPracticeIds'])) {
    docs.set('done:' + encodeURIComponent(String(id)), { 'id': id }       );
  }
  for (const saved of jsonArray(state['savedPractices'])) {
    const snapshot = jsonRecord(saved);
    if (snapshotSessionId(snapshot).length > 0 && !isParkedSnapshot(snapshot, parked)) {
      splitPractice(docs, snapshot, false);
    }
  }
  const deferredRaw = state['deferredPracticeSession'];
  if (deferredRaw !== undefined && deferredRaw !== null && typeof deferredRaw === 'object' && !Array.isArray(deferredRaw)) {
    const deferred = deferredRaw       ;
    if (snapshotSessionId(deferred).length > 0 && !isParkedSnapshot(deferred, parked)) {
      splitPractice(docs, deferred, true);
    }
  }
  const active = jsonRecord(state['practiceSession']);
  if (snapshotSessionId(active).length > 0 && !isParkedSnapshot(active, parked)) {
    splitPractice(docs, active, true);
  }
  for (let i = 0; i < evictCandidates.length; i++) {
    const candidate = evictCandidates[i];
    const sid = snapshotSessionId(candidate);
    if (sid.length === 0 || isParkedSnapshot(candidate, parked)) { continue; }
    if (!docs.has('session:' + encodeURIComponent(sid))) {
      splitPractice(docs, candidate, false);
    }
  }
  return docs;
}

function joinPractice(docs      , id        )      {
  const snap = copyJson(jsonRecord(docs.get('session:' + id)));
  if (encodeURIComponent(String(snap['sessionId'])) !== id) { throw new Error('练习编号不一致'); }
  const sheet = jsonRecord(docs.get('sheet:' + id));
  for (const field of ['keys', 'banks', 'questions']) { snap[field] = sheet[field]; }
  const answers        = [];
  for (const key of jsonArray(snap['resultKeys'])) {
    answers.push(jsonRecord(docs.get('answer:' + id + ':' + encodeURIComponent(String(key)))));
  }
  jsonRecord(snap['results'])['questionResults'] = answers;
  return snap;
}

function tryJoinPractice(docs      , id        )             {
  try {
    return joinPractice(docs, id);
  } catch (_err) {
    return null;
  }
}

function belongs(key        , id        )          {
  return key === 'sheet:' + id || key === 'session:' + id || key.startsWith('answer:' + id + ':');
}

function sessionIdFromDocKey(key        )         {
  if (key.startsWith('session:')) { return key.substring(8); }
  if (key.startsWith('sheet:')) { return key.substring(6); }
  if (key.startsWith('answer:')) {
    const rest = key.substring(7);
    const sep = rest.indexOf(':');
    return sep >= 0 ? rest.substring(0, sep) : '';
  }
  return '';
}

function assemble(
  state     ,
  docs      ,
  journal         ,
  protectActive         ,
  preservedParked            ,
  liveId        ,
  wasParked         ,
  liveBeforeMerge            
)      {
  const result      = {};
  for (const field of Object.keys(state)) { result[field] = state[field]; }
  const progress      = {};
  const allSessions        = [];
  const done           = [];
  const orphaned = new Set        ();
  const bankIds = new Set        ();
  result['practiceSession'] = {}       ;
  result['deferredPracticeSession'] = {}       ;
  for (const part of parts) { result[part] = new Array     (); }
  for (const key of docs.keys()) {
    const row = docs.get(key)       ;
    const i = prefixes.indexOf(key.substring(0, key.indexOf(':') + 1));
    if (i >= 0) {
      if (rowKey(i, row) !== key) { throw new Error('同步数据编号不一致'); }
      // 另一端可能在删库前离线新增笔记。补发移出，避免留下没有原题的待办。
      if (key.startsWith('note:') && !docs.has('bank:' + encodeURIComponent(String(row['bankId'])))) {
        orphaned.add(key);
        continue;
      }
      if (i === 0 && typeof row['id'] === 'string') { bankIds.add(row['id']          ); }
      (result[parts[i]]         ).push(row);
    } else if (key.startsWith('progress:')) {
      const name = decodeURIComponent(key.substring(9));
      if (name === '__proto__' || name === 'constructor' || name === 'prototype') { throw new Error('进度名称无效'); }
      progress[name] = row['index'];
    } else if (key.startsWith('done:')) {
      done.push(String(row['id']));
    } else if (key.startsWith('session:')) {
      allSessions.push(joinPractice(docs, key.substring(8)));
    }
  }
  if (orphaned.size) {
    journal.conflicts = journal.conflicts.filter((c        )          => !orphaned.has(c.Key));
    for (const p of journal.pending) { orphaned.delete(p.key); }
    for (const key of orphaned) { journal.pending.push(new Pending(key)); }
  }
  const selection = selectAccountPractices(allSessions, done, MAX_SAVED_PRACTICES, bankIds);
  const accountCurrent = selection.current;
  const saved = selection.saved;
  const keepIds = new Set        ();
  if (accountCurrent !== null) { keepIds.add(snapshotSessionId(accountCurrent)); }
  for (let i = 0; i < saved.length; i++) { keepIds.add(snapshotSessionId(saved[i])); }
  // 将超量、无有效作答或已完成但仍在云端残留的练习保留到本机待清理候选，避免误进普通删除队列。
  const nextEvicts        = [];
  for (let i = 0; i < allSessions.length; i++) {
    const sid = snapshotSessionId(allSessions[i]);
    if (!keepIds.has(sid)) {
      nextEvicts.push(allSessions[i]);
    }
  }
  journal.evictCandidates = nextEvicts;
  const savedIds = new Set        (saved.map((s     )         => snapshotSessionId(s)));
  const demoteSet = new Set        (selection.demotedIds);
  for (let i = 0; i < (journal.demotePending ?? []).length; i++) {
    const sid = journal.demotePending[i];
    if (savedIds.has(sid)) { demoteSet.add(sid); }
  }
  journal.demotePending = Array.from(demoteSet);

  if (wasParked && preservedParked !== null) {
    if (protectActive) {
      result['practiceSession'] = preservedParked;
      result['deferredPracticeSession'] = accountCurrent !== null ? accountCurrent : ({}       );
    } else {
      const pKey = snapshotSessionId(preservedParked) + '/' + String(preservedParked['revision'] ?? '');
      journal.parked = journal.parked.filter((k        )          => k !== pKey);
      result['practiceSession'] = accountCurrent !== null ? accountCurrent : ({}       );
      result['deferredPracticeSession'] = {}       ;
    }
  } else if (protectActive && liveId.length > 0 &&
    (accountCurrent === null || snapshotSessionId(accountCurrent) !== liveId)) {
    const liveSnap = allSessions.find((s     )          => snapshotSessionId(s) === liveId) ?? liveBeforeMerge;
    if (liveSnap !== null && snapshotSessionId(liveSnap).length > 0) {
      const parkedCopy = copyJson(liveSnap);
      const next = newPracticeId();
      parkedCopy['sessionId'] = next;
      journal.parked.push(next + '/' + String(parkedCopy['revision'] ?? ''));
      result['practiceSession'] = parkedCopy;
      result['deferredPracticeSession'] = accountCurrent !== null ? accountCurrent : ({}       );
    } else {
      result['practiceSession'] = accountCurrent !== null ? accountCurrent : ({}       );
      result['deferredPracticeSession'] = {}       ;
    }
  } else {
    result['practiceSession'] = accountCurrent !== null ? accountCurrent : ({}       );
    result['deferredPracticeSession'] = {}       ;
  }

  const activeNow = snapshotSessionId(jsonRecord(result['practiceSession']));
  journal.remote = journal.remote.filter((id        )          => id !== activeNow && savedIds.has(id));
  result['savedPractices'] = saved;
  result['completedPracticeIds'] = done;
  result['practiceSequentialProgress'] = progress;
  return result;
}

function equal(key        , a                 , b                 )          {
  if (a === b) { return true; }
  if (a === undefined || b === undefined) { return false; }
  // elapsedMs 和 startedAt 在恢复后会变，不能因此制造同步循环。
  if (key.startsWith('session:')) {
    return a['revision'] === b['revision'] && a['transferred'] === b['transferred'] &&
      a['reciteMode'] === b['reciteMode'] && a['shuffleEnabled'] === b['shuffleEnabled'] &&
      a['sequentialBankId'] === b['sequentialBankId'] &&
      snapshotLastActiveAt(a) === snapshotLastActiveAt(b) &&
      (a['isCurrent'] !== false) === (b['isCurrent'] !== false);
  }
  return JSON.stringify(a) === JSON.stringify(b);
}

function track(before      , after      , pending           )            {
  const changes = pending.slice();
  const known = new Set        (pending.map((p         )         => p.key));
  const replaced = new Set        ();
  const compare = (key        )       => {
    if (key.startsWith('answer:')) {
      const old = before.get(key)?.['practiceEdit']                   ;
      const row = after.get(key);
      const edit = row?.['practiceEdit']                   ;
      if (old && edit && row && row['sourceBankId'] && (old['submittedAt'] !== edit['submittedAt'] ||
        (old['draft'] !== undefined && edit['draft'] === undefined))) {
        const wrongKey = rowKey(1, { 'bankId': row['sourceBankId'], 'question': row['question'] });
        if (!equal(wrongKey, before.get(wrongKey), after.get(wrongKey))) { replaced.add(wrongKey); }
      }
    }
    if (!known.has(key) && !equal(key, before.get(key), after.get(key))) {
      changes.push(new Pending(key, before.get(key)));
      known.add(key);
    }
  };
  for (const key of before.keys()) { compare(key); }
  for (const key of after.keys()) { if (!before.has(key)) { compare(key); } }
  return markReplacedAnswers(changes, replaced);
}

function markReplacedAnswers(changes           , keys             )            {
  if (keys.size === 0) { return changes; }
  return changes.map((p         )          => {
    if (!keys.has(p.key) || p.answerReplaced) { return p; }
    const updated = new Pending(p.key);
    updated.wrong = p.wrong;
    updated.right = p.right;
    updated.imported = p.imported;
    updated.answerReplaced = true;
    return updated;
  });
}

function beginBatch(j         , docs      )       {
  const b = new Batch();
  b.Base = j.cursor;
  for (const p of j.pending) { b.Changes.push(new Change(p.key, docs.get(p.key) ?? null)); }
  j.sending = j.pending;
  j.pending = [];
  j.flight = b;
  j.flightIsCleanup = false;
  j.cleanupRevisions = {};
}

function staleBatch(j         )       {
  if (j.flightIsCleanup) {
    j.flight = null;
    j.flightIsCleanup = false;
    j.cleanupRevisions = {};
    j.sending = [];
    return;
  }
  const keys = new Set        (j.sending.map((p         )         => p.key));
  const replaced = new Set        (j.pending.filter((p         )          => p.answerReplaced)
    .map((p         )         => p.key));
  j.pending = markReplacedAnswers(j.sending, replaced).concat(j.pending.filter((p         )          => !keys.has(p.key)));
  j.sending = [];
  j.flight = null;
}

function apply(docs      , c        )       {
  if (c.Value === null) { docs.delete(c.Key); } else { docs.set(c.Key, c.Value); }
}

function usesBank(snapshot     , id        )          {
  if (!snapshot['banks']) { return false; }
  const refs = jsonRecord(snapshot['banks']);
  return Object.keys(refs).some((k        )          => refs[k] === id);
}

function mergeWrong(local     , cloud     , base         )      {
  const wrong = Math.max(0, Number(local['wrongCount']) - base.wrong);
  const right = Math.max(0, Number(local['rightCount']) - base.right);
  // 对方也复习了同一道题时，接着对方的进度推进连续答对和复习时间。
  const entry = parseWrongEntry(cloud);
  if (entry && wrong === 0 && right > 0 && right <= 10000) {
    const book = [entry];
    const bank = new QuizBank(entry.bankId, entry.bankName);
    for (let i = 0; i < right; i++) { applyWrongRight(book, bank, entry.question, Number(local['timestamp'])); }
    return wrongEntryToJson(book[0]);
  }
  const merged = copyJson(local);
  merged['wrongCount'] = wrong + Number(cloud['wrongCount']);
  merged['rightCount'] = right + Number(cloud['rightCount']);
  return merged;
}

// 遇到过期提交，先在副本上合并。只有整批通过校验并落盘后才推进游标。
function mergePage(state     , j         , incoming          , head        , protectActive          = false)      {
  const docs = project(state, j.parked, j.evictCandidates ?? []);
  const dirty = new Map                 ();
  for (const p of j.pending) { dirty.set(p.key, p); }
  const rawActive = jsonRecord(state['practiceSession']);
  let liveId = snapshotSessionId(rawActive);
  let wasParked = isParkedSnapshot(rawActive, j.parked);
  let preservedParked             = wasParked ? rawActive : null;
  const liveBeforeMerge             = liveId.length > 0 ? copyJson(rawActive) : null;

  for (const c of incoming) {
    if (!c.Key.startsWith('session:')) { continue; }
    const id = c.Key.substring(8);
    const local = docs.get(c.Key);
    const name = decodeURIComponent(id);
    j.remote = j.remote.filter((s        )          => s !== name);
    if (c.Value !== null) { j.remote.unshift(name); }
    if (local === undefined || equal(c.Key, local, c.Value ?? undefined)) { continue; }
    let hasLocalEdit = false;
    for (const k of dirty.keys()) {
      if (belongs(k, id)) {
        hasLocalEdit = true;
        break;
      }
    }
    const isProtectedLive = protectActive && !wasParked && liveId === name;
    if (!hasLocalEdit && !isProtectedLive) { continue; }
    const fork = tryJoinPractice(docs, id);
    if (fork === null) { continue; }
    const next = newPracticeId();
    fork['sessionId'] = next;
    // 本机只看过上一版且正在答题页查看时，保留可切回的现场。等实际作答后才发布新分支。
    if (hasLocalEdit) {
      if (liveId === name) { liveId = next; }
      const branch = new Map             ();
      splitPractice(branch, fork, fork['isCurrent'] !== false);
      for (const k of branch.keys()) {
        docs.set(k, branch.get(k)       );
        dirty.set(k, new Pending(k));
      }
    } else {
      j.parked.push(next + '/' + String(fork['revision'] ?? ''));
      preservedParked = fork;
      wasParked = true;
      liveId = next;
    }
    for (const k of dirty.keys()) { if (belongs(k, id)) { dirty.delete(k); } }
  }
  for (const c of incoming) {
    const key = c.Key;
    if (key.startsWith('note:') && c.Value && rowKey(parts.indexOf('pendingNotes'), c.Value) !== key) {
      throw new Error('待做笔记编号不一致');
    }
    const p = dirty.get(key);
    const local = docs.get(key);
    if (key.startsWith('bank:') && local && c.Value === null &&
      usesBank(jsonRecord(state['practiceSession']), String(local['id']))) {
      dirty.set(key, new Pending(key));
      j.conflicts.push(c);
      continue;
    }
    if (p === undefined) { apply(docs, c); continue; }
    // 离线改答可能撤销一次判题甚至移除整条错题。并发复习不能按新增次数合并或直接覆盖。
    if (key.startsWith('wrong:') && p.answerReplaced) {
      if (equal(key, local, c.Value ?? undefined)) { dirty.delete(key); }
      else {
        j.conflicts = j.conflicts.filter((v        )          => v.Key !== key);
        j.conflicts.push(c);
      }
    } else if (key.startsWith('wrong:') && local && c.Value && p.imported) {
      if (equal(key, local, c.Value)) { dirty.delete(key); }
      else {
        const latest = Number(local['timestamp']) > Number(c.Value['timestamp']) ? local : c.Value;
        const restored = copyJson(latest);
        restored['wrongCount'] = Math.max(Number(local['wrongCount']), Number(c.Value['wrongCount']));
        restored['rightCount'] = Math.max(Number(local['rightCount']), Number(c.Value['rightCount']));
        docs.set(key, restored);
        dirty.set(key, new Pending(key, c.Value));
      }
    } else if (key.startsWith('wrong:') && local && c.Value) {
      docs.set(key, mergeWrong(local, c.Value, p));
      dirty.set(key, new Pending(key, c.Value));
    } else if (equal(key, local, c.Value ?? undefined)) {
      dirty.delete(key);
    } else if (key.startsWith('note:') && local && c.Value) {
      // 同时加入时保留最早时间。远端已是较早记录就不再回传。
      if (Number(c.Value['addedAt']) <= Number(local['addedAt'])) {
        apply(docs, c);
        dirty.delete(key);
      }
    } else if (key.startsWith('bank:') || key.startsWith('record:') || key.startsWith('note:')) {
      j.conflicts = j.conflicts.filter((v        )          => v.Key !== key);
      j.conflicts.push(c);
    }
  }
  j.pending = Array.from(dirty.values());
  j.cursor = head;
  return assemble(state, docs, j, protectActive, preservedParked, liveId, wasParked, liveBeforeMerge);
}

/**
 * 在普通队列清空且已拉取最新远端版本后，计算独立的云端自动清理批次：
 * - 删除超出 5 场限制、无有效提交的非当前练习、已完成但仍残留的练习（session:/sheet:/answer:*）；
 * - 将并发产生的多余 isCurrent=true 保留练习降级为 isCurrent=false（确保云端当前候选唯一）；
 * - 清理无对应 session: 的孤立 sheet:/answer:*。
 */
function buildCleanupPlan(j         , docs      )                     {
  const done           = [];
  const bankIds = new Set        ();
  const allSessions        = [];
  const sessionHeaders = new Map             ();
  for (const key of docs.keys()) {
    const row = docs.get(key)       ;
    if (key.startsWith('done:')) {
      done.push(String(row['id']));
    } else if (key.startsWith('bank:')) {
      if (typeof row['id'] === 'string') { bankIds.add(row['id']          ); }
    } else if (key.startsWith('session:')) {
      const encId = key.substring(8);
      sessionHeaders.set(encId, row);
      const joined = tryJoinPractice(docs, encId);
      if (joined !== null) {
        allSessions.push(joined);
      }
    }
  }
  const selection = selectAccountPractices(allSessions, done, MAX_SAVED_PRACTICES, bankIds);
  const keepIds = new Set        ();
  if (selection.current !== null) { keepIds.add(snapshotSessionId(selection.current)); }
  for (let i = 0; i < selection.saved.length; i++) { keepIds.add(snapshotSessionId(selection.saved[i])); }

  const changes           = [];
  const queuedKeys = new Set        ();
  const revisions                         = {};

  // 1. 删除应淘汰、无有效提交、已完成残留或损坏的会话及其全部 sheet:/answer:*
  for (const encId of sessionHeaders.keys()) {
    let sid = '';
    try { sid = decodeURIComponent(encId); } catch (_err) { sid = ''; }
    if (sid.length > 0 && keepIds.has(sid)) { continue; }
    const header = sessionHeaders.get(encId);
    if (sid.length > 0) {
      revisions[sid] = String(header?.['revision'] ?? '');
    }
    for (const k of docs.keys()) {
      if (belongs(k, encId) && !queuedKeys.has(k)) {
        queuedKeys.add(k);
        changes.push(new Change(k, null));
      }
    }
  }

  // 2. 清理无对应 session: 的孤立 sheet:/answer:*
  for (const k of docs.keys()) {
    if ((k.startsWith('sheet:') || k.startsWith('answer:')) && !queuedKeys.has(k)) {
      const encId = sessionIdFromDocKey(k);
      if (encId.length > 0 && !sessionHeaders.has(encId)) {
        queuedKeys.add(k);
        changes.push(new Change(k, null));
      }
    }
  }

  // 3. 并发产生的落选当前候选若留在前 5 场中，将其云端头部降级为 isCurrent=false
  const demoteSet = new Set        (selection.demotedIds);
  for (let i = 0; i < (j.demotePending ?? []).length; i++) {
    demoteSet.add(j.demotePending[i]);
  }
  for (let i = 0; i < selection.saved.length; i++) {
    const sid = snapshotSessionId(selection.saved[i]);
    if (!demoteSet.has(sid)) { continue; }
    const encId = encodeURIComponent(sid);
    const headerKey = 'session:' + encId;
    const header = sessionHeaders.get(encId);
    if (header !== undefined && !queuedKeys.has(headerKey)) {
      const nextHeader = copyJson(header);
      nextHeader['isCurrent'] = false;
      queuedKeys.add(headerKey);
      changes.push(new Change(headerKey, nextHeader));
    }
  }

  if (changes.length === 0) {
    return null;
  }
  const batch = new Batch();
  batch.Base = j.cursor;
  batch.Changes = changes;
  return new CleanupPlan(batch, revisions);
}

/** 清理批次收到成功回执后，原子清理本机已确认淘汰的候选；若清理途中本机又编辑了该会话则自动重排上传。 */
function applyCleanupAck(
  state     ,
  j         ,
  docs      ,
  batch       ,
  revisions                        
)                   {
  const nextState = shallowCopyRecord(state);
  const nextDocs = new Map             (docs);
  const current = jsonRecord(nextState['practiceSession']);
  const deferredRaw = nextState['deferredPracticeSession'];
  const deferred = (deferredRaw !== undefined && deferredRaw !== null && typeof deferredRaw === 'object' && !Array.isArray(deferredRaw))
    ? deferredRaw        : ({}       );
  let saved = jsonArray(nextState['savedPractices']).map((v        )      => jsonRecord(v));
  const pendingKeys = new Set        (j.pending.map((p         )         => p.key));
  const revivedIds = new Set        ();
  const evictedConfirmed = new Set        ();

  const findLocalRevision = (sid        )                => {
    if (snapshotSessionId(current) === sid) { return String(current['revision'] ?? ''); }
    if (snapshotSessionId(deferred) === sid) { return String(deferred['revision'] ?? ''); }
    const found = saved.find((s     )          => snapshotSessionId(s) === sid);
    return found !== undefined ? String(found['revision'] ?? '') : null;
  };

  for (const sid of Object.keys(revisions)) {
    const localRev = findLocalRevision(sid);
    if (localRev !== null && localRev !== revisions[sid]) {
      // 清理在途期间本机又恢复或作答了该练习：不删除本机数据，把整场练习重新排入普通队列。
      revivedIds.add(sid);
      const encId = encodeURIComponent(sid);
      for (const k of nextDocs.keys()) {
        if (belongs(k, encId) && !pendingKeys.has(k)) {
          pendingKeys.add(k);
          j.pending.push(new Pending(k));
        }
      }
    } else {
      evictedConfirmed.add(sid);
    }
  }

  let uiChanged = false;
  const beforeSavedLen = saved.length;
  saved = saved.filter((s     )          => !evictedConfirmed.has(snapshotSessionId(s)));
  if (saved.length !== beforeSavedLen) { uiChanged = true; }
  nextState['savedPractices'] = saved;

  j.evictCandidates = (j.evictCandidates ?? []).filter((s     )          => {
    const sid = snapshotSessionId(s);
    return !evictedConfirmed.has(sid) && !revivedIds.has(sid);
  });
  j.remote = j.remote.filter((sid        )          => !evictedConfirmed.has(sid));
  j.parked = j.parked.filter((entry        )          => {
    const slash = entry.indexOf('/');
    const sid = slash >= 0 ? entry.substring(0, slash) : entry;
    return !evictedConfirmed.has(sid);
  });

  const demotedConfirmed = new Set        ();
  for (let i = 0; i < batch.Changes.length; i++) {
    const c = batch.Changes[i];
    const encId = sessionIdFromDocKey(c.Key);
    let sid = '';
    try { sid = encId.length > 0 ? decodeURIComponent(encId) : ''; } catch (_err) { sid = ''; }
    if (sid.length > 0 && revivedIds.has(sid)) { continue; }
    if (c.Value === null) {
      nextDocs.delete(c.Key);
    } else if (c.Key.startsWith('session:')) {
      if (!pendingKeys.has(c.Key)) {
        nextDocs.set(c.Key, c.Value);
      }
      if (sid.length > 0) { demotedConfirmed.add(sid); }
    }
  }
  j.demotePending = (j.demotePending ?? []).filter((sid        )          =>
    !demotedConfirmed.has(sid) && !evictedConfirmed.has(sid));

  return new CleanupAckResult(nextState, nextDocs, uiChanged);
}

function chooseConflict(state     , j         , useRemote         )      {
  const conflict = j.conflicts.shift();
  if (!conflict || !useRemote) { return state; }
  const docs = project(state, j.parked, j.evictCandidates ?? []);
  apply(docs, conflict);
  j.pending = j.pending.filter((p         )          => p.key !== conflict.Key);
  if (conflict.Key.startsWith('bank:') && conflict.Value === null) {
    const id = decodeURIComponent(conflict.Key.substring(5));
    const removed           = [];
    for (const k of docs.keys()) {
      if (k.startsWith('sheet:') && usesBank(docs.get(k)       , id)) { removed.push(k.substring(6)); }
    }
    for (const k of docs.keys()) {
      if (removed.some((sid        )          => belongs(k, sid))) { docs.delete(k); }
    }
    j.pending = j.pending.filter((p         )          => !removed.some((sid        )          => belongs(p.key, sid)));
  }
  const rawActive = jsonRecord(state['practiceSession']);
  const liveId = snapshotSessionId(rawActive);
  return assemble(state, docs, j, false, null, liveId, false, null);
}

exports.project = project;
exports.joinPractice = joinPractice;
exports.belongs = belongs;
exports.equal = equal;
exports.track = track;
exports.beginBatch = beginBatch;
exports.staleBatch = staleBatch;
exports.mergePage = mergePage;
exports.buildCleanupPlan = buildCleanupPlan;
exports.applyCleanupAck = applyCleanupAck;
exports.chooseConflict = chooseConflict;
exports.CloudAuthError = CloudAuthError;
exports.Change = Change;
exports.Batch = Batch;
exports.Page = Page;
exports.Pending = Pending;
exports.Journal = Journal;
exports.CleanupPlan = CleanupPlan;
exports.CleanupAckResult = CleanupAckResult;
  };
  __factories["state/CloudQueue"] = function(__req, exports) {
const { diagnostics, LogOperation } = __req("./Diagnostics");
const { Journal, Batch, Change, Page, beginBatch, staleBatch, mergePage, chooseConflict, track, project, joinPractice, buildCleanupPlan, applyCleanupAck } = __req("./CloudCodec");
                                              
const { snapshotSessionId, snapshotBanksExist } = __req("./PracticeRetention");

                          
                                                                 
                       
                                          
                                          
                                
 

function copyStringRecord(source                                    )                         {
  const out                         = {};
  if (source === undefined || source === null) {
    return out;
  }
  const keys = Object.keys(source);
  for (let i = 0; i < keys.length; i++) {
    out[keys[i]] = source[keys[i]];
  }
  return out;
}

function copyJournal(source         )          {
  const j = new Journal();
  j.url = source.url;
  j.userId = source.userId ?? '';
  j.username = source.username ?? '';
  j.device = source.device;
  j.cursor = source.cursor;
  j.last = source.last;
  j.pending = source.pending.slice();
  j.sending = source.sending;
  j.flight = source.flight;
  j.conflicts = source.conflicts.slice();
  j.remote = source.remote.slice();
  j.parked = (source.parked ?? []).slice();
  j.evictCandidates = (source.evictCandidates ?? []).slice();
  j.demotePending = (source.demotePending ?? []).slice();
  j.flightIsCleanup = source.flightIsCleanup === true;
  j.cleanupRevisions = copyStringRecord(source.cleanupRevisions);
  return j;
}

function resumeAccount(previous                , login         , legacyOwner         )          {
  if (!previous) { return login; }
  if (previous.url.toLowerCase() !== login.url ||
    (previous.userId ? previous.userId !== login.userId : !legacyOwner)) {
    throw new Error('本机数据属于其他账号。换人前请先在数据管理中备份并清除本机数据。');
  }
  const j = copyJournal(previous);
  j.url = login.url;
  j.userId = login.userId;
  j.username = login.username;
  j.device = login.device;
  return j;
}

function isObjectRecord(value                    )          {
  return value !== undefined && value !== null && typeof value === 'object' && !Array.isArray(value);
}

class CloudQueue {
  trace                      = null;
  journal         ;
          state     ;
          docs      ;
          io         ;
          stopped          = false;
          initialImport          = false;
          running                          = null;
  status                            = (_message        )       => {};

  constructor(state     , journal         , io         , initial          = false) {
    this.io = io;
    this.initialImport = initial;
    this.journal = copyJournal(journal);
    this.state = state;
    this.docs = initial ? new Map             () : project(state, this.journal.parked, this.journal.evictCandidates);
  }

  stop()       { this.stopped = true; }

          commit(j         , data      = this.state, apply          = false, docs       = this.docs)       {
    if (this.stopped) { throw new Error('同步已停止'); }
    if (!this.io.save(data, j, apply)) { throw new Error('本机保存失败'); }
    this.state = data;
    this.journal = j;
    this.docs = docs;
  }

  /** 将旧存档等外部超量候选挂入待核对列表，等待远端合并后再决定是否淘汰。 */
  stageEvictCandidates(candidates       )       {
    if (candidates.length === 0) { return; }
    const existing = new Set        (this.journal.evictCandidates.map((s     )         => snapshotSessionId(s)));
    for (let i = 0; i < candidates.length; i++) {
      const sid = snapshotSessionId(candidates[i]);
      if (sid.length > 0 && !existing.has(sid)) {
        this.journal.evictCandidates.push(candidates[i]);
        existing.add(sid);
      }
    }
    this.docs = project(this.state, this.journal.parked, this.journal.evictCandidates);
  }

  capture(state     )          {
    const j = copyJournal(this.journal);
    const current = isObjectRecord(state['practiceSession']) ? state['practiceSession']        : ({}       );
    const deferred = isObjectRecord(state['deferredPracticeSession']) ? state['deferredPracticeSession']        : ({}       );
    const saved = Array.isArray(state['savedPractices']) ? (state['savedPractices']            ).filter((v        )          => isObjectRecord(v))          : [];
    const completed = new Set        (
      Array.isArray(state['completedPracticeIds'])
        ? (state['completedPracticeIds']            ).filter((v        )          => typeof v === 'string')            
        : []
    );
    const validBankIds = new Set        ();
    if (Array.isArray(state['banks'])) {
      const bankRows = state['banks']            ;
      for (let i = 0; i < bankRows.length; i++) {
        if (isObjectRecord(bankRows[i])) {
          const id = (bankRows[i]       )['id'];
          if (typeof id === 'string' && id.length > 0) { validBankIds.add(id          ); }
        }
      }
    }

    const snapshots        = saved.slice();
    if (snapshotSessionId(current).length > 0) { snapshots.push(current); }
    if (snapshotSessionId(deferred).length > 0) { snapshots.push(deferred); }
    j.parked = j.parked.filter((key        )          => snapshots.some((s     )          =>
      key === snapshotSessionId(s) + '/' + String(s['revision'] ?? '')));

    const activeStateIds = new Set        ();
    for (let i = 0; i < snapshots.length; i++) {
      const sid = snapshotSessionId(snapshots[i]);
      if (sid.length > 0) { activeStateIds.add(sid); }
    }

    // 保留本机超量或空替换的会话到 evictCandidates，避免误进普通删除队列；
    // 主动结束（completed）或关联题库被删的会话不进入 evictCandidates，走正常删除。
    const evictById = new Map             ();
    for (let i = 0; i < j.evictCandidates.length; i++) {
      const cand = j.evictCandidates[i];
      const sid = snapshotSessionId(cand);
      if (sid.length > 0 && !activeStateIds.has(sid) && !completed.has(sid) && snapshotBanksExist(cand, validBankIds)) {
        evictById.set(sid, cand);
      }
    }
    for (const key of this.docs.keys()) {
      if (!key.startsWith('session:')) { continue; }
      const encId = key.substring(8);
      let sid = '';
      try { sid = decodeURIComponent(encId); } catch (_err) { continue; }
      if (sid.length === 0 || activeStateIds.has(sid) || completed.has(sid) || evictById.has(sid)) { continue; }
      try {
        const oldSnap = joinPractice(this.docs, encId);
        if (snapshotBanksExist(oldSnap, validBankIds)) {
          evictById.set(sid, oldSnap);
        }
      } catch (_err) {
        // 忽略结构不完整的旧投影条目，防止误判删除。
      }
    }
    j.evictCandidates = Array.from(evictById.values());

    const docs = project(state, j.parked, j.evictCandidates);
    const currentId = snapshotSessionId(current);
    const savedIds = new Set        (saved.map((s     )         => snapshotSessionId(s)));
    j.remote = j.remote.filter((id        )          => id !== currentId && savedIds.has(id) && docs.has('session:' + encodeURIComponent(id)));

    j.pending = track(this.docs, docs, j.pending);
    if (this.initialImport) {
      for (const p of j.pending) { if (p.key.startsWith('wrong:')) { p.imported = true; } }
    }
    // 首批直接随本地作答落盘。网络期间的新操作另排队，不能改写正在发送的批次。
    if (!this.running && !j.flight && j.pending.length > 0 && !j.conflicts.length) { beginBatch(j, docs); }
    this.commit(j, state, false, docs);
    this.initialImport = false;
    return j.pending.length > 0 || j.flight !== null || j.evictCandidates.length > 0 || j.demotePending.length > 0;
  }

  resolve(useRemote         )       {
    const j = copyJournal(this.journal);
    const data = chooseConflict(this.state, j, useRemote);
    this.commit(j, data, useRemote, project(data, j.parked, j.evictCandidates));
  }

  run()                   {
    if (this.running === null) {
      this.running = this.drain().finally(()       => { this.running = null; });
    }
    return this.running;
  }

          ensureSaved()       {
    if (this.stopped || !this.io.flush()) { throw new Error('本机尚未保存'); }
  }

          async drain()                   {
    let changed = false;
    while (!this.stopped) {
      this.ensureSaved();
      if (this.journal.conflicts.length > 0) {
        diagnostics.record('等待处理冲突', '等待', this.journal.conflicts.length, 0, this.trace);
        throw new Error('有冲突待处理');
      }
      if (!this.journal.flight && this.journal.pending.length > 0) {
        const ready = copyJournal(this.journal);
        beginBatch(ready, this.docs);
        this.commit(ready);
      }
      const batch = this.journal.flight;
      if (batch !== null) {
        const wasCleanup = this.journal.flightIsCleanup;
        const cleanupRevisions = copyStringRecord(this.journal.cleanupRevisions);
        this.status(wasCleanup ? '正在清理旧暂存' : '正在上传');
        diagnostics.record('推送', '开始', 0, 0, this.trace);
        const version = await this.io.push(batch);
        const ack = copyJournal(this.journal);
        if (version === -1) {
          diagnostics.record('冲突重算', '开始', 0, 0, this.trace);
          staleBatch(ack);
          if (wasCleanup) {
            // 自动清理遇到版本冲突：撤销旧淘汰决定，拉取远端合并后重算。
            this.commit(ack);
          } else {
            this.journal = ack;
          }
        } else {
          if (version !== batch.Base + batch.Changes.length) { throw new Error('服务器版本未确认'); }
          diagnostics.record('收到回执', '完成', batch.Changes.length, 0, this.trace);
          ack.cursor = version;
          ack.sending = [];
          ack.flight = null;
          ack.flightIsCleanup = false;
          ack.cleanupRevisions = {};
          if (wasCleanup) {
            const cleaned = applyCleanupAck(this.state, ack, this.docs, batch, cleanupRevisions);
            this.commit(ack, cleaned.state, cleaned.uiChanged, cleaned.docs);
          } else {
            // 下次原子写一并保存回执。中途退出仍可用原批次编号向服务端重取回执。
            this.journal = ack;
          }
          changed = true;
        }
      }
      this.status('正在核对更新');
      let cursor = this.journal.cursor;
      const updates = new Map                ();
      while (true) {
        diagnostics.record('拉取', '开始', 0, 0, this.trace);
        const page = await this.io.pull(cursor);
        if (!Number.isSafeInteger(page.Head) || !Number.isSafeInteger(page.Next) || page.Next > page.Head ||
          page.Next < cursor || !Array.isArray(page.Changes) ||
          (page.Next === cursor && (cursor !== page.Head || page.Changes.length > 0)) ||
          (page.Next > cursor && page.Changes.length === 0)) { throw new Error('服务器版本异常'); }
        for (const item of page.Changes) {
          if (typeof item.Key !== 'string' || !/^(bank|wrong|fav|slash|note|record|progress|session|sheet|answer|done):.+$/.test(item.Key) ||
            (item.Value !== null && (typeof item.Value !== 'object' || Array.isArray(item.Value)))) {
            throw new Error('无法识别云端记录');
          }
          updates.set(item.Key, item);
        }
        diagnostics.record('拉取', '完成', 0, 0, this.trace);
        cursor = page.Next;
        if (cursor === page.Head) { break; }
      }
      this.ensureSaved();
      if (updates.size > 0) {
        this.status('正在保存');
        const next = copyJournal(this.journal);
        const protect = this.io.protectActive !== undefined ? this.io.protectActive() : false;
        const data = mergePage(this.state, next, Array.from(updates.values()), cursor, protect);
        this.commit(next, data, true, project(data, next.parked, next.evictCandidates));
        changed = true;
        continue;
      }
      if (this.journal.pending.length > 0 || this.journal.flight !== null || this.journal.conflicts.length > 0) { continue; }
      // 普通队列空闲、无冲突且已核对最新服务器版本：按全账号规则生成独立自动清理批次。
      const plan = buildCleanupPlan(this.journal, this.docs);
      if (plan !== null) {
        const readyCleanup = copyJournal(this.journal);
        readyCleanup.flight = plan.batch;
        readyCleanup.flightIsCleanup = true;
        readyCleanup.cleanupRevisions = plan.revisions;
        readyCleanup.sending = [];
        this.commit(readyCleanup);
        continue;
      }
      const done = copyJournal(this.journal);
      done.last = Date.now();
      this.commit(done);
      return changed;
    }
    throw new Error('同步已停止');
  }
}

exports.resumeAccount = resumeAccount;
exports.CloudQueue = CloudQueue;
  };
  __factories["state/Diagnostics"] = function(__req, exports) {
// 事件、结果、格式和功能数组的下标会写入文件。只在末尾追加，不能重排。
// 每行依次为时间、时区偏移 + 840、启动号、序号、操作号、事件、结果、耗时、两个事件参数、修订摘要、修改号、版本。
// 落盘和导出都检查数值，禁止外部文本进入日志。
const events           = [
  '应用启动','首页加载','进入前台','进入后台','读取存档','本机保存','同步落盘','合并前备份',
  '开始练习','恢复练习','修改答案','取消修改','提交答案','批量提交','保存草稿','练习结算',
  '暂存练习','超限淘汰','不符合暂存条件','保护答题现场','应用云端进度','手动同步','自动同步',
  '推送','拉取','收到回执','冲突重算','等待处理冲突','等待重试','交卷','保存考试结果',
  '导入题库','分享导入','恢复备份','导出备份','AI 请求','AI 流式请求','日志丢弃','恢复暂存',
  '应用暂缓进度','导入入库','AI 模型列表','恢复草稿','切换练习'
];
const outcomes           = ['完成','开始','无存档','取消','已排队','无需更新','等待','失败','读取失败','空文件',
  '解析失败','序列化失败','建目录失败','打开失败','写入失败','写入不足','替换失败','登录失效',
  '网络异常','超时','流中断','HTTP 异常','解码失败','无有效题目','回执不符','存档校验失败','未完成','记录缺失'];
const formats           = ['其他','txt','docx','xlsx','zip','json','doc','xls','csv'];
const features           = ['测试连接', '导入核对', '导入补解析', '单题解析', '问 AI', '题库分析', '导入重构'];
function logFeature(feature        )         { return features.indexOf(feature) + 1; }
function logFormat(name        )         {
  return Math.max(0, formats.indexOf(name.slice(name.lastIndexOf('.') + 1).toLowerCase()));
}

const LOG_LIMIT = 512 * 1024;
const week = 7 * 86400000;

                          
                                          
                                                         
                                          
                              
 

class LogView {
  rows             = [];
  bytes         = 0;
  damaged         = 0;
  lost         = 0;
  errors         = 0;
}

function logError(row          )          { return row[6] >= 7; }

function validRow(row          )          {
  return Array.isArray(row) && row.length === 13 &&
    row.every((v        )          => Number.isSafeInteger(v) && v >= 0 && v < 1e14) &&
    row[1] <= 1680 && row[5] < events.length && row[6] < outcomes.length && row[12] <= 999999999;
}

function logLine(r          )         {
  const time = new Date(r[0] + (r[1] - 840) * 60000).toISOString().slice(0, 23).replace('T', ' ');
  const event = events[r[5]];
  let detail = '';
  if (event === '本机保存' || event === '同步落盘') {
    if (r[8]) { detail = ' 修改 ' + r[8] + '–' + r[9]; }
  } else if (event === '导入题库' || event === '分享导入' || event === '恢复备份') {
    detail = ' ' + (formats[r[8]] ?? '其他') + ' 数量 ' + r[9];
  } else if (event.startsWith('AI') || event === '推送' || event === '拉取') {
    if (r[8]) { detail = ' HTTP ' + r[8]; }
    if (r[9]) { detail += ' ' + (features[r[9] - 1] ?? '其他'); }
  } else if (r[8] && (r[10] || event === '提交答案' || event === '保存草稿')) {
    detail = ' 位置 ' + r[8] + ' 已交 ' + r[9];
  } else if (r[8]) { detail = event === '等待重试' ? ' ' + r[8] + 'ms' : ' 数量 ' + r[8]; }
  if (r[10]) { detail += ' 修订 ' + r[10].toString(16); }
  return time + '  ' + event + ' ' + outcomes[r[6]] + detail + (r[7] ? ' ' + r[7] + 'ms' : '') +
    '  #' + r[3] + '/' + r[4] + (r[11] ? ' 修改 ' + r[11] : '');
}

function logReport(view         )         {
  const rows = view.rows.filter(validRow);
  const lines = rows.map((r          )         => 'v' + Math.floor(r[12] / 1000000) + '.' +
    Math.floor(r[12] / 1000) % 1000 + '.' + r[12] % 1000 +
    ' UTC' + (r[1] >= 840 ? '+' : '') + (r[1] - 840) / 60 + ' 启动 ' + r[2].toString(16) + ' ' + logLine(r));
  return ['Misaka Quiz 本机诊断日志', '异常 ' + view.errors + ' 条，丢弃 ' + view.lost + ' 条，损坏 ' + view.damaged +
    ' 条。缺少结束记录时证据不足，无法判断是否闪退。', '时间范围 ' +
    (rows.length ? new Date(rows[0][0]).toISOString() + ' 至 ' + new Date(rows[rows.length - 1][0]).toISOString() : '无记录'),
    '最近异常', ...lines.filter((_s        , i        )          => logError(rows[i])).slice(-5),
    '事件明细', ...lines].join('\n');
}

function revisionTag(value        )         {
  let tag = 0;
  for (let i = 0; i < value.length; i++) { tag = (Math.imul(tag, 31) + value.charCodeAt(i)) >>> 0; }
  return tag;
}

class LogOperation {
  id        ;
  start         = Date.now();
  event        ;
  constructor(id        , event        ) { this.id = id; this.event = event; }
}

class DiagnosticLog {
          disk                 = null;
          boot         = Math.floor(Math.random() * 0xffffffff);
          version         = 0;
          sequence         = 0;
          operation         = 0;
          pending             = [];
          dropped         = 0;
          timer         = -1;
          tail                = Promise.resolve();
          size         = -1;
          retryAt         = 0;
          generation         = 0;
          flushing          = false;
          lastPrune         = 0;
          damaged         = 0;

  init(disk         , version        )       {
    if (this.disk !== null) { return; }
    this.disk = disk;
    const parts = version.split('.');
    const versionCode = Number(parts[0].replace(/^v/, '')) * 1000000 + Number(parts[1]) * 1000 + parseInt(parts[2]);
    this.version = Number.isSafeInteger(versionCode) && versionCode >= 0 && versionCode <= 999999999 ? versionCode : 0;
    this.record('应用启动');
    void this.flush();
  }

  begin(event        , a         = 0, b         = 0)               {
    const op = new LogOperation(++this.operation, event);
    this.record(event, '开始', a, b, op);
    return op;
  }

  end(op              , result        , a         = 0, b         = 0, tag         = 0)       {
    this.record(op.event, result, a, b, op, tag);
  }

  record(event        , result         = '完成', a         = 0, b         = 0, op                      = null,
    tag         = 0, change         = 0)       {
    if (!this.disk) { return; }
    const now = Date.now();
    const row = [now, 840 - new Date(now).getTimezoneOffset(), this.boot, ++this.sequence, op ? op.id : ++this.operation,
      events.indexOf(event), outcomes.indexOf(result), op ? Math.max(0, now - op.start) : 0, a, b, tag, change, this.version];
    if (!validRow(row)) { this.dropped++; return; }
    const last = this.pending[this.pending.length - 1];
    if (event === '保存草稿' && last && last[5] === row[5] && last[8] === a) {
      this.pending[this.pending.length - 1] = row;
      return;
    }
    if (this.pending.length >= 256) {
      const i = this.pending.findIndex((old          )          => !logError(old));
      this.dropped++;
      if (i < 0 && !logError(row)) { return; }
      this.pending.splice(Math.max(0, i), 1);
    }
    this.pending.push(row);
    if (logError(row) || this.pending.length >= 32 || event === '进入后台') { void this.flush(); }
    else { this.schedule(); }
  }

          schedule()       {
    if (this.timer >= 0) { return; }
    this.timer = setTimeout(()       => {
      this.timer = -1;
      void this.flush();
    }, Math.max(1000, this.retryAt - Date.now()));
  }

          serial(task                     )                {
    const run = this.tail.then(task);
    this.tail = run.catch(()       => {});
    return run;
  }

          async scan(disk         )                   {
    const view = new LogView();
    const now = Date.now();
    for (const slot of [1, 0]) {
      const raw = await disk.read(slot);
      let clean = '';
      let processed = 0;
      const seen = new Set        ();
      for (const line of raw.split('\n')) {
        if (++processed % 500 === 0) { await new Promise      ((resolve)       => { setTimeout(resolve, 0); }); }
        if (!line) { continue; }
        try {
          const row = JSON.parse(line)            ;
          if (!validRow(row)) { this.damaged++; continue; }
          if (now - row[0] > week) { continue; }
          const key = row[2] + '/' + row[3];
          if (seen.has(key)) { continue; }
          seen.add(key);
          clean += JSON.stringify(row) + '\n';
          view.rows.push(row);
          if (logError(row)) { view.errors++; }
          if (events[row[5]] === '日志丢弃') { view.lost += row[8]; }
        } catch (_) { this.damaged++; }
      }
      if (clean !== raw) { await disk.replace(slot, clean); }
      if (slot === 0) { this.size = clean.length; }
      view.bytes += clean.length;
    }
    view.damaged = this.damaged;
    this.lastPrune = now;
    return view;
  }

          async write(disk         , epoch        )                {
    if (epoch !== this.generation) { return; }
    if (this.size < 0 || Date.now() - this.lastPrune > 86400000) { await this.scan(disk); }
    if (epoch !== this.generation) { return; }
    if (this.dropped > 0) {
      if (this.pending.length === 256) {
        const ordinary = this.pending.findIndex((r          )          => !logError(r));
        this.pending.splice(Math.max(0, ordinary), 1);
        this.dropped++;
      }
      const count = this.dropped;
      this.dropped = 0;
      this.record('日志丢弃', '记录缺失', count);
    }
    const rows = this.pending;
    this.pending = [];
    if (!rows.length) { return; }
    // 数字数组序列化后全是 ASCII，字符数就是 UTF-8 字节数。
    const body = rows.map((r          )         => JSON.stringify(r)).join('\n') + '\n';
    try {
      if (this.size + body.length > LOG_LIMIT) { await disk.rotate(); this.size = 0; }
      await disk.append(body);
      this.size += body.length;
    } catch (_) {
      this.size = -1;
      if (epoch === this.generation) {
        this.pending = rows.concat(this.pending);
        while (this.pending.length > 256) {
          const ordinary = this.pending.findIndex((r          )          => !logError(r));
          this.pending.splice(Math.max(0, ordinary), 1);
          this.dropped++;
        }
      }
      throw new Error('日志写入失败');
    }
  }

  async flush()                {
    const disk = this.disk;
    if (!disk || this.flushing) { return; }
    if (Date.now() < this.retryAt) { this.schedule(); return; }
    this.flushing = true;
    const epoch = this.generation;
    try { await this.serial(()                => this.write(disk, epoch)); }
    catch (_) { this.retryAt = Date.now() + 5000; }
    finally {
      this.flushing = false;
      if (this.pending.length || this.dropped) { this.schedule(); }
    }
  }

  async view()                   {
    const disk = this.disk;
    let view = new LogView();
    const epoch = this.generation;
    if (disk) {
      await this.serial(async ()                => {
        await this.write(disk, epoch);
        if (epoch === this.generation) { view = await this.scan(disk); }
      });
    }
    return epoch === this.generation ? view : new LogView();
  }

  async clear()                {
    const disk = this.disk;
    this.generation++;
    this.pending = [];
    this.dropped = 0;
    this.retryAt = 0;
    if (disk) {
      await this.serial(async ()                => {
        await disk.replace(1, '');
        await disk.replace(0, '');
        this.size = 0;
        this.damaged = 0;
      });
    }
  }
}

const diagnostics = new DiagnosticLog();

exports.logFeature = logFeature;
exports.logFormat = logFormat;
exports.logError = logError;
exports.logLine = logLine;
exports.logReport = logReport;
exports.revisionTag = revisionTag;
exports.LogView = LogView;
exports.LogOperation = LogOperation;
exports.DiagnosticLog = DiagnosticLog;
exports.LOG_LIMIT = LOG_LIMIT;
exports.diagnostics = diagnostics;
  };
  __factories["state/ExamSessionCore"] = function(__req, exports) {
/**
 * 考试会话状态机 — 1:1 移植自 Android QuizRepository 的考试段
 * （startExam / startExamByTypeCounts / toggleExamAnswer / submitExam / tickExam / summary）。
 */
const { Question, QuestionType, QuizBank, StudyQuestionResult, StudyRecord } = __req("../domain/Models");
const { hasStructuredAnswers, padUserAnswers, expectedAnswerText, isUserAnswerComplete, sanitizeQuestion } = __req("../importer/model/MultiBlankSupport");
const { QuestionCheckResult, evaluateQuestion, isAutoScoredQuestionType, resultToStudyQuestionResult } = __req("./AnswerJudge");
const { applyWrongAnswer, applyWrongRight } = __req("./WrongBookOps");
const { PracticeHost } = __req("./PracticeSessionCore");
const { practiceDisplayOptions, PracticeDisplayOption } = __req("./OptionShuffle");

class ExamSummary {
  total        ;
  answered        ;
  correct        ;
  durationSeconds        ;
  remainingSeconds        ;
  autoSubmitted         ;
  totalScore        ;
  earnedScore        ;
  constructor(total        , answered        , correct        , durationSeconds        ,
    remainingSeconds        , autoSubmitted         , totalScore        , earnedScore        ) {
    this.total = total;
    this.answered = answered;
    this.correct = correct;
    this.durationSeconds = durationSeconds;
    this.remainingSeconds = remainingSeconds;
    this.autoSubmitted = autoSubmitted;
    this.totalScore = totalScore;
    this.earnedScore = earnedScore;
  }
}

/** 交卷产物：成绩摘要 + 明细 + 学习记录（调用方入库） */
class ExamSubmitOutcome {
  summary             ;
  detailResults                       ;
  record             ;
}

function defaultExamTypeScores()                      {
  const scores = new Map                ();
  scores.set(QuestionType.SINGLE, 1.0);
  scores.set(QuestionType.MULTIPLE, 2.0);
  scores.set(QuestionType.JUDGE, 1.0);
  scores.set(QuestionType.BLANK, 2.0);
  scores.set(QuestionType.SHORT, 5.0);
  return scores;
}

function shuffled   (items     )      {
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

function coerceAtLeast(value        , min        )         {
  return Math.max(value, min);
}

class ExamSessionCore {
          host              ;
  questions             = [];
  index = 0;
  durationSeconds = 0;
  remainingSeconds = 0;
  finished = false;
  autoSubmitted = false;
  optionShuffleSeed = 0;
  optionShuffleSessionEnabled = false;
  answers                        = new Map                  ();
  typeScores                      = defaultExamTypeScores();
  /** 交卷后保存最近一次记录 id，供成绩页读取（Android 靠 submitExam 直接写 studyRecords） */
  lastRecord                     = null;

  constructor(host              ) {
    this.host = host;
  }

  displayOptionsAt(index        )                          {
    const question = this.questions[index];
    if (question === undefined) {
      return [];
    }
    return practiceDisplayOptions(question, this.optionShuffleSessionEnabled, this.optionShuffleSeed,
      `${question.id}#${index}`);
  }

          activeBank()                  {
    const banks = this.host.banks();
    const activeId = this.host.activeBankId();
    for (const bank of banks) {
      if (bank.id === activeId) {
        return bank;
      }
    }
    return banks.length > 0 ? banks[0] : null;
  }

          begin(questions            , durationMinutes        , typeScores                     )          {
    if (questions.length === 0) {
      return false;
    }
    this.questions = questions;
    const merged = defaultExamTypeScores();
    for (const key of typeScores.keys()) {
      merged.set(key, Math.max(0, typeScores.get(key)          ));
    }
    this.typeScores = merged;
    this.index = 0;
    this.durationSeconds = coerceAtLeast(durationMinutes, 1) * 60;
    this.remainingSeconds = this.durationSeconds;
    this.finished = false;
    this.autoSubmitted = false;
    this.optionShuffleSessionEnabled = this.examOptionShufflePrefEnabled;
    this.optionShuffleSeed = this.host.now();
    this.answers.clear();
    this.lastRecord = null;
    return true;
  }

  /** 考试选项打乱偏好由仓库注入（Android examOptionShuffleEnabled 字段） */
  examOptionShufflePrefEnabled = false;

  /** 按总题量开考（题源按题型过滤） */
  start(
    sourceQuestions            ,
    questionCount        ,
    durationMinutes        ,
    allowedTypes          ,
    typeScores                     ,
    randomize         ,
    objectiveTypes          
  )          {
    const selectedTypes = allowedTypes.length > 0 ? allowedTypes : objectiveTypes;
    const source = sourceQuestions.filter((question)          => selectedTypes.includes(question.type));
    if (source.length === 0) {
      return false;
    }
    const count = Math.min(Math.max(questionCount, 1), source.length);
    const picked = randomize ? shuffled(source).slice(0, count) : source.slice(0, count);
    return this.begin(picked, durationMinutes, typeScores);
  }

  /** 按题型数量开考（每题型独立抽取后整体打乱） */
  startByTypeCounts(
    sourceQuestions            ,
    typeCounts                     ,
    durationMinutes        ,
    typeScores                     
  )          {
    const picked             = [];
    for (const type of typeCounts.keys()) {
      const count = typeCounts.get(type)          ;
      if (count <= 0) {
        continue;
      }
      const pool = sourceQuestions.filter((question)          => question.type === type);
      picked.push(...shuffled(pool).slice(0, count));
    }
    if (picked.length === 0) {
      return false;
    }
    return this.begin(shuffled(picked), durationMinutes, typeScores);
  }

  reset()       {
    this.questions = [];
    this.index = 0;
    this.durationSeconds = 0;
    this.remainingSeconds = 0;
    this.finished = false;
    this.autoSubmitted = false;
    this.optionShuffleSessionEnabled = false;
    this.optionShuffleSeed = 0;
    this.typeScores = defaultExamTypeScores();
    this.answers.clear();
    this.lastRecord = null;
  }

  currentQuestion()                  {
    if (this.questions.length === 0) {
      return null;
    }
    this.index = Math.min(Math.max(this.index, 0), this.questions.length - 1);
    return this.questions[this.index];
  }

  nextQuestion()       {
    if (this.questions.length === 0) {
      return;
    }
    this.index = Math.min(this.index + 1, this.questions.length - 1);
  }

  previousQuestion()       {
    if (this.questions.length === 0) {
      return;
    }
    this.index = Math.max(this.index - 1, 0);
  }

  jumpToQuestion(index        )       {
    if (this.questions.length === 0) {
      return;
    }
    this.index = Math.min(Math.max(index, 0), this.questions.length - 1);
  }

  answerOf(question          )           {
    const value = this.answers.get(question.id);
    return value !== undefined ? value : [];
  }

  toggleAnswer(key        , multiple         )       {
    const question = this.currentQuestion();
    if (question === null) {
      return;
    }
    const current = this.answerOf(question);
    let updated          ;
    if (multiple) {
      updated = current.includes(key)
        ? current.filter((item)          => item !== key)
        : current.concat([key]);
    } else {
      updated = [key];
    }
    this.answers.set(question.id, updated);
  }

  updateTextAnswer(text        )       {
    const question = this.currentQuestion();
    if (question === null) {
      return;
    }
    const cleanAnswer = text.trim();
    if (cleanAnswer.length === 0) {
      this.answers.delete(question.id);
    } else {
      this.answers.set(question.id, [cleanAnswer]);
    }
  }

  updateBlankAnswer(index        , text        )       {
    const question = this.currentQuestion();
    if (question === null || !hasStructuredAnswers(question)) {
      return;
    }
    const count = question.blankAnswers.length;
    if (index < 0 || index >= count) {
      return;
    }
    const next = padUserAnswers(this.answerOf(question), count).slice();
    next[index] = text;
    if (!next.some((value)          => value.trim().length > 0)) {
      this.answers.delete(question.id);
    } else {
      this.answers.set(question.id, next);
    }
  }

  tick()       {
    if (this.finished || this.questions.length === 0) {
      return;
    }
    if (this.remainingSeconds > 0) {
      this.remainingSeconds -= 1;
    }
    if (this.remainingSeconds <= 0 && !this.finished) {
      this.submit(true);
    }
  }

  isAnswered(question          )          {
    return isUserAnswerComplete(question, this.answerOf(question));
  }

  answeredCount()         {
    let count = 0;
    for (const question of this.questions) {
      if (this.isAnswered(question)) {
        count += 1;
      }
    }
    return count;
  }

  scoreForQuestion(question          )         {
    if (question.score !== null && isFinite(question.score)) {
      return question.score;
    }
    const value = this.typeScores.get(question.type);
    if (value !== undefined) {
      return value;
    }
    const fallback = defaultExamTypeScores().get(question.type);
    return fallback !== undefined ? fallback : 1.0;
  }

  evaluate(question          )                      {
    return evaluateQuestion(question, this.answerOf(question));
  }

  correctCount()         {
    let count = 0;
    for (const question of this.questions) {
      const result = this.evaluate(question);
      if (result.autoScored && result.correct) {
        count += 1;
      }
    }
    return count;
  }

  totalScore()         {
    let total = 0;
    for (const question of this.questions) {
      if (isAutoScoredQuestionType(question.type)) {
        total += this.scoreForQuestion(question);
      }
    }
    return total;
  }

  earnedScore()         {
    let earned = 0;
    for (const question of this.questions) {
      const result = this.evaluate(question);
      if (result.autoScored && result.correct) {
        earned += this.scoreForQuestion(question);
      }
    }
    return earned;
  }

  summary()              {
    return new ExamSummary(this.questions.length, this.answeredCount(), this.correctCount(),
      this.durationSeconds, this.remainingSeconds, this.autoSubmitted, this.totalScore(), this.earnedScore());
  }

  submit(autoSubmitted         )                           {
    if (this.questions.length === 0 || this.finished) {
      return null;
    }
    this.finished = true;
    this.autoSubmitted = autoSubmitted;
    const now = this.host.now();
    const bank = this.activeBank();
    const usedSeconds = this.durationSeconds - this.remainingSeconds;
    const detailResults                        = [];
    for (const question of this.questions) {
      const result = this.evaluate(question);
      const maxScore = this.scoreForQuestion(question);
      detailResults.push(resultToStudyQuestionResult(result,
        bank !== null ? bank.id : null, bank !== null ? bank.name : null,
        result.autoScored ? (result.correct ? maxScore : 0) : null,
        result.autoScored ? maxScore : null));
    }
    const summary = this.summary();
    const record = new StudyRecord(`exam_${now}`,
      bank !== null ? bank.name : '未命名题库', '考试', '原生考试',
      summary.total, summary.correct, now);
    record.bankId = bank !== null ? bank.id : null;
    record.durationSeconds = usedSeconds;
    record.autoSubmitted = autoSubmitted;
    record.startedAt = now - usedSeconds * 1000;
    record.earnedScore = summary.earnedScore;
    record.totalScore = summary.totalScore;
    record.questionResults = detailResults;
    for (let i = 0; i < this.questions.length; i++) {
      const question = this.questions[i];
      const result = this.evaluate(question);
      if (result.autoScored && result.correct) {
        applyWrongRight(this.host.wrongBook(), bank, question, now);
      } else if (result.autoScored) {
        applyWrongAnswer(this.host.wrongBook(), bank, question, result.userAnswer, '考试', now);
      }
    }
    this.host.addRecord(record);
    this.lastRecord = record;
    this.host.persist('交卷');
    const outcome = new ExamSubmitOutcome();
    outcome.summary = summary;
    outcome.detailResults = detailResults;
    outcome.record = record;
    return outcome;
  }
}

exports.defaultExamTypeScores = defaultExamTypeScores;
exports.ExamSummary = ExamSummary;
exports.ExamSubmitOutcome = ExamSubmitOutcome;
exports.ExamSessionCore = ExamSessionCore;
  };
  __factories["state/JudgeResultRepair"] = function(__req, exports) {
const { Question, QuestionType, StudyQuestionResult, StudyRecord, WrongQuestionEntry, parseStudyRecord } = __req("../domain/Models");
const { evaluateQuestion } = __req("./AnswerJudge");

function isLocalGradingSource(source        )          {
  return source === '练习' || source === '考试' || source === '错题练习' ||
    source === '收藏练习' || source === '今日复习';
}

function isLegacyJudgeMisgrade(question          , answer          )          {
  return question.type === QuestionType.JUDGE && question.answer.length === 1 && answer.length === 1 &&
    question.answer[0] !== answer[0].trim() && evaluateQuestion(question, answer).correct;
}

function repairResult(result                     )          {
  if (result.correct || !result.autoScored ||
    (result.answerText.length > 0 && result.answerText !== result.question.answer.join(' / ')) ||
    !isLegacyJudgeMisgrade(result.question, result.userAnswer)) {
    return false;
  }
  result.correct = true;
  return true;
}

function repairJudgeRecord(record             )          {
  if (!isLocalGradingSource(record.source)) {
    return false;
  }
  let repaired = 0;
  let scoreDelta = 0;
  for (const result of record.questionResults) {
    if (!repairResult(result)) {
      continue;
    }
    repaired += 1;
    if (result.maxScore !== null) {
      scoreDelta += result.maxScore - (result.earnedScore ?? 0);
      result.earnedScore = result.maxScore;
    }
  }
  if (repaired === 0) {
    return false;
  }
  record.correct = Math.min(record.total, record.correct + repaired);
  if (record.earnedScore !== null) {
    record.earnedScore += scoreDelta;
  }
  return true;
}

function repairJudgeSnapshot(snapshot                        )          {
  const data = snapshot['results'];
  if (snapshot['version'] !== 1 || typeof data !== 'object' || data === null || Array.isArray(data)) {
    return false;
  }
  const record = parseStudyRecord(data);
  if (record === null) {
    return false;
  }
  const rows = (data                          )['questionResults']                            ;
  if (!Array.isArray(rows) || rows.length !== record.questionResults.length) { return false; }
  let repaired = false;
  for (let i = 0; i < rows.length; i++) {
    if (repairResult(record.questionResults[i])) {
      // 不重新编码整场记录，保留练习专用的改答草稿和判题前状态。
      rows[i]['correct'] = true;
      repaired = true;
    }
  }
  return repaired;
}

/** 返回 true 表示该条目修正后已无错答。 */
function repairJudgeWrongEntry(entry                    )          {
  if (entry.lastWrongJudgeRepaired || !isLocalGradingSource(entry.source) ||
    !Number.isInteger(entry.wrongCount) || entry.wrongCount < 1 ||
    (entry.rightCount > 0 && (entry.lastCorrectAt === null || entry.lastCorrectAt >= entry.lastWrongAt)) ||
    !isLegacyJudgeMisgrade(entry.question, entry.lastAnswer)) {
    return false;
  }
  // ponytail: 旧错题本只有最近一次错答。学习记录无法确认此前错答是否仍计入此条目。
  entry.wrongCount -= 1;
  entry.lastWrongJudgeRepaired = true;
  return entry.wrongCount === 0;
}

exports.repairJudgeRecord = repairJudgeRecord;
exports.repairJudgeSnapshot = repairJudgeSnapshot;
exports.repairJudgeWrongEntry = repairJudgeWrongEntry;
  };
  __factories["state/LatexDisplayFormatter"] = function(__req, exports) {
/**
 * UI-only LaTeX 文本展示格式化器（纯逻辑，ArkTS 兼容 TS 子集）。
 *
 * 保持存储的题库原文与 AI 缓存不变，仅在渲染时将常见 LaTeX 公式转换为
 * 可读 Unicode 数学排版，同时保护行内代码、货币金额与 snake_case 标识符。
 */

                                  
                
              
                  
                   
 

                           
                  
                    
 

const ESC_LBRACE = '\uE001';
const ESC_RBRACE = '\uE002';
const ESC_DOLLAR = '\uE003';
const ESC_BACKSLASH = '\uE004';

const SYMBOL_COMMANDS                      = new Map                ([
  // 小写希腊字母
  ['alpha', 'α'], ['beta', 'β'], ['gamma', 'γ'], ['delta', 'δ'],
  ['epsilon', 'ε'], ['varepsilon', 'ε'], ['zeta', 'ζ'], ['eta', 'η'],
  ['theta', 'θ'], ['vartheta', 'ϑ'], ['iota', 'ι'], ['kappa', 'κ'],
  ['lambda', 'λ'], ['mu', 'μ'], ['nu', 'ν'], ['xi', 'ξ'],
  ['pi', 'π'], ['varpi', 'ϖ'], ['rho', 'ρ'], ['varrho', 'ϱ'],
  ['sigma', 'σ'], ['varsigma', 'ς'], ['tau', 'τ'], ['upsilon', 'υ'],
  ['phi', 'φ'], ['varphi', 'ϕ'], ['chi', 'χ'], ['psi', 'ψ'], ['omega', 'ω'],
  // 大写希腊字母
  ['Gamma', 'Γ'], ['Delta', 'Δ'], ['Theta', 'Θ'], ['Lambda', 'Λ'],
  ['Xi', 'Ξ'], ['Pi', 'Π'], ['Sigma', 'Σ'], ['Upsilon', 'Υ'],
  ['Phi', 'Φ'], ['Psi', 'Ψ'], ['Omega', 'Ω'],
  // 关系与比较
  ['leq', '≤'], ['le', '≤'], ['leqslant', '≤'],
  ['geq', '≥'], ['ge', '≥'], ['geqslant', '≥'],
  ['neq', '≠'], ['ne', '≠'], ['approx', '≈'], ['sim', '~'],
  ['simeq', '≃'], ['cong', '≅'], ['equiv', '≡'], ['propto', '∝'],
  ['ll', '≪'], ['gg', '≫'], ['nless', '≮'], ['ngtr', '≯'],
  // 运算符
  ['times', '×'], ['cdot', '·'], ['ast', '*'], ['star', '⋆'],
  ['div', '÷'], ['pm', '±'], ['mp', '∓'], ['circ', '∘'], ['bullet', '•'],
  ['oplus', '⊕'], ['otimes', '⊗'],
  // 箭头
  ['to', '→'], ['rightarrow', '→'], ['longrightarrow', '→'],
  ['leftarrow', '←'], ['longleftarrow', '←'], ['leftrightarrow', '↔'],
  ['Rightarrow', '⇒'], ['implies', '⇒'], ['Leftarrow', '⇐'],
  ['Leftrightarrow', '⇔'], ['iff', '⇔'], ['mapsto', '↦'],
  ['uparrow', '↑'], ['downarrow', '↓'], ['updownarrow', '↕'],
  // 常量、微积分、集合与逻辑
  ['infty', '∞'], ['sum', '∑'], ['prod', '∏'],
  ['int', '∫'], ['iint', '∬'], ['iiint', '∭'], ['oint', '∮'],
  ['partial', '∂'], ['nabla', '∇'],
  ['forall', '∀'], ['exists', '∃'], ['nexists', '∄'],
  ['in', '∈'], ['notin', '∉'], ['ni', '∋'],
  ['subset', '⊂'], ['subseteq', '⊆'], ['supset', '⊃'], ['supseteq', '⊇'],
  ['cup', '∪'], ['cap', '∩'], ['setminus', '∖'], ['emptyset', '∅'], ['varnothing', '∅'],
  ['neg', '¬'], ['lnot', '¬'], ['land', '∧'], ['wedge', '∧'], ['lor', '∨'], ['vee', '∨'],
  ['because', '∵'], ['therefore', '∴'],
  ['angle', '∠'], ['perp', '⊥'], ['parallel', '∥'], ['triangle', '△'],
  ['degree', '°'], ['prime', '′'], ['hbar', 'ℏ'], ['ell', 'ℓ'], ['aleph', 'ℵ'],
  ['cdots', '⋯'], ['ldots', '…'], ['dots', '…'], ['vdots', '⋮'], ['ddots', '⋱'],
  ['mid', '|'], ['vert', '|'], ['Vert', '‖'],
  ['langle', '⟨'], ['rangle', '⟩'], ['lfloor', '⌊'], ['rfloor', '⌋'], ['lceil', '⌈'], ['rceil', '⌉'],
  ['quad', ' '], ['qquad', '  '], ['checkmark', '✓'], ['Re', 'Re'], ['Im', 'Im']
]);

const FUNCTION_COMMANDS              = new Set        ([
  'sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'arcsin', 'arccos', 'arctan',
  'sinh', 'cosh', 'tanh', 'log', 'ln', 'lg', 'exp', 'lim', 'limsup', 'liminf',
  'sup', 'inf', 'max', 'min', 'arg', 'det', 'dim', 'gcd', 'lcm', 'deg', 'mod',
  'bmod', 'pmod', 'Pr', 'Var', 'Cov', 'E', 'P'
]);

const NOISE_COMMANDS              = new Set        ([
  'left', 'right', 'big', 'Big', 'bigg', 'Bigg',
  'bigl', 'bigr', 'Bigl', 'Bigr', 'biggl', 'biggr', 'Biggl', 'Biggr',
  'bigm', 'Bigm', 'limits', 'nolimits', 'displaystyle', 'textstyle',
  'scriptstyle', 'scriptscriptstyle', 'rm', 'bf', 'it', 'sf', 'tt', 'sl',
  'tiny', 'scriptsize', 'footnotesize', 'small', 'normalsize', 'large', 'Large', 'LARGE', 'huge', 'Huge',
  'relax', 'hspace', 'vspace', 'phantom', 'vphantom', 'hphantom'
]);

const UNWRAP_TEXT_COMMANDS              = new Set        ([
  'text', 'textbf', 'textit', 'textrm', 'textsf', 'texttt', 'textup', 'textnormal',
  'mathrm', 'mathbf', 'mathit', 'mathsf', 'mathtt', 'mathcal', 'mathscr', 'mathfrak',
  'operatorname', 'mbox', 'boldsymbol', 'bm', 'boxed', 'underline', 'substack'
]);

const BLACKBOARD_BOLD_MAP                      = new Map                ([
  ['R', 'ℝ'], ['N', 'ℕ'], ['Z', 'ℤ'], ['Q', 'ℚ'], ['C', 'ℂ'], ['E', '𝔼'], ['P', 'ℙ']
]);

const ACCENT_COMBINE_MAP                      = new Map                ([
  ['bar', '\u0304'], ['overline', '\u0304'], ['widebar', '\u0304'],
  ['hat', '\u0302'], ['widehat', '\u0302'],
  ['tilde', '\u0303'], ['widetilde', '\u0303'],
  ['vec', '\u20D7'], ['overrightarrow', '\u20D7'],
  ['dot', '\u0307'], ['ddot', '\u0308']
]);

const SUPERSCRIPT_MAP                      = new Map                ([
  ['0', '⁰'], ['1', '¹'], ['2', '²'], ['3', '³'], ['4', '⁴'],
  ['5', '⁵'], ['6', '⁶'], ['7', '⁷'], ['8', '⁸'], ['9', '⁹'],
  ['+', '⁺'], ['-', '⁻'], ['=', '⁼'], ['(', '⁽'], [')', '⁾'],
  ['n', 'ⁿ'], ['i', 'ⁱ']
]);

const SUBSCRIPT_MAP                      = new Map                ([
  ['0', '₀'], ['1', '₁'], ['2', '₂'], ['3', '₃'], ['4', '₄'],
  ['5', '₅'], ['6', '₆'], ['7', '₇'], ['8', '₈'], ['9', '₉'],
  ['+', '₊'], ['-', '₋'], ['=', '₌'], ['(', '₍'], [')', '₎'],
  ['a', 'ₐ'], ['e', 'ₑ'], ['h', 'ₕ'], ['i', 'ᵢ'], ['j', 'ⱼ'],
  ['k', 'ₖ'], ['l', 'ₗ'], ['m', 'ₘ'], ['n', 'ₙ'], ['o', 'ₒ'],
  ['p', 'ₚ'], ['r', 'ᵣ'], ['s', 'ₛ'], ['t', 'ₜ'], ['u', 'ᵤ'],
  ['v', 'ᵥ'], ['x', 'ₓ']
]);

function isEscaped(text        , index        )          {
  let slashes = 0;
  for (let i = index - 1; i >= 0 && text[i] === '\\'; i--) {
    slashes++;
  }
  return slashes % 2 === 1;
}

function isDigitChar(ch        )          {
  return ch >= '0' && ch <= '9';
}

function isWordOrDigit(ch        )          {
  return (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || (ch >= '0' && ch <= '9') || ch === '_';
}

function containsCjk(text        )          {
  return /[\u4e00-\u9fff]/.test(text);
}

function looksLikeCurrencyPair(content        , afterClose        )          {
  if (afterClose.length > 0 && isDigitChar(afterClose)) {
    return true;
  }
  const hasLatexOrMathOp = /[\\=<>^_+\-*/]/.test(content);
  if (!hasLatexOrMathOp && containsCjk(content)) {
    return true;
  }
  if (/^\s*\d+(?:[.,]\d+)?(?:\s|$)/.test(content) && !hasLatexOrMathOp) {
    return true;
  }
  if ((/^\s/.test(content) || /\s$/.test(content)) && !hasLatexOrMathOp && !/^[A-Za-z0-9]$/.test(content.trim())) {
    return true;
  }
  return false;
}

/**
 * 扫描字符串指定起点是否为行内/行间公式定界符（$...$、$$...$$、\(...\)、\[...\]）。
 * 会跳过转义定界符及美元货币误判。
 */
function matchInlineMathAt(text        , start        )                         {
  if (start < 0 || start >= text.length) {
    return null;
  }
  if (text[start] === '$' && !isEscaped(text, start)) {
    if (text.startsWith('$$', start)) {
      let i = start + 2;
      while (i < text.length - 1) {
        if (text[i] === '$' && text[i + 1] === '$' && !isEscaped(text, i)) {
          const content = text.slice(start + 2, i);
          if (content.trim().length > 0) {
            return { start, end: i + 2, content, display: true };
          }
          return null;
        }
        i++;
      }
      return null;
    }
    let i = start + 1;
    while (i < text.length) {
      const ch = text[i];
      if (ch === '\n' || ch === '\r') {
        return null;
      }
      if (ch === '$' && !isEscaped(text, i)) {
        const content = text.slice(start + 1, i);
        if (content.trim().length === 0) {
          return null;
        }
        const after = i + 1 < text.length ? text[i + 1] : '';
        if (looksLikeCurrencyPair(content, after)) {
          return null;
        }
        return { start, end: i + 1, content, display: false };
      }
      i++;
    }
    return null;
  }
  if (text[start] === '\\' && !isEscaped(text, start)) {
    if (text.startsWith('\\(', start)) {
      const close = findClosingDelim(text, start + 2, '\\)', false);
      if (close >= 0) {
        return { start, end: close + 2, content: text.slice(start + 2, close), display: false };
      }
      return null;
    }
    if (text.startsWith('\\[', start)) {
      const close = findClosingDelim(text, start + 2, '\\]', true);
      if (close >= 0) {
        return { start, end: close + 2, content: text.slice(start + 2, close), display: true };
      }
      return null;
    }
  }
  return null;
}

function findClosingDelim(text        , from        , closeToken        , allowNewline         )         {
  let i = from;
  while (i <= text.length - closeToken.length) {
    if (!allowNewline && (text[i] === '\n' || text[i] === '\r')) {
      return -1;
    }
    if (text.startsWith(closeToken, i) && !isEscaped(text, i)) {
      const inner = text.slice(from, i);
      return inner.trim().length > 0 ? i : -1;
    }
    i++;
  }
  return -1;
}

function skipWhitespace(text        , startIndex        )         {
  let index = startIndex;
  while (index < text.length && /\s/.test(text[index])) {
    index++;
  }
  return index;
}

function skipOptionalBracket(text        , startIndex        )         {
  if (startIndex >= text.length || text[startIndex] !== '[') {
    return startIndex;
  }
  let depth = 0;
  let index = startIndex;
  while (index < text.length) {
    if (text[index] === '\\' && index + 1 < text.length) {
      index += 2;
      continue;
    }
    if (text[index] === '[') {
      depth++;
    } else if (text[index] === ']') {
      depth--;
      if (depth === 0) {
        return index + 1;
      }
    }
    index++;
  }
  return startIndex;
}

function readOptionalBracket(text        , startIndex        )                         {
  if (startIndex >= text.length || text[startIndex] !== '[') {
    return null;
  }
  let depth = 0;
  let content = '';
  let index = startIndex;
  while (index < text.length) {
    const ch = text[index];
    if (ch === '\\' && index + 1 < text.length) {
      if (depth > 0) {
        content += ch + text[index + 1];
      }
      index += 2;
      continue;
    }
    if (ch === '[') {
      if (depth > 0) {
        content += ch;
      }
      depth++;
    } else if (ch === ']') {
      depth--;
      if (depth === 0) {
        return { content, nextIndex: index + 1 };
      }
      if (depth > 0) {
        content += ch;
      }
    } else if (depth > 0) {
      content += ch;
    }
    index++;
  }
  return null;
}

function readBraceContent(text        , startIndex        )                         {
  if (startIndex >= text.length || text[startIndex] !== '{') {
    return null;
  }
  let depth = 0;
  let content = '';
  let index = startIndex;
  while (index < text.length) {
    const ch = text[index];
    if (ch === '\\' && index + 1 < text.length) {
      if (depth > 0) {
        content += ch + text[index + 1];
      }
      index += 2;
      continue;
    }
    if (ch === '{') {
      if (depth > 0) {
        content += ch;
      }
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        return { content, nextIndex: index + 1 };
      }
      if (depth > 0) {
        content += ch;
      }
    } else if (depth > 0) {
      content += ch;
    }
    index++;
  }
  return null;
}

function readLatexArg(text        , startIndex        )                         {
  const pos = skipWhitespace(text, startIndex);
  if (pos >= text.length) {
    return null;
  }
  if (text[pos] === '{') {
    return readBraceContent(text, pos);
  }
  if (text[pos] === '\\') {
    let end = pos + 1;
    while (end < text.length && /[A-Za-z]/.test(text[end])) {
      end++;
    }
    if (end === pos + 1 && end < text.length) {
      end++;
    }
    return { content: text.slice(pos, end), nextIndex: end };
  }
  return { content: text[pos], nextIndex: pos + 1 };
}

function splitTopLevelRows(content        )           {
  const rows           = [];
  let current = '';
  let index = 0;
  while (index < content.length) {
    if (content[index] === '\\' && index + 1 < content.length && content[index + 1] === '\\') {
      rows.push(current);
      current = '';
      index += 2;
      if (index < content.length && content[index] === '[') {
        index = skipOptionalBracket(content, index);
      }
      continue;
    }
    current += content[index];
    index++;
  }
  rows.push(current);
  return rows;
}

function splitTopLevelAmpersand(row        )           {
  const parts           = [];
  let current = '';
  let braceDepth = 0;
  let bracketDepth = 0;
  let index = 0;
  while (index < row.length) {
    const ch = row[index];
    if (ch === '\\') {
      current += ch;
      if (index + 1 < row.length) {
        current += row[index + 1];
        index += 2;
        continue;
      }
    } else if (ch === '{') {
      braceDepth++;
      current += ch;
    } else if (ch === '}') {
      if (braceDepth > 0) {
        braceDepth--;
      }
      current += ch;
    } else if (ch === '[') {
      bracketDepth++;
      current += ch;
    } else if (ch === ']') {
      if (bracketDepth > 0) {
        bracketDepth--;
      }
      current += ch;
    } else if (ch === '&' && braceDepth === 0 && bracketDepth === 0) {
      parts.push(current);
      current = '';
    } else {
      current += ch;
    }
    index++;
  }
  parts.push(current);
  return parts;
}

function cleanCasesCell(text        )         {
  return text.trim().replace(/[,，;；]+$/, '').trim();
}

function formatCasesEnvironment(content        )         {
  const rows = splitTopLevelRows(content).map((r        )         => r.trim()).filter((r        )          => r.length > 0);
  if (rows.length === 0) {
    return '';
  }
  const formattedRows           = [];
  for (const row of rows) {
    const columns = splitTopLevelAmpersand(row)
      .map((c        )         => cleanCasesCell(formatLatexMathExpr(c.trim())))
      .filter((c        )          => c.length > 0);
    if (columns.length === 1) {
      formattedRows.push(columns[0]);
    } else if (columns.length > 1) {
      const value = columns[0];
      const condition = columns.slice(1).join('，');
      formattedRows.push(condition.trim().length === 0 ? value : `${value}（${condition}）`);
    }
  }
  return formattedRows.join('；');
}

function formatAlignedEnvironment(content        )         {
  const rows = splitTopLevelRows(content).map((r        )         => r.trim()).filter((r        )          => r.length > 0);
  if (rows.length === 0) {
    return '';
  }
  const out           = [];
  for (const row of rows) {
    const cols = splitTopLevelAmpersand(row)
      .map((c        )         => formatLatexMathExpr(c.trim()))
      .filter((c        )          => c.length > 0);
    if (cols.length > 0) {
      out.push(cols.join(' '));
    }
  }
  return out.join('\n');
}

function formatMatrixEnvironment(env        , content        )         {
  const rows = splitTopLevelRows(content).map((r        )         => r.trim()).filter((r        )          => r.length > 0);
  const formattedRows           = [];
  for (const row of rows) {
    const cols = splitTopLevelAmpersand(row).map((c        )         => formatLatexMathExpr(c.trim()));
    formattedRows.push(cols.join(', '));
  }
  const inner = formattedRows.join('; ');
  if (env === 'pmatrix') {
    return `(${inner})`;
  }
  if (env === 'bmatrix') {
    return `[${inner}]`;
  }
  if (env === 'Bmatrix') {
    return `${ESC_LBRACE}${inner}${ESC_RBRACE}`;
  }
  if (env === 'vmatrix') {
    return `|${inner}|`;
  }
  if (env === 'Vmatrix') {
    return `‖${inner}‖`;
  }
  return `[${inner}]`;
}

function convertLatexEnvironments(text        )         {
  return text.replace(/\\begin\{([A-Za-z*]+)\}([\s\S]*?)\\end\{\1\}/g, (_full        , env        , body        )         => {
    if (env === 'cases' || env === 'dcases') {
      return formatCasesEnvironment(body);
    }
    if (env === 'aligned' || env === 'align' || env === 'align*' || env === 'gather' || env === 'gather*' ||
      env === 'eqnarray' || env === 'eqnarray*' || env === 'split') {
      return formatAlignedEnvironment(body);
    }
    if (env === 'pmatrix' || env === 'bmatrix' || env === 'Bmatrix' || env === 'vmatrix' || env === 'Vmatrix' ||
      env === 'matrix' || env === 'smallmatrix') {
      return formatMatrixEnvironment(env, body);
    }
    return formatLatexMathExpr(body.trim());
  });
}

function isWrappedAtom(part        )          {
  if (!part.startsWith('(')) {
    return false;
  }
  let depth = 0;
  for (let i = 0; i < part.length; i++) {
    if (part[i] === '(') {
      depth++;
    } else if (part[i] === ')') {
      depth--;
      if (depth === 0) {
        if (i === part.length - 1) {
          return true;
        }
        return /^[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼ⁿⁱ]+$/.test(part.slice(i + 1));
      }
    }
  }
  return false;
}

function wrapFractionPart(part        )         {
  const trimmed = part.trim();
  const simple = /^[A-Za-z0-9.πθαβγδλμσωΓΔΘΛΞΠΣΥΦΨΩ∞εζηικξρστυφχψ²³⁰¹⁴⁵⁶⁷⁸⁹₀-₉ₐₑₕᵢⱼₖₗₘₙₒₚᵣₛₜᵤᵥₓ]+$/;
  return simple.test(trimmed) || isWrappedAtom(trimmed) ? trimmed : `(${trimmed})`;
}

function formatFraction(numerator        , denominator        )         {
  return `${wrapFractionPart(numerator)}/${wrapFractionPart(denominator)}`;
}

function isSingleVisualBase(text        )          {
  const chars = Array.from(text);
  return chars.length === 1 && !/\s/.test(chars[0]);
}

function convertStructuredCommands(text        )         {
  let out = '';
  let index = 0;
  while (index < text.length) {
    if (text[index] !== '\\') {
      out += text[index];
      index++;
      continue;
    }
    // 保留双反斜杠（行内换行或其余符号在别处处理）
    if (index + 1 < text.length && text[index + 1] === '\\') {
      out += '\\\\';
      index += 2;
      continue;
    }
    let nameEnd = index + 1;
    while (nameEnd < text.length && /[A-Za-z]/.test(text[nameEnd])) {
      nameEnd++;
    }
    const cmd = text.slice(index + 1, nameEnd);
    if (cmd.length === 0) {
      // 单符号转义
      if (index + 1 < text.length) {
        out += text.slice(index, index + 2);
        index += 2;
      } else {
        out += '\\';
        index++;
      }
      continue;
    }
    if (cmd === 'frac' || cmd === 'dfrac' || cmd === 'tfrac' || cmd === 'cfrac') {
      const num = readLatexArg(text, nameEnd);
      const den = num !== null ? readLatexArg(text, num.nextIndex) : null;
      if (num !== null && den !== null) {
        out += formatFraction(formatLatexMathExpr(num.content.trim()), formatLatexMathExpr(den.content.trim()));
        index = den.nextIndex;
        continue;
      }
    } else if (cmd === 'binom' || cmd === 'tbinom' || cmd === 'dbinom') {
      const nArg = readLatexArg(text, nameEnd);
      const kArg = nArg !== null ? readLatexArg(text, nArg.nextIndex) : null;
      if (nArg !== null && kArg !== null) {
        out += `C(${formatLatexMathExpr(nArg.content.trim())}, ${formatLatexMathExpr(kArg.content.trim())})`;
        index = kArg.nextIndex;
        continue;
      }
    } else if (cmd === 'sqrt') {
      const degree = readOptionalBracket(text, skipWhitespace(text, nameEnd));
      const argStart = degree !== null ? degree.nextIndex : nameEnd;
      const radicand = readLatexArg(text, argStart);
      if (radicand !== null) {
        const inner = formatLatexMathExpr(radicand.content.trim());
        const degText = degree !== null ? formatLatexMathExpr(degree.content.trim()) : '';
        if (degText === '3') {
          out += `∛(${inner})`;
        } else if (degText === '4') {
          out += `∜(${inner})`;
        } else if (degText.length > 0) {
          out += `${degText}√(${inner})`;
        } else {
          out += `√(${inner})`;
        }
        index = radicand.nextIndex;
        continue;
      }
    } else if (cmd === 'mathbb') {
      const arg = readLatexArg(text, nameEnd);
      if (arg !== null) {
        const trimmed = arg.content.trim();
        let mapped = '';
        let allMapped = trimmed.length > 0;
        for (const ch of trimmed) {
          const hit = BLACKBOARD_BOLD_MAP.get(ch);
          if (hit !== undefined) {
            mapped += hit;
          } else {
            allMapped = false;
            break;
          }
        }
        out += allMapped ? mapped : formatLatexMathExpr(trimmed);
        index = arg.nextIndex;
        continue;
      }
    } else if (UNWRAP_TEXT_COMMANDS.has(cmd)) {
      const arg = readBraceContent(text, skipWhitespace(text, nameEnd));
      if (arg !== null) {
        if (cmd.startsWith('text') || cmd === 'mbox') {
          out += arg.content;
        } else {
          out += formatLatexMathExpr(arg.content);
        }
        index = arg.nextIndex;
        continue;
      }
    } else if (cmd === 'color' || cmd === 'textcolor') {
      const first = readBraceContent(text, skipWhitespace(text, nameEnd));
      if (first !== null) {
        if (cmd === 'textcolor') {
          const second = readBraceContent(text, skipWhitespace(text, first.nextIndex));
          if (second !== null) {
            out += formatLatexMathExpr(second.content);
            index = second.nextIndex;
            continue;
          }
        }
        index = first.nextIndex;
        continue;
      }
    } else {
      const accent = ACCENT_COMBINE_MAP.get(cmd);
      if (accent !== undefined) {
        const arg = readLatexArg(text, nameEnd);
        if (arg !== null) {
          const inner = formatLatexMathExpr(arg.content.trim());
          if (isSingleVisualBase(inner)) {
            out += inner + accent;
          } else if (cmd === 'vec' || cmd === 'overrightarrow') {
            out += `vec(${inner})`;
          } else if (cmd === 'overline' || cmd === 'bar' || cmd === 'widebar') {
            out += `(${inner})\u0304`;
          } else {
            out += `${cmd}(${inner})`;
          }
          index = arg.nextIndex;
          continue;
        }
      }
    }
    out += text.slice(index, nameEnd);
    index = nameEnd;
  }
  return out;
}

function replaceCommands(text        )         {
  // 先处理 \not 组合否定
  let working = text
    .replace(/\\not\s*=/g, '≠')
    .replace(/\\not\s*\\in\b/g, '∉')
    .replace(/\\not\s*\\equiv\b/g, '≢')
    .replace(/\\not\s*\\subset\b/g, '⊄')
    .replace(/\\not\s*\\subseteq\b/g, '⊈')
    .replace(/\\left\s*\./g, '')
    .replace(/\\right\s*\./g, '')
    .replace(/\\\\/g, '\n');

  working = working.replace(/\\([A-Za-z]+|[^A-Za-z\s])/g, (full        , token        )         => {
    if (token.length === 1 && !/[A-Za-z]/.test(token)) {
      if (token === '%') { return '%'; }
      if (token === '$') { return ESC_DOLLAR; }
      if (token === '_') { return '_'; }
      if (token === '&') { return '&'; }
      if (token === '#') { return '#'; }
      if (token === '{') { return ESC_LBRACE; }
      if (token === '}') { return ESC_RBRACE; }
      if (token === '|') { return '‖'; }
      if (token === ',' || token === ';' || token === ':') { return ' '; }
      if (token === '!') { return ''; }
      return full;
    }
    const sym = SYMBOL_COMMANDS.get(token);
    if (sym !== undefined) {
      return sym;
    }
    if (FUNCTION_COMMANDS.has(token)) {
      return token;
    }
    if (NOISE_COMMANDS.has(token)) {
      return '';
    }
    return full;
  });
  return working.replace(/\\ /g, ' ');
}

function convertScriptContent(content        , superscript         )         {
  const compact = content.trim();
  if (compact.length === 0) {
    return '';
  }
  if (superscript) {
    if (compact === '∘' || compact === '°') {
      return '°';
    }
    if (compact === '′' || compact === '′′') {
      return compact;
    }
  }
  const map = superscript ? SUPERSCRIPT_MAP : SUBSCRIPT_MAP;
  let mapped = '';
  let allMapped = true;
  for (const ch of compact) {
    const hit = map.get(ch);
    if (hit !== undefined) {
      mapped += hit;
    } else {
      allMapped = false;
      break;
    }
  }
  if (allMapped) {
    return mapped;
  }
  return superscript ? `^(${compact})` : `_(${compact})`;
}

function convertScripts(text        )         {
  let out = '';
  let index = 0;
  while (index < text.length) {
    const marker = text[index];
    if (marker === '^' || marker === '_') {
      // 被转义的 \_ 在前面可能已经变成了字面 _，若前一位是字母符号或数字，公式中仍按脚本处理；但跳过空格前后无基底的独立 _
      const isSup = marker === '^';
      const valStart = index + 1;
      const brace = readBraceContent(text, valStart);
      let raw = '';
      let nextIdx = valStart;
      if (brace !== null) {
        raw = brace.content;
        nextIdx = brace.nextIndex;
      } else if (valStart < text.length && !/\s/.test(text[valStart])) {
        raw = text[valStart];
        nextIdx = valStart + 1;
      }
      if (raw.length > 0) {
        out += convertScriptContent(formatLatexMathExpr(raw), isSup);
        index = nextIdx;
        continue;
      }
    }
    out += marker;
    index++;
  }
  return out;
}

function cleanupFormulaBracesAndSpaces(text        )         {
  return text
    .replace(/[{}]/g, '')
    .split(ESC_LBRACE).join('{')
    .split(ESC_RBRACE).join('}')
    .split(ESC_DOLLAR).join('$')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/ +([,.;:!?，。；：！？)）\]}])/g, '$1')
    .replace(/([(\[（{]) +/g, '$1')
    .trim();
}

/**
 * 将已界定的 LaTeX 数学表达式内部内容转换为可读 Unicode 数学文本。
 */
function formatLatexMathExpr(expr        )         {
  if (expr.length === 0) {
    return '';
  }
  let working = expr.trim();
  if ((working.startsWith('$$') && working.endsWith('$$') && working.length >= 4) ||
    (working.startsWith('\\[') && working.endsWith('\\]') && working.length >= 4) ||
    (working.startsWith('\\(') && working.endsWith('\\)') && working.length >= 4)) {
    working = working.slice(2, -2).trim();
  } else if (working.startsWith('$') && working.endsWith('$') && working.length >= 2) {
    working = working.slice(1, -1).trim();
  }
  if (working.length === 0) {
    return '';
  }
  working = convertLatexEnvironments(working);
  working = convertStructuredCommands(working);
  working = replaceCommands(working);
  working = convertScripts(working);
  return cleanupFormulaBracesAndSpaces(working);
}

/**
 * 仅转换明确无歧义的裸 LaTeX（无 $ 定界符，如 `\begin{cases}`、`\alpha`、`\frac{1}{2}`、`^{2}`、`H_{0}`、`H_0`），
 * 绝不误伤代码标识符（如 `user_name`）或普通文本。
 */
function formatBareLatexDisplay(text        )         {
  if (text.length === 0 || (!text.includes('\\') && !text.includes('^{') && !text.includes('_{') &&
    !text.includes('^') && !text.includes('_'))) {
    return text;
  }
  // 先保护转义字符
  let working = text
    .split('\\\\').join(ESC_BACKSLASH)
    .split('\\$').join(ESC_DOLLAR)
    .split('\\{').join(ESC_LBRACE)
    .split('\\}').join(ESC_RBRACE);

  // 环境
  if (working.includes('\\begin{')) {
    working = convertLatexEnvironments(working);
  }
  // 常见结构命令（\frac, \sqrt, \bar, \hat, \text 等）
  if (working.includes('\\')) {
    working = convertStructuredCommands(working);
    working = replaceCommands(working);
  }
  // 只转换安全的上下标：花括号 ^{...} / _{...}，或数字/希腊字母后接单数字/符号上标 ^2/^3，以及单字母+数字下标 H_0/x_1（前后不接字母）
  working = convertSafeBareScripts(working);
  return working
    .split(ESC_BACKSLASH).join('\\')
    .split(ESC_LBRACE).join('{')
    .split(ESC_RBRACE).join('}')
    .split(ESC_DOLLAR).join('$');
}

function convertSafeBareScripts(text        )         {
  let out = '';
  let index = 0;
  while (index < text.length) {
    const ch = text[index];
    if (ch === '^' || ch === '_') {
      const isSup = ch === '^';
      const brace = readBraceContent(text, index + 1);
      if (brace !== null) {
        const inner = formatLatexMathExpr(brace.content);
        out += convertScriptContent(inner, isSup);
        index = brace.nextIndex;
        continue;
      }
      if (isSup && index > 0 && index + 1 < text.length && !/\s/.test(text[index - 1]) &&
        SUPERSCRIPT_MAP.has(text[index + 1]) &&
        text[index + 1] !== '-' && text[index + 1] !== '+' &&
        text[index + 1] !== '(' && text[index + 1] !== ')' && text[index + 1] !== '=' &&
        (index + 2 >= text.length || !/[A-Za-z0-9]/.test(text[index + 2]))) {
        out += convertScriptContent(text[index + 1], true);
        index += 2;
        continue;
      }
      if (!isSup && index > 0 && index + 1 < text.length &&
        /[A-Za-zα-ωΑ-Ω]/.test(text[index - 1]) &&
        (index < 2 || !isWordOrDigit(text[index - 2])) &&
        isDigitChar(text[index + 1]) &&
        (index + 2 >= text.length || !isWordOrDigit(text[index + 2]))) {
        out += convertScriptContent(text[index + 1], false);
        index += 2;
        continue;
      }
    }
    out += ch;
    index++;
  }
  return out;
}

function formatPlainSegmentRespectingCode(text        )         {
  if (!text.includes('`')) {
    return formatBareLatexDisplay(text);
  }
  // 跳过行内代码 `...` 与围栏代码块 ```...```
  let out = '';
  let i = 0;
  let plainStart = 0;
  while (i < text.length) {
    if (text[i] === '`' && !isEscaped(text, i)) {
      let tickCount = 0;
      while (i + tickCount < text.length && text[i + tickCount] === '`') {
        tickCount++;
      }
      const fence = '`'.repeat(tickCount);
      const close = text.indexOf(fence, i + tickCount);
      if (close >= 0) {
        out += formatBareLatexDisplay(text.slice(plainStart, i));
        out += text.slice(i, close + tickCount);
        i = close + tickCount;
        plainStart = i;
        continue;
      }
      i += tickCount;
    } else {
      i++;
    }
  }
  if (plainStart < text.length) {
    out += formatBareLatexDisplay(text.slice(plainStart));
  }
  return out;
}

function mightContainLatex(text        )          {
  return text.includes('$') || text.includes('\\') || text.includes('^') || text.includes('_');
}

/**
 * 纯文本 UI 显示格式化入口（用于题干、选项、逐项解析、答案、题库 AI 分析等非 Markdown 区域）。
 * 会保护 `...` 代码片段与货币金额。
 */
function formatLatexDisplay(text        )         {
  if (text.length === 0 || !mightContainLatex(text)) {
    return text;
  }
  let out = '';
  let index = 0;
  let plainStart = 0;
  while (index < text.length) {
    if (text[index] === '`' && !isEscaped(text, index)) {
      let ticks = 0;
      while (index + ticks < text.length && text[index + ticks] === '`') {
        ticks++;
      }
      const fence = '`'.repeat(ticks);
      const close = text.indexOf(fence, index + ticks);
      if (close >= 0) {
        out += formatPlainSegmentRespectingCode(text.slice(plainStart, index));
        out += text.slice(index, close + ticks);
        index = close + ticks;
        plainStart = index;
        continue;
      }
      index += ticks;
      continue;
    }
    const math = matchInlineMathAt(text, index);
    if (math !== null) {
      out += formatPlainSegmentRespectingCode(text.slice(plainStart, index));
      out += formatLatexMathExpr(math.content);
      index = math.end;
      plainStart = index;
      continue;
    }
    index++;
  }
  if (plainStart < text.length) {
    out += formatPlainSegmentRespectingCode(text.slice(plainStart));
  }
  // 保留换行并清理每行内多余空格
  return out
    .split('\n')
    .map((line        )         => line.replace(/[ \t]{2,}/g, ' '))
    .join('\n');
}

exports.matchInlineMathAt = matchInlineMathAt;
exports.formatLatexMathExpr = formatLatexMathExpr;
exports.formatBareLatexDisplay = formatBareLatexDisplay;
exports.formatLatexDisplay = formatLatexDisplay;
  };
  __factories["state/OptionShuffle"] = function(__req, exports) {
/**
 * 选项打乱展示 — 移植自 Android PracticeScreen.practiceDisplayOptions。
 * 用 JS 复刻 java.util.Random（48 位 LCG）+ Collections.shuffle，
 * 保证同一会话种子下选项顺序稳定（跨页面重渲染不跳变）。
 */
const { Question, QuestionType, Option } = __req("../domain/Models");
const { judgeOptions } = __req("../importer/model/JudgeAnswer");

const MULTIPLIER = 0x5DEECE66D; // 25214903917
const ADDEND = 0xB;
const MOD_48 = 281474976710656; // 2^48，Number 可精确表示

// 拆 24 位半段做 48 位乘法，全程中间值 < 2^49，无需 BigInt（ArkTS 兼容）
function mul48Mod(a        , b        )         {
  const aHi = Math.floor(a / 16777216);
  const aLo = a % 16777216;
  const bHi = Math.floor(b / 16777216);
  const bLo = b % 16777216;
  const middle = ((aHi * bLo) % 16777216 + (aLo * bHi) % 16777216) % 16777216;
  return (middle * 16777216 + aLo * bLo) % MOD_48;
}

// JS 位运算符只有 32 位：48 位 XOR 需按 16+32 分段做
function xor48Mod(a        , b        )         {
  const aLo = a % 4294967296;
  const aHi = Math.floor(a / 4294967296) % 65536;
  const bLo = b % 4294967296;
  const bHi = Math.floor(b / 4294967296) % 65536;
  return ((aHi ^ bHi) % 65536) * 4294967296 + ((aLo ^ bLo) >>> 0);
}

class JavaRandom {
          seed        ;
  constructor(seed        ) {
    this.seed = xor48Mod(seed, MULTIPLIER) % MOD_48;
  }
          nextBits(bits        )         {
    this.seed = (mul48Mod(this.seed, MULTIPLIER) + ADDEND) % MOD_48;
    const shifted = Math.floor(this.seed / Math.pow(2, 48 - bits));
    // 取低 32 位并符号化（Java nextInt 语义）
    const low32 = shifted % 4294967296;
    return low32 >= 2147483648 ? low32 - 4294967296 : low32;
  }
  nextInt(bound         )         {
    if (bound === undefined) {
      return this.nextBits(32);
    }
    if (bound <= 0) {
      throw new Error('bound must be positive');
    }
    if ((bound & -bound) === bound) {
      // 2 的幂：(int)((bound * (long)next(31)) >> 31)，next(31) 恒非负
      return Math.floor(bound * this.nextBits(31) / 2147483648);
    }
    // 标准 Java nextInt 拒绝采样：bits - val + (bound-1) 无符号 < 2^31 时接受
    while (true) {
      const bits = this.nextBits(31);
      const value = bits % bound;
      if (bits - value + (bound - 1) < 2147483648) {
        return value;
      }
    }
  }
}

function javaStringHashCode(value        )         {
  let hash = 0;
  for (let i = 0; i < value.length; i++) {
    hash = (hash * 31 + value.charCodeAt(i)) | 0;
  }
  return hash;
}

/** Kotlin: sessionSeed xor seedSource.hashCode().toLong()，仅需低 48 位（Random 掩码） */
function sessionShuffleSeed(sessionSeed        , sessionKey        , question          )         {
  const hash = javaStringHashCode(`${sessionKey}|${question.number}|${question.question}`);
  const hashLow = hash >>> 0; // 低 32 位
  const hashHigh16 = hash < 0 ? 0xFFFF : 0; // 符号扩展进 32..47 位
  const seedLow32 = ((sessionSeed % 4294967296) ^ hashLow) >>> 0;
  const seedHigh16 = (Math.floor(sessionSeed / 4294967296) & 0xFFFF) ^ hashHigh16;
  return seedHigh16 * 4294967296 + seedLow32;
}

class PracticeDisplayOption {
  displayKey        ;
  originalKey        ;
  text        ;
  analysis        ;
  constructor(displayKey        , originalKey        , text        , analysis         = '') {
    this.displayKey = displayKey;
    this.originalKey = originalKey;
    this.text = text;
    this.analysis = analysis;
  }
}

function practiceDisplayKey(index        )         {
  if (index >= 0 && index <= 25) {
    return String.fromCharCode('A'.charCodeAt(0) + index);
  }
  return String(index + 1);
}

function shuffle   (items     , random            )      {
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = random.nextInt(i + 1);
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

function practiceDisplayOptions(
  question          ,
  shuffleEnabled         ,
  sessionSeed        ,
  sessionKey        
)                          {
  const canShuffle = shuffleEnabled &&
    (question.type === QuestionType.SINGLE || question.type === QuestionType.MULTIPLE) &&
    question.options.length > 1;
  let ordered           = question.type === QuestionType.JUDGE ? judgeOptions(question.options) : question.options;
  if (canShuffle) {
    ordered = shuffle(question.options, new JavaRandom(sessionShuffleSeed(sessionSeed, sessionKey, question)));
  }
  const result                          = [];
  for (let i = 0; i < ordered.length; i++) {
    const option = ordered[i];
    result.push(new PracticeDisplayOption(
      canShuffle ? practiceDisplayKey(i) : option.key, option.key, option.text, option.analysis));
  }
  return result;
}

/** 选择题答案先换成当前字母，再按显示字母排序。 */
function practiceAnswersForDisplay(answers          , displayOptions                         )           {
  const originalToDisplay = new Map                ();
  for (const option of displayOptions) {
    originalToDisplay.set(option.originalKey.trim().toUpperCase(), option.displayKey);
  }
  return answers.map((answer        )         => originalToDisplay.get(answer.trim().toUpperCase()) ?? answer)
    .sort((left        , right        )         => {
      const leftKey = left.trim().toUpperCase();
      const rightKey = right.trim().toUpperCase();
      // 展示键先用单字母，超过 Z 后用 27、28 等数字。
      return leftKey.length - rightKey.length || leftKey.localeCompare(rightKey);
    });
}

exports.javaStringHashCode = javaStringHashCode;
exports.practiceDisplayKey = practiceDisplayKey;
exports.practiceDisplayOptions = practiceDisplayOptions;
exports.practiceAnswersForDisplay = practiceAnswersForDisplay;
exports.JavaRandom = JavaRandom;
exports.PracticeDisplayOption = PracticeDisplayOption;
  };
  __factories["state/PendingNotes"] = function(__req, exports) {
const { Question, QuizBank } = __req("../domain/Models");

class PendingNoteEntry {
  bankId        ;
  questionId        ;
  addedAt        ;

  constructor(bankId        , questionId        , addedAt        ) {
    this.bankId = bankId;
    this.questionId = questionId;
    this.addedAt = addedAt;
  }
}

function parsePendingNote(raw        )                          {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) { return null; }
  const row = raw                          ;
  const bank = row['bankId'];
  const question = row['questionId'];
  const time = row['addedAt'];
  if (typeof bank !== 'string' || !bank.trim() || typeof question !== 'string' || !question.trim() ||
    typeof time !== 'number' || !Number.isSafeInteger(time) || time < 0) { return null; }
  return new PendingNoteEntry(bank, question, time);
}

function noteKey(note                  )         {
  return encodeURIComponent(note.bankId) + ':' + encodeURIComponent(note.questionId);
}

class NoteRow {
  entry                  ;
  bankName        ;
  question          ;
  bankPosition        ;
  constructor(entry                  , bankName        , question          , bankPosition        ) {
    this.entry = entry;
    this.bankName = bankName;
    this.question = question;
    this.bankPosition = bankPosition;
  }

  title()         {
    return `${this.question.number.trim() || this.bankPosition}. ${this.question.question || '（无题干）'}`;
  }
}

// 只索引有待办的题库。按原题顺序读取选项，不依赖练习会话。
function noteRows(notes                    , banks            )            {
  const wanted = new Map                                       ();
  for (const entry of notes) {
    let group = wanted.get(entry.bankId);
    if (!group) {
      group = new Map                          ();
      wanted.set(entry.bankId, group);
    }
    const old = group.get(entry.questionId);
    if (!old || old.addedAt > entry.addedAt) { group.set(entry.questionId, entry); }
  }
  const rows            = [];
  for (const bank of banks) {
    const group = wanted.get(bank.id);
    if (!group) { continue; }
    for (let i = 0; i < bank.questions.length; i++) {
      const q = bank.questions[i];
      const entry = group.get(q.id);
      if (entry) {
        rows.push(new NoteRow(entry, bank.name, q, i + 1));
        group.delete(q.id);
        if (!group.size) { break; }
      }
    }
  }
  return rows.sort((a         , b         )         =>
    a.entry.addedAt - b.entry.addedAt || noteKey(a.entry).localeCompare(noteKey(b.entry)));
}

function readPendingNotes(raw          , banks            )                     {
  const notes                     = [];
  for (const item of raw) {
    const entry = parsePendingNote(item);
    if (entry) { notes.push(entry); }
  }
  return noteRows(notes, banks).map((row         )                   => row.entry);
}

exports.parsePendingNote = parsePendingNote;
exports.noteKey = noteKey;
exports.noteRows = noteRows;
exports.readPendingNotes = readPendingNotes;
exports.PendingNoteEntry = PendingNoteEntry;
exports.NoteRow = NoteRow;
  };
  __factories["state/PracticeData"] = function(__req, exports) {
const MAX_ASSET_BYTES = 20 * 1024 * 1024;

function newPracticeId()         {
  return `practice_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}_${Math.random().toString(36).slice(2)}`;
}

function jsonRecord(value                    )                         {
  if (value === null || value === undefined || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('数据格式不正确');
  }
  return value                          ;
}

function jsonArray(value                    )           {
  if (!Array.isArray(value)) { throw new Error('列表格式不正确'); }
  return value            ;
}

function copyJson(value                        )                         {
  return JSON.parse(JSON.stringify(value))                          ;
}

/** 只替换图片路径。其余文本（包括题干中出现的路径）原样保留。 */
function mapImagePaths(value        , map                          , depth         = 0)         {
  if (depth > 40) { throw new Error('数据层级过深'); }
  if (value === null || typeof value !== 'object') { return value; }
  if (Array.isArray(value)) {
    return (value            ).map((item        )         => mapImagePaths(item, map, depth + 1));
  }
  const input = value                          ;
  const result                         = {};
  for (const key of Object.keys(input)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
      throw new Error('字段不合法');
    }
    result[key] = key === 'localPath' && typeof input[key] === 'string' && (input[key]          ).length > 0
      ? map(input[key]          ) : mapImagePaths(input[key], map, depth + 1);
  }
  return result;
}

exports.newPracticeId = newPracticeId;
exports.jsonRecord = jsonRecord;
exports.jsonArray = jsonArray;
exports.copyJson = copyJson;
exports.mapImagePaths = mapImagePaths;
exports.MAX_ASSET_BYTES = MAX_ASSET_BYTES;
  };
  __factories["state/PracticeRetention"] = function(__req, exports) {
/**
 * 练习自动暂存保留规则（纯逻辑，Node 24 与 ArkTS 共用）。
 * 统一定义暂存上限、有效作答判定、活动时间读取、去重排序、本地淘汰与全账号当前练习选择。
 */

const MAX_SAVED_PRACTICES         = 5;

function isRecord(value                    )          {
  return value !== undefined && value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasNonBlankText(list                    )          {
  if (!Array.isArray(list)) {
    return false;
  }
  const items = list            ;
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (typeof item === 'string' && (item          ).trim().length > 0) {
      return true;
    }
  }
  return false;
}

/** 浅拷贝顶层字段（不深拷贝 questions/results 数组，避免大题库频繁序列化拷贝）。 */
function shallowCopyRecord(raw                        )                         {
  const out                         = {};
  const keys = Object.keys(raw);
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    out[key] = raw[key];
  }
  return out;
}

function snapshotSessionId(raw                        )         {
  const id = raw['sessionId'];
  return typeof id === 'string' ? id           : '';
}

/**
 * 读取练习快照最后活动时间（毫秒）。
 * 旧存档兼容顺序：有效 lastActiveAt -> 原快照有效 startedAt -> 0。
 */
function snapshotLastActiveAt(raw                        )         {
  const active = raw['lastActiveAt'];
  if (typeof active === 'number' && Number.isFinite(active) && (active          ) > 0) {
    return Math.floor(active          );
  }
  const started = raw['startedAt'];
  if (typeof started === 'number' && Number.isFinite(started) && (started          ) > 0) {
    return Math.floor(started          );
  }
  return 0;
}

/**
 * 判断练习快照是否至少提交过一道具有实际作答内容的题目。
 * 找到第一条有效提交即提前返回，不依赖草稿、题号或判题条目数量。
 */
function hasSubmittedAnswer(snapshot                        )          {
  if (!isRecord(snapshot)) {
    return false;
  }
  const resultsRaw = snapshot['results'];
  if (!isRecord(resultsRaw)) {
    return false;
  }
  const results = resultsRaw                          ;
  const listRaw = results['questionResults'];
  if (!Array.isArray(listRaw)) {
    return false;
  }
  const list = listRaw            ;
  for (let i = 0; i < list.length; i++) {
    const itemRaw = list[i];
    if (!isRecord(itemRaw)) {
      continue;
    }
    const item = itemRaw                          ;
    if (hasNonBlankText(item['userAnswer']) || hasNonBlankText(item['userBlankAnswers'])) {
      return true;
    }
  }
  return false;
}

function snapshotUsesBank(snapshot                        , bankId        )          {
  if (!isRecord(snapshot) || bankId.length === 0) {
    return false;
  }
  const banksRaw = snapshot['banks'];
  if (!isRecord(banksRaw)) {
    return false;
  }
  const banks = banksRaw                          ;
  const keys = Object.keys(banks);
  for (let i = 0; i < keys.length; i++) {
    if (banks[keys[i]] === bankId) {
      return true;
    }
  }
  return false;
}

function snapshotBanksExist(snapshot                        , validBankIds             )          {
  if (!isRecord(snapshot)) {
    return false;
  }
  const banksRaw = snapshot['banks'];
  if (banksRaw === undefined) {
    return true;
  }
  if (!isRecord(banksRaw)) {
    return false;
  }
  const banks = banksRaw                          ;
  const keys = Object.keys(banks);
  for (let i = 0; i < keys.length; i++) {
    const value = banks[keys[i]];
    if (typeof value === 'string' && !validBankIds.has(value          )) {
      return false;
    }
  }
  return true;
}

/** 轻量结构校验：排除损坏或缺少必要字段的练习快照，防止顶掉健康练习。 */
function isValidPracticeSnapshot(raw                        , validBankIds                     = null)          {
  if (!isRecord(raw)) {
    return false;
  }
  if (raw['version'] !== 1) {
    return false;
  }
  const sessionId = snapshotSessionId(raw);
  if (sessionId.length === 0) {
    return false;
  }
  const questionsRaw = raw['questions'];
  const keysRaw = raw['keys'];
  if (!Array.isArray(questionsRaw) || !Array.isArray(keysRaw)) {
    return false;
  }
  const questions = questionsRaw            ;
  const keys = keysRaw            ;
  if (questions.length === 0 || questions.length !== keys.length) {
    return false;
  }
  const index = raw['index'];
  if (typeof index !== 'number' || !Number.isSafeInteger(index) || (index          ) < 0 || (index          ) >= keys.length) {
    return false;
  }
  const mode = raw['mode'];
  if (mode !== 'instant_feedback' && mode !== 'batch_review') {
    return false;
  }
  const resultsRaw = raw['results'];
  const resultKeysRaw = raw['resultKeys'];
  if (!isRecord(resultsRaw) || !Array.isArray(resultKeysRaw)) {
    return false;
  }
  const questionResultsRaw = (resultsRaw                          )['questionResults'];
  if (!Array.isArray(questionResultsRaw) || (questionResultsRaw            ).length !== (resultKeysRaw            ).length) {
    return false;
  }
  if (!isRecord(raw['banks']) || !isRecord(raw['drafts'])) {
    return false;
  }
  if (validBankIds !== null && !snapshotBanksExist(raw, validBankIds)) {
    return false;
  }
  return true;
}

/** 按 lastActiveAt 降序（最新在前），时间相同时按 sessionId 字典序升序稳定排序。 */
function comparePracticeSnapshots(a                        , b                        )         {
  const diff = snapshotLastActiveAt(b) - snapshotLastActiveAt(a);
  if (diff !== 0) {
    return diff;
  }
  const idA = snapshotSessionId(a);
  const idB = snapshotSessionId(b);
  if (idA < idB) {
    return -1;
  }
  if (idA > idB) {
    return 1;
  }
  return 0;
}

class RetentionResult {
  saved                           = [];
  evicted                           = [];
  evictedIds           = [];
  unqualified                           = [];
  unqualifiedIds           = [];
}

/**
 * 计算历史暂存保留范围：
 * 排除无效快照、已完成会话、当前练习和无有效提交的练习，按 sessionId 去重并保留最新 limit 场。
 */
function computeSavedRetention(
  candidates                          ,
  activeSessionId        ,
  completedIds          ,
  limit         = MAX_SAVED_PRACTICES,
  validBankIds                     = null
)                  {
  const result = new RetentionResult();
  const completed = new Set        (completedIds);
  const byId = new Map                                ();
  for (let i = 0; i < candidates.length; i++) {
    const snap = candidates[i];
    if (!isValidPracticeSnapshot(snap, validBankIds)) {
      continue;
    }
    const sid = snapshotSessionId(snap);
    if (sid === activeSessionId || completed.has(sid)) {
      continue;
    }
    const existing = byId.get(sid);
    if (existing === undefined || snapshotLastActiveAt(snap) > snapshotLastActiveAt(existing)) {
      byId.set(sid, snap);
    }
  }
  const eligible                           = [];
  for (const snap of byId.values()) {
    if (!hasSubmittedAnswer(snap)) {
      result.unqualified.push(snap);
      result.unqualifiedIds.push(snapshotSessionId(snap));
      continue;
    }
    eligible.push(snap);
  }
  eligible.sort((a                        , b                        )         => comparePracticeSnapshots(a, b));
  const safeLimit = Math.max(0, Math.floor(limit));
  for (let i = 0; i < eligible.length; i++) {
    const snap = eligible[i];
    if (i < safeLimit) {
      const normalized = snap['isCurrent'] === false ? snap : shallowCopyRecord(snap);
      normalized['isCurrent'] = false;
      result.saved.push(normalized);
    } else {
      result.evicted.push(snap);
      result.evictedIds.push(snapshotSessionId(snap));
    }
  }
  return result;
}

class AccountPracticeSelection {
  current                                = null;
  saved                           = [];
  evicted                           = [];
  evictedIds           = [];
  unqualified                           = [];
  unqualifiedIds           = [];
  demotedIds           = [];
}

/**
 * 全账号练习选择（用于云端合并）：
 * 1. 从所有有效未完成练习中，在 isCurrent === true 的候选中选最新的一场作为账号当前练习。
 * 2. 若无 isCurrent === true 候选，则保持无当前练习（不自动提升历史练习）。
 * 3. 其余候选（含落选的 isCurrent 候选）按有效提交资格和最近活动时间保留最多 limit 场。
 * 4. 记录需要从云端将 isCurrent 改为 false 的落选保留会话（保证云端当前练习候选唯一）。
 */
function selectAccountPractices(
  allSnapshots                          ,
  completedIds          ,
  limit         = MAX_SAVED_PRACTICES,
  validBankIds                     = null
)                           {
  const result = new AccountPracticeSelection();
  const completed = new Set        (completedIds);
  const byId = new Map                                ();
  for (let i = 0; i < allSnapshots.length; i++) {
    const snap = allSnapshots[i];
    if (!isValidPracticeSnapshot(snap, validBankIds)) {
      continue;
    }
    const sid = snapshotSessionId(snap);
    if (completed.has(sid)) {
      continue;
    }
    const existing = byId.get(sid);
    if (existing === undefined || snapshotLastActiveAt(snap) > snapshotLastActiveAt(existing)) {
      byId.set(sid, snap);
    }
  }
  const currentCandidates                           = [];
  const allUnique                           = [];
  for (const snap of byId.values()) {
    allUnique.push(snap);
    if (snap['isCurrent'] === true) {
      currentCandidates.push(snap);
    }
  }
  let currentId = '';
  if (currentCandidates.length > 0) {
    currentCandidates.sort((a                        , b                        )         => comparePracticeSnapshots(a, b));
    const winner = currentCandidates[0];
    result.current = winner;
    currentId = snapshotSessionId(winner);
  }
  const retention = computeSavedRetention(allUnique, currentId, completedIds, limit, validBankIds);
  result.saved = retention.saved;
  result.evicted = retention.evicted;
  result.evictedIds = retention.evictedIds;
  result.unqualified = retention.unqualified;
  result.unqualifiedIds = retention.unqualifiedIds;
  for (let i = 0; i < result.saved.length; i++) {
    const sid = snapshotSessionId(result.saved[i]);
    const original = byId.get(sid);
    if (original !== undefined && original['isCurrent'] !== false) {
      result.demotedIds.push(sid);
    }
  }
  return result;
}

exports.shallowCopyRecord = shallowCopyRecord;
exports.snapshotSessionId = snapshotSessionId;
exports.snapshotLastActiveAt = snapshotLastActiveAt;
exports.hasSubmittedAnswer = hasSubmittedAnswer;
exports.snapshotUsesBank = snapshotUsesBank;
exports.snapshotBanksExist = snapshotBanksExist;
exports.isValidPracticeSnapshot = isValidPracticeSnapshot;
exports.comparePracticeSnapshots = comparePracticeSnapshots;
exports.computeSavedRetention = computeSavedRetention;
exports.selectAccountPractices = selectAccountPractices;
exports.RetentionResult = RetentionResult;
exports.AccountPracticeSelection = AccountPracticeSelection;
exports.MAX_SAVED_PRACTICES = MAX_SAVED_PRACTICES;
  };
  __factories["state/PracticeSessionCore"] = function(__req, exports) {
const { newPracticeId } = __req("./PracticeData");
const { snapshotLastActiveAt } = __req("./PracticeRetention");
/**
 * 练习会话状态机 — 1:1 移植自 Android QuizRepository 的练习段
 * （startPracticeSession / startSequentialPracticeSession / submit* / batch / slash /
 *  favorite / 顺序进度存取 / finishPracticeSessionIfNeeded）。
 * 仓库侧（题库/错题本/收藏/记录/持久化）经 PracticeHost 钩子注入，Node 可测。
 */
const { Question, QuestionType, QuizBank, StudyQuestionResult, StudyRecord, WrongQuestionEntry, SlashedQuestionEntry, FavoriteQuestionEntry, questionToJson, parseQuestion, studyRecordToJson, parseStudyRecord, wrongEntryToJson, parseWrongEntry, DEFAULT_BANK_GROUP_NAME, normalizeBankGroupName } = __req("../domain/Models");
const { hasStructuredAnswers, padUserAnswers, expectedAnswerText, isUserAnswerComplete, sanitizeQuestion } = __req("../importer/model/MultiBlankSupport");
const { QuestionCheckResult, evaluateQuestion, isAutoScoredQuestionType, resultToStudyQuestionResult } = __req("./AnswerJudge");
const { applyWrongAnswer, applyWrongRight, questionKeyOf } = __req("./WrongBookOps");

const PRACTICE_MODE_INSTANT = 'instant_feedback';
const PRACTICE_MODE_BATCH = 'batch_review';
const PRACTICE_ORDER_RANDOM = 'random';
const PRACTICE_ORDER_SEQUENTIAL = 'ordered';
const SEQUENTIAL_START_LAST = 'last';
const SEQUENTIAL_START_FIRST = 'first';
const SEQUENTIAL_START_CUSTOM = 'custom';

const OBJECTIVE_QUESTION_TYPES           = [
  QuestionType.SINGLE, QuestionType.MULTIPLE, QuestionType.JUDGE
];
const ALL_QUESTION_TYPES           = [
  QuestionType.SINGLE, QuestionType.MULTIPLE, QuestionType.JUDGE, QuestionType.BLANK, QuestionType.SHORT
];

class PracticeQuestionSource {
  bankId        ;
  bankName        ;
  groupName        ;
  question          ;
  constructor(bankId        , bankName        , groupName        , question          ) {
    this.bankId = bankId;
    this.bankName = bankName;
    this.groupName = groupName;
    this.question = question;
  }
}

// 只随练习单题快照保存，不写入结算记录。空数组表示正在修改且已清空答案。
class PracticeAnswerEdit {
  before                           ;
  submittedAt        ;
  draft                  = null;

  constructor(before                           , submittedAt        ) {
    this.before = before;
    this.submittedAt = submittedAt;
  }

  snapshot()                         {
    const data                         = {
      'before': this.before === null ? false : wrongEntryToJson(this.before),
      'submittedAt': this.submittedAt
    };
    if (this.draft !== null) { data['draft'] = this.draft.slice(); }
    return data;
  }

  static restore(raw        , result                     )                            {
    try {
      const data = snapshotRecord(raw);
      let before                            = null;
      if (data['before'] !== false) {
        const row = snapshotRecord(data['before']);
        before = parseWrongEntry(row);
        if (before === null || before.bankId !== result.sourceBankId || before.question.id !== result.question.id) {
          return null;
        }
        // 旧错题解析器会补默认值，这里缺少统计字段时不能据此回滚。
        const normalized = wrongEntryToJson(before);
        for (const field of Object.keys(normalized)) {
          if (field !== 'question' && JSON.stringify(row[field]) !== JSON.stringify(normalized[field])) { return null; }
        }
      }
      const edit = new PracticeAnswerEdit(before, snapshotNumber(data, 'submittedAt'));
      if (data['draft'] !== undefined) { edit.draft = snapshotStrings(data['draft']); }
      return edit;
    } catch (_err) {
      // 可选的改答数据损坏时仍保留原成绩，但不能撤销。
      return null;
    }
  }
}

/** 仓库侧宿主钩子；默认实现全部无操作，测试按需覆盖 */
class PracticeHost {
  banks                   = ()             => [];
  activeBankId               = ()         => '';
  wrongBook                             = ()                       => [];
  slashedQuestions                               = ()                         => [];
  favoriteQuestions                                = ()                          => [];
  isSlashed                                                  =
    (_bankId        , _question          )          => false;
  addRecord                                = (_record             )       => {};
  sequentialProgress                                 = (_key        )                => null;
  setSequentialProgress                                       = (_key        , _value        )       => {};
  now               = ()         => Date.now();
  checkpoint                            = ()       => {};
  moved             = ()       => this.checkpoint();
  persist                           = ()       => {};
}

function shuffled   (items     )      {
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

function coerceIn(value        , min        , max        )         {
  return Math.min(max, Math.max(min, value));
}

function normalizePracticeMode(mode        )         {
  return mode === PRACTICE_MODE_BATCH ? PRACTICE_MODE_BATCH : PRACTICE_MODE_INSTANT;
}

function resolveSequentialStartIndex(
  progressValue               ,
  sourceSize        ,
  startMode        ,
  customStartNumber        
)         {
  if (sourceSize <= 0) {
    return 0;
  }
  if (startMode === SEQUENTIAL_START_FIRST) {
    return 0;
  }
  if (startMode === SEQUENTIAL_START_CUSTOM) {
    return coerceIn(customStartNumber - 1, 0, sourceSize - 1);
  }
  return coerceIn(progressValue !== null ? progressValue : 0, 0, sourceSize - 1);
}

class PracticeSessionCore {
  sessionId         = newPracticeId();
  revision         = newPracticeId();
  transferred          = false;
  reciteMode                 = null;
  shuffleEnabled                 = null;
  lastActiveAt         = 0;
  isCurrent          = true;
          minActiveAt         = 0;
          transactionDepth         = 0;
          host              ;

  beginTransaction()       {
    this.transactionDepth += 1;
  }

  endTransaction()       {
    if (this.transactionDepth > 0) {
      this.transactionDepth -= 1;
    }
  }

  observeActiveAt(timestamp        )       {
    if (typeof timestamp === 'number' && Number.isFinite(timestamp) && timestamp > this.minActiveAt) {
      this.minActiveAt = Math.floor(timestamp);
    }
  }

  resetObservedActiveAt()       {
    this.minActiveAt = 0;
  }

          touchActiveAt()         {
    const now = this.host.now();
    const next = Math.max(now, this.lastActiveAt + 1, this.minActiveAt + 1);
    this.lastActiveAt = next;
    if (next > this.minActiveAt) {
      this.minActiveAt = next;
    }
    return next;
  }

  markResumed()       {
    this.isCurrent = true;
    this.touchActiveAt();
    this.revision = newPracticeId();
  }

          checkpoint(draft          = false)       {
    this.revision = newPracticeId();
    if (this.transactionDepth > 0) {
      return;
    }
    this.host.checkpoint(draft);
  }
          moved()       {
    this.revision = newPracticeId();
    if (this.transactionDepth > 0) {
      return;
    }
    this.host.moved();
  }
          persist(event         = '')       {
    this.revision = newPracticeId();
    if (this.transactionDepth > 0) {
      return;
    }
    this.host.persist(event);
  }
  questions             = [];
          questionSessionKeys           = [];
  sourceLabel = '当前题库';
  index = 0;
  selectedAnswer           = [];
  lastResult                             = null;
  mode         = PRACTICE_MODE_INSTANT;
  batchSubmitted = false;
  batchGroupSize = 10;
  batchGroupStartIndex = 0;
  sessionResults                       = new Map                 ();
  answerResults                                   = new Map                             ();
          answerEdits                                  = new Map                            ();
  draftAnswers                        = new Map                  ();
          questionBankIds                      = new Map                ();
  optionShuffleSeed = 0;
          startedAt                = null;
  sessionScopeType                = null;
  sessionScopeName                = null;
          sequentialBankId                = null;
          sequentialStartIndex                = null;
          sequentialNextIndexAfterComplete                = null;

  constructor(host              ) {
    this.host = host;
  }

  /** 只保存练习现场，不写入学习记录。复用题目和判题结果的已有编解码。 */
  snapshot()                         {
    if (this.questions.length === 0) { return {}; }
    const record = new StudyRecord('draft', '', '', '', 0, 0, 0);
    const resultKeys           = [];
    for (const key of this.answerResults.keys()) {
      resultKeys.push(key);
      record.questionResults.push(this.answerResults.get(key)                       );
    }
    const results = studyRecordToJson(record);
    const rows = results['questionResults']                            ;
    for (let i = 0; i < resultKeys.length; i++) {
      const edit = this.answerEdits.get(resultKeys[i]);
      if (edit !== undefined) { rows[i]['practiceEdit'] = edit.snapshot(); }
    }
    const drafts                         = {};
    const banks                         = {};
    for (const key of this.questionSessionKeys) {
      const draft = this.draftAnswers.get(key);
      if (draft !== undefined) { drafts[key] = draft.slice(); }
      const bankId = this.questionBankIds.get(key);
      if (bankId !== undefined) { banks[key] = bankId; }
    }
    return {
      'sessionId': this.sessionId, 'revision': this.revision, 'transferred': this.transferred,
      'reciteMode': this.reciteMode, 'shuffleEnabled': this.shuffleEnabled,
      'lastActiveAt': this.lastActiveAt, 'isCurrent': this.isCurrent,
      'version': 1, 'questions': this.questions.map((q)         => questionToJson(q)),
      'keys': this.questionSessionKeys.slice(), 'banks': banks, 'drafts': drafts,
      'results': results, 'resultKeys': resultKeys,
      'index': this.index, 'mode': this.mode, 'batchSubmitted': this.batchSubmitted,
      'batchGroupSize': this.batchGroupSize, 'batchGroupStartIndex': this.batchGroupStartIndex,
      'optionShuffleSeed': this.optionShuffleSeed, 'startedAt': this.startedAt ?? 0,
      'elapsedMs': Math.max(0, this.host.now() - (this.startedAt ?? this.host.now())),
      'sourceLabel': this.sourceLabel, 'scopeType': this.sessionScopeType ?? '',
      'scopeName': this.sessionScopeName ?? '', 'sequentialBankId': this.sequentialBankId ?? '',
      'sequentialStartIndex': this.sequentialStartIndex ?? -1,
      'sequentialNextIndex': this.sequentialNextIndexAfterComplete ?? -1
    };
  }

  restoreSnapshot(raw                        )          {
    // 先完整校验，再替换会话；坏存档不得覆盖当前现场。
    try {
      if (raw['version'] !== 1) { return false; }
      const items = raw['questions'];
      const keys = snapshotStrings(raw['keys']);
      if (!Array.isArray(items) || items.length === 0 || items.length !== keys.length ||
        new Set(keys).size !== keys.length || keys.some((key)          => key.length === 0)) { return false; }
      const questions             = [];
      for (let i = 0; i < items.length; i++) {
        const item = snapshotRecord(items[i]          );
        if (typeof item['id'] !== 'string' || (item['id']          ).length === 0) { return false; }
        questions.push(parseQuestion(item));
      }
      const index = snapshotNumber(raw, 'index');
      const size = snapshotNumber(raw, 'batchGroupSize');
      const groupStart = snapshotNumber(raw, 'batchGroupStartIndex');
      if (index < 0 || index >= keys.length || size < 1 || groupStart < 0 || groupStart >= keys.length) { return false; }
      if (raw['mode'] !== PRACTICE_MODE_INSTANT && raw['mode'] !== PRACTICE_MODE_BATCH) { return false; }
      if (raw['mode'] === PRACTICE_MODE_BATCH &&
        (index < groupStart || index >= Math.min(keys.length, groupStart + size))) { return false; }
      const banks = snapshotRecord(raw['banks']);
      const drafts = snapshotRecord(raw['drafts']);
      const resultKeys = snapshotStrings(raw['resultKeys']);
      const results = snapshotRecord(raw['results']);
      const record = parseStudyRecord(results);
      if (record === null || record.questionResults.length !== resultKeys.length ||
        new Set(resultKeys).size !== resultKeys.length || resultKeys.some((key)          => !keys.includes(key))) { return false; }
      const bankMap = new Map                ();
      const draftMap = new Map                  ();
      for (const key of keys) {
        if (typeof banks[key] === 'string') {
          if (!this.host.banks().some((bank)          => bank.id === banks[key])) { return false; }
          bankMap.set(key, banks[key]          );
        }
        if (drafts[key] !== undefined) { draftMap.set(key, snapshotStrings(drafts[key])); }
      }
      const seed = snapshotNumber(raw, 'optionShuffleSeed');
      const restoredLastActiveAt = snapshotLastActiveAt(raw);
      const restoredIsCurrent = raw['isCurrent'] === false ? false : true;
      const started = this.host.now() - Math.max(0, snapshotNumber(raw, 'elapsedMs'));
      const seqStart = snapshotNumber(raw, 'sequentialStartIndex');
      const seqNext = snapshotNumber(raw, 'sequentialNextIndex');
      this.sessionId = typeof raw['sessionId'] === 'string' ? raw['sessionId']           : newPracticeId();
      this.revision = typeof raw['revision'] === 'string' ? raw['revision']           : newPracticeId();
      this.transferred = raw['transferred'] === true;
      this.reciteMode = typeof raw['reciteMode'] === 'boolean' ? raw['reciteMode']            : null;
      this.shuffleEnabled = typeof raw['shuffleEnabled'] === 'boolean' ? raw['shuffleEnabled']            : null;
      this.lastActiveAt = restoredLastActiveAt;
      this.isCurrent = restoredIsCurrent;
      this.observeActiveAt(restoredLastActiveAt);
      this.questions = questions;
      this.questionSessionKeys = keys;
      this.questionBankIds = bankMap;
      this.draftAnswers = draftMap;
      this.answerResults.clear();
      this.answerEdits.clear();
      this.sessionResults.clear();
      const rows = results['questionResults']                            ;
      for (let i = 0; i < resultKeys.length; i++) {
        if (raw['mode'] === PRACTICE_MODE_INSTANT && rows[i]['practiceEdit'] !== undefined) {
          const edit = PracticeAnswerEdit.restore(rows[i]['practiceEdit'], record.questionResults[i]);
          if (edit !== null) { this.answerEdits.set(resultKeys[i], edit); }
        }
        this.answerResults.set(resultKeys[i], record.questionResults[i]);
        this.sessionResults.set(resultKeys[i], record.questionResults[i].correct);
      }
      this.index = index;
      this.mode = raw['mode']          ;
      this.batchSubmitted = raw['batchSubmitted'] === true;
      this.batchGroupSize = size;
      this.batchGroupStartIndex = groupStart;
      this.optionShuffleSeed = seed;
      this.startedAt = started;
      this.sourceLabel = typeof raw['sourceLabel'] === 'string' ? raw['sourceLabel']           : '练习';
      this.sessionScopeType = snapshotOptionalString(raw['scopeType']);
      this.sessionScopeName = snapshotOptionalString(raw['scopeName']);
      this.sequentialBankId = snapshotOptionalString(raw['sequentialBankId']);
      this.sequentialStartIndex = seqStart >= 0 ? seqStart : null;
      this.sequentialNextIndexAfterComplete = seqNext >= 0 ? seqNext : null;
      this.restoreSelectionForCurrent();
      return true;
    } catch (_err) { return false; }
  }

          activeBank()                  {
    const banks = this.host.banks();
    const activeId = this.host.activeBankId();
    for (const bank of banks) {
      if (bank.id === activeId) {
        return bank;
      }
    }
    return banks.length > 0 ? banks[0] : null;
  }

  // ---------- 会话启动 ----------

  start(
    sourceItems                          ,
    allowedTypes          ,
    randomize         ,
    practiceMode        ,
    batchGroupSize        ,
    sessionScopeType               ,
    sessionScopeName               ,
    reciteMode                 = null
  )          {
    const selectedTypes = allowedTypes.length > 0 ? allowedTypes : OBJECTIVE_QUESTION_TYPES;
    const filteredItems                           = [];
    for (const item of sourceItems) {
      if (selectedTypes.includes(item.question.type)) {
        filteredItems.push(item);
      }
    }
    if (filteredItems.length === 0) {
      return false;
    }
    const count = filteredItems.length; // 调用方已按题量截断（Android 由 questionCount 参数控制）
    const selectedItems = randomize ? shuffled(filteredItems).slice(0, count) : filteredItems.slice(0, count);
    this.sessionId = newPracticeId();
    this.transferred = false;
    this.reciteMode = reciteMode;
    this.shuffleEnabled = null;
    this.questions = selectedItems.map((item)           => item.question);
    this.questionSessionKeys = buildSessionKeys(selectedItems);
    this.index = 0;
    this.selectedAnswer = [];
    this.lastResult = null;
    this.mode = normalizePracticeMode(practiceMode);
    this.batchSubmitted = false;
    this.batchGroupSize = coerceIn(batchGroupSize, 1, Math.max(1, count));
    this.batchGroupStartIndex = 0;
    this.sessionResults.clear();
    this.answerResults.clear();
    this.answerEdits.clear();
    this.draftAnswers.clear();
    this.questionBankIds.clear();
    this.optionShuffleSeed = this.host.now();
    for (let i = 0; i < selectedItems.length; i++) {
      const sessionKey = this.questionSessionKeys[i];
      if (selectedItems[i].bankId.length > 0) {
        this.questionBankIds.set(sessionKey, selectedItems[i].bankId);
      }
    }
    this.sessionScopeType = sessionScopeType !== null && sessionScopeType.length > 0 ? sessionScopeType : null;
    this.sessionScopeName = sessionScopeName !== null && sessionScopeName.length > 0 ? sessionScopeName : null;
    // Android practiceSourceLabel：特殊会话（错题本/今日复习/收藏夹）决定记录 source，其余为范围名
    this.sourceLabel = this.sessionScopeName !== null ? this.sessionScopeName : '当前题库';
    this.startedAt = this.host.now();
    this.isCurrent = true;
    this.touchActiveAt();
    this.sequentialBankId = null;
    this.sequentialStartIndex = null;
    this.sequentialNextIndexAfterComplete = null;
    this.checkpoint();
    return true;
  }

  /** 顺序练习：从池中按进度起点截取（等价 Android startSequentialPracticeSession） */
  startSequential(
    sourceItems                          ,
    allowedTypes          ,
    questionCount        ,
    startMode        ,
    customStartNumber        ,
    progressKey        ,
    progressValue               ,
    practiceMode        ,
    batchGroupSize        ,
    scopeLabel        ,
    scopeType                = null
  )          {
    const selectedTypes = allowedTypes.length > 0 ? allowedTypes : OBJECTIVE_QUESTION_TYPES;
    const source                           = [];
    for (const item of sourceItems) {
      if (selectedTypes.includes(item.question.type)) {
        source.push(item);
      }
    }
    if (source.length === 0) {
      return false;
    }
    const startIndex = resolveSequentialStartIndex(progressValue, source.length, startMode, customStartNumber);
    const count = coerceIn(questionCount, 1, source.length);
    const selectedSources = source.slice(startIndex, startIndex + count);
    if (selectedSources.length === 0) {
      return false;
    }
    const started = this.start(selectedSources, selectedTypes, false, practiceMode, batchGroupSize, scopeType, scopeLabel);
    if (started) {
      const nextIndex = startIndex + selectedSources.length;
      this.sequentialBankId = progressKey;
      this.sequentialStartIndex = startIndex;
      this.sequentialNextIndexAfterComplete = nextIndex >= source.length ? 0 : nextIndex;
    }
    if (started) { this.checkpoint(); }
    return started;
  }

  // 只调整后续进度的写入位置，保留本轮题目、答案和开练时的名称。
  sequentialKey()                { return this.sequentialBankId; }

  setSequentialKey(key               )       { this.sequentialBankId = key; }

  sessionKeyAt(index        )                {
    return index >= 0 && index < this.questionSessionKeys.length ? this.questionSessionKeys[index] : null;
  }

  currentSessionKey()                {
    return this.sessionKeyAt(this.index);
  }

  bankForIndex(index        )                  {
    const sessionKey = this.sessionKeyAt(index);
    const mappedBankId = sessionKey !== null ? this.questionBankIds.get(sessionKey) : undefined;
    if (mappedBankId !== undefined) {
      for (const bank of this.host.banks()) {
        if (bank.id === mappedBankId) {
          return bank;
        }
      }
    }
    return this.activeBank();
  }

  currentSourceBank()                  {
    return this.bankForIndex(this.index);
  }

  bankIdAt(index        )         {
    const sessionKey = this.sessionKeyAt(index);
    const mappedBankId = sessionKey !== null ? this.questionBankIds.get(sessionKey) : undefined;
    if (mappedBankId !== undefined && mappedBankId.length > 0) {
      return mappedBankId;
    }
    const bank = this.bankForIndex(index);
    return bank !== null ? bank.id : '';
  }

  currentQuestion()                  {
    if (this.questions.length === 0) {
      return null;
    }
    const minIndex = this.mode === PRACTICE_MODE_BATCH ? this.batchStartIndex() : 0;
    const maxIndex = this.mode === PRACTICE_MODE_BATCH ? this.batchEndIndex() : this.questions.length - 1;
    this.index = coerceIn(this.index, minIndex, maxIndex);
    return this.questions[this.index];
  }

  // ---------- 翻题 ----------

  nextQuestion()       {
    if (this.questions.length === 0) {
      return;
    }
    const prev = this.index;
    const maxIndex = this.mode === PRACTICE_MODE_BATCH ? this.batchEndIndex() : this.questions.length - 1;
    this.index = Math.min(this.index + 1, maxIndex);
    this.restoreSelectionForCurrent();
    if (this.index !== prev) {
      this.touchActiveAt();
    }
    this.moved();
  }

  previousQuestion()       {
    if (this.questions.length === 0) {
      return;
    }
    const prev = this.index;
    const minIndex = this.mode === PRACTICE_MODE_BATCH ? this.batchStartIndex() : 0;
    this.index = Math.max(this.index - 1, minIndex);
    this.restoreSelectionForCurrent();
    if (this.index !== prev) {
      this.touchActiveAt();
    }
    this.moved();
  }

  goToQuestion(index        )       {
    if (this.questions.length === 0) {
      return;
    }
    const prev = this.index;
    const minIndex = this.mode === PRACTICE_MODE_BATCH ? this.batchStartIndex() : 0;
    const maxIndex = this.mode === PRACTICE_MODE_BATCH ? this.batchEndIndex() : this.questions.length - 1;
    this.index = coerceIn(index, minIndex, maxIndex);
    this.restoreSelectionForCurrent();
    if (this.index !== prev) {
      this.touchActiveAt();
    }
    this.moved();
  }

  // ---------- 作答 ----------

  toggleAnswer(key        , multiple         )       {
    let nextAnswer           = [];
    if (multiple) {
      nextAnswer = this.selectedAnswer.includes(key)
        ? this.selectedAnswer.filter((item)          => item !== key)
        : this.selectedAnswer.concat([key]);
    } else {
      nextAnswer = [key];
    }
    this.updateCurrentAnswer(nextAnswer);
  }

  updateTextAnswer(text        )       {
    this.updateCurrentAnswer([text]);
  }

  updateBlankAnswer(index        , text        )       {
    const question = this.currentQuestion();
    if (question === null || !hasStructuredAnswers(question)) {
      return;
    }
    const count = question.blankAnswers.length;
    if (index < 0 || index >= count) {
      return;
    }
    const next = padUserAnswers(this.selectedAnswer, count).slice();
    next[index] = text;
    this.updateCurrentAnswer(next);
  }

          updateCurrentAnswer(answer          )       {
    const question = this.currentQuestion();
    let normalizedAnswer          ;
    if (question !== null && hasStructuredAnswers(question)) {
      normalizedAnswer = padUserAnswers(answer, question.blankAnswers.length);
    } else {
      normalizedAnswer = [];
      for (const value of answer) {
        if (value.trim().length > 0) {
          normalizedAnswer.push(value.trim());
        }
      }
    }
    const changed = !sameStringArray(this.selectedAnswer, normalizedAnswer);
    this.selectedAnswer = normalizedAnswer;
    const sessionKey = this.currentSessionKey();
    const edit = this.answerEdits.get(sessionKey ?? '');
    if (edit !== undefined && edit.draft !== null) {
      edit.draft = normalizedAnswer.slice();
    } else if (!this.answerResults.has(sessionKey ?? '')) {
      if (question !== null && sessionKey !== null) {
        if (!normalizedAnswer.some((value)          => value.trim().length > 0)) {
          this.draftAnswers.delete(sessionKey);
        } else {
          this.draftAnswers.set(sessionKey, normalizedAnswer);
        }
      }
    }
    if (changed) {
      this.touchActiveAt();
    }
    this.checkpoint(true);
  }

  // ---------- 判题/提交 ----------

          currentWrongSource()         {
    if (this.sessionScopeType === 'GROUP' || this.sessionScopeType === 'BANK') { return '练习'; }
    if (this.sourceLabel === '错题本') {
      return '错题练习';
    }
    if (this.sourceLabel === '今日复习') {
      return '今日复习';
    }
    if (this.sourceLabel === '收藏夹') {
      return '收藏练习';
    }
    return '练习';
  }

          applyResultEffects(bank                 , question          , result                     , now        ,
    book                       = this.host.wrongBook())       {
    if (result.autoScored && result.correct) {
      applyWrongRight(book, bank, question, now);
    } else if (result.autoScored) {
      applyWrongAnswer(book, bank, question, result.userAnswer, this.currentWrongSource(), now);
    }
  }

  isEditingAnswer()          {
    const edit = this.answerEdits.get(this.currentSessionKey() ?? '');
    return edit !== undefined && edit.draft !== null;
  }

          wrongIndex(bank          , question          )         {
    return this.host.wrongBook().findIndex((entry                    )          =>
      entry.bankId === bank.id && entry.question.id === question.id);
  }

  // 在单题副本上重放判题，既能核对上次结果，也能从首次提交前的状态重算。
          replayWrong(edit                    , bank          , result                     ,
    now        )                            {
    const book                       = edit.before === null ? [] : [edit.before];
    this.applyResultEffects(bank, result.question, result, now, book);
    return book[0] ?? null;
  }

  answerEditError()         {
    const key = this.currentSessionKey() ?? '';
    const edit = this.answerEdits.get(key);
    const saved = this.answerResults.get(key);
    const bank = this.currentSourceBank();
    const question = this.currentQuestion();
    if (this.mode !== PRACTICE_MODE_INSTANT || this.reciteMode === true || saved === undefined ||
      edit === undefined || bank === null || question === null || saved.sourceBankId !== bank.id ||
      saved.question.id !== question.id || saved.autoScored !== isAutoScoredQuestionType(question.type)) {
      return '旧版练习缺少判题记录，无法修改答案';
    }
    if (!saved.autoScored) { return ''; }
    const previous = new QuestionCheckResult(question, saved.userAnswer, saved.correct, saved.answerText, true);
    const expected = this.replayWrong(edit, bank, previous, edit.submittedAt);
    const actual = this.host.wrongBook()[this.wrongIndex(bank, question)] ?? null;
    if (expected === null ? actual !== null : actual === null ||
      JSON.stringify(wrongEntryToJson(expected)) !== JSON.stringify(wrongEntryToJson(actual))) {
      return '该题的错题记录已更新，无法修改答案';
    }
    return '';
  }

  beginAnswerEdit()         {
    const error = this.answerEditError();
    if (error.length > 0) { return error; }
    const edit = this.answerEdits.get(this.currentSessionKey() ?? '');
    if (edit !== undefined && edit.draft === null && this.lastResult !== null) {
      edit.draft = this.lastResult.userAnswer.slice();
      this.restoreSelectionForCurrent();
      this.touchActiveAt();
      this.persist('修改答案');
    }
    return '';
  }

  cancelAnswerEdit()       {
    const edit = this.answerEdits.get(this.currentSessionKey() ?? '');
    if (edit === undefined || edit.draft === null) { return; }
    edit.draft = null;
    this.restoreSelectionForCurrent();
    this.touchActiveAt();
    this.persist('取消修改');
  }

          scoreInstant(key        , bank                 , result                     , now        )       {
    if (bank === null) { return; }
    const book = this.host.wrongBook();
    const index = result.autoScored ? this.wrongIndex(bank, result.question) : -1;
    let edit = this.answerEdits.get(key);
    if (edit === undefined) {
      const before = index < 0 ? null : parseWrongEntry(wrongEntryToJson(book[index]));
      edit = new PracticeAnswerEdit(before, now);
      this.answerEdits.set(key, edit);
    }
    if (result.autoScored) {
      const next = this.replayWrong(edit, bank, result, now);
      if (next === null) {
        if (index >= 0) { book.splice(index, 1); }
      } else if (index < 0) {
        book.unshift(next);
      } else {
        book[index] = next;
      }
    }
    edit.submittedAt = now;
    edit.draft = null;
  }

  submitQuestion()                             {
    if (this.mode === PRACTICE_MODE_BATCH && !this.batchSubmitted) {
      return null;
    }
    const question = this.currentQuestion();
    if (question === null) {
      return null;
    }
    const sessionKey = this.currentSessionKey();
    if (sessionKey === null || (this.answerResults.has(sessionKey) &&
      (!this.isEditingAnswer() || this.answerEditError().length > 0))) {
      return null;
    }
    const now = this.host.now();
    const result = evaluateQuestion(question, this.selectedAnswer);
    const bank = this.bankForIndex(this.index);
    this.lastResult = result;
    this.sessionResults.set(sessionKey, result.correct);
    this.answerResults.set(sessionKey,
      resultToStudyQuestionResult(result, bank !== null ? bank.id : null, bank !== null ? bank.name : null));
    if (this.mode === PRACTICE_MODE_INSTANT) {
      this.scoreInstant(sessionKey, bank, result, now);
      this.draftAnswers.delete(sessionKey);
    } else {
      this.applyResultEffects(bank, question, result, now);
    }
    this.touchActiveAt();
    this.persist('提交答案');
    return result;
  }

  submitBatch()          {
    if (this.mode !== PRACTICE_MODE_BATCH || this.questions.length === 0 || this.batchSubmitted) {
      return false;
    }
    const now = this.host.now();
    for (const index of this.batchIndexes()) {
      if (index < 0 || index >= this.questions.length) {
        continue;
      }
      const question = this.questions[index];
      const sessionKey = this.sessionKeyAt(index);
      if (sessionKey === null) {
        continue;
      }
      const userAnswer = this.draftAnswers.get(sessionKey) !== undefined ? this.draftAnswers.get(sessionKey)             : [];
      const result = evaluateQuestion(question, userAnswer);
      const bank = this.bankForIndex(index);
      this.sessionResults.set(sessionKey, result.correct);
      this.answerResults.set(sessionKey,
        resultToStudyQuestionResult(result, bank !== null ? bank.id : null, bank !== null ? bank.name : null));
      this.applyResultEffects(bank, question, result, now);
    }
    this.batchSubmitted = true;
    this.index = this.batchStartIndex();
    this.restoreSelectionForCurrent();
    this.touchActiveAt();
    this.checkpoint();
    this.persist('批量提交');
    return true;
  }

  isDraftAnswered(index        )          {
    if (index < 0 || index >= this.questions.length) {
      return false;
    }
    const sessionKey = this.sessionKeyAt(index);
    if (sessionKey === null) {
      return false;
    }
    const draft = this.draftAnswers.get(sessionKey);
    return isUserAnswerComplete(this.questions[index],
      draft !== undefined ? draft : []);
  }

  resultCorrectAt(index        )                 {
    const sessionKey = this.sessionKeyAt(index);
    if (sessionKey === null) {
      return null;
    }
    const result = this.answerResults.get(sessionKey);
    return result !== undefined ? result.correct : null;
  }

  draftAnsweredCount()         {
    const indexes = this.mode === PRACTICE_MODE_BATCH ? this.batchIndexes() : allIndexes(this.questions.length);
    let count = 0;
    for (const index of indexes) {
      if (this.isDraftAnswered(index)) {
        count += 1;
      }
    }
    return count;
  }

  answeredCount()         {
    return this.sessionResults.size;
  }

  autoScoredCorrectCount()         {
    let count = 0;
    for (const result of this.answerResults.values()) {
      if (result.autoScored && result.correct) {
        count += 1;
      }
    }
    return count;
  }

  autoScoredAccuracyPercent()         {
    let scored = 0;
    let correct = 0;
    for (const result of this.answerResults.values()) {
      if (result.autoScored) {
        scored += 1;
        if (result.correct) {
          correct += 1;
        }
      }
    }
    return scored === 0 ? 0 : Math.floor(correct * 100 / scored);
  }

  unsubmittedQuestionIndexes()           {
    if (this.mode === PRACTICE_MODE_BATCH) {
      return [];
    }
    const out           = [];
    for (let index = 0; index < this.questions.length; index++) {
      const sessionKey = this.sessionKeyAt(index);
      if (sessionKey === null || !this.answerResults.has(sessionKey)) {
        out.push(index);
      }
    }
    return out;
  }

  submitUnansweredAsBlank()         {
    if (this.mode === PRACTICE_MODE_BATCH || this.questions.length === 0) {
      return 0;
    }
    const unsubmitted = this.unsubmittedQuestionIndexes();
    if (unsubmitted.length === 0) {
      return 0;
    }
    const now = this.host.now();
    for (const index of unsubmitted) {
      const question = this.questions[index];
      const sessionKey = this.sessionKeyAt(index);
      if (sessionKey === null) {
        continue;
      }
      const result = evaluateQuestion(question, []);
      const bank = this.bankForIndex(index);
      this.sessionResults.set(sessionKey, result.correct);
      this.answerResults.set(sessionKey,
        resultToStudyQuestionResult(result, bank !== null ? bank.id : null, bank !== null ? bank.name : null));
      this.scoreInstant(sessionKey, bank, result, now);
      this.draftAnswers.delete(sessionKey);
    }
    this.restoreSelectionForCurrent();
    this.checkpoint();
    this.persist();
    return unsubmitted.length;
  }

  // ---------- 批量分组 ----------

  batchStartIndex()         {
    if (this.questions.length === 0) {
      return 0;
    }
    return coerceIn(this.batchGroupStartIndex, 0, this.questions.length - 1);
  }

  batchEndIndex()         {
    if (this.questions.length === 0) {
      return 0;
    }
    return Math.min(this.batchStartIndex() + this.batchGroupSize - 1, this.questions.length - 1);
  }

  batchIndexes()           {
    const out           = [];
    if (this.questions.length === 0) {
      return out;
    }
    for (let i = this.batchStartIndex(); i <= this.batchEndIndex(); i++) {
      out.push(i);
    }
    return out;
  }

  batchGroupNumber()         {
    if (this.questions.length === 0) {
      return 0;
    }
    return Math.floor(this.batchStartIndex() / this.batchGroupSize) + 1;
  }

  batchGroupCount()         {
    if (this.questions.length === 0) {
      return 0;
    }
    return Math.ceil(this.questions.length / this.batchGroupSize);
  }

  canStartNextBatchGroup()          {
    return this.mode === PRACTICE_MODE_BATCH && this.batchSubmitted && this.batchEndIndex() < this.questions.length - 1;
  }

  startNextBatchGroup()          {
    if (!this.canStartNextBatchGroup()) {
      return false;
    }
    this.batchGroupStartIndex = this.batchEndIndex() + 1;
    this.index = this.batchGroupStartIndex;
    this.selectedAnswer = [];
    this.lastResult = null;
    this.batchSubmitted = false;
    this.restoreSelectionForCurrent();
    this.touchActiveAt();
    this.checkpoint();
    return true;
  }

  isAllBatchGroupsSubmitted()          {
    if (this.mode !== PRACTICE_MODE_BATCH || !this.batchSubmitted) {
      return false;
    }
    if (this.batchEndIndex() < this.questions.length - 1) {
      return false;
    }
    for (let index = 0; index < this.questions.length; index++) {
      const sessionKey = this.sessionKeyAt(index);
      if (sessionKey !== null && !this.answerResults.has(sessionKey)) {
        return false;
      }
    }
    return true;
  }

  // ---------- 斩题 / 收藏 ----------

  canSlashCurrent(slashEnabled         )          {
    if (!slashEnabled || this.currentQuestion() === null) {
      return false;
    }
    return this.currentWrongSource() === '练习';
  }

  slashCurrent()          {
    const question = this.currentQuestion();
    if (question === null) {
      return false;
    }
    const bank = this.bankForIndex(this.index);
    if (bank === null) {
      return false;
    }
    const key = questionKeyOf(question);
    const now = this.host.now();
    const slashed = this.host.slashedQuestions();
    if (!slashed.some((entry)          => entry.bankId === bank.id && entry.questionKey === key)) {
      slashed.unshift(new SlashedQuestionEntry(bank.id, key, now));
    }
    const currentIndex = this.index;
    const currentSessionKey = this.sessionKeyAt(currentIndex);
    this.questions.splice(currentIndex, 1);
    this.questionSessionKeys.splice(currentIndex, 1);
    if (currentSessionKey !== null) {
      this.sessionResults.delete(currentSessionKey);
      this.answerResults.delete(currentSessionKey);
      this.answerEdits.delete(currentSessionKey);
      this.draftAnswers.delete(currentSessionKey);
      this.questionBankIds.delete(currentSessionKey);
    }
    this.lastResult = null;
    this.selectedAnswer = [];
    if (this.questions.length === 0) {
      this.index = 0;
      this.batchSubmitted = false;
      this.batchGroupStartIndex = 0;
    } else {
      this.index = Math.min(currentIndex, this.questions.length - 1);
      if (this.mode === PRACTICE_MODE_BATCH) {
        this.batchGroupStartIndex = Math.min(this.batchGroupStartIndex, this.questions.length - 1);
        if (this.index < this.batchStartIndex()) {
          this.index = this.batchStartIndex();
        }
        if (this.index > this.batchEndIndex()) {
          this.index = this.batchEndIndex();
        }
      }
      this.restoreSelectionForCurrent();
      this.touchActiveAt();
      this.checkpoint();
    }
    this.persist();
    return true;
  }

  bankForQuestion(question          )                  {
    let index = -1;
    for (let i = 0; i < this.questions.length; i++) {
      if (this.questions[i] === question) {
        index = i;
        break;
      }
    }
    if (index < 0) {
      index = this.questions.findIndex((item)          => questionEquals(item, question));
    }
    return index >= 0 ? this.bankForIndex(index) : this.activeBank();
  }

  isCurrentFavorited()          {
    const question = this.currentQuestion();
    if (question === null) {
      return false;
    }
    const bank = this.bankForQuestion(question);
    if (bank === null) {
      return false;
    }
    return this.host.favoriteQuestions().some((entry)          => entry.bankId === bank.id && entry.question.id === question.id);
  }

  toggleCurrentFavorite()          {
    const question = this.currentQuestion();
    if (question === null) {
      return false;
    }
    const bank = this.bankForQuestion(question);
    if (bank === null) {
      return false;
    }
    const favorites = this.host.favoriteQuestions();
    const index = favorites.findIndex((entry)          => entry.bankId === bank.id && entry.question.id === question.id);
    if (index >= 0) {
      favorites.splice(index, 1);
    } else {
      favorites.unshift(new FavoriteQuestionEntry(bank.id, bank.name, question, this.host.now()));
    }
    this.persist();
    return true;
  }

  // ---------- 快速编辑 ----------

  updateCurrentQuestion(updated          )          {
    const current = this.currentQuestion();
    if (current === null) {
      return false;
    }
    const targetBank = this.bankForQuestion(current);
    if (targetBank === null) {
      return false;
    }
    const questionIndex = targetBank.questions.findIndex((item)          => item.id === current.id);
    if (questionIndex < 0) {
      return false;
    }
    updated.id = current.id;
    updated.number = current.number;
    updated.type = current.type;
    updated.category = current.category;
    updated.images = current.images;
    updated.score = current.score;
    const sanitizedUpdated = sanitizeQuestion(updated);
    targetBank.questions[questionIndex] = sanitizedUpdated;
    const currentIndex = coerceIn(this.index, 0, this.questions.length - 1);
    this.questions[currentIndex] = sanitizedUpdated;
    const currentSessionKey = this.sessionKeyAt(currentIndex);
    const mappedBankId = currentSessionKey !== null && this.questionBankIds.get(currentSessionKey) !== undefined
      ? this.questionBankIds.get(currentSessionKey)          
      : targetBank.id;
    const wrongBook = this.host.wrongBook();
    for (let i = 0; i < wrongBook.length; i++) {
      const entry = wrongBook[i];
      if (entry.bankId === mappedBankId && entry.question.id === current.id) {
        entry.bankName = targetBank.name;
        entry.question = sanitizedUpdated;
      }
    }
    const favorites = this.host.favoriteQuestions();
    for (let i = 0; i < favorites.length; i++) {
      const entry = favorites[i];
      if (entry.bankId === mappedBankId && entry.question.id === current.id) {
        entry.bankName = targetBank.name;
        entry.question = sanitizedUpdated;
      }
    }
    if (currentSessionKey !== null) {
      this.sessionResults.delete(currentSessionKey);
      this.answerResults.delete(currentSessionKey);
      this.answerEdits.delete(currentSessionKey);
      this.draftAnswers.delete(currentSessionKey);
    }
    if (this.lastResult !== null && this.lastResult.question.id === current.id) {
      this.lastResult = null;
    }
    this.selectedAnswer = [];
    this.touchActiveAt();
    this.persist();
    return true;
  }

  // ---------- 会话收尾 ----------

  completeSession()       {
    this.finishSessionIfNeeded(true);
    this.resetState();
    this.persist('练习结算');
  }

  endSession()       {
    this.finishSessionIfNeeded(false);
    this.resetState();
    this.persist('练习结算');
  }

  canSaveSequentialProgressOnExit(reciteEnabled         )          {
    return this.questions.length > 0 && this.sequentialBankId !== null && this.sequentialStartIndex !== null && !reciteEnabled;
  }

  endSessionSavingSequentialProgress(reciteEnabled         )       {
    this.saveSequentialProgressForExit(reciteEnabled);
    this.finishSessionIfNeeded(false);
    this.resetState();
    this.persist('练习结算');
  }

          saveSequentialProgressForExit(reciteEnabled         )          {
    const bankId = this.sequentialBankId;
    const startIndex = this.sequentialStartIndex;
    if (bankId === null || startIndex === null || reciteEnabled || this.questions.length === 0) {
      return false;
    }
    let targetInCurrentSession        ;
    if (this.mode === PRACTICE_MODE_BATCH) {
      if (this.batchSubmitted) {
        targetInCurrentSession = Math.min(this.batchEndIndex() + 1, this.questions.length);
      } else {
        targetInCurrentSession = this.batchStartIndex();
      }
    } else {
      const currentIndex = coerceIn(this.index, 0, this.questions.length - 1);
      const sessionKey = this.sessionKeyAt(currentIndex);
      const currentSubmitted = sessionKey !== null && this.answerResults.has(sessionKey);
      targetInCurrentSession = currentSubmitted ? Math.min(currentIndex + 1, this.questions.length) : currentIndex;
    }
    let nextProgressIndex        ;
    if (targetInCurrentSession >= this.questions.length) {
      nextProgressIndex = this.sequentialNextIndexAfterComplete !== null
        ? this.sequentialNextIndexAfterComplete
        : startIndex + this.questions.length;
    } else {
      nextProgressIndex = startIndex + targetInCurrentSession;
    }
    this.host.setSequentialProgress(bankId, Math.max(0, nextProgressIndex));
    return true;
  }

          finishSessionIfNeeded(advanceSequentialProgress         )       {
    if (this.questions.length === 0 || this.answerResults.size === 0) {
      return;
    }
    const now = this.host.now();
    const startedAt = this.startedAt !== null ? this.startedAt : now;
    const orderedResults                        = [];
    for (let index = 0; index < this.questions.length; index++) {
      const sessionKey = this.sessionKeyAt(index);
      const result = sessionKey !== null ? this.answerResults.get(sessionKey) : undefined;
      if (result !== undefined) {
        orderedResults.push(result);
      }
    }
    if (orderedResults.length === 0) {
      return;
    }
    let correctCount = 0;
    for (const result of orderedResults) {
      if (result.autoScored && result.correct) {
        correctCount += 1;
      }
    }
    const involvedBankIds           = [];
    for (const key of this.questionSessionKeys) {
      const bankId = this.questionBankIds.get(key);
      if (bankId !== undefined && !involvedBankIds.includes(bankId)) {
        involvedBankIds.push(bankId);
      }
    }
    let recordBank                  = null;
    if (this.sessionScopeType !== 'GROUP' && involvedBankIds.length === 1) {
      for (const bank of this.host.banks()) {
        if (bank.id === involvedBankIds[0]) {
          recordBank = bank;
          break;
        }
      }
    }
    const recordSource = this.currentWrongSource();
    const record = new StudyRecord(this.sessionId,
      recordBank !== null ? recordBank.name : (this.sessionScopeName !== null ? this.sessionScopeName : (this.sourceLabel.length > 0 ? this.sourceLabel : '未命名题库')),
      recordSource,
      this.sessionScopeType === 'GROUP' ? this.sourceLabel + ' 分组练习' : (this.sourceLabel.length > 0 ? this.sourceLabel : '练习记录'),
      orderedResults.length, correctCount, now);
    record.bankId = recordBank !== null ? recordBank.id : null;
    record.durationSeconds = Math.max(0, Math.floor((now - startedAt) / 1000));
    record.startedAt = startedAt;
    record.questionResults = orderedResults;
    record.scopeType = this.sessionScopeType;
    record.scopeName = this.sessionScopeName;
    this.host.addRecord(record);
    if (advanceSequentialProgress) {
      this.advanceSequentialProgressAfterComplete();
    }
  }

          advanceSequentialProgressAfterComplete()       {
    if (this.sequentialBankId === null || this.sequentialNextIndexAfterComplete === null) {
      return;
    }
    this.host.setSequentialProgress(this.sequentialBankId, Math.max(0, this.sequentialNextIndexAfterComplete));
  }

  resetState()       {
    this.questions = [];
    this.sourceLabel = '当前题库';
    this.index = 0;
    this.selectedAnswer = [];
    this.lastResult = null;
    this.mode = PRACTICE_MODE_INSTANT;
    this.batchSubmitted = false;
    this.batchGroupSize = 10;
    this.batchGroupStartIndex = 0;
    this.sessionResults.clear();
    this.answerResults.clear();
    this.answerEdits.clear();
    this.draftAnswers.clear();
    this.questionBankIds.clear();
    this.questionSessionKeys = [];
    this.optionShuffleSeed = this.host.now();
    this.startedAt = null;
    this.lastActiveAt = 0;
    this.isCurrent = true;
    this.sessionScopeType = null;
    this.sessionScopeName = null;
    this.sequentialBankId = null;
    this.sequentialStartIndex = null;
    this.sequentialNextIndexAfterComplete = null;
    this.checkpoint();
  }

          restoreSelectionForCurrent()       {
    const question = this.currentQuestion();
    if (question === null) {
      this.selectedAnswer = [];
      this.lastResult = null;
      return;
    }
    const sessionKey = this.currentSessionKey();
    if (this.mode === PRACTICE_MODE_BATCH && !this.batchSubmitted) {
      const draft = sessionKey !== null ? this.draftAnswers.get(sessionKey) : undefined;
      this.selectedAnswer = draft !== undefined ? draft : [];
      this.lastResult = null;
      return;
    }
    const edit = this.answerEdits.get(sessionKey ?? '');
    if (edit !== undefined && edit.draft !== null) {
      this.selectedAnswer = edit.draft.slice();
      this.lastResult = null;
      return;
    }
    const result = sessionKey !== null ? this.answerResults.get(sessionKey) : undefined;
    this.selectedAnswer = result !== undefined ? result.userAnswer : (sessionKey !== null ? this.draftAnswers.get(sessionKey) ?? [] : []);
    if (result !== undefined) {
      this.lastResult = new QuestionCheckResult(question, result.userAnswer, result.correct, result.answerText, result.autoScored);
      this.lastResult.userBlankAnswers = result.userBlankAnswers.slice();
    } else {
      this.lastResult = null;
    }
  }
}

function buildSessionKeys(items                          )           {
  const occurrences = new Map                ();
  const keys           = [];
  for (const item of items) {
    const base = `${item.bankId}#${item.question.id}`;
    const occurrence = occurrences.get(base) !== undefined ? occurrences.get(base)           : 0;
    occurrences.set(base, occurrence + 1);
    keys.push(occurrence === 0 ? base : `${base}#${occurrence}`);
  }
  return keys;
}

function allIndexes(count        )           {
  const out           = [];
  for (let i = 0; i < count; i++) {
    out.push(i);
  }
  return out;
}

function questionEquals(a          , b          )          {
  return a.id === b.id && a.type === b.type && a.question === b.question;
}

/** 题池源（不含已斩题），等价 Android activePracticePoolSources（单库作用域版本） */
function bankPoolSources(bank          , isSlashed                                                 )                           {
  const out                           = [];
  for (const question of bank.questions) {
    if (!isSlashed(bank.id, question)) {
      out.push(new PracticeQuestionSource(bank.id, bank.name, normalizeBankGroupName(bank.groupName), question));
    }
  }
  return out;
}

exports.DEFAULT_BANK_GROUP_NAME = DEFAULT_BANK_GROUP_NAME;

function snapshotRecord(value                    )                         {
  if (value === null || value === undefined || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Invalid practice snapshot');
  }
  return value                          ;
}

function snapshotStrings(value                    )           {
  if (!Array.isArray(value)) { throw new Error('Invalid practice answers'); }
  const result           = [];
  for (let i = 0; i < value.length; i++) {
    if (typeof value[i] !== 'string') { throw new Error('Invalid practice answer'); }
    result.push(value[i]          );
  }
  return result;
}

function snapshotNumber(raw                        , key        )         {
  const value = raw[key];
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) { throw new Error('Invalid practice number'); }
  return value;
}

function sameStringArray(a          , b          )          {
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) {
      return false;
    }
  }
  return true;
}

function snapshotOptionalString(value                    )                {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

exports.normalizePracticeMode = normalizePracticeMode;
exports.resolveSequentialStartIndex = resolveSequentialStartIndex;
exports.bankPoolSources = bankPoolSources;
exports.PracticeQuestionSource = PracticeQuestionSource;
exports.PracticeHost = PracticeHost;
exports.PracticeSessionCore = PracticeSessionCore;
exports.PRACTICE_MODE_INSTANT = PRACTICE_MODE_INSTANT;
exports.PRACTICE_MODE_BATCH = PRACTICE_MODE_BATCH;
exports.PRACTICE_ORDER_RANDOM = PRACTICE_ORDER_RANDOM;
exports.PRACTICE_ORDER_SEQUENTIAL = PRACTICE_ORDER_SEQUENTIAL;
exports.SEQUENTIAL_START_LAST = SEQUENTIAL_START_LAST;
exports.SEQUENTIAL_START_FIRST = SEQUENTIAL_START_FIRST;
exports.SEQUENTIAL_START_CUSTOM = SEQUENTIAL_START_CUSTOM;
exports.OBJECTIVE_QUESTION_TYPES = OBJECTIVE_QUESTION_TYPES;
exports.ALL_QUESTION_TYPES = ALL_QUESTION_TYPES;
  };
  __factories["state/QuestionSearch"] = function(__req, exports) {
/**
 * 题目搜索 — 移植自 Android QuestionSearch.kt（QuestionSearchEngine）。
 * 关键词按空白切分、全角标点归一；四个字段（题干/选项/答案/解析）须全部关键词命中才入选，
 * matchedFields 记录任一关键词命中的字段（保持 题干→选项→答案→解析 顺序）。纯函数，Node 可测。
 */
const { Question, QuizBank, DEFAULT_BANK_GROUP_NAME, normalizeBankGroupName } = __req("../domain/Models");

const SEARCH_SCOPE_ACTIVE = 'active';
const SEARCH_SCOPE_ALL = 'all';
const SEARCH_SCOPE_BANK_PREFIX = 'bank:';

const SEARCH_FIELD_QUESTION = '题干';
const SEARCH_FIELD_OPTIONS = '选项';
const SEARCH_FIELD_ANSWER = '答案';
const SEARCH_FIELD_ANALYSIS = '解析';

const FIELD_ORDER           = [
  SEARCH_FIELD_QUESTION, SEARCH_FIELD_OPTIONS, SEARCH_FIELD_ANSWER, SEARCH_FIELD_ANALYSIS
];

class QuestionSearchResult {
  bankId        ;
  bankName        ;
  groupName        ;
  questionIndex        ;
  question          ;
  matchedFields          ;
  constructor(bankId        , bankName        , groupName        , questionIndex        ,
    question          , matchedFields          ) {
    this.bankId = bankId;
    this.bankName = bankName;
    this.groupName = groupName;
    this.questionIndex = questionIndex;
    this.question = question;
    this.matchedFields = matchedFields;
  }
  resultKey()         {
    return `${this.bankId}:${this.question.id}:${this.questionIndex}`;
  }
}

/** scopeKey: 'active' / 'all' / 'bank:<id>'（active 无当前题库时回退 all，对齐 Android toSearchScope） */
function resolveSearchScope(scopeKey        , activeBankId               )         {
  if (scopeKey === SEARCH_SCOPE_ACTIVE && activeBankId !== null) {
    return SEARCH_SCOPE_ACTIVE;
  }
  if (scopeKey.startsWith(SEARCH_SCOPE_BANK_PREFIX)) {
    return scopeKey;
  }
  return SEARCH_SCOPE_ALL;
}

function searchTokens(query        )           {
  const tokens           = [];
  const seen = new Set        ();
  const rawParts = query.split(/\s+/);
  for (const part of rawParts) {
    const token = normalizeForSearch(part);
    if (token.length === 0 || seen.has(token)) {
      continue;
    }
    seen.add(token);
    tokens.push(token);
  }
  return tokens;
}

function matchesFields(fields          , tokens          )          {
  return tokens.every((token        )          => fields.some((field        )          => field.includes(token)));
}

function matchingBanks(banks            , query        )             {
  const tokens = searchTokens(query);
  if (!tokens.length) { return banks; }
  return banks.filter((bank          )          => matchesFields(
    [normalizeForSearch(bank.name), normalizeForSearch(normalizeBankGroupName(bank.groupName))], tokens));
}

/** 列表还可搜原题号。缺号时只用原题库位置，不能使用筛选后的行号。 */
function matchesListQuestion(question          , tokens          , bankPosition         = 0)          {
  if (!tokens.length) { return true; }
  const fields = [normalizeForSearch(question.number) || (bankPosition > 0 ? String(bankPosition) : ''),
    normalizeForSearch(question.question)];
  if (matchesFields(fields, tokens)) { return true; }
  for (const field of fieldTextsOf(question).slice(1)) { fields.push(normalizeForSearch(field)); }
  for (const option of question.options) {
    if (option.analysis) { fields.push(normalizeForSearch(option.analysis)); }
  }
  return matchesFields(fields, tokens);
}

function searchQuestions(
  banks            ,
  activeBankId               ,
  query        ,
  scopeKey        
)                         {
  const tokens = searchTokens(query);
  if (tokens.length === 0) {
    return [];
  }
  const scope = resolveSearchScope(scopeKey, activeBankId);
  const targetBankId = scope.startsWith(SEARCH_SCOPE_BANK_PREFIX)
    ? scope.substring(SEARCH_SCOPE_BANK_PREFIX.length) : '';
  const results                         = [];
  for (const bank of banks) {
    if (scope === SEARCH_SCOPE_ACTIVE && bank.id !== activeBankId) {
      continue;
    }
    if (targetBankId.length > 0 && bank.id !== targetBankId) {
      continue;
    }
    for (let index = 0; index < bank.questions.length; index++) {
      const question = bank.questions[index];
      const fieldTexts = fieldTextsOf(question);
      const normalized           = [];
      for (const text of fieldTexts) {
        normalized.push(normalizeForSearch(text));
      }
      if (!matchesFields(normalized, tokens)) {
        continue;
      }
      const matchedFields           = [];
      for (let f = 0; f < FIELD_ORDER.length; f++) {
        let hit = false;
        for (const token of tokens) {
          if (normalized[f].indexOf(token) >= 0) {
            hit = true;
            break;
          }
        }
        if (hit) {
          matchedFields.push(FIELD_ORDER[f]);
        }
      }
      results.push(new QuestionSearchResult(
        bank.id,
        bank.name,
        bank.groupName.trim().length > 0 ? bank.groupName : DEFAULT_BANK_GROUP_NAME,
        index + 1,
        question,
        matchedFields
      ));
    }
  }
  return results;
}

/** 与 Android 字段顺序一致：题干 / "key text" 串接的选项 / 答案(含多空) / 解析 */
function fieldTextsOf(question          )           {
  let optionsText = '';
  for (const option of question.options) {
    optionsText += `${option.key} ${option.text} `;
  }
  let answerText = question.answer.join(' ');
  if (question.blankAnswers.length > 0) {
    for (const blanks of question.blankAnswers) {
      answerText += ` ${blanks.join(' ')}`;
    }
  }
  return [question.question, optionsText, answerText, question.analysis];
}

function normalizeForSearch(value        )         {
  const text = value.trim().toLowerCase();
  if (!/[，。；：（）！？\s]/.test(text)) { return text; }
  return text
    .replace(/，/g, ',').replace(/。/g, '.').replace(/；/g, ';').replace(/：/g, ':')
    .replace(/（/g, '(').replace(/）/g, ')').replace(/！/g, '!').replace(/？/g, '?')
    .replace(/\s+/g, ' ');
}

exports.resolveSearchScope = resolveSearchScope;
exports.searchTokens = searchTokens;
exports.matchingBanks = matchingBanks;
exports.matchesListQuestion = matchesListQuestion;
exports.searchQuestions = searchQuestions;
exports.QuestionSearchResult = QuestionSearchResult;
exports.SEARCH_SCOPE_ACTIVE = SEARCH_SCOPE_ACTIVE;
exports.SEARCH_SCOPE_ALL = SEARCH_SCOPE_ALL;
exports.SEARCH_SCOPE_BANK_PREFIX = SEARCH_SCOPE_BANK_PREFIX;
exports.SEARCH_FIELD_QUESTION = SEARCH_FIELD_QUESTION;
exports.SEARCH_FIELD_OPTIONS = SEARCH_FIELD_OPTIONS;
exports.SEARCH_FIELD_ANSWER = SEARCH_FIELD_ANSWER;
exports.SEARCH_FIELD_ANALYSIS = SEARCH_FIELD_ANALYSIS;
  };
  __factories["state/QuizTheme"] = function(__req, exports) {
class ThemeMode {
  static          Light         = 'light';
  static          Dark         = 'dark';
  static          EyeCare         = 'eye_care';
}

function readThemeMode(value        , legacyDark         )         {
  if (value === ThemeMode.Light || value === ThemeMode.Dark || value === ThemeMode.EyeCare) {
    return value;
  }
  return legacyDark ? ThemeMode.Dark : ThemeMode.Light;
}

class EyeCareColors {
  static          PRIMARY         = '#265759';
  static          PRIMARY_SOFT         = '#DCEAE4';
  static          ON_BRAND         = '#FFFCF6';
  static          ON_BRAND_SUB         = '#E0EAE4';
  static          BG         = '#EDE5DA';
  static          CARD         = '#FAF7F0';
  static          TEXT         = '#2D281F';
  static          TEXT_SUB         = '#62574B';
  static          TEXT_TERTIARY         = '#6C6053';
  static          TEXT_DISABLED         = '#8B7D70';
  static          MUTED         = '#F3EBE0';
  static          BORDER         = '#D4C6B6';
  static          GREEN         = '#296446';
  static          GREEN_SOFT         = '#DDEBDB';
  static          RED         = '#A33135';
  static          RED_SOFT         = '#F5DFDA';
  static          AMBER         = '#87511B';
  static          AMBER_SOFT         = '#F7E8CE';
  static          WARN         = '#87511B';
  static          ACCENT_PURPLE         = '#674185';
  static          ACTION         = '#B7520C';
}

exports.readThemeMode = readThemeMode;
exports.ThemeMode = ThemeMode;
exports.EyeCareColors = EyeCareColors;
  };
  __factories["state/StorageUsage"] = function(__req, exports) {
/**
 * 存储统计与无主/临时文件判定纯逻辑（ArkTS 兼容子集，Node 可直跑）。
 */
const { mapImagePaths } = __req("./PracticeData");

// ponytail: 无主题图与临时文件统一跳过 1 小时内修改过的条目，避免误删导入预览或云同步在途文件；
// 上限与误删风险随业务演进可通过调小此阈值或增加在途目录注册表替代。
const ORPHAN_GRACE_MS = 60 * 60 * 1000;

class StorageFile {
  path        ;
  size        ;
  mtime        ;

  constructor(path        , size        , mtime        ) {
    this.path = path;
    this.size = size;
    this.mtime = mtime;
  }
}

class BankAiUsage {
  bytes         = 0;
  analyses         = 0;
  turns         = 0;
}

function utf8Bytes(text        )         {
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code <= 0x7f) {
      bytes += 1;
    } else if (code <= 0x7ff) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i++;
      } else {
        bytes += 3;
      }
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

function formatBytes(bytes        )         {
  if (!isFinite(bytes) || bytes <= 0) {
    return '0 B';
  }
  if (bytes < 1024) {
    return `${Math.floor(bytes)} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

function normalizePath(p        )         {
  let clean = p.trim();
  if (clean.startsWith('file://')) {
    clean = clean.substring(7);
  }
  clean = clean.replace(/\/+/g, '/');
  if (clean.length > 1 && clean.endsWith('/')) {
    clean = clean.slice(0, -1);
  }
  return clean;
}

function collectImagePaths(values          )              {
  const paths = new Set        ();
  for (const value of values) {
    if (value === null || value === undefined || typeof value !== 'object') {
      continue;
    }
    mapImagePaths(value, (raw        )         => {
      const clean = normalizePath(raw);
      if (clean.length > 0) {
        paths.add(clean);
      }
      return raw;
    });
  }
  return paths;
}

function isTempName(name        )          {
  const clean = normalizePath(name);
  const slash = clean.lastIndexOf('/');
  const base = slash >= 0 ? clean.substring(slash + 1) : clean;
  if (base.length === 0) {
    return false;
  }
  return base.startsWith('tmp_import_') ||
    base.startsWith('tmp_export_') ||
    base.startsWith('tmp_backup_') ||
    base.endsWith('.tmp');
}

function pickOrphans(
  files               ,
  referenced             ,
  now        ,
  graceMs         = ORPHAN_GRACE_MS
)                {
  const result                = [];
  for (const file of files) {
    const norm = normalizePath(file.path);
    if (norm.length === 0 || referenced.has(norm) || isTempName(norm)) {
      continue;
    }
    if (graceMs > 0 && now - file.mtime < graceMs) {
      continue;
    }
    result.push(file);
  }
  return result;
}

function isRecord(value                    )          {
  return value !== undefined && value !== null && typeof value === 'object' && !Array.isArray(value);
}

function ensureBankAiUsage(map                          , bankId        )              {
  let usage = map.get(bankId);
  if (usage === undefined) {
    usage = new BankAiUsage();
    map.set(bankId, usage);
  }
  return usage;
}

function aiCacheUsageByBank(root                               )                           {
  const result = new Map                     ();
  if (!isRecord(root          )) {
    return result;
  }
  const data = root                          ;
  if (isRecord(data['entries'])) {
    const entries = data['entries']                          ;
    for (const key of Object.keys(entries)) {
      const raw = entries[key];
      if (!isRecord(raw)) {
        continue;
      }
      const item = raw                          ;
      const bankId = typeof item['bankId'] === 'string' ? (item['bankId']          ).trim() : '';
      if (bankId.length === 0) {
        continue;
      }
      const usage = ensureBankAiUsage(result, bankId);
      usage.analyses += 1;
      usage.bytes += utf8Bytes(key) + utf8Bytes(JSON.stringify(item));
    }
  }
  if (isRecord(data['conversations'])) {
    const conversations = data['conversations']                          ;
    for (const key of Object.keys(conversations)) {
      let parsed        ;
      try {
        parsed = JSON.parse(key)          ;
      } catch (_err) {
        continue;
      }
      if (!Array.isArray(parsed) || parsed.length < 1 || typeof parsed[0] !== 'string') {
        continue;
      }
      const bankId = (parsed[0]          ).trim();
      if (bankId.length === 0) {
        continue;
      }
      const rawTurns = conversations[key];
      if (!Array.isArray(rawTurns)) {
        continue;
      }
      const turns = rawTurns            ;
      if (turns.length === 0) {
        continue;
      }
      const usage = ensureBankAiUsage(result, bankId);
      usage.turns += turns.length;
      usage.bytes += utf8Bytes(key) + utf8Bytes(JSON.stringify(turns));
    }
  }
  return result;
}

function sumSizes(files               )         {
  let total = 0;
  for (const file of files) {
    if (isFinite(file.size) && file.size > 0) {
      total += file.size;
    }
  }
  return total;
}

exports.utf8Bytes = utf8Bytes;
exports.formatBytes = formatBytes;
exports.normalizePath = normalizePath;
exports.collectImagePaths = collectImagePaths;
exports.isTempName = isTempName;
exports.pickOrphans = pickOrphans;
exports.aiCacheUsageByBank = aiCacheUsageByBank;
exports.sumSizes = sumSizes;
exports.StorageFile = StorageFile;
exports.BankAiUsage = BankAiUsage;
exports.ORPHAN_GRACE_MS = ORPHAN_GRACE_MS;
  };
  __factories["state/WrongBookOps"] = function(__req, exports) {
/**
 * 错题本写入与复习推进 — 移植自 Android QuizRepository.addWrongQuestion / markWrongQuestionRight
 * 及智能复习排期（nextReviewLevelAfterCorrect / nextReviewTimeForLevel / nextDayStart）。
 * M5 补充：作用域过滤 / 到期判定 / 手动掌握（markWrongQuestionMastered）/ 今日复习排序。纯数组变换，Node 可测。
 */
const { Question, QuizBank, WrongQuestionEntry, WrongStatus, normalizeBankGroupName } = __req("../domain/Models");

const DAY_MILLIS = 24 * 60 * 60 * 1000;

const WRONG_BOOK_SCOPE_CURRENT_BANK = 'current_bank';
const WRONG_BOOK_SCOPE_ALL_BANKS = 'all_banks';
const WRONG_BOOK_SCOPE_GROUP = 'group';
const WRONG_BOOK_SCOPE_BANK = 'bank';

const WRONG_SORT_RECENT = 'recent_wrong';
const WRONG_SORT_COUNT = 'wrong_count';
const WRONG_SORT_MASTERY = 'mastery';
const WRONG_SORT_RANDOM = 'random';

const WRONG_FILTER_NOT_MASTERED = 'not_mastered';
const WRONG_FILTER_MASTERED = 'mastered';
const WRONG_FILTER_ALL = 'all';

function startOfDay(timestamp        )         {
  const date = new Date(timestamp);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0).getTime();
}

function nextDayStart(timestamp        )         {
  return startOfDay(timestamp) + DAY_MILLIS;
}

function isWrongEntryMastered(reviewRightCount        , streakCorrectCount        )          {
  return streakCorrectCount >= 2;
}

function nextReviewLevelAfterCorrect(entry                    , mastered         )         {
  if (mastered) {
    return Math.min(5, Math.max(2, Math.max(1, entry.reviewLevel) + 1));
  }
  return 1;
}

function nextReviewTimeForLevel(now        , level        )         {
  let days = 30;
  const clamped = Math.max(0, level);
  if (clamped <= 1) {
    days = 1;
  } else if (clamped === 2) {
    days = 3;
  } else if (clamped === 3) {
    days = 7;
  } else if (clamped === 4) {
    days = 15;
  }
  return startOfDay(now) + days * DAY_MILLIS;
}

function questionKeyOf(question          )         {
  if (question.id.length > 0) {
    return question.id;
  }
  const parts           = [
    question.type,
    question.question.trim(),
    question.options.map((option)         => `${option.key}:${option.text}`).join('|'),
    question.answer.join('|'),
    question.blankAnswers.map((blanks)         => blanks.join('|')).join('||')
  ];
  return parts.join('#').toLowerCase();
}

/** 答错入库 / 复位复习进度。等价 Android addWrongQuestion。 */
function applyWrongAnswer(
  wrongBook                      ,
  bank                 ,
  question          ,
  userAnswer          ,
  source        ,
  now        
)       {
  if (bank === null) {
    return;
  }
  const index = wrongBook.findIndex((entry)          => entry.bankId === bank.id && entry.question.id === question.id);
  if (index >= 0) {
    const current = wrongBook[index];
    const updated = new WrongQuestionEntry(current.bankId, bank.name, question, userAnswer.slice(), source, now);
    updated.wrongCount = current.wrongCount + 1;
    updated.rightCount = current.rightCount;
    updated.reviewRightCount = 0;
    updated.streakCorrectCount = 0;
    updated.lastWrongAt = now;
    updated.lastCorrectAt = current.lastCorrectAt;
    updated.status = WrongStatus.NOT_MASTERED;
    updated.lastReviewedAt = now;
    updated.nextReviewAt = nextDayStart(now);
    updated.reviewLevel = 0;
    wrongBook[index] = updated;
  } else {
    const entry = new WrongQuestionEntry(bank.id, bank.name, question, userAnswer.slice(), source, now);
    entry.status = WrongStatus.NOT_MASTERED;
    entry.nextReviewAt = nextDayStart(now);
    wrongBook.unshift(entry);
  }
}

/** 答对推进复习（连续 2 次判掌握）。等价 Android markWrongQuestionRight。 */
function applyWrongRight(
  wrongBook                      ,
  bank                 ,
  question          ,
  now        
)       {
  if (bank === null) {
    return;
  }
  const index = wrongBook.findIndex((entry)          => entry.bankId === bank.id && entry.question.id === question.id);
  if (index < 0) {
    return;
  }
  const current = wrongBook[index];
  const nextReviewRightCount = current.reviewRightCount + 1;
  const nextStreakCorrectCount = current.streakCorrectCount + 1;
  const mastered = isWrongEntryMastered(nextReviewRightCount, nextStreakCorrectCount);
  const updated = new WrongQuestionEntry(current.bankId, current.bankName, question, current.lastAnswer.slice(),
    current.source, now);
  updated.wrongCount = current.wrongCount;
  updated.rightCount = current.rightCount + 1;
  updated.reviewRightCount = nextReviewRightCount;
  updated.streakCorrectCount = nextStreakCorrectCount;
  updated.lastWrongAt = current.lastWrongAt;
  updated.lastWrongJudgeRepaired = current.lastWrongJudgeRepaired;
  updated.lastCorrectAt = now;
  updated.status = mastered ? WrongStatus.MASTERED : WrongStatus.REVIEWING;
  updated.lastReviewedAt = now;
  updated.reviewLevel = nextReviewLevelAfterCorrect(current, mastered);
  updated.nextReviewAt = nextReviewTimeForLevel(now, updated.reviewLevel);
  wrongBook[index] = updated;
}

// ---------- M5：作用域 / 到期 / 手动掌握（等价 Android wrongBookEntriesForCurrentScope 等） ----------

/** 作用域过滤。GROUP 空名或未分组、BANK 空 id 时回退全部（对齐 Android）；CURRENT_BANK 无当前库返回空。 */
function filterWrongEntriesByScope(
  entries                      ,
  banks            ,
  activeBankId               ,
  mode        ,
  groupName        ,
  bankId        
)                       {
  if (mode === WRONG_BOOK_SCOPE_CURRENT_BANK) {
    if (activeBankId === null) {
      return [];
    }
    return entries.filter((entry)          => entry.bankId === activeBankId);
  }
  if (mode === WRONG_BOOK_SCOPE_GROUP) {
    const group = groupName.trim();
    if (group.length === 0) { return []; }
    const ids = new Set        ();
    for (const bank of banks) {
      if (normalizeBankGroupName(bank.groupName) === group) {
        ids.add(bank.id);
      }
    }
    return entries.filter((entry)          => ids.has(entry.bankId));
  }
  if (mode === WRONG_BOOK_SCOPE_BANK) {
    if (bankId.length === 0) {
      return [];
    }
    return entries.filter((entry)          => entry.bankId === bankId);
  }
  return mode === WRONG_BOOK_SCOPE_ALL_BANKS ? entries.slice() : [];
}

function wrongBookScopeLabel(
  banks            ,
  activeBankName               ,
  mode        ,
  groupName        ,
  bankId        
)         {
  if (mode === WRONG_BOOK_SCOPE_CURRENT_BANK) {
    return '当前题库';
  }
  if (mode === WRONG_BOOK_SCOPE_GROUP) {
    return groupName.trim().length > 0 ? groupName.trim() : '分组';
  }
  if (mode === WRONG_BOOK_SCOPE_BANK) {
    const found = banks.find((bank)          => bank.id === bankId);
    return found !== undefined ? found.name : '题库';
  }
  return '全部题库';
}

/** 到期判定：nextReviewAt 为空时，已掌握不到期，其余按当日零点计（必然已到期）。 */
function isWrongEntryDueForSmartReview(entry                    , now        )          {
  if (entry.nextReviewAt === null) {
    return entry.status !== WrongStatus.MASTERED;
  }
  return entry.nextReviewAt <= now;
}

/** 今日复习排序：未掌握在前 → nextReviewAt 升序 → wrongCount 降序 → lastWrongAt 降序。 */
function sortTodaySmartReviewEntries(entries                      )                       {
  const sorted = entries.slice();
  sorted.sort((a                    , b                    )         => {
    const rankA = a.status === WrongStatus.MASTERED ? 1 : 0;
    const rankB = b.status === WrongStatus.MASTERED ? 1 : 0;
    if (rankA !== rankB) {
      return rankA - rankB;
    }
    const dueA = a.nextReviewAt !== null ? a.nextReviewAt : 0;
    const dueB = b.nextReviewAt !== null ? b.nextReviewAt : 0;
    if (dueA !== dueB) {
      return dueA - dueB;
    }
    if (a.wrongCount !== b.wrongCount) {
      return b.wrongCount - a.wrongCount;
    }
    return b.lastWrongAt - a.lastWrongAt;
  });
  return sorted;
}

function filterWrongEntries(entries                      , statusFilter        ,
  questionType        )                       {
  return entries.filter((entry)          => {
    if (questionType !== '' && entry.question.type !== questionType) {
      return false;
    }
    const mastered = entry.status === WrongStatus.MASTERED;
    if (statusFilter === WRONG_FILTER_NOT_MASTERED) {
      return !mastered;
    }
    return statusFilter !== WRONG_FILTER_MASTERED || mastered;
  });
}

/** 列表排序。随机模式的列表仍按最近错排序，开始练习时才洗牌。 */
function sortWrongEntries(entries                      , sort        )                       {
  const sorted = entries.slice();
  if (sort === WRONG_SORT_COUNT) {
    sorted.sort((a                    , b                    )         =>
      a.wrongCount !== b.wrongCount ? b.wrongCount - a.wrongCount : b.lastWrongAt - a.lastWrongAt);
  } else if (sort === WRONG_SORT_MASTERY) {
    sorted.sort((a                    , b                    )         => {
      const rankA = a.status === WrongStatus.MASTERED ? 1 : 0;
      const rankB = b.status === WrongStatus.MASTERED ? 1 : 0;
      if (rankA !== rankB) {
        return rankA - rankB;
      }
      return b.wrongCount - a.wrongCount;
    });
  } else {
    sorted.sort((a                    , b                    )         => b.lastWrongAt - a.lastWrongAt);
  }
  return sorted;
}

/** 手动掌握/取消掌握。等价 Android markWrongQuestionMastered；返回是否发生变更。 */
function applyManualMastered(
  wrongBook                      ,
  bankId        ,
  questionId        ,
  mastered         ,
  now        
)          {
  const index = wrongBook.findIndex((entry)          => entry.bankId === bankId && entry.question.id === questionId);
  if (index < 0) {
    return false;
  }
  const current = wrongBook[index];
  const updated = new WrongQuestionEntry(current.bankId, current.bankName, current.question,
    current.lastAnswer.slice(), current.source, current.timestamp);
  updated.wrongCount = current.wrongCount;
  updated.rightCount = current.rightCount;
  updated.reviewRightCount = current.reviewRightCount;
  updated.lastWrongAt = current.lastWrongAt;
  updated.lastWrongJudgeRepaired = current.lastWrongJudgeRepaired;
  if (mastered) {
    const level = Math.max(2, current.reviewLevel);
    updated.streakCorrectCount = Math.max(2, current.streakCorrectCount);
    updated.lastCorrectAt = now;
    updated.status = WrongStatus.MASTERED;
    updated.reviewLevel = level;
    updated.nextReviewAt = nextReviewTimeForLevel(now, level);
  } else {
    updated.streakCorrectCount = 0;
    updated.lastCorrectAt = current.lastCorrectAt;
    updated.status = WrongStatus.NOT_MASTERED;
    updated.reviewLevel = 0;
    updated.nextReviewAt = startOfDay(now);
  }
  updated.lastReviewedAt = now;
  wrongBook[index] = updated;
  return true;
}

exports.isWrongEntryMastered = isWrongEntryMastered;
exports.questionKeyOf = questionKeyOf;
exports.applyWrongAnswer = applyWrongAnswer;
exports.applyWrongRight = applyWrongRight;
exports.filterWrongEntriesByScope = filterWrongEntriesByScope;
exports.wrongBookScopeLabel = wrongBookScopeLabel;
exports.isWrongEntryDueForSmartReview = isWrongEntryDueForSmartReview;
exports.sortTodaySmartReviewEntries = sortTodaySmartReviewEntries;
exports.filterWrongEntries = filterWrongEntries;
exports.sortWrongEntries = sortWrongEntries;
exports.applyManualMastered = applyManualMastered;
exports.WRONG_BOOK_SCOPE_CURRENT_BANK = WRONG_BOOK_SCOPE_CURRENT_BANK;
exports.WRONG_BOOK_SCOPE_ALL_BANKS = WRONG_BOOK_SCOPE_ALL_BANKS;
exports.WRONG_BOOK_SCOPE_GROUP = WRONG_BOOK_SCOPE_GROUP;
exports.WRONG_BOOK_SCOPE_BANK = WRONG_BOOK_SCOPE_BANK;
exports.WRONG_SORT_RECENT = WRONG_SORT_RECENT;
exports.WRONG_SORT_COUNT = WRONG_SORT_COUNT;
exports.WRONG_SORT_MASTERY = WRONG_SORT_MASTERY;
exports.WRONG_SORT_RANDOM = WRONG_SORT_RANDOM;
exports.WRONG_FILTER_NOT_MASTERED = WRONG_FILTER_NOT_MASTERED;
exports.WRONG_FILTER_MASTERED = WRONG_FILTER_MASTERED;
exports.WRONG_FILTER_ALL = WRONG_FILTER_ALL;
  };
  const MisakaCore = { load, moduleIds: Object.keys(__factories) };
  globalObj.MisakaCore = MisakaCore;
  if (typeof module !== "undefined" && module.exports) module.exports = MisakaCore;
})(typeof globalThis !== "undefined" ? globalThis : window);
