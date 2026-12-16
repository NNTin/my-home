const MEDIAPIPE = 'https://storage.googleapis.com/mediapipe-models/image_embedder';

export const MEGADESCRIPTOR = 'megadescriptor_t224.onnx';

export const EVAL_PINNED = [
  {
    name: 'mediapipe-mobilenet-v3-small',
    file: 'mobilenet_v3_small.tflite',
    url: `${MEDIAPIPE}/mobilenet_v3_small/float32/1/mobilenet_v3_small.tflite`,
    sha256: 'bbbb4c51a55a53905af1daec995ca1aae355046f8839bb8c9f5ce9271394bc40',
  },
  {
    name: 'mediapipe-mobilenet-v3-large',
    file: 'mobilenet_v3_large.tflite',
    url: `${MEDIAPIPE}/mobilenet_v3_large/float32/1/mobilenet_v3_large.tflite`,
    sha256: '11af3c560dfeed7737cb4c03c23bf52a8403020784192d4dea0b74862a12828d',
  },
] as const;
