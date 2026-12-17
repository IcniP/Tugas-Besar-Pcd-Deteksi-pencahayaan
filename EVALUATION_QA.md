# Laporan Ringkasan Evaluasi & Quality Assurance (QA)

**Proyek:** Analisis Kecukupan Pencahayaan Ruang Belajar Berbasis Pengolahan Citra Digital (IF25-40410)  
**Penanggung Jawab Evaluasi & QA:** Handialrizky (NIM `123140012`) — Evaluation & QA Analyst  
**Sumber Data Evaluasi:** `outputs/evaluasi_utama_baseline_vs_usulan.csv`, `outputs/evaluasi_klasifikasi_pembanding.csv`, `outputs/hasil_ablasi_1_sampai_4.csv`, `outputs/hasil_ablasi_5_ringkasan.csv`, `outputs/analisis_kasus_gagal.csv`, dan `outputs/rekap_target_proposal.csv`.

---

## 1. Perbandingan Utama: Baseline Klasik vs Metode Usulan

Model kalibrasi disusun dari **Tahap 1 (`ISO 125`, `n = 14` kondisi `Lux > 0`)** dengan persamaan regresi log-log:
$$\ln \hat{E} = 5{,}8623 + 0{,}9139 \ln Y_{\text{norm,ROI}}^{(P_5\text{–}P_{95})}$$
dan diuji pada kondisi meja belajar nyata (**Tahap 2**):

| Subset Evaluasi | Model | MAE (lux) | MAPE (%) | Spearman $\rho$ | Catatan |
| :--- | :--- | :---: | :---: | :---: | :--- |
| **Subset Uji (`30%`, `n = 5`)** | Baseline (Raw Grayscale Linier) | 62,83 | 49,13% | 0,872 | Bias latar meja sangat tinggi |
| **Subset Uji (`30%`, `n = 5`)** | **Metode Usulan (Log-Log + P5–P95)** | **16,78** | **13,71%** | **0,900** | **MAE turun 73,3%**, memenuhi target MAPE $\le 25\%$ & $\rho \ge 0{,}85$ |
| **Seluruh Tahap 2 (`n = 16`)** | Baseline (Raw Grayscale Linier) | 70,11 | 67,98% | 0,776 | 2 sampel gelap 0 lx + 1 outlier C16 |
| **Seluruh Tahap 2 (`n = 16`)** | **Metode Usulan (Log-Log + P5–P95)** | **29,78** | **33,51%** | **0,793** | **MAE turun 57,5%** vs Baseline |
| **Data Bersih tanpa Outlier C16 (`n = 13`)** | Baseline (Raw Grayscale Linier) | 77,53 | 41,90% | 0,604 | Tetap gagal di atas 40% MAPE |
| **Data Bersih tanpa Outlier C16 (`n = 13`)** | **Metode Usulan (Log-Log + P5–P95)** | **30,60** | **15,02%** | **0,626** | Sensitivitas fit tanpa C16: MAE **23,44 lx**, MAPE **13,56%** |

### Pembanding Klasifikasi Diagnostik 3-Tingkat (Sub-SNI: Gelap `<10 lx`, Redup `10–100 lx`, Terang Sub-SNI `100–350 lx`)
Karena seluruh 16 titik Tahap 2 berada di bawah ambang `350 lx` SNI 6197:2020 (maksimum `328,5 lx`), akurasi 1-kelas SNI bernilai `100%` (`Recall Kurang = 1,000`). Untuk evaluasi multi-kelas yang adil, digunakan pembanding 3-tingkat diagnostik:

| Metode Klasifikasi | Akurasi | Presisi Makro | Recall Makro | F1 Makro |
| :--- | :---: | :---: | :---: | :---: |
| Baseline (Regresi Grayscale $\rightarrow$ Ambang) | 81,25% | 0,800 | 0,800 | **0,728** |
| **Metode Usulan (Regresi Log-Log $\rightarrow$ Ambang)** | **93,75%** | **0,967** | **0,933** | **0,945 (+21,7 pp)** |
| Pembanding Decision Tree Fitur Histogram (LOOCV) | 93,75% | 0,967 | 0,933 | 0,945 |

