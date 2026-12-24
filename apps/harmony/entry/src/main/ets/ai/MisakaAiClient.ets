import { diagnostics, LogOperation, logFeature } from '../state/Diagnostics';
/**
 * MisakaAiClient — 平台层移植 Android ai/MisakaAiClient.kt 的网络段。
 * 收发用 @ohos.net.http：非流式 request（expectDataType STRING）+
 * 流式 requestInStream + on('dataReceive')（TextDecoder stream 模式跨块解码 → AiSse 累积器）。
 * 纯逻辑（载荷/解析/错误文案）全部在 AiCodec.ts/AiSse.ts/AiSuggestions.ts，Node 可测。
 * 流式错误体：dataReceive 期间保留前 8KB 原文（SSE 累积器会忽略非 data 行，不冲突）。
 */
import { AiConnection } from './AiProfiles';
import { AiUsageStore, UsageRequest } from './AiUsageStore';
import { parseUsage, UsageTokens } from './AiUsage';
import { aiHeaders, geminiEndpoint, geminiBody, geminiOutput, appendGeminiModels } from './Gemini';
import { http } from '@kit.NetworkKit';
import { util } from '@kit.ArkTS';
import { BusinessError } from '@kit.BasicServicesKit';
import { Option, Question, QuestionType } from '../domain/Models';
import {
  AiStreamCallback, AiReviewSuggestion, AiAnalysisSuggestion, AiSingleQuestionAnalysis,
  AiRefactorResult, AiBankAnalysis
} from './AiTypes';
import {
  validateAiConfig, normalizeChatEndpoint, formatAiHttpError, buildChatRequestBody,
  contentFromChatResponse, reviewUserPayload, analysisUserPayload, singleQuestionUserPayload,
  freeAskUserPayload, bankAnalysisUserPayload, refactorUserPayload,
  parseReviewSuggestions, parseAnalysisSuggestions, parseSingleQuestionAnalysis,
  parseRefactorResult, parseBankAnalysis
} from './AiCodec';
import { AiSseAccumulator } from './AiSse';
import {
  AI_REVIEW_SYSTEM_PROMPT, AI_ANALYSIS_SYSTEM_PROMPT, AI_SINGLE_QUESTION_ANALYSIS_SYSTEM_PROMPT,
  AI_REFACTOR_SYSTEM_PROMPT, AI_FREE_ASK_SYSTEM_PROMPT, AI_BANK_ANALYSIS_SYSTEM_PROMPT
} from './AiPrompts';

const DEFAULT_AI_TIMEOUT_SECONDS = 60;
const AI_TIMEOUT_MESSAGE = 'AI 请求超时，请检查网络或适当调大超时秒数。';

