# Analisis Kecukupan Pencahayaan Ruang Belajar Berbasis Pengolahan Citra Digital

**Tugas Besar Pengolahan Citra Digital (IF25-40410) · Program Studi Teknik Informatika · Institut Teknologi Sumatera · Semester Ganjil 2026/2027**  
**Dosen Pengampu:** Mohamad Idris, S.Si., M.Sc.

**Demo Live (GitHub Pages):** https://icnip.github.io/Tugas-Besar-Pcd-Deteksi-pencahayaan/

---

## Pembagian Peran Tim Pengembang (5 Anggota)

| NIM | Nama | Peran | Fokus Kontribusi Utama |
| :--- | :--- | :--- | :--- |
| `123140152` | **M Farisi Suyitno** | Project Lead | Integrasi repositori, orkestrasi notebook eksperimen, laporan akhir (DOCX), dan presentasi (PPTX) |
| `123140082` | **Hanifah Hasanah** | Data Engineer & Annotator | Protokol akuisisi dataset 32 citra (`ISO 125`), sinkronisasi `Tabel_Pencatatan_Data_Pencahayaan.xlsx`, audit kualitas data & `docs/DATA_CARD.md` |
| `123140009` | **Doni Agus Setiawan** | Computer Vision Engineer | Ekstraksi modul Python 6-tahap `src/lighting_pipeline.py` + CLI, `requirements.txt`, dan keselarasan formula `pipeline.js` & `exif.js` |
| `123140012` | **Handialrizky** | Evaluation & QA Analyst | Pengujian otomatis `tests/test_pipeline_qa.js` (9 skenario), analisis evaluasi Baseline vs Usulan, Ablasi 1–5, dan `docs/EVALUATION_QA.md` |
| `123140212` | **Diva Amelia Saputri** | Application Engineer | Antarmuka aplikasi web GitHub Pages (`index.html`, `style.css`, `app.js`), legenda zona histogram, panduan demo HP, & dokumentasi `README.md` |

---

## Fitur Aplikasi Web (GitHub Pages · Pure JavaScript)

Aplikasi web statis (`index.html`, `style.css`, `pipeline.js`, `exif.js`, `app.js`) berjalan **100% di sisi klien (tanpa server)** dan mengimplementasikan seluruh tahapan pengolahan citra klasik dari `Notebook_Tubes_PCD_Pencahayaan.ipynb`:

1. **Akses Kamera Belakang HP (`facingMode: environment`)** & **Unggah Foto (EXIF otomatis)** — mendukung tangkap tunggal maupun **Grafik Pencahayaan Ruangan Real-Time (Intensitas 0–255 vs Waktu)** lengkap dengan ekspor CSV.
2. **Tahap 1 — Pra-pemrosesan & ROI:** Gaussian filter $5\times 5$ dan deteksi otomatis ROI kertas acuan HVS A4 (`auto_otsu_paper`).
3. **Tahap 2 — Transformasi Intensitas:** Invers gamma sRGB (IEC 61966-2-1), luminans relatif ITU-R BT.709, dan normalisasi eksposur EXIF $Y_{\text{norm}} = Y \cdot \frac{N^2}{t \cdot \text{ISO}}$.
4. **Tahap 3 — Histogram 256-Bin & Fitur Sebaran:** `mean`, `median`, $P_5$, $P_{95}$, simpangan baku, entropi Shannon $H$, rasio keseragaman ($P_5/\mu$), rerata terpotong $P_5\text{–}P_{95}$, dan legenda zona warna histogram.
5. **Tahap 4 & 5 — Segmentasi Otsu, Silau, & Morfologi Elips $7\times 7$:** Pemetaan area gelap (biru) dan piksel jenuh/silau $I \ge 240$ (merah) beserta pembersihan komponen *noise* kecil (`-97,9%` komponen noise).
6. **Tahap 6 — Evaluasi Pencahayaan Berbasis Distribusi 0–255:** Penilaian kecukupan langsung dari grafik distribusi histogram 0–255 (**`Cukup`** jika rata-rata $\mu \ge 100$ atau $\ge 55\%$ piksel berada di sisi kanan $\ge 100$; **`Berlebih`** jika $\mu > 215$ atau silau $\ge 15\%$; **`Kurang`** jika distribusi dominan di sisi kiri $< 100$), lengkap dengan pembanding **Baseline Full-Frame** dan **toggle studi ablasi interaktif**.

