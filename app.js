/**
 * app.js — Kontroler Kamera Belakang HP, Grafik Pencahayaan Ruangan Real-Time,
 * Unggah Foto EXIF, dan Visualisasi 4-Panel Pengolahan Citra.
 */

(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);

  // DOM References
  const videoEl = $("videoEl");
  const previewCanvas = $("previewCanvas");
  const workCanvas = $("workCanvas");
  const guideOverlay = $("guideOverlay");
  const emptyPrompt = $("emptyPrompt");
  const camStatusBadge = $("camStatusBadge");
  const exifBanner = $("exifBanner");

  const btnStartCam = $("btnStartCam");
  const btnLiveScan = $("btnLiveScan");
  const btnSnap = $("btnSnap");
  const btnSwitchCam = $("btnSwitchCam");
  const btnStopCam = $("btnStopCam");
  const fileInput = $("fileInput");
  const btnClearGraph = $("btnClearGraph");
  const btnExportCsv = $("btnExportCsv");
  const btnResetCfg = $("btnResetCfg");

  // 4-panel canvases + room graph canvas
  const canvasRoi = $("canvasRoi");
  const canvasHeatmap = $("canvasHeatmap");
  const canvasHist = $("canvasHist");
  const canvasProblem = $("canvasProblem");
  const roomGraphCanvas = $("roomGraphCanvas");

  // State
  let mediaStream = null;
  let facingMode = "environment"; // Default kamera belakang HP
  let liveTimer = null;
  let isLiveScanning = false;
  let lastImageData = null;       // Simpan frame terakhir agar ubah toggle ablasi langsung re-run
  let lastSourceLabel = "";
  const historyLog = [];          // Riwayat pembacaan untuk grafik ruangan & ekspor CSV
  const MAX_HISTORY = 60;

  // ============================================================================
  // KONFIGURASI DARI UI
  // ============================================================================
  function getConfigFromUI() {
    return {
      roiMode: $("cfgRoiMode").value,
      iso: parseFloat($("cfgIso").value) || 125,
      shutterDenom: parseFloat($("cfgShutter").value) || 100,
      fNumber: parseFloat($("cfgFnum").value) || 1.7,
      beta0: parseFloat($("cfgBeta0").value) || 5.8623,
      beta1: parseFloat($("cfgBeta1").value) || 0.9139,
      luxLower: parseFloat($("cfgLuxLower").value) || 350,
      luxUpper: parseFloat($("cfgLuxUpper").value) || 750,
      useGamma: $("chkGamma").checked,
      useExifNorm: $("chkExif").checked,
      useTrimmedP5P95: $("chkTrim").checked,
      useMorphology: $("chkMorph").checked,
    };
  }

  function updateExifBanner(sourceText) {
    const cfg = getConfigFromUI();
    exifBanner.innerHTML =
      `${sourceText ? `<strong>${sourceText}</strong> &middot; ` : ""}` +
      `ISO <strong>${cfg.iso}</strong> &middot; Shutter <strong>1/${Math.round(cfg.shutterDenom)} s</strong> &middot; ` +
      `<strong>f/${cfg.fNumber.toFixed(1)}</strong> &middot; ` +
      `ln(&Ecirc;) = ${cfg.beta0.toFixed(4)} + ${cfg.beta1.toFixed(4)}&middot;ln(Y<sub>norm</sub>)`;
  }

  // ============================================================================
  // KAMERA BELAKANG HP (WebRTC getUserMedia)
  // ============================================================================
  async function startCamera(mode) {
    stopCamera();
    facingMode = mode || "environment";

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      alert("Browser tidak mendukung akses kamera (pastikan dibuka lewat HTTPS / GitHub Pages).");
      return;
    }

    try {
      const constraints = {
        audio: false,
        video: {
          facingMode: { ideal: facingMode },
          width: { ideal: 1280 },
          height: { ideal: 960 },
        },
      };
      mediaStream = await navigator.mediaDevices.getUserMedia(constraints);
      videoEl.srcObject = mediaStream;
      await videoEl.play();

      videoEl.classList.remove("hidden");
      previewCanvas.classList.add("hidden");
      emptyPrompt.classList.add("hidden");
      guideOverlay.classList.add("active");

      btnLiveScan.disabled = false;
      btnSnap.disabled = false;
      btnSwitchCam.disabled = false;
      btnStopCam.classList.remove("hidden");
      btnStartCam.classList.add("hidden");

      camStatusBadge.textContent = facingMode === "environment" ? "Kamera Belakang Aktif" : "Kamera Depan Aktif";
      camStatusBadge.className = "status-pill status-live";

      // Coba baca pengaturan eksposur perangkat keras jika didukung Chrome Android
      const track = mediaStream.getVideoTracks()[0];
      if (track && typeof track.getSettings === "function") {
        const st = track.getSettings();
        let hwNote = facingMode === "environment" ? "Kamera Belakang" : "Kamera Depan";
        if (st.iso) {
          $("cfgIso").value = Math.round(st.iso);
          hwNote += " (EXIF/Track Live)";
        }
        if (st.exposureTime && st.exposureTime > 0) {
          // Pada Chrome Android exposureTime biasanya dalam satuan 100µs (10^-4 s)
          const sec = st.exposureTime > 1 ? st.exposureTime * 1e-4 : st.exposureTime;
          if (sec > 0 && sec < 1) {
            $("cfgShutter").value = Math.round(1 / sec);
          }
        }
        updateExifBanner(hwNote);
      } else {
        updateExifBanner(facingMode === "environment" ? "Kamera Belakang" : "Kamera Depan");
      }
    } catch (err) {
      console.error("Camera error:", err);
      alert(
        "Gagal membuka kamera: " +
          err.message +
          "\nPastikan izin kamera diaktifkan dan halaman dibuka melalui HTTPS (GitHub Pages / localhost)."
      );
    }
  }

  function stopLiveScan() {
    if (liveTimer) {
      clearInterval(liveTimer);
      liveTimer = null;
    }
    isLiveScanning = false;
    btnLiveScan.textContent = "▶ Mulai Grafik Live";
    if (mediaStream) {
      camStatusBadge.textContent = facingMode === "environment" ? "Kamera Belakang Aktif" : "Kamera Depan Aktif";
      camStatusBadge.className = "status-pill status-live";
    }
  }

  function stopCamera() {
    stopLiveScan();
    if (mediaStream) {
      mediaStream.getTracks().forEach((t) => t.stop());
      mediaStream = null;
    }
    videoEl.srcObject = null;
    guideOverlay.classList.remove("active");
    btnLiveScan.disabled = true;
    btnSnap.disabled = true;
    btnSwitchCam.disabled = true;
    btnStopCam.classList.add("hidden");
    btnStartCam.classList.remove("hidden");
    camStatusBadge.textContent = "Kamera Nonaktif";
    camStatusBadge.className = "status-pill status-idle";
    if (!lastImageData) {
      emptyPrompt.classList.remove("hidden");
    }
  }

  function toggleLiveScan() {
    if (!mediaStream) return;
    if (isLiveScanning) {
      stopLiveScan();
      return;
    }
    isLiveScanning = true;
    btnLiveScan.textContent = "⏸ Jeda Grafik Live";
    camStatusBadge.textContent = "Memindai Real-Time...";
    camStatusBadge.className = "status-pill status-scan";

    // Jalankan segera + interval 550 ms (resolusi kerja 480 px agar lancar di HP)
    captureVideoAndAnalyze(480, true);
    liveTimer = setInterval(() => {
      if (isLiveScanning && mediaStream) {
        captureVideoAndAnalyze(480, true);
      }
    }, 550);
  }

  function captureVideoAndAnalyze(targetWidth, pushToHistory) {
    if (!videoEl.videoWidth || !videoEl.videoHeight) return;
    const vw = videoEl.videoWidth;
    const vh = videoEl.videoHeight;
    const w = Math.min(targetWidth, vw);
    const h = Math.round((vh * w) / vw);

    workCanvas.width = w;
    workCanvas.height = h;
    const ctx = workCanvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(videoEl, 0, 0, w, h);
    const imgData = ctx.getImageData(0, 0, w, h);

    // Sync track ISO jika kamera Android melaporkan perubahan otomatis
    const track = mediaStream ? mediaStream.getVideoTracks()[0] : null;
    if (track && typeof track.getSettings === "function") {
      const st = track.getSettings();
      if (st.iso && st.iso > 0) $("cfgIso").value = Math.round(st.iso);
    }

    lastImageData = imgData;
    lastSourceLabel = facingMode === "environment" ? "Kamera Belakang" : "Kamera Depan";
    runAndDisplay(imgData, lastSourceLabel, pushToHistory);
  }

  // ============================================================================
  // UNGGAH FOTO (DENGAN EKSTRAKSI EXIF OTOMATIS)
  // ============================================================================
  async function handleFileUpload(file) {
    if (!file) return;
    stopCamera();

    // 1. Baca metadata EXIF dari file JPEG asli
    let exifLabel = `File: ${file.name}`;
    try {
      const buf = await file.arrayBuffer();
      const exif = ExifReader.parseExifFromArrayBuffer(buf);
      if (exif.found) {
        if (exif.iso) $("cfgIso").value = Math.round(exif.iso);
        if (exif.exposureTime && exif.exposureTime > 0) {
          $("cfgShutter").value = Math.round(1 / exif.exposureTime);
        }
        if (exif.fNumber && exif.fNumber > 0) {
          $("cfgFnum").value = exif.fNumber.toFixed(1);
        }
        exifLabel += exif.model ? ` (${exif.model}, EXIF terdeteksi)` : " (EXIF terdeteksi)";
      } else {
        exifLabel += " (tanpa EXIF, pakai baku)";
      }
    } catch (e) {
      console.warn("EXIF read skipped:", e);
    }

    // 2. Decode gambar & resize ke lebar maks 768 px (cepat & presisi tinggi)
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const maxW = 768;
      const w = Math.min(maxW, img.naturalWidth);
      const h = Math.round((img.naturalHeight * w) / img.naturalWidth);

      workCanvas.width = w;
      workCanvas.height = h;
      const wctx = workCanvas.getContext("2d", { willReadFrequently: true });
      wctx.drawImage(img, 0, 0, w, h);
      const imgData = wctx.getImageData(0, 0, w, h);

      // Tampilkan di preview utama
      previewCanvas.width = w;
      previewCanvas.height = h;
      previewCanvas.getContext("2d").putImageData(imgData, 0, 0);
      videoEl.classList.add("hidden");
      emptyPrompt.classList.add("hidden");
      previewCanvas.classList.remove("hidden");

      camStatusBadge.textContent = "Mode Foto Unggahan";
      camStatusBadge.className = "status-pill status-live";

      lastImageData = imgData;
      lastSourceLabel = exifLabel;
      runAndDisplay(imgData, exifLabel, true);
    };
    img.src = url;
  }

  // ============================================================================
  // EKSEKUSI PIPELINE & UPDATE SELURUH UI + 4 PANEL + GRAFIK RUANGAN
  // ============================================================================
  function runAndDisplay(imgData, sourceLabel, pushToHistory) {
    const cfg = getConfigFromUI();
    updateExifBanner(sourceLabel);

    const res = LightPipeline.analyzeFrame(imgData.data, imgData.width, imgData.height, cfg);
    const panels = LightPipeline.renderVisualPanels(res);

    // 1. Update Hero Card & Metrik
    $("valLuxUsulan").textContent = res.luxEstimated.toFixed(1);
    $("valLuxBaseline").textContent = res.luxBaseline.toFixed(1);
    $("valSniBadge").textContent = res.sni.label.toUpperCase();
    $("valAdvice").textContent = res.sni.advice;
    $("sniHero").className = `sni-hero sni-${res.sni.code}`;
    $("procTimeBadge").textContent = `Waktu: ${res.timing.totalMs.toFixed(0)} ms (${res.width}×${res.height})`;

    const f = res.features;
    $("mDarkArea").textContent = `${f.darkAreaPct.toFixed(1)}%`;
    $("mGlareArea").textContent = `${f.glareAreaPct.toFixed(2)}%`;
    $("mUniformity").textContent = f.uniformity.toFixed(3);
    $("mEntropy").textContent = `${f.entropy.toFixed(2)} bit`;

    let lampTag = "Netral";
    if (f.rbRatio > 1.25) lampTag = "Hangat";
    else if (f.rbRatio < 0.85) lampTag = "Dingin";
    $("mRBRatio").textContent = `${f.rbRatio.toFixed(2)} (${lampTag})`;
    $("mRoiInfo").textContent = `${f.roiAreaPct.toFixed(0)}% (${f.roiMethod})`;
    $("mYnorm").textContent = f.yNormFeature.toFixed(4);
    $("mMorphComp").textContent = `${f.compRaw} → ${f.compClean} komp.`;

    // 2. Render 4-Panel Diagnostik
    drawBufferToCanvas(canvasRoi, panels.roiOverlay, res.width, res.height);
    drawBufferToCanvas(canvasHeatmap, panels.heatmap, res.width, res.height);
    drawHistogram256(canvasHist, res.buffers.histRoi, f.otsuThresh, cfg.darkPixelThreshold, cfg.glareThreshold, f.entropy);
    drawBufferToCanvas(canvasProblem, panels.problemMap, res.width, res.height);

    // 3. Tambah ke Grafik Pencahayaan Ruangan Real-Time
    if (pushToHistory) {
      const now = new Date();
      const timeStr = now.toTimeString().slice(0, 8);
      historyLog.push({
        time: timeStr,
        luxUsulan: res.luxEstimated,
        luxBaseline: res.luxBaseline,
        status: res.sni.label,
        darkPct: f.darkAreaPct,
        glarePct: f.glareAreaPct,
        uniformity: f.uniformity,
        entropy: f.entropy,
        source: sourceLabel,
      });
      if (historyLog.length > MAX_HISTORY) historyLog.shift();
      btnExportCsv.disabled = false;
      drawRoomLightingGraph();
    }
  }

  function drawBufferToCanvas(canvas, rgba, w, h) {
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    ctx.putImageData(new ImageData(rgba, w, h), 0, 0);
  }

  // ============================================================================
  // PANEL 3: HISTOGRAM 256-BIN ROI
  // ============================================================================
  function drawHistogram256(canvas, hist, otsuT, darkT, glareT, entropy) {
    const w = 480, h = 360;
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");

    ctx.fillStyle = "#070d1a";
    ctx.fillRect(0, 0, w, h);

    const pad = { l: 44, r: 16, t: 28, b: 34 };
    const pw = w - pad.l - pad.r;
    const ph = h - pad.t - pad.b;

    let maxH = 1;
    for (let i = 0; i < 256; i++) if (hist[i] > maxH) maxH = hist[i];

    // Grid horizontal
    ctx.strokeStyle = "rgba(148, 163, 184, 0.16)";
    ctx.lineWidth = 1;
    for (let g = 0; g <= 4; g++) {
      const gy = pad.t + (ph * g) / 4;
      ctx.beginPath();
      ctx.moveTo(pad.l, gy);
      ctx.lineTo(pad.l + pw, gy);
      ctx.stroke();
    }

    // Batang histogram
    const barW = pw / 256;
    ctx.fillStyle = "#38bdf8";
    for (let i = 0; i < 256; i++) {
      const bh = (hist[i] / maxH) * ph;
      if (bh > 0) {
        ctx.fillRect(pad.l + i * barW, pad.t + ph - bh, Math.max(barW, 1.4), bh);
      }
    }

    // Garis ambang vertikal
    const drawVLine = (val, color, label) => {
      const x = pad.l + (val / 255) * pw;
      ctx.save();
      ctx.strokeStyle = color;
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(x, pad.t);
      ctx.lineTo(x, pad.t + ph);
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.font = "bold 11px sans-serif";
      ctx.fillText(label, Math.min(x + 4, w - 72), pad.t + 14);
      ctx.restore();
    };

    drawVLine(darkT, "#60a5fa", `Gelap (${darkT})`);
    drawVLine(otsuT, "#fbbf24", `Otsu (${otsuT})`);
    drawVLine(glareT, "#f87171", `Silau (${glareT})`);

    // Sumbu X
    ctx.fillStyle = "#94a3b8";
    ctx.font = "11px sans-serif";
    ctx.textAlign = "center";
    for (const tick of [0, 64, 128, 192, 255]) {
      const tx = pad.l + (tick / 255) * pw;
      ctx.fillText(String(tick), tx, h - 12);
    }
    ctx.textAlign = "left";
    ctx.fillStyle = "#cbd5e1";
    ctx.font = "bold 11px sans-serif";
    ctx.fillText(`Entropi H = ${entropy.toFixed(2)} bit`, pad.l, 17);
  }

  // ============================================================================
  // GRAFIK PENCAHAYAAN RUANGAN REAL-TIME (TIME-SERIES CANVAS)
  // ============================================================================
  function drawRoomLightingGraph() {
    const canvas = roomGraphCanvas;
    const w = canvas.width;
    const h = canvas.height;
    const ctx = canvas.getContext("2d");
    const cfg = getConfigFromUI();

    ctx.fillStyle = "#070d1a";
    ctx.fillRect(0, 0, w, h);

    const pad = { l: 58, r: 24, t: 24, b: 36 };
    const pw = w - pad.l - pad.r;
    const ph = h - pad.t - pad.b;

    if (historyLog.length === 0) {
      $("gCount").textContent = "0";
      $("gMin").textContent = "—";
      $("gAvg").textContent = "—";
      $("gMax").textContent = "—";
      $("gPassPct").textContent = "—";
      ctx.fillStyle = "#64748b";
      ctx.font = "14px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("Belum ada pembacaan. Klik 'Mulai Grafik Live' atau 'Unggah Foto' untuk merekam grafik pencahayaan ruangan.", w / 2, h / 2);
      return;
    }

    // Hitung ringkasan statistik
    const luxArr = historyLog.map((d) => d.luxUsulan);
    const baseArr = historyLog.map((d) => d.luxBaseline);
    const minL = Math.min(...luxArr);
    const maxL = Math.max(...luxArr);
    const avgL = luxArr.reduce((a, b) => a + b, 0) / luxArr.length;
    const passCnt = luxArr.filter((v) => v >= cfg.luxLower && v <= cfg.luxUpper).length;

    $("gCount").textContent = String(historyLog.length);
    $("gMin").textContent = minL.toFixed(1);
    $("gAvg").textContent = avgL.toFixed(1);
    $("gMax").textContent = maxL.toFixed(1);
    $("gPassPct").textContent = `${((passCnt / luxArr.length) * 100).toFixed(0)}% (${passCnt}/${luxArr.length})`;

    const yMax = Math.max(cfg.luxUpper * 1.12, maxL * 1.18, Math.max(...baseArr) * 1.15, 420);
    const yToPx = (v) => pad.t + ph - (Math.min(v, yMax) / yMax) * ph;
    const xToPx = (idx) =>
      historyLog.length === 1 ? pad.l + pw / 2 : pad.l + (idx / (historyLog.length - 1)) * pw;

    // Pita zona nyaman SNI (350 - 750 lux)
    const yTopCukup = yToPx(cfg.luxUpper);
    const yBotCukup = yToPx(cfg.luxLower);
    ctx.fillStyle = "rgba(16, 185, 129, 0.09)";
    ctx.fillRect(pad.l, yTopCukup, pw, Math.max(0, yBotCukup - yTopCukup));

    // Grid Y + label lux
    ctx.strokeStyle = "rgba(148, 163, 184, 0.14)";
    ctx.fillStyle = "#94a3b8";
    ctx.font = "11px sans-serif";
    ctx.textAlign = "right";
    for (let g = 0; g <= 5; g++) {
      const val = (yMax * g) / 5;
      const py = yToPx(val);
      ctx.beginPath();
      ctx.moveTo(pad.l, py);
      ctx.lineTo(pad.l + pw, py);
      ctx.stroke();
      ctx.fillText(`${Math.round(val)} lx`, pad.l - 8, py + 4);
    }

    // Garis batas SNI 350 & 750
    const drawRefLine = (val, color, txt) => {
      const py = yToPx(val);
      ctx.save();
      ctx.strokeStyle = color;
      ctx.setLineDash([6, 5]);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(pad.l, py);
      ctx.lineTo(pad.l + pw, py);
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.font = "bold 11px sans-serif";
      ctx.textAlign = "left";
      ctx.fillText(txt, pad.l + 8, py - 5);
      ctx.restore();
    };
    drawRefLine(cfg.luxLower, "#34d399", `Batas Bawah SNI (${cfg.luxLower} lx)`);
    drawRefLine(cfg.luxUpper, "#fbbf24", `Batas Atas Nyaman (${cfg.luxUpper} lx)`);

    // Kurva Baseline (merah putus-putus)
    ctx.save();
    ctx.strokeStyle = "rgba(248, 113, 113, 0.78)";
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 2;
    ctx.beginPath();
    historyLog.forEach((d, i) => {
      const x = xToPx(i), y = yToPx(d.luxBaseline);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.stroke();
    ctx.restore();

    // Area gradien & kurva Metode Usulan (biru-cyan solid)
    ctx.save();
    const grad = ctx.createLinearGradient(0, pad.t, 0, pad.t + ph);
    grad.addColorStop(0, "rgba(56, 189, 248, 0.34)");
    grad.addColorStop(1, "rgba(56, 189, 248, 0.0)");
    ctx.beginPath();
    historyLog.forEach((d, i) => {
      const x = xToPx(i), y = yToPx(d.luxUsulan);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.lineTo(xToPx(historyLog.length - 1), pad.t + ph);
    ctx.lineTo(xToPx(0), pad.t + ph);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    historyLog.forEach((d, i) => {
      const x = xToPx(i), y = yToPx(d.luxUsulan);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.stroke();

    // Titik sampel Metode Usulan
    historyLog.forEach((d, i) => {
      const x = xToPx(i), y = yToPx(d.luxUsulan);
      ctx.beginPath();
      ctx.arc(x, y, 4.2, 0, Math.PI * 2);
      ctx.fillStyle = d.luxUsulan < cfg.luxLower ? "#f87171" : d.luxUsulan > cfg.luxUpper ? "#fbbf24" : "#34d399";
      ctx.fill();
      ctx.strokeStyle = "#070d1a";
      ctx.lineWidth = 1.4;
      ctx.stroke();
    });
    ctx.restore();

    // Label waktu sumbu X
    ctx.fillStyle = "#94a3b8";
    ctx.font = "10.5px sans-serif";
    ctx.textAlign = "center";
    const step = Math.max(1, Math.ceil(historyLog.length / 8));
    for (let i = 0; i < historyLog.length; i += step) {
      ctx.fillText(historyLog[i].time, xToPx(i), h - 12);
    }

    // Legenda kanan atas
    ctx.textAlign = "right";
    ctx.font = "bold 11px sans-serif";
    ctx.fillStyle = "#38bdf8";
    ctx.fillText("━━ Metode Usulan (Log-Log)", w - pad.r, 15);
    ctx.fillStyle = "#f87171";
    ctx.fillText("┄┄ Baseline (Grayscale)", w - pad.r - 185, 15);
  }

  // ============================================================================
  // EKSPOR CSV LOG
  // ============================================================================
  function exportHistoryCsv() {
    if (historyLog.length === 0) return;
    const header = "Waktu,Lux_Usulan,Lux_Baseline,Status_SNI,Area_Gelap_Pct,Area_Silau_Pct,Keseragaman_P5_Mean,Entropi_Bit,Sumber\n";
    const rows = historyLog
      .map(
        (d) =>
          `${d.time},${d.luxUsulan.toFixed(2)},${d.luxBaseline.toFixed(2)},${d.status},${d.darkPct.toFixed(2)},${d.glarePct.toFixed(2)},${d.uniformity.toFixed(3)},${d.entropy.toFixed(3)},"${d.source}"`
      )
      .join("\n");
    const blob = new Blob([header + rows], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `log_pencahayaan_ruangan_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  // ============================================================================
  // EVENT LISTENERS
  // ============================================================================
  btnStartCam.addEventListener("click", () => startCamera("environment"));
  btnStopCam.addEventListener("click", stopCamera);
  btnSwitchCam.addEventListener("click", () => startCamera(facingMode === "environment" ? "user" : "environment"));
  btnLiveScan.addEventListener("click", toggleLiveScan);
  btnSnap.addEventListener("click", () => captureVideoAndAnalyze(768, true));

  fileInput.addEventListener("change", (e) => {
    if (e.target.files && e.target.files[0]) {
      handleFileUpload(e.target.files[0]);
      e.target.value = "";
    }
  });

  btnClearGraph.addEventListener("click", () => {
    historyLog.length = 0;
    btnExportCsv.disabled = true;
    drawRoomLightingGraph();
  });

  btnExportCsv.addEventListener("click", exportHistoryCsv);

  // Re-run otomatis saat pengguna mengubah toggle ablasi atau parameter kalibrasi
  const reRunInputs = ["cfgRoiMode", "cfgIso", "cfgShutter", "cfgFnum", "cfgBeta0", "cfgBeta1", "cfgLuxLower", "cfgLuxUpper", "chkGamma", "chkExif", "chkTrim", "chkMorph"];
  reRunInputs.forEach((id) => {
    $(id).addEventListener("change", () => {
      updateExifBanner(lastSourceLabel);
      if (lastImageData) {
        runAndDisplay(lastImageData, lastSourceLabel, false);
      }
      drawRoomLightingGraph();
    });
  });

  btnResetCfg.addEventListener("click", () => {
    const d = LightPipeline.DEFAULT_CONFIG;
    $("cfgRoiMode").value = d.roiMode;
    $("cfgIso").value = d.iso;
    $("cfgShutter").value = d.shutterDenom;
    $("cfgFnum").value = d.fNumber;
    $("cfgBeta0").value = d.beta0;
    $("cfgBeta1").value = d.beta1;
    $("cfgLuxLower").value = d.luxLower;
    $("cfgLuxUpper").value = d.luxUpper;
    $("chkGamma").checked = d.useGamma;
    $("chkExif").checked = d.useExifNorm;
    $("chkTrim").checked = d.useTrimmedP5P95;
    $("chkMorph").checked = d.useMorphology;
    updateExifBanner(lastSourceLabel);
    if (lastImageData) runAndDisplay(lastImageData, lastSourceLabel, false);
    drawRoomLightingGraph();
  });

  // Render grafik kosong awal
  updateExifBanner("");
  drawRoomLightingGraph();
})();
