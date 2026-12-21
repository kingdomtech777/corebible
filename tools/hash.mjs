import { createHash } from "node:crypto";

export function sha256(bytes) {
  return new Uint8Array(createHash("sha256").update(bytes).digest());
}

export function sha256Hex(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}
