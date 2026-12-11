// Gera build/icon.png (512) e build/icon.ico (16..256) a partir de public/logo.webp
const path = require("path");
const fs = require("fs");
const sharp = require("sharp");

(async () => {
  const root = path.join(__dirname, "..");
  const src = path.join(root, "public", "logo.webp");
  const outDir = path.join(root, "build");
  fs.mkdirSync(outDir, { recursive: true });
  await sharp(src).resize(512, 512).png().toFile(path.join(outDir, "icon.png"));
  const sizes = [16, 24, 32, 48, 64, 128, 256];
  const bufs = await Promise.all(sizes.map((s) => sharp(src).resize(s, s).png().toBuffer()));
  const pngToIco = (await import("png-to-ico")).default;
  fs.writeFileSync(path.join(outDir, "icon.ico"), await pngToIco(bufs));
  console.log("Ícones gerados em build/");
})().catch((e) => { console.error(e); process.exit(1); });
