/**
 * 练习页单题 AI 解析本地缓存平台壳。
 * 复用 FileStore 原子写存 filesDir/misaka/single_question_ai_cache.json，独立于 state.json 与题库原解析。
 */
import { Question } from '../domain/Models';
import { FileStore } from '../state/FileStore';
import { PracticeDisplayOption } from '../state/OptionShuffle';
import { AiSingleQuestionAnalysis } from './AiTypes';
import {
  SINGLE_QUESTION_AI_CACHE_FILE, AiQuestionTurn,
  SingleQuestionAiCacheStorage,
  SingleQuestionAiCacheStore
} from './AiSingleQuestionCacheCodec';

export class AiSingleQuestionCache {
  static onHistoryChanged: (key: string) => void = (_key: string): void => {};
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

  static saveTurn(filesDir: string, key: string, turn: AiQuestionTurn): boolean {
    const saved = AiSingleQuestionCache.store.saveTurn(filesDir, key, turn);
    if (saved) { AiSingleQuestionCache.onHistoryChanged(key); }
    return saved;
  }

  static clearAll(filesDir: string): void {
    AiSingleQuestionCache.store.clearAll(filesDir);
  }
}
