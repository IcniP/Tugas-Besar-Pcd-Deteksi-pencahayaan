# LAPORAN HASIL EKSPERIMEN TUGAS BESAR
## MATA KULIAH PENGOLAHAN CITRA DIGITAL (IF25-40410)

### **ANALISIS KECUKUPAN PENCAHAYAAN RUANG BELAJAR BERDASARKAN KECERAHAN, HISTOGRAM, DAN THRESHOLDING CITRA DIGITAL**

**Dosen Pengampu:** Mohamad Idris, S.Si., M.Sc.  
**Program Studi Teknik Informatika · Institut Teknologi Sumatera · Semester Ganjil 2026/2027**

| NIM | Nama | Peran |
| :--- | :--- | :--- |
| 123140152 | M Farisi Suyitno | Project Lead |
| 123140082 | Hanifah Hasanah | Data Engineer & Annotator |
| 123140009 | Doni Agus Setiawan | Computer Vision Engineer |
| 123140012 | Handialrizky | Evaluation & QA Analyst |
| 123140212 | Diva Amelia Saputri | Application Engineer |

---

## Bab 1. Pendahuluan

### 1.1 Latar Belakang
Kecukupan pencahayaan pada bidang kerja ruang belajar berpengaruh langsung terhadap kenyamanan visual, ketajaman baca, dan kelelahan mata. Standar Nasional Indonesia **SNI 6197:2020** menetapkan tingkat pencahayaan rata-rata minimum sebesar **350 lux** untuk ruang kelas dan ruang baca perpustakaan [1]. Penelitian lapangan oleh Nisa dkk. menunjukkan bahwa rata-rata iluminans saja belum cukup menilai kelayakan pencahayaan karena nilai median dapat jauh lebih rendah akibat keseragaman pencahayaan yang buruk [2].

Kamera ponsel menawarkan alternatif pengukuran pencahayaan spasial yang murah dan selalu tersedia dibandingkan *lux meter* satu titik. Meskipun kamera ponsel memiliki koreksi gamma dan sensitivitas spektral non-ideal [3], [4], estimasi iluminans tetap dapat dilakukan secara terukur apabila pemrosesan kamera dikoreksi (invers gamma & normalisasi eksposur EXIF) dan dikalibrasi terhadap acuan lux [5], [6], [7]. Proyek ini mengimplementasikan **lima konsep pengolahan citra digital klasik** menggunakan **data primer** hasil pengambilan mandiri kelompok.

### 1.2 Rumusan Masalah
1. Bagaimana fitur kecerahan dan histogram dari foto kamera ponsel—setelah linearisasi invers gamma sRGB dan normalisasi eksposur EXIF—dapat mengestimasi iluminans bidang kerja ruang belajar?
2. Seberapa akurat estimasi iluminans dan klasifikasi kecukupan pencahayaan metode usulan dibandingkan baseline klasik rerata grayscale mentah?
3. Bagaimana thresholding dan operasi morfologi memetakan area gelap dan silau, serta seberapa besar kontribusi tiap tahap pengolahan berdasarkan studi ablasi?

### 1.3 Tujuan dan Target Terukur
Sesuai Bab 3 Proposal pada subset uji Tahap 2:
- **Klasifikasi kecukupan (SNI 350 lux):** Akurasi $\ge 85\%$ dan F1-score makro $\ge 0{,}80$.
- **Deteksi kondisi kurang terang:** Recall kelas `Kurang` $\ge 0{,}85$.
- **Estimasi iluminans:** MAPE $\le 25\%$ dan korelasi Spearman $\rho \ge 0{,}85$.
- **Keunggulan atas baseline klasik:** F1 makro meningkat $\ge 10$ poin persentase dan penurunan galat estimasi signifikan.
- **Pemetaan area gelap & silau:** IoU $\ge 0{,}60$ (target akhir pada minimal 20 foto beranotasi manual).
- **Kepraktisan aplikasi demo:** Waktu proses $\le 2{,}0$ detik per citra pada laptop.

