# Continuous Mandarin voice

The model.int8.onnx and tokens.txt files are unmodified from the [k2-fsa / csukuangfj Mandarin streaming Zipformer CTC model](https://huggingface.co/csukuangfj/sherpa-onnx-streaming-zipformer-small-ctc-zh-int8-2025-04-01). See [Apache License 2.0](Apache.txt). The model SHA-256 is 68c9c943840f7d9cf3e8a4970ba50f404feb5277f611fa82b7e72267786fa84a.

The three ort runtime files are from [Microsoft ONNX Runtime Web 1.22.0](https://www.npmjs.com/package/onnxruntime-web/v/1.22.0) and distributed under the [MIT license](ort-LICENSE). See [third-party notices](ort-ThirdPartyNotices.txt).

The app uses 80-bin log mel features, byte-BPE range mapping compatible with [Icefall](https://github.com/k2-fsa/icefall/blob/master/icefall/byte_utils.py), and greedy CTC decoding. Only the recognizer runs in the audio worker. The conversation module creates the reply. System speech synthesis reads it aloud.
