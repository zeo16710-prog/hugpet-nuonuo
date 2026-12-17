# 诺诺的本机中文语音

本目录使用 [MeloTTS](https://github.com/myshell-ai/MeloTTS) 的 [中英双语 VITS 导出文件](https://huggingface.co/csukuangfj/vits-melo-tts-zh_en/tree/a0d5c6a264c0ef92d70d8661d8cc502d79627cd6)。原许可见 [LICENSE](LICENSE)。推理运行时和中文识别的许可见 [上级说明](../NOTICE.md)。

- model.int8.onnx 的 SHA-256 为 `f085f5079e05f039b800aeb542f5253c26a303211b0c6465d0d9387977855a63`。
- mandarin.json 从同一版本的 lexicon.txt 和 tokens.txt 提取中文读音并转换为编号。mandarin.mjs 处理分句、常见多音字和变调，面向普通话。少见人名、混合外语和数字可能读错或略过。
- clips 中的 WAV 是用该模型预先合成的通用回复。没有用用户录音训练或克隆声音。三种说话风格共用同一底声。短应答沿用 App 原声库。
- 浏览器按需请求固定的音频资源或模型文件。合成在本机进行，句子不会发给语音合成服务。新句的音频只在内存中留作重播。
