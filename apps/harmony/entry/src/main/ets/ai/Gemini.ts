import { AiConnection, aiOrigin } from './AiProfiles';

export const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta';

export function geminiModel(name: string): string {
  return name.trim().replace(/^models\//, '');
}

export function aiThinkingOptions(provider: string, model: string): string[] {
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

export function geminiEndpoint(config: AiConnection, stream: boolean, list: boolean = false, token: string = ''): string {
  if (!aiOrigin(config.baseUrl)) { throw new Error('请填写有效的 HTTPS 接口地址。'); }
  const base = config.baseUrl.replace(/\/+$/, '').replace(/\/models$/, '') + '/models';
  if (list) { return base + (token ? '?pageToken=' + encodeURIComponent(token) : ''); }
  const model = geminiModel(config.model);
  if (!/^[a-zA-Z0-9_.-]+$/.test(model)) { throw new Error('请填写有效的 Gemini 模型名称。'); }
  return base + '/' + model + (stream ? ':streamGenerateContent?alt=sse' : ':generateContent');
}

export function aiHeaders(config: AiConnection, stream: boolean): Record<string, string> {
  const headers: Record<string, string> = {};
  headers['Content-Type'] = 'application/json; charset=utf-8';
  headers['Accept'] = stream ? 'text/event-stream' : 'application/json';
  if (config.provider === 'Gemini') { headers['x-goog-api-key'] = config.key; }
  else { headers['Authorization'] = 'Bearer ' + config.key; }
  return headers;
}

export function geminiBody(config: AiConnection, system: string, user: string, stream: boolean): string {
  const body: Record<string, Object> = {};
  body['systemInstruction'] = { parts: [{ text: system.trim() }] } as GeminiContent;
  body['contents'] = [{ role: 'user', parts: [{ text: user }] } as GeminiContent];
  const level = config.thinking;
  const options = aiThinkingOptions(config.provider, config.model);
  const thinking: Record<string, Object> = {};
  const explicit = level !== 'default' && options.includes(level);
  if (options.length > 1 && stream && !(explicit && level === 'none')) { thinking['includeThoughts'] = true; }
  if (explicit) {
    if (geminiModel(config.model).toLowerCase().startsWith('gemini-2.5-')) {
      const budget: Record<string, number> = { 'none': 0, 'low': 1024, 'medium': 8192, 'high': 24576 };
      thinking['thinkingBudget'] = budget[level];
    } else {
      thinking['thinkingLevel'] = level.toUpperCase();
    }
  }
  if (Object.keys(thinking).length > 0) {
    body['generationConfig'] = { 'thinkingConfig': thinking } as Record<string, Object>;
  }
  return JSON.stringify(body);
}

interface GeminiPart {
  text?: string;
  thought?: boolean;
}

interface GeminiContent {
  role?: string;
  parts: GeminiPart[];
}

interface GeminiCandidate {
  content?: GeminiContent;
  finishReason?: string;
}

interface GeminiFeedback {
  blockReason?: string;
}

interface GeminiResponse {
  usageMetadata?: Object;
  candidates?: GeminiCandidate[];
  promptFeedback?: GeminiFeedback;
  error?: Object;
}

export class GeminiOutput {
  text: string = '';
  summary: string = '';
  stopped: boolean = false;
}

export function geminiOutput(raw: string, stream: boolean, onUsage?: (raw: Object) => void): GeminiOutput {
  let response: GeminiResponse;
  try { response = JSON.parse(raw) as GeminiResponse; }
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

interface GeminiModelInfo {
  name: string;
  supportedGenerationMethods: string[];
}

interface GeminiList {
  models?: GeminiModelInfo[];
  nextPageToken?: string;
}

export function appendGeminiModels(raw: string, models: string[]): string {
  let page: GeminiList;
  try { page = JSON.parse(raw) as GeminiList; }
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
