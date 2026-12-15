import {
  randomBytes,
  createHash,
  scrypt as rawScrypt,
  timingSafeEqual,
  createHmac,
} from "node:crypto";
import { promisify } from "node:util";
const scrypt = promisify(rawScrypt);
export const hash = (v) => createHash("sha256").update(v).digest("hex");
export const token = () => randomBytes(32).toString("hex");
export async function passwordHash(p) {
  const salt = token();
  return salt + ":" + (await scrypt(p, salt, 64)).toString("hex");
}
export async function passwordValid(p, encoded) {
  if (!encoded) return false;
  const [salt, hex] = encoded.split(":");
  const a = Buffer.from(hex, "hex");
  const b = await scrypt(p, salt, 64);
  return a.length === b.length && timingSafeEqual(a, b);
}
export function signatureValid(body, secret, signature) {
  if (!secret || !signature || !/^[a-f0-9]{64}$/i.test(signature)) return false;
  return timingSafeEqual(
    createHmac("sha256", secret).update(body).digest(),
    Buffer.from(signature, "hex"),
  );
}
export { selectedPages, quote, summarize } from "./pricing.js";
export const transitions = {
  Pending: ["Accepted", "Cancelled"],
  Accepted: ["Printing", "Cancelled"],
  Printing: ["Ready for Collection", "Cancelled"],
  "Ready for Collection": ["Completed", "Cancelled"],
  Completed: [],
  Cancelled: [],
};
export const canTransition = (from, to) =>
  Object.hasOwn(transitions, from) && transitions[from].includes(to);
export const entitled = (sub, pages, now = Date.now()) =>
  !!sub &&
  (!sub.expires_at || new Date(sub.expires_at).getTime() > now) &&
  (sub.page_limit == null || sub.used_pages + pages <= sub.page_limit);
