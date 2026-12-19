"""Install fixed-shape Chinese-CLIP RN50 CPU encoders from a verified checkpoint."""

import argparse
import hashlib
import shutil
import tempfile
import urllib.request
from pathlib import Path

import cn_clip.clip as clip
import torch
from cn_clip.clip.bert_tokenizer import default_vocab


URL = ("https://huggingface.co/OFA-Sys/chinese-clip-rn50/resolve/"
       "717ba215769231e53b9b7c6b9d329b9cc5944418/clip_cn_rn50.pt")
SHA256 = "b196ee3ee528b70be1158ab1aafb1d2f1c801ad2d9ffb3bae31b0d305f82fc88"
EXPECTED = {
    "image.onnx": "4344ea5b94096c3719f2987e22463b724688a42b45643cfffd9fe3697c0e7123",
    "text.onnx": "3e83740a05a9ce46f5b106c016f17bea6392a8780afa46b2f72aa91a8eca7731",
    "vocab.txt": "45bbac6b341c319adc98a532532882e91a9cefc0329aa57bac9ae761c27b291c",
}


def digest(path):
    with path.open("rb") as source:
        return hashlib.file_digest(source, "sha256").hexdigest()


class Encoder(torch.nn.Module):
    def __init__(self, model, side):
        super().__init__()
        self.model = model
        self.side = side

    def forward(self, x):
        if self.side == "image":
            return self.model.encode_image(x)
        return self.model.encode_text(x)


@torch.no_grad()
def export(checkpoint, staging):
    if digest(checkpoint) != SHA256:
        raise ValueError("Unexpected Chinese-CLIP RN50 checkpoint SHA-256")
    torch.set_num_threads(1)
    torch.manual_seed(0)
    model, _ = clip.load_from_name(
        str(checkpoint), device="cpu", vision_model_name="RN50",
        text_model_name="RBT3-chinese", input_resolution=224,
    )
    shutil.copyfile(default_vocab(), staging / "vocab.txt")
    for side, sample in [("image", torch.randn(1, 3, 224, 224)), ("text", clip.tokenize("猫"))]:
        torch.onnx.export(
            Encoder(model, side).eval(), sample, staging / f"{side}.onnx",
            input_names=["input"], output_names=["embedding"],
            opset_version=17, dynamo=False, do_constant_folding=False,
        )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("models", type=Path)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--checkpoint", type=Path)
    source.add_argument("--download", action="store_true")
    args = parser.parse_args()
    target = args.models / "chinese-clip-rn50"
    target.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=target) as directory:
        staging = Path(directory)
        checkpoint = args.checkpoint
        if args.download:
            checkpoint = staging / "rn50.pt"
            with urllib.request.urlopen(URL, timeout=120) as response, checkpoint.open("wb") as out:
                shutil.copyfileobj(response, out)
        export(checkpoint, staging)
        for name, expected in EXPECTED.items():
            if digest(staging / name) != expected:
                raise ValueError(f"Unexpected {name} SHA-256; check exporter versions")
        for name in EXPECTED:
            (staging / name).replace(target / name)
    print(f"Installed Chinese-CLIP RN50 in {target}")


if __name__ == "__main__":
    main()
