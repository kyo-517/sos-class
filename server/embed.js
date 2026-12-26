// CPU-only inference, entirely from packaged files. Match embed.py's 512-float
// normalized CLS vectors so existing indexes and the Python worker interoperate.
import { Tokenizer } from "@huggingface/tokenizers";
import * as ort from "onnxruntime-web";
import fs from "node:fs";
import { createInterface } from "node:readline";
ort.env.wasm.numThreads = 1;
const tokenizer = new Tokenizer(
  JSON.parse(fs.readFileSync(".local/bge/tokenizer.json", "utf8")),
  {},
);
const session = await ort.InferenceSession.create(
  fs.readFileSync(".local/bge/model_quantized.onnx"),
  { executionProviders: ["wasm"] },
);
for await (const line of createInterface({ input: process.stdin })) {
  try {
    const rows = JSON.parse(line).map((t) => {
      const { ids } = tokenizer.encode(t);
      return ids.length <= 256 ? ids : [...ids.slice(0, 255), ids.at(-1)];
    });
    const width = Math.max(...rows.map((r) => r.length));
    const tensor = (fn) =>
      new ort.Tensor(
        "int64",
        BigInt64Array.from(
          rows.flatMap((r) =>
            Array.from({ length: width }, (_, i) => BigInt(fn(r, i))),
          ),
        ),
        [rows.length, width],
      );
    const result = await session.run({
      input_ids: tensor((r, i) => r[i] ?? 0),
      attention_mask: tensor((r, i) => (i < r.length ? 1 : 0)),
      token_type_ids: tensor(() => 0),
    });
    const values = result[session.outputNames[0]].data;
    const vectors = rows.map((_, i) => {
      const v = values.slice(i * width * 512, i * width * 512 + 512);
      const norm = Math.hypot(...v) || 1;
      for (let j = 0; j < v.length; j++) v[j] /= norm;
      return Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString(
        "base64",
      );
    });
    console.log(JSON.stringify(vectors));
  } catch {
    console.log("null");
  }
}
