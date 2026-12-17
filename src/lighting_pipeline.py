"""Modul inti pipeline Pengolahan Citra Digital untuk analisis pencahayaan ruang belajar.

Diekstrak 1:1 dari ``Notebook_Tubes_PCD_Pencahayaan.ipynb`` (Tugas Besar IF25-40410,
Institut Teknologi Sumatera, 2026/2027) agar dapat dipakai ulang secara modular maupun
melalui antarmuka CLI tanpa mengubah logika maupun hasil perhitungan notebook.

Tahapan Pipeline:
    1. Pra-pemrosesan (``exif_transpose``, resize lebar 1024 px, Gaussian filter 5x5)
       & deteksi otomatis ROI kertas acuan HVS A4 (``auto_otsu_paper``).
    2. Transformasi intensitas: invers gamma sRGB (IEC 61966-2-1), luminans relatif
       ITU-R BT.709 (Y), dan normalisasi eksposur EXIF ``Y_norm = Y * N^2 / (t * ISO)``.
    3. Analisis histogram 256-bin pada ROI: rerata, median, P5, P95, simpangan baku,
       entropi Shannon, rasio gelap/silau, keseragaman P5/mean, serta trimmed mean P5-P95.
    4. Segmentasi thresholding: Otsu otomatis untuk area gelap, ambang tetap ``I >= 240``
       untuk area silau, serta pembanding Adaptive Thresholding & ambang tetap ``T = 100``.
    5. Operasi morfologi: Opening & Closing kernel elips 7x7 ditambah penghapusan komponen
       terhubung kecil (< 0,3% luas citra).
    6. Kalibrasi regresi log-log (``ln E = 5.8623 + 0.9139 * ln Y_norm``) dan pembanding
       Baseline klasik (regresi linier grayscale seluruh citra).
"""

from __future__ import annotations

import argparse
import json
import math
import time
from pathlib import Path
from typing import Any, Dict, Optional, Tuple

import cv2
import numpy as np
from PIL import ExifTags, Image, ImageOps

# ==============================================================================
# KONSTANTA BAKU PIPELINE & KALIBRASI (SESUAI NOTEBOOK)
# ==============================================================================
TARGET_WIDTH: int = 1024
GAUSSIAN_KSIZE: Tuple[int, int] = (5, 5)
MORPH_KSIZE: Tuple[int, int] = (7, 7)

STD_ISO: float = 125.0
STD_SHUTTER_DENOM: float = 100.0
STD_FNUM: float = 1.7

DARK_PIXEL_THRESHOLD: int = 50
GLARE_THRESHOLD: int = 240
FIXED_DARK_THRESHOLD: int = 100
MIN_COMPONENT_RATIO: float = 0.003

LUX_LOWER: float = 350.0  # SNI 6197:2020 batas bawah Cukup (ruang baca/belajar)
LUX_UPPER: float = 750.0  # EN 12464-1 batas atas Cukup (nyaman)

# Parameter regresi hasil kalibrasi Tahap 1 (ISO 125, n=14 kondisi Lux > 0)
BETA0_LOGLOG: float = 5.8623
BETA1_LOGLOG: float = 0.9139

# Parameter pembanding Baseline klasik (All Tahap 1, n=16)
BASELINE_INTERCEPT: float = -41.5663
BASELINE_SLOPE: float = 2.2438


