// Stream a custom-format dump. Verify the complete authenticated file before releasing plaintext.
const { createCipheriv, createDecipheriv, randomBytes } = require("node:crypto");
const { readFileSync, createReadStream, openSync, fstatSync, readSync } = require("node:fs");
const { pipeline } = require("node:stream/promises");
const { Writable } = require("node:stream");

async function main() {
  const [, , mode, keyFile, file] = process.argv;
  const hex = readFileSync(keyFile, "utf8").trim();
  if (!/^[a-f0-9]{64}$/i.test(hex)) throw Error("需要 32 字节随机密钥的十六进制编码");
  const key = Buffer.from(hex, "hex");
  const magic = Buffer.from("FF01");
  if (mode === "encrypt") {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(magic);
    process.stdout.write(Buffer.concat([magic, iv]));
    await pipeline(process.stdin, cipher, process.stdout, { end: false });
    process.stdout.end(cipher.getAuthTag());
    return;
  }
  if (!["verify", "decrypt"].includes(mode)) throw Error("未知备份操作");
  const fd = openSync(file, "r");
  const size = fstatSync(fd).size;
  const header = Buffer.alloc(16);
  const tag = Buffer.alloc(16);
  if (
    size < 37 ||
    readSync(fd, header, 0, 16, 0) !== 16 ||
    !header.subarray(0, 4).equals(magic) ||
    readSync(fd, tag, 0, 16, size - 16) !== 16
  )
    throw Error("文件无效");
  async function read(output) {
    const decipher = createDecipheriv("aes-256-gcm", key, header.subarray(4));
    decipher.setAAD(magic);
    decipher.setAuthTag(tag);
    await pipeline(createReadStream(file, { fd, autoClose: false, start: 16, end: size - 17 }), decipher, output);
  }
  await read(
    new Writable({
      write(_chunk, _encoding, done) {
        done();
      }
    })
  );
  if (mode === "decrypt") await read(process.stdout);
}
main().catch(() => {
  console.error("备份加密或完整性校验失败，请检查密钥、文件及可用空间");
  process.exitCode = 1;
});
