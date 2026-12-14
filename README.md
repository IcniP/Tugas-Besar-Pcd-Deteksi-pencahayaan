# Analisis Kecukupan Pencahayaan Ruang Belajar Berbasis Pengolahan Citra Digital

**Tugas Besar Pengolahan Citra Digital (IF25-40410) · Program Studi Teknik Informatika · Institut Teknologi Sumatera · Semester Ganjil 2026/2027**  
**Dosen Pengampu:** Mohamad Idris, S.Si., M.Sc.

| NIM | Nama | Peran |
| :--- | :--- | :--- |
| 123140152 | M Farisi Suyitno | Project Lead |
| 123140082 | Hanifah Hasanah | Data Engineer & Annotator |
| 123140009 | Doni Agus Setiawan | Computer Vision Engineer |
| 123140012 | Handialrizky | Evaluation & QA Analyst |
| 123140212 | Diva Amelia Saputri | Application Engineer |

---

## Fitur Aplikasi Web (GitHub Pages · Pure JavaScript)

Aplikasi web statis (`index.html`, `style.css`, `pipeline.js`, `exif.js`, `app.js`) berjalan **100% di sisi klien (tanpa server)** dan mengimplementasikan ulang seluruh **5 tahap pengolahan citra + kalibrasi log-log** dari `Notebook_Tubes_PCD_Pencahayaan.ipynb`:

1. **Akses Kamera Belakang HP (`facingMode: environment`)** & **Unggah Foto (EXIF otomatis)** — mendukung mode tangkap tunggal maupun **Grafik Pencahayaan Ruangan Real-Time (Lux vs Waktu)** dengan ekspor CSV.
2. **Tahap 1 — Pra-pemrosesan & ROI:** Gaussian filter $5\times 5$ dan deteksi otomatis ROI kertas acuan HVS A4.
3. **Tahap 2 — Transformasi Intensitas:** Invers gamma sRGB (IEC 61966-2-1), luminans relatif ITU-R BT.709, dan normalisasi eksposur EXIF $Y_{\text{norm}} = Y \cdot \frac{N^2}{t \cdot \text{ISO}}$.
4. **Tahap 3 — Histogram 256-Bin & Fitur Sebaran:** `mean`, `median`, $P_5$, $P_{95}$, simpangan baku, entropi Shannon $H$, rasio keseragaman ($P_5/\mu$), dan rerata terpotong $P_5\text{–}P_{95}$.
5. **Tahap 4 & 5 — Segmentasi Otsu, Silau, & Morfologi Elips $7\times 7$:** Pemetaan area gelap (biru) dan piksel jenuh/silau $I \ge 240$ (merah) beserta pembersihan komponen *noise* kecil.
6. **Tahap 6 — Evaluasi Pencahayaan Berbasis Distribusi 0–255:** Penilaian kecukupan langsung dari grafik distribusi histogram 0–255 (**`Cukup`** jika rata-rata $\mu \ge 100$ atau $\ge 55\%$ piksel berada di sisi kanan $\ge 100$; **`Berlebih`** jika $\mu > 215$ atau silau $\ge 15\%$; **`Kurang`** jika distribusi dominan di sisi kiri $< 100$), lengkap dengan pembanding **Baseline Full-Frame** dan **toggle studi ablasi interaktif**.

---

## Cara Deploy ke GitHub Pages

1. Push repository ini ke GitHub (atau klik **Publish repository** di GitHub Desktop).
2. Buka repository di GitHub &rarr; masuk ke **Settings** &rarr; **Pages**.
3. Pada bagian **Build and deployment**:
   - **Source:** `Deploy from a branch`
   - **Branch:** `main` &middot; Folder: `/ (root)` &rarr; klik **Save**.
4. Tunggu 1–2 menit hingga tautan HTTPS `https://<username>.github.io/<nama-repo>/` aktif.
5. Buka tautan tersebut dari **browser HP (Chrome/Safari)** lalu tekan **Buka Kamera Belakang** &rarr; **Mulai Grafik Live** (HTTPS wajib untuk izin kamera di ponsel).

---

## Struktur Repository

- `index.html`, `style.css`, `app.js`, `pipeline.js`, `exif.js` — Aplikasi web kamera belakang & grafik pencahayaan ruangan.
- `Notebook_Tubes_PCD_Pencahayaan.ipynb` — Notebook percobaan lengkap (sudah dieksekusi dengan seluruh grafik & metrik evaluasi/ablasi).
- `Laporan_Hasil_Eksperimen_PCD.md` — Laporan teknis 5 bab sesuai Panduan Tugas Besar PCD 2026/2027.
- `outputs/` — Luaran grafik (`fig01`–`fig08`) dan tabel CSV hasil evaluasi & ablasi.
- `Tabel_Pencatatan_Data_Pencahayaan.xlsx` — Template pencatatan data dua tahap.
- `Dataset/` — Foto mentah & arsip `.zip` diabaikan melalui `.gitignore` (catatan ringkas `Dataset/cacatan_dataset_pcd.txt` tetap disertakan).
