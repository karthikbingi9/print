import {
  mkdir,
  writeFile,
  readFile,
  unlink,
  mkdtemp,
  rm,
} from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
import { PDFDocument } from "pdf-lib";
import sharp from "sharp";
const run = promisify(execFile),
  root = resolve(process.env.STORAGE_DIR || "private-files"),
  bucket = process.env.S3_BUCKET;
const s3 = bucket ? new S3Client({}) : null;
export async function inspect(file) {
  const b = file.buffer;
  let mime,
    pages = 1;
  if (b.subarray(0, 5).toString() === "%PDF-") {
    mime = "application/pdf";
    pages = (
      await PDFDocument.load(b, { ignoreEncryption: false })
    ).getPageCount();
  } else {
    const meta = await sharp(b, { limitInputPixels: 40000000 }).metadata();
    mime = { jpeg: "image/jpeg", png: "image/png" }[meta.format];
    if (!mime) throw Error("Only PDF, JPG and PNG are accepted");
    await sharp(b, { limitInputPixels: 40000000 }).stats();
  }
  const ext = file.originalname.split(".").pop().toLowerCase();
  if (
    !{
      pdf: "application/pdf",
      jpg: "image/jpeg",
      jpeg: "image/jpeg",
      png: "image/png",
    }[ext] ||
    {
      pdf: "application/pdf",
      jpg: "image/jpeg",
      jpeg: "image/jpeg",
      png: "image/png",
    }[ext] !== mime ||
    file.mimetype !== mime
  )
    throw Error("File type does not match contents");
  if (pages < 1 || pages > 5000) throw Error("Unsupported page count");
  if (
    process.env.NODE_ENV === "production" ||
    process.env.SCAN_REQUIRED === "true"
  ) {
    const dir = await mkdtemp(join(tmpdir(), "printflow-"));
    try {
      const path = join(dir, "upload");
      await writeFile(path, b, { mode: 0o600 });
      await run("clamscan", ["--no-summary", path], { timeout: 60000 });
    } catch {
      throw Error("Document failed security scan or scanner unavailable");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
  return { mime, pages };
}
function local(key) {
  if (!/^[a-f0-9-]{36}$/.test(key)) throw Error("Invalid storage key");
  return join(root, key);
}
export async function put(key, b, mime) {
  if (s3) {
    await s3.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: b,
        ContentType: mime,
        ServerSideEncryption: "AES256",
      }),
    );
    return;
  }
  await mkdir(root, { recursive: true, mode: 0o700 });
  await writeFile(local(key), b, { mode: 0o600, flag: "wx" });
}
export async function get(key) {
  if (s3) {
    const r = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    return Buffer.from(await r.Body.transformToByteArray());
  }
  return readFile(local(key));
}
export async function remove(key) {
  if (s3) {
    await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    return;
  }
  try {
    await unlink(local(key));
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
}
