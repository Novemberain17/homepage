# Eason 的个人主页

在浏览器中打开「个人主页.html」即可离线预览。点击封面或「翻转唱片」查看目录，点击黑胶唱片本体或右上角按钮可播放合成海浪声，也可以切换「日间 / 阴翳」视觉模式。

## 交互与快捷键

- `F`：在首页翻转唱片（Side A / Side B）
- `M`：播放 / 关闭粉红噪声海浪声（带淡入淡出）
- `D`：切换「日间 / 阴翳」听音主题（状态自动记忆）
- `←` / `→`：在条目详情页切换同栏目上一篇 / 下一篇
- `Esc`：合上唱片或返回上一级目录

## 交给 AI 更新

把这个目录交给 AI，告诉它要替换哪些内容。举例来说，「用我发来的照片和文字替换《潮汐之间》，保留首页黑胶效果，同时更新离线文件」。请在正式公开前确认署名和简介，换掉示例项目、书目和文章。

## 项目结构

- 文字在 `src/entries`，每个 Markdown 文件对应一条记录，`group` 为 `work`、`about`、`books` 或 `posts`。文件名决定链接和顺序。
- 书架（`group: books`）支持同时陈列书籍（`kind: book`，2:3 竖版封面）与专辑（`kind: album`，1:1 方版封套）。把封面图放进 `public/covers/`，在条目顶部写上 `cover: ./covers/你的图片.jpg` 即可自动展示，打包离线 HTML 时也会自动内联。
- 首页结构在 `src/pages/index.astro`，样式在 `src/site.css`，封面在 `public/surf.webp`。首页使用 AI 生成的虚构人物，视觉参考为 Flip Flap 的《The Queen is Dead》专辑 redesign，https://www.behance.net/gallery/176363945/-The-Queen-is-Deadredesign 。
- 已在 Node 26 下构建。开发时运行 `npm ci` 和 `npm run dev`。执行 `npm run build` 生成 `dist`，再运行 `node offline.mjs ../个人主页.html` 更新单文件预览。静态托管只需要 `dist` 中的文件。
