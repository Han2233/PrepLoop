# ADR-0007 在本地提取项目资料的文字并保留原文件

- 状态：已接受
- 日期：2026-11-21
- 相关：M2-01、[数据模型](../data-model.md)、[输入范围 Q9](../open-questions.md)

## 背景

准备项目需要保存粘贴的正文，也需要接受 PDF 和 DOCX。后续准备清单和面试会引用用户当时使用的确切版本。组员在 Windows 和 macOS 开发，部署环境使用 Linux。

## 决定

PDF 使用与项目最低 Node 版本兼容的 Mozilla PDF.js，在服务端逐页提取文字。中文字符映射从本地包加载。DOCX 使用 yauzl 定位并限量解压包内声明的 Word 正文，再由 saxes 读取段落、文本、制表符和换行。资料提取在服务器本机完成。[PDF.js](https://github.com/mozilla/pdf.js) · [yauzl](https://github.com/thejoshwolfe/yauzl) · [saxes](https://github.com/lddubeau/saxes)

上传原件使用现有私有文件存储，数据库将其关联到提取出的正文版本。更新正文时追加版本，历史版本保留当时的原文件。下载复用媒体接口的会话鉴权。

## 考虑过的其他方案

Poppler 等系统工具也能提取 PDF 文字，需要分别配置开发机和容器。云文档解析服务会把候选人资料传给另一家服务商，并增加网络和账户依赖。

## 影响

文件上限为 5 MiB，正文上限为 10 万个字符。PDF 最多处理 150 页，DOCX 正文 XML 解压上限为 4 MiB。文档版式由原文件保留，页面展示提取的文字。没有文字层的文件提示用户粘贴，密码保护或损坏的文件提示重新选择。中文 PDF 和 DOCX 测试使用虚构的短文档。
