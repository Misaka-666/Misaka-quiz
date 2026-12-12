// 主题 Token 自检（纯 Node，无依赖）：
// 1) base 与 dark color.json 的 token 名集合完全一致（漏配 dark 值会静默退回浅色）
// 2) QuizWidgets 引用的每个 app.color.* 资源在两份 color.json 中都存在
// 3) pages/state 下不允许再出现未经许可的内联十六进制色（守卫暗色适配回归）
// 4) APP_VERSION_LABEL 与 AppScope/app.json5 versionName 一致
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { EyeCareColors, readThemeMode, ThemeMode } from '../../apps/harmony/entry/src/main/ets/state/QuizTheme.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const entry = join(root, 'apps', 'harmony', 'entry');
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
const colorNames = (p) => new Set(readJson(p).color.map((c) => c.name));

const baseNames = colorNames(join(entry, 'src', 'main', 'resources', 'base', 'element', 'color.json'));
const darkNames = colorNames(join(entry, 'src', 'main', 'resources', 'dark', 'element', 'color.json'));
assert.equal(darkNames.size, baseNames.size, 'dark token 数量应与 base 一致');
for (const name of baseNames) {
  assert.ok(darkNames.has(name), `dark/color.json 缺少 base token: ${name}`);
}

const widgets = readFileSync(join(entry, 'src', 'main', 'ets', 'pages', 'common', 'QuizWidgets.ets'), 'utf8');
const referenced = [...widgets.matchAll(/\$r\('app\.color\.([a-z_]+)'\)/g)].map((m) => m[1]);
assert.ok(referenced.length >= 20, `MisakaColors getter 应引用全部 token，实际 ${referenced.length}`);
for (const name of referenced) {
  assert.ok(baseNames.has(name), `QuizWidgets 引用的资源未定义: ${name}`);
  assert.ok(darkNames.has(name), `QuizWidgets 引用的资源缺 dark 值: ${name}`);
}

assert.equal(readThemeMode('', false), ThemeMode.Light);
assert.equal(readThemeMode('', true), ThemeMode.Dark);
assert.equal(readThemeMode('invalid', true), ThemeMode.Dark);
assert.equal(readThemeMode(ThemeMode.Light, true), ThemeMode.Light);
assert.equal(readThemeMode(ThemeMode.Dark, false), ThemeMode.Dark);
assert.equal(readThemeMode(ThemeMode.EyeCare, true), ThemeMode.EyeCare);

const eyeCareTokens = [...widgets.matchAll(/get (\w+)\(\): ResourceColor \{ return this\.paper \? EyeCareColors\.(\w+) :/g)];
assert.equal(eyeCareTokens.length, referenced.length + 2, '所有共享颜色都应接入护眼色');
for (const [, token, eyeCareToken] of eyeCareTokens) {
  assert.match(EyeCareColors[eyeCareToken], /^#[0-9A-F]{6}$/, `护眼主题色无效: ${token}`);
}

function luminance(hex) {
  const rgb = hex.slice(1).match(/../g).map((component) => {
    const value = parseInt(component, 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
}

for (const [front, back] of [
  ['TEXT', 'BG'], ['TEXT', 'CARD'], ['TEXT', 'MUTED'], ['TEXT', 'PRIMARY_SOFT'],
  ['TEXT_SUB', 'CARD'], ['TEXT_TERTIARY', 'BG'], ['PRIMARY', 'PRIMARY_SOFT'],
  ['GREEN', 'GREEN_SOFT'], ['RED', 'RED_SOFT'], ['AMBER', 'AMBER_SOFT'],
  ['ON_BRAND', 'PRIMARY'], ['ON_BRAND', 'ACTION'], ['ON_BRAND', 'GREEN'],
  ['ON_BRAND', 'RED'], ['ON_BRAND', 'AMBER'],
]) {
  const a = luminance(EyeCareColors[front]);
  const b = luminance(EyeCareColors[back]);
  const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  assert.ok(ratio >= 4.5, `护眼主题 ${front}/${back} 对比度 ${ratio.toFixed(2)}:1，须达到 4.5:1`);
}

// 开屏浮层复用 Android 品牌美术字固定色（作品的一部分，不随主题切换）——唯一允许的内联色
const ALLOWED_INLINE = new Set(['#1F5EA8', '#FF78AD', '#7C9ED6', '#FF6EA7', '#FFFFFF76']);
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      walk(p);
    } else if (p.endsWith('.ets')) {
      const text = readFileSync(p, 'utf8');
      const hits = [...text.matchAll(/'#[0-9A-Fa-f]{3,8}'/g)].map((m) => m[0].slice(1, -1));
      for (const hex of hits) {
        assert.ok(ALLOWED_INLINE.has(hex.toUpperCase()) && p.endsWith('Index.ets'),
          `${p} 存在未 token 化的内联色 '#${hex}'（应使用 MisakaColors 资源 Token）`);
      }
    }
  }
};
walk(join(entry, 'src', 'main', 'ets', 'pages'));
walk(join(entry, 'src', 'main', 'ets', 'state'));

const appJson5 = readFileSync(join(root, 'apps', 'harmony', 'AppScope', 'app.json5'), 'utf8');
const versionName = appJson5.match(/"versionName":\s*"([^"]+)"/)[1];
assert.ok(widgets.includes(`APP_VERSION_LABEL = 'v${versionName}'`),
  `APP_VERSION_LABEL 应与 app.json5 versionName(${versionName}) 一致`);

console.log(`theme-tokens ALL PASS（深浅色资源齐全，护眼配色、对比度、偏好兼容和版本一致性通过）`);
