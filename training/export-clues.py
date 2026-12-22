"""Turn the trained clue finder into one 8-bit ONNX file for the browser.

Usage: python training/export-clues.py MODEL_DIR [--bits 8]
Writes MODEL_DIR/browser/clues.onnx, tokenizer.json, tokenizer_config.json and labels.json.
Only the weights are stored on 8 bits (one scale per block of 32 numbers); the browser multiplies them as whole numbers, which is faster.
"""

import argparse
import json
import os
import shutil
import warnings
from pathlib import Path

os.environ["USE_HUB_KERNELS"] = "0"
warnings.filterwarnings("ignore")

import numpy as np
import onnx
import torch
from onnx import helper, numpy_helper
from transformers import AutoModelForTokenClassification

parser = argparse.ArgumentParser()
parser.add_argument("folder", type=Path)
parser.add_argument("--bits", type=int, default=8, choices=[4, 8])
args = parser.parse_args()
BLOCK = 32
out = args.folder / "browser"
out.mkdir(exist_ok=True)
model = AutoModelForTokenClassification.from_pretrained(args.folder, dtype=torch.float32, attn_implementation="eager").eval()


class Chances(torch.nn.Module):
    """Gives directly the chance of each label for each token."""

    def __init__(self, inner):
        super().__init__()
        self.inner = inner

    def forward(self, input_ids, attention_mask):
        return self.inner(input_ids=input_ids, attention_mask=attention_mask).logits.softmax(-1)


ids = torch.randint(5, 5000, (1, 40))
length = torch.export.Dim("length", min=2, max=2048)
program = torch.onnx.export(Chances(model), (ids, torch.ones_like(ids)), dynamo=True, opset_version=20, input_names=["input_ids", "attention_mask"], output_names=["chances"],
    dynamic_shapes={"input_ids": {1: length}, "attention_mask": {1: length}}, verbose=False)
program.optimize()
graph_model = program.model_proto
graph = graph_model.graph
weights = {t.name: t for t in graph.initializer}
used = {}
for node in graph.node:
    for name in node.input:
        used[name] = used.get(name, 0) + 1


def blocks(matrix):
    """Rows cut in blocks of 32, each stored as whole numbers with its own scale."""
    rows, columns = matrix.shape
    count = -(-columns // BLOCK)
    padded = np.zeros((rows, count * BLOCK), np.float32)
    padded[:, :columns] = matrix
    padded = padded.reshape(rows, count, BLOCK)
    middle = 1 << (args.bits - 1)
    scale = np.abs(padded).max(-1) / (middle - 1)
    scale[scale == 0] = 1
    whole = np.clip(np.round(padded / scale[..., None]) + middle, 0, 2 * middle - 1).astype(np.uint8)
    if args.bits == 4:
        whole = whole[..., 0::2] | (whole[..., 1::2] << 4)
    return whole, scale.astype(np.float32).reshape(-1)


nodes, added, dropped = [], [], set()
for node in graph.node:
    big = next((i for i, n in enumerate(node.input) if n in weights and len(weights[n].dims) == 2 and min(weights[n].dims) > 16 and used[n] == 1), None)
    if big is None or not ((node.op_type == "MatMul" and big == 1) or (node.op_type == "Gemm" and big == 1) or (node.op_type == "Gather" and big == 0)):
        nodes.append(node)
        continue
    name = node.input[big]
    matrix = numpy_helper.to_array(weights[name]).astype(np.float32)
    dropped.add(name)
    if node.op_type == "Gather":  # the word table: one scale per word
        scale = np.abs(matrix).max(1, keepdims=True) / 127
        scale[scale == 0] = 1
        added += [numpy_helper.from_array(np.round(matrix / scale).astype(np.int8), name + "_w"), numpy_helper.from_array(scale.astype(np.float32), name + "_s")]
        nodes += [helper.make_node("Gather", [name + "_w", node.input[1]], [name + "_a"], axis=0), helper.make_node("Cast", [name + "_a"], [name + "_b"], to=onnx.TensorProto.FLOAT),
            helper.make_node("Gather", [name + "_s", node.input[1]], [name + "_c"], axis=0), helper.make_node("Mul", [name + "_b", name + "_c"], list(node.output))]
        continue
    if node.op_type == "Gemm":
        kinds = {a.name: helper.get_attribute_value(a) for a in node.attribute}
        assert kinds.get("alpha", 1) == 1 and kinds.get("beta", 1) == 1 and not kinds.get("transA", 0)
        matrix = matrix if kinds.get("transB", 0) else matrix.T
    else:
        matrix = matrix.T
    whole, scale = blocks(matrix)
    added += [numpy_helper.from_array(whole, name + "_w"), numpy_helper.from_array(scale, name + "_s")]
    plain = node.output[0] + "_m" if node.op_type == "Gemm" and len(node.input) == 3 else node.output[0]
    nodes.append(helper.make_node("MatMulNBits", [node.input[0], name + "_w", name + "_s"], [plain], domain="com.microsoft", K=matrix.shape[1], N=matrix.shape[0], bits=args.bits, block_size=BLOCK, accuracy_level=4))
    if plain != node.output[0]:
        nodes.append(helper.make_node("Add", [plain, node.input[2]], list(node.output)))

kept = [t for t in graph.initializer if t.name not in dropped]
del graph.node[:], graph.initializer[:], graph.value_info[:]
graph.node.extend(nodes)
graph.initializer.extend(kept + added)
if not any(o.domain == "com.microsoft" for o in graph_model.opset_import):
    graph_model.opset_import.append(helper.make_opsetid("com.microsoft", 1))
onnx.save(graph_model, out / "clues.onnx")
json.dump([model.config.id2label[i] for i in range(model.config.num_labels)], open(out / "labels.json", "w"))
for name in ("tokenizer.json", "tokenizer_config.json"):
    shutil.copy(args.folder / name, out / name)
print(len(dropped), "tables on", args.bits, "bits,", round((out / "clues.onnx").stat().st_size / 1e6), "MB")
