# Eason 的个人主页

在浏览器中打开「个人主页.html」即可离线预览。点击封面或「翻转唱片」查看目录，右上角可以播放合成的海浪声。

## 交给 AI 更新

把这个目录交给 AI，告诉它要替换哪些内容。举例来说，「用我发来的照片和文字替换《潮汐之间》，保留首页黑胶效果，同时更新离线文件」。请在正式公开前确认署名和简介，换掉示例项目、书目和文章。

## 项目结构

- 文字在 src/entries，每个 Markdown 文件对应一条记录，group 为 work、about、books 或 posts。文件名决定链接和顺序。
- 首页结构在 src/pages/index.astro，样式在 src/site.css，封面在 public/surf.webp。首页使用 AI 生成的虚构人物，视觉参考为 Flip Flap 的《The Queen is Dead》专辑 redesign，https://www.behance.net/gallery/176363945/-The-Queen-is-Deadredesign 。
- 已在 Node 26 下构建。开发时运行 npm ci 和 npm run dev。执行 npm run build 生成 dist，再运行 node offline.mjs ../个人主页.html 更新单文件预览。静态托管只需要 dist 中的文件。
