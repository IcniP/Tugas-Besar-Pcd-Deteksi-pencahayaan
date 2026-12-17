/**
 * tests/test_pipeline_qa.js — Skrip pengujian otomatis (zero-dependency Node.js)
 * untuk memverifikasi `pipeline.js` pada berbagai skenario pencahayaan & studi ablasi.
 *
 * Penanggung Jawab: Handialrizky (NIM 123140012) — Evaluation & QA Analyst
 * Jalankan dari root repo:
 *   node tests/test_pipeline_qa.js
 */

"use strict";

const assert = require("assert");
const path = require("path");
const LightPipeline = require(path.join(__dirname, "..", "pipeline.js"));

let passed = 0;
let failed = 0;

function testCase(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  [PASS] ${name}`);
  } catch (err) {
    failed++;
    console.error(`  [FAIL] ${name}`);
    console.error(`         ${err.message}`);
  }
}

/** Membuat buffer RGBA solid berdimensi w x h dengan nilai (r, g, b). */
function makeSolidRGBA(w, h, r, g, b) {
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const p = i * 4;
    buf[p] = r;
    buf[p + 1] = g;
    buf[p + 2] = b;
    buf[p + 3] = 255;
  }
  return buf;
}

/**
 * Membuat citra sintetis meja belajar gelap dengan lembaran kertas HVS A4 putih
 * di bagian tengah (menempati ~28% luas frame agar terdeteksi oleh auto_otsu_paper).
 */
function makeDeskWithPaperRGBA(w, h, deskVal, paperVal, addNoiseDots) {
  const buf = makeSolidRGBA(w, h, deskVal, deskVal, deskVal);
  const x0 = Math.floor(w * 0.24);
  const x1 = Math.floor(w * 0.76);
  const y0 = Math.floor(h * 0.24);
  const y1 = Math.floor(h * 0.76);

  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const p = (y * w + x) * 4;
      buf[p] = paperVal;
      buf[p + 1] = paperVal;
      buf[p + 2] = paperVal;
      buf[p + 3] = 255;
    }
  }

  // Tambahkan bintik noise gelap 3x3 di atas kertas untuk menguji pembersihan morfologi
  if (addNoiseDots) {
    for (let dy = y0 + 16; dy < y1 - 16; dy += 20) {
      for (let dx = x0 + 16; dx < x1 - 16; dx += 20) {
        for (let ky = -1; ky <= 1; ky++) {
          for (let kx = -1; kx <= 1; kx++) {
            const p = ((dy + ky) * w + (dx + kx)) * 4;
            buf[p] = 10;
            buf[p + 1] = 10;
            buf[p + 2] = 10;
          }
        }
      }
    }
  }
  return buf;
}

console.log("=== QA Automated Test Suite: pipeline.js (Tugas Besar PCD ITERA) ===\n");

// 1. Skenario citra gelap (< 100, distribusi dominan kiri)
testCase("Skenario 1: Citra sintetis gelap (intensitas 35) -> status 'Kurang'", () => {
  const w = 240, h = 180;
  const rgba = makeSolidRGBA(w, h, 35, 35, 35);
  const res = LightPipeline.analyzeFrame(rgba, w, h, { roiMode: "auto" });
  assert.strictEqual(res.status.label, "Kurang", `Harus Kurang, didapat ${res.status.label}`);
  assert.ok(res.meanIntensity < 100, `Mean harus < 100, didapat ${res.meanIntensity}`);
  assert.ok(res.leftRatioPct > 95, `Distribusi kiri harus > 95%, didapat ${res.leftRatioPct}%`);
});

// 2. Skenario citra gelap pekat (0 lux fallback)
testCase("Skenario 2: Citra gelap pekat (intensitas 4) -> fallback_pitch_dark & 'Kurang'", () => {
  const w = 240, h = 180;
  const rgba = makeSolidRGBA(w, h, 4, 4, 4);
  const res = LightPipeline.analyzeFrame(rgba, w, h, { roiMode: "auto" });
  assert.strictEqual(res.features.roiMethod, "fallback_pitch_dark");
  assert.strictEqual(res.status.label, "Kurang");
  assert.strictEqual(res.features.darkAreaPct, 100);
});

// 3. Skenario pencahayaan ideal (kertas 155 di atas meja gelap 25)
testCase("Skenario 3: Kertas putih (155) di atas meja gelap (25) -> ROI auto_otsu_paper & status 'Cukup'", () => {
  const w = 320, h = 240;
  const rgba = makeDeskWithPaperRGBA(w, h, 25, 155, false);
  const res = LightPipeline.analyzeFrame(rgba, w, h, { roiMode: "auto" });
  assert.strictEqual(res.features.roiMethod, "auto_otsu_paper", `ROI harus auto_otsu_paper, didapat ${res.features.roiMethod}`);
  assert.strictEqual(res.status.label, "Cukup", `Status harus Cukup, didapat ${res.status.label}`);
  assert.ok(res.meanIntensity >= 140 && res.meanIntensity <= 170, `Mean ROI harus 140..170, didapat ${res.meanIntensity}`);
  assert.ok(res.rightRatioPct >= 90, `Distribusi kanan harus >= 90%, didapat ${res.rightRatioPct}%`);
});

// 4. Skenario silau / terlalu terang (rata-rata > 215)
testCase("Skenario 4: Citra terlalu terang (intensitas 235) -> status 'Berlebih'", () => {
  const w = 240, h = 180;
  const rgba = makeSolidRGBA(w, h, 235, 235, 235);
  const res = LightPipeline.analyzeFrame(rgba, w, h, { roiMode: "auto" });
  assert.strictEqual(res.status.label, "Berlebih", `Harus Berlebih, didapat ${res.status.label}`);
  assert.ok(res.meanIntensity > 215, `Mean harus > 215, didapat ${res.meanIntensity}`);
});

// 5. Skenario silau parsial (piksel >= 240 melebihi 15% meskipun mean < 215)
testCase("Skenario 5: Citra dengan >= 20% area silau (250) & latar 140 -> status 'Berlebih'", () => {
  const w = 240, h = 180;
  const rgba = makeSolidRGBA(w, h, 140, 140, 140);
  // 25% strip atas sangat silau (250)
  for (let y = 0; y < Math.floor(h * 0.25); y++) {
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      rgba[p] = 250; rgba[p + 1] = 250; rgba[p + 2] = 250;
    }
  }
  const res = LightPipeline.analyzeFrame(rgba, w, h, { roiMode: "full" });
  assert.strictEqual(res.status.label, "Berlebih", `Harus Berlebih karena silau, didapat ${res.status.label}`);
  assert.ok(res.features.glareRatioRoiPct >= 15, `Rasio silau harus >= 15%, didapat ${res.features.glareRatioRoiPct}%`);
});

// 6. Uji Ablasi 3: roiMode "full" menurunkan mean drastis pada meja gelap
testCase("Skenario 6 (Ablasi 3): roiMode='full' menurunkan rata-rata secara signifikan dibanding 'auto'", () => {
  const w = 320, h = 240;
  const rgba = makeDeskWithPaperRGBA(w, h, 20, 160, false);
  const resAuto = LightPipeline.analyzeFrame(rgba, w, h, { roiMode: "auto" });
  const resFull = LightPipeline.analyzeFrame(rgba, w, h, { roiMode: "full" });
  assert.strictEqual(resAuto.status.label, "Cukup");
  assert.strictEqual(resFull.status.label, "Kurang");
  assert.ok(
    resAuto.meanIntensity - resFull.meanIntensity > 80,
    `Selisih mean auto (${resAuto.meanIntensity.toFixed(1)}) vs full (${resFull.meanIntensity.toFixed(1)}) harus > 80`
  );
});

// 7. Uji Ablasi 5: Morfologi elips 7x7 memangkas komponen noise kecil
testCase("Skenario 7 (Ablasi 5): useMorphology=true memangkas komponen noise kecil (compClean < compRaw)", () => {
  const w = 320, h = 240;
  const rgba = makeDeskWithPaperRGBA(w, h, 25, 165, true);
  const resMorph = LightPipeline.analyzeFrame(rgba, w, h, { roiMode: "auto", useMorphology: true });
  const resNoMorph = LightPipeline.analyzeFrame(rgba, w, h, { roiMode: "auto", useMorphology: false });
  assert.ok(resMorph.features.compRaw > 5, `Harus ada bintik noise mentah (>5), didapat ${resMorph.features.compRaw}`);
  assert.ok(
    resMorph.features.compClean < resMorph.features.compRaw,
    `Morfologi harus memangkas komponen (${resMorph.features.compRaw} -> ${resMorph.features.compClean})`
  );
  assert.strictEqual(resNoMorph.features.compClean, resNoMorph.features.compRaw);
});

// 8. Uji Ablasi 1 & 2: Toggle Gamma & Normalisasi EXIF mempengaruhi Y_norm
testCase("Skenario 8 (Ablasi 1 & 2): Toggle useGamma dan useExifNorm mengubah Y_norm sesuai fisika", () => {
  const w = 160, h = 120;
  const rgba = makeSolidRGBA(w, h, 128, 128, 128);
  const resBase = LightPipeline.analyzeFrame(rgba, w, h, { roiMode: "full", useGamma: true, useExifNorm: true });
  const resNoGamma = LightPipeline.analyzeFrame(rgba, w, h, { roiMode: "full", useGamma: false, useExifNorm: true });
  const resNoExif = LightPipeline.analyzeFrame(rgba, w, h, { roiMode: "full", useGamma: true, useExifNorm: false });
  // Tanpa invers gamma, sRGB 0.5 lebih besar dari linear ~0.214
  assert.ok(resNoGamma.features.yNormFeature > resBase.features.yNormFeature * 2.0);
  // Tanpa normalisasi EXIF, expFactor = 1.0 (lebih kecil dari N^2 / (t*ISO) = 2.312)
  assert.strictEqual(resNoExif.features.expFactor, 1.0);
  assert.ok(resBase.features.expFactor > 2.0);
});

// 9. Uji visual panel renderer
testCase("Skenario 9: renderVisualPanels menghasilkan 3 buffer RGBA berdimensi tepat", () => {
  const w = 160, h = 120;
  const rgba = makeDeskWithPaperRGBA(w, h, 25, 160, false);
  const res = LightPipeline.analyzeFrame(rgba, w, h, { roiMode: "auto" });
  const panels = LightPipeline.renderVisualPanels(res);
  const expectedLen = w * h * 4;
  assert.strictEqual(panels.roiOverlay.length, expectedLen);
  assert.strictEqual(panels.heatmap.length, expectedLen);
  assert.strictEqual(panels.problemMap.length, expectedLen);
});

console.log(`\n=== Ringkasan QA: ${passed} lulus, ${failed} gagal (Total: ${passed + failed}) ===`);
if (failed > 0) {
  process.exit(1);
}
