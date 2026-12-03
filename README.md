# PromptDock — 语境自然补全 & AI 生图双语提示词桌面工作台

**PromptDock** 是一款面向高频 AI 对话与 AI 绘图的极简开源桌面工具（Electron 桌面端 + 本地 Web 端 + HTTP REST API）。专注于「输入任意半句话或草稿，顺着语境自然补全为可直接使用的提示词」，拒绝冗长八股模板与多余角色高帽。

---

## 核心特性

- **💬 文本模式（语境自然顺延）**
  - 顺着原话口吻自然补全，**严禁擅自添加“你是一位资深XX专家”角色设定**，不套用僵硬 `# Role` 八股外壳。
  - **100% 原样保留**你贴入的报错堆栈、代码片段或原文素材，支持 `精简顺延` / `深度细化` 两档分寸。
- **🎨 生图模式（双语独立双卡 + 快捷参数栏）**
  - 专为 **Flux / Gemini Nano Banana / GPT-Image / 即梦 Seedream / Qwen-Image** 等现代自然语言生图模型设计（摒弃 `8k, masterpiece` 标签堆砌）。
  - 围绕 **场景、前中远景背景、发饰、服装材质、景别与镜头光影** 五大维度展开细腻描写。
  - **可视化快捷参数栏**：支持一键点选画幅比例（`1:1` / `3:4` / `9:16` / `16:9` / `21:9` + `--ar` 尾缀开关）、风格、景别与光影。
  - **中英独立分卡编辑**：流式实时分栏显示【中文提示词】与【English Prompt】，支持各自改字、各自一键复制/粘贴上屏。
- **⚡ 内置本地离线小模型 + ☁ 云端 API 一键切换**
  - 软件内支持一键下载官方 **`llama.cpp Vulkan`** GPU 加速引擎与精选 1GB~3.5GB 轻量模型（推荐 **`Spark-X2.6-4B Q4_K_M`**，默认存放在 `%USERPROFILE%\.promptdock\models`），按需秒级唤醒至显存，闲置自动或一键释放显存。
  - 同时兼容 **Google AI Studio (Gemini)**、**DeepSeek**、**OpenAI**、**硅基流动** 与 **本地 Ollama**。
- **⏪ 微调「后悔药」& 🕒 自动历史记录**
  - 支持 `← 上一版 / 下一版 →` 随时撤回误改、换个说法或微调结果。
  - 后台自动保存最近 100 条输入与输出历史，支持搜索与一键完整还原。
- **⭐ 分类活模板库 & 📌 混合常驻桌面呼出**
  - 支持「文本 / 生图」分类、标签、JSON 导入导出，点击模板支持 `{{input}}` 拼接当前输入素材。
  - 全局快捷键 `Alt + Space` 随时呼出，支持自动提示带入剪贴板内容、**`📌 置顶常驻`** 开关与粘贴回原窗口。

---

## 安装与使用

### 方式一：直接下载 Windows 成品程序（推荐）
前往本仓库 **[Releases](../../releases)** 页面下载：
- **`PromptDock-Setup-1.0.0.exe`**：Windows 安装向导版（支持自定义安装路径、生成桌面与开始菜单快捷方式）
- **`PromptDock-Portable-1.0.0.exe`**：单文件免安装绿色便携版（双击即用）

> 首次打开后，可点击右上角切换到 **⚡ 本地模型** 在线一键安装加速引擎与权重，或点击 **☁ 云端 API** 填入你自己的 API Key 即可使用。

### 方式二：源码运行与打包构建

要求：`Node.js >= 20`

```bash
# 1. 安装依赖
npm install

# 2. 开发模式运行桌面端（或双击 启动桌面端.bat / 启动网页版.bat）
npm run dev:desktop

# 3. 打包生成 Windows 安装包与便携版 .exe（输出到 release/ 目录）
npm run dist:win
```

---

## 本地 HTTP API

PromptDock 启动后默认在 `http://127.0.0.1:3721` 提供本地接口，可供脚本、Raycast/Quicker/AutoHotkey 等外部工具直调：

```bash
curl -X POST "http://127.0.0.1:3721/api/complete?format=text" \
  -H "Content-Type: application/json" \
  -d "{\"text\":\"登录接口偶发报502，帮我排查\",\"depth\":\"concise\"}"
```

## License

[MIT](LICENSE)