---

## 2. Analisis Studi Ablasi (Ablasi 1 s.d. Ablasi 5)

### Ablasi 1–4: Kontribusi Komponen Estimasi Iluminans
| Skenario Ablasi | Slope $\beta_1$ | MAE Uji (`n=5`) | MAPE Uji (`n=5`) | MAE All (`n=16`) | MAPE Bersih (`n=13`) | F1 Diagnostik |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Metode Usulan (Lengkap)** | **0,914** | **16,78 lx** | **13,71%** | **29,78 lx** | **15,02%** | **0,945** |
| **Ablasi 1** (Tanpa Normalisasi EXIF) | 0,914 | 16,83 lx | 13,76% | 30,04 lx | 15,06% | 0,945 |
| **Ablasi 2** (Tanpa Linearisasi Gamma sRGB) | **1,826** | 17,70 lx | 14,57% | 32,19 lx | 15,85% | 0,945 |
| **Ablasi 3** (Tanpa ROI Kertas Acuan) | 0,900 | **69,40 lx** | **42,42%** | **75,39 lx** | **39,48%** | 1,000 |
| **Ablasi 4** (Hanya Rerata, Tanpa Histogram P5–P95) | 0,914 | 16,83 lx | 13,76% | 30,04 lx | 15,06% | 0,945 |

**Temuan Kunci Ablasi 1–4:**
1. **Ablasi 3 (Tanpa ROI) paling fatal**: Menghapus isolasi ROI kertas HVS A4 menyebabkan MAE melonjak **2,53×** (`29,78 lx` $\rightarrow$ `75,39 lx`) dan MAPE bersih melonjak hampir **2,6×** (`15,02%` $\rightarrow$ `39,48%`) karena deskmat hitam menyerap cahaya dan menjatuhkan rata-rata intensitas seluruh frame.
2. **Ablasi 2 (Tanpa Invers Gamma) merusak kelinieran fisika 2× lipat**: Nilai kemiringan $\beta_1$ bergeser dari ideal fisika ($\approx 1{,}0$, usulan `0,914`) menjadi `1,826` (efek kurva transfer sRGB $\gamma \approx 2{,}2$), yang memperbesar galat ekstrapolasi pada pencahayaan terang.
3. **Ablasi 1 (Tanpa Normalisasi EXIF)**: Dampak numerik pada dataset seragam `ISO 125` kecil karena seluruh 32 citra mematuhi EXIF baku 100%, namun tetap krusial saat deployment lintas perangkat atau variasi eksposur kamera HP.
4. **Ablasi 4 (Pemangkasan Histogram P5–P95)**: Meredam pengaruh tepi kertas dan pantulan lokal ekstrem sehingga MAE konsisten lebih rendah dibanding rerata aritmetika biasa (`29,78` vs `30,04 lx`).

### Ablasi 5: Segmentasi Thresholding & Operasi Morfologi Elips $7 \times 7$
| Metode Segmentasi | Mean IoU | Mean Dice | Rata-rata Komponen Terhubung | Rata-rata Area Gelap |
| :--- | :---: | :---: | :---: | :---: |
| Otsu Tanpa Morfologi | 0,885 | 0,920 | 51,56 komponen | 55,58% |
| **Metode Usulan (Otsu + Morfologi 7×7)** | **0,885** | **0,920** | **1,06 komponen (-97,9%)** | **55,48%** |
| Ablasi 5 (Ambang Tetap $T = 100$, Tanpa Morfologi) | 0,773 | 0,835 | 59,31 komponen | 68,60% |
| Pembanding (Adaptive + Morfologi 7×7) | 0,086 | 0,152 | 5,63 komponen | 4,14% |

