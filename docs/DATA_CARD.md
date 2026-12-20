# Data Card — Dataset Primer Pencahayaan Ruang Belajar (IF25-40410)

**Proyek:** Analisis Kecukupan Pencahayaan Ruang Belajar Berdasarkan Kecerahan, Histogram, dan Thresholding Citra Digital  
**Penanggung Jawab Data:** Hanifah Hasanah (NIM `123140082`) — Data Engineer & Annotator  
**Tanggal Akuisisi Dataset Aktif:** 3 Desember 2026 (`10:52:30` – `11:10:16` WIB)  
**Total Citra Primer:** 32 citra JPEG (16 kondisi berpasangan: 16 citra Tahap 1 Kalibrasi + 16 citra Tahap 2 Meja Belajar)

---

## 1. Protokol Pengambilan Data Primer

Seluruh citra diambil secara terkontrol menggunakan satu perangkat kamera ponsel untuk menjamin konsistensi respons radiometrik sensor:

| Parameter Akuisisi | Nilai Baku | Keterangan Teknis |
| :--- | :--- | :--- |
| **Perangkat & Lensa** | Samsung Galaxy S25 Edge, Utama 1x (`f/1.7`) | Fokus dan framing dijaga konsisten, tanpa zoom digital |
| **Mode Kamera** | Pro (Kamera bawaan, bukan Auto/Expert RAW) | Menonaktifkan auto-exposure (AE) dan HDR otomatis |
| **ISO** | `125` | Tetap untuk 32/32 citra (kepatuhan EXIF 100%) |
| **Shutter Speed** | `1/100` detik (`0.01 s`) | Kelipatan `1/100 s` untuk menghindari flicker lampu AC 50 Hz |
| **White Balance (WB)** | `5000 K` (Manual) | Menghindari pergeseran warna otomatis antar sumber cahaya |
| **Jarak & Sudut Kamera** | `~50 cm` tegak lurus bidang kerja | Mengurangi distorsi perspektif kertas acuan |
| **Objek Acuan Fotometrik** | Kertas HVS A4 putih polos | Permukaan difus berreflektansi konstan sebagai ROI kalibrasi |
| **Ground-Truth Iluminans** | Aplikasi Lux Meter HP (2–3 bacaan/titik) | Diletakkan tepat pada posisi kertas acuan; dicatat di `Dataset/cacatan_dataset_pcd.txt` |

### Struktur Dua Tahap Berpasangan
1. **Tahap 1 — Kalibrasi (`T1-01` s.d. `T1-16`, sufiks `(1).jpg`)**: Foto *close-up* kertas HVS A4 putih yang mengisi mayoritas frame. Seluruh 14 kondisi positif ($E > 0\text{ lx}$) digunakan untuk menyusun kurva regresi log-log kalibrasi radiometrik.
2. **Tahap 2 — Evaluasi Meja Belajar (`T2-01` s.d. `T2-16`, sufiks `(2).jpg`)**: Foto kondisi meja belajar nyata lengkap dengan latar meja gelap/kayu/abu-abu serta kertas HVS A4 di bidang kerja. Dibagi secara deterministik menjadi **11 titik Pengembangan (~70%)** dan **5 titik Uji (~30%)** sebagaimana tercatat di `outputs/Tahap2_TempatBelajar_clean.csv` dan `Tabel_Pencatatan_Data_Pencahayaan.xlsx`.

---

## 2. Alasan Teknis Perubahan ISO Baku (`ISO 500` → `ISO 125`)

Pada iterasi uji coba awal (14 citra, `ISO 500`, `1/100 s`, `f/1.7`), sensor terlalu sensitif pada iluminans menengah–tinggi sehingga permukaan kertas putih mulai mengalami **saturasi/clipping pada nilai intensitas 255** di sekitar `>= 320–400 lux`. Ketika kanal piksel terpotong di 255, informasi radiometrik hilang dan kurva kalibrasi melandai (non-linier).

Dengan menurunkan ISO baku sebesar 2 stop penuh dari **`ISO 500` ke `ISO 125`** (mempertahankan `Shutter 1/100 s` anti-flicker dan `f/1.7`):
- **0% piksel jenuh/clipping** pada seluruh 32 citra dataset aktif (maksimum iluminans 328,5 lx hanya mencapai rata-rata intensitas kertas ~165/255).
- Tersedia ruang dinamis (*headroom*) yang luas hingga kisaran `500–750+ lux` agar penambahan data ruang terang kategori **Cukup** (`350–750 lx`) dan **Berlebih** (`> 750 lx`) di masa mendatang tidak mengalami clipping.

---

## 3. Hasil Audit Kualitas Data

Audit otomatis dari `Notebook_Tubes_PCD_Pencahayaan.ipynb` dan pencocokan silang `Dataset/cacatan_dataset_pcd.txt` menghasilkan temuan berikut:

