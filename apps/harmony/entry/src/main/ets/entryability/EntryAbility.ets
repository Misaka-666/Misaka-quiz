import { LogFiles } from '../state/LogFiles';
import { APP_VERSION_LABEL } from '../pages/common/QuizWidgets';
import { diagnostics } from '../state/Diagnostics';
/*
 * Copyright (c) 2026 Huawei Device Co., Ltd.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import { ConfigurationConstant, UIAbility, Want } from '@kit.AbilityKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { router, UIContext, window } from '@kit.ArkUI';
import { QuizRepository } from '../state/QuizRepository';
import { SettingsStore } from '../state/SettingsStore';
import { applyAppColorMode, applyAppWindowColors } from '../state/AppSettings';
import {
  readSharedQuestionImport, setSharePageReadyListener, stageSharedQuestionImport, SharedQuestionImport,
  SHARED_IMPORT_PAGE, SHARE_FILE_ACTION
} from '../importer/SharedQuestionImport';

const DOMAIN = 0x0000;

export default class EntryAbility extends UIAbility {
  private shareRequest: number = 0;
  private pendingShare: SharedQuestionImport | null = null;
  private shareContext: UIContext | null = null;
  private openingShare: boolean = false;

  onCreate(want: Want): void {
    try {
      this.context.getApplicationContext().setColorMode(ConfigurationConstant.ColorMode.COLOR_MODE_NOT_SET);
    } catch (err) {
      hilog.error(DOMAIN, 'testTag', 'Failed to set colorMode');
    }
    diagnostics.init(new LogFiles(this.context.filesDir), APP_VERSION_LABEL);
    QuizRepository.getInstance().init(this.context);
    setSharePageReadyListener((context: UIContext): void => {
      this.shareContext = context;
      void this.showShare();
    });
    this.handleLaunch(want);
    hilog.info(DOMAIN, 'testTag', '%{public}s', 'Ability onCreate');
  }

  private handleLaunch(want: Want): void {
    if (want.action === SHARE_FILE_ACTION) {
      void this.receiveShare(want);
    }
  }

  private async receiveShare(want: Want): Promise<void> {
    const request = ++this.shareRequest;
    this.pendingShare = null;
    // 在收到 Want 时读取授权 URI。页面挂载后只接收本地字节。
    const shared = await readSharedQuestionImport(want);
    if (request === this.shareRequest) {
      this.pendingShare = shared;
      void this.showShare();
    }
  }

  private async showShare(): Promise<void> {
    if (this.shareContext === null || this.pendingShare === null || this.openingShare) {
      return;
    }
    const uiContext = this.shareContext;
    this.openingShare = true;
    stageSharedQuestionImport(this.pendingShare);
    this.pendingShare = null;
    try {
      const pageRouter = uiContext.getRouter();
      const route: router.RouterOptions = { url: SHARED_IMPORT_PAGE };
      if (pageRouter.getState()?.name === 'SharedImportPage') {
        await pageRouter.replaceUrl(route);
      } else {
        await pageRouter.pushUrl(route);
      }
    } catch (_err) {
      stageSharedQuestionImport(null);
      hilog.warn(DOMAIN, 'SharedImport', 'Unable to open share preview');
      try {
        uiContext.getPromptAction().showToast({ message: '无法打开题目预览，请重新分享。' });
      } catch (_toastError) {
        hilog.warn(DOMAIN, 'SharedImport', 'Share preview window is unavailable');
      }
    } finally {
      this.openingShare = false;
      void this.showShare();
    }
  }

  onNewWant(want: Want): void {
    this.handleLaunch(want);
  }

  onDestroy(): void {
    this.shareRequest += 1;
    this.pendingShare = null;
    stageSharedQuestionImport(null);
    setSharePageReadyListener();
    hilog.info(DOMAIN, 'testTag', '%{public}s', 'Ability onDestroy');
  }

  onWindowStageCreate(windowStage: window.WindowStage): void {
    this.shareContext = null;
    // Main window is created, set main page for this ability
    hilog.info(DOMAIN, 'testTag', '%{public}s', 'Ability onWindowStageCreate');
    // preferences 是异步打开的：先就绪并回灌设置，再加载首页——
    // 保证首帧即为已存色模式（不闪浅色），开屏浮层决策也读到真实设置
    const loadMainPage = (): void => {
      windowStage.loadContent('pages/Index', (err) => {
        diagnostics.record('首页加载', err.code ? '失败' : '完成');
        if (err.code) {
          hilog.error(DOMAIN, 'testTag', 'Failed to load the content');
          return;
        }
        void applyAppWindowColors(this.context, QuizRepository.getInstance().settings.themeMode);
        hilog.info(DOMAIN, 'testTag', 'Succeeded in loading the content.');
      });
    };
    SettingsStore.init(this.context).then((): void => {
      QuizRepository.getInstance().loadSettings();
      applyAppColorMode(this.context, QuizRepository.getInstance().settings.themeMode);
      loadMainPage();
    }).catch((): void => {
      loadMainPage();
    });
  }

  onWindowStageDestroy(): void {
    this.shareContext = null;
    // Main window is destroyed, release UI related resources
    hilog.info(DOMAIN, 'testTag', '%{public}s', 'Ability onWindowStageDestroy');
  }

  onForeground(): void {
    diagnostics.record('进入前台');
    QuizRepository.getInstance().cloud.sync(false);
    // Ability has brought to foreground
    hilog.info(DOMAIN, 'testTag', '%{public}s', 'Ability onForeground');
  }

  onBackground(): void {
    const repo = QuizRepository.getInstance();
    if (repo.persist() && repo.cloud.pending() > 0) { repo.cloud.sync(false); }
    diagnostics.record('进入后台');
    // Ability has back to background
    hilog.info(DOMAIN, 'testTag', '%{public}s', 'Ability onBackground');
  }
}