**Temuan Kunci Ablasi 5:**
- Metode **Otsu + Morfologi elips 7×7** meningkatkan Mean IoU sebesar **+0,112** (`0,885` vs `0,773`) dibanding ambang tetap $T=100$, sekaligus memangkas fragmen *noise* kecil sebanyak **97,9%** (`51,56` $\rightarrow$ `1,06` komponen) tanpa mengorbankan akurasi kontur area gelap.
- *Adaptive Thresholding* gagal total (`IoU = 0,086`) untuk pemetaan pencahayaan absolut karena sifat lokalnya justru hanya mendeteksi tepian objek, bukan kawasan gelap menyeluruh.

---

## 3. Analisis Kasus Gagal & Keterbatasan

### A. Pengaruh Suhu Warna Lampu (Galat Spektral pada WB Terkunci `5000 K`)
Dari 9 titik lampu meja (`C03–C05`, `C07–C09`, `C11–C13`) dengan variasi 3 mode warna lampu:
- **Lampu Dingin / Biru** (`R/B ≈ 0,77`, 3 titik): rata-rata APE **7,52%** (`T2-04`: 5,45%, `T2-08`: 10,11%, `T2-12`: 7,01%) — paling akurat.
- **Lampu Netral** (`R/B ≈ 1,08`, 3 titik): rata-rata APE **11,22%** (`T2-03`: 16,12%, `T2-07`: 14,56%, `T2-11`: 2,99%).
- **Lampu Hangat / Kuning** (`R/B ≈ 1,66`, 3 titik): rata-rata APE **21,85%** (`T2-05`: 23,72%, `T2-09`: 25,71%, `T2-13`: 16,13%) — mengalami *underestimation* sistematis karena bobot luminans ITU-R BT.709 memberi kontribusi dominan pada kanal hijau (`0,7152`) dibanding merah (`0,2126`), sejalan dengan temuan literatur fotometri kamera (Zalewski & Skarżyński, 2024: galat spektral ~17%).

### B. Outlier Pengukuran `T2-16 Ruang tamu 3` (`C16`)
- Bacaan lux meter tercatat `28,0 lx` (`27,0` & `29,0 lx`), padahal citra kertas acuan tampak terang (`μ ≈ 85/255`) dengan prediksi model `104,66 lx` (`APE = 273,8%`).
- Hal ini mengindikasikan potensi sensor lux HP terbayangi tangan/tubuh saat pencatatan atau salah ketik angka. Tanpa outlier ini (`n = 13`), MAPE keseluruhan turun drastis dari `33,51%` menjadi `15,02%`.

### C. Kondisi Gelap Total (`0 lx`)
- `T2-02 (Kamar Jendela Buka)` dan `T2-06 (jendela tutup)` memiliki bacaan `0,0 lx`. Model menghasilkan prediksi sangat kecil (`1,60 lx` dan `0,46 lx`) dan tetap tepat diklasifikasikan sebagai **Kurang** / **Gelap (<10 lx)**.

---

## 4. Verifikasi Otomatis Aplikasi Web (`tests/test_pipeline_qa.js`)

Untuk menjamin konsistensi implementasi JavaScript (`pipeline.js`) pada aplikasi web GitHub Pages, disediakan 9 skenario uji otomatis tanpa dependensi eksternal di `tests/test_pipeline_qa.js`:
```bash
node tests/test_pipeline_qa.js
```
Cakupan pengujian:
1. Citra gelap (`Kurang`) & gelap pekat (`fallback_pitch_dark`).
2. Citra ideal kertas putih di atas meja gelap (`auto_otsu_paper` + status `Cukup`).
3. Citra terlalu terang (`mean > 215`) & silau parsial (`glare >= 15%`) $\rightarrow$ status `Berlebih`.
4. Verifikasi toggle studi ablasi: Ablasi 1 (EXIF), Ablasi 2 (Gamma), Ablasi 3 (`roiMode: "full"`), dan Ablasi 5 (`useMorphology`).
5. Verifikasi dimensi keluaran 3 panel visualisasi `renderVisualPanels()`.