1. **Kepatuhan EXIF 100% (32/32 citra `OK`)**: Seluruh citra konsisten pada `ISO 125`, `ExposureTime = 0.01 s`, `FNumber = 1.7`, dan `WhiteBalance = Manual (1)`. Resolusi citra terdiri dari `4000×3000` (12 MP) dan `5712×4284` (24 MP), yang seluruhnya dinormalisasi ke lebar `1024 px` pada Tahap 1 pipeline.
2. **Konsistensi Bacaan Lux**:
   - **14 kondisi `OK`** dengan rentang iluminans `15,5` s.d. `328,5 lx` dan sebaran antar ulangan `< 7,2%` (di bawah batas toleransi `10%`).
   - **2 kondisi `Ukur ulang`** (`C02 Kamar Jendela Buka` dan `C06 jendela tutup`), karena bacaan lux meter bernilai `0,0 lx` (gelap total; pembagian selisih dengan 0 tak terdefinisi dan dieksklusi dari fit log-log $\ln E$).
3. **Verifikasi Alias Nama File**:
   - Pada `Dataset/cacatan_dataset_pcd.txt`, kondisi `C09` tercatat sebagai `lampu meja 2`, sedangkan berkas foto yang tersimpan bernama `Lampujendela2 (1).jpg` dan `Lampujendela2 (2).jpg`.
   - Keduanya dipastikan merupakan pasangan yang sama berdasarkan urutan kronologis stempel waktu EXIF (`11:05:18` dan `11:05:25`, tepat di antara `C08` pukul `11:04:53` dan `C10` pukul `11:06:08`).
4. **Temuan Outlier Pengukuran (`T2-16 Ruang tamu 3` / `C16`)**:
   - Permukaan kertas acuan pada `Ruangtamu3 (1)/(2).jpg` tampak jauh lebih terang (`μ ≈ 85/255`, prediksi model `104,7 lx`) dibanding bacaan lux meter yang tercatat (`27,0` dan `29,0 lx`, rata-rata `28,0 lx`).
   - Diduga terjadi bayangan parsial pada sensor HP atau ketidaksesuaian posisi saat pengukuran lux. Kondisi ini tetap dipertahankan untuk transparansi ilmiah dan dilaporkan bersama analisis sensitivitas tanpa `C16` (`n = 13`, MAPE turun dari `33,5%` menjadi `15,0%`).
5. **Variasi Suhu Warna Lampu (9 Titik Lampu Meja)**:
   - Dataset mencakup 3 suhu warna lampu meja (`Netral`, `Dingin/Biru` R/B ≈ `0,77`, dan `Hangat/Kuning` R/B ≈ `1,66`) pada kondisi WB terkunci `5000 K`, sehingga memungkinkan analisis galat spektral secara langsung.

---

## 4. Kebijakan Pelacakan Git (`.gitignore`)

Agar repositori GitHub tetap ringan dan bersih dari berkas biner besar:
- Seluruh foto mentah (`Dataset/*.jpg`) dan arsip terkompresi (`*.zip`, `*.rar`, `*.7z`) **diabaikan oleh Git** melalui `.gitignore`.
- Hanya berkas catatan metadata teks `Dataset/cacatan_dataset_pcd.txt` yang tetap di-track melalui aturan pengecualian `!Dataset/cacatan_dataset_pcd.txt`.
- Reproduksibilitas eksperimen tetap terjamin melalui tabel hasil bersih di `outputs/Tahap1_Kalibrasi_clean.csv`, `outputs/Tahap2_TempatBelajar_clean.csv`, dan `Tabel_Pencatatan_Data_Pencahayaan.xlsx`.

---

## 5. Panduan Ekspansi Dataset & Anotasi Manual (Tahap Lanjutan)

1. **Penambahan Data Ruang Terang (`Cukup` 350–750 lx & `Berlebih` > 750 lx)**:
   - Gunakan setelan baku yang sama (`Mode Pro`, `ISO 125`, `1/100 s`, `f/1.7`, `WB 5000 K`, kertas HVS A4, jarak `~50 cm`).
   - Ambil minimal 8–10 titik di ruang kelas/perpustakaan terang (siang dekat jendela atau di bawah lampu TL ganda) untuk kelas **Cukup**, serta 5–8 titik di area semi-terbuka/sorot cahaya langsung untuk kelas **Berlebih**.
   - Catat 3 ulangan lux per titik pada `Tabel_Pencatatan_Data_Pencahayaan.xlsx` dan simpan foto mentah secara lokal di `Dataset/`.
2. **Penyimpanan Masker Anotasi Manual (LabelMe)**:
   - Untuk evaluasi segmentasi area gelap dan silau berbasis poligon manusia (target minimal 20 foto), simpan masker biner PNG dengan nama sesuai ID foto pada jalur:
     ```text
     Dataset/masks/<ID_Foto>.png   (contoh: Dataset/masks/T2-01.png)
     ```
   - Gunakan nilai piksel `0` = normal, `128` = area gelap/bayangan, dan `255` = area silau/pantulan berlebih.
