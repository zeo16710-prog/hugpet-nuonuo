# 诺诺的本机中文语音

本目录使用 [MeloTTS](https://github.com/myshell-ai/MeloTTS) 的 [中英双语 VITS 导出文件](https://huggingface.co/csukuangfj/vits-melo-tts-zh_en/tree/a0d5c6a264c0ef92d70d8661d8cc502d79627cd6)。原许可见 [LICENSE](LICENSE)。推理运行时和中文识别的许可见 [上级说明](../NOTICE.md)。

- model.int8.onnx 的 SHA-256 为 `f085f5079e05f039b800aeb542f5253c26a303211b0c6465d0d9387977855a63`。
- mandarin.json 从同一版本的 lexicon.txt 和 tokens.txt 提取中文读音并转换为编号。mandarin.mjs 处理分句、常见多音字和变调，面向普通话。少见人名、混合外语和数字可能读错或略过。
- clips 中的 WAV 是用该模型预先合成的通用回复。原模型留作生成预制语音的资源，聊天不再下载该文件。
- 实时生成新句使用 [Icefall AISHELL-3 VITS](https://huggingface.co/csukuangfj/icefall-tts-aishell3-vits-low-2024-04-06/blob/main/exp/vits-epoch-960.onnx)，作者 k2-fsa，沿用 [Apache 2.0](../Apache.txt)。quick-zh.onnx 是未改动的权重，SHA-256 为 `5511d651b7840c0a93a6bbfd4afd070a2c7f39ca1ec3ff2ecd73191519bbb852`。quick-phones.mjs 将上面的中文读音映射到这套音素表。模型采样率 8 kHz，临时生成的句子会比预制语音窄一些。
- 短应答沿用所选原声库。三种整句说话风格分别设置音高、节奏、明暗和停顿。预制与实时合成使用不同底声，没有用用户录音训练或克隆声音。
- 获得麦克风权限并成功开麦后，网页会预先准备实时合成所需资源。浏览器指示节省流量时改为按需加载。轻点玩偶只取短录音和预制语音。合成在本机进行，句子不会发给语音合成服务。新句的音频只在内存中留作重播。