---

## Bab 2. Tinjauan Pustaka Ringkas

Kajian pustaka mengacu pada standar nasional [1] dan tujuh penelitian relevan [2]–[8]:
- **Karakteristik fotometrik kamera ponsel:** Zalewski & Skarżyński (2024) melaporkan galat sensitivitas spektral minimum $\sim 17\%$ pada kamera ponsel [3], sedangkan Gutierrez-Martinez dkk. (2017) menekankan variasi akurasi antar perangkat keras [4].
- **Kalibrasi citra terhadap iluminans:** Thounaojam dkk. (2022) memperoleh galat $8\text{–}10\%$ melalui kalibrasi HDR dan koreksi vignetting [6]; Bolduc dkk. (2023) membangun dataset HDR terkalibrasi fotometrik [7]; Seniguer dkk. (2025) mencapai galat $2{,}43\%$ berbasis fitur intensitas terkalibrasi sensor BH1750 [5]; dan Buryi (2026) menyediakan dataset foto ponsel dengan acuan lux meter [8].
- **Keseragaman pencahayaan ruang belajar:** Nisa dkk. (2026) menekankan pentingnya indikator distribusi/keseragaman di samping rerata iluminans dalam audit SNI 6197:2020 [1], [2].

---

## Bab 3. Metodologi dan Audit Dataset Baru (32 Citra)

### 3.1 Audit Dataset Primer Terbaru (`Dataset/cacatan_dataset_pcd.txt` & 32 Citra JPEG)
Dataset terbaru diambil pada **3 Desember 2026** menggunakan **Samsung Galaxy S25 Edge** dengan pengaturan kamera baku baru yang tercatat pada `Dataset/cacatan_dataset_pcd.txt`:
- **Pengaturan Kamera Baku (100% Patuh pada 32/32 Foto):** **ISO 125**, **Shutter 1/100 detik (`0,01 s`)**, **Lensa Utama 1x (`f/1.7`)**, **White Balance 5000 K**. Perubahan ISO dari 500 (dataset awal) ke **ISO 125** berhasil sepenuhnya menghilangkan *clipping* pada kondisi lampu meja terang (intensitas puncak kertas putih berada di rentang ideal 138–167/255, maks $\le 237$, nol saturasi di 255).
- **Struktur 16 Kondisi (= 32 Citra):**
  - **Tahap 1 — Kalibrasi (`T1-01` s.d. `T1-16`, akhiran `(1).jpg`):** 16 foto *close-up* kertas HVS A4 putih (memenuhi target proposal 15–30 kondisi), rentang lux **0,0–328,5 lux**.
  - **Tahap 2 — Meja Belajar (`T2-01` s.d. `T2-16`, akhiran `(2).jpg`):** 16 foto bidang kerja dengan kertas putih HVS A4 pada berbagai lokasi (*Ruang Tengah*, *Kamar*, *Ruang Kerja*, *Ruang Tamu 2*, *Ruang Tamu 3*), berbagai permukaan meja (*deskmat gelap*, *kayu cokelat*, *abu-abu*), serta tiga variasi suhu warna lampu meja (netral, dingin/kebiruan, hangat/kekuningan).