# ==============================================================================
# UTILITAS EXIF & KLASIFIKASI
# ==============================================================================
def read_exif_metadata(img_path: str | Path) -> Dict[str, Any]:
    """Membaca metadata EXIF (ISO, ExposureTime, FNumber, orientasi, perangkat) dari citra."""
    path = Path(img_path)
    with Image.open(path) as im:
        raw = im._getexif() or {}
        orig_w, orig_h = im.size
    exif = {ExifTags.TAGS.get(k, k): v for k, v in raw.items()}

    def _to_float(val: Any) -> float:
        try:
            return float(val)
        except Exception:
            return math.nan

    return {
        "file_name": path.name,
        "file_path": str(path),
        "orig_w": orig_w,
        "orig_h": orig_h,
        "orientation": int(exif.get("Orientation", 1)),
        "camera_make": str(exif.get("Make", "")),
        "camera_model": str(exif.get("Model", "")),
        "datetime_orig": str(exif.get("DateTimeOriginal", "")),
        "iso": _to_float(exif.get("ISOSpeedRatings", exif.get("PhotographicSensitivity", math.nan))),
        "exposure_time": _to_float(exif.get("ExposureTime", math.nan)),
        "f_number": _to_float(exif.get("FNumber", math.nan)),
        "white_balance_mode": exif.get("WhiteBalance", None),
    }


def classify_sni(lux: float, lower: float = LUX_LOWER, upper: float = LUX_UPPER) -> str:
    """Mengklasifikasikan iluminans (lux) berdasarkan ambang SNI 6197:2020 & EN 12464-1."""
    if math.isnan(lux):
        return "Tidak Diketahui"
    if lux < lower:
        return "Kurang"
    if lux > upper:
        return "Berlebih"
    return "Cukup"


def classify_diagnostic_tier(lux: float) -> str:
    """Klasifikasi diagnostik 3-tingkat sub-SNI (<10 lx, 10-100 lx, 100-350 lx)."""
    if lux < 10.0:
        return "Gelap (<10 lx)"
    if lux < 100.0:
        return "Redup (10-100 lx)"
    return "Terang Sub-SNI (100-350 lx)"


# ==============================================================================
# TAHAP 1: PRA-PEMROSESAN & DETEKSI OTOMATIS ROI KERTAS HVS A4
# ==============================================================================
def stage1_preprocess(
    img_path: str | Path,
    target_width: int = TARGET_WIDTH,
    gaussian_ksize: Tuple[int, int] = GAUSSIAN_KSIZE,
) -> Tuple[np.ndarray, np.ndarray, Dict[str, float]]:
    """Tahap 1a: Load dengan orientasi EXIF, resize lebar 1024 px, dan Gaussian filter 5x5."""
    t0 = time.perf_counter()
    with Image.open(img_path) as im:
        im = ImageOps.exif_transpose(im).convert("RGB")
        w, h = im.size
        new_h = int(round(h * target_width / w))
        im_resized = im.resize((target_width, new_h), Image.Resampling.LANCZOS)
        rgb_raw = np.array(im_resized)
    t_load = time.perf_counter() - t0

    t1 = time.perf_counter()
    rgb_blur = cv2.GaussianBlur(rgb_raw, gaussian_ksize, 0)
    t_blur = time.perf_counter() - t1
    return rgb_raw, rgb_blur, {"t_load_resize": t_load, "t_gaussian": t_blur}


