// Copia fontes (Bangers/Rubik, só latin + latin-ext) e o canvas-confetti para public/vendor,
// para o site funcionar 100% offline e sem CDN.
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const nm = path.join(root, "node_modules");
const out = path.join(root, "public", "vendor");
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, "fonts"), { recursive: true });

const fonts = [
  ["bangers", "Bangers", 400],
  ["rubik", "Rubik", 500],
  ["rubik", "Rubik", 700],
  ["rubik", "Rubik", 900]
];
const ranges = {
  latin: "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD",
  "latin-ext": "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF"
};
let css = "/* Gerado por scripts/copy-vendor.js (fontes @fontsource, licença OFL) */\n";
for (const [pkg, family, weight] of fonts) {
  for (const subset of ["latin-ext", "latin"]) {
    const file = `${pkg}-${subset}-${weight}-normal.woff2`;
    const src = path.join(nm, "@fontsource", pkg, "files", file);
    if (!fs.existsSync(src)) continue;
    fs.copyFileSync(src, path.join(out, "fonts", file));
    css += `@font-face{font-family:'${family}';font-style:normal;font-display:swap;font-weight:${weight};src:url(fonts/${file}) format('woff2');unicode-range:${ranges[subset]};}\n`;
  }
}
fs.writeFileSync(path.join(out, "fonts.css"), css);
fs.copyFileSync(path.join(nm, "canvas-confetti", "dist", "confetti.browser.js"), path.join(out, "confetti.browser.js"));
console.log("Vendor copiado para public/vendor");