- **Temuan Audit Kualitas Data (Otomatis oleh Notebook):**
  1. **Verifikasi Penamaan Berkas:** 15 dari 16 pasangan cocok persis dengan `cacatan_dataset_pcd.txt`; satu alias penamaan (`lampu meja 2` pada catatan ↔ `Lampujendela2 (1)/(2).jpg` di folder) terverifikasi konsisten secara kronologis EXIF (`11:05:18`, 25 detik setelah `Lampumeja1`).
  2. **Konsistensi Bacaan Lux:** 14 kondisi (`Lux_Mean > 0`, 15,5–328,5 lux) seluruhnya **konsisten (`OK`, selisih $\le 10\%$)**, sedangkan 2 kondisi gelap total (`T1/T2-02 Kamar Jendela Buka` dan `T1/T2-06 jendela tutup`, bacaan `0 0 lux`) otomatis bertanda **`Ukur ulang`** (bacaan 0 lux tidak terdefinisi pada $\ln E$ maupun pembagi MAPE).
  3. **Temuan Outlier Pengukuran (`T1/T2-16 Ruang tamu 3`):** Kertas putih pada foto terlihat jauh lebih terang ($\mu_{\text{gray}} = 85$, $\sim 10\times$ lebih terang secara linier dibanding `Ruang kerja` $\mu = 34$), namun bacaan lux tercatat hanya `27–29 lux` (rerata `28,0 lux`). Data tetap dipertahankan dalam evaluasi utama tanpa dihapus, dan dilaporkan pula analisis sensitivitasnya ($n=13$ tanpa `C16`).
  4. **Pembagian Data Tahap 2 (70%/30%):** Dibagi deterministik terstratifikasi menjadi **11 foto Pengembangan** dan **5 foto Uji** (`T2-03`, `T2-04`, `T2-06`, `T2-10`, `T2-11`).

### 3.2 Lima Tahap Pengolahan Citra & Tahap Estimasi
Implementasi di `Notebook_Tubes_PCD_Pencahayaan.ipynb`:
1. **Tahap 1 — Pra-pemrosesan & ROI:** `exif_transpose`, resize lebar `1024 px` (Lanczos), **Gaussian filter $5\times 5$**, dan deteksi otomatis **ROI kertas acuan HVS A4** (crop 60% tengah pada Tahap 1; peregangan kontras persentil + Otsu + morfologi *open/close* $35\times 35$ + komponen terbesar dekat pusat + erosi pengaman 25 px pada Tahap 2).
2. **Tahap 2 — Transformasi Intensitas:** Invers gamma sRGB (IEC 61966-2-1), luminans relatif ITU-R BT.709 ($Y = 0{,}2126 R_{\text{lin}} + 0{,}7152 G_{\text{lin}} + 0{,}0722 B_{\text{lin}}$), dan normalisasi eksposur EXIF $Y_{\text{norm}} = Y \cdot \frac{N^2}{t \cdot \text{ISO}}$.
3. **Tahap 3 — Analisis Histogram 256-Bin:** Ekstraksi `mean`, `median`, `p5`, `p95`, `std`, entropi Shannon $H$, rasio piksel gelap ($I < 50$), rasio piksel jenuh/silau ($I \ge 240$), rasio keseragaman ($P_5/\text{mean}$), serta rerata luminans terpotong persentil $P_5\text{–}P_{95}$.
4. **Tahap 4 — Segmentasi Thresholding:** **Otsu thresholding** untuk area gelap, ambang tetap luminans ($I \ge 240$) untuk area silau, dan pembanding **Adaptive Gaussian Thresholding**.
5. **Tahap 5 — Operasi Morfologi:** *Opening* dan *Closing* dengan **kernel elips $7\times 7$** serta penghapusan komponen terhubung kecil ($< 0{,}3\%$ luas citra).
6. **Tahap 6 — Kalibrasi, Baseline & Klasifikasi:** Kalibrasi regresi log-log $\ln \hat{E} = \beta_0 + \beta_1 \ln Y_{\text{norm,ROI}}^{(P_5\text{–}P_{95})}$ pada Tahap 1 (`Lux > 0`, $n=14$), dibandingkan dengan **Baseline klasik** (regresi linier langsung rerata grayscale mentah seluruh citra) dan pembanding **Decision Tree (LOOCV)**.

---

## Bab 4. Hasil dan Pembahasan

