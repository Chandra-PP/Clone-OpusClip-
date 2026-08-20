# 🎬 ClipForge — AI Video Clipping (Clone OpusClip)

Aplikasi web untuk mengubah video panjang (YouTube, Twitch, atau upload) menjadi klip pendek vertikal 9:16 siap-posting, lengkap dengan caption karaoke, deteksi momen terbaik oleh AI, dan skor virality — seperti OpusClip, tapi berjalan 100% di komputer Anda.

## Fitur

- **Get clips in 1 click** — tempel link YouTube/Twitch (atau upload file), semua otomatis.
  Ada **kolom Prompt AI opsional** di tab Video/VOD: tulis arahanmu (mis. "fokus ke punchline lucu,
  abaikan intro; caption gaya santai") dan AI pemilih momen akan mengikutinya.
- **Download otomatis** via yt-dlp (YouTube, Twitch VOD, dan ratusan situs lain).
- **📡 Auto-pantau akun X / TikTok** — daftarkan profil (mis. akun highlight Piala Dunia), app cek berkala & **otomatis** mengunduh klip baru lalu langsung memprosesnya jadi klip 9:16. TikTok diunduh **tanpa watermark**; X memakai cookies login Anda.
- **⚽ Auto-rekam pertandingan (instant replay)** — bot merekam layar/jendela aplikasi pemutar Anda secara terus-menerus ke buffer bergulir, lalu **otomatis memotong klip** saat ada gol / momen heboh. Deteksi gabungan: **lonjakan suara** (riuh penonton), **OCR papan skor**, dan **API skor langsung** — seperti instant replay otomatis.
- **⚽ Klip Highlight Fokus (bola & pemain)** — ambil sebuah highlight (upload atau link), app **menganalisis ke mana gerakan terkuat berpindah tiap saat** (di sekitar gol = bola + pemain yang mencetak + kiper) lalu **menggeser/memperbesar bingkai 9:16 mengikuti aksi** — seperti kamera yang mengejar bola. Murni analisis gerakan + FFmpeg, tanpa model deteksi objek.
- **Transkripsi lokal & gratis** dengan Whisper (faster-whisper), termasuk timestamp per kata.
- **Deteksi highlight + skor virality** dengan Claude API. Tanpa API key, otomatis fallback ke analisis heuristik.
- **AI Reframe** — klip dipotong ke format vertikal 1080×1920 (9:16).
- **AI Captions** — caption karaoke bergaya OpusClip dibakar ke video: font Montserrat ExtraBold kapital, outline tebal, kata aktif di-highlight dengan warna bergilir (kuning/hijau/cyan/pink) plus animasi pop.
- **Dashboard ala OpusClip** — dark mode, progress real-time per tahap, grid project, player klip, tombol download, salin caption + hashtag.
- **Split → Portrait** — mode kedua untuk video landscape panjang (mis. 1 jam+): video dibagi menjadi N klip berurutan (mis. 15–20) dan tiap klip dijadikan 9:16 dengan video diperbesar di tengah + background **blur** atau **gambar** unggahan Anda di atas-bawah. Tanpa AI, tanpa deteksi wajah — cocok untuk membuat banyak Reels/Shorts/TikTok dari satu video. Caption karaoke opsional (centang bila ingin, butuh transkripsi). **Overlay teks opsional**: badge **judul** di atas, badge **"Part N"** otomatis bernomor di bawah, dan **watermark** (teks atau upload logo PNG) di pojok — gaya seperti channel kompilasi (Cars 2 · Part 14 · Clipnema).

## Prasyarat

| Kebutuhan | Cara dapat |
|---|---|
| **GPU NVIDIA (CUDA)** | **Wajib** — transkripsi Whisper & render video (NVENC) berjalan di GPU. Pastikan driver NVIDIA terbaru terpasang |
| Node.js 18+ | https://nodejs.org |
| Python 3.10+ | `winget install Python.Python.3.12` |
| faster-whisper + runtime CUDA | `pip install faster-whisper nvidia-cublas-cu12 nvidia-cudnn-cu12` |
| FFmpeg & yt-dlp | **Otomatis** terunduh saat `npm install` (via ffmpeg-static & youtube-dl-exec) |
| API key Anthropic (opsional) | https://platform.claude.com — untuk kualitas deteksi highlight terbaik |

## Cara menjalankan

```powershell
# 1. Install semua dependency (sekali saja)
npm install
npm run install:all

# 2. (Opsional tapi disarankan) set API key Claude
copy server\.env.example server\.env
# lalu edit server\.env dan isi ANTHROPIC_API_KEY=sk-ant-...

# 3. Jalankan server + client sekaligus
npm run dev
```

Buka **http://localhost:5173** — tempel link YouTube, klik **Get clips in 1 click**, dan tunggu klip jadi.

> Catatan: jika `npm install` di folder server gagal dengan pesan "youtube-dl-exec needs Python",
> jalankan dengan: `$env:YOUTUBE_DL_SKIP_PYTHON_CHECK="1"; npm install --prefix server`

> **YouTube "HTTP Error 403: Forbidden" saat mengunduh?** Ini proteksi anti-bot YouTube untuk
> stream tertentu. App sudah otomatis mencoba beberapa *player client* (default → `android,ios`)
> dan mengulang unduhan. Bila masih 403:
> 1. Pastikan yt-dlp terbaru: `server\node_modules\youtube-dl-exec\bin\yt-dlp.exe -U`
> 2. Pakai cookies login Anda — set `YTDLP_COOKIES_FROM_BROWSER=chrome|edge|firefox|brave` di
>    `server\.env` (tutup browser dulu agar file cookies tidak terkunci), atau
> 3. Unduh videonya manual lalu pakai opsi **Upload file**.

## Cara kerja (pipeline)

```
Link/Upload → yt-dlp download → FFmpeg ekstrak audio (16kHz mono)
  → Whisper transkripsi (word timestamps)
  → Claude API pilih momen terbaik + skor virality (fallback: heuristik)
  → FFmpeg render tiap klip: crop 9:16 + burn caption karaoke (ASS) + thumbnail
```

Hasil tersimpan di `server/storage/projects/<id>/` (video sumber, klip MP4, thumbnail, transkrip).

## 📡 Auto-pantau akun (X / TikTok)

Menu **"Auto-pantau akun X / TikTok"** di dashboard mengubah ClipForge dari "tempel satu link"
menjadi pengumpul highlight otomatis — cocok untuk menangkap klip Piala Dunia 2026 begitu diposting.

**Cara pakai:**
1. Buka dashboard, klik panel **📡 Auto-pantau akun X / TikTok**.
2. Tempel URL **profil** akun, mis. `https://www.tiktok.com/@fifaworldcup` atau `https://x.com/FIFAWorldCup`.
3. Atur berapa klip terbaru yang diambil tiap pemeriksaan (default 3), beri nama, klik **➕ Pantau**.
4. App langsung memeriksa akun itu, lalu mengulang **tiap `MONITOR_INTERVAL_MINUTES` menit** (default 10).
   Tiap klip **baru** otomatis diunduh dan dijalankan lewat pipeline penuh → klip 9:16 + caption.

**Cara kerja:** penjadwal memakai `yt-dlp --flat-playlist` untuk mengintip daftar klip terbaru tanpa
mengunduh, melewati ID yang sudah pernah diproses (dedupe), lalu hanya klip baru yang masuk antrian.
Daftar akun disimpan di `server/storage/watchers.json`.

**Login X (penting):** mengunduh video X hampir selalu butuh akun. Isi salah satu di `server/.env`:
- `X_COOKIES_FILE=C:\path\x-cookies.txt` — file cookies format Netscape (ekspor pakai ekstensi
  browser "Get cookies.txt"), **atau**
- `YTDLP_COOKIES_FROM_BROWSER=edge` — biar yt-dlp membaca cookies langsung dari browser tempat Anda
  sudah login (`chrome` | `edge` | `firefox` | `brave`).

TikTok publik umumnya jalan **tanpa** cookies dan diunduh **tanpa watermark** secara default.

> ⚠️ **Catatan hukum/ToS:** highlight Piala Dunia berhak cipta FIFA/penyiar, dan scraping otomatis
> bisa melanggar ToS X/TikTok. Gunakan untuk keperluan pribadi dan patuhi aturan platform.

## ⚽ Auto-rekam pertandingan (instant replay)

Menu **"⚽ Auto-rekam pertandingan"** memantau pertandingan yang sedang Anda tonton di PC ini,
lalu **otomatis memotong klip** tiap ada gol / momen heboh — tanpa Anda menekan tombol apa pun.

**Cara kerja:**
1. Bot merekam **layar penuh atau jendela aplikasi pemutar** terus-menerus ke *buffer bergulir*
   (selalu menyimpan ~`CAP_BUFFER_SECONDS` detik terakhir) — seperti NVIDIA ShadowPlay / OBS Replay.
2. Tiga detektor mengawasi momen heboh (boleh dikombinasikan):
   - **🔊 Lonjakan suara** — riuh penonton / teriakan komentator (loudness ebur128). Menangkap gol,
     nyaris gol, drama kartu/penalti. **Butuh perangkat audio loopback** (lihat di bawah).
   - **🔢 OCR papan skor** — membaca angka skor di layar, memicu saat skor berubah. **Butuh tesseract.**
   - **📡 API skor langsung** — event gol/kartu dari API sepak bola. Paling presisi untuk gol. **Butuh API key + ID fixture.**
3. Saat terpicu → bot memotong jendela **`−CLIP_PRE_SECONDS` s/d `+CLIP_POST_SECONDS`** dari buffer
   → simpan sebagai highlight, atau (opsi "Jadikan klip 9:16") jalankan pipeline penuh.
   `TRIGGER_COOLDOWN_SECONDS` mencegah satu gol jadi banyak klip.

**Cara pakai:** buka panel **⚽ Auto-rekam pertandingan** di dashboard → isi nama, pilih sumber
(layar/jendela), centang metode deteksi, klik **🔴 Mulai pantau & rekam**. Tombol **🎬** menguji
pemotongan klip kapan saja tanpa menunggu gol. Highlight muncul di log sesi (unduh) atau sebagai project.

**Penting — merekam SUARA pertandingan (untuk deteksi suara):**
Secara default ffmpeg hanya melihat mikrofon, bukan suara yang keluar dari aplikasi. Agar bot
mendengar siaran, aktifkan salah satu lalu pilih perangkatnya di form:
- **Stereo Mix** (Realtek): Control Panel → Sound → Recording → klik kanan → Show Disabled Devices → Enable, atau
- **VB-Audio Virtual Cable** (gratis): `https://vb-audio.com/Cable/` — set sebagai output, lalu rekam dari "CABLE Output".

Tanpa loopback, andalkan **API skor** (paling akurat untuk gol) dan/atau **OCR**.

**Catatan teknis:**
- Mode "jendela" perlu **judul jendela persis** dan jendela harus **terlihat** (gdigrab tak bisa
  menangkap jendela yang diminimalkan).
- OCR butuh `tesseract` di PATH: `winget install UB-Mannheim.TesseractOCR`.
- API default mengikuti bentuk API-Football (api-sports.io); daftar di `https://www.api-football.com/`,
  isi `SCORE_API_KEY`, dan masukkan **ID fixture** pertandingan di form.
- Merekam layar 1080p secara terus-menerus memakai CPU; turunkan `CAP_FPS` bila berat.

> ⚠️ **Hukum/ToS:** siaran Piala Dunia berhak cipta FIFA/penyiar. Rekam hanya untuk keperluan pribadi.

## ⚽ Klip Highlight Fokus (bola & pemain)

Menu **"⚽ Klip Highlight Fokus"** di dashboard mengubah sebuah highlight menjadi klip
vertikal 9:16 yang **bingkainya otomatis mengikuti aksi** — bola dan pemain yang mencetak gol —
alih-alih crop tengah statis yang sering memotong pemain keluar layar.

**Cara pakai:**
1. Buka panel **⚽ Klip Highlight Fokus (bola & pemain)**.
2. Pilih sumber: **Upload file** highlight, atau tempel **link YouTube/Twitch**.
3. Pilih seberapa dekat bingkai: **Lebar** (ikuti permainan), **Sedang**, atau **Dekat** (sorot pemain).
4. Biarkan **"Ikuti aksi"** aktif (kamera mengejar bola) atau matikan untuk crop tengah statis.
5. Klik **✨ Buat klip fokus**. Hasil muncul sebagai project di dashboard.

**Cara kerja (tanpa model AI berat):**
1. **Pass analisis gerakan** — FFmpeg mengecilkan video jadi frame grayscale mini (mis. 64×36)
   dan mengalirkannya sebagai rawvideo. Untuk tiap pasang frame, app menghitung selisih per
   kolom → **pusat-massa gerakan** (di mana aksi terjadi) + **energi total**. Di dekat gol,
   bola + pemain + kiper mendominasi gerakan, jadi pusat ini "mengikuti aksi".
2. **Deteksi banyak momen + penggabungan** — dari kurva energi gerakan, app mencari
   **beberapa puncak** (kandidat gol/momen heboh), lalu membuat **satu klip per momen**
   (mis. video 3-0 → beberapa klip gol). Tiap klip panjang (~1,5 menit: `pre`+`post`) agar
   proses gol + selebrasi tertangkap sampai kickoff berjalan lagi. Bila beberapa momen
   **berdekatan** (aksi berlanjut > 1 menit), jendelanya **digabung** jadi satu klip panjang
   (dibatasi `FOCUS_MAX_CLIP_SECONDS`). Input pendek (≤ `FOCUS_SINGLE_MAX_SECONDS`) diproses utuh.
3. **Penghalusan TANPA lag** — jalur kamera dihaluskan dengan rata-rata **terpusat (centered)**
   yang tidak menimbulkan phase-lag, jadi kamera tetap **responsif** mengejar bola (tidak telat),
   dengan pengaman kecepatan yang longgar untuk meredam lonjakan noise.
4. **Render** — FFmpeg memotong jendela 9:16 tiap momen lalu **menggeser posisi crop per-frame**
   mengikuti jalur tadi (ekspresi `crop` berbasis waktu) dan menskalakannya ke 1080×1920.
5. **Caption + hashtag otomatis** — judul video diurai (nama tim + skor + turnamen) menjadi
   **caption siap-posting + hashtag** untuk tiap klip; tombol **📋 Salin caption** menyalinnya
   sekali klik. Tanpa perlu API key.

> 💡 Sumber **landscape (16:9)** memberi hasil terbaik (ada ruang untuk menggeser). Antarmuka
> analisis (`analyzeActionPath`) sengaja dibuat agar kelak bisa diganti detektor bola/pemain
> terlatih (mis. YOLO) tanpa mengubah bagian render.

### 🧠 Analisa AI (deteksi gol, tim & selebrasi dari komentar)

Centang **"Analisa AI"** di panel untuk hasil yang lebih presisi. Memakai **dua tahap** —
Gemini melihat gambar (paling andal menemukan semua gol), DeepSeek melengkapi dari komentar:

1. **Gemini menonton VIDEO** (`GEMINI_MODEL`, via File API) → menemukan **SETIAP gol** beserta
   **detiknya**, plus tebakan tim/pemain/selebrasi dari yang terlihat. Karena Gemini benar-benar
   *melihat* (bola masuk gawang, selebrasi), ini menangkap semua gol — bukan cuma yang disebut komentar.
2. **Whisper** mentranskrip komentar, lalu **DeepSeek** (`AI_PROVIDER`) **melengkapi** tiap gol:
   **tim pencetak** (kedua tim, atau satu tim bila *clean sheet*), **nama pemain**, dan **deskripsi**
   Bahasa Indonesia yang rapi.
3. Tiap gol jadi **anchor klip** (momen tepat — bukan intro/replay grafis), dan **caption + hashtag**
   dibuat dari info gol itu (mis. `🚨 GOOOL! Spain — Verena Torres (4-0)`).

**Fallback berjenjang** (selalu jalan): Gemini-video → (gagal) DeepSeek-transkrip → (gagal)
deteksi kata-kunci gol → deteksi gerakan. Tanpa `GEMINI_API_KEY`, langsung pakai tahap DeepSeek.

### 📝 Prompt & momen manual (akurasi tertinggi)

Kolom **"Prompt & momen manual"** di panel membuat hasilnya mengikuti **analisamu sendiri**:

- **Tulis instruksi** (mis. "fokus hanya gol Spanyol, abaikan peluang") → teks ini disisipkan ke
  prompt **Gemini & DeepSeek** sebagai prioritas tertinggi, menguatkan akurasi deteksi & caption.
- **Tempel DETIK** hasil analisamu (format `2:41`, `1:05:30`, atau `161 detik`) → app membuat
  **klip tepat di detik itu** (mode manual, paling akurat), lalu **DeepSeek melengkapi** tim, pemain,
  & caption dari instruksimu + komentar. Contoh isi kolom:

  ```
  Fokus gol Spanyol saja.
  Gol 1: 2:41 (Verena Torres, umpan silang)
  Gol 2: 5:30 (Aitana Bonmati, sundulan)
  Gol 3: 7:12
  Gol 4: 9:30
  ```

  → 4 klip di detik 161/330/432/570, caption mis. `🚨 GOOOL! Spanyol — Verena Torres (4-0)`.

### 🎯 Kamera presisi (Gemini Vision)

Analisa AI komentar (DeepSeek) memperbaiki *pemilihan momen* & *caption*, tetapi **tidak**
menggerakkan kamera (teks tak bisa "melihat" bola). Untuk **pemosisian kamera presisi**, centang
**"Kamera presisi (Gemini Vision)"** — Gemini benar-benar **melihat frame** tiap klip dan melacak
**posisi horizontal bola/aksi**, lalu jalur itu dipakai untuk menggeser bingkai 9:16 (menggantikan
heuristik gerakan).

**Cara kerja:**
1. Tiap klip momen diekstrak jadi frame mini (`FOCUS_VISION_FPS` fps, lebar `FOCUS_VISION_FRAME_WIDTH`).
2. Frame dikirim ke **Gemini** (`GEMINI_MODEL`), yang mengembalikan posisi x bola (0=kiri, 1=kanan) per frame.
3. Jalur itu dihaluskan (centered, tanpa lag) lalu dipakai sebagai gerak kamera.

**Setup:** dapatkan key di https://aistudio.google.com/apikey , isi `GEMINI_API_KEY` di
`server/.env`, lalu centang opsinya di panel. Tanpa key / bila Gemini gagal, **otomatis fallback**
ke deteksi gerakan.

> 💸 **Biaya & waktu:** Gemini dipanggil per klip dengan beberapa frame gambar — ada biaya API
> (kecil untuk `gemini-2.5-flash`) dan menambah waktu proses. Atur `FOCUS_VISION_FPS` /
> `FOCUS_VISION_MAX_FRAMES` untuk mengontrol jumlah frame (biaya). Alternatif lain untuk pelacakan
> bola adalah detektor objek lokal **YOLO** (gratis/offline) — antarmuka kamera dibuat agar mudah
> diganti ke sana bila diinginkan.

## Konfigurasi (`server/.env`)

| Variabel | Default | Keterangan |
|---|---|---|
| `ANTHROPIC_API_KEY` | _(kosong)_ | Tanpa ini, analisis memakai heuristik sederhana |
| `CLAUDE_MODEL` | `claude-opus-4-8` | Model Claude untuk analisis |
| `WHISPER_MODEL` | `base` | `tiny`/`base`/`small`/`medium`/`large-v3` — makin besar makin akurat & lambat |
| `WHISPER_LANGUAGE` | `auto` | Kunci bahasa (mis. `id`) agar transkripsi lebih akurat daripada deteksi otomatis |
| `CAPTION_FONT_SIZE` | `92` | Ukuran font caption (kanvas 1080×1920) |
| `CAPTION_UPPERCASE` | `true` | Caption ditulis KAPITAL seperti OpusClip |
| `CAPTION_COLORS` | `FFD400,3DFF7E,00E5FF,FF4D8D` | Warna highlight kata aktif (hex tanpa `#`), bergilir per baris |
| `PYTHON_PATH` | _(deteksi otomatis)_ | Isi manual jika Python tidak terdeteksi |
| `MAX_CLIPS` | `6` | Jumlah maksimum klip per video |
| `PORT` | `4000` | Port API server |
| `MONITOR_AUTOSTART` | `true` | Jalankan penjadwal auto-pantau saat server menyala |
| `MONITOR_INTERVAL_MINUTES` | `10` | Selang waktu antar pemeriksaan akun (menit) |
| `MONITOR_MAX_PER_CHECK` | `3` | Default jumlah klip terbaru per akun tiap pemeriksaan |
| `X_COOKIES_FILE` | _(kosong)_ | Path file cookies Netscape untuk login X |
| `TIKTOK_COOKIES_FILE` | _(kosong)_ | Path file cookies TikTok (opsional) |
| `YTDLP_COOKIES_FROM_BROWSER` | _(kosong)_ | Baca cookies dari browser: `chrome`/`edge`/`firefox`/`brave` |
| `CAP_FPS` | `20` | FPS perekaman layar (turunkan bila CPU berat) |
| `CAP_BUFFER_SECONDS` | `150` | Panjang buffer bergulir instant-replay (detik) |
| `CAP_AUDIO_DEVICE` | _(kosong)_ | Perangkat audio loopback dshow untuk deteksi suara |
| `CLIP_PRE_SECONDS` / `CLIP_POST_SECONDS` | `25` / `20` | Jendela klip sebelum/sesudah momen |
| `TRIGGER_COOLDOWN_SECONDS` | `25` | Jeda minimum antar pemicu |
| `AUDIO_THRESHOLD_DB` | `8` | Ambang lonjakan suara di atas baseline (dB) |
| `SCORE_API_KEY` | _(kosong)_ | API key skor langsung (deteksi gol via API) |
| `SCORE_API_URL` | api-sports v3 | Base URL API skor |
| `TESSERACT_PATH` | `tesseract` | Path biner tesseract untuk OCR papan skor |
| `FOCUS_ANALYZE_FPS` | `6` | FPS pass analisis gerakan (Klip Fokus) |
| `FOCUS_ANALYZE_WIDTH` / `FOCUS_ANALYZE_HEIGHT` | `64` / `36` | Ukuran frame mini untuk analisis gerakan |
| `FOCUS_SMOOTH_SECONDS` | `1.4` | Penghalusan jalur kamera (detik, centered/tanpa lag) — besar = lebih mulus tapi kurang responsif |
| `FOCUS_MAX_PAN_PER_SECOND` | `0.8` | Pengaman kecepatan geser kamera (fraksi lebar/detik) — longgar agar bisa mengejar bola |
| `FOCUS_MAX_SECONDS` | `60` | Bila input lebih panjang, ambil jendela sekitar momen puncak (detik) |
| `FOCUS_PRE_SECONDS` | `18` | Detik sebelum momen puncak untuk awal jendela klip |
| `FOCUS_DEFAULT_ZOOM` | `1.15` | Tingkat zoom default (1=lebar, >1=lebih dekat) |
| `FOCUS_SINGLE_MAX_SECONDS` | `70` | Input ≤ ini diproses utuh (1 klip); lebih panjang → banyak klip per momen |
| `FOCUS_MAX_CLIPS` | `8` | Jumlah maksimum momen (gol) yang dideteksi sebelum digabung |
| `FOCUS_CLIP_PRE_SECONDS` / `FOCUS_CLIP_POST_SECONDS` | `20` / `80` | Jendela tiap klip: sebelum/sesudah puncak (detik) — post panjang agar gol+selebrasi sampai kickoff |
| `FOCUS_MIN_GAP_SECONDS` | `30` | Jarak minimum antar puncak terdeteksi (jendela yang tumpang tindih digabung) |
| `FOCUS_MAX_CLIP_SECONDS` | `180` | Batas atas panjang satu klip hasil penggabungan (detik) |
| `GEMINI_API_KEY` | _(kosong)_ | Key Gemini untuk kamera presisi (vision). Tanpa ini → fallback ke gerakan |
| `GEMINI_MODEL` | `gemini-2.5-flash` | Model Gemini untuk pelacakan bola |
| `FOCUS_VISION_FPS` | `1` | Frame/detik yang dikirim ke Gemini untuk melacak bola |
| `FOCUS_VISION_MAX_FRAMES` | `90` | Batas frame per klip (kontrol biaya/ukuran request) |
| `FOCUS_VISION_FRAME_WIDTH` | `512` | Lebar frame (px) yang dikirim ke Gemini |

## Struktur proyek

```
web-clipper/
├── server/              # Express API + pipeline video
│   └── src/
│       ├── index.js     # Entry point API
│       ├── routes/      # /api/projects, /api/system, /api/watchers, /api/sessions
│       ├── pipeline/    # download, discover, monitor, capture, matchMonitor, devices,
│       │   │            #   media, transcribe, analyze, captions, render, focus, runFocus,
│       │   │            #   focusCaption, focusAnalyzeAI, focusVisionGemini
│       │   └── detectors/  # audio (suara), ocr (papan skor), scoreApi (API skor)
│       ├── scripts/     # transcribe.py (faster-whisper)
│       └── lib/         # store (project), watchers, sessions (pertandingan), exec
└── client/              # React + Vite (dashboard ala OpusClip)
    └── src/
        ├── pages/       # Dashboard, ProjectPage
        └── components/  # LinkCard, WatchersPanel, MatchCapturePanel, FocusClipPanel, ToolsRow, ClipCard, dll.
```

## Tips

- Video pertama akan lebih lama: Whisper mengunduh model (~75 MB untuk `base`) sekali saja.
- Transkripsi dan render memakai CPU — video 1 jam dengan model `base` butuh beberapa menit.
- Bahasa Indonesia didukung Whisper; untuk akurasi lebih baik pakai `WHISPER_MODEL=small` atau `medium`.
- Sudah ada 1 project contoh hasil uji otomatis — bisa dihapus lewat tombol 🗑️ di dashboard.
- **Split → Portrait & batas platform:** durasi tiap klip = total durasi ÷ jumlah klip. Perhatikan batas durasi platform target — **Facebook Reels hingga ~5 menit**, **TikTok** longgar (s/d 10 menit), **Instagram Reels** ~3 menit, **YouTube Shorts** maks 3 menit. Untuk video 1 jam yang dibagi 18 klip (~3,3 menit/klip), klip aman untuk Facebook Reels & TikTok, tetapi sedikit melewati batas YouTube Shorts/IG Reels — perbanyak jumlah klip (mis. ≥20) bila ingin menargetkan Shorts/IG juga.
- Ukuran & ketebalan background mode Split bisa diatur lewat `REELS_FG_HEIGHT` di `server/.env` (lihat `.env.example`).
