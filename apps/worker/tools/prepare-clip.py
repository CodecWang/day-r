"""Export the two local Chinese-CLIP checkpoints and prepare fixed text inputs."""

import json
from pathlib import Path

import cn_clip.clip as clip
import onnxruntime as ort
import torch
from onnxruntime.quantization import QuantType, quantize_dynamic
from tokenizers import Tokenizer


class Encoder(torch.nn.Module):
    def __init__(self, model, image):
        super().__init__()
        self.model = model
        self.image = image

    def forward(self, x):
        return self.model.encode_image(x) if self.image else self.model.encode_text(x)


torch.set_num_threads(1)
torch.manual_seed(0)
queries = Path("queries.txt").read_text().splitlines()
tokens = clip.tokenize(queries)
Path("cn.json").write_text(json.dumps(tokens.tolist()))
tokenizer = Tokenizer.from_file("tokenizer.json")
Path("sig.json").write_text(json.dumps([tokenizer.encode(q).ids for q in queries]))

for name, vision, text in [
    ("rn", "RN50", "RBT3-chinese"),
    ("vit", "ViT-B-16", "RoBERTa-wwm-ext-base-chinese"),
]:
    model, _ = clip.load_from_name(
        f"{name}.pt", device="cpu", vision_model_name=vision,
        text_model_name=text, input_resolution=224,
    )
    for side, sample in [("image", torch.randn(1, 3, 224, 224)), ("text", tokens[:1])]:
        encoder = Encoder(model, side == "image").eval()
        path = f"{name}-{side}.onnx"
        with torch.no_grad():
            torch.onnx.export(encoder, sample, path, opset_version=17, dynamo=False)
            session = ort.InferenceSession(path, providers=["CPUExecutionProvider"])
            result = session.run(None, {session.get_inputs()[0].name: sample.numpy()})[0]
            torch.testing.assert_close(torch.from_numpy(result), encoder(sample), atol=1e-4, rtol=1e-3)
            del session
        if name == "vit":
            quantize_dynamic(path, f"int8-{side}.onnx", weight_type=QuantType.QInt8,
                             op_types_to_quantize=["MatMul", "Gemm"])