def stage1_detect_paper_roi(
    rgb_blur: np.ndarray,
    is_tahap1: bool = False,
) -> Tuple[np.ndarray, Tuple[int, int, int, int], str, float]:
    """Tahap 1b: Pemilihan ROI kertas acuan (HVS A4 putih).

    - Tahap 1 (foto kertas penuh): crop 60% tengah untuk menghindari vignetting lensa di tepi.
    - Tahap 2 (foto meja belajar): peregangan kontras persentil (P2-P99.5) -> Otsu ->
      morfologi open/close 35x35 -> komponen terbesar dekat pusat citra -> erosi pengaman 25 px.
    """
    t0 = time.perf_counter()
    h, w = rgb_blur.shape[:2]

    if is_tahap1:
        y0, y1 = int(h * 0.20), int(h * 0.80)
        x0, x1 = int(w * 0.20), int(w * 0.80)
        mask = np.zeros((h, w), dtype=np.uint8)
        mask[y0:y1, x0:x1] = 255
        bbox = (x0, y0, x1 - x0, y1 - y0)
        return mask, bbox, "center_60pct", time.perf_counter() - t0

    gray = cv2.cvtColor(rgb_blur, cv2.COLOR_RGB2GRAY)
    if gray.max() < 15:
        y0, y1 = int(h * 0.30), int(h * 0.70)
        x0, x1 = int(w * 0.25), int(w * 0.75)
        mask = np.zeros((h, w), dtype=np.uint8)
        mask[y0:y1, x0:x1] = 255
        return mask, (x0, y0, x1 - x0, y1 - y0), "fallback_pitch_dark", time.perf_counter() - t0

    p2, p995 = np.percentile(gray, (2.0, 99.5))
    if p995 > p2 + 1e-3:
        norm = np.clip((gray.astype(np.float32) - p2) / (p995 - p2) * 255.0, 0, 255).astype(np.uint8)
    else:
        norm = gray.copy()

    _, th = cv2.threshold(norm, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    k_morph = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (35, 35))
    clean = cv2.morphologyEx(th, cv2.MORPH_OPEN, k_morph)
    clean = cv2.morphologyEx(clean, cv2.MORPH_CLOSE, k_morph)

    num_labels, labels, stats, centroids = cv2.connectedComponentsWithStats(clean, connectivity=8)
    best_cid, best_score = -1, -1.0
    for cid in range(1, num_labels):
        area = stats[cid, cv2.CC_STAT_AREA]
        cx, cy = centroids[cid]
        if area > 0.10 * h * w and 0.22 * h < cy < 0.80 * h:
            dist = math.hypot((cx - w / 2.0) / w, (cy - h / 2.0) / h)
            score = area / (1.0 + 2.0 * dist)
            if score > best_score:
                best_cid, best_score = cid, score

    if best_cid != -1:
        mask = (labels == best_cid).astype(np.uint8) * 255
        k_erode = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (25, 25))
        mask_eroded = cv2.erode(mask, k_erode)
        if np.count_nonzero(mask_eroded) > 0.05 * h * w:
            mask = mask_eroded
        ys, xs = np.where(mask > 0)
        bbox = (int(xs.min()), int(ys.min()), int(xs.max() - xs.min()), int(ys.max() - ys.min()))
        method = "auto_otsu_paper"
    else:
        y0, y1 = int(h * 0.30), int(h * 0.70)
        x0, x1 = int(w * 0.25), int(w * 0.75)
        mask = np.zeros((h, w), dtype=np.uint8)
        mask[y0:y1, x0:x1] = 255
        bbox = (x0, y0, x1 - x0, y1 - y0)
        method = "fallback_center"

    return mask, bbox, method, time.perf_counter() - t0


# ==============================================================================
# TAHAP 2: TRANSFORMASI INTENSITAS (INVERS GAMMA sRGB + BT.709 + EXIF)
# ==============================================================================
def stage2_intensity_transform(
    rgb: np.ndarray,
    f_number: float = STD_FNUM,
    exposure_time: float = 1.0 / STD_SHUTTER_DENOM,
    iso: float = STD_ISO,
) -> Dict[str, Any]:
    """Tahap 2: Invers gamma sRGB (IEC 61966-2-1), luminans BT.709, dan normalisasi EXIF.

    Persamaan:
        C_lin  = C / 12.92                             jika C <= 0.04045
               = ((C + 0.055) / 1.055) ^ 2.4           jika C > 0.04045
        Y_lin  = 0.2126 R_lin + 0.7152 G_lin + 0.0722 B_lin
        Y_norm = Y_lin * (N^2) / (t * ISO)
    """
    t0 = time.perf_counter()
    c = rgb.astype(np.float64) / 255.0
    rgb_lin = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    y_lin = 0.2126 * rgb_lin[:, :, 0] + 0.7152 * rgb_lin[:, :, 1] + 0.0722 * rgb_lin[:, :, 2]
    y_srgb = 0.2126 * c[:, :, 0] + 0.7152 * c[:, :, 1] + 0.0722 * c[:, :, 2]

    n_val = f_number if (not math.isnan(f_number) and f_number > 0) else STD_FNUM
    t_exp = exposure_time if (not math.isnan(exposure_time) and exposure_time > 0) else (1.0 / STD_SHUTTER_DENOM)
    iso_val = iso if (not math.isnan(iso) and iso > 0) else STD_ISO
    exp_factor = (n_val ** 2) / (t_exp * iso_val)

    return {
        "Y_lin": y_lin,
        "Y_norm": y_lin * exp_factor,
        "Y_srgb": y_srgb,
        "Y_srgb_norm": y_srgb * exp_factor,
        "exp_factor": exp_factor,
        "t_transform": time.perf_counter() - t0,
    }


