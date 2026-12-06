# 第三方代码与参考

本项目零依赖。下面列出借鉴或改写过的开源项目。只从 MIT / ISC / Apache-2.0 许可的项目复制或翻译代码，其余只借鉴思路。

| 项目 | 许可证 | 用在哪里 | 方式 |
|---|---|---|---|
| [Tracery](https://github.com/galaxykate/tracery)（Kate Compton） | Apache-2.0 | citystate/engine/emperor-grammar.js | 借鉴"符号→候选串、#符号# 递归展开"的语法造句思路，纯 JS 重写（去掉了英文专用修饰符） |
| [diplomacy_cicero](https://github.com/facebookresearch/diplomacy_cicero)（Meta） | 代码 MIT（模型权重 CC-BY-NC，未使用） | citystate/engine/emperor-voice.js、emperor.js | 借鉴"说的话与真实打算挂钩"、多对手策略下求最优应对的思路 |
| [OpenSpiel](https://github.com/google-deepmind/open_spiel)（DeepMind） | Apache-2.0 | citystate/engine/emperor.js | 借鉴信息集蒙特卡洛（对隐藏信息采样多个可能世界再推演）的思路 |