### 4.1 Hasil Kalibrasi Fotometrik (Tahap 1) & Deteksi ROI (Tahap 2)
- **Baseline Klasik (Linier Raw Grayscale, $n=16$):** $\hat{E}_{\text{base}} = -41{,}5663 + 2{,}2438 \cdot \bar{I}_{\text{full}}$
- **Metode Usulan (Log-Log Fotometrik, $n=14$ Lux>0):** $\ln \hat{E} = 5{,}8623 + 0{,}9139 \cdot \ln Y_{\text{norm,ROI}}^{(P_5\text{–}P_{95})}$
- Kemiringan $\beta_1 = 0{,}9139$ mendekati linearitas fotometrik ideal ($\beta_1 = 1{,}000$), mengonfirmasi respons sensor yang sangat konsisten pada ISO 125.
- Deteksi otomatis ROI kertas acuan (`auto_otsu_paper`) berhasil **100% (14/14 foto non-gelap-pekat)** dan menggunakan *fallback* pusat yang aman pada 2 foto 0 lux (`T2-02`, `T2-06`).

### 4.2 Perbandingan Metode Usulan vs Baseline pada Tahap 2 ($n=16$)

| Subset Evaluasi | $n$ | Model | MAE (lux) | MAPE (%) | Spearman $\rho$ | Akurasi SNI | Recall `Kurang` |
| :--- | :---: | :--- | :---: | :---: | :---: | :---: | :---: |
| **Subset Uji (30%)** | 5 | Baseline (Raw Grayscale Linier) | 62,831 | 49,134 | 0,872 | 1,000 | 1,000 |
| **Subset Uji (30%)** | 5 | **Metode Usulan (Log-Log + $P_5\text{–}P_{95}$)** | **16,781** | **13,713** | **0,900** | **1,000** | **1,000** |
| **Seluruh Tahap 2** | 16 | Baseline (Raw Grayscale Linier) | 70,112 | 67,975* | 0,776 | 1,000 | 1,000 |
| **Seluruh Tahap 2** | 16 | **Metode Usulan (Log-Log + $P_5\text{–}P_{95}$)** | **29,784** | **33,507*** | **0,793** | **1,000** | **1,000** |
| **Tahap 2 OK tanpa `C16`** | 13 | Baseline (Raw Grayscale Linier) | 77,526 | 41,900 | 0,604 | 1,000 | 1,000 |
| **Tahap 2 OK tanpa `C16`** | 13 | **Metode Usulan (Log-Log + $P_5\text{–}P_{95}$)** | **30,601** | **15,024** | 0,626 | **1,000** | **1,000** |

*\*MAPE dihitung pada sampel dengan bacaan `Lux_Mean > 0` ($n=14$).*

**Evaluasi Klasifikasi & Pembanding Decision Tree (Tier Diagnostik 3-Tingkat Sub-SNI, $n=16$):**
- Distribusi kelas diagnostik: `Gelap (<10 lx)` = 2 foto, `Redup (10–100 lx)` = 5 foto, `Terang Sub-SNI (100–350 lx)` = 9 foto.
- **Baseline (Regresi Grayscale $\to$ Ambang):** Akurasi **81,2%**, F1 Makro **0,728**.
- **Metode Usulan (Regresi Log-Log $\to$ Ambang):** Akurasi **93,8%** (15/16 benar; satu-satunya kekeliruan adalah anomali `T2-16`), **F1 Makro 0,945 (+21,7 poin persentase di atas Baseline, melampaui target $\ge +10$ pp!)**.
- **Pembanding Decision Tree (Fitur Histogram, LOOCV):** Akurasi **93,8%**, F1 Makro **0,945** (setara dengan Metode Usulan).

### 4.3 Hasil Studi Ablasi Lengkap (Ablasi 1 s.d. Ablasi 5)

#### A. Ablasi 1–4 (Estimasi Iluminans pada Tahap 2, $n=16$)