# ==============================================================================
# TAHAP 3: ANALISIS HISTOGRAM 256-BIN & EKSTRAKSI FITUR ROI
# ==============================================================================
def stage3_histogram_features(
    rgb_blur: np.ndarray,
    y_norm: np.ndarray,
    roi_mask: np.ndarray,
) -> Dict[str, Any]:
    """Tahap 3: Analisis histogram 256-bin dan ekstraksi fitur tingkat & sebaran kecerahan."""
    t0 = time.perf_counter()
    gray_blur = cv2.cvtColor(rgb_blur, cv2.COLOR_RGB2GRAY)
    roi_bool = roi_mask > 0
    pix_roi = gray_blur[roi_bool]
    yn_roi = y_norm[roi_bool]

    hist_roi, _ = np.histogram(pix_roi, bins=256, range=(0, 256))
    prob = hist_roi / max(int(hist_roi.sum()), 1)
    prob_nz = prob[prob > 0]
    entropy = float(-np.sum(prob_nz * np.log2(prob_nz)))

    mean_g = float(pix_roi.mean())
    median_g = float(np.median(pix_roi))
    p5_g = float(np.percentile(pix_roi, 5))
    p95_g = float(np.percentile(pix_roi, 95))
    std_g = float(pix_roi.std())
    dark_ratio_roi = float((pix_roi < DARK_PIXEL_THRESHOLD).mean())
    glare_ratio_roi = float((pix_roi >= GLARE_THRESHOLD).mean())
    uniformity_ratio = float(p5_g / max(mean_g, 1e-6))

    yn_mean = float(yn_roi.mean())
    yn_median = float(np.median(yn_roi))
    yn_p5 = float(np.percentile(yn_roi, 5))
    yn_p95 = float(np.percentile(yn_roi, 95))
    in_trim = (yn_roi >= yn_p5) & (yn_roi <= yn_p95)
    yn_trimmed = float(yn_roi[in_trim].mean()) if in_trim.any() else yn_mean

    return {
        "hist_roi": hist_roi,
        "gray_roi_mean": mean_g,
        "gray_roi_median": median_g,
        "gray_roi_p5": p5_g,
        "gray_roi_p95": p95_g,
        "gray_roi_std": std_g,
        "entropy_roi": entropy,
        "dark_ratio_roi": dark_ratio_roi,
        "glare_ratio_roi": glare_ratio_roi,
        "uniformity_p5_mean": uniformity_ratio,
        "Y_norm_roi_mean": yn_mean,
        "Y_norm_roi_median": yn_median,
        "Y_norm_roi_trimmed": yn_trimmed,
        "t_hist": time.perf_counter() - t0,
    }


# ==============================================================================
# TAHAP 4 & 5: SEGMENTASI THRESHOLDING & OPERASI MORFOLOGI 7x7
# ==============================================================================
def _remove_small_components(binary_mask: np.ndarray, min_area: int) -> np.ndarray:
    """Menghapus komponen terhubung kecil di bawah ``min_area`` piksel."""
    num_labels, labels, stats, _ = cv2.connectedComponentsWithStats(binary_mask, connectivity=8)
    out = np.zeros_like(binary_mask)
    for cid in range(1, num_labels):
        if stats[cid, cv2.CC_STAT_AREA] >= min_area:
            out[labels == cid] = 255
    return out


