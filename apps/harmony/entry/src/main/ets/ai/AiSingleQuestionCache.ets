/**
 * 练习页与复习列表单题 AI 解析/问 AI 本地缓存平台壳。
 * 复用 FileStore 原子写存 filesDir/misaka/single_question_ai_cache.json，独立于 state.json 与题库原解析。
 */
import { Question } from '../domain/Models';
import { FileStore } from '../state/FileStore';
import { PracticeDisplayOption } from '../state/OptionShuffle';
import { AiSingleQuestionAnalysis } from './AiTypes';
import {
  SINGLE_QUESTION_AI_CACHE_FILE, AiQuestionTurn,
  SingleQuestionAiCacheStorage,
  SingleQuestionAiCacheStore,
  SingleQuestionAiLoadResult,
  SingleQuestionAiSummary,
  extractQuestionKeyFromCacheKey,
  singleQuestionAiQuestionKey
} from './AiSingleQuestionCacheCodec';

export class AiSingleQuestionCache {
  static onHistoryChanged: (key: string) => void = (_key: string): void => {};
  private static historyListeners: ((key: string) => void)[] = [];

  static addHistoryListener(listener: (key: string) => void): () => void {
    if (!AiSingleQuestionCache.historyListeners.includes(listener)) {
      AiSingleQuestionCache.historyListeners.push(listener);
    }
    return (): void => {
      AiSingleQuestionCache.historyListeners = AiSingleQuestionCache.historyListeners
        .filter((item: (key: string) => void): boolean => item !== listener);
    };
  }
  private static store: SingleQuestionAiCacheStore = new SingleQuestionAiCacheStore(
    new SingleQuestionAiCacheStorage(
      (filesDir: string): Record<string, Object> | null =>
        FileStore.readJson(filesDir, SINGLE_QUESTION_AI_CACHE_FILE),
      (filesDir: string, text: string): boolean =>
        FileStore.writeTextAtomic(filesDir, SINGLE_QUESTION_AI_CACHE_FILE, text)
    )
  );

  static beginRequest(
    bankId: string,
    question: Question,
    displayOptions: PracticeDisplayOption[],
    userAnswer: string[]
  ): number {
    return AiSingleQuestionCache.store.beginRequest(bankId, question, displayOptions, userAnswer);
  }

  static load(
    filesDir: string,
    bankId: string,
    question: Question,
    displayOptions: PracticeDisplayOption[],
    userAnswer: string[]
  ): AiSingleQuestionAnalysis | null {
    return AiSingleQuestionCache.store.load(filesDir, bankId, question, displayOptions, userAnswer);
  }

  static loadWithFallback(
    filesDir: string,
    bankId: string,
    question: Question,
    displayOptions: PracticeDisplayOption[],
    userAnswer: string[]
  ): SingleQuestionAiLoadResult | null {
    return AiSingleQuestionCache.store.loadWithFallback(filesDir, bankId, question, displayOptions, userAnswer);
  }

  static summary(filesDir: string, bankId: string, question: Question): SingleQuestionAiSummary {
    return AiSingleQuestionCache.store.summary(filesDir, bankId, question);
  }

  static save(
    filesDir: string,
    bankId: string,
    question: Question,
    displayOptions: PracticeDisplayOption[],
    userAnswer: string[],
    analysis: AiSingleQuestionAnalysis,
    requestToken: number | null = null
  ): boolean {
    return AiSingleQuestionCache.store.save(
      filesDir, bankId, question, displayOptions, userAnswer, analysis, requestToken
    );
  }

  static clearBank(filesDir: string, bankId: string): void {
    AiSingleQuestionCache.store.clearBank(filesDir, bankId);
  }

  static history(filesDir: string, key: string): AiQuestionTurn[] {
    return AiSingleQuestionCache.store.history(filesDir, key);
  }

  static historyForQuestion(filesDir: string, bankId: string, question: Question): AiQuestionTurn[] {
    return AiSingleQuestionCache.store.historyForQuestion(filesDir, bankId, question);
  }

  static saveTurn(filesDir: string, key: string, turn: AiQuestionTurn): boolean {
    const saved = AiSingleQuestionCache.store.saveTurn(filesDir, key, turn);
    if (saved) {
      const changedKey = extractQuestionKeyFromCacheKey(key);
      AiSingleQuestionCache.onHistoryChanged(changedKey);
      for (const listener of AiSingleQuestionCache.historyListeners.slice()) {
        listener(changedKey);
      }
    }
    return saved;
  }

  static saveTurnForQuestion(filesDir: string, bankId: string, question: Question, turn: AiQuestionTurn): boolean {
    return AiSingleQuestionCache.saveTurn(filesDir, singleQuestionAiQuestionKey(bankId, question), turn);
  }

  static clearAll(filesDir: string): void {
    AiSingleQuestionCache.store.clearAll(filesDir);
  }
}