---

## Cara Menjalankan Demo

### A. Demo Langsung dengan Kamera Belakang HP (Disarankan)
1. Buka tautan HTTPS GitHub Pages dari browser HP (Chrome/Safari):  
   https://icnip.github.io/Tugas-Besar-Pcd-Deteksi-pencahayaan/
2. Letakkan **kertas HVS A4 putih polos** di atas meja belajar yang ingin diuji.
3. Ketuk **Buka Kamera Belakang** dan izinkan akses kamera (koneksi HTTPS aktif otomatis di GitHub Pages).
4. Arahkan kamera dari jarak **~50 cm** hingga kertas putih masuk ke dalam kotak panduan hijau, lalu ketuk **Mulai Grafik Live** (pemindaian real-time) atau **Tangkap & Analisis** (1 frame penuh).
5. Amati status pencahayaan, grafik distribusi 0–255 (Kiri vs Kanan), serta 4-panel diagnostik. Klik **Unduh Log CSV** bila ingin menyimpan riwayat pengukuran.

### B. Demo Menggunakan Mode Unggah Foto
1. Buka tautan web di laptop atau HP, lalu klik **Unggah Foto**.
2. Pilih foto meja belajar (format JPEG/PNG). Aplikasi akan otomatis mengekstrak metadata EXIF (`ISO`, `Shutter`, `Aperture`) jika tersedia dan langsung menampilkan hasil 4-panel serta grafik distribusi.

### C. Menjalankan Pipeline Python & Pengujian Otomatis di Lokal
```bash
# 1. Instalasi dependensi Python
pip install -r requirements.txt

# 2. Jalankan analisis 1 citra lewat CLI Python
python src/lighting_pipeline.py path/ke/foto.jpg

# 3. Jalankan suite pengujian otomatis QA untuk pipeline.js
node tests/test_pipeline_qa.js
```

---

## Struktur Berkas Proyek

```text
Tugas-Besar-Pcd-Deteksi-pencahayaan/
├── index.html                                # Antarmuka aplikasi web (GitHub Pages)
├── style.css                                 # Gaya tema gelap & responsif layar HP (360-430px)
├── app.js                                    # Kontroler kamera belakang, grafik live, & 4-panel
├── pipeline.js                               # Implementasi 6-tahap PCD pure JavaScript
├── exif.js                                   # Parser EXIF JPEG zero-dependency
├── src/
│   └── lighting_pipeline.py                  # Modul Python modular + CLI (ekstraksi notebook)
├── tests/
│   └── test_pipeline_qa.js                   # 9 skenario uji otomatis QA untuk pipeline.js
├── docs/
│   ├── DATA_CARD.md                          # Dokumentasi protokol & audit dataset 32 citra
│   └── EVALUATION_QA.md                      # Ringkasan evaluasi Baseline, Ablasi 1-5, & QA
├── outputs/                                  # Grafik (fig01-fig08) & 11 tabel CSV hasil eksperimen
├── Dataset/
│   └── cacatan_dataset_pcd.txt               # Catatan lux & EXIF baku (foto .jpg di-.gitignore)
├── Notebook_Tubes_PCD_Pencahayaan.ipynb      # Notebook eksperimen lengkap (sudah dieksekusi)
├── Tabel_Pencatatan_Data_Pencahayaan.xlsx    # Tabel pencatatan 2 tahap (sinkron 32 citra ISO 125)
├── Laporan_Hasil_Eksperimen_PCD.md           # Laporan teknis eksperimen dalam Markdown
├── Laporan_Akhir_Tubes_PCD_Pencahayaan.docx  # Laporan akhir formal berformat ITERA
├── Presentasi_Tubes_PCD_Pencahayaan.pptx     # Slide presentasi (13 slide)
├── requirements.txt                          # Daftar pustaka Python
└── README.md                                 # Dokumentasi utama proyek
```