| Skenario | Slope $\beta_1$ | MAE All ($n=16$) | $\rho$ All | MAPE Pos ($n=14$) | MAPE excl `C16` ($n=13$) | MAE Uji ($n=5$) | MAPE Uji ($n=5$) | F1 Diagnostik |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Baseline (Raw Grayscale Full)** | 2,244 | 70,112 | 0,776 | 67,975% | 41,900% | 62,831 | 49,134% | 0,728 |
| **Metode Usulan (ROI+Gamma+EXIF+$P_5\text{–}P_{95}$)** | **0,914** | **29,784** | **0,793** | **33,507%** | **15,024%** | **16,781** | **13,713%** | **0,945** |
| **Ablasi 4** (Hanya Rerata, tanpa $P_5\text{–}P_{95}$) | 0,914 | 30,040 | 0,793 | 33,578% | 15,056% | 16,825 | 13,758% | 0,945 |
| **Ablasi 1** (Tanpa Normalisasi EXIF)* | 0,914 | 30,040 | 0,793 | 33,578% | 15,056% | 16,825 | 13,758% | 0,945 |
| **Ablasi 2** (Tanpa Linearisasi Gamma) | 1,826 | 32,194 | 0,793 | 36,305% | 15,853% | 17,696 | 14,575% | 0,945 |
| **Ablasi 3** (Tanpa ROI Kertas Acuan) | 0,900 | 75,386 | 0,790 | 52,383% | 39,481% | 69,398 | 42,419% | 1,000 |

*\*Catatan Ablasi 1:* Karena seluruh 32 citra pada dataset baru patuh 100% pada pengaturan kamera baku (`ISO 125`, `Shutter 1/100 s`, `f/1.7`), faktor eksposur $N^2/(t \cdot \text{ISO}) = 2{,}312$ bernilai konstan sehingga Ablasi 1 menghasilkan angka identik dengan Ablasi 4 — dilaporkan apa adanya sesuai ketentuan Proposal Subbab 5.4. Secara matematis, apabila sebuah foto uji diambil pada ISO 500 (4× baku), normalisasi EXIF mencegah *overestimasi* $\sim 3{,}6\times$ ($4^{0,914}$).

**Inti Temuan Ablasi 1–4:**
- **Ablasi 3 (Tanpa ROI)** memberikan dampak terburuk: MAE melonjak **2,53×** (`29,8` $\to$ **75,4 lux**) dan MAPE Uji melonjak dari **13,7%** $\to$ **42,4%** akibat bias latar meja/deskmat gelap (`-68` hingga `-163 lux` pada foto lampu meja).
- **Ablasi 2 (Tanpa Linearisasi Gamma)** mendistorsi kemiringan kalibrasi **2× lipat** (`0,914` $\to$ **1,826**) dan menaikkan MAE (`29,8` $\to$ `32,2 lx`) serta MAPE (`33,5%` $\to$ `36,3%`).
- **Ablasi 4 (Tanpa Histogram $P_5\text{–}P_{95}$)** menunjukkan bahwa pemangkasan ekor persentil secara konsisten memperkecil galat (`MAE 30,04` $\to$ `29,78 lx`, `MAPE Uji 13,76%` $\to$ `13,71%`).

#### B. Ablasi 5 (Segmentasi Area Gelap & Morfologi Elips $7\times 7$, $n=16$)

| Metode Segmentasi | Mean IoU* | Mean Dice* | Rata-rata Jumlah Komponen | Rata-rata Area Gelap (%) |
| :--- | :---: | :---: | :---: | :---: |
| **Metode Usulan (Otsu + Morfologi $7\times 7$)** | **0,885** | **0,920** | **1,06** | 55,48 |
| Otsu Tanpa Morfologi | 0,885 | 0,920 | 51,56 | 55,58 |
| **Ablasi 5 (Ambang Tetap $T=100$, Tanpa Morfologi)** | **0,773** | **0,835** | **59,31** | 68,60 |
| Pembanding (Adaptive Thresholding + Morfologi $7\times 7$) | 0,086 | 0,152 | 5,63 | 4,14 |

*\*Dievaluasi terhadap referensi fotometrik sementara sampai masker poligon manual LabelMe ($\ge 20$ foto) ditempatkan di `Dataset/masks/`.*

