const HUB = 'https://huggingface.co';
const EDGETAM = `${HUB}/onnx-community/EdgeTAM-ONNX/resolve/9c77c7bff7fd0f3079585fa17af7f730ddc531ed/onnx`;
const DINOV2 = `${HUB}/onnx-community/dinov2-small/resolve/8b1f705a3a7f6f062f6bdd21986c1583d3ef105d/onnx`;

export const PINNED = [
  {
    file: 'vision_encoder.onnx',
    url: `${EDGETAM}/vision_encoder.onnx`,
    sha256: 'ed068218eba96760fe02d04ce899c449660ac813a088d80ed7f42c8bb01e7cec',
  },
  {
    file: 'vision_encoder.onnx_data',
    url: `${EDGETAM}/vision_encoder.onnx_data`,
    sha256: '21e75dba7077dfcb53e8c9a6e99977156f2240ff3f1f9cddc43d66aa1ecb528e',
  },
  {
    file: 'prompt_encoder_mask_decoder.onnx',
    url: `${EDGETAM}/prompt_encoder_mask_decoder.onnx`,
    sha256: 'd3668299ec3edf70fbb139ec642b54bf3d4be453fd1b688a6b5938e0856fe546',
  },
  {
    file: 'prompt_encoder_mask_decoder.onnx_data',
    url: `${EDGETAM}/prompt_encoder_mask_decoder.onnx_data`,
    sha256: 'dfa2125e30d08d388732f20c18fb63ab0f0f590cd270eb307f0c2b65919d1be8',
  },
  {
    file: 'dinov2_small_int8.onnx',
    url: `${DINOV2}/model_quantized.onnx`,
    sha256: 'c179f8f7f592449c4c1bca4cd124a7538021428c5ffb89afde9503935b197efb',
  },
];
