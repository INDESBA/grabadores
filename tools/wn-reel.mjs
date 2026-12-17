// Graba el reel animado de una nota de Wuelga News y lo sube. Se autentica con el token OIDC de GitHub Actions: no hay claves acá.
import puppeteer from "puppeteer-core";
import { mkdirSync, rmSync, writeFileSync, readFileSync, readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";

const SB = "https://yjygqqmatamymdirrykb.supabase.co";
const SITE = "https://wuelganews.com.ar";
const FPS = 30;
const DRY = process.env.DRY === "1";

const CORTINA = process.env.MODE === "cortina";
const token = async () => (await (await fetch(`${process.env.ACTIONS_ID_TOKEN_REQUEST_URL}&audience=wuelga-reel`, { headers: { authorization: `bearer ${process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN}` } })).json()).value;
let pick = CORTINA ? "cortina-wuelga" : process.env.NOTA || "";
if (!pick) {
  // el servidor dice qué nota toca grabar
  const r = await fetch(`${SB}/functions/v1/wn-reel-up`, { method: "POST", headers: { "x-gh-oidc": await token(), "x-accion": "elegir" } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error("elegir nota " + r.status + " " + JSON.stringify(j));
  pick = j.nota;
}
if (!pick) { console.log("No hay notas nuevas sin reel."); process.exit(0); }
console.log("Graba: " + pick);

const dir = "/tmp/reel"; rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", args: ["--no-sandbox", "--hide-scrollbars", "--force-color-profile=srgb"] });
const page = await browser.newPage();
await page.setUserAgent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 WuelgaReel/1.0");
page.on("console", m => console.log("[página]", m.type(), m.text().slice(0, 200)));
page.on("pageerror", e => console.log("[error de página]", String(e).slice(0, 300)));
page.on("requestfailed", r => console.log("[falló]", r.url().slice(0, 120), r.failure() && r.failure().errorText));
await page.setViewport({ width: 1080, height: 1920, deviceScaleFactor: 1 });
const tplArg = "&tpl=" + (process.env.TPL || "P"); // P = sistema de placas (por defecto); A/B = plantillas viejas
await page.goto(CORTINA ? `${SITE}/cortina?cap=1&v=${Date.now()}` : `${SITE}/${(process.env.TPL || "P") === "P" ? "placas" : "reel"}?id=${encodeURIComponent(pick)}&cap=1${tplArg}&v=${Date.now()}`, { waitUntil: "domcontentloaded", timeout: 90000 });
try { await page.waitForFunction("!!(window.__ready || window.__fail)", { timeout: 60000 }); }
catch (e) { console.log("Estado:", await page.evaluate("JSON.stringify({ready: !!window.__ready, dur: window.__dur, fail: window.__fail, txt: document.body.innerText.slice(0, 200)})")); throw e; }
const fail = await page.evaluate("window.__fail || ''"); if (fail) throw new Error("La página del reel falló: " + fail);
await page.evaluate("window.__ready");
const dur = await page.evaluate("window.__dur"), tpl = CORTINA ? "cortina" : await page.evaluate("window.__tpl"), marks = await page.evaluate("window.__marks || []");
const N = Math.round(dur * FPS);
console.log(`Plantilla ${tpl}, ${dur.toFixed(1)} s, ${N} cuadros`);
const el = await page.$(CORTINA ? "#cv" : "#st");
for (let f = 0; f < N; f++) {
  await page.evaluate(t => window.__seek(t), f / FPS);
  await el.screenshot({ path: `${dir}/${String(f).padStart(5, "0")}.jpg`, type: "jpeg", quality: 92 });
}
await browser.close();

// banda sonora original, generada acá: pulso a 120 bpm, hi-hat suave y "whoosh" en cada cambio de escena
const SR = 44100, len = Math.ceil((dur + 0.2) * SR), L = new Float32Array(len), R = new Float32Array(len);
let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * 2 - 1;
const add = (i, v, pan = 0) => { if (i >= 0 && i < len) { L[i] += v * (1 - pan); R[i] += v * (1 + pan); } };
if (CORTINA) {
  // solo un golpe grave suave cuando se arma el logo; la música es la misma de los reels
  const s0 = Math.round(3.7 * SR); for (let i = 0; i < SR * 1.2; i++) { const t = i / SR, f = 40 + 50 * Math.exp(-t * 14); add(s0 + i, 0.45 * Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 3.5)); }
}
{

// cama musical electrónica sobria (minimal, 112 bpm): colchón oscuro que "respira" con el pulso, bajo grave filtrado,
// bombo suave y hi-hat apagado. Sin arpegios ni melodías repetitivas.
const beat = 60 / 112;
const note = f => 440 * Math.pow(2, (f - 69) / 12);
const ROOT = [38, 38, 41, 36]; // re · re · fa · do (graves)
const PAD = [[62, 65, 69], [62, 65, 69], [65, 69, 72], [60, 64, 67]];
// diente de sierra "filtrado": armónicos que caen rápido, con dos osciladores levemente desafinados
const saw = (f, t, cut) => { let v = 0; for (let h = 1; h <= 9; h++) { const g = Math.exp(-h * f / cut); v += (Math.sin(2 * Math.PI * f * h * t) + Math.sin(2 * Math.PI * f * 1.004 * h * t)) * g / h; } return v * 0.5; };
const pump = t => { const ph = (t % beat) / beat; return 1 - 0.7 * Math.exp(-ph * 9); };
const barLen = beat * 4, bars = Math.ceil(dur / barLen);
for (let i = 0; i < len; i++) {
  const t = i / SR, bar = Math.floor(t / barLen), k = bar % 4;
  const fadeIn = Math.min(1, t / 1.2);
  // colchón: entra suave, se abre de a poco (el filtro sube durante el video)
  const cut = 900 + 1400 * Math.min(1, t / dur);
  let pad = 0; for (const m of PAD[k]) pad += saw(note(m), t, cut);
  const lfo = 0.5 + 0.5 * Math.sin(2 * Math.PI * 0.11 * t);
  L[i] += 0.022 * pad * pump(t) * fadeIn * (0.8 + 0.2 * lfo);
  R[i] += 0.022 * pad * pump(t) * fadeIn * (1 - 0.2 * lfo);
  // bajo en corcheas, grave y redondo
  const e8 = (t % (beat / 2)) / (beat / 2), env = Math.exp(-e8 * 4.5) * Math.min(1, e8 * 60);
  const bv = 0.13 * env * saw(note(ROOT[k]), t, 260) * fadeIn;
  L[i] += bv; R[i] += bv;
}
for (let b = 0; b * beat < dur - 0.3; b++) {
  const s0 = Math.round(b * beat * SR);
  // bombo suave (sin "punch" agresivo)
  for (let i = 0; i < SR * 0.25; i++) { const t = i / SR, f = 50 + 60 * Math.exp(-t * 35); add(s0 + i, 0.32 * Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 14)); }
  // hi-hat cerrado y apagado a contratiempo
  const h0 = Math.round((b * beat + beat / 2) * SR); let lp = 0;
  for (let i = 0; i < SR * 0.035; i++) { const n = rnd(); const hp = n - lp; lp = n; add(h0 + i, 0.05 * hp * Math.exp(-i / SR * 120), 0.25); }
  // un "click" seco cada 2 compases para dar textura electrónica
  if (b % 8 === 6) { const c0 = Math.round((b * beat + beat * 0.75) * SR); for (let i = 0; i < SR * 0.012; i++) add(c0 + i, 0.08 * Math.sin(2 * Math.PI * 1800 * i / SR) * Math.exp(-i / SR * 400), -0.4); }
}
}
let pk = 0; for (let i = 0; i < len; i++) pk = Math.max(pk, Math.abs(L[i]), Math.abs(R[i]));
const g = 0.95 / (pk || 1), fade = SR * 0.6;
const wav = Buffer.alloc(44 + len * 4);
wav.write("RIFF", 0); wav.writeUInt32LE(36 + len * 4, 4); wav.write("WAVEfmt ", 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(2, 22);
wav.writeUInt32LE(SR, 24); wav.writeUInt32LE(SR * 4, 28); wav.writeUInt16LE(4, 32); wav.writeUInt16LE(16, 34); wav.write("data", 36); wav.writeUInt32LE(len * 4, 40);
for (let i = 0; i < len; i++) { const f = Math.min(1, (len - i) / fade); wav.writeInt16LE(Math.round(Math.max(-1, Math.min(1, L[i] * g * f)) * 32767), 44 + i * 4); wav.writeInt16LE(Math.round(Math.max(-1, Math.min(1, R[i] * g * f)) * 32767), 46 + i * 4); }
writeFileSync(`${dir}/audio.wav`, wav);

execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", String(FPS), "-i", `${dir}/%05d.jpg`, "-i", `${dir}/audio.wav`,
  "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p", "-profile:v", "high", "-r", String(FPS),
  "-af", "loudnorm=I=-16:TP=-1.5:LRA=7", "-ar", "44100", "-c:a", "aac", "-b:a", "160k", "-shortest", "-movflags", "+faststart", `${dir}/reel.mp4`], { stdio: "inherit" });
const mp4 = readFileSync(`${dir}/reel.mp4`);
console.log("MP4:", (mp4.length / 1e6).toFixed(1), "MB");

const tok = await token();
const up = await fetch(`${SB}/functions/v1/wn-reel-up`, { method: "POST", headers: { "content-type": "video/mp4", "x-gh-oidc": tok, "x-nota": pick, "x-plantilla": tpl, "x-segundos": String(dur.toFixed(1)), "x-dry": DRY ? "1" : "0" }, body: mp4 });
const res = await up.json().catch(() => ({}));
console.log("Subida:", up.status, JSON.stringify(res));
if (!up.ok) process.exit(1);
