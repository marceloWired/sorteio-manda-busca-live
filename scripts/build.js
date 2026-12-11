// Gera dist/MandaBuscaLive.exe: um único executável com Node embutido (Node SEA).
// Passos: vendor/ícone → embute public/ num JSON → esbuild (1 arquivo CJS) → blob SEA → copia node.exe → ícone (rcedit) → postject.
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const root = path.join(__dirname, "..");
const dist = path.join(root, "dist");
const tmp = path.join(dist, ".build");
const pkg = require(path.join(root, "package.json"));
const exeName = "MandaBuscaLive.exe";

function step(msg) { console.log("\n> " + msg); }
function run(cmd, args) { execFileSync(cmd, args, { stdio: "inherit", cwd: root, shell: false }); }

(async () => {
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp, { recursive: true });

  step("Copiando fontes/confete e gerando ícones");
  require("./copy-vendor.js");
  if (!fs.existsSync(path.join(root, "build", "icon.ico"))) run(process.execPath, [path.join(__dirname, "make-icon.js")]);

  step("Embutindo a pasta public/");
  const assets = {};
  (function walk(dir, rel) {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, ent.name);
      const r = rel ? rel + "/" + ent.name : ent.name;
      if (ent.isDirectory()) walk(abs, r);
      else assets[r] = fs.readFileSync(abs).toString("base64");
    }
  })(path.join(root, "public"), "");
  fs.writeFileSync(path.join(tmp, "assets.gen.json"), JSON.stringify(assets));
  console.log(`  ${Object.keys(assets).length} arquivos`);

  fs.writeFileSync(path.join(tmp, "entry.js"),
    `globalThis.__MB_ASSETS = require("./assets.gen.json");\nrequire(${JSON.stringify(path.join(root, "src", "server.js"))});\n`);

  step("Empacotando o código com esbuild");
  const esbuild = require("esbuild");
  const result = await esbuild.build({
    entryPoints: [path.join(tmp, "entry.js")],
    outfile: path.join(tmp, "app.cjs"),
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "node22",
    minify: false,
    legalComments: "none",
    logLevel: "warning",
    // módulos opcionais do ws (aceleração nativa) — o ws funciona sem eles
    external: ["bufferutil", "utf-8-validate"],
    define: { "process.env.MB_BUNDLED": '"1"' }
  });
  if (result.errors.length) throw new Error("esbuild falhou");

  step("Gerando o blob SEA");
  const seaConfig = {
    main: path.join(tmp, "app.cjs"),
    output: path.join(tmp, "sea-prep.blob"),
    disableExperimentalSEAWarning: true,
    useSnapshot: false,
    useCodeCache: false
  };
  fs.writeFileSync(path.join(tmp, "sea-config.json"), JSON.stringify(seaConfig, null, 2));
  run(process.execPath, ["--experimental-sea-config", path.join(tmp, "sea-config.json")]);

  step("Montando o executável");
  const exe = path.join(dist, exeName);
  try { fs.rmSync(exe, { force: true }); }
  catch (e) {
    // O .exe antigo está aberto: o Windows deixa renomear (não apagar) um programa em uso.
    if (e.code !== "EPERM" && e.code !== "EBUSY") throw e;
    const aside = path.join(dist, `MandaBuscaLive.em-uso-${Date.now()}.exe`);
    fs.renameSync(exe, aside);
    console.warn(`  (aviso) o .exe antigo estava aberto; movido para ${path.basename(aside)} — apague depois de fechá-lo`);
  }
  fs.copyFileSync(process.execPath, exe);

  // Ícone e informações de versão (antes do postject). Se falhar, segue sem ícone.
  try {
    const { rcedit } = require("rcedit");
    await rcedit(exe, {
      icon: path.join(root, "build", "icon.ico"),
      "file-version": pkg.version,
      "product-version": pkg.version,
      "version-string": {
        ProductName: "MANDA BUSCA Sorteio Live",
        FileDescription: "MANDA BUSCA Sorteio Live",
        CompanyName: "MANDA BUSCA",
        OriginalFilename: exeName,
        InternalName: "MandaBuscaLive",
        LegalCopyright: "MANDA BUSCA"
      }
    });
    console.log("  ícone aplicado");
  } catch (e) {
    console.warn("  (aviso) não consegui aplicar o ícone:", e.message);
  }

  run(process.execPath, [
    path.join(root, "node_modules", "postject", "dist", "cli.js"),
    exe, "NODE_SEA_BLOB", path.join(tmp, "sea-prep.blob"),
    "--sentinel-fuse", "NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2",
    "--overwrite"
  ]);

  fs.rmSync(tmp, { recursive: true, force: true });
  const mb = (fs.statSync(exe).size / 1048576).toFixed(1);
  console.log(`\nPronto: ${exe} (${mb} MB)`);
})().catch((e) => { console.error("\nFalha no build:", e); process.exit(1); });
