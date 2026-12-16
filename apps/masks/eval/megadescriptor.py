import hashlib
import sys

import timm
import torch

REVISION = "3ea58ff6c6195bc748bb86c111ff40c32bdddcba"
SIDE = 224


def main(target: str) -> None:
    model = timm.create_model(f"hf-hub:BVRA/MegaDescriptor-T-224@{REVISION}", pretrained=True)
    model.eval()
    sample = torch.zeros(1, 3, SIDE, SIDE)
    with torch.no_grad():
        length = model(sample).shape[-1]
    torch.onnx.export(
        model,
        sample,
        target,
        input_names=["pixel_values"],
        output_names=["embedding"],
        opset_version=17,
        dynamo=False,
    )
    with open(target, "rb") as made:
        digest = hashlib.sha256(made.read()).hexdigest()
    print(f"{target}: {length} values, SHA-256 {digest}")


if __name__ == "__main__":
    main(sys.argv[1])