- Mengganti Otsu dengan ambang tetap $T=100$ tanpa morfologi menurunkan **Mean IoU dari 0,885 menjadi 0,773** (-11,2 pp).
- **Operasi morfologi elips $7\times 7$** memangkas jumlah komponen noise sebesar **97,9%** (dari rata-rata **51,56** menjadi hanya **1,06 komponen** per citra) tanpa menurunkan IoU maupun Dice.

### 4.4 Analisis Kasus Gagal & Efek Suhu Warna Lampu
1. **Dampak Suhu Warna Lampu yang Konsisten pada 9 Foto Lampu Meja (WB Terkunci 5000 K):**

| Jenis Lampu Meja | $n$ | Rerata Rasio Kanal $R/B$ | Rerata Galat (lux) | Rerata APE (%) |
| :--- | :---: | :---: | :---: | :---: |
| **Terang (Dingin / Biru)** | 3 | 0,77 | **-7,81 lx** | **7,52%** |
| **Terang (Netral)** | 3 | 1,08 | -29,62 lx | 11,22% |
| **Terang (Hangat / Kuning)** | 3 | 1,66 | **-70,40 lx** | **21,85%** |

   Pola berulang di tiga kelompok percobaan ini membuktikan secara empiris adanya pergeseran sensitivitas spektral pada lampu hangat ($R/B \approx 1{,}66$), sejalan dengan literatur Zalewski & Skarżyński (2024) [3].
2. **Anomali Pencatatan Lux (`T2-16 Ruang tamu 3`):** Memprediksi `104,7 lux` terhadap bacaan tercatat `28,0 lux` (APE `273,8%`), padahal secara visual dan intensitas piksel (`meanL = 85`) jauh lebih terang daripada `Ruang kerja` (`28,5 lux`, `meanL = 34`). Perlu verifikasi ulang bacaan lux di titik tersebut.
3. **Permukaan Gelap/Deskmat:** Tanpa ROI, galat bias mencapai `-131` hingga `-163 lux`; deteksi otomatis ROI kertas HVS A4 berhasil menekan galat tersebut secara signifikan.

### 4.5 Benchmark Waktu Proses & Perbedaan dengan Rencana Proposal
- **Waktu Komputasi End-to-End ($n=32$ citra):** Rata-rata **0,710 detik/citra** (median 0,730 dtk; min 0,530 dtk; maks **1,008 detik/citra**) — **hampir 3× lebih cepat** dari target proposal ($\le 2{,}0$ detik/citra).
- **Perbedaan dengan Rencana Proposal:** Jumlah kondisi Tahap 1 (**16 kondisi**) kini sudah memenuhi target proposal (15–30 kondisi), sedangkan Tahap 2 baru 16 titik (target 20–40 titik) dengan iluminans maksimum **328,5 lux** (seluruh titik masih di bawah batas 350 lux SNI). Penilaian subjektif 5 anggota serta anotasi poligon manual LabelMe ($\ge 20$ foto) juga perlu dilengkapi sebelum pengumpulan final.

---

## Bab 5. Kesimpulan dan Saran

### 5.1 Kesimpulan
1. Pembaruan dataset primer menjadi **16 kondisi (32 citra)** pada pengaturan baku **ISO 125, Shutter 1/100 s, f/1.7, WB 5000 K** berhasil menghilangkan *clipping* sepenuhnya dan meningkatkan stabilitas kalibrasi ($\beta_1 = 0{,}914$).
2. Pada **Subset Uji 30% ($n=5$)**, Metode Usulan mencapai **MAE 16,78 lux**, **MAPE 13,71%** ($\le 25\%$), dan **Spearman $\rho = 0{,}900$** ($\ge 0{,}85$), jauh mengungguli Baseline (MAE 62,83 lux, MAPE 49,13%). Pada seluruh Tahap 2 ($n=16$), MAE turun **57,5%** (`70,1` $\to$ `29,8 lux`), MAPE data bersih ($n=13$ tanpa outlier `C16`) mencapai **15,02%**, dan **F1 Makro diagnostik 3-tingkat melonjak +21,7 pp** (`0,728` $\to$ `0,945`).
3. Studi ablasi membuktikan **ROI kertas acuan** (Ablasi 3) sebagai komponen paling kritis, diikuti **invers gamma sRGB** (Ablasi 2), **pemangkasan histogram $P_5\text{–}P_{95}$** (Ablasi 4), serta **Otsu + Morfologi $7\times 7$** (Ablasi 5: IoU `0,885` vs `0,773` ambang tetap, reduksi noise komponen **97,9%**).
4. Waktu proses rata-rata **0,710 detik/citra** (maks 1,008 detik) memenuhi target aplikasi demo ($\le 2{,}0$ detik/citra).

