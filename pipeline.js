/**
 * pipeline.js — Implementasi 1:1 Pipeline Pengolahan Citra Digital (Tahap 1 s.d. Tahap 6)
 * selaras dengan `src/lighting_pipeline.py` & `Notebook_Tubes_PCD_Pencahayaan.ipynb`
 * (Tugas Besar PCD IF25-40410 ITERA 2026/2027).
 *
 * Persamaan & Tahapan Inti:
 * - Tahap 1 : Pra-pemrosesan (Gaussian Filter 5x5 separable [1,4,6,4,1]/16) & Deteksi Otomatis
 *             ROI Kertas HVS A4 (`auto_otsu_paper`: peregangan P2-P99.5 -> Otsu -> Open/Close -> erosi).
 * - Tahap 2 : Transformasi Intensitas:
 *             C_lin  = C / 12.92 (C <= 0.04045) | ((C + 0.055)/1.055)^2.4 (IEC 61966-2-1)
 *             Y_lin  = 0.2126*R_lin + 0.7152*G_lin + 0.0722*B_lin         (ITU-R BT.709)
 *             Y_norm = Y_lin * (N^2) / (t * ISO)                          (Normalisasi EXIF)
 * - Tahap 3 : Analisis Histogram 256-Bin ROI (mean, median, P5, P95, std, entropi Shannon H,
 *             rasio kiri/kanan thd 100, rasio gelap/silau, keseragaman P5/mean, trimmed P5-P95).
 * - Tahap 4 : Segmentasi Thresholding (Otsu untuk area gelap; ambang tetap I >= 240 untuk silau).
 * - Tahap 5 : Operasi Morfologi (Opening & Closing kernel elips 7x7 radius 3 + hapus komponen < 0,3%).
 * - Tahap 6 : Klasifikasi kecukupan berbasis distribusi histogram 0-255 (rata-rata >= 100 atau
 *             >= 55% piksel di sisi kanan -> Cukup; > 215 atau silau >= 15% -> Berlebih) + Baseline Full.
 *             (Referensi regresi kalibrasi notebook: ln E = 5.8623 + 0.9139 * ln Y_norm_ROI_P5P95).
 */

