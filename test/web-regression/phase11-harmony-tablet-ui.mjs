// Phase 11 回归测试：鸿蒙平板态 UI 布局、路由映射、范围聚合与样式变量约束
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const repoRoot = path.resolve('.');

const HarmonyShell = require(path.join(repoRoot, 'apps/web/js/web-harmony-shell.js'));

// 1. 主导航与子页父级高亮映射
{
  assert.deepEqual(HarmonyShell.PRIMARY_TABS, ['dashboard', 'practice', 'import', 'settings']);
  assert.equal(HarmonyShell.resolveRailTabForView('dashboard'), 'dashboard');
  assert.equal(HarmonyShell.resolveRailTabForView('practice'), 'practice');
  assert.equal(HarmonyShell.resolveRailTabForView('import'), 'import');
  assert.equal(HarmonyShell.resolveRailTabForView('settings'), 'settings');
  for (const sub of ['banks', 'wrongbook', 'favorites', 'notebook', 'records', 'search', 'exam']) {
    assert.equal(HarmonyShell.resolveRailTabForView(sub), 'dashboard', `子页 ${sub} 应归属首页 Tab`);
  }
  console.log('[PASS] 1. 鸿蒙四 Tab 导航与二级子页归属映射');
}

// 2. 分组排序与练习范围/题池（含斩题过滤）聚合
{
  const state = {
    activeBankId: 'b1',
    banks: [
      { id: 'b1', name: '医学基础', groupName: '临床', questions: [{ id: 'q1', type: 'single' }, { id: 'q2', type: 'multiple' }] },
      { id: 'b2', name: '未分组卷', groupName: '', questions: [{ id: 'q3', type: 'judge' }] },
      { id: 'b3', name: '外科真题', groupName: '临床', questions: [{ id: 'q4', type: 'single' }] }
    ],
    slashedQuestions: { b1: ['q2'] },
    settings: {
      practicePrefs: { slashEnabled: true },
      practiceScope: { type: 'GROUP', value: '临床' }
    }
  };
  const groups = HarmonyShell.buildGroupedBanks(state.banks);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].name, '临床');
  assert.equal(groups[0].total, 3);
  assert.equal(groups[1].name, '未分组');
  assert.equal(groups[1].total, 1);

  const pool = HarmonyShell.computePoolCounts(state);
  assert.equal(pool.info.type, 'GROUP');
  assert.equal(pool.info.key, 'GROUP:临床');
  assert.equal(pool.total, 2, '开启斩题后应过滤 q2');
  assert.equal(pool.byType.single, 2);
  assert.equal(pool.byType.multiple, 0);

  // 关闭斩题后恢复全量
  state.settings.practicePrefs.slashEnabled = false;
  const pool2 = HarmonyShell.computePoolCounts(state);
  assert.equal(pool2.total, 3);
  assert.equal(pool2.byType.multiple, 1);

  // 切回单题库范围
  state.settings.practiceScope = { type: 'BANK', value: 'b2' };
  state.activeBankId = 'b2';
  const pool3 = HarmonyShell.computePoolCounts(state);
  assert.equal(pool3.info.type, 'BANK');
  assert.equal(pool3.info.label, '未分组卷');
  assert.equal(pool3.byType.judge, 1);
  console.log('[PASS] 2. 分组排序与练习范围/斩题过滤统计');
}

// 3. index.html / harmony-tablet.css 结构与零硬编码白底校验
{
  const html = fs.readFileSync(path.join(repoRoot, 'apps/web/index.html'), 'utf8');
  assert.ok(html.includes('./css/harmony-tablet.css'), 'index.html 必须引入 harmony-tablet.css');
  assert.ok(html.includes('./js/web-harmony-shell.js'), 'index.html 必须引入 web-harmony-shell.js');
  assert.ok(html.includes('hm-home-banner'), '首页必须包含鸿蒙品牌横幅 .hm-home-banner');
  assert.ok(html.includes('hm-rail-tab'), '侧边导航必须包含四枚 .hm-rail-tab');
  assert.ok(html.includes('misaka_web_sidenav_fast'), 'index.html <head> 必须读取侧边导航快键防闪烁');
  assert.equal((html.match(/class="nav hm-rail-tab/g) || []).length, 4, '主导航轨必须严格为 4 个鸿蒙 Tab');

  const css = fs.readFileSync(path.join(repoRoot, 'apps/web/css/harmony-tablet.css'), 'utf8');
  assert.ok(css.includes('grid-template-columns: 88px'), '平板态必须使用 88px 侧边导航轨');
  assert.ok(css.includes('@media (max-width: 599px)'), '窄屏必须具备 <600px 底部四 Tab 回落断点');
  assert.ok(!/#(?:fff|ffffff)\b/i.test(css), 'harmony-tablet.css 不得硬编码 #fff/#ffffff');
  console.log('[PASS] 3. index.html 四 Tab 结构与 harmony-tablet.css 变量合规检查');
}

console.log('\n[ALL PASS] Phase 11 鸿蒙平板态 UI 回归测试全部通过');
