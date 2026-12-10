# 12-10：OpenRouter 的两个免费模型 Muse Ember 1.1 对照 Nemotron，后台补齐评测成绩（分支 `eval/muse-vs-nemotron`）

## 为什么做

- OpenRouter 新出了免费的 Muse Ember 1.1。线上第二个模型（Gemini 出错时轮到的）是 Nemotron 3.5 Super，想知道换不换。
- 仓库主人要求测评成绩都放进后台。对了一遍 RESULTS.md 和后台“测试和评测”页，12-04 的模型路由对照和 12-06 的 blind-v1 盲测没进后台。

## 改了什么

- 用微调三个模型时的六套题（intake-v1、holdout-v1、holdout-v2、regional-v1、hard-v3、compare-v1）真模型跑两个模型，代码不动。成绩：
  - 准确率差不多：单句四套 149/152 对 148/152，hard-v3 都是 31/50，compare-v1 Nemotron 多对 2 段；
  - Muse 快 3–4 倍，但更爱多说原话里没有的东西。
  - 详见 `copilot/eval/RESULTS.md` 最后一节。
- `copilot/eval/recordings/`：
  - Muse 六套的录音；
  - Nemotron 五套新录音；
  - Nemotron 的 regional-v1 用现在的代码重录（原来是 10-28 的，没有门禁用它）。
- `src/data/eval-history.ts`：后台历次评测补上三轮：
  - 12-04 每一步用哪个模型（soft-v1，成本、质量、速度）；
  - 12-06 blind-v1 100 道盲测；
  - 12-10 这次对照。
- 线上的模型顺序没改。

## 没做的

- 把 OpenRouter 那一格换成 Muse、Nemotron 往后挪：等演示完、仓库主人定了再改 `providers.py`。
- 两个模型都错的那些（怀孕和火山气体、园里吃饭、签证、蚊子、“my son has asthma”记错同行的人、“nothing too packed”、提问时重印行程、DC 的机场）是代码和资料的事，这次没修。
