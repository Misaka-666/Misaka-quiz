(function(globalObj) {
  "use strict";

  const Core = globalObj.MisakaCore || (typeof require === 'function' ? require('./harmony-core.js') : null);
  const StateAdapter = globalObj.MisakaStateAdapter || (typeof require === 'function' ? require('./web-state-adapter.js') : null);
  const Storage = globalObj.MisakaWebStorage || (typeof require === 'function' ? require('./web-storage.js') : null);

  if (!Core) {
    throw new Error('[MisakaWebImporter] MisakaCore is required before web-importer-p2.js');
  }

  const Models = Core.load('domain/Models');
  const QuizImportParser = Core.load('importer/parser/QuizImportParser');
  const QuestionParser = Core.load('importer/parser/QuestionParser');
  const QuestionTextNormalizer = Core.load('importer/parser/QuestionTextNormalizer');
  const SharedStemFallback = Core.load('importer/parser/SharedStemQuestionFallbackParser');
  const CompactRepair = Core.load('importer/parser/CompactQuestionRepair');
  const ExcelQuestionTableParser = Core.load('importer/parser/ExcelQuestionTableParser');
  const DualFileMerger = Core.load('importer/parser/DualFileMerger');
  const AnswerParser = Core.load('importer/parser/AnswerParser');
  const AnswerSectionParser = Core.load('importer/parser/AnswerSectionParser');
  const XmlDecoders = Core.load('importer/parser/XmlDecoders');
  const ImportValidator = Core.load('importer/validate/ImportValidator');
  const ImportStrategyScorer = Core.load('importer/score/ImportStrategyScorer');
  const ImportModels = Core.load('importer/model/ImportModels');
  const QuestionImageMarker = Core.load('importer/assets/QuestionImageMarker');

  const textDecoder = new TextDecoder('utf-8');

  const STANDARD_10_SAMPLE_TEXT = [
    '一、单选题',
    '',
    '1. 一个三角形有几条边？',
    'A. 2 条',
    'B. 3 条',
    'C. 4 条',
    'D. 5 条',
    '答案：B',
    'A项解析：两条线段无法围成一个三角形。',
    'B项解析：三角形由三条边围成。',
    'C项解析：四条边围成的是四边形。',
    'D项解析：五条边围成的是五边形。',
    '总解析：三角形的边数由它的定义确定。',
    '',
    '二、多选题',
    '',
    '2. 正方形有哪些特征？',
    'A. 四条边长度相等',
    'B. 只有两条边长度相等',
    'C. 有四个直角',
    'D. 没有平行的边',
    '答案：AC',
    'A项解析：正方形的四条边都相等。',
    'B项解析：正方形的等长边有四条。',
    'C项解析：正方形的每个内角都是 90°。',
    'D项解析：正方形的两组对边分别平行。',
    '总解析：判断正方形要同时看边长和角度。它的四条边等长，四个角都是直角。',
    '',
    '三、判断题',
    '',
    '3. 平面三角形的三个内角和为 180°。',
    '答案：正确',
    '总解析：在平面几何中，三角形的三个内角合起来是 180°。',
    '',
    '四、填空题',
    '',
    '4. 1 米等于____厘米。',
    '答案：100',
    '总解析：米和厘米是长度单位。1 米等于 100 厘米。',
    '',
    '5. 长 8 厘米、宽 3 厘米的长方形，周长是____厘米，面积是____平方厘米。',
    '答案：22；24',
    '总解析：周长是 (8 + 3) × 2，面积是 8 × 3。',
    '',
    '五、简答题',
    '',
    '6. 怎样用直尺测量一条线段的长度？',
    '参考答案：把直尺的零刻度对准线段的一个端点，读出另一个端点对应的刻度。',
    '总解析：两端都要对准刻度。起点对准零刻度时，另一端的读数就是线段长度。',
    '',
    'A3 型题（第 7–8 题，共 2 题）',
    '共用题干（7–8 题）：纸盒里有 3 张红色卡片、2 张蓝色卡片和 1 张黄色卡片。',
    '',
    '7. 纸盒里一共有几张卡片？',
    'A. 3 张',
    'B. 4 张',
    'C. 5 张',
    'D. 6 张',
    'E. 7 张',
    '答案：D',
    'A项解析：3 张只数了红色卡片。',
    'B项解析：4 张只数了红色和黄色卡片。',
    'C项解析：5 张只数了红色和蓝色卡片。',
    'D项解析：6 张包含了三种颜色的全部卡片。',
    'E项解析：7 张比实际总数多算了 1 张。',
    '总解析：把三种颜色的数量相加，3 + 2 + 1 = 6。',
    '',
    '8. 哪种颜色的卡片数量最多？',
    'A. 红色',
    'B. 蓝色',
    'C. 黄色',
    'D. 红色和蓝色并列最多',
    'E. 三种颜色的数量相等',
    '答案：A',
    'A项解析：红色有 3 张，比蓝色和黄色都多。',
    'B项解析：蓝色有 2 张，比红色少。',
    'C项解析：黄色有 1 张，是数量最少的一种。',
    'D项解析：红色比蓝色多 1 张，两者数量不同。',
    'E项解析：三种颜色的数量分别是 3、2、1 张，各不相同。',
    '总解析：比较每种颜色的数量，3 大于 2 和 1，所以红色最多。',
    '',
    'B1 型题（第 9–10 题，共 2 题）',
    '问题（9–10 题）',
    'A. 千米',
    'B. 米',
    'C. 厘米',
    'D. 平方厘米',
    'E. 立方厘米',
    '',
    '9. 棱长为 1 厘米的正方体，体积为 1（ ）。',
    '答案：E',
    'A项解析：千米是长度单位，不能表示体积。',
    'B项解析：米表示长度，体积需要用立方单位。',
    'C项解析：厘米是棱长的单位，用三个棱长相乘才得到体积。',
    'D项解析：平方厘米表示一个面的面积。',
    'E项解析：棱长用厘米表示，三个棱长相乘得到立方厘米。',
    '总解析：正方体的体积等于棱长的三次方。这道题的体积是 1 立方厘米。',
    '',
    '10. 教室黑板的宽度约为 3（ ）。',
    '答案：B',
    'A项解析：3 千米等于 3000 米，远超过普通教室黑板的宽度。',
    'B项解析：3 米符合普通教室黑板的宽度。',
    'C项解析：3 厘米只有一小段，比黑板的实际宽度小得多。',
    'D项解析：平方厘米是面积单位。题目问的是一条边的长度。',
    'E项解析：立方厘米是体积单位，不能用来量黑板的宽度。',
    '总解析：宽度要用长度单位。教室黑板通常有几米宽。'
  ].join('\n');

  function getStandard10SampleText() {
    return STANDARD_10_SAMPLE_TEXT;
  }

  function lookupImageEntry(imageMap, id) {
    if (!imageMap || !id) return null;
    if (imageMap instanceof Map) {
      return imageMap.get(id) || imageMap.get(QuestionImageMarker.canonicalMarker(id)) || null;
    }
    if (typeof imageMap === 'object') {
      return imageMap[id] || imageMap[QuestionImageMarker.canonicalMarker(id)] || null;
    }
    return null;
  }

  function toWebImageItem(entry, markerId, order) {
    if (!entry) return null;
    if (typeof entry === 'string') {
      if (!/^data:image\//i.test(entry)) return null;
      return {
        id: markerId || `img_${order}`,
        localPath: entry,
        dataUrl: entry,
        sha256: '',
        sourceName: `DOCX图片${order}`,
        order,
        width: null,
        height: null,
        sizeBytes: Math.ceil((entry.split(',')[1] || '').length * 3 / 4)
      };
    }
    if (typeof entry === 'object') {
      const src = String(entry.dataUrl || entry.dataUri || entry.localPath || '').trim();
      if (!src) return null;
      return {
        id: String(entry.id || markerId || `img_${order}`),
        localPath: src,
        dataUrl: /^data:image\//i.test(src) ? src : String(entry.dataUrl || ''),
        sha256: String(entry.sha256 || ''),
        sourceName: String(entry.sourceName || entry.name || `DOCX图片${order}`),
        order: Number(entry.order || order) || order,
        width: entry.width ?? null,
        height: entry.height ?? null,
        sizeBytes: Number(entry.sizeBytes || 0) || 0
      };
    }
    return null;
  }

  function bindImageMarkersForQuestion(webQ, imageMap) {
    if (!imageMap) return webQ;
    const fields = [webQ.question, webQ.analysis].concat(
      (webQ.options || []).flatMap(o => [o.text, o.analysis])
    );
    const seenIds = new Set();
    const collectedIds = [];
    for (const field of fields) {
      for (const id of QuestionImageMarker.markerIdsIn(String(field || ''))) {
        if (!seenIds.has(id)) {
          seenIds.add(id);
          collectedIds.push(id);
        }
      }
    }
    if (collectedIds.length === 0) return webQ;

    const boundImages = Array.isArray(webQ.images) ? webQ.images.slice() : [];
    const boundSrcSet = new Set(boundImages.map(img => img.dataUrl || img.localPath).filter(Boolean));
    const textReplacements = new Map();

    collectedIds.forEach((id, idx) => {
      const entry = lookupImageEntry(imageMap, id);
      if (!entry) return;
      const item = toWebImageItem(entry, id, boundImages.length + idx + 1);
      if (item) {
        const src = item.dataUrl || item.localPath;
        if (src && !boundSrcSet.has(src)) {
          boundSrcSet.add(src);
          boundImages.push(item);
        }
        textReplacements.set(id, '');
      } else if (typeof entry === 'string') {
        textReplacements.set(id, entry);
      }
    });

    if (textReplacements.size === 0) return webQ;

    const replaceInText = (text) => {
      const s = String(text || '');
      if (!QuestionImageMarker.containsMarker(s)) return s;
      let out = '';
      let cursor = 0;
      for (const range of QuestionImageMarker.markerRangesIn(s)) {
        out += s.slice(cursor, range[0]);
        const token = s.slice(range[0], range[1]);
        const id = QuestionImageMarker.markerId(token);
        out += (id && textReplacements.has(id)) ? textReplacements.get(id) : token;
        cursor = range[1];
      }
      out += s.slice(cursor);
      return out.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    };

    return {
      ...webQ,
      question: replaceInText(webQ.question),
      analysis: replaceInText(webQ.analysis),
      options: (webQ.options || []).map(o => ({
        ...o,
        text: replaceInText(o.text),
        analysis: replaceInText(o.analysis)
      })),
      images: boundImages
    };
  }

  function harmonyQuestionToWeb(hq, index = 0, imageMap = null) {
    let base;
    if (StateAdapter && typeof StateAdapter.harmonyQuestionToWeb === 'function') {
      base = StateAdapter.harmonyQuestionToWeb(hq, index);
    } else {
      const rawType = String((hq && hq.type) || 'SINGLE').toUpperCase();
      const webType = rawType === 'MULTI' ? 'multiple' : rawType.toLowerCase();
      const rawNum = hq && hq.number !== undefined && hq.number !== null ? String(hq.number).trim() : '';
      base = {
        id: (hq && hq.id) || `hq_${index + 1}`,
        type: webType,
        number: rawNum || String(index + 1),
        volume: '',
        group: (hq && hq.category) || '',
        question: String((hq && hq.question) || ''),
        options: Array.isArray(hq && hq.options)
          ? hq.options.map(o => ({
              key: String(o.key || ''),
              text: String(o.text || ''),
              analysis: String(o.analysis || '').trim()
            }))
          : [],
        answer: Array.isArray(hq && hq.answer) ? hq.answer.slice() : [],
        analysis: String((hq && hq.analysis) || ''),
        category: String((hq && hq.category) || ''),
        images: Array.isArray(hq && hq.images) ? hq.images.map(img => ({ ...img })) : [],
        score: hq && hq.score != null ? hq.score : undefined,
        warnings: Array.isArray(hq && hq.warnings) ? hq.warnings.slice() : []
      };
      if (Array.isArray(hq && hq.blankAnswers) && hq.blankAnswers.length > 0) {
        base.blankAnswers = hq.blankAnswers.map(g => g.slice());
      }
    }

    // 显式保留原字符串题号（确保跨卷同号如分卷一 85 / 分卷二 85 不被顺序号覆盖）
    const origNum = hq && hq.number !== undefined && hq.number !== null ? String(hq.number).trim() : '';
    base.number = origNum || String(index + 1);
    // 确保每个题目的 options 是独立深拷贝，防止 B1 共用选项引用串扰
    base.options = Array.isArray(base.options)
      ? base.options.map(o => ({
          key: String(o.key || '').trim().toUpperCase(),
          text: String(o.text || ''),
          analysis: String(o.analysis || '').trim()
        }))
      : [];
    base.answer = Array.isArray(base.answer) ? base.answer.slice() : [];
    if (Array.isArray(hq && hq.blankAnswers) && hq.blankAnswers.length > 0) {
      base.blankAnswers = hq.blankAnswers.map(g => Array.isArray(g) ? g.slice() : []);
    } else {
      delete base.blankAnswers;
    }
    base._harmonyParsed = true;
    return imageMap ? bindImageMarkersForQuestion(base, imageMap) : base;
  }

  function convertImportResult(result, imageMap = null) {
    const rawQuestions = Array.isArray(result && result.questions) ? result.questions : [];
    const webQuestions = rawQuestions.map((hq, idx) => harmonyQuestionToWeb(hq, idx, imageMap));
    const warnings = Array.isArray(result && result.warnings)
      ? result.warnings.map(w => ({
          level: String(w.level || ImportModels.WarningLevel.WARNING),
          questionNumber: w.questionNumber == null ? null : String(w.questionNumber),
          message: String(w.message || '')
        }))
      : [];
    const diag = result && result.diagnostics ? result.diagnostics : new ImportModels.ImportDiagnostics();
    return {
      questions: webQuestions,
      warnings,
      report: String((result && result.strategyName) || 'Harmony 解析器'),
      bankName: String((result && result.bankName) || ''),
      diagnostics: {
        normalizedLength: Number(diag.normalizedLength || 0),
        blockCount: Number(diag.blockCount || webQuestions.length),
        answeredCount: Number(diag.answeredCount || webQuestions.filter(q => q.answer && q.answer.length > 0).length),
        candidateCount: Number(diag.candidateCount || 1),
        notes: Array.isArray(diag.notes) ? diag.notes.slice() : []
      }
    };
  }

  function parseSingleText(text, strategy = 'auto', imageMap = null) {
    const raw = String(text || '');
    const primary = QuizImportParser.parseStandardText(raw);
    if (strategy === 'compact') {
      const normalized = QuestionTextNormalizer.normalizeText(raw);
      const compactQuestions = QuestionParser.parseCompact(normalized);
      if (compactQuestions.length > 0) {
        const compactWarnings = ImportValidator.validate(compactQuestions);
        const primaryScore = ImportStrategyScorer.score(primary.questions, primary.warnings);
        const compactScore = ImportStrategyScorer.score(compactQuestions, compactWarnings);
        if (primary.questions.length === 0 || compactScore > primaryScore) {
          const diag = new ImportModels.ImportDiagnostics();
          diag.normalizedLength = normalized.length;
          diag.blockCount = compactQuestions.length;
          diag.answeredCount = compactQuestions.filter(q => q.answer.length > 0).length;
          diag.candidateCount = 2;
          diag.notes = ['紧凑格式强制候选优于标准候选'];
          return convertImportResult(
            new ImportModels.ImportResult(compactQuestions, '紧凑格式强制解析（Harmony）', compactWarnings, diag),
            imageMap
          );
        }
      }
    }
    return convertImportResult(primary, imageMap);
  }

  function collectDualAnswers(normalizedAnswer) {
    const plainAnswers = AnswerParser.parseAnswers(normalizedAnswer);
    const sectionAnswers = AnswerSectionParser.parseAnswerSection(normalizedAnswer);
    const fullParsedAnswers = QuestionParser.parseStandardFirst(normalizedAnswer)
      .filter(q => q.answer.length > 0)
      .map((question, index) => {
        const entry = new AnswerParser.ParsedAnswerEntry(question.number, question.answer, question.type, '', index);
        entry.analysis = question.analysis;
        return entry;
      });
    const mixedSeen = new Set();
    const mixed = [];
    for (const entry of plainAnswers.concat(sectionAnswers).concat(fullParsedAnswers)) {
      const key = `${entry.type}|${entry.number}|${entry.sequence}`;
      if (!mixedSeen.has(key)) {
        mixedSeen.add(key);
        mixed.push(entry);
      }
    }
    const candidates = [plainAnswers, sectionAnswers, fullParsedAnswers, mixed];
    let best = plainAnswers;
    for (const c of candidates) {
      if (c.length > best.length) best = c;
    }
    return best;
  }

  function prepareQuestionTextForDual(questionText) {
    const normalized = QuestionTextNormalizer.normalizeText(String(questionText || ''));
    // 确保双文件模式下也先展开 A3/B1 题组再与答案合并
    const grouped = SharedStemFallback.rewriteTypedChoiceGroups(normalized);
    return grouped !== null ? grouped : normalized;
  }

  function parseDualText(questionText, answerText, matchMode = 'auto', strategy = 'auto', imageMap = null) {
    const preparedQ = prepareQuestionTextForDual(questionText);
    const rawA = String(answerText || '');

    if (!matchMode || matchMode === 'auto') {
      const result = QuizImportParser.parseDualText(preparedQ, rawA);
      return convertImportResult(result, imageMap);
    }

    const rewrittenStem = SharedStemFallback.rewrite(preparedQ);
    let parsedQuestions = QuestionParser.parseStandardFirst(rewrittenStem !== null ? rewrittenStem : preparedQ);
    if (parsedQuestions.length === 0) {
      parsedQuestions = ExcelQuestionTableParser.parseExcelTable(preparedQ);
    }
    const normalizedA = QuestionTextNormalizer.normalizeText(rawA);
    const answers = collectDualAnswers(normalizedA);

    let merged;
    if (matchMode === 'group') {
      const byType = DualFileMerger.mergeByTypeAndNumber(parsedQuestions, answers);
      const byChapter = DualFileMerger.mergeByChapterAndNumber(parsedQuestions, answers);
      const typeScore = ImportStrategyScorer.score(byType.questions, ImportValidator.validate(byType.questions).concat(byType.warnings));
      const chapScore = ImportStrategyScorer.score(byChapter.questions, ImportValidator.validate(byChapter.questions).concat(byChapter.warnings));
      merged = chapScore > typeScore ? byChapter : byType;
    } else if (matchMode === 'number' || matchMode === 'number-strict') {
      merged = DualFileMerger.mergeByNumber(parsedQuestions, answers);
    } else if (matchMode === 'order') {
      merged = DualFileMerger.mergeBySequence(parsedQuestions, answers);
    } else {
      const result = QuizImportParser.parseDualText(preparedQ, rawA);
      return convertImportResult(result, imageMap);
    }

    const warnings = ImportValidator.validate(merged.questions).concat(merged.warnings);
    const diag = new ImportModels.ImportDiagnostics();
    diag.normalizedLength = preparedQ.length + normalizedA.length;
    diag.blockCount = parsedQuestions.length;
    diag.answeredCount = merged.questions.filter(q => q.answer.length > 0).length;
    diag.candidateCount = 1;
    diag.notes = [`双文件手动匹配模式：${merged.name}`];
    return convertImportResult(
      new ImportModels.ImportResult(merged.questions, merged.name, warnings, diag),
      imageMap
    );
  }

  function sanitizeTsvCell(cell) {
    return String(cell == null ? '' : cell)
      .replace(/\r\n?/g, '\n')
      .replace(/\n/g, '\\n')
      .replace(/\t/g, ' ')
      .trim();
  }

  function parseTableSheets(sheets, fileName = '', imageMap = null) {
    const allWebQuestions = [];
    const allWarnings = [];
    const sheetSummary = [];

    for (const sheet of (sheets || [])) {
      const sheetName = String((sheet && sheet.sheetName) || 'Sheet');
      const rows = Array.isArray(sheet && sheet.rows) ? sheet.rows : [];
      const nonEmptyRows = rows.filter(r => Array.isArray(r) && r.some(c => String(c || '').trim().length > 0));
      sheetSummary.push({ sheetName, rows: nonEmptyRows.length });
      if (nonEmptyRows.length === 0) continue;

      const tsv = nonEmptyRows
        .map(row => row.map(sanitizeTsvCell).join('\t'))
        .join('\n');

      let hQuestions = ExcelQuestionTableParser.parseExcelTable(tsv);
      let sheetWarnings = [];
      if (hQuestions.length > 0) {
        for (const hq of hQuestions) {
          if (!hq.category || !String(hq.category).trim()) {
            hq.category = sheetName;
          }
        }
        sheetWarnings = ImportValidator.validate(hQuestions);
      } else {
        const fallbackText = nonEmptyRows
          .map(row => row.map(c => String(c || '').trim()).filter(Boolean).join('\n'))
          .filter(Boolean)
          .join('\n');
        const fallbackResult = QuizImportParser.parseStandardText(fallbackText);
        hQuestions = fallbackResult.questions;
        for (const hq of hQuestions) {
          if (!hq.category || !String(hq.category).trim()) {
            hq.category = sheetName;
          }
        }
        sheetWarnings = fallbackResult.warnings;
      }

      if (hQuestions.length === 0) {
        allWarnings.push({ level: 'WARNING', questionNumber: null, message: `${sheetName}：未识别到有效题目` });
        continue;
      }

      hQuestions.forEach(hq => {
        allWebQuestions.push(harmonyQuestionToWeb(hq, allWebQuestions.length, imageMap));
      });
      sheetWarnings.forEach(w => {
        allWarnings.push({
          level: String(w.level || 'WARNING'),
          questionNumber: w.questionNumber == null ? null : String(w.questionNumber),
          message: String(w.message || '')
        });
      });
    }

    return {
      questions: allWebQuestions,
      warnings: allWarnings,
      sheets: sheetSummary,
      report: `Excel/CSV 表格题库解析（Harmony）；来源：${fileName || '表格文件'}；识别 ${allWebQuestions.length} 题`
    };
  }

  function parseExcelTableText(delimitedText, categoryFallback = '', imageMap = null) {
    const hQuestions = ExcelQuestionTableParser.parseExcelTable(String(delimitedText || ''));
    if (categoryFallback) {
      for (const hq of hQuestions) {
        if (!hq.category || !String(hq.category).trim()) hq.category = categoryFallback;
      }
    }
    const warnings = ImportValidator.validate(hQuestions);
    const diag = new ImportModels.ImportDiagnostics();
    diag.normalizedLength = String(delimitedText || '').length;
    diag.blockCount = hQuestions.length;
    diag.answeredCount = hQuestions.filter(q => q.answer.length > 0).length;
    diag.candidateCount = 1;
    return convertImportResult(
      new ImportModels.ImportResult(hQuestions, 'Excel/CSV 表格题库解析', warnings, diag),
      imageMap
    );
  }

  function mimeFromMediaName(name) {
    const ext = String(name || '').split('.').pop().toLowerCase();
    if (ext === 'png') return 'image/png';
    if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
    if (ext === 'gif') return 'image/gif';
    if (ext === 'webp') return 'image/webp';
    if (ext === 'bmp') return 'image/bmp';
    return '';
  }

  function uint8ToBase64(u8) {
    if (typeof Buffer !== 'undefined' && typeof Buffer.from === 'function') {
      return Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength).toString('base64');
    }
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < u8.length; i += chunk) {
      bin += String.fromCharCode.apply(null, u8.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  async function decodeDocxArrayBuffer(arrayBuffer, options = {}) {
    if (!Storage || typeof Storage.readZipArchive !== 'function') {
      throw new Error('缺少 ZIP 读取器 MisakaWebStorage');
    }
    const entries = await Storage.readZipArchive(arrayBuffer);
    const docBytes = entries.get('word/document.xml');
    if (!docBytes) {
      throw new Error('未找到 word/document.xml，可能不是有效 .docx 文件');
    }
    const docXml = textDecoder.decode(docBytes);
    const mediaNames = [];
    for (const key of entries.keys()) {
      if (key.startsWith('word/media/')) {
        mediaNames.push(key);
      }
    }

    if (mediaNames.length === 0) {
      return {
        text: QuestionTextNormalizer.normalizeText(XmlDecoders.extractTextFromWordXml(docXml)),
        imageMarkers: [],
        imageMap: {}
      };
    }

    const relBytes = entries.get('word/_rels/document.xml.rels');
    const relXml = relBytes ? textDecoder.decode(relBytes) : '';
    const marked = XmlDecoders.extractDocxTextWithImageMarkers(docXml, relXml, mediaNames);
    if (QuestionTextNormalizer.normalizeText(marked.text).trim().length === 0) {
      return {
        text: QuestionTextNormalizer.normalizeText(XmlDecoders.extractTextFromWordXml(docXml)),
        imageMarkers: [],
        imageMap: {}
      };
    }

    const imageMap = {};
    const convertMedia = typeof options.mediaConverter === 'function' ? options.mediaConverter : null;
    for (let i = 0; i < marked.imageMarkers.length; i++) {
      const m = marked.imageMarkers[i];
      const bytes = entries.get(m.mediaName);
      if (!bytes) continue;
      const mime = mimeFromMediaName(m.mediaName);
      const id = QuestionImageMarker.markerId(m.marker) || `img_${String(i + 1).padStart(4, '0')}`;
      if (convertMedia) {
        const converted = await convertMedia(bytes, mime, i + 1, m.mediaName, id);
        if (converted) imageMap[id] = converted;
      } else if (mime) {
        imageMap[id] = {
          id,
          dataUrl: `data:${mime};base64,${uint8ToBase64(bytes)}`,
          sourceName: m.mediaName.split('/').pop() || `image_${i + 1}`,
          order: i + 1,
          sizeBytes: bytes.length
        };
      } else {
        imageMap[id] = `【DOCX图片${i + 1}：${m.mediaName.split('/').pop()}，当前浏览器可能无法直接显示】`;
      }
    }

    return {
      text: QuestionTextNormalizer.normalizeText(marked.text),
      imageMarkers: marked.imageMarkers.map(m => ({ marker: m.marker, mediaName: m.mediaName })),
      imageMap
    };
  }

  async function decodeXlsxArrayBuffer(arrayBuffer) {
    if (!Storage || typeof Storage.readZipArchive !== 'function') {
      throw new Error('缺少 ZIP 读取器 MisakaWebStorage');
    }
    const entries = await Storage.readZipArchive(arrayBuffer);
    const sharedBytes = entries.get('xl/sharedStrings.xml');
    const sharedStrings = sharedBytes
      ? XmlDecoders.extractSpreadsheetSharedStrings(textDecoder.decode(sharedBytes))
      : [];
    const sheetNames = [];
    for (const key of entries.keys()) {
      if (key.startsWith('xl/worksheets/') && key.endsWith('.xml')) {
        sheetNames.push(key);
      }
    }
    sheetNames.sort((a, b) => {
      const diff = XmlDecoders.sheetOrder(a) - XmlDecoders.sheetOrder(b);
      return diff !== 0 ? diff : (a < b ? -1 : (a > b ? 1 : 0));
    });
    const parts = [];
    const sheets = [];
    for (const sName of sheetNames) {
      const rawXml = textDecoder.decode(entries.get(sName));
      const rowsText = XmlDecoders.extractSpreadsheetRows(rawXml, sharedStrings);
      if (rowsText.trim().length > 0) {
        parts.push(rowsText);
        sheets.push({ sheetName: sName.split('/').pop().replace(/\.xml$/i, ''), tsv: rowsText });
      }
    }
    return {
      text: parts.join('\n\n'),
      sheets
    };
  }

  let dragDropBound = false;

  function pickDualFileOrder(files) {
    const f0 = files[0];
    const f1 = files[1];
    const n0 = String((f0 && f0.name) || '').toLowerCase();
    const n1 = String((f1 && f1.name) || '').toLowerCase();
    const isAns0 = /(答案|answer|ans|key)/.test(n0) && !/(答案|answer|ans|key)/.test(n1);
    const isQue1 = /(题|question|exam|paper)/.test(n1) && !/(题|question|exam|paper)/.test(n0);
    if (isAns0 || isQue1) {
      return { questionFile: f1, answerFile: f0 };
    }
    return { questionFile: f0, answerFile: f1 };
  }

  function bindImportDragAndDrop(onFilesDropped) {
    if (dragDropBound || typeof document === 'undefined') return;
    const importSection = document.querySelector('#import');
    const targetCard = importSection ? importSection.querySelector('.card') : null;
    if (!targetCard) return;
    dragDropBound = true;

    let dragDepth = 0;
    let hintEl = targetCard.querySelector('.import-drop-hint-v2');
    if (!hintEl) {
      hintEl = document.createElement('div');
      hintEl.className = 'import-drop-hint-v2 hidden';
      hintEl.hidden = true;
      hintEl.textContent = '松开鼠标即可解析题库文件（支持单文件或题目+答案双文件）';
      hintEl.style.cssText = 'display:none;margin:10px 0 0;padding:10px 14px;border:2px dashed #2563eb;border-radius:10px;background:rgba(37,99,235,0.08);color:#1d4ed8;font-weight:600;text-align:center;';
      targetCard.appendChild(hintEl);
    }

    const setHighlight = (active) => {
      const show = !!active;
      targetCard.classList.toggle('import-drop-active-v2', show);
      targetCard.style.outline = show ? '2px dashed #2563eb' : '';
      targetCard.style.outlineOffset = show ? '-4px' : '';
      hintEl.classList.toggle('hidden', !show);
      hintEl.hidden = !show;
      hintEl.style.display = show ? 'block' : 'none';
    };

    const hasFiles = (e) => {
      const types = e.dataTransfer && e.dataTransfer.types;
      return !types || Array.from(types).includes('Files');
    };

    targetCard.addEventListener('dragenter', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.stopPropagation();
      dragDepth += 1;
      setHighlight(true);
    });

    targetCard.addEventListener('dragover', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      setHighlight(true);
    });

    targetCard.addEventListener('dragleave', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.stopPropagation();
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) setHighlight(false);
    });

    targetCard.addEventListener('drop', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      dragDepth = 0;
      setHighlight(false);
      const files = Array.from((e.dataTransfer && e.dataTransfer.files) || []);
      if (!files.length || typeof onFilesDropped !== 'function') return;
      if (files.length === 1) {
        await onFilesDropped({ mode: 'single', file: files[0], files });
      } else {
        const pair = pickDualFileOrder(files);
        await onFilesDropped({
          mode: 'dual',
          questionFile: pair.questionFile,
          answerFile: pair.answerFile,
          files
        });
      }
    });
  }

  const MisakaWebImporter = {
    harmonyQuestionToWeb,
    parseSingleText,
    parseQuizText: parseSingleText,
    parseDualText,
    parseExcelTableText,
    parseTableSheets,
    decodeDocxArrayBuffer,
    decodeXlsxArrayBuffer,
    getStandard10SampleText,
    bindImportDragAndDrop
  };

  globalObj.MisakaWebImporter = MisakaWebImporter;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = MisakaWebImporter;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