(function (global) {
  "use strict";

  // Precomputed LUT Invers Gamma sRGB (IEC 61966-2-1) untuk 0..255 (O(1) per piksel)
  const SRGB_TO_LIN_LUT = new Float64Array(256);
  for (let i = 0; i < 256; i++) {
    const c = i / 255.0;
    SRGB_TO_LIN_LUT[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }

  // Colormap Inferno (256x3) untuk peta luminans Y_norm
  const INFERNO_ANCHORS = [
    [0, 0, 4],
    [40, 11, 84],
    [101, 21, 110],
    [159, 42, 99],
    [212, 72, 66],
    [245, 125, 21],
    [250, 193, 39],
    [252, 255, 164],
  ];
  const INFERNO_LUT = new Uint8Array(256 * 3);
  for (let i = 0; i < 256; i++) {
    const pos = (i / 255) * (INFERNO_ANCHORS.length - 1);
    const idx = Math.min(Math.floor(pos), INFERNO_ANCHORS.length - 2);
    const frac = pos - idx;
    const a = INFERNO_ANCHORS[idx];
    const b = INFERNO_ANCHORS[idx + 1];
    INFERNO_LUT[i * 3] = Math.round(a[0] + (b[0] - a[0]) * frac);
    INFERNO_LUT[i * 3 + 1] = Math.round(a[1] + (b[1] - a[1]) * frac);
    INFERNO_LUT[i * 3 + 2] = Math.round(a[2] + (b[2] - a[2]) * frac);
  }

  // Konstanta default klasifikasi berbasis distribusi histogram intensitas 0-255
  const DEFAULT_CONFIG = {
    meanCukupMin: 100.0,       // Rata-rata >= 100/255 -> Cukup
    rightRatioMinPct: 55.0,    // Atau >= 55% piksel distribusi berada di sisi kanan (>= 100) -> Cukup
    meanBerlebihMax: 215.0,    // Rata-rata > 215/255 -> Berlebih
    glareBerlebihPct: 15.0,    // Atau >= 15% piksel jenuh/silau (>= 240) -> Berlebih
    iso: 125,
    shutterDenom: 100,         // 1/100 detik (untuk peta luminans Y_norm)
    fNumber: 1.7,
    darkPixelThreshold: 50,
    glareThreshold: 240,
    minComponentRatio: 0.003,
    roiMode: "auto",           // "auto" | "center60" | "full"
    useGamma: true,            // Toggle invers gamma untuk peta luminans Y_norm
    useExifNorm: true,         // Toggle normalisasi EXIF untuk peta luminans Y_norm
    useTrimmedP5P95: true,     // Toggle pemangkasan P5-P95 pada rata-rata distribusi ROI
    useMorphology: true,       // Toggle morfologi elips 7x7 pada peta area gelap/silau
  };

  // ============================================================================
  // TAHAP 1a: Gaussian Filter 5x5 Separable ([1, 4, 6, 4, 1] / 16)
  // ============================================================================
  function gaussianBlur5x5RGB(rgba, width, height) {
    const n = width * height;
    const tmpR = new Float32Array(n);
    const tmpG = new Float32Array(n);
    const tmpB = new Float32Array(n);
    const out = new Uint8ClampedArray(n * 4);

    // Horizontal pass
    for (let y = 0; y < height; y++) {
      const row = y * width;
      for (let x = 0; x < width; x++) {
        const xm2 = x >= 2 ? x - 2 : 0;
        const xm1 = x >= 1 ? x - 1 : 0;
        const xp1 = x + 1 < width ? x + 1 : width - 1;
        const xp2 = x + 2 < width ? x + 2 : width - 1;

        const i0 = (row + xm2) * 4;
        const i1 = (row + xm1) * 4;
        const i2 = (row + x) * 4;
        const i3 = (row + xp1) * 4;
        const i4 = (row + xp2) * 4;

        const dst = row + x;
        tmpR[dst] = (rgba[i0] + 4 * rgba[i1] + 6 * rgba[i2] + 4 * rgba[i3] + rgba[i4]) * 0.0625;
        tmpG[dst] = (rgba[i0 + 1] + 4 * rgba[i1 + 1] + 6 * rgba[i2 + 1] + 4 * rgba[i3 + 1] + rgba[i4 + 1]) * 0.0625;
        tmpB[dst] = (rgba[i0 + 2] + 4 * rgba[i1 + 2] + 6 * rgba[i2 + 2] + 4 * rgba[i3 + 2] + rgba[i4 + 2]) * 0.0625;
      }
    }

    // Vertical pass
    for (let y = 0; y < height; y++) {
      const ym2 = (y >= 2 ? y - 2 : 0) * width;
      const ym1 = (y >= 1 ? y - 1 : 0) * width;
      const y0 = y * width;
      const yp1 = (y + 1 < height ? y + 1 : height - 1) * width;
      const yp2 = (y + 2 < height ? y + 2 : height - 1) * width;

      for (let x = 0; x < width; x++) {
        const r = (tmpR[ym2 + x] + 4 * tmpR[ym1 + x] + 6 * tmpR[y0 + x] + 4 * tmpR[yp1 + x] + tmpR[yp2 + x]) * 0.0625;
        const g = (tmpG[ym2 + x] + 4 * tmpG[ym1 + x] + 6 * tmpG[y0 + x] + 4 * tmpG[yp1 + x] + tmpG[yp2 + x]) * 0.0625;
        const b = (tmpB[ym2 + x] + 4 * tmpB[ym1 + x] + 6 * tmpB[y0 + x] + 4 * tmpB[yp1 + x] + tmpB[yp2 + x]) * 0.0625;
        const dst = (y0 + x) * 4;
        out[dst] = Math.round(r);
        out[dst + 1] = Math.round(g);
        out[dst + 2] = Math.round(b);
        out[dst + 3] = 255;
      }
    }
    return out;
  }

  function rgbToGray(rgba, width, height) {
    const n = width * height;
    const gray = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const p = i * 4;
      // Koefisien OpenCV cvtColor RGB2GRAY: 0.299R + 0.587G + 0.114B
      gray[i] = Math.round(0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2]);
    }
    return gray;
  }

  // ============================================================================
  // Otsu Threshold (256-bin)
  // ============================================================================
  function computeOtsuThreshold(gray) {
    const hist = new Uint32Array(256);
    const total = gray.length;
    for (let i = 0; i < total; i++) hist[gray[i]]++;

    let sum = 0;
    for (let t = 0; t < 256; t++) sum += t * hist[t];

    let sumB = 0;
    let wB = 0;
    let maxVar = -1;
    let threshold = 0;

    for (let t = 0; t < 256; t++) {
      wB += hist[t];
      if (wB === 0) continue;
      const wF = total - wB;
      if (wF === 0) break;
      sumB += t * hist[t];
      const mB = sumB / wB;
      const mF = (sum - sumB) / wF;
      const betweenVar = wB * wF * (mB - mF) * (mB - mF);
      if (betweenVar > maxVar) {
        maxVar = betweenVar;
        threshold = t;
      }
    }
    return threshold;
  }

  // ============================================================================
  // Operasi Morfologi Biner Cepat (Kernel Elips radius r)
  // ============================================================================
  function makeEllipseOffsets(radius) {
    const offsets = [];
    const r2 = radius * radius + 0.25;
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        if (dx * dx + dy * dy <= r2) {
          offsets.push([dx, dy]);
        }
      }
    }
    return offsets;
  }

  // Untuk kernel besar (mis. deteksi ROI), gunakan separable box erosion/dilation (O(W*H) konstan!)
  function morphBoxSep(mask, width, height, radius, isDilate) {
    const tmp = new Uint8Array(width * height);
    const out = new Uint8Array(width * height);
    const target = isDilate ? 1 : 0;
    const inv = isDilate ? 0 : 1;

    // Horizontal running count
    for (let y = 0; y < height; y++) {
      const row = y * width;
      let count = 0;
      for (let x = 0; x <= Math.min(radius, width - 1); x++) {
        if (mask[row + x] === target) count++;
      }
      for (let x = 0; x < width; x++) {
        tmp[row + x] = count > 0 ? target : inv;
        const addIdx = x + radius + 1;
        const remIdx = x - radius;
        if (addIdx < width && mask[row + addIdx] === target) count++;
        if (remIdx >= 0 && mask[row + remIdx] === target) count--;
      }
    }

    // Vertical running count
    for (let x = 0; x < width; x++) {
      let count = 0;
      for (let y = 0; y <= Math.min(radius, height - 1); y++) {
        if (tmp[y * width + x] === target) count++;
      }
      for (let y = 0; y < height; y++) {
        out[y * width + x] = count > 0 ? target : inv;
        const addIdx = y + radius + 1;
        const remIdx = y - radius;
        if (addIdx < height && tmp[addIdx * width + x] === target) count++;
        if (remIdx >= 0 && tmp[remIdx * width + x] === target) count--;
      }
    }
    return out;
  }

  function morphEllipse(mask, width, height, radius, isDilate) {
    const offsets = makeEllipseOffsets(radius);
    const out = new Uint8Array(width * height);
    const target = isDilate ? 1 : 0;
    const fallback = isDilate ? 0 : 1;

    for (let y = 0; y < height; y++) {
      const row = y * width;
      for (let x = 0; x < width; x++) {
        let hit = false;
        for (let k = 0; k < offsets.length; k++) {
          const nx = x + offsets[k][0];
          const ny = y + offsets[k][1];
          if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
            if (mask[ny * width + nx] === target) {
              hit = true;
              break;
            }
          }
        }
        out[row + x] = hit ? target : fallback;
      }
    }
    return out;
  }

  function morphOpenCloseEllipse7x7(mask, width, height) {
    // Kernel elips 7x7 -> radius = 3
    let m = morphEllipse(mask, width, height, 3, false); // Erode
    m = morphEllipse(m, width, height, 3, true);         // Dilate (Opening)
    m = morphEllipse(m, width, height, 3, true);         // Dilate
    m = morphEllipse(m, width, height, 3, false);        // Erode (Closing)
    return m;
  }

  // Connected Components (4-connectivity BFS cepat pada typed arrays)
  function connectedComponents(mask, width, height) {
    const n = width * height;
    const labels = new Int32Array(n);
    const queue = new Int32Array(n);
    const areas = [0];
    const sumX = [0];
    const sumY = [0];
    let currentLabel = 0;

    for (let i = 0; i < n; i++) {
      if (mask[i] === 0 || labels[i] !== 0) continue;
      currentLabel++;
      let head = 0;
      let tail = 0;
      queue[tail++] = i;
      labels[i] = currentLabel;
      let area = 0;
      let sx = 0;
      let sy = 0;

      while (head < tail) {
        const idx = queue[head++];
        const x = idx % width;
        const y = (idx - x) / width;
        area++;
        sx += x;
        sy += y;

        if (x > 0) {
          const ni = idx - 1;
          if (mask[ni] && labels[ni] === 0) { labels[ni] = currentLabel; queue[tail++] = ni; }
        }
        if (x + 1 < width) {
          const ni = idx + 1;
          if (mask[ni] && labels[ni] === 0) { labels[ni] = currentLabel; queue[tail++] = ni; }
        }
        if (y > 0) {
          const ni = idx - width;
          if (mask[ni] && labels[ni] === 0) { labels[ni] = currentLabel; queue[tail++] = ni; }
        }
        if (y + 1 < height) {
          const ni = idx + width;
          if (mask[ni] && labels[ni] === 0) { labels[ni] = currentLabel; queue[tail++] = ni; }
        }
      }
      areas.push(area);
      sumX.push(sx);
      sumY.push(sy);
    }

    return { count: currentLabel, labels, areas, sumX, sumY };
  }

  function removeSmallComponents(mask, width, height, minArea) {
    const cc = connectedComponents(mask, width, height);
    const out = new Uint8Array(width * height);
    let kept = 0;
    const keepMap = new Uint8Array(cc.count + 1);
    for (let id = 1; id <= cc.count; id++) {
      if (cc.areas[id] >= minArea) {
        keepMap[id] = 1;
        kept++;
      }
    }
    for (let i = 0; i < mask.length; i++) {
      if (keepMap[cc.labels[i]]) out[i] = 1;
    }
    return { mask: out, rawCount: cc.count, cleanCount: kept };
  }

  // ============================================================================
  // TAHAP 1b: Deteksi Otomatis ROI Kertas Acuan HVS A4
  // ============================================================================
  function detectPaperROI(grayBlur, width, height, roiMode) {
    const n = width * height;
    const mask = new Uint8Array(n);

    if (roiMode === "full") {
      mask.fill(1);
      return { mask, method: "full_frame (Ablasi 3)", areaPct: 100.0 };
    }

    if (roiMode === "center60") {
      const y0 = Math.floor(height * 0.2);
      const y1 = Math.floor(height * 0.8);
      const x0 = Math.floor(width * 0.2);
      const x1 = Math.floor(width * 0.8);
      let cnt = 0;
      for (let y = y0; y < y1; y++) {
        const row = y * width;
        for (let x = x0; x < x1; x++) {
          mask[row + x] = 1;
          cnt++;
        }
      }
      return { mask, method: "center_60pct", areaPct: (cnt / n) * 100.0 };
    }

    // Mode "auto": identik dengan stage1_detect_paper_roi di notebook
    let maxVal = 0;
    const hist = new Uint32Array(256);
    for (let i = 0; i < n; i++) {
      const v = grayBlur[i];
      if (v > maxVal) maxVal = v;
      hist[v]++;
    }

    if (maxVal < 15) {
      const y0 = Math.floor(height * 0.3);
      const y1 = Math.floor(height * 0.7);
      const x0 = Math.floor(width * 0.25);
      const x1 = Math.floor(width * 0.75);
      let cnt = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          mask[y * width + x] = 1;
          cnt++;
        }
      }
      return { mask, method: "fallback_pitch_dark", areaPct: (cnt / n) * 100.0 };
    }

    // Persentil ke-2 dan ke-99.5 dari histogram
    const p2Target = n * 0.02;
    const p995Target = n * 0.995;
    let acc = 0, p2 = 0, p995 = 255;
    for (let i = 0; i < 256; i++) {
      acc += hist[i];
      if (acc >= p2Target && p2 === 0 && i > 0) p2 = i;
      if (acc >= p995Target) { p995 = i; break; }
    }
    const span = Math.max(p995 - p2, 1);

    const norm = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const v = ((grayBlur[i] - p2) / span) * 255.0;
      norm[i] = v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
    }

    const thVal = computeOtsuThreshold(norm);
    const bin = new Uint8Array(n);
    for (let i = 0; i < n; i++) bin[i] = norm[i] > thVal ? 1 : 0;

    // Skala radius morfologi proporsional terhadap lebar citra (radius ~17 pada lebar 1024)
    const rMorph = Math.max(5, Math.round((17 * width) / 1024));
    let clean = morphBoxSep(bin, width, height, rMorph, false); // Open: erode
    clean = morphBoxSep(clean, width, height, rMorph, true);    // Open: dilate
    clean = morphBoxSep(clean, width, height, rMorph, true);    // Close: dilate
    clean = morphBoxSep(clean, width, height, rMorph, false);   // Close: erode

    const cc = connectedComponents(clean, width, height);
    let bestCid = -1;
    let bestScore = -1;
    for (let cid = 1; cid <= cc.count; cid++) {
      const area = cc.areas[cid];
      const cx = cc.sumX[cid] / area;
      const cy = cc.sumY[cid] / area;
      if (area > 0.10 * n && cy > 0.22 * height && cy < 0.80 * height) {
        const dist = Math.hypot((cx - width / 2) / width, (cy - height / 2) / height);
        const score = area / (1.0 + 2.0 * dist);
        if (score > bestScore) {
          bestScore = score;
          bestCid = cid;
        }
      }
    }

    if (bestCid !== -1) {
      const rawRoi = new Uint8Array(n);
      for (let i = 0; i < n; i++) if (cc.labels[i] === bestCid) rawRoi[i] = 1;
      const rErode = Math.max(4, Math.round((12 * width) / 1024));
      const eroded = morphBoxSep(rawRoi, width, height, rErode, false);
      let erCnt = 0;
      for (let i = 0; i < n; i++) erCnt += eroded[i];
      const chosen = erCnt > 0.05 * n ? eroded : rawRoi;
      let finalCnt = 0;
      for (let i = 0; i < n; i++) {
        mask[i] = chosen[i];
        finalCnt += chosen[i];
      }
      return { mask, method: "auto_otsu_paper", areaPct: (finalCnt / n) * 100.0 };
    }

    // Fallback crop pusat
    const y0 = Math.floor(height * 0.3);
    const y1 = Math.floor(height * 0.7);
    const x0 = Math.floor(width * 0.25);
    const x1 = Math.floor(width * 0.75);
    let cnt = 0;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        mask[y * width + x] = 1;
        cnt++;
      }
    }
    return { mask, method: "fallback_center", areaPct: (cnt / n) * 100.0 };
  }

  // ============================================================================
  // KLASIFIKASI PENCAHAYAAN BERBASIS DISTRIBUSI HISTOGRAM 0 - 255
  // ============================================================================
  function classifyDistribution(meanVal, rightRatioPct, glareRatioPct, cfg) {
    const minMean = cfg.meanCukupMin;
    const minRight = cfg.rightRatioMinPct;
    const maxMean = cfg.meanBerlebihMax;
    const maxGlare = cfg.glareBerlebihPct;

    if (meanVal > maxMean || glareRatioPct >= maxGlare) {
      return {
        label: "Berlebih",
        code: "berlebih",
        reason: `Distribusi menumpuk di ujung kanan (rata-rata ${meanVal.toFixed(1)}/255, silau ${glareRatioPct.toFixed(1)}%).`,
        advice: "Pencahayaan terlalu kuat/silau di ujung kanan grafik (215–255). Kurangi cahaya langsung atau gunakan difuser/tirai.",
      };
    }
    if (meanVal >= minMean || rightRatioPct >= minRight) {
      return {
        label: "Cukup",
        code: "cukup",
        reason: `Rata-rata ${meanVal.toFixed(1)}/255 (≥${minMean}) dan ${rightRatioPct.toFixed(1)}% grafik distribusi di sisi kanan.`,
        advice: "Pencahayaan ruang belajar sudah CUKUP: distribusi histogram dominan berada di sisi kanan (≥100) tanpa silau berlebih.",
      };
    }
    return {
      label: "Kurang",
      code: "kurang",
      reason: `Rata-rata ${meanVal.toFixed(1)}/255 (<${minMean}) dan grafik distribusi dominan di sisi kiri (${(100 - rightRatioPct).toFixed(1)}%).`,
      advice: "Pencahayaan masih KURANG: sebaran grafik menumpuk di sisi kiri (0–99). Tambahkan lampu meja atau buka tirai jendela.",
    };
  }

  function analyzeFrame(rgbaRaw, width, height, userConfig) {
    const tStart = performance.now();
    const cfg = Object.assign({}, DEFAULT_CONFIG, userConfig || {});
    const n = width * height;

    // --- Baseline Klasik: rerata & distribusi kanan grayscale citra mentah seluruh frame (0-255) ---
    const grayRaw = rgbToGray(rgbaRaw, width, height);
    let rawGraySum = 0;
    let rawRightCnt = 0;
    let rawGlareCnt = 0;
    const rightCut = Math.round(cfg.meanCukupMin);
    for (let i = 0; i < n; i++) {
      const v = grayRaw[i];
      rawGraySum += v;
      if (v >= rightCut) rawRightCnt++;
      if (v >= cfg.glareThreshold) rawGlareCnt++;
    }
    const baselineGrayMean = rawGraySum / n;
    const baselineRightPct = (rawRightCnt / n) * 100.0;
    const baselineGlarePct = (rawGlareCnt / n) * 100.0;

    // --- Tahap 1: Gaussian Filter 5x5 + Deteksi ROI Kertas Acuan ---
    const t1 = performance.now();
    const rgbaBlur = gaussianBlur5x5RGB(rgbaRaw, width, height);
    const grayBlur = rgbToGray(rgbaBlur, width, height);
    const tGaussian = performance.now() - t1;

    const t2 = performance.now();
    const roi = detectPaperROI(grayBlur, width, height, cfg.roiMode);
    const tRoi = performance.now() - t2;

    // --- Tahap 2: Transformasi Intensitas (Invers Gamma sRGB + ITU-R BT.709 Y + Normalisasi EXIF) ---
    // Rumus selaras `stage2_intensity_transform` di src/lighting_pipeline.py:
    //   expFactor = (N^2) / (t * ISO), Y = 0.2126*R_lin + 0.7152*G_lin + 0.0722*B_lin, Y_norm = Y * expFactor
    const t3 = performance.now();
    const N = cfg.fNumber > 0 ? cfg.fNumber : 1.7;
    const tExp = cfg.shutterDenom > 0 ? 1.0 / cfg.shutterDenom : 0.01;
    const iso = cfg.iso > 0 ? cfg.iso : 125;
    const expFactor = cfg.useExifNorm ? (N * N) / (tExp * iso) : 1.0;

    const Ynorm = new Float32Array(n);
    let yMax = 0;
    let roiCount = 0;
    for (let i = 0; i < n; i++) {
      const p = i * 4;
      let r, g, b;
      if (cfg.useGamma) {
        r = SRGB_TO_LIN_LUT[rgbaBlur[p]];
        g = SRGB_TO_LIN_LUT[rgbaBlur[p + 1]];
        b = SRGB_TO_LIN_LUT[rgbaBlur[p + 2]];
      } else {
        r = rgbaBlur[p] / 255.0;
        g = rgbaBlur[p + 1] / 255.0;
        b = rgbaBlur[p + 2] / 255.0;
      }
      const Y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const yn = Y * expFactor;
      Ynorm[i] = yn;
      if (yn > yMax) yMax = yn;
      if (roi.mask[i]) roiCount++;
    }
    const tTransform = performance.now() - t3;

    // --- Tahap 3: Analisis Histogram 256-Bin & Fitur ROI ---
    const t4 = performance.now();
    const histRoi = new Uint32Array(256);
    const roiYnVals = new Float32Array(Math.max(roiCount, 1));
    let roiGraySum = 0;
    let roiR = 0, roiG = 0, roiB = 0;
    let darkPixCnt = 0, glarePixCnt = 0, rightPixCnt = 0;
    let roiYnSum = 0;
    let kIdx = 0;

    for (let i = 0; i < n; i++) {
      if (!roi.mask[i]) continue;
      const gv = grayBlur[i];
      histRoi[gv]++;
      roiGraySum += gv;
      if (gv < cfg.darkPixelThreshold) darkPixCnt++;
      if (gv >= rightCut) rightPixCnt++;
      if (gv >= cfg.glareThreshold) glarePixCnt++;
      const p = i * 4;
      roiR += rgbaBlur[p];
      roiG += rgbaBlur[p + 1];
      roiB += rgbaBlur[p + 2];
      const yn = Ynorm[i];
      roiYnSum += yn;
      roiYnVals[kIdx++] = yn;
    }

    const denomRoi = Math.max(roiCount, 1);
    const grayRoiMean = roiGraySum / denomRoi;
    const rightRatioRoiPct = (rightPixCnt / denomRoi) * 100.0;
    const leftRatioRoiPct = 100.0 - rightRatioRoiPct;
    const darkRatioRoiPct = (darkPixCnt / denomRoi) * 100.0;
    const glareRatioRoiPct = (glarePixCnt / denomRoi) * 100.0;

    // Persentil P5, Median (P50), P95, Trimmed Mean P5-P95 (0-255), Simpangan Baku, dan Entropi Shannon
    let acc = 0, p5 = 0, median = 0, p95 = 255;
    let foundP5 = false, foundMed = false, foundP95 = false;
    let entropy = 0;
    let varSum = 0;
    for (let b = 0; b < 256; b++) {
      const c = histRoi[b];
      if (c > 0) {
        const prob = c / denomRoi;
        entropy -= prob * Math.log2(prob);
        const diff = b - grayRoiMean;
        varSum += c * diff * diff;
      }
      acc += c;
      if (!foundP5 && acc >= denomRoi * 0.05) { p5 = b; foundP5 = true; }
      if (!foundMed && acc >= denomRoi * 0.50) { median = b; foundMed = true; }
      if (!foundP95 && acc >= denomRoi * 0.95) { p95 = b; foundP95 = true; }
    }
    const grayRoiStd = Math.sqrt(varSum / denomRoi);
    const uniformity = p5 / Math.max(grayRoiMean, 1e-6);
    const rbRatio = roiR / Math.max(roiB, 1e-6);

    // Trimmed Mean P5-P95 pada skala 0-255 (meredam piksel tepi/silau ekstrem)
    let trimGraySum = 0, trimGrayCnt = 0;
    for (let b = p5; b <= p95; b++) {
      trimGraySum += b * histRoi[b];
      trimGrayCnt += histRoi[b];
    }
    const grayRoiTrimmed = trimGrayCnt > 0 ? trimGraySum / trimGrayCnt : grayRoiMean;
    const scoreMean0255 = cfg.useTrimmedP5P95 ? grayRoiTrimmed : grayRoiMean;

    // P5-P95 Trimmed Mean pada Y_norm (untuk statistik peta luminans)
    const ynMeanAll = roiYnSum / denomRoi;
    let ynFeature = ynMeanAll;
    if (cfg.useTrimmedP5P95 && roiCount > 20) {
      roiYnVals.sort();
      const loIdx = Math.floor(roiCount * 0.05);
      const hiIdx = Math.max(loIdx + 1, Math.floor(roiCount * 0.95));
      let trimSum = 0;
      for (let i = loIdx; i < hiIdx; i++) trimSum += roiYnVals[i];
      ynFeature = trimSum / (hiIdx - loIdx);
    }
    const tHist = performance.now() - t4;

    // --- Tahap 4 & 5: Segmentasi Thresholding (Otsu + Silau) & Morfologi 7x7 ---
    const t5 = performance.now();
    let maxGray = 0;
    for (let i = 0; i < n; i++) if (grayBlur[i] > maxGray) maxGray = grayBlur[i];

    let otsuThresh = 0;
    const darkRaw = new Uint8Array(n);
    if (maxGray < 15) {
      darkRaw.fill(1);
    } else {
      otsuThresh = computeOtsuThreshold(grayBlur);
      for (let i = 0; i < n; i++) darkRaw[i] = grayBlur[i] <= otsuThresh ? 1 : 0;
    }

    const glareRaw = new Uint8Array(n);
    for (let i = 0; i < n; i++) glareRaw[i] = grayBlur[i] >= cfg.glareThreshold ? 1 : 0;

    let darkClean = darkRaw;
    let glareClean = glareRaw;
    let compRaw = 0, compClean = 0;

    if (cfg.useMorphology) {
      const minArea = Math.max(25, Math.floor(cfg.minComponentRatio * n));
      const darkMorph = morphOpenCloseEllipse7x7(darkRaw, width, height);
      const darkCC = removeSmallComponents(darkMorph, width, height, minArea);
      darkClean = darkCC.mask;
      compRaw = connectedComponents(darkRaw, width, height).count;
      compClean = darkCC.cleanCount;

      const glareMorph = morphOpenCloseEllipse7x7(glareRaw, width, height);
      glareClean = removeSmallComponents(glareMorph, width, height, Math.max(15, Math.floor(minArea / 8))).mask;
    } else {
      compRaw = connectedComponents(darkRaw, width, height).count;
      compClean = compRaw;
    }

    let darkAreaCnt = 0, glareAreaCnt = 0;
    for (let i = 0; i < n; i++) {
      darkAreaCnt += darkClean[i];
      glareAreaCnt += glareClean[i];
    }
    const darkAreaPct = (darkAreaCnt / n) * 100.0;
    const glareAreaPct = (glareAreaCnt / n) * 100.0;
    const tSegMorph = performance.now() - t5;

    // --- Tahap 6: Penilaian Pencahayaan Berbasis Distribusi Histogram 0-255 ---
    const status = classifyDistribution(scoreMean0255, rightRatioRoiPct, glareRatioRoiPct, cfg);
    const statusBaseline = classifyDistribution(baselineGrayMean, baselineRightPct, baselineGlarePct, cfg);

    const totalMs = performance.now() - tStart;

    return {
      width,
      height,
      meanIntensity: scoreMean0255,
      baselineIntensity: baselineGrayMean,
      rightRatioPct: rightRatioRoiPct,
      leftRatioPct: leftRatioRoiPct,
      baselineRightPct,
      status,
      statusBaseline,
      features: {
        baselineGrayMean,
        yNormFeature: ynFeature,
        yNormMean: ynMeanAll,
        expFactor,
        grayRoiMean,
        grayRoiTrimmed,
        grayRoiMedian: median,
        grayRoiP5: p5,
        grayRoiP95: p95,
        grayRoiStd,
        entropy,
        uniformity,
        rbRatio,
        rightRatioRoiPct,
        leftRatioRoiPct,
        darkRatioRoiPct,
        glareRatioRoiPct,
        otsuThresh,
        darkAreaPct,
        glareAreaPct,
        compRaw,
        compClean,
        roiMethod: roi.method,
        roiAreaPct: roi.areaPct,
      },
      timing: {
        gaussianMs: tGaussian,
        roiMs: tRoi,
        transformMs: tTransform,
        histMs: tHist,
        segMorphMs: tSegMorph,
        totalMs,
      },
      buffers: {
        rgbaBlur,
        roiMask: roi.mask,
        Ynorm,
        yMax,
        histRoi,
        darkClean,
        glareClean,
      },
    };
  }

  // ============================================================================
  // RENDERER 3 PANEL VISUALISASI (ROI Overlay, Heatmap Inferno, Problem Map)
  // ============================================================================
  function renderVisualPanels(result) {
    const { width, height, buffers } = result;
    const { rgbaBlur, roiMask, Ynorm, yMax, darkClean, glareClean } = buffers;
    const n = width * height;

    const roiOverlay = new Uint8ClampedArray(rgbaBlur);
    const heatmap = new Uint8ClampedArray(n * 4);
    const problemMap = new Uint8ClampedArray(n * 4);
    const scaleY = yMax > 1e-6 ? 255.0 / yMax : 0;

    for (let y = 0; y < height; y++) {
      const row = y * width;
      for (let x = 0; x < width; x++) {
        const i = row + x;
        const p = i * 4;

        // 1. Kontur ROI hijau neon (tebal 2px)
        if (roiMask[i]) {
          const isEdge =
            x < 2 || x >= width - 2 || y < 2 || y >= height - 2 ||
            !roiMask[i - 1] || !roiMask[i + 1] ||
            !roiMask[i - width] || !roiMask[i + width] ||
            !roiMask[i - 2] || !roiMask[i + 2] ||
            !roiMask[i - 2 * width] || !roiMask[i + 2 * width];
          if (isEdge) {
            roiOverlay[p] = 0;
            roiOverlay[p + 1] = 255;
            roiOverlay[p + 2] = 95;
            roiOverlay[p + 3] = 255;
          }
        }

        // 2. Heatmap Inferno Y_norm
        const cIdx = Math.min(255, Math.max(0, Math.round(Ynorm[i] * scaleY))) * 3;
        heatmap[p] = INFERNO_LUT[cIdx];
        heatmap[p + 1] = INFERNO_LUT[cIdx + 1];
        heatmap[p + 2] = INFERNO_LUT[cIdx + 2];
        heatmap[p + 3] = 255;

        // 3. Peta Masalah (Biru = Gelap Otsu+Morfologi, Merah = Silau >= 240)
        let r = rgbaBlur[p], g = rgbaBlur[p + 1], b = rgbaBlur[p + 2];
        if (glareClean[i]) {
          r = Math.round(r * 0.25 + 255 * 0.75);
          g = Math.round(g * 0.25 + 30 * 0.75);
          b = Math.round(b * 0.25 + 30 * 0.75);
        } else if (darkClean[i]) {
          r = Math.round(r * 0.55 + 30 * 0.45);
          g = Math.round(g * 0.55 + 95 * 0.45);
          b = Math.round(b * 0.55 + 235 * 0.45);
        }
        problemMap[p] = r;
        problemMap[p + 1] = g;
        problemMap[p + 2] = b;
        problemMap[p + 3] = 255;
      }
    }

    return { roiOverlay, heatmap, problemMap };
  }

  const LightPipeline = {
    DEFAULT_CONFIG,
    SRGB_TO_LIN_LUT,
    analyzeFrame,
    renderVisualPanels,
    classifyDistribution,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = LightPipeline;
  } else {
    global.LightPipeline = LightPipeline;
  }
})(typeof window !== "undefined" ? window : globalThis);
