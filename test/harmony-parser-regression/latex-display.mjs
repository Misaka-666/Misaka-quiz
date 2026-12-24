import assert from 'node:assert/strict';
import {
  formatBareLatexDisplay,
  formatLatexDisplay,
  formatLatexMathExpr,
  matchInlineMathAt
} from '../../apps/harmony/entry/src/main/ets/state/LatexDisplayFormatter.ts';

// 1. 截图实景用例（统计学 / 医学高频表达）
assert.equal(formatLatexDisplay('Pearson积矩相关系数 ($r$)：检验总体相关系数 $\\rho=0$，自由度 $\\nu=n-2$，查 $r$ 界值表。'),
  'Pearson积矩相关系数 (r)：检验总体相关系数 ρ=0，自由度 ν=n-2，查 r 界值表。');
assert.equal(formatLatexDisplay('皮尔逊 $\\chi^2$ 检验用于计数资料。'), '皮尔逊 χ² 检验用于计数资料。');
assert.equal(formatLatexDisplay('单样本 $r$ 与 0 比较，两个相关系数比较。'), '单样本 r 与 0 比较，两个相关系数比较。');
assert.equal(
  formatLatexDisplay('你问的 A 应该是指题干里的 $\\alpha$（阿尔法）。$P$ 和 $\\alpha$，$\\alpha=0.05$，$r=0.39$，本题 $P<0.01$。'),
  '你问的 A 应该是指题干里的 α（阿尔法）。P 和 α，α=0.05，r=0.39，本题 P<0.01。'
);
assert.equal(formatLatexDisplay('1. $P < \\alpha$（如本题 $0.01 < 0.05$）；2. $P > \\alpha$。'),
  '1. P < α（如本题 0.01 < 0.05）；2. P > α。');

// 2. 完整希腊字母与命令前缀防碰撞
assert.equal(formatLatexMathExpr('\\le \\leq \\leftarrow \\in \\infty \\int \\ge \\geq'), '≤ ≤ ← ∈ ∞ ∫ ≥ ≥');
assert.equal(formatLatexMathExpr('\\alpha + \\beta + \\gamma + \\delta + \\varepsilon + \\theta + \\lambda + \\mu + \\sigma + \\omega + \\Delta + \\Omega'),
  'α + β + γ + δ + ε + θ + λ + μ + σ + ω + Δ + Ω');
assert.equal(formatLatexMathExpr('\\not= \\not\\in \\not\\subset'), '≠ ∉ ⊄');

// 3. 重音、分式、根式、二项式、字体与函数
assert.equal(formatLatexMathExpr('\\bar{x} \\pm s, \\hat{p}, \\tilde{y}, \\vec{a}'), 'x̄ ± s, p̂, ỹ, a⃗');
assert.equal(formatLatexMathExpr('\\bar x + \\hat p'), 'x̄ + p̂');
assert.equal(formatLatexMathExpr('\\frac{a+b}{c}, \\dfrac12, \\tfrac{\\chi^2}{n-1}'), '(a+b)/c, 1/2, χ²/(n-1)');
assert.equal(formatLatexMathExpr('\\sqrt{n-2} + \\sqrt[3]{8} + \\binom{n}{k}'), '√(n-2) + ∛(8) + C(n, k)');
assert.equal(formatLatexMathExpr('x \\in \\mathbb{R}, \\text{且 } H_0: \\mu_1 = \\mu_2'), 'x ∈ ℝ, 且 H₀: μ₁ = μ₂');
assert.equal(formatLatexMathExpr('90^\\circ, 10^{-3}, t_{\\alpha/2,\\nu}, e^{-x^2}'), '90°, 10⁻³, t_(α/2,ν), e^(-x²)');
assert.equal(formatLatexMathExpr('\\left\\{ 1, 2 \\right\\} \\left. x \\right|'), '{1, 2} x |');

// 4. 环境（cases / aligned / pmatrix / bmatrix）
assert.equal(
  formatLatexMathExpr('\\begin{cases} x^2, & x \\ge 0 \\\\ -x, & x < 0 \\end{cases}'),
  'x²（x ≥ 0）；-x（x < 0）'
);
assert.equal(
  formatLatexMathExpr('\\begin{aligned} y &= a + bx \\\\ &= 1 + 2x \\end{aligned}'),
  'y = a + bx\n= 1 + 2x'
);
assert.equal(formatLatexMathExpr('\\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix}'), '(1, 2; 3, 4)');

// 5. 定界符 \\(...\\) \\[...\\] $$...$$
assert.equal(formatLatexDisplay('公式 \\(\\alpha + \\beta\\) 与 \\[\\frac{1}{2}\\] 以及 $$\\sum_{i=1}^{n} x_i$$'),
  '公式 α + β 与 1/2 以及 ∑ᵢ₌₁ⁿ xᵢ');

// 6. 防误伤守卫：货币金额、转义美元符、行内代码、snake_case
assert.equal(formatLatexDisplay('原价 $50 到 $100，折后 $50-$100，税费 \\$100。'),
  '原价 $50 到 $100，折后 $50-$100，税费 $100。');
assert.equal(formatLatexDisplay('请不要替换代码 `$\\alpha$` 和变量 user_name 与 test_1_ok，但允许 H_0 和 x^2。'),
  '请不要替换代码 `$\\alpha$` 和变量 user_name 与 test_1_ok，但允许 H₀ 和 x²。');
assert.equal(formatBareLatexDisplay('user_id = 1, x^{2} + \\alpha, H_0, 10^-3'),
  'user_id = 1, x² + α, H₀, 10^-3');

// 7. matchInlineMathAt 边界检查
assert.equal(matchInlineMathAt('价格 $50 到 $100', 3), null);
assert.deepEqual(matchInlineMathAt('设 $r=0.39$ 成立', 2), { start: 2, end: 10, content: 'r=0.39', display: false });
assert.deepEqual(matchInlineMathAt('转义 \\$r$ 不匹配', 4), null);

console.log('LaTeX display formatter regression passed');