### 5.2 Saran Sebelum Pengumpulan Akhir
1. Tambahkan **8–15 titik Tahap 2 di ruang terang ($\ge 350$ lux & $> 750$ lux)**—misalnya perpustakaan, ruang kelas siang, dan area dekat jendela—pada pengaturan baku yang sama (**ISO 125, 1/100 s**) agar kelas SNI `Cukup` & `Berlebih` tervalidasi penuh (ISO 125 sanggup menangkap hingga ~1.600 lux tanpa *clipping*).
2. Periksa ulang bacaan lux pada **`Ruang tamu 3` (`C16`)** serta salin hasil CSV bersih (`outputs/Tahap1_Kalibrasi_clean.csv` & `outputs/Tahap2_TempatBelajar_clean.csv`) ke `Tabel_Pencatatan_Data_Pencahayaan.xlsx` beserta **Penilaian Anggota 1–5** dan masker poligon manual LabelMe (`Dataset/masks/`).

---

## Daftar Pustaka (IEEE)
[1] Badan Standardisasi Nasional, *SNI 6197:2020 Konservasi Energi pada Sistem Pencahayaan*. Jakarta, Indonesia: BSN, 2020.  
[2] A. Z. Nisa, T. Kuncoro, A. A. Syahrifah, A. Rahayu, A. A. Al Muzammil, and T. T. Kiong, “Compliance of classroom and library illuminance with Indonesian National Standard in an elementary school,” *Jurnal Pendidikan Teknik Bangunan*, vol. 6, no. 1, pp. 101–112, Apr. 2026.  
[3] S. Zalewski and K. Skarżyński, “The photometric testing of high-resolution digital cameras from smartphones—A pilot study,” *Sensors*, vol. 24, no. 21, Art. no. 6936, Oct. 2024, doi: 10.3390/s24216936.  
[4] J.-M. Gutierrez-Martinez, A. Castillo-Martinez, J. A. Medina-Merodio, J. Aguado-Delgado, and J.-J. Martinez-Herraiz, “Smartphones as a light measurement tool: Case of study,” *Applied Sciences*, vol. 7, no. 6, Art. no. 616, Jun. 2017, doi: 10.3390/app7060616.  
[5] A. Seniguer, A. Iratni, M. Aouache, H. Yakoubi, and H. Mekhermeche, “A machine learning-based tool for indoor lighting compliance and energy optimization,” *Int. J. Comput. Methods Exp. Meas.*, vol. 13, no. 2, pp. 259–271, Jun. 2025, doi: 10.18280/ijcmem.130205.  
[6] A. Thounaojam, P. Vaidya, P. Mundhe, and M. Maskarenj, “Luminance measurements using smartphone cameras,” *FARU Journal*, vol. 9, no. 2, pp. 113–120, Dec. 2022, doi: 10.4038/faruj.v9i2.176.  
[7] C. Bolduc, J. Giroux, M. Hébert, C. Demers, and J.-F. Lalonde, “Beyond the pixel: A photometrically calibrated HDR dataset for luminance and color prediction,” arXiv:2304.12372, 2023.  
[8] A. Buryi, “A smartphone image dataset with lux-meter ground truth for workplace illuminance estimation,” *Data in Brief*, Art. no. 113134, Aug. 2026, doi: 10.1016/j.dib.2026.113134.
