import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rename } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
const target = ".local/qwen.gguf";
const expected =
  "74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db";
async function hash(path) {
  const sha = createHash("sha256");
  for await (const chunk of createReadStream(path)) sha.update(chunk);
  return sha.digest("hex");
}
await mkdir(".local", { recursive: true });
if ((await hash(target).catch(() => "")) !== expected) {
  console.log("Downloading Qwen2.5 0.5B Instruct Q4_K_M (491 MB)");
  const response = await fetch(
    "https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/qwen2.5-0.5b-instruct-q4_k_m.gguf",
  );
  if (!response.ok || !response.body)
    throw Error("Model download failed: " + response.status);
  await pipeline(response.body, createWriteStream(target + ".part"));
  if ((await hash(target + ".part")) !== expected)
    throw Error("Unexpected checksum. The downloaded file was not activated.");
  await rename(target + ".part", target);
}
console.log("Verified Qwen model. Refresh Relay to enable local generation.");