def stage4_and_5_segment_morphology(
    rgb_blur: np.ndarray,
    glare_threshold: int = GLARE_THRESHOLD,
    fixed_dark_threshold: int = FIXED_DARK_THRESHOLD,
    morph_ksize: Tuple[int, int] = MORPH_KSIZE,
    min_component_ratio: float = MIN_COMPONENT_RATIO,
) -> Dict[str, Any]:
    """Tahap 4 & 5: Segmentasi Otsu, ambang silau, pembanding Adaptive/Fixed, & Morfologi 7x7."""
    t0 = time.perf_counter()
    gray = cv2.cvtColor(rgb_blur, cv2.COLOR_RGB2GRAY)
    h, w = gray.shape
    min_area = int(min_component_ratio * h * w)

    if gray.max() < 15:
        otsu_val = 0.0
        dark_otsu_raw = np.full((h, w), 255, dtype=np.uint8)
    else:
        otsu_val, otsu_bright = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
        dark_otsu_raw = cv2.bitwise_not(otsu_bright)

    glare_raw = (gray >= glare_threshold).astype(np.uint8) * 255
    block_size = max(31, (min(h, w) // 16) | 1)
    adapt_bright = cv2.adaptiveThreshold(
        gray, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY, block_size, 5
    )
    dark_adaptive_raw = cv2.bitwise_not(adapt_bright)
    dark_fixed_nomorph = (gray < fixed_dark_threshold).astype(np.uint8) * 255
    t_thresh = time.perf_counter() - t0

    t1 = time.perf_counter()
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, morph_ksize)
    dark_otsu_clean = _remove_small_components(
        cv2.morphologyEx(cv2.morphologyEx(dark_otsu_raw, cv2.MORPH_OPEN, kernel), cv2.MORPH_CLOSE, kernel),
        min_area,
    )
    glare_clean = _remove_small_components(
        cv2.morphologyEx(cv2.morphologyEx(glare_raw, cv2.MORPH_OPEN, kernel), cv2.MORPH_CLOSE, kernel),
        max(40, min_area // 8),
    )
    dark_adapt_clean = _remove_small_components(
        cv2.morphologyEx(cv2.morphologyEx(dark_adaptive_raw, cv2.MORPH_OPEN, kernel), cv2.MORPH_CLOSE, kernel),
        min_area,
    )
    t_morph = time.perf_counter() - t1

    return {
        "otsu_thresh": float(otsu_val),
        "dark_otsu_raw": dark_otsu_raw,
        "dark_otsu_clean": dark_otsu_clean,
        "dark_adaptive_clean": dark_adapt_clean,
        "dark_fixed_nomorph": dark_fixed_nomorph,
        "glare_clean": glare_clean,
        "dark_area_ratio_otsu": float((dark_otsu_clean > 0).mean()),
        "dark_area_ratio_adaptive": float((dark_adapt_clean > 0).mean()),
        "dark_area_ratio_fixed": float((dark_fixed_nomorph > 0).mean()),
        "glare_area_ratio": float((glare_clean > 0).mean()),
        "n_comp_otsu_raw": int(cv2.connectedComponents(dark_otsu_raw)[0] - 1),
        "n_comp_otsu_clean": int(cv2.connectedComponents(dark_otsu_clean)[0] - 1),
        "n_comp_fixed_nomorph": int(cv2.connectedComponents(dark_fixed_nomorph)[0] - 1),
        "t_thresh": t_thresh,
        "t_morph": t_morph,
    }


# ==============================================================================
# TAHAP 6: ESTIMASI ILUMINANS LOG-LOG & PEMBANDING BASELINE KLASIK
# ==============================================================================
def estimate_lux_loglog(
    y_norm_trimmed: float,
    beta0: float = BETA0_LOGLOG,
    beta1: float = BETA1_LOGLOG,
    eps: float = 1e-6,
) -> float:
    """Tahap 6a: Estimasi iluminans (lux) menggunakan model kalibrasi log-log.

    Persamaan:
        E_hat = exp(beta0 + beta1 * ln(max(Y_norm_ROI_P5P95, eps)))
    """
    return float(math.exp(beta0 + beta1 * math.log(max(y_norm_trimmed, eps))))


def estimate_lux_baseline(
    baseline_gray_full: float,
    intercept: float = BASELINE_INTERCEPT,
    slope: float = BASELINE_SLOPE,
) -> float:
    """Tahap 6b: Estimasi iluminans pembanding Baseline klasik (regresi linier grayscale)."""
    return float(max(0.0, intercept + slope * baseline_gray_full))


def analyze_image(
    img_path: str | Path,
    is_tahap1: bool = False,
    iso_override: Optional[float] = None,
    shutter_denom_override: Optional[float] = None,
    f_number_override: Optional[float] = None,
) -> Dict[str, Any]:
    """Menjalankan seluruh pipeline Tahap 1 s.d. Tahap 6 pada satu berkas citra."""
    exif = read_exif_metadata(img_path)
    iso = iso_override if iso_override is not None else exif["iso"]
    t_exp = (1.0 / shutter_denom_override) if shutter_denom_override is not None else exif["exposure_time"]
    f_num = f_number_override if f_number_override is not None else exif["f_number"]

    rgb_raw, rgb_blur, t_pre = stage1_preprocess(img_path)
    roi_mask, bbox, roi_method, t_roi = stage1_detect_paper_roi(rgb_blur, is_tahap1=is_tahap1)
    tr = stage2_intensity_transform(rgb_blur, f_number=f_num, exposure_time=t_exp, iso=iso)
    hf = stage3_histogram_features(rgb_blur, tr["Y_norm"], roi_mask)
    seg = stage4_and_5_segment_morphology(rgb_blur)

    gray_raw_full = cv2.cvtColor(rgb_raw, cv2.COLOR_RGB2GRAY).astype(np.float64)
    baseline_gray = float(gray_raw_full.mean())

    lux_usulan = estimate_lux_loglog(hf["Y_norm_roi_trimmed"])
    lux_baseline = estimate_lux_baseline(baseline_gray)

    t_total = (
        t_pre["t_load_resize"]
        + t_pre["t_gaussian"]
        + t_roi
        + tr["t_transform"]
        + hf["t_hist"]
        + seg["t_thresh"]
        + seg["t_morph"]
    )

    return {
        "file": Path(img_path).name,
        "exif": {
            "camera": f"{exif['camera_make']} {exif['camera_model']}".strip(),
            "iso": None if math.isnan(iso) else iso,
            "exposure_time": None if math.isnan(t_exp) else t_exp,
            "f_number": None if math.isnan(f_num) else f_num,
            "exp_factor": round(tr["exp_factor"], 6),
        },
        "roi": {
            "method": roi_method,
            "bbox_xywh": bbox,
            "area_pct": round(float((roi_mask > 0).mean() * 100.0), 2),
        },
        "estimation": {
            "lux_usulan": round(lux_usulan, 2),
            "kategori_sni_usulan": classify_sni(lux_usulan),
            "tier_diagnostik_usulan": classify_diagnostic_tier(lux_usulan),
            "lux_baseline": round(lux_baseline, 2),
            "kategori_sni_baseline": classify_sni(lux_baseline),
        },
        "features": {
            "baseline_gray_full": round(baseline_gray, 2),
            "Y_norm_roi_trimmed": round(hf["Y_norm_roi_trimmed"], 6),
            "gray_roi_mean": round(hf["gray_roi_mean"], 2),
            "gray_roi_median": round(hf["gray_roi_median"], 2),
            "gray_roi_p5": round(hf["gray_roi_p5"], 2),
            "gray_roi_p95": round(hf["gray_roi_p95"], 2),
            "gray_roi_std": round(hf["gray_roi_std"], 2),
            "entropy_roi_bit": round(hf["entropy_roi"], 4),
            "uniformity_p5_mean": round(hf["uniformity_p5_mean"], 4),
            "dark_ratio_roi_pct": round(hf["dark_ratio_roi"] * 100.0, 2),
            "glare_ratio_roi_pct": round(hf["glare_ratio_roi"] * 100.0, 2),
        },
        "segmentation": {
            "otsu_thresh": round(seg["otsu_thresh"], 2),
            "dark_area_otsu_pct": round(seg["dark_area_ratio_otsu"] * 100.0, 2),
            "glare_area_pct": round(seg["glare_area_ratio"] * 100.0, 2),
            "n_comp_otsu_raw": seg["n_comp_otsu_raw"],
            "n_comp_otsu_clean": seg["n_comp_otsu_clean"],
        },
        "timing_sec": {
            "load_resize": round(t_pre["t_load_resize"], 4),
            "gaussian": round(t_pre["t_gaussian"], 4),
            "roi": round(t_roi, 4),
            "transform": round(tr["t_transform"], 4),
            "histogram": round(hf["t_hist"], 4),
            "thresholding": round(seg["t_thresh"], 4),
            "morphology": round(seg["t_morph"], 4),
            "total": round(t_total, 4),
        },
    }


def _build_cli() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Analisis kecukupan pencahayaan ruang belajar (6 tahap PCD klasik)."
    )
    parser.add_argument("image", help="Jalur berkas citra JPEG/PNG yang akan dianalisis.")
    parser.add_argument(
        "--tahap1",
        action="store_true",
        help="Gunakan mode ROI Tahap 1 (crop tengah 60%% untuk foto kertas penuh).",
    )
    parser.add_argument("--iso", type=float, default=None, help="Timpa nilai ISO EXIF (mis. 125).")
    parser.add_argument("--shutter", type=float, default=None, help="Penyebut shutter (mis. 100 untuk 1/100 s).")
    parser.add_argument("--fnum", type=float, default=None, help="Nilai aperture f/N (mis. 1.7).")
    parser.add_argument("--json", action="store_true", help="Cetak hasil dalam format JSON.")
    return parser


def main() -> None:
    args = _build_cli().parse_args()
    result = analyze_image(
        args.image,
        is_tahap1=args.tahap1,
        iso_override=args.iso,
        shutter_denom_override=args.shutter,
        f_number_override=args.fnum,
    )
    if args.json:
        print(json.dumps(result, indent=2, ensure_ascii=False))
        return

    est = result["estimation"]
    feat = result["features"]
    seg = result["segmentation"]
    roi = result["roi"]
    tm = result["timing_sec"]
    print(f"=== Hasil Analisis PCD: {result['file']} ===")
    print(f"ROI           : {roi['method']} ({roi['area_pct']}% luas citra)")
    print(f"Estimasi Lux  : {est['lux_usulan']:.2f} lx  [SNI: {est['kategori_sni_usulan']} | Tier: {est['tier_diagnostik_usulan']}]")
    print(f"Baseline Lux  : {est['lux_baseline']:.2f} lx  [Gray Full: {feat['baseline_gray_full']:.1f}/255]")
    print(f"Histogram ROI : mean={feat['gray_roi_mean']:.1f}, median={feat['gray_roi_median']:.1f}, P5={feat['gray_roi_p5']:.1f}, P95={feat['gray_roi_p95']:.1f}, H={feat['entropy_roi_bit']:.2f} bit")
    print(f"Segmentasi    : Otsu={seg['otsu_thresh']:.0f}, Gelap={seg['dark_area_otsu_pct']:.1f}%, Silau={seg['glare_area_pct']:.2f}%, Komp={seg['n_comp_otsu_raw']}->{seg['n_comp_otsu_clean']}")
    print(f"Waktu Proses  : {tm['total']:.3f} detik")


if __name__ == "__main__":
    main()
