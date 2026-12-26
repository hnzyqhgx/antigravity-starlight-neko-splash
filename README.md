# Antigravity Starlight Neko Splash

> 面向 Windows 桌面端 **Google Antigravity** 的定制星光猫娘开场动画启动器 —— 无边框透明窗口、1:1 窗口尺寸自动贴合、四阶段紫粉星空演绎、独立悬浮手绘小装饰、甜美元气少女语音与三语片尾问候，播放结束后柔焦溶出并无缝切入主界面。

<p align="center">
  <img src="docs/preview.png" width="820" alt="Antigravity Starlight Neko Splash Preview" />
</p>

## 核心特性

- **四阶段定制星夜演绎（约 14.2 秒）**：
  1. **紫粉异瞳星芒点亮**：深空暗夜中亮起角色专属紫粉-琥珀金渐变 Gemini 内凹四芒星核心。
  2. **三轮星波扩星与 1:1 发饰锁点**：三道同心光波依次唤醒 1,070 颗角色专属四色星辰（熏衣草蓝紫、甜樱玫粉、琥珀蜜金、珍珠星光白），主四芒星随波纹旋转 `+90° × 3` 并精准飞跃锁定至角色发间大四芒星发饰坐标。
  3. **紫金荧光线稿径向浮现**：以发饰大四芒星为圆心，实时提取 Scharr 精细边缘并以紫粉-香槟金荧光线稿径向羽化绘出角色。
  4. **角色全彩绽放与 9 枚独立浮动手绘贴纸**：高清透明角色主体轻盈浮空呼吸，周围 9 枚从原画分离的小鱼干、星星、双音符、爱心与感叹号各自独立悬浮摇摆；叠加发饰四芒星、三连小星、胸前星徽与双异瞳周期性流光微闪。
- **双语语音字幕与三语竖排片尾**：
  - 搭配清甜元气少女语音（含 Web Audio 星空空气感轻混响）与中英双语字幕。
  - 片尾支持按系统时间自动切换问候语，并在下方竖排呈现 `HELLO, WORLD` / `你好，世界` / `こんにちは、世界`。
- **零侵入且完全可逆**：
  - 不修改 `Antigravity.exe` 主程序，自动对齐冷/热启动的 Antigravity 窗口位置与大小；支持 `ESC` 或双击（启动 2 秒后防误触）随时跳过；提供一键安装与一键还原快捷方式脚本。

## 环境要求

- Windows 10 / 11 (x64)
- Node.js 18+
- Windows 自带 `.NET Framework 4.x` 编译器（`C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe`）

## 快速开始

```powershell
# 1. 安装依赖
npm.cmd install

# 2. 编译窗口位置追踪器
npm.cmd run build:tracker

# 3. 创建本地配置
Copy-Item config.example.json config.json

# 4. 自检与预览运行
npm.cmd run smoke
npm.cmd start
```

## 应用到桌面与开始菜单快捷方式

```powershell
# 将桌面与开始菜单的 Antigravity 快捷方式切换为启动动画版（自动备份原快捷方式并加只读保护，防止 Antigravity 启动时覆盖）
powershell -NoProfile -ExecutionPolicy Bypass -File ".\scripts\install-shortcut.ps1"

# 如需随时恢复原始 Antigravity 快捷方式（自动解除只读保护并还原）
powershell -NoProfile -ExecutionPolicy Bypass -File ".\scripts\restore-shortcut.ps1"
```

> 提示：
> - 安装脚本会自动为更新后的 `.lnk` 快捷方式加上只读属性，防止 Antigravity 后台自动将开始菜单快捷方式重写回原版程序。
> - 如果此前已将 Antigravity 固定到 Windows 任务栏，请在执行安装脚本后取消固定旧任务栏图标，再把桌面上的 `Antigravity` 快捷方式重新固定到任务栏。

## 个性化配置（`config.json`）

```json
{
  "targetExe": "%LOCALAPPDATA%\\Programs\\antigravity\\Antigravity.exe",
  "targetArgs": ["--remote-debugging-port=0"],
  "targetProcess": "Antigravity",
  "windowStatePath": "%APPDATA%\\Antigravity\\window_state.json",
  "userName": "Starfarer",
  "introVolume": 0.5,
  "collapseSidebarOnStart": true
}
```

- `userName`：片尾时间问候中的称呼（中英文均可）。
- `introVolume`：整体音量（`0.0` ~ `1.0`）。
- `collapseSidebarOnStart`：是否在冷启动进入 Antigravity 后自动发送 `Ctrl + B` 收起左侧边栏（默认 `true`，仅在确认前台窗口为 Antigravity 时触发；热启动重播动画不触发）。
- 如需重新定制语音音色，可使用 Python 安装 `edge-tts` 后按需修改并运行 `scripts/generate-voice.py`。

## 目录结构

```text
├── assets/
│   ├── charms/               # 9 枚独立分离的手绘悬浮小装饰（小鱼干/星星/音符/爱心/感叹号）
│   ├── character_main.png    # 透明背景高清猫娘角色主体
│   ├── character_meta.json   # 发饰四芒星锚点、高光点与贴纸浮动参数
│   ├── sfx_intro.wav         # 开场星辉音效
│   ├── sfx_transition.wav    # 收尾过渡音效
│   ├── voice_1.mp3           # 第一段语音
│   └── voice_2.mp3           # 第二段语音
├── docs/preview.png          # 实机运行预览图
├── native/win-tracker.cs     # Windows 窗口几何追踪与无痕置顶工具源码
├── scripts/                  # 快捷方式安装/还原与语音合成脚本
├── src/                      # Electron 主进程与 Canvas 四阶段动画渲染源码
├── config.example.json       # 默认配置模板
└── launch.vbs                # 无黑框静默启动脚本
```

## 致谢

- 窗口追踪壳与启动器基础架构参考并致谢 [BlueEmpty/antigravity-splash-launcher](https://github.com/BlueEmpty/antigravity-splash-launcher)。
- 本项目仅作个人桌面美化与学习交流用途。