function clampInt(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function describeNetworkError(err: Object): string {
  const be = err as BusinessError;
  const code = typeof be.code === 'number' ? be.code : 0;
  if (code === 2300028) {
    return AI_TIMEOUT_MESSAGE;
  }
  if (code === 2300006 || code === 2300007) {
    return '无法连接 AI 接口域名，请检查 API 地址或网络。';
  }
  if (code === 2300047) { return '接口要求跳转，请直接填写最终的 HTTPS 地址。'; }
  return 'AI 网络请求失败，请检查接口地址和网络。';
}

function aiRequestError(err: Object): Error {
  if (err instanceof Error && typeof (err as BusinessError).code !== 'number') { return err; }
  return new Error(describeNetworkError(err));
}

function usageFromError(raw: string, gemini: boolean): UsageTokens | null {
  try {
    const parsed = JSON.parse(raw) as Record<string, Object>;
    return parseUsage(parsed[gemini ? 'usageMetadata' : 'usage'], gemini);
  } catch (_) { return null; }
}

export class MisakaAiClient {
  static async listGeminiModels(config: AiConnection, timeoutSeconds: number): Promise<string[]> {
    if (!config.key || config.provider !== 'Gemini') { throw new Error('请先填写 Gemini API Key。'); }
    const models: string[] = [];
    const seen = new Set<string>();
    let token = '';
    do {
      if (seen.has(token)) { throw new Error('模型列表分页异常，可手动输入。'); }
      seen.add(token);
      const endpoint = geminiEndpoint(config, false, true, token);
      const client = http.createHttp();
      const op = diagnostics.begin('AI 模型列表');
      let status = 0;
      try {
        const response = await client.request(endpoint, {
          method: http.RequestMethod.GET, header: aiHeaders(config, false), usingCache: false, maxRedirects: 0,
          expectDataType: http.HttpDataType.STRING, connectTimeout: 15000,
          readTimeout: clampInt(timeoutSeconds, 15, 180) * 1000
        });
        status = response.responseCode;
        if (response.responseCode !== 200) { throw new Error(formatAiHttpError(response.responseCode, '')); }
        token = appendGeminiModels(response.result as string, models);
        diagnostics.end(op, '完成', status);
      } catch (err) {
        diagnostics.end(op, status === 200 ? '解析失败' : status ? 'HTTP 异常' : '网络异常', status);
        throw aiRequestError(err);
      } finally { client.destroy(); }
    } while (token);
    if (!models.length) { throw new Error('没有可用的生成模型，可手动输入。'); }
    return models;
  }

  static async testConnection(config: AiConnection,
    timeoutSeconds: number): Promise<string> {
    validateAiConfig(config.baseUrl, config.key, config.model);
    const content = await MisakaAiClient.requestOnce(config,
      '你是 Misaka Quiz 的接口连通性测试助手，只返回简短确认。',
      '请只回复 JSON：{"ok":true,"message":"connected"}',
      timeoutSeconds, AiUsageStore.begin(config, '测试连接'));
    return content.trim().length === 0 ? '连接成功。' : `连接成功：${content.substring(0, 40)}`;
  }

  static async reviewQuestions(config: AiConnection,
    questions: Question[], timeoutSeconds: number): Promise<AiReviewSuggestion[]> {
    validateAiConfig(config.baseUrl, config.key, config.model);
    if (questions.length === 0) {
      return [];
    }
    const content = await MisakaAiClient.requestOnce(config,
      AI_REVIEW_SYSTEM_PROMPT, reviewUserPayload(questions), timeoutSeconds, AiUsageStore.begin(config, '导入核对'));
    return parseReviewSuggestions(content);
  }

  static async generateAnalysis(config: AiConnection,
    questions: Question[], timeoutSeconds: number): Promise<AiAnalysisSuggestion[]> {
    validateAiConfig(config.baseUrl, config.key, config.model);
    if (questions.length === 0) {
      return [];
    }
    const content = await MisakaAiClient.requestOnce(config,
      AI_ANALYSIS_SYSTEM_PROMPT, analysisUserPayload(questions), timeoutSeconds, AiUsageStore.begin(config, '导入补解析'));
    return parseAnalysisSuggestions(content);
  }

  /** 流式补解析：resolve 于 onDone（fullContent），reject 于错误 */
  static async generateAnalysisStreaming(config: AiConnection,
    questions: Question[], callback: AiStreamCallback, timeoutSeconds: number): Promise<string> {
    validateAiConfig(config.baseUrl, config.key, config.model);
    if (questions.length === 0) {
      callback.onDone('');
      return Promise.resolve('');
    }
    return MisakaAiClient.requestStream(config,
      AI_ANALYSIS_SYSTEM_PROMPT, analysisUserPayload(questions), callback, timeoutSeconds, AiUsageStore.begin(config, '导入补解析'));
  }

  static async analyzeSingleQuestion(config: AiConnection,
    question: Question, userAnswer: string[], onReasoning: (chunk: string) => void,
    timeoutSeconds: number, bankId: string, bankName: string): Promise<AiSingleQuestionAnalysis> {
    validateAiConfig(config.baseUrl, config.key, config.model);
    const content = await MisakaAiClient.requestStream(config,
      AI_SINGLE_QUESTION_ANALYSIS_SYSTEM_PROMPT, singleQuestionUserPayload(question, userAnswer),
      new AiStreamCallback(onReasoning, (): void => {}, (): void => {}), timeoutSeconds,
      AiUsageStore.begin(config, '单题解析', bankId, bankName), 15);
    const optionKeys = question.type === QuestionType.SINGLE || question.type === QuestionType.MULTIPLE
      ? question.options.map((option: Option): string => option.key.trim().toUpperCase()) : [];
    const result = parseSingleQuestionAnalysis(content, question.id, optionKeys);
    if (result.questionId !== question.id) {
      throw new Error('AI 返回的解析与当前题目不匹配。');
    }
    result.sourceModel = config.model;
    return result;
  }

  static async freeAsk(config: AiConnection, question: Question,
    userQuestion: string, timeoutSeconds: number, bankId: string, bankName: string): Promise<string> {
    validateAiConfig(config.baseUrl, config.key, config.model);
    MisakaAiClient.requireAskText(userQuestion);
    return MisakaAiClient.requestOnce(config,
      AI_FREE_ASK_SYSTEM_PROMPT, freeAskUserPayload(question, userQuestion), timeoutSeconds,
      AiUsageStore.begin(config, '问 AI', bankId, bankName));
  }

  static async freeAskStreaming(config: AiConnection, question: Question,
    userQuestion: string, callback: AiStreamCallback, timeoutSeconds: number,
    bankId: string, bankName: string): Promise<string> {
    validateAiConfig(config.baseUrl, config.key, config.model);
    MisakaAiClient.requireAskText(userQuestion);
    return MisakaAiClient.requestStream(config,
      AI_FREE_ASK_SYSTEM_PROMPT, freeAskUserPayload(question, userQuestion), callback, timeoutSeconds,
      AiUsageStore.begin(config, '问 AI', bankId, bankName));
  }

  static async analyzeBank(config: AiConnection,
    questions: Question[], bankName: string, timeoutSeconds: number, bankId: string): Promise<AiBankAnalysis> {
    validateAiConfig(config.baseUrl, config.key, config.model);
    if (questions.length === 0) {
      throw new Error('题库为空');
    }
    const request = bankAnalysisUserPayload(questions, bankName);
    const content = await MisakaAiClient.requestOnce(config,
      AI_BANK_ANALYSIS_SYSTEM_PROMPT, request.userPayload, timeoutSeconds,
      AiUsageStore.begin(config, '题库分析', bankId, bankName));
    return parseBankAnalysis(content);
  }

  /** 流式题库分析：resolve 流式全文（调用方负责 parseBankAnalysis 与缓存，对齐 Android launchBankAnalysis 分工） */
  static async analyzeBankStreaming(config: AiConnection,
    questions: Question[], bankName: string, callback: AiStreamCallback,
    timeoutSeconds: number, bankId: string): Promise<string> {
    validateAiConfig(config.baseUrl, config.key, config.model);
    if (questions.length === 0) {
      return Promise.reject(new Error('题库为空'));
    }
    const request = bankAnalysisUserPayload(questions, bankName);
    return MisakaAiClient.requestStream(config,
      AI_BANK_ANALYSIS_SYSTEM_PROMPT, request.userPayload, callback, timeoutSeconds,
      AiUsageStore.begin(config, '题库分析', bankId, bankName));
  }

  static async refactorQuestions(config: AiConnection,
    rawText: string, answerText: string, currentQuestions: Question[], warnings: string[],
    timeoutSeconds: number): Promise<AiRefactorResult> {
    validateAiConfig(config.baseUrl, config.key, config.model);
    if (rawText.trim().length === 0) {
      throw new Error('AI 重构需要原始文本。');
    }
    const content = await MisakaAiClient.requestOnce(config,
      AI_REFACTOR_SYSTEM_PROMPT,
      refactorUserPayload(rawText, answerText, currentQuestions, warnings), timeoutSeconds, AiUsageStore.begin(config, '导入重构'));
    return parseRefactorResult(content);
  }

  private static requireAskText(userQuestion: string): void {
    if (userQuestion.trim().length === 0) {
      throw new Error('提问内容不能为空。');
    }
  }

  private static async requestOnce(config: AiConnection,
    systemPrompt: string, userPayload: string, timeoutSeconds: number,
    request: UsageRequest): Promise<string> {
    const gemini = config.provider === 'Gemini';
    const endpoint = gemini ? geminiEndpoint(config, false) : normalizeChatEndpoint(config.baseUrl);
    const timeoutMillis = clampInt(timeoutSeconds, 15, 180) * 1000;
    let tokens: UsageTokens | null = null;
    const body = gemini ? geminiBody(config, systemPrompt, userPayload, false) :
      buildChatRequestBody(config.model, systemPrompt, userPayload, null, false, config.thinking);
    const client: http.HttpRequest = http.createHttp();
    const category = logFeature(request.row.feature);
    const op = diagnostics.begin('AI 请求', 0, category);
    let status = 0;
    const onUsage = (raw: Object): void => { tokens = parseUsage(raw, gemini); };
    try {
      const response: http.HttpResponse = await client.request(endpoint, {
        method: http.RequestMethod.POST,
        header: aiHeaders(config, false),
        extraData: body,
        expectDataType: http.HttpDataType.STRING,
        usingCache: false, maxRedirects: 0,
        connectTimeout: Math.min(timeoutMillis, 30000),
        readTimeout: timeoutMillis
      });
      status = response.responseCode;
      const raw = typeof response.result === 'string' ? response.result : '';
      if (response.responseCode < 200 || response.responseCode >= 300) {
        tokens = usageFromError(raw, gemini);
        throw new Error(formatAiHttpError(response.responseCode, gemini ? '' : raw.split(config.key).join('***')));
      }
      const result = gemini ? geminiOutput(raw, false, onUsage).text : contentFromChatResponse(raw, onUsage);
      diagnostics.end(op, '完成', status, category);
      return result;
    } catch (err) {
      diagnostics.end(op, status === 0 ? (describeNetworkError(err) === AI_TIMEOUT_MESSAGE ? '超时' : '网络异常') :
        status >= 200 && status < 300 ? '解析失败' : 'HTTP 异常', status, category);
      throw aiRequestError(err);
    } finally {
      AiUsageStore.finish(request, tokens);
      client.destroy();
    }
  }

  private static requestStream(config: AiConnection,
    systemPrompt: string, userPayload: string, callback: AiStreamCallback,
    timeoutSeconds: number, request: UsageRequest, minTimeoutSeconds: number = 30,
    includeUsage: boolean = true, previous: LogOperation | null = null): Promise<string> {
    const category = logFeature(request.row.feature);
    const op = previous ?? diagnostics.begin('AI 流式请求', 0, category);
    const gemini = config.provider === 'Gemini';
    const endpoint = gemini ? geminiEndpoint(config, true) : normalizeChatEndpoint(config.baseUrl);
    const timeoutMillis = clampInt(timeoutSeconds, minTimeoutSeconds, 300) * 1000;
    const askUsage = includeUsage && !gemini && config.provider !== 'DeepSeek';
    const body = gemini ? geminiBody(config, systemPrompt, userPayload, true) :
      buildChatRequestBody(config.model, systemPrompt, userPayload, null, true, config.thinking, askUsage);
    return new Promise<string>((resolve: (v: string) => void, reject: (e: Error) => void) => {
      const client: http.HttpRequest = http.createHttp();
      const decoder = util.TextDecoder.create('utf-8');
      const accumulator = new AiSseAccumulator(callback, gemini);
      let responseCode = 0;
      let ended = false;
      let rawErrorBody = '';
      let settled = false;
      let watchdogId = -1;
      // 停滞看门狗：requestInStream 收到响应头即 resolve，此后连接停滞（无数据也无 dataEnd）
      // 时没有任何回调会触发，Promise 永久挂起。收到数据即重置 —— 对齐非流式路径
      // readTimeout 的不活动语义，不误杀耗时超过超时秒数但仍在正常出字的长流式生成。
      const armWatchdog = (): void => {
        if (watchdogId >= 0) {
          clearTimeout(watchdogId);
        }
        watchdogId = setTimeout((): void => {
          fail(AI_TIMEOUT_MESSAGE);
        }, timeoutMillis);
      };
      const cleanup = (): void => {
        if (watchdogId >= 0) {
          clearTimeout(watchdogId);
          watchdogId = -1;
        }
        try {
          client.off('dataReceive');
          client.off('dataEnd');
          client.destroy();
        } catch (_err) {
          // ponytail: destroy 失败不影响结果交付
        }
      };
      const fail = (message: string, reason: string = '解析失败'): void => {
        if (settled) {
          return;
        }
        settled = true;
        cleanup();
        AiUsageStore.finish(request, accumulator.usage);
        diagnostics.end(op, message === AI_TIMEOUT_MESSAGE ? '超时' : responseCode >= 300 ? 'HTTP 异常' : reason,
          responseCode, category);
        reject(new Error(message));
      };
      const finalize = (): void => {
        if (settled) {
          return;
        }
        if (responseCode >= 300) {
          accumulator.usage = accumulator.usage ?? usageFromError(rawErrorBody, gemini);
          if (askUsage && (responseCode === 400 || responseCode === 422) && !accumulator.generated &&
            !accumulator.usage && /stream_options|include_usage/i.test(rawErrorBody) &&
            /unknown|unsupported|not supported|unrecognized|not permitted|not allowed|unexpected|extra_forbidden|不支持|未知参数/i.test(rawErrorBody)) {
            // 仅在发送正文前明确拒绝参数时重试一次，两次协商只结算一次。
            settled = true;
            cleanup();
            MisakaAiClient.requestStream(config, systemPrompt, userPayload, callback, timeoutSeconds,
              request, minTimeoutSeconds, false, op).then(resolve, reject);
            return;
          }
          fail(formatAiHttpError(responseCode, gemini ? '' : rawErrorBody.split(config.key).join('***')));
          return;
        }
        let full: string;
        try {
          accumulator.push(decoder.decodeToString(new Uint8Array(0), { stream: false }));
          full = accumulator.finish();
        } catch (err) { fail((err as Error).message); return; }
        if (full.length === 0) {
          fail('AI 流式返回内容为空，请检查模型名称或接口兼容性。');
          return;
        }
        settled = true;
        cleanup();
        AiUsageStore.finish(request, accumulator.usage);
        diagnostics.end(op, '完成', responseCode, category);
        resolve(full);
      };
      client.on('dataReceive', (chunk: ArrayBuffer): void => {
        if (settled) { return; }
        armWatchdog();
        const text: string = decoder.decodeToString(new Uint8Array(chunk), { stream: true });
        if (rawErrorBody.length < 8192) {
          rawErrorBody += text.slice(0, 8192 - rawErrorBody.length);
        }
        try { accumulator.push(text); } catch (err) { fail((err as Error).message); }
      });
      client.on('dataEnd', (): void => {
        ended = true;
        if (responseCode !== 0) { finalize(); }
      });
      armWatchdog();
      client.requestInStream(endpoint, {
        method: http.RequestMethod.POST,
        header: aiHeaders(config, true),
        extraData: body,
        usingCache: false, maxRedirects: 0,
        connectTimeout: Math.min(timeoutMillis, 30000),
        readTimeout: timeoutMillis
      }).then((code: number): void => {
        responseCode = code;
        if (ended) { finalize(); }
      }).catch((err: BusinessError): void => {
        fail(describeNetworkError(err), accumulator.generated ? '流中断' : '网络异常');
      });
    });
  }
}

export const AI_DEFAULT_TIMEOUT_SECONDS = DEFAULT_AI_TIMEOUT_SECONDS;
