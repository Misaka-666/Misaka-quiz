/**
 * UI-only LaTeX 文本展示格式化器（纯逻辑，ArkTS 兼容 TS 子集）。
 *
 * 保持存储的题库原文与 AI 缓存不变，仅在渲染时将常见 LaTeX 公式转换为
 * 可读 Unicode 数学排版，同时保护行内代码、货币金额与 snake_case 标识符。
 */

export interface InlineMathMatch {
  start: number;
  end: number;
  content: string;
  display: boolean;
}

interface BraceReadResult {
  content: string;
  nextIndex: number;
}

const ESC_LBRACE = '\uE001';
const ESC_RBRACE = '\uE002';
const ESC_DOLLAR = '\uE003';
const ESC_BACKSLASH = '\uE004';

const SYMBOL_COMMANDS: Map<string, string> = new Map<string, string>([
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

const FUNCTION_COMMANDS: Set<string> = new Set<string>([
  'sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'arcsin', 'arccos', 'arctan',
  'sinh', 'cosh', 'tanh', 'log', 'ln', 'lg', 'exp', 'lim', 'limsup', 'liminf',
  'sup', 'inf', 'max', 'min', 'arg', 'det', 'dim', 'gcd', 'lcm', 'deg', 'mod',
  'bmod', 'pmod', 'Pr', 'Var', 'Cov', 'E', 'P'
]);

const NOISE_COMMANDS: Set<string> = new Set<string>([
  'left', 'right', 'big', 'Big', 'bigg', 'Bigg',
  'bigl', 'bigr', 'Bigl', 'Bigr', 'biggl', 'biggr', 'Biggl', 'Biggr',
  'bigm', 'Bigm', 'limits', 'nolimits', 'displaystyle', 'textstyle',
  'scriptstyle', 'scriptscriptstyle', 'rm', 'bf', 'it', 'sf', 'tt', 'sl',
  'tiny', 'scriptsize', 'footnotesize', 'small', 'normalsize', 'large', 'Large', 'LARGE', 'huge', 'Huge',
  'relax', 'hspace', 'vspace', 'phantom', 'vphantom', 'hphantom'
]);

const UNWRAP_TEXT_COMMANDS: Set<string> = new Set<string>([
  'text', 'textbf', 'textit', 'textrm', 'textsf', 'texttt', 'textup', 'textnormal',
  'mathrm', 'mathbf', 'mathit', 'mathsf', 'mathtt', 'mathcal', 'mathscr', 'mathfrak',
  'operatorname', 'mbox', 'boldsymbol', 'bm', 'boxed', 'underline', 'substack'
]);

const BLACKBOARD_BOLD_MAP: Map<string, string> = new Map<string, string>([
  ['R', 'ℝ'], ['N', 'ℕ'], ['Z', 'ℤ'], ['Q', 'ℚ'], ['C', 'ℂ'], ['E', '𝔼'], ['P', 'ℙ']
]);

const ACCENT_COMBINE_MAP: Map<string, string> = new Map<string, string>([
  ['bar', '\u0304'], ['overline', '\u0304'], ['widebar', '\u0304'],
  ['hat', '\u0302'], ['widehat', '\u0302'],
  ['tilde', '\u0303'], ['widetilde', '\u0303'],
  ['vec', '\u20D7'], ['overrightarrow', '\u20D7'],
  ['dot', '\u0307'], ['ddot', '\u0308']
]);

const SUPERSCRIPT_MAP: Map<string, string> = new Map<string, string>([
  ['0', '⁰'], ['1', '¹'], ['2', '²'], ['3', '³'], ['4', '⁴'],
  ['5', '⁵'], ['6', '⁶'], ['7', '⁷'], ['8', '⁸'], ['9', '⁹'],
  ['+', '⁺'], ['-', '⁻'], ['=', '⁼'], ['(', '⁽'], [')', '⁾'],
  ['n', 'ⁿ'], ['i', 'ⁱ']
]);

const SUBSCRIPT_MAP: Map<string, string> = new Map<string, string>([
  ['0', '₀'], ['1', '₁'], ['2', '₂'], ['3', '₃'], ['4', '₄'],
  ['5', '₅'], ['6', '₆'], ['7', '₇'], ['8', '₈'], ['9', '₉'],
  ['+', '₊'], ['-', '₋'], ['=', '₌'], ['(', '₍'], [')', '₎'],
  ['a', 'ₐ'], ['e', 'ₑ'], ['h', 'ₕ'], ['i', 'ᵢ'], ['j', 'ⱼ'],
  ['k', 'ₖ'], ['l', 'ₗ'], ['m', 'ₘ'], ['n', 'ₙ'], ['o', 'ₒ'],
  ['p', 'ₚ'], ['r', 'ᵣ'], ['s', 'ₛ'], ['t', 'ₜ'], ['u', 'ᵤ'],
  ['v', 'ᵥ'], ['x', 'ₓ']
]);

function isEscaped(text: string, index: number): boolean {
  let slashes = 0;
  for (let i = index - 1; i >= 0 && text[i] === '\\'; i--) {
    slashes++;
  }
  return slashes % 2 === 1;
}

function isDigitChar(ch: string): boolean {
  return ch >= '0' && ch <= '9';
}

function isWordOrDigit(ch: string): boolean {
  return (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || (ch >= '0' && ch <= '9') || ch === '_';
}

function containsCjk(text: string): boolean {
  return /[\u4e00-\u9fff]/.test(text);
}

function looksLikeCurrencyPair(content: string, afterClose: string): boolean {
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
export function matchInlineMathAt(text: string, start: number): InlineMathMatch | null {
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

function findClosingDelim(text: string, from: number, closeToken: string, allowNewline: boolean): number {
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

function skipWhitespace(text: string, startIndex: number): number {
  let index = startIndex;
  while (index < text.length && /\s/.test(text[index])) {
    index++;
  }
  return index;
}

function skipOptionalBracket(text: string, startIndex: number): number {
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

function readOptionalBracket(text: string, startIndex: number): BraceReadResult | null {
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

function readBraceContent(text: string, startIndex: number): BraceReadResult | null {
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

function readLatexArg(text: string, startIndex: number): BraceReadResult | null {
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

function splitTopLevelRows(content: string): string[] {
  const rows: string[] = [];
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

function splitTopLevelAmpersand(row: string): string[] {
  const parts: string[] = [];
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

function cleanCasesCell(text: string): string {
  return text.trim().replace(/[,，;；]+$/, '').trim();
}

function formatCasesEnvironment(content: string): string {
  const rows = splitTopLevelRows(content).map((r: string): string => r.trim()).filter((r: string): boolean => r.length > 0);
  if (rows.length === 0) {
    return '';
  }
  const formattedRows: string[] = [];
  for (const row of rows) {
    const columns = splitTopLevelAmpersand(row)
      .map((c: string): string => cleanCasesCell(formatLatexMathExpr(c.trim())))
      .filter((c: string): boolean => c.length > 0);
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

function formatAlignedEnvironment(content: string): string {
  const rows = splitTopLevelRows(content).map((r: string): string => r.trim()).filter((r: string): boolean => r.length > 0);
  if (rows.length === 0) {
    return '';
  }
  const out: string[] = [];
  for (const row of rows) {
    const cols = splitTopLevelAmpersand(row)
      .map((c: string): string => formatLatexMathExpr(c.trim()))
      .filter((c: string): boolean => c.length > 0);
    if (cols.length > 0) {
      out.push(cols.join(' '));
    }
  }
  return out.join('\n');
}

function formatMatrixEnvironment(env: string, content: string): string {
  const rows = splitTopLevelRows(content).map((r: string): string => r.trim()).filter((r: string): boolean => r.length > 0);
  const formattedRows: string[] = [];
  for (const row of rows) {
    const cols = splitTopLevelAmpersand(row).map((c: string): string => formatLatexMathExpr(c.trim()));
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

function convertLatexEnvironments(text: string): string {
  return text.replace(/\\begin\{([A-Za-z*]+)\}([\s\S]*?)\\end\{\1\}/g, (_full: string, env: string, body: string): string => {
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

function isWrappedAtom(part: string): boolean {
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

function wrapFractionPart(part: string): string {
  const trimmed = part.trim();
  const simple = /^[A-Za-z0-9.πθαβγδλμσωΓΔΘΛΞΠΣΥΦΨΩ∞εζηικξρστυφχψ²³⁰¹⁴⁵⁶⁷⁸⁹₀-₉ₐₑₕᵢⱼₖₗₘₙₒₚᵣₛₜᵤᵥₓ]+$/;
  return simple.test(trimmed) || isWrappedAtom(trimmed) ? trimmed : `(${trimmed})`;
}

function formatFraction(numerator: string, denominator: string): string {
  return `${wrapFractionPart(numerator)}/${wrapFractionPart(denominator)}`;
}

function isSingleVisualBase(text: string): boolean {
  const chars = Array.from(text);
  return chars.length === 1 && !/\s/.test(chars[0]);
}

function convertStructuredCommands(text: string): string {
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

function replaceCommands(text: string): string {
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

  working = working.replace(/\\([A-Za-z]+|[^A-Za-z\s])/g, (full: string, token: string): string => {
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

function convertScriptContent(content: string, superscript: boolean): string {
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

function convertScripts(text: string): string {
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

function cleanupFormulaBracesAndSpaces(text: string): string {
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
export function formatLatexMathExpr(expr: string): string {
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
export function formatBareLatexDisplay(text: string): string {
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

function convertSafeBareScripts(text: string): string {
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

function formatPlainSegmentRespectingCode(text: string): string {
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

function mightContainLatex(text: string): boolean {
  return text.includes('$') || text.includes('\\') || text.includes('^') || text.includes('_');
}

/**
 * 纯文本 UI 显示格式化入口（用于题干、选项、逐项解析、答案、题库 AI 分析等非 Markdown 区域）。
 * 会保护 `...` 代码片段与货币金额。
 */
export function formatLatexDisplay(text: string): string {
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
    .map((line: string): string => line.replace(/[ \t]{2,}/g, ' '))
    .join('\n');
}
