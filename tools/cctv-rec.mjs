// Graba el clip diario de las cámaras de Alienland en la nube (Chrome headless) y el servidor de indes.studio lo publica.
// Se autentica con el token OIDC de GitHub Actions (se pide recién al subir, porque dura 5 minutos): no hay claves en el repo.
import puppeteer from "puppeteer-core";
// Cámara del día: salto de 7 (12 cámaras) → recorre todo el parque sin repetir hasta completar la vuelta y sin caer en áreas vecinas
const day = Math.floor(Date.now() / 86400000);
// Interiores (2 por día, con los crons de 16:41 y 23:11 UTC): recorre las cámaras de bar, ABA Arena, casino/lobby, pasillos del hotel y arcade
const sched = process.env.SCHED || "";
const indoor = sched && sched !== "17 14 * * *";
const cam = process.env.CAM || (indoor ? `in${day * 2 + (sched.startsWith("11 23") ? 1 : 0)}` : String(day * 7));
// Hora del día variada: mayormente de día, a veces atardecer o noche
const time = process.env.TIME || ["day", "sunset", "day", "night", "day"][day % 5];
const token = async () => (await (await fetch(`${process.env.ACTIONS_ID_TOKEN_REQUEST_URL}&audience=indes-cctv`, { headers: { authorization: `bearer ${process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN}` } })).json()).value;
// fullload=1: arma el parque sin esperar el toque en Enter (si no, el grabador y el parque se esperan mutuamente para siempre)
const url = `https://indes.studio/alienland?rec=1&cloud=1&fullload=1&cam=${cam}&time=${time}${process.env.DRY === "1" ? "&dry=1" : ""}`;
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || "/usr/bin/google-chrome",
  headless: "new",
  args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--window-size=720,1280"],
  protocolTimeout: 0,
});
const page = await browser.newPage();
await page.setViewport({ width: 720, height: 1280 });
page.on("console", m => { const t = m.text(); if (t.startsWith("[rec]")) console.log(t); });
page.on("pageerror", e => console.log("pageerror", String(e).slice(0, 300)));
await page.goto(url, { waitUntil: "load", timeout: 180000 });
const t0 = Date.now();
let txt = "", f0 = 0;
// Frenos corta si no arranca en 12 min o si al ritmo actual no llega a terminar en 170
const MAX = 170 * 60000;
while (Date.now() - t0 < MAX) {
  await new Promise(r => setTimeout(r, 15000));
  txt = await page.evaluate(() => (document.getElementById("recOut") || {}).textContent || "").catch(() => "");
  if (txt.startsWith("listo-nube")) { const tok = await token(); txt = await page.evaluate(t => window.__clipUpload(t), tok); break; }
  if (txt.startsWith("ERROR")) break;
  if (!txt && Date.now() - t0 > 12 * 60000) { txt = "ERROR no arrancó en 12 min"; break; }
  const m = txt.match(/^cuadro (\d+)\/(\d+)/);
  if (m) {
    if (!f0) f0 = Date.now();
    if (+m[1] >= 30 && (Date.now() - f0) / (+m[1] + 30) * +m[2] > MAX - (f0 - t0)) { txt = `ERROR demasiado lento (${txt})`; break; }
  }
}
console.log("RESULT", txt);
await browser.close();
process.exit(txt.startsWith("OK") ? 0 : 1);
