/* Peta Cuaca — frontend (angin + hujan, GFS)
 * Membaca catalog.json + aset dari pipeline backend; angin = partikel + heatmap
 * kecepatan, hujan = heatmap laju hujan. Layout & gaya ala BMKG Signature.
 */
// ================= MODEL =================
// Dua sumber data. GFS = model global, realtime, seluruh Asia Tenggara.
// WRF 9 km = keluaran meteorologi WRF-Chem dari server ITERA, se-Indonesia.
// Pindah model = MUAT ULANG halaman, bukan tukar state di tempat. Disengaja:
// ada belasan cache lazy (point_data, city_data, siklon, ITCZ, isobar, monsun,
// profil) yang semuanya terkunci ke DATA_BASE. Menukarnya di tempat berarti
// membatalkan semuanya satu per satu, dan satu yang kelewat = data model lama
// nempel di model baru. Muat ulang selalu benar dan ongkosnya sepersekian detik.
// SATU MODEL SATU FOLDER, tidak ada yang nebeng di akar. Diminta pemilik
// 5 September 2026, dan susunan lama memang mengundang celaka. Dulu GFS duduk
// di AKAR data/output sedangkan model lain di sub-folder, jadi keluaran model
// baru yang salah taruh langsung MENIMPA catalog.json GFS, dan yang hilang
// justru model yang sudah jalan. Sekarang akar sengaja dibiarkan kosong,
// tidak ada model yang bisa menimpa model lain.
//
// Nama foldernya menyebut asal dan resolusinya, bukan nama internal. WRF 9 km
// dan WRFCHEM 9 km itu DUA KELUARAN DARI SATU RUN yang sama di server ITERA,
// yang satu parameter meteorologi yang satu parameter kimia. Yang meteorologi
// mendarat di sini, yang kimia di pohon Smokewatch.
//
// ANGKA RESOLUSI, 12 km sejak 12 September 2026. Nama foldernya sengaja TETAP
// wrfchem_9km_meteo, itu kesepakatan dengan backend supaya jalur push tidak
// ikut berubah. Jadi angka di nama folder JANGAN dipakai sebagai resolusi.
// Yang benar dikirim backend lewat catalog.model_label, dan samakanResolusi()
// di bawah menyalin angkanya ke label ini begitu katalognya mendarat.
//
// dx itu jarak antar sel dalam derajat, dipakai menghitung batas zoom-in di
// zoomMaksGrid(). Angka di sini cuma CADANGAN. Kalau katalog membawa
// image_bounds, jaraknya dihitung dari situ dan angka ini diabaikan.
// SATELIT ikut masuk daftar ini, bukan jadi layer tempelan di katalog GFS.
// Dia memang sumber data tersendiri, domainnya sendiri, waktunya sendiri,
// dan parameternya sendiri. Menumpangkannya ke GFS membuat garis waktu
// ramalan dan garis waktu pengamatan berebut satu penggeser.
//
// Dua penanda baru di baris ini dibaca di banyak tempat, jadi jangan
// dihapus. `privat` menentukan siapa yang lewat gerbang sandi dan siapa
// yang dapat keterangan uji coba. `satelit` menentukan siapa yang
// menyembunyikan parameter yang tidak dipunyainya, menyembunyikan pilihan
// level, dan tidak punya panel titik.
//
// `warna` dipakai GARIS MODEL di plot banding, dan cuma di situ. Ditaruh di
// tabel ini supaya tidak ada angka warna yang harus dicocokkan di dua tempat
// waktu model baru masuk. Tiga warna ini sengaja berjauhan di roda warna dan
// semuanya gelap, sebab latarnya putih dan garisnya setipis 1,6 px. Dua di
// antaranya memang di luar palet merek, dan itu disengaja: palet kita cuma
// punya satu biru gelap yang terbaca, sedangkan di sini yang dibedakan tiga
// hal yang setara.
//
// `cadangan` menyebut SUBFOLDER model ini di GitAction, dan model yang tidak
// punya baris itu memang tidak punya cadangan. Dulu pilihannya ditulis
// sebagai cabang `if` di basisCadangan(), satu cabang per model, dan itu
// berarti tiap model baru menambah cabang di tempat yang jauh dari sini.
// GFS tidak memakainya sebab katalognya duduk di AKAR keluaran, bukan di
// subfolder, lihat MODEL_GLOBAL.
//
// ECMWF `ekstra: false` walau pipelinenya menulis isobar, siklon, ITCZ,
// monsun, MJO, AUSMI, dan profil. Dengan false tiap fitur diperiksa dulu
// berkasnya ada atau tidak, jadi kalau satu run gugur di tengah dan satu
// berkas tidak tertulis, tombolnya hilang sendiri alih alih mengejar 404.
const MODELS = {
  /* SATU MODEL SAJA. Keluarannya dibaca dari folder di repo ini sendiri,
     yaitu hasil pipeline yang diterbitkan GitHub Pages. */
  gfs: {
    base: "data/output/gfs/",
    label: "NOAA/NCEP GFS - 28 km",
    ekstra: false,
    dx: 0.25,
    warna: "#1679AB",
    kredit: "Data: NOAA/NCEP GFS, domain publik.",
  },
};


// ================= SAKLAR MODEL =================
// Atmosight tahap awal SENGAJA cuma menampilkan GFS. Model lain tidak dihapus,
// cuma dimatikan, supaya bisa dinyalakan lagi tanpa menulis apa pun dari nol.
//
// CARA MENYALAKAN LAGI, ubah false jadi true di bawah ini. Tapi ingat,
// menyalakan di sini CUMA memunculkan pilihannya di dropdown. Yang membuat
// petanya berisi itu ADA DATANYA di base path model bersangkutan. Kalau cuma
// yang di sini dinyalakan, pilihannya muncul tapi peta kosong.
//
// Catatan lama di sini menyuruh menyalakan MASAK_MODEL_EXTRA di
// .github/workflows/deploy.yml juga. ITU SUDAH TIDAK BERLAKU di repo ini.
// Repo ini isinya tampilan saja dan tidak punya workflow. Yang memasak data
// sekarang server ITERA, dan dia mengirim hasilnya langsung ke folder
// data/output di hostingan.
//
// wrf9 DINYALAKAN 5 September 2026, sebab server ITERA sudah menjalankan
// WRF-Chem yang keluaran meteorologinya mengisi slot ini. Sebelum kirimannya
// mendarat, pilihannya muncul tapi masuk mode kosong, dan itu memang benar.
//
// WRF Citarum DIBUANG 5 September 2026 atas permintaan pemilik. Dia arsip ITB
// 2018-2019 dengan domain kecil sekitar Jawa, tidak pernah dinyalakan di sini,
// dan tidak ada yang akan mengisinya. Kodenya masih utuh di repo Kertas Cuaca
// kalau suatu saat diperlukan lagi.
const MODEL_AKTIF = {
  gfs: true,
  /* ECMWF DINYALAKAN 21 Oktober 2026. Datanya belum ada di hostingan, yang
     mengisinya untuk sekarang alur kerja kita sendiri di GitAction, dan
     ambilKatalog() otomatis memakai cadangan selama folder di hostingan
     masih kosong. Begitu server mengirimnya, dia pindah sendiri ke sana. */
  ec9: true,
  wrf9: true,          // keluaran meteorologi WRF-Chem 9 km dari server ITERA
  hima: true,          // citra Himawari-9, PENGAMATAN bukan ramalan
};
const modelHidup = (id) => !!MODELS[id] && MODEL_AKTIF[id] === true;

// Model PAJANGAN. Sengaja cuma dipamerkan di dropdown supaya rencananya
// kelihatan, tapi MATI dan tidak bisa dipilih. Tidak ada pipeline, tidak ada
// data, tidak ada base path. Kalau nanti salah satunya betul betul digarap,
// pindahkan dia ke MODELS di atas lalu nyalakan lewat MODEL_AKTIF.
// Daftarnya dipatok user. ECMWF dipasang lagi, dan angkanya BUKAN taksiran.
//
// ANGKANYA BERUBAH 21 Oktober 2026, dari 28 km jadi 9 km. Catatan lama di
// sini bilang HRES 9 km berbayar sehingga yang gratis cuma ifs/0p25, dan itu
// memang benar waktu dicek 4 September. ECMWF membukanya jadi gratis pada
// 20 Oktober 2026, latensi dua jam, lisensi CC-BY-4.0 wajib menyebut ECMWF.
// Sudah diperiksa langsung ke servernya, folder 0p1 betul betul ada dan bisa
// diambil tanpa akun.
// https://data.ecmwf.int/forecasts/<YYYYMMDD>/<HH>z/ifs/0p1/oper/
//
// MASIH PAJANGAN, dan itu disengaja. Layanannya baru sehari dan belum tiap
// run membawa folder 0p1, jadi belum ada yang mengisi base path-nya. Uji
// cobanya ada di repo atmosight, .github/workflows/ecmwf-uji.yml, dan dia
// sengaja TIDAK menerbitkan apa apa, hasilnya cuma artefak. Kalau sudah
// terbukti stabil, pindahkan barisnya ke MODELS lalu nyalakan lewat
// MODEL_AKTIF.
//
// LABELNYA "ECMWF - 9 km", bukan "ECMWF HRES" atau "IFS - 9 km". Pola di
// daftar ini nama lalu resolusi, dan HRES serta IFS itu istilah dalam yang
// tidak dikenal pembaca awam. Keterangan itu tempatnya di lencana sumber
// data, bukan di dropdown.
// "WRF - 9 km" DIKELUARKAN dari daftar ini 5 September 2026. Dia sudah jadi
// model sungguhan di MODELS, bukan pajangan lagi. Kalau dibiarkan di sini, dia
// muncul dua kali di dropdown, sekali hidup dan sekali mati.
const MODEL_PAJANGAN = [];

/* ================= STASIUN RADIOSONDE =================
   Delapan stasiun BMKG yang betul betul melepas balon dan pengamatannya
   sampai ke luar negeri lewat GTS. Diverifikasi 27 Oktober 2026 dengan
   menarik satu tahun riwayat tiap stasiun dari University of Wyoming,
   ketersediaannya 94 sampai 99,7 persen sepanjang Januari sampai Oktober.

   Koordinatnya dari berkas pengamatan itu sendiri, bukan dari daftar
   bandara, sebab yang kita tandai TITIK PELEPASAN BALON dan itu belum
   tentu sama persis dengan titik tengah bandaranya.

   DIPATOK DI SINI, bukan diambil dari server. Stasiunnya tidak pindah, dan
   menaruhnya di berkas terpisah cuma menambah satu permintaan jaringan
   untuk delapan baris yang tidak pernah berubah.

   `kode` itu nomor WMO, dan itu memang kode yang dipakai mengambil datanya.
   Kode ICAO bandaranya sengaja TIDAK ditulis, sebab beberapa nama di sini
   nama lama (Polonia, Jefman) dan menebak kodenya berisiko salah. */
const STASIUN_SONDE = [
  { kode: "96035", nama: "Medan / Polonia",          lat:   3.56, lon:  98.68 },
  { kode: "96509", nama: "Tarakan / Juwata",         lat:   3.33, lon: 117.56 },
  { kode: "96749", nama: "Jakarta / Soekarno-Hatta", lat:  -6.11, lon: 106.65 },
  { kode: "96935", nama: "Surabaya / Juanda",        lat:  -7.36, lon: 112.76 },
  { kode: "97180", nama: "Makassar / Hasanuddin",    lat:  -5.06, lon: 119.55 },
  { kode: "97230", nama: "Denpasar / Ngurah Rai",    lat:  -8.75, lon: 115.16 },
  { kode: "97372", nama: "Kupang / Eltari",          lat: -10.16, lon: 123.66 },
  { kode: "97502", nama: "Sorong / Jefman",          lat:  -0.93, lon: 131.11 },
];

const _mp = new URLSearchParams(location.search).get("model");
// Dijaga juga di sini, bukan cuma di dropdown. Kalau tidak, model yang sudah
// dimatikan masih bisa dibuka orang cuma dengan mengetik ?model=wrf di alamat.
const MODEL_ID = modelHidup(_mp) ? _mp : "gfs";
const MODEL = MODELS[MODEL_ID];

/* ---------------------------------------------------------------------
   MODE SEMATAN (?embed=1). Dipakai kartu Showcase di landing.

   Kartu itu tidak lagi memajang tangkapan layar. Dia memasang app INI
   sungguhan di dalam iframe, jadi yang dilihat orang peta hidup dengan data
   hari ini, bukan gambar yang basi begitu palet atau tata letaknya berubah.

   Yang dimatikan CUMA dua hal, interaksi peta dan pendaftaran service worker.
   Panel dan tombolnya sengaja DIBIARKAN tampil, sebab kartunya memang harus
   terbaca sebagai app yang utuh. Tombolnya tidak berfungsi bukan karena
   dilumpuhkan di sini, tapi karena seluruh kartu di landing ditutup satu
   tudung tautan, jadi klik di mana pun membuka app-nya.
   --------------------------------------------------------------------- */
const EMBED = new URLSearchParams(location.search).get("embed") === "1";
/* SUMBER DATA, SATU SAJA, DI REPO INI SENDIRI.
   Katalog dan gambar dibaca dari folder `data/output/<model>/` di repo ini,
   yaitu folder yang diisi GitHub Actions lalu diterbitkan GitHub Pages. Tidak
   ada sumber cadangan dan tidak ada server lain. Kalau katalognya belum ada,
   situs masuk mode kosong, dan itu memang keadaan awal sebelum pipeline
   pernah dijalankan. */
const _ap = new URLSearchParams(location.search).get("arsip") || "";
const ARSIP_ID = (_ap === "hist" || /^\d{4}-\d{2}-\d{2}$/.test(_ap)) ? _ap : "";
let DATA_BASE = ARSIP_ID === "hist"
  ? "data/output/gfs_hist/"
  : (ARSIP_ID ? `data/output/gfs_arsip/${ARSIP_ID}/` : MODEL.base);
const MODEL_GLOBAL = "gfs";
/* Sumber cadangan DIBUANG untuk template praktikum. Dibiarkan ada sebagai
   string kosong supaya sisa cabang `if (DATA_CADANGAN && ...)` di kode lama
   langsung gugur tanpa perlu disentuh satu per satu. */
const DATA_CADANGAN = "";

/* Kapan catalog.json MENDARAT di folder kita, dibaca dari header
   Last-Modified jawaban server. Diisi ambilKatalog(), dipakai segar24Jam()
   dan lencana sumber. SENGAJA bukan dari isi katalog: isi katalog
   menceritakan pekerjaan pipeline, sedangkan yang ditanya lencana cuma kapan
   berkasnya sampai. */
let katalogMendarat = null;

/* SATU PENGULANGAN kalau yang gugur itu jaringannya, bukan jawaban server.
   Jawaban HTTP apa pun TIDAK diulang, 404 dan 500 itu bukan soal jaringan. */
async function ambilKatalog() {
  let res;
  try { res = await fetchUlang(DATA_BASE + "catalog.json", { cache: "no-store" }); }
  catch (e) { return null; }                 // jaringan mati, dua kali
  if (!res.ok) return res.status === 404 ? null : res;
  katalogMendarat = res.headers.get("last-modified");
  return res;
}

window.__sumberData = () => DATA_BASE;
// Layer tambahan (siklon, ITCZ, isobar, monsun, Skew-T, level stratosfer) cuma
// ada di pipeline GFS. Di WRF berkasnya memang tak dibuat, jadi tombolnya
// disembunyikan daripada dibiarkan mengejar 404.
const PUNYA_EKSTRA = MODEL.ekstra;
/* Skew-T menyala kalau profile_meta.json ADA di folder model. GFS selalu punya,
   jadi langsung true. Model lain dicek dulu di terapkanFiturModel(), dan kartu
   Skew-T di popup titik cuma dibuat kalau berkasnya memang dikirim server. */
let SKEWT_ADA = PUNYA_EKSTRA;

// Definisi legend per layer: [label, warna, teksPutih?]
/* Palet anomali MJO, 18 pita. Huruf putih atau tinta ditentukan ANGKA
   KONTRAS, bukan selera. Diukur, tiga biru tergelap dan empat merah tergelap
   memang lebih terbaca berhuruf putih, sisanya berhuruf tinta. */
const MJO_PALET = ["#1364d2", "#1d6eeb", "#2782f0", "#3c96f5", "#50a5f5", "#78b9fa",
  "#94d0f9", "#b4f0fa", "#e1ffff", "#fffaaa", "#ffe878", "#ffc03c", "#ffa000",
  "#ff6000", "#ff3200", "#e11300", "#c00000", "#a50100"];
const MJO_PALET_PUTIH = [1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1];
/* 18 sel, 17 batas. Label tiap sel adalah batas ATASNYA, aturan yang sama
   dengan seluruh legenda lain di berkas ini. Sel pertama berarti "sama atau
   kurang dari", sel terakhir berarti "lebih dari". */
/* Enam pita, lima batas di 3, 6, 9, 12, dan 15. Label tiap sel tetap batas
   ATASNYA, aturan yang sama dengan seluruh legenda lain di berkas ini, jadi
   sel pertama berarti "kurang dari 3" dan sel terakhir "lebih dari 15". */
/* PITA ANOMALI ANGIN, dicuplik dari contoh GrADS yang dikirim pemilik.
   Enam pita, lima batas di 3, 6, 9, 12, dan 15 m/detik. Label tiap sel adalah
   batas ATASNYA, aturan yang sama dengan seluruh legenda lain di berkas ini.

   U850 ditampilkan SISI POSITIF saja, U200 sisi NEGATIF saja. Itu bukan
   pilihan rasa. Tanda tangan MJO itu BAROKLINIK, baratan 850 hPa berpasangan
   dengan timuran 200 hPa tepat di atas pusat konveksinya. Jadi dua duanya
   menyorot sisi yang memang menandai MJO, cuma tandanya berlawanan sebab
   lapisannya berlawanan.

   Pita terlemah BENING di dua duanya, bukan putih. Di bawah 3 m/detik
   anomalinya terlalu lemah untuk berarti apa apa, dan mengecatnya cuma
   menutupi peta di bawahnya.

   Ditulis sebagai DAFTAR TEGAS, bukan hitungan indeks. Percobaan pertama
   memakai 6 + i*3 dan sel terakhirnya jadi "18+" padahal mestinya "15+",
   sebab sel terakhir memang tidak punya batas atas. */
const ANOM_BARATAN = [
  ["3", "transparent", 0],
  ["6", "#dcdcff", 0],
  ["9", "#8071e8", 1],
  ["12", "#f8e275", 0],
  ["15", "#ffa000", 0],
  ["15+", "#e11300", 1],
];
/* Cerminnya. Urutan sel SELALU dari nilai terkecil ke terbesar, jadi yang
   paling pekat ada di KIRI dan beningnya di kanan, dekat nol. */
const ANOM_TIMURAN = [
  ["-15", "#e11300", 1],
  ["-12", "#ffa000", 0],
  ["-9", "#f8e275", 0],
  ["-6", "#8071e8", 1],
  ["-3", "#dcdcff", 0],
  ["0", "transparent", 0],
];


const MS_KE_KNOT = 1.943844;
let windUnit = (() => {
  try { return localStorage.getItem("windUnit") === "ms" ? "ms" : "kt"; }
  catch (e) { return "kt"; }
})();

// Konversi label batas legenda dari kt ke m/s (1:1 dengan warna PALET_ANGIN backend)
function labelAngin(labelKt) {
  if (windUnit !== "ms") return labelKt;
  const plus = labelKt.endsWith("+");
  const val = parseFloat(labelKt) / MS_KE_KNOT;
  return (val < 10 ? val.toFixed(1) : String(Math.round(val))) + (plus ? "+" : "");
}

function windUnitToggleHTML(prefix) {
  return `${prefix}<span class="wu-toggle" role="group" aria-label="Satuan angin">`
    + `<button type="button" class="wu-btn${windUnit === "kt" ? " active" : ""}" data-wu="kt">kt</button>`
    + `<button type="button" class="wu-btn${windUnit === "ms" ? " active" : ""}" data-wu="ms">m/s</button>`
    + `</span>`;
}

function setWindUnit(u) {
  const baru = u === "ms" ? "ms" : "kt";
  if (baru === windUnit) return;
  windUnit = baru;
  try { localStorage.setItem("windUnit", baru); } catch (e) {}
  if (typeof CITY_UNIT !== "undefined" && CITY_UNIT.wind_surface) {
    CITY_UNIT.wind_surface = baru === "ms" ? { u: "m/s", d: 1 } : { u: "kt", d: 0 };
  }
  renderLegend(activeLayer);
  // Recreate velocityLayer agar speedUnit ikut berubah (data diambil dari dataCache)
  if (velocityLayer) { map.removeLayer(velocityLayer); velocityLayer = null; }
  if (frames[current]) showFrame(current);
}

document.addEventListener("click", (e) => {
  const btn = e.target.closest(".wu-btn[data-wu]");
  if (btn) setWindUnit(btn.dataset.wu);
});

const LEGENDS = {
potensi_banjir: {
    head: "Potensi (%)",
    cells: [
      ["0", "transparent", 0],
      ["25", "#8ed82a", 0],
      ["40", "#ead821", 0],
      ["55", "#f5a91e", 0],
      ["70", "#f2701c", 1],
      ["85", "#e42320", 1],
      ["100", "#8a29c8", 1],
    ],
  },
kerentanan_medan: {
    head: "Topografi",
    words: true,
    cells: [
      ["Curam", "#2b5c8f", 1],
      ["Bukit", "#38a3a5", 0],
      ["Landai", "#80ed99", 0],
      ["Dataran", "#f9c74f", 0],
      ["Cekungan", "#e63946", 1],
    ],
  },
  wind_surface: {
    head: "m/s",
    cells: [
      ["2", "#2b83ba", 1],
      ["4", "#4da6ff", 0],
      ["6", "#4ecdc4", 0],
      ["8", "#66bd63", 0],
      ["10", "#a6d96a", 0],
      ["12", "#d9ef8b", 0],
      ["14", "#fee08b", 0],
      ["16", "#fdae61", 0],
      ["18", "#f46d43", 1],
      ["20", "#d73027", 1],
      ["20+", "#a50026", 1],
    ],
  },
  rain_surface: {
    head: "mm",
    cells: [["2", "#14378f", 1], ["4", "#2360c8", 1], ["8", "#22a5e0", 0], ["10", "#23d3c0", 0],
            ["15", "#35c84a", 0], ["20", "#8ed82a", 0], ["25", "#ead821", 0], ["30", "#f5a91e", 0],
            ["35", "#f2701c", 1], ["40", "#e42320", 1], ["50", "#e33bbf", 1], ["60", "#8a29c8", 1]],
  },
  rain_accum_surface: {
    head: "mm/hari",
    cells: [["5", "#14378f", 1], ["10", "#2360c8", 1], ["20", "#22a5e0", 0], ["40", "#23d3c0", 0],
            ["60", "#35c84a", 0], ["90", "#8ed82a", 0], ["120", "#ead821", 0], ["150", "#f5a91e", 0],
            ["200", "#f2701c", 1], ["300", "#e42320", 1], ["400", "#e33bbf", 1], ["500", "#8a29c8", 1]],
  },
  /* ANGIN GERAK AWAN dari Himawari-9. Ini angin yang DIUKUR dari
     perpindahan awan antar citra, bukan hitungan model, jadi dia pasangan
     yang pas untuk layer Angin GFS di sebelahnya.

     Legendanya bukan tangga angka melainkan TIGA LAPIS, sebab yang penting
     dibedakan memang lapisannya. Warnanya sama dengan warna panah di
     backend/pipeline/himawari_angin.py, dan dua duanya harus disetel
     bersama kalau diubah. */
  /* BRIGHTNESS TEMPERATURE kanal 13 Himawari-9, 10,4 mikrometer. Ini
     PENGAMATAN, bukan ramalan.

     Namanya DISENGAJA bukan "Puncak Awan". Yang dihitung suhu kecerahan
     kanalnya, bukan produk turunan Cloud Top Temperature.

     SKALANYA INFERNO, TUJUH tingkat dari -70 sampai -5, lalu bening di
     -3. Jaraknya 11 derajat, bukan angka bulat, sebab dua ujungnya yang
     dipatok pemilik lalu dibagi tujuh. Diminta pemilik 19 Okt, menggantikan abu dan
     kelabu yang dulu membuat sebagian besar awan terbaca kelabu rata.

     Rentangnya dipilih dari data. Percobaan -90 sampai -70 diukur dulu di
     tiga hari dan ternyata nyaris kosong, jadi batas dinginnya jadi -70.
     Yang sekarang mewarnai 11 sampai 14 persen domain.

     Angkanya WAJIB sama dengan SKALA di backend/pipeline/himawari.py. */
  temp_surface: {
    head: "°C",
    cells: [["0", "#2450b4", 1], ["8", "#4a97dc", 1], ["16", "#cfe4f2", 0], ["22", "#ffe08a", 0],
            ["28", "#fbaa4a", 0], ["32", "#ee7233", 0], ["36", "#d43325", 1], ["42", "#7d0d1a", 1]],
  },
};


// Tema per-layer: "dark" = latar peta gelap (overlay putih); "light" = latar
// terang (overlay gelap). Menentukan label/batas/partikel.
const LAYER_THEME = {
  wind_surface: "dark",
  rain_surface: "dark",
  rain_accum_surface: "dark",
  temp_surface: "dark",
  potensi_banjir: "dark",
  kerentanan_medan: "dark",
};
// Override warna border batas administrasi per-layer (selain default tema).
const BORDER_COLOR = {
  temp_surface: "#000000",       // batas hitam di atas heatmap suhu
  olr_anom: "#000000",
  u850_anom: "#000000",
  u200_anom: "#000000",
};

// --- LEVEL KETINGGIAN (dropdown LEVEL) ---
// Tombol layer memakai kunci PERMUKAAN (data-layer). Saat level "strato" dipilih,
// tombol Angin & Suhu dipetakan ke varian 70 hPa; variabel lain diredupkan.
/* Pemetaan ke lapisan ketinggian. KOSONG di template ini, sebab pipeline-nya
   cuma memasak permukaan. Dibiarkan ada supaya pemakainya tidak perlu diubah,
   dan supaya menambah lapisan 70 hPa nanti cukup mengisi dua tabel ini. */
const STRATO_OF = {};
const BASE_OF = {};
// Kunci katalog sebenarnya untuk sebuah tombol pada level aktif.
function resolveLayer(base) {
  return (mapLevel === "strato" && STRATO_OF[base]) ? STRATO_OF[base] : base;
}
/* SATU SAKLAR untuk seluruh ketinggian di atas permukaan.

   Diminta user 9 Sep 2026, semua model difokuskan ke PERMUKAAN dulu. GFS
   sebenarnya PUNYA data 70 hPa dan sudah jalan, tapi kalau cuma GFS yang
   punya ketinggian kedua, pemilihnya jadi tidak seragam antar model dan
   ceritanya susah dijelaskan. Jadi dimatikan tampilannya, bukan dihapus.

   Datanya TIDAK disentuh sama sekali, lapisan ketinggian tetap bisa ada
   di server. Menyalakannya lagi cukup mengubah baris ini jadi true, tidak ada
   yang lain yang perlu diubah, dan jangan lupa mengeluarkan 70 hPa dari
   LEVEL_PAJANGAN supaya tidak muncul dua kali. */
const LEVEL_ATAS_HIDUP = false;

// Apakah data stratosfer ada di katalog (kalau belum diregen, dropdown tetap mati).


// Redupkan tombol yang tak tersedia di level aktif (di strato: hanya Angin & Suhu).
//
// SATELIT lain perlakuannya. Dia cuma punya satu dua parameter, dan sebelas
// tombol redup berjajar di sebelah satu tombol hidup itu terbaca seperti
// aplikasinya rusak, bukan seperti sumber yang memang isinya sedikit. Jadi
// untuk satelit yang tidak ada datanya DISEMBUNYIKAN, bukan diredupkan.
// Model tetap diredupkan seperti dulu, sebab di model ketidakhadiran satu
// parameter itu kabar, bukan sifat sumbernya.


// Samakan tampilan kontrol level: dropdown desktop + tombol level HP.


// Ganti level (dari dropdown, tombol HP, atau restore hash). Pindah ke Angin bila
// layer aktif tak punya versi di level tujuan.


// Hidupkan pemilih LEVEL (dropdown desktop + tombol HP) bila data strato tersedia.
// ================= GERBANG SANDI MODEL WRF =================
// PERINGATAN JUJUR: ini berjalan di browser, jadi TIDAK mengamankan apa pun.
// Sandinya ada di berkas ini dan bisa dibaca siapa saja lewat view-source, dan
// berkas datanya di /backend/atmosight/data/output/wrf/ tetap bisa diambil langsung tanpa
// melewati halaman ini. Fungsinya cuma penghalang sopan supaya model ini tidak
// terbuka begitu saja bagi yang sekadar lewat. Kalau datanya benar benar harus
// dibatasi, satu satunya cara adalah tidak menerbitkannya di Pages publik.
const WRF_SANDI = "envi123!";
const WRF_KUNCI = "kertas-cuaca:wrf-tiket";

// Sandinya TIDAK diingat. Tiap muat ulang, dan tiap balik lagi dari GFS ke WRF,
// harus diketik lagi. Permintaan user.
//
// Masalahnya, membuka WRF itu MEMUAT ULANG halaman (?model=wrf), jadi kalau
// sama sekali tak ada yang disimpan, sandi yang barusan benar akan langsung
// ditanya lagi begitu halaman baru terbuka. Jadi dipakai TIKET SEKALI PAKAI:
// ditulis tepat sebelum pindah, lalu DIHAPUS saat dibaca. Sekali dipakai habis.
// Akibatnya F5 menanyakan lagi, dan pulang pergi GFS-WRF juga menanyakan lagi,
// persis yang diminta.



// ---- TAUTAN SURAT DI KAKI KARTU SANDI ----
//
// Dibuka ke JENDELA TULIS GMAIL, bukan mailto:. Alasannya diukur dari
// kenyataan, bukan selera: mailto: menyerahkan urusannya ke aplikasi surat
// bawaan, dan di laptop yang tidak punya satu pun yang terpasang, mengklik
// tautannya TIDAK MENGHASILKAN APA APA. Di situ orang berhenti, dan kartu
// sandi memang sudah jalan buntu tanpa itu. Alamat tujuannya sendiri alamat
// Gmail, dan hampir semua yang memakai situs ini sudah masuk Gmail di
// perambannya, jadi jendela tulisnya langsung terbuka siap diketik. Di HP,
// tautan mail.google.com dibelokkan sendiri ke aplikasi Gmail.
//
// Yang terlihat di kartu TETAP alamat emailnya, bukan tulisan lain, supaya
// yang lebih suka memakai aplikasi suratnya sendiri masih bisa menyorot dan
// menyalinnya. Atribut title-nya juga alamat polos itu.
//
// Perihalnya ikut pintu yang sedang terkunci, jadi yang menerima surat
// langsung tahu akses apa yang diminta tanpa perlu bertanya balik.
const KONTAK_EMAIL = "envirocircleind@gmail.com";



// Kalimat kartu untuk tiap pintu. SATU kartu dipakai dua pintu, jadi
// kalimatnya ikut dikirim waktu memanggil, bukan dipatok di markup.
const GERBANG_MODEL = {
  judul: "Model terkunci",
  catatan: "Masukkan sandi untuk menampilkan model ini.",
  perihal: "Permintaan akses model privat Atmosight",
  isi: "Halo tim Envirocircle,\n\nSaya ingin meminta akses untuk membuka model privat di Atmosight.\n\nNama:\nAsal instansi:\nKeperluan:\n\nTerima kasih.",
};
const GERBANG_CSV = {
  judul: "Unduhan terkunci",
  catatan: "Masukkan sandi untuk mengunduh data titik ini sebagai CSV.",
  perihal: "Permintaan akses unduhan data titik Atmosight",
  isi: "Halo tim Envirocircle,\n\nSaya ingin meminta akses untuk mengunduh data titik Atmosight dalam bentuk CSV.\n\nNama:\nAsal instansi:\nKeperluan:\n\nTerima kasih.",
};

// Tampilkan modal, kembalikan janji true kalau sandinya benar.
//
// Dulu fungsi ini menerima nama model dan menulis "Buka <nama>" ke #pw-title,
// tapi h2 itu TIDAK PUNYA id waktu itu, jadi barisnya tidak pernah jalan dan
// kartunya selalu berbunyi "Model terkunci". Sekarang idnya ada, dan judul
// serta catatannya DITULIS ULANG tiap kali dibuka, bukan cuma kalau ada yang
// dikirim. Kalau yang kosong dibiarkan apa adanya, pintu kedua akan memakai
// kalimat pintu yang dibuka sebelumnya.


/* ================= KETERANGAN UJI COBA, MODEL PRIVAT =================

   Diminta pemilik atas saran rekan tim, dan alasannya kuat. Model ini
   dijalankan dengan satu konfigurasi dan parameterisasi yang sama untuk
   seluruh Indonesia, tanpa penyetelan per wilayah, jadi ada wilayah yang
   hasilnya bisa meleset. Pembaca berhak tahu itu sebelum memakai angkanya,
   terutama kalau prakiraannya nanti ternyata salah.

   Muncul SEKALI TIAP SESI, bukan tiap pindah halaman, dan cuma di model
   privat. Model global tidak diberi keterangan ini, dia produk yang sudah
   dipakai luas dan memberinya peringatan yang sama malah mengaburkan maksud
   peringatannya.

   Penandanya TIDAK hilang sesudah ditutup. Tombol tanda seru di samping
   tombol layar penuh tetap ada selama model privat terbuka, dan dia membuka
   kartu ini lagi kapan saja. */


/* TIAP KALI MASUK, bukan sekali per sesi.

   Versi lama menyimpan penanda di sessionStorage, jadi kartunya cuma muncul
   di kunjungan pertama. Masalahnya SANDINYA TIDAK BEGITU. Tiketnya sekali
   pakai dan langsung hangus, jadi pindah ke model lain lalu balik lagi
   tetap diminta sandi. Hasilnya mulai kunjungan kedua orang mengetik sandi
   lalu tidak ada apa apa yang muncul, dan itu terbaca seperti kartunya
   rusak. Dilaporkan pemilik.

   Sekarang dua duanya seirama, sandi diminta tiap masuk dan keterangannya
   ikut muncul tiap masuk. Menutupnya tetap satu klik, dan tombol tanda seru
   di samping tombol layar penuh membukanya lagi kapan saja. */


/* Angka resolusi model diambil dari katalog, bukan dipatok di kode.
   Backend mengubah grid WRF dari 9 km jadi 12 km tanpa mengganti nama folder,
   dan angka barunya mereka kirim di catalog.model_label. Yang diambil di sini
   CUMA angka kilometernya. Nama produknya tetap punya kita, sebab model_label
   mereka memakai nama internal backend yang tidak dipakai di situs ini. */
function samakanResolusi(cat) {
  const m = /(\d+(?:[.,]\d+)?)\s*km/i.exec((cat && cat.model_label) || "");
  if (!m || !MODEL) return;
  const baru = MODEL.label.replace(/\d+(?:[.,]\d+)?\s*km/i, m[1] + " km");
  if (baru === MODEL.label) return;
  MODEL.label = baru;
  const sel = $("model-select");
  const opt = sel && Array.from(sel.options).find((o) => o.value === MODEL_ID);
  if (opt) opt.textContent = baru;
}

// Dropdown MODEL. Dulu dekoratif satu opsi, sekarang benar benar memindah sumber
// data. Pindah model = muat ulang halaman dengan ?model=..., alasannya ada di
// komentar MODELS di atas.
function setupModelSelect() {
  const sel = $("model-select");
  if (!sel) return;
  sel.innerHTML = "";
  const hidup = Object.entries(MODELS).filter(([id]) => modelHidup(id));
  for (const [id, m] of hidup) {
    const o = document.createElement("option");
    o.value = id;
    o.textContent = m.label;
    sel.appendChild(o);
  }
  // Model pajangan ditempel di ekor, mati dan tak bisa dipilih.
  for (const m of MODEL_PAJANGAN) {
    const o = document.createElement("option");
    o.textContent = m.label;
    o.disabled = true;
    sel.appendChild(o);
  }
  sel.value = MODEL_ID;
  /* Dropdown TETAP TAMPIL walau isinya satu baris. Di app aslinya dia
     disembunyikan supaya tidak ada pemilih tanpa pilihan, tapi di template ini
     panel Model memang bagian yang harus terlihat. */
  // Pindah model cuma boleh ke yang hidup. Option pajangan sudah disabled,
  // tapi penjagaan di bawah tetap diperlukan buat jalur lain.
  sel.addEventListener("change", async () => {
    const id = sel.value;
    if (id === MODEL_ID) return;
    // Hash (layer, waktu, titik) sengaja DIBUANG. Layer & waktu model lama
    // belum tentu ada di model baru, dan restore yang gagal separuh lebih
    // membingungkan daripada mulai bersih.
    location.href = location.pathname + (id === "gfs" ? "" : "?model=" + id);
  });
}

function _fmtTglArsip(isoDate) {
  const d = new Date(isoDate + "T00:00:00Z");
  if (!isFinite(d.getTime())) return isoDate;
  return d.toLocaleDateString("id-ID", {
    weekday: "short", day: "2-digit", month: "short", year: "numeric", timeZone: "UTC",
  });
}

async function setupArsipSelect() {
  const sel = $("arsip-select");
  if (!sel) return;
  sel.innerHTML = "";

  const oLive = document.createElement("option");
  oLive.value = "";
  oLive.textContent = "Prakiraan Terbaru";
  sel.appendChild(oLive);

  // Cek ketersediaan Arsip Historis 30 Hari
  try {
    const rh = await fetch("data/output/gfs_hist/catalog.json", { method: "HEAD", cache: "no-store" });
    if (rh.ok) {
      const grpH = document.createElement("optgroup");
      grpH.label = "Historis Bergulir";
      const oHist = document.createElement("option");
      oHist.value = "hist";
      oHist.textContent = "Arsip Historis (30 Hari)";
      grpH.appendChild(oHist);
      sel.appendChild(grpH);
    }
  } catch (e) {}

  // Cek daftar snapshot prakiraan harian (hari ini + 3 hari lewat)
  try {
    const ra = await fetch("data/output/gfs_arsip/index.json", { cache: "no-store" });
    if (ra.ok) {
      const idx = await ra.json();
      const dates = Array.isArray(idx.dates) ? idx.dates.slice() : [];
      if (ARSIP_ID && ARSIP_ID !== "hist" && !dates.includes(ARSIP_ID)) {
        dates.unshift(ARSIP_ID);
      }
      if (dates.length) {
        const grpA = document.createElement("optgroup");
        grpA.label = "Snapshot Prakiraan";
        for (const tgl of dates) {
          const o = document.createElement("option");
          o.value = tgl;
          o.textContent = _fmtTglArsip(tgl);
          grpA.appendChild(o);
        }
        sel.appendChild(grpA);
      }
    }
  } catch (e) {}

  sel.value = ARSIP_ID;
  if (sel.value !== ARSIP_ID) sel.value = "";

  sel.addEventListener("change", () => {
    const val = sel.value;
    if (val === ARSIP_ID) return;
    const p = new URLSearchParams();
    if (MODEL_ID !== "gfs") p.set("model", MODEL_ID);
    if (val) p.set("arsip", val);
    const qs = p.toString();
    location.href = location.pathname + (qs ? "?" + qs : "");
   });

  // Model pajangan ditempel di ekor, mati dan tak bisa dipilih.
  for (const m of MODEL_PAJANGAN) {
    const o = document.createElement("option");
    o.textContent = m.label;
    o.disabled = true;
    sel.appendChild(o);
  }
  sel.value = MODEL_ID;
  /* Dropdown TETAP TAMPIL walau isinya satu baris. Di app aslinya dia
     disembunyikan supaya tidak ada pemilih tanpa pilihan, tapi di template ini
     panel Model memang bagian yang harus terlihat. */
  // Pindah model cuma boleh ke yang hidup. Option pajangan sudah disabled,
  // tapi penjagaan di bawah tetap diperlukan buat jalur lain.
  sel.addEventListener("change", async () => {
    const id = sel.value;
    if (id === MODEL_ID) return;
    // Hash (layer, waktu, titik) sengaja DIBUANG. Layer & waktu model lama
    // belum tentu ada di model baru, dan restore yang gagal separuh lebih
    // membingungkan daripada mulai bersih.
    location.href = location.pathname + (id === "gfs" ? "" : "?model=" + id);
  });
}

// Fitur tambahan dinyalakan MENGIKUTI BERKAS YANG ADA di folder model.
//
// Dulu WRF 9 km dipatok tanpa siklon, ITCZ, dan Skew-T, jadi walau server
// mengirim berkasnya fiturnya tetap tersembunyi. Sejak 10 Sep 2026 tiap berkas
// dicek dulu, dan tombolnya muncul cuma kalau berkasnya menjawab. Server cukup
// mengirim berkas ke folder model, frontend tidak perlu disunting lagi.
//
// Isobar tidak ada di daftar ini sebab dia muncul sendiri di layer Tekanan dan
// loadIsobars() sudah berjaga terhadap 404.
const FITUR_BERKAS = [
  ["cyclone-toggle", "cyclones.json"],
  ["itcz-toggle", "itcz.json"],
  ["mon-toggle", "monsoon.json"],
];
async function berkasAdaDi(base, nama) {
  try {
    const r = await fetchUlang(base + nama, { method: "HEAD", cache: "no-store" });
    return r.ok;
  } catch (e) {
    return false;
  }
}
async function berkasAda(nama) { return berkasAdaDi(DATA_BASE, nama); }
function terapkanFiturModel() {
  /* Tombol Skew-T disetel DULUAN, sebelum cabang PUNYA_EKSTRA di bawah.
     Markupnya lahir hidden, dan model berekstra seperti GFS keluar lebih awal
     dari fungsi ini sehingga tidak pernah sampai ke pemeriksaan berkas di
     bawah. Akibatnya tombolnya tidak pernah muncul di model yang justru
     paling pasti punya Skew-T. Sempat terjadi. */
  var tbSkt = $("skewt-toggle");
  if (tbSkt) tbSkt.hidden = !SKEWT_ADA;
  /* MJO disetel di sini juga, sebelum cabang PUNYA_EKSTRA, dengan sebab yang
     persis sama seperti Skew-T di atas. Yang disembunyikan PEMBUNGKUSNYA,
     sebab tombol ini duduk di .fit-wrap bersama banernya dan pembungkus kosong
     tetap memakan satu celah flex 18 px. */
  var tbMjo = $("mjo-toggle");
  if (tbMjo) {
    var wMjo = tbMjo.closest(".fit-wrap") || tbMjo;
    wMjo.style.display = "none";
    (async function () {
      if (await berkasAda("mjo.json")) { wMjo.style.display = ""; return; }
      /* FOLDER MODEL GLOBAL juga dihitung, sejak 13 Oktober 2026. RMM itu
         indeks global dan zona MJO di peta cuma pita bujur, dua duanya
         berlaku di atas domain mana pun. Sebelumnya tombol MJO hilang sama
         sekali di WRF padahal panel titiknya sudah menampilkan oktagonnya,
         dan pemilik menanyakannya. Asalnya ditandai pita "Basis GFS" di
         pojok kotak ini, lihat pasangPitaGlobal(). */
      if (MODEL_ID !== MODEL_GLOBAL && await berkasAdaDi(basisGlobal(), "mjo.json")) {
        wMjo.style.display = ""; return;
      }
      /* Tanpa mjo.json, fitur ini cuma masuk akal kalau profil modelnya LEBAR.
         Selubung MJO sendiri lebarnya 30 sampai 40 derajat bujur, jadi di
         domain seukuran Indonesia saja amplopnya pasti menyentuh kedua tepi
         dan angkanya tidak berarti apa apa. */
      try {
        var m = await fetch(DATA_BASE + "profile_meta.json").then(function (r) { return r.ok ? r.json() : null; });
        if (m && m.bounds && (m.bounds[2] - m.bounds[0]) >= MJO_LEBAR_MIN) wMjo.style.display = "";
      } catch (e) { /* tetap tersembunyi */ }
    })();
  }
  /* AUSMI disetel di sini juga, sebelum cabang PUNYA_EKSTRA, dengan sebab
     yang sama seperti MJO dan Skew-T di atas. Bedanya dia TIDAK punya jalur
     cadangan dari profil. MJO masih bisa menghitung amplop lembap sendiri
     kalau indeksnya belum dikirim, AUSMI tidak, sebab tanpa klimatologi
     angkanya tidak bisa disebut di atas atau di bawah normal dan tanpa
     riwayat tidak ada yang bisa digambar. Jadi tombolnya ada kalau
     berkasnya ada, titik. */
  if (PUNYA_EKSTRA) return;
  // Sembunyikan dulu semuanya, baru dimunculkan satu satu yang berkasnya ada.
  // Urutannya begini supaya tombol tidak sempat terlihat lalu hilang lagi.
  /* Yang disembunyikan PEMBUNGKUSNYA, bukan tombolnya. Sejak 4 Oktober 2026
     tiap tombol fitur duduk di dalam .fit-wrap bersama keterangannya, dan
     daftar fitur itu flex bercelah 18 px. Menyembunyikan tombolnya saja
     meninggalkan pembungkus kosong yang tetap memakan satu celah, jadi ada
     lubang di tengah daftar tanpa isi. */
  const bungkus = (id) => $(id)?.closest(".fit-wrap, .city-wrap, .phenom-wrap") || $(id);
  FITUR_BERKAS.forEach(([id]) => {
    const el = bungkus(id);
    if (el) el.style.display = "none";
  });
  FITUR_BERKAS.forEach(([id, berkas]) => {
    berkasAda(berkas).then((ada) => {
      const el = bungkus(id);
      if (ada && el) el.style.display = "";
    });
  });
  berkasAda("profile_meta.json").then((ada) => {
    SKEWT_ADA = ada;
    /* Tombolnya disembunyikan, bukan dimatikan. Tombol mati yang tetap
       terlihat mengundang orang mengkliknya lalu kecewa, sedangkan model
       yang tidak punya profile_meta.json memang tidak akan pernah punya
       Skew-T selama pipeline-nya belum mengirimkannya. */
    var tb = $("skewt-toggle"); if (tb) tb.hidden = !ada;
  });
  document.querySelector(".level-bar")?.style.setProperty("display", "none", "important");
  const lv = $("level-select");
  if (lv) lv.closest(".field")?.style.setProperty("display", "none");
  if (MODEL_ID === "wrf9") document.body.classList.add("model-private");
}

/* KETINGGIAN PAJANGAN. Dipamerkan supaya rencananya kelihatan, tapi MATI dan
   tidak bisa dipilih. Tidak ada datanya, tidak ada pipeline, dan situs ini
   memang belum bisa membacanya kalaupun dikirim.

   Polanya sama persis dengan MODEL_PAJANGAN di Smokewatch, dan alasannya juga
   sama. Orang jadi tahu ini bukan aplikasi yang cuma punya satu ketinggian,
   dan kami tidak perlu menjanjikan apa apa lewat kalimat.

   Urutannya menurut KETINGGIAN, bukan menurut angka tekanan, jadi makin ke
   bawah daftar makin tinggi tempatnya di atmosfer. Angka tekanan justru
   mengecil ke arah sana, dan daftar yang diurutkan menurut angka akan terbaca
   terbalik oleh orang yang terbiasa membaca peta udara atas. */
const LEVEL_PAJANGAN = [
  { label: "900 hPa" },
  { label: "700 hPa" },
  { label: "500 hPa" },
  { label: "200 hPa" },
  /* 70 hPa DATANYA SUDAH ADA di GFS, tapi ikut dipajang sampai seluruh model
     punya ketinggian. Lihat LEVEL_ATAS_HIDUP. */
  { label: "70 hPa" },
];



// Layer dengan data HARIAN (1 frame/hari; slider = tanggal saja, tanpa jam).
//
// Dulu ini daftar mati berisi rain_accum_surface. Itu benar untuk GFS, yang
// mengirim satu frame akumulasi per hari, tapi SALAH untuk WRF meteo. Sejak
// 12 September 2026 WRF mengirim akumulasi 24 jam BERGULIR tiap jam, 67 frame,
// dan slidernya jadi menulis tanggal yang sama berjam jam tanpa jam sama
// sekali. Sekarang harian atau tidak diputuskan dari jarak antar frame di
// katalognya sendiri, jadi model mana pun terbaca benar tanpa menyunting kode.
const HARIAN_CADANGAN = new Set(["rain_accum_surface"]);   // dipakai kalau framenya < 2
const _harianCache = new Map();
function layerHarian(key) {
  if (!key) return false;
  /* PENGAMATAN TIDAK PERNAH DIHITUNG HARIAN, walau jarak bingkainya 24 jam.
     Sejak 19 Oktober 2026 satelit mengirim satu bingkai per hari di jam
     11:00 WIB, dan tanpa penjagaan ini labelnya jatuh ke tanggal saja.
     Itu salah arti. Akumulasi hujan memang nilai sepanjang hari, jadi
     tanggal saja betul, tapi citra satelit itu POTRET SESAAT di jam
     tertentu, dan jamnya justru keterangan yang paling penting. */
  if (catalog && catalog.observasi) return false;
  if (_harianCache.has(key)) return _harianCache.get(key);
  const L = catalog && catalog.layers && catalog.layers[key];
  const fr = L && L.frames;
  let hasil;
  if (!fr || fr.length < 2) {
    hasil = HARIAN_CADANGAN.has(key);
  } else {
    // Rata rata seluruh rentang, bukan selisih dua frame pertama. Jarak frame
    // tidak selalu rata di ujung, dan rata rata tak bisa tertipu satu lubang.
    const jam = (Date.parse(fr[fr.length - 1].valid_time) - Date.parse(fr[0].valid_time))
                / 3600000 / (fr.length - 1);
    hasil = jam >= 20;
  }
  _harianCache.set(key, hasil);
  return hasil;
}

// Ibukota provinsi (nama persis di id_places.json) — TIER 0: ikon kondisi selalu
// tampil bahkan saat zoom-out penuh. Jakarta diwakili Jakarta Pusat saja.
const PROV_CAPITALS = new Set([
  "Kota Banda Aceh", "Kota Medan", "Kota Padang", "Kota Pekanbaru", "Kota Jambi",
  "Kota Palembang", "Kota Pangkal Pinang", "Kota Bengkulu", "Kota Bandar Lampung",
  "Kota Serang", "Kota Administrasi Jakarta Pusat", "Kota Bandung", "Kota Semarang",
  "Kota Yogyakarta", "Kota Surabaya", "Kota Denpasar", "Kota Mataram", "Kota Kupang",
  "Kota Pontianak", "Kota Palangka Raya", "Kota Banjarmasin", "Kota Samarinda",
  "Kabupaten Bulungan", "Kota Manado", "Kota Palu", "Kota Makassar", "Kota Kendari",
  "Kota Gorontalo", "Kabupaten Mamuju", "Kota Ambon", "Kota Ternate",
  "Kota Tidore Kepulauan", "Kota Jayapura", "Kabupaten Manokwari", "Kota Sorong",
]);

// ---- Peta dasar (gelap, ala screenshot) --------------------------------
const map = L.map("map", {
  center: [5, 116],
  zoom: 4,
  minZoom: 3,
  maxZoom: 9,
  zoomSnap: 0,             // izinkan zoom pecahan → bingkai bisa pas mengisi layar
  zoomControl: false,      // pakai tombol zoom neubrutalist sendiri
  attributionControl: false, // kredit ditaruh di kartu .kredit, di atas legenda
  maxBoundsViscosity: 1.0, // dinding keras: tak bisa geser keluar kotak
  preferCanvas: true,      // render vektor (batas) via Canvas: hanya yang masuk frame
  wheelPxPerZoomLevel: 120,// scroll-zoom lebih landai → terasa lebih mulus
  wheelDebounceTime: 30,
});

/* Peta yang disematkan tidak boleh digeser atau di-zoom. Tudung tautan di
   landing sudah menadah klik, tapi ini lapis kedua yang penting: tanpa dia,
   roda tetikus yang kebetulan lewat di atas kartu bisa men-zoom peta alih
   alih menggulung halaman, dan pengunjung terjebak di dalam kartu. */
if (EMBED) {
  ["dragging", "scrollWheelZoom", "doubleClickZoom", "touchZoom", "boxZoom", "keyboard", "tap"]
    .forEach((k) => { if (map[k] && map[k].disable) map[k].disable(); });
}

// Kotak inti yang WAJIB selalu tampak penuh: India–Pasifik Barat, Cina Selatan–
// tengah Australia. Bingkai tampilan diturunkan dari kotak ini, diperlebar
// mengikuti rasio layar. Domain DATA (dari catalog) lebih luas dari kotak ini di
// tiap sisi → tepi data tak pernah terlihat.
// Kotak inti tampilan awal. Default = domain GFS. Model lain boleh membawa
// kotaknya sendiri lewat catalog.region.view_core, jadi WRF membingkai Jawa
// bukan seluruh Asia Tenggara. Diganti di init() setelah katalog terbaca.
let VIEW_CORE = L.latLngBounds([-28, 68], [28, 174]);

// dark_NOLABELS, bukan dark_all. Alas sudah punya lapisan label sendiri di pane
// "labels"; kalau alasnya juga membawa nama, namanya muncul dua kali di tempat yang
// datanya transparan (mis. hujan saat kering).
// Basemap Esri World Dark Gray (GRATIS, tanpa API key). CARTO menghentikan akses
// tanpa-key (tile bertempel watermark "API key required"), jadi pindah ke Esri.
/* ALAS CITRA untuk sumber SATELIT, diminta pemilik.

   Yang ditayangkan sumber ini memang citra satelit, jadi alas kartografi
   abu abu terasa salah tempat di bawahnya. Esri World Imagery dipakai
   sebab dia sekeluarga dengan alas yang sudah ada, tanpa kunci API, dan
   pola ubinnya sama persis.

   Label tidak ikut berubah. Lapisan nama tempat berdiri di pane sendiri
   dan yang dipakai di tema gelap sudah yang bertulisan putih berhalo,
   jadi dia tetap terbaca di atas citra. */
const ATAS_SATELIT_URL =
  "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
const PAKAI_CITRA = !!(MODEL && MODEL.satelit);
/* Kredit alas peta, dipakai kartu kredit di atas legenda. Dulu ini opsi
   `attribution:` di tileLayer di bawah, tapi petanya dibuat dengan
   attributionControl: false jadi tidak pernah ada yang merendernya.
   Kredit DATA-nya ada di MODELS[...].kredit, satu per model. */
const KREDIT_ALAS = PAKAI_CITRA
  ? "Peta dasar \u00a9 Esri, Maxar, Earthstar Geographics"
  : "Peta dasar \u00a9 Esri";
L.tileLayer(PAKAI_CITRA ? ATAS_SATELIT_URL
    : "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}", {
  // Dinaikkan dari 12 jadi 16. Zoom-in maksimum peta sekarang ikut kerapatan
  // grid model dan bisa lewat 12, dan kalau alasnya berhenti duluan yang
  // kelihatan cuma latar hitam polos. Esri World Dark Gray native sampai 16.
  maxZoom: 16, maxNativeZoom: 16,
  updateWhenZooming: false, // tunda muat tile sampai zoom selesai → animasi mulus
  keepBuffer: 4,
  /* Citra aslinya terlalu ramai untuk jadi alas. Hijau daratan dan biru
     lautnya langsung bersaing dengan panah lime dan panah biru di atasnya,
     dan panah lapisan rendah nyaris hilang di atas laut. Diredupkan lewat
     kelas, bukan lewat opacity, sebab opacity akan ikut memudarkan nama
     tempat yang digambar lapisan lain. */
  className: PAKAI_CITRA ? "alas-citra" : "",
}).addTo(map);

/* ---------------------------------------------------------------------
   ZOOM-IN MAKSIMUM IKUT KERAPATAN GRID MODEL

   Dulu batasnya dipatok 9 untuk semua model. Akibatnya model beresolusi halus
   berhenti sedalam model kasar, dan detail yang sudah ada di datanya tak
   pernah bisa dilihat.

   Sekarang batasnya dihitung dari jarak antar sel. Zoom paling dalam adalah
   saat satu sel data selebar satu ubin peta, 256 piksel. Lebih dalam dari itu
   yang bertambah cuma bluran, bukan detail.

   Lebar satu sel dalam piksel = dx * 256 * 2^z / 360, jadi
   z = log2(PX_PER_SEL * 360 / (256 * dx)).
   --------------------------------------------------------------------- */
const PX_PER_SEL = 256;     // satu sel data = selebar satu ubin peta
const ZOOM_MAKS_BAWAH = 9;  // jangan pernah lebih dangkal dari batas lama
const ZOOM_MAKS_ATAS = 13;  // jangan lewat kemampuan alas Esri (native 16)

function zoomMaksGrid(dxDeg) {
  if (!(dxDeg > 0)) return ZOOM_MAKS_BAWAH;
  const z = Math.log2((PX_PER_SEL * 360) / (256 * dxDeg));
  return Math.max(ZOOM_MAKS_BAWAH, Math.min(ZOOM_MAKS_ATAS, Math.round(z * 10) / 10));
}

/* Jarak antar sel dalam derajat, dibaca dari katalog. `image_bounds` itu
   `bounds` yang diperlebar SETENGAH sel di tiap sisi, sebab pratinjau berisi
   blok sel penuh sedangkan bounds cuma pusat sel. Jadi selisih tepinya sama
   dengan setengah jarak antar sel. Katalog yang tak mengirim image_bounds
   mengembalikan null, dan pemanggil memakai angka cadangan di MODELS. */
function jarakSelDerajat(region) {
  if (!region || !region.image_bounds || !region.bounds) return null;
  const d = Math.abs(region.bounds[0] - region.image_bounds[0]) * 2;
  return d > 0 ? d : null;
}

// Pane heatmap kecepatan angin: di atas peta dasar (z200), di bawah partikel
// (overlayPane z400) & label (z650). Ini "kontur warna" ala BMKG Signature.

/* __MH_OVERLAY_DAS_HOOK_MAP__ */
window.__MH_MAP = map;
window.__MH_GET_TIME = function () { try { return (typeof frames !== 'undefined' && frames && frames[current] && frames[current].valid_time) || null; } catch (_) { return null; } };
/* __MH_OVERLAY_DAS_HOOK_MAP_END__ */
const speedPane = map.createPane("speed");
speedPane.style.zIndex = 350;
speedPane.style.pointerEvents = "none";

/* ALAS SATELIT. Satu tingkat DI BAWAH pane speed, jadi dia benar benar
   jadi latar dan panah anginnya duduk di atasnya.

   Ini pasangan untuk pola yang sudah dipakai layer angin GFS, tempat
   heatmap kecepatan jadi alas dan partikel velocity.js menari di atasnya.
   Di satelit, alasnya suhu puncak awan dan "partikelnya" panah AMV yang
   sudah digambar server. Tanpa alas, layer AMV cuma panah
   melayang di atas peta hitam, dan panah tanpa awan itu kehilangan
   separuh ceritanya, sebab angin ini memang DIUKUR dari gerak awan. */
const satAtasPane = map.createPane("satatas");
// 360, tepat DI ATAS pane kecepatan yang 350. Dulu 340, di bawahnya,
// sebab dulu yang ditumpangkan citra awan di bawah panah. Sejak panah
// AMV dilebur jadi bagian Brightness Temperature, yang ditumpangkan
// justru panahnya, jadi dia harus di atas.
satAtasPane.style.zIndex = 360;
satAtasPane.style.pointerEvents = "none";

// Pane batas administrasi (garis negara & provinsi): di atas partikel
// (overlayPane z400), di bawah label (z650).
const adminPane = map.createPane("admin");
adminPane.style.zIndex = 450;
adminPane.style.pointerEvents = "none";

// Label negara/laut di atas partikel supaya tetap terbaca
const labelPane = map.createPane("labels");
labelPane.style.zIndex = 650;
labelPane.style.pointerEvents = "none";
// Pane ikon kondisi cuaca per kota — di atas label, TETAP bisa diklik.
const cityPane = map.createPane("cityicons");
cityPane.style.zIndex = 660;
// Siklon: jalur (garis, non-interaktif) di bawah, ikon pusat (klik) di atas.
// Pos hujan WRF: penanda TETAP, selalu tampil selama model WRF dipilih.
// z 670, di ATAS label kota/kabupaten beserta nilainya (pane cityicons z660)
// dan di atas label negara/laut (pane labels z650). Pos ini titik acuan
// akurasi, jadi tak boleh ketutup nama kota.
const posPane = map.createPane("poshujan");
posPane.style.zIndex = 670;
// Tooltip pos hujan punya pane SENDIRI di z690. Kalau memakai tooltipPane
// bawaan Leaflet (z650) ia kalah dari label kota/kabupaten (z660) dan
// tertutup separuh. Harus di atas label kota DAN di atas ikon posnya sendiri.
const posTipPane = map.createPane("poshujan-tip");
posTipPane.style.zIndex = 690;
posTipPane.style.pointerEvents = "none";
const cyclonePathPane = map.createPane("cyclonepath");
cyclonePathPane.style.zIndex = 655;
cyclonePathPane.style.pointerEvents = "none";
const cyclonePane = map.createPane("cyclones");
cyclonePane.style.zIndex = 664;
// ITCZ: pita zona + garis sumbu, konteks latar (non-interaktif, klik tembus ke peta).
const itczPane = map.createPane("itcz");
itczPane.style.zIndex = 459;
itczPane.style.pointerEvents = "none";

/* Stasiun radiosonde. zIndex 665 di atas pane siklon (664) sebab ini titik
   tetap yang harus selalu bisa diklik, sedangkan siklon berpindah pindah.
   pointerEvents DIBIARKAN auto, beda dengan pane fitur lain, sebab seluruh
   gunanya memang untuk diklik. */
const sondePane = map.createPane("sonde");
sondePane.style.zIndex = 665;

/* MJO: pita bujur, latar paling bawah di antara lapisan fitur. zIndex 448
   SENGAJA di bawah pane admin (450) supaya garis batas provinsi tetap tajam
   di atasnya. Pita ini menutupi seperempat layar, jadi dia harus berperilaku
   sebagai latar, bukan sebagai isi. */
const mjoPane = map.createPane("mjo");
mjoPane.style.zIndex = 448;
mjoPane.style.pointerEvents = "none";

/* TULISAN zona MJO punya PANE SENDIRI di atas label peta. Pane mjo yang 448
   ada di bawah pane label yang 650, jadi nama negara dan laut menimpa nomor
   fase sampai hilang. Sempat terjadi.
   Yang naik CUMA tulisannya. Bidang zona tetap di pane bawah, sebab dia
   memang latar dan tidak boleh menutupi nama tempat. */
const mjoKepalaPane = map.createPane("mjokepala");
mjoKepalaPane.style.zIndex = 656;
mjoKepalaPane.style.pointerEvents = "none";
// Isobar: garis kontur tekanan + penanda H/L (otomatis di layer Tekanan).
const isobarPane = map.createPane("isobar");
isobarPane.style.zIndex = 461;
isobarPane.style.pointerEvents = "none";
// Label 19 Kabupaten/Kota Provinsi Sumatera Barat
const KAB_KOTA_SUMBAR = [
  ["Kota Padang", -0.9471, 100.4172],
  ["Kota Bukittinggi", -0.3056, 100.3692],
  ["Kota Payakumbuh", -0.2202, 100.6308],
  ["Kota Pariaman", -0.6268, 100.1200],
  ["Kota Padang Panjang", -0.4663, 100.4000],
  ["Kota Solok", -0.7893, 100.6540],
  ["Kota Sawahlunto", -0.6775, 100.7785],
  ["Kab. Agam", -0.2500, 100.1000],
  ["Kab. Pasaman", 0.2500, 100.1200],
  ["Kab. Pasaman Barat", 0.1500, 99.6500],
  ["Kab. Lima Puluh Kota", -0.0500, 100.5500],
  ["Kab. Tanah Datar", -0.4500, 100.5800],
  ["Kab. Padang Pariaman", -0.5500, 100.2200],
  ["Kab. Solok", -0.9500, 100.7800],
  ["Kab. Solok Selatan", -1.4500, 101.2500],
  ["Kab. Sijunjung", -0.7200, 100.9800],
  ["Kab. Dharmasraya", -1.0500, 101.5500],
  ["Kab. Pesisir Selatan", -1.5500, 100.6500],
  ["Kab. Kep. Mentawai", -2.0500, 99.6500],
];

KAB_KOTA_SUMBAR.forEach(([nama, lat, lon]) => {
  L.marker([lat, lon], {
    pane: "labels",
    interactive: false,
    icon: L.divIcon({
      className: "lbl-kab-sumbar",
      html: `<span style="color:#ffffff;font:600 10px/1.1 'Geologica',sans-serif;text-shadow:0 1px 3px #000,0 0 6px #000;white-space:nowrap;letter-spacing:0.3px;">${nama}</span>`,
      iconSize: [0, 0],
    }),
  }).addTo(map);
});


// Dua set label: GELAP (teks terang, utk tema gelap/angin) & TERANG (teks gelap,
// utk tema terang/hujan). Ditukar oleh applyTheme() sesuai layer aktif.
const _lblOpts = { pane: "labels", maxNativeZoom: 16, updateWhenZooming: false, keepBuffer: 4 };
const darkLabels = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}", _lblOpts).addTo(map);
const lightLabels = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}", _lblOpts);

// ---- State -------------------------------------------------------------
let frames = [];
let current = 0;
let velocityLayer = null;
/* Penanda urutan permintaan medan angin. Sejak partikel angin TIDAK LAGI
   ditunggu sebelum peta tampil, dua permintaan bisa berjalan bersamaan waktu
   slider digeser cepat. Tanpa penanda ini, yang datang belakangan belum tentu
   yang paling baru, dan partikel frame lama bisa menimpa frame yang sedang
   tampil. Tiap permintaan mengambil nomor, dan hasilnya dibuang kalau nomornya
   sudah bukan yang terakhir. */
let velSeq = 0;
let speedLayer = null;      // heatmap (imageOverlay preview PNG) — dipakai kedua layer
/* Layer yang dipakai sebagai ALAS waktu layer di kirinya sedang aktif.
   Cuma berlaku untuk sumber satelit. Lihat komentar pane "satatas". */
const ATAS_SATELIT = {};   // kosong, template ini tidak punya lapisan satelit
let satAtasLayer = null;
// Jarak antar langkah waktu, dalam JAM. GFS 3 jam, WRF 9 km 1 jam.
// Dipakai untuk mengubah laju hujan (mm/jam) jadi akumulasi. Dulu dipatok 3
// dan itu benar selama cuma ada GFS; begitu WRF masuk, patokan itu melebihkan
// akumulasi tepat 3 kali. Dihitung ulang dari deret waktu yang sebenarnya.
let STEP_JAM = 3;
function hitungStepJam(times) {
  if (!times || times.length < 2) return;
  const a = new Date(times[0]).getTime(), b = new Date(times[1]).getTime();
  const j = Math.round((b - a) / 3600000);
  if (j > 0 && j <= 24) STEP_JAM = j;
}

let dataBounds = null;      // L.latLngBounds domain data (pusat sel; utk klik & geolokasi)
let imageBounds = null;     // L.latLngBounds TEPI sel, tempat heatmap ditempel
let frameBounds = null;     // L.latLngBounds untuk BINGKAI, minZoom, dan kunci pan
/* Pegangan ke frameRegion() yang lahir di dalam init(). Dipakai tombol layar
   penuh supaya bisa membingkai ulang tanpa menunggu event resize. */
let bingkaiUlang = null;
/* true = model berdomain terbatas yang membawa frame_bounds sendiri, yaitu WRF.
   Untuk model begini bingkainya memuat SELURUH domain. Lihat frameRegion(). */
let ikutDomain = false;
let playing = false;
let playTimer = null;
/* Nilai awal sebelum katalog dibaca. Parameter yang betul betul menyala waktu
   halaman terbuka ditentukan layerAwal(), dan itu HUJAN. */
let activeLayer = "rain_surface";

/* Layer yang menyala waktu app dibuka. Untuk sumber SATELIT itu True Color
   RGB, diminta pemilik 19 Okt, sebab citra warna asli yang paling langsung
   dimengerti orang begitu peta terbuka, tanpa perlu membaca legenda dulu.

   Kalau unduhan kanal tampaknya gagal, layernya memang TIDAK ADA di katalog,
   sebab pipeline cuma menuliskannya kalau ada bingkai yang jadi. Jadi di sini
   wajib ada jalan mundur, kalau tidak app-nya membuka layer yang tidak ada.
   Tautan berisi ?l=... tetap menang, itu diurus restoreFromHash. */
function layerAwal(cat, avail) {
  /* SATELIT membuka Brightness Temperature, dan panah AMV ikut tergambar di
     atasnya sendiri. Sempat True Color, lalu diganti pemilik 19 Okt sebab
     pasangan citra awan plus panah itu yang paling banyak bercerita sekali
     lihat. True Color tetap ada di rel parameter.

     MODEL membuka HUJAN, bukan angin. Juga diminta pemilik hari yang sama.
     Hujan yang paling dicari orang begitu peta terbuka, dan kartu Showcase
     di landing ikut memakai tampilan ini. */
  if (cat.layers["potensi_banjir"]) return "potensi_banjir";
  if (cat.layers["rain_surface"]) return "rain_surface";
  return cat.layers["wind_surface"] ? "wind_surface" : avail[0];
}
let activeBase = "wind_surface";   // tombol layer aktif (kunci PERMUKAAN); di strato dipetakan ke varian _strato
let mapLevel = "surface";          // "surface" | "strato" (70 hPa) — dari dropdown LEVEL
let catalog = null;
let windVelByTime = {};     // PERMUKAAN: valid_time -> velocity_json (partikel angin)
let windVelStrato = {};     // STRATO 70 hPa: valid_time -> velocity_json
let worldLayer = null, provLayer = null;   // layer batas (warna diatur per-tema)
const dataCache = new Map();
// Tombol "Kondisi" HANYA mengatur ikon cuaca (cerah/berawan/hujan). Nama kota +
// nilai parameter aktif berdiri sendiri, selalu tampil, tak ikut tombol itu.
let cityIconsOn = false;    // toggle IKON kondisi cuaca per kota
let cityGroup = null;       // L.layerGroup penampung marker kota (label + ikon opsional)
let cyclonesOn = false;     // toggle deteksi siklon + jalur
let cyclones = null, cyclonesLoading = null;
let cycloneGroup = null;
let itczOn = false;         // toggle zona ITCZ (pita + garis pertemuan angin)
let itcz = null, itczLoading = null;
let itczGroup = null;
let isobars = null, isobarsLoading = null;   // garis isobar (auto di layer Tekanan)
let isobarGroup = null;
let monsoonOn = false;      // toggle: monsun DOMINAN (warna + banner ikut data) + arus beranimasi
let monsoon = null, monsoonLoading = null;
let monsoonVel = null, monsoonVelData = null, monsoonVelLoading = null;
let borneoVel = null, borneoVelData = null, borneoVelLoading = null, borneoMarker = null;

// Ubin label CARTO DIMATIKAN. Alasannya: ubin itu menulis nama kota juga, sedangkan
// label kita sendiri sudah menulis nama + angka parameter. Dua duanya hidup = tiap
// kota punya dua nama (mis. "Majalengka" muncul dua kali, salah satunya tanpa angka).
// Satu tempat cukup satu label, dan label yang menang adalah yang membawa angka.
//
// Naikkan angka ini untuk menghidupkan lagi label CARTO di bawah zoom tersebut
// (mis. 5.5 = hidup saat peta masih jauh, mati begitu label kota kita muncul).
const LABEL_TILE_MAX_Z = 0;

// ---- Nama negara & laut, digambar sendiri ----
// Ubin label CARTO dimatikan karena bikin nama kota kembar. Konteks geografis tetap
// perlu, jadi kita gambar sendiri dari daftar pendek ini. Karena daftarnya kita yang
// pegang, tak mungkin bentrok dengan label kota. Hanya yang masuk domain data
// (bujur 62-180 timur, lintang 33 selatan sampai 33 utara).
const GEO_LABELS = [
  { t: "India", lat: 22.0, lon: 79.0, k: "neg" },
  { t: "Sri Lanka", lat: 7.8, lon: 80.8, k: "neg" },
  { t: "Bangladesh", lat: 24.0, lon: 90.0, k: "neg" },
  { t: "Myanmar", lat: 21.0, lon: 96.2, k: "neg" },
  { t: "Thailand", lat: 15.5, lon: 101.0, k: "neg" },
  { t: "Laos", lat: 18.6, lon: 103.6, k: "neg" },
  { t: "Kamboja", lat: 12.4, lon: 104.9, k: "neg" },
  { t: "Vietnam", lat: 16.2, lon: 107.4, k: "neg" },
  { t: "Tiongkok", lat: 27.0, lon: 107.0, k: "neg" },
  { t: "Taiwan", lat: 23.7, lon: 121.0, k: "neg" },
  { t: "Filipina", lat: 12.5, lon: 122.5, k: "neg" },
  { t: "Malaysia", lat: 4.0, lon: 102.3, k: "neg" },
  { t: "Brunei", lat: 4.5, lon: 114.7, k: "neg" },
  { t: "Indonesia", lat: -4.2, lon: 109.8, k: "neg" },
  { t: "Timor Leste", lat: -8.8, lon: 125.9, k: "neg" },
  { t: "Papua Nugini", lat: -6.2, lon: 144.0, k: "neg" },
  { t: "Australia", lat: -24.0, lon: 133.0, k: "neg" },
  { t: "Samudra Hindia", lat: -15.0, lon: 85.0, k: "laut" },
  { t: "Laut Arab", lat: 15.0, lon: 65.0, k: "laut" },
  { t: "Teluk Benggala", lat: 15.0, lon: 88.0, k: "laut" },
  { t: "Laut Andaman", lat: 11.0, lon: 95.5, k: "laut" },
  { t: "Laut Cina Selatan", lat: 13.5, lon: 114.0, k: "laut" },
  { t: "Laut Jawa", lat: -5.4, lon: 114.6, k: "laut" },
  { t: "Laut Sulawesi", lat: 3.5, lon: 122.0, k: "laut" },
  { t: "Laut Banda", lat: -5.6, lon: 128.0, k: "laut" },
  { t: "Laut Timor", lat: -11.5, lon: 127.0, k: "laut" },
  { t: "Laut Arafura", lat: -9.5, lon: 136.0, k: "laut" },
  { t: "Laut Filipina", lat: 16.0, lon: 130.0, k: "laut" },
  { t: "Samudra Pasifik", lat: 5.0, lon: 158.0, k: "laut" },
];
// Di atas zoom ini pengguna sudah tahu sedang melihat mana, dan label kota yang
// membawa angka jadi yang lebih berguna.
const GEO_LABEL_MAX_Z = 6;
let geoGroup = null;
let cityPlacedPts = [];   // titik label kota terakhir, dipakai geo label biar tak tabrakan

function refreshGeoLabels() {
  if (!geoGroup) return;
  geoGroup.clearLayers();
  if (map.getZoom() >= GEO_LABEL_MAX_Z) return;
  const b = map.getBounds();
  // Nama negara/laut cuma konteks, jadi mengalah pada label kota yang membawa angka.
  // Titik label kota dipakai sebagai penghalang, lalu antar-geo saling menghindar juga.
  const halang = cityPlacedPts.slice(), GX = 66, GY = 22;
  for (const g of GEO_LABELS) {
    if (!b.contains([g.lat, g.lon])) continue;
    const pt = map.latLngToContainerPoint([g.lat, g.lon]);
    let ok = true;
    for (let i = 0; i < halang.length; i++)
      if (Math.abs(pt.x - halang[i].x) < GX && Math.abs(pt.y - halang[i].y) < GY) { ok = false; break; }
    if (!ok) continue;
    halang.push(pt);
    geoGroup.addLayer(L.marker([g.lat, g.lon], {
      pane: "labels", interactive: false, keyboard: false,
      icon: L.divIcon({ className: "geo-lbl geo-" + g.k, iconSize: [0, 0],
                        html: `<span>${g.t}</span>` }),
    }));
  }
}

// Pilih set label CARTO sesuai tema, atau matikan bila zoom sudah melewati ambang.
function applyLabelTiles() {
  const light = LAYER_THEME[activeLayer] === "light";
  const pakai = map.getZoom() < LABEL_TILE_MAX_Z ? (light ? lightLabels : darkLabels) : null;
  for (const l of [darkLabels, lightLabels])
    if (l !== pakai && map.hasLayer(l)) map.removeLayer(l);
  if (pakai && !map.hasLayer(pakai)) pakai.addTo(map);
}

// Tema per-layer: angin = gelap (latar peta gelap), hujan = terang (latar putih).
function applyTheme() {
  const light = LAYER_THEME[activeLayer] === "light";
  applyLabelTiles();
  map.getPane("labels").classList.toggle("lbl-light", light);   // teks gelap di peta terang
  // Batas: override per-layer bila ada, jika tidak ikut tema (gelap/putih).
  const color = BORDER_COLOR[activeLayer] || (light ? "#1c1b1b" : "#ffffff");
  const opacity = light ? 0.7 : 0.85;
  // Di layer Tekanan, batas dibuat lebih redup agar isobar jadi garis dominan.
  const bOpacity = opacity;
  if (worldLayer) worldLayer.setStyle({ color, opacity: bOpacity });
  if (provLayer) provLayer.setStyle({ color, opacity: bOpacity });
}
// Skala warna partikel angin (0–20 m/s, step 2 m/s), selaras dengan PALET_ANGIN di render.py.
const WIND_COLOR_SCALE = [
  "#2b83ba", // 0 m/s  - biru tua
  "#4da6ff", // 2 m/s  - biru terang
  "#4ecdc4", // 4 m/s  - toska/cyan
  "#66bd63", // 6 m/s  - hijau
  "#a6d96a", // 8 m/s  - hijau muda
  "#d9ef8b", // 10 m/s - hijau kekuningan
  "#fee08b", // 12 m/s - kuning
  "#fdae61", // 14 m/s - oranye
  "#f46d43", // 16 m/s - oranye merah
  "#d73027", // 18 m/s - merah
  "#a50026", // 20+ m/s - merah gelap
];
// Warna partikel angin sesuai tema: gelap di latar terang, putih di latar gelap.
function particleColor() {
  return LAYER_THEME[activeLayer] === "light" ? "#2b3550" : "#ffffff";
}

const $ = (id) => document.getElementById(id);

function toWIB(iso) {
  // GFS memberi waktu UTC; WIB = UTC+7.
  return new Date(new Date(iso).getTime() + 7 * 3600 * 1000);
}

function fmtValid(iso) {
  // "2026-07-31T00:00:00Z" -> "Jum, 31 Jul 07:00 WIB"
  const opt = { weekday: "short", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC" };
  return toWIB(iso).toLocaleString("id-ID", opt).replace(/\./g, ":") + " WIB";
}

function fmtDay(iso) {
  // Untuk layer harian: tampilkan TANGGAL saja (hari akumulasi, UTC).
  return new Date(iso).toLocaleDateString("id-ID",
    { weekday: "short", day: "2-digit", month: "short", timeZone: "UTC" });
}

// Frame terdekat ke waktu "sekarang" (untuk posisi awal slider, karena window
// bisa memuat masa lalu -24 jam).
// "Sekarang" versi aplikasi. Untuk model ramalan ini jam dinding sungguhan.
// Untuk model ARSIP, yang datanya bertahun tahun lalu, jam dinding tak ada
// gunanya, semua frame jadi masa lalu dan slider melompat ke ujung. Jadi
// dipakai run_time katalog,
// yaitu batas antara 1 hari lampau dan 3 hari ke depan di jendela itu.
function nowMs() {
  if (catalog?.arsip && catalog.run_time) {
    const t = new Date(catalog.run_time).getTime();
    if (isFinite(t)) return t;
  }
  return Date.now();
}

function nearestNowIndex() {
  const now = nowMs();
  let best = 0, bestDiff = Infinity;
  frames.forEach((f, i) => {
    const d = Math.abs(new Date(f.valid_time).getTime() - now);
    if (d < bestDiff) { bestDiff = d; best = i; }
  });
  return best;
}

// Label tanggal/jam (WIB) di bawah slider: tanggal ditandai tebal saat harinya
// berganti, sisanya jam saja.
function buildTicks() {
  const wrap = $("tl-ticks");
  if (!wrap || !frames.length) return;
  const n = frames.length;
  let prevDay = null;
  /* Kalau SELURUH bingkai jatuh di hari yang sama, sumbu waktunya jadi
     polos tanpa satu pun angka, sebab label cuma dipasang di pergantian
     hari. Itu yang terjadi pada sumber pengamatan seperti satelit, yang
     riwayatnya cuma beberapa jam. Pembaca melihat penggeser tanpa
     keterangan apa apa di belakangnya.

     Jadi kalau harinya tidak pernah berganti, yang dilabeli JAM, dipilih
     berjarak supaya tidak berdesakan. */
  const hariAwal = toWIB(frames[0].valid_time).getUTCDate();
  const sehariSaja = frames.every((f) => toWIB(f.valid_time).getUTCDate() === hariAwal);
  const langkahJam = Math.max(1, Math.round(n / 5));
  wrap.innerHTML = frames.map((f, i) => {
    const wib = toWIB(f.valid_time);
    const day = wib.getUTCDate();
    // Frame 0 hanya dilabeli kalau memang hari tersendiri (layer HARIAN). Di layer
    // per-jam frame 0 itu hari yang belum genap; dulu labelnya dipaksa muncul lalu
    // menyerempet label tengah malam pertama, jadi terlihat bertumpuk di awal.
    // Sekarang tanggal cuma muncul di pergantian hari yang sebenarnya.
    const isDay = i === 0
      ? (n <= 1 || day !== toWIB(frames[1].valid_time).getUTCDate())
      : day !== prevDay;
    prevDay = day;
    const pos = n === 1 ? 0 : (i / (n - 1)) * 100;
    const edge = i === 0 ? " edge-start" : (i === n - 1 ? " edge-end" : "");
    // Mark untuk tiap frame; label TANGGAL saja (di pergantian hari) biar tak berdesakan.
    const lbl = isDay
      ? `<span class="tl-tick-lbl">${wib.toLocaleDateString("id-ID", { day: "numeric", month: "short", timeZone: "UTC" })}</span>`
      : (sehariSaja && (i % langkahJam === 0 || i === n - 1)
        ? `<span class="tl-tick-lbl">${String(wib.getUTCHours()).padStart(2, "0")}:${String(wib.getUTCMinutes()).padStart(2, "0")}</span>`
        : "");
    return `<div class="tl-tick${isDay ? " day" : (lbl ? " jam" : "")}${edge}" style="left:${pos}%">` +
      `<span class="tl-tick-mark"></span>${lbl}</div>`;
  }).join("");
}

// ---- Batas administrasi -------------------------------------------------
// Indonesia: batas PROVINSI (garis tipis). Negara lain: batas NEGARA saja.
const ADMIN_BASE = "data/";
async function loadAdmin() {
  // Struktur styling mengikuti portofolio: batas negara solid & tegas,
  // batas provinsi tipis putus-putus. Warna putih agar kontras di atas heatmap gelap.
  const styleCountry = { color: "#ffffff", weight: 1.0, opacity: 0.85, fill: false, lineJoin: "round", lineCap: "round", interactive: false };
  const styleProv = { color: "#ffffff", weight: 1.0, opacity: 0.85, fill: false, dashArray: "3 2", lineJoin: "round", interactive: false };
  // Canvas renderer khusus pane admin: fitur di luar frame (+padding) tak digambar,
  // muncul lagi saat di-pan/zoom-out. Jauh lebih mulus daripada SVG.
  const renderer = L.canvas({ pane: "admin", padding: 0.5 });
  try {
    const [world, prov] = await Promise.all([
      fetch(ADMIN_BASE + "world_countries.geojson").then((r) => (r.ok ? r.json() : null)),
      fetch(ADMIN_BASE + "idn_provinces.geojson").then((r) => (r.ok ? r.json() : null)),
    ]);
    if (world) {
      worldLayer = L.geoJSON(world, {
        pane: "admin",
        renderer,
        style: styleCountry,
        // Indonesia digambar oleh layer provinsi → hindari garis pantai ganda kasar.
        filter: (f) => !f.properties || f.properties.name !== "Indonesia",
      }).addTo(map);
    }
    if (prov) provLayer = L.geoJSON(prov, { pane: "admin", renderer, style: styleProv }).addTo(map);
    /* GeoJSON MENTAHNYA disimpan, bukan cuma layernya. Satu layer Leaflet
       tidak bisa dipasang di dua peta, dan peta sisipan di panel titik perlu
       batas yang sama. Menyimpan datanya jauh lebih murah daripada
       mengunduhnya dua kali. */
    adminGeo = { world, prov };
    applyTheme(); // warna batas sesuai layer aktif saat ini
  } catch (e) {
    console.warn("Batas administrasi gagal dimuat:", e);
  }
}

async function loadVelocity(vj) {
  if (dataCache.has(vj)) return dataCache.get(vj);
  const res = await fetch(DATA_BASE + vj);
  if (!res.ok) throw new Error("Gagal memuat " + vj);
  const data = await res.json();
  dataCache.set(vj, data);
  return data;
}

// PARAMETER AKTIF, tetap kelihatan walau kartu Parameter tertutup. 10 Sep 2026.
//
// Dulu yang tersisa waktu kartu tertutup cuma SATUAN di kepala legenda, dan
// Kelembapan dan Tutupan Awan dua duanya cuma "%". Sekarang kepala legenda
// menyebut nama layernya di depan satuan, dan ikon di spine Parameter ikut
// berganti jadi ikon layer yang aktif.
//
// Nama dan ikon diambil dari TOMBOL layer itu sendiri, supaya cuma ada satu
// sumber. innerHTML dipakai supaya subskrip seperti PM<sub>2.5</sub> ikut.
// Blok ini IDENTIK di atmosight dan smokewatch, jangan dibiarkan bercabang.
function tombolLayer(layerKey) {
  return document.querySelector(`.layer-btn[data-layer="${layerKey}"]`)
      || (typeof BASE_OF !== "undefined" && BASE_OF[layerKey]
          ? document.querySelector(`.layer-btn[data-layer="${BASE_OF[layerKey]}"]`)
          : null);
}
function isiKepalaLegenda(head, layerKey, satuan) {
  /* SATUANNYA SAJA. Nama parameter pindah ke badge di kiri atas 19 Oktober
     2026, jadi menuliskannya lagi di sini cuma mengulang.

     Kecualinya layer yang satuannya memang namanya sendiri, ISPU dan AQI,
     dan layer tanpa satuan. Untuk itu namanya yang dipakai, kalau tidak
     kepala legendanya kosong melompong di atas bilah warna. */
  const t = tombolLayer(layerKey)?.querySelector(".lb-txt");
  const nama = t ? t.textContent.trim() : "";
  let sat = String(satuan || "");
  const N = nama.toUpperCase(), S = sat.toUpperCase();
  // "CAPE, J/kg" -> "J/kg". Namanya dibuang, satuannya disisakan.
  if (nama && S.startsWith(N + ",")) sat = sat.slice(nama.length + 1).trim();
  if (sat && S !== N) { head.innerHTML = `<span class="lh-sat">${escHtml(sat)}</span>`; return; }
  head.innerHTML = t ? `<span class="lh-nama">${t.innerHTML.trim()}</span>` : escHtml(sat);
}
// Tombol ISPU dan AQI tidak punya ikon, jadi untuk dua layer itu spine tetap
// memakai ikon pengatur umum.
function tandaiSpineParameter(layerKey) {
  const ic = document.querySelector("#spine-param .sisi-ico");
  if (!ic) return;
  const bi = tombolLayer(layerKey)?.querySelector(".material-symbols-outlined");
  ic.textContent = bi ? bi.textContent.trim() : "tune";
}

/* Legenda untuk layer yang sedang jadi ALAS. Ikut aturan yang sama dengan
   legenda utama, cuma kotaknya lebih kecil, sebab dia keterangan pendamping
   bukan keterangan pokok. */
function renderLegendaAlas() {
  const baris = $("legend-alas");
  if (!baris) return;

  // Tampilkan legenda kecepatan angin saat membuka parameter selain Angin
  const tampilAngin =
    activeLayer !== "wind_surface" &&
    !!(catalog && catalog.layers && catalog.layers["wind_surface"]);

  const dasar = tampilAngin
    ? "wind_surface"
    : ((MODEL && MODEL.satelit) ? ATAS_SATELIT[activeLayer] : null);
  const def = dasar && LEGENDS[dasar];
  if (!def) { baris.hidden = true; return; }

  baris.hidden = false;
  const head = $("legend-alas-head"), cells = $("legend-alas-cells");
  if (head) {
    if (tampilAngin) {
      head.innerHTML = `<span class="lh-sat">Angin (m/s)</span>`;
    } else {
      isiKepalaLegenda(head, dasar, def.head);
    }
  }
  if (cells) {
    cells.classList.toggle("legend-words", !!def.words);
    cells.innerHTML = def.cells.map(([label, bg, dark]) =>
      (bg === "transparent"
        ? `<div class="legend-cell kotak-catur${dark ? " dark" : ""}">${label}</div>`
        : `<div class="legend-cell${dark ? " dark" : ""}" style="background:${bg}">${label}</div>`)
    ).join("");
  }
}

function renderLegend(layerKey) {
  renderLegendaAlas();
  const def = LEGENDS[layerKey];
  const head = $("legend-head"), cells = $("legend-cells");
  /* Layer yang TIDAK punya skala, untuk sekarang cuma citra warna asli,
     panel legendanya disembunyikan. Tanpa ini yang tertinggal di layar
     legenda layer sebelumnya, dan tangga warna yang tidak berhubungan
     dengan apa pun di peta itu lebih menyesatkan daripada tidak ada. */
  const panel = document.querySelector(".legend-col > .legend-panel");
  if (panel) panel.style.display = def ? "" : "none";
  if (!def || !head || !cells) return;
  isiKepalaLegenda(head, layerKey, def.head);
  tandaiSpineParameter(layerKey);
  cells.classList.toggle("legend-words", !!def.words); // sel melebar utk label kata
  cells.innerHTML = def.cells.map(([label, bg, dark]) =>
    (bg === "transparent"
      ? `<div class="legend-cell kotak-catur${dark ? " dark" : ""}">${label}</div>`
      : `<div class="legend-cell${dark ? " dark" : ""}" style="background:${bg}">${label}</div>`)
  ).join("");
}
function setActiveLayer(layerKey) {
  if (!catalog || !catalog.layers[layerKey] || layerKey === activeLayer) return;
  activeLayer = layerKey;
  activeBase = BASE_OF[layerKey] || layerKey;   // tombol yang menyala = kunci permukaan
  frames = catalog.layers[layerKey].frames;
  document.querySelectorAll(".layer-btn[data-layer]").forEach((b) =>
    b.classList.toggle("active", b.dataset.layer === activeBase));
  renderLegend(layerKey);
  updateParChip();
  applyTheme();
  if (velocityLayer) { map.removeLayer(velocityLayer); velocityLayer = null; } // recreate warna partikel
  // Recreate imageOverlay heatmap tiap ganti layer: elemen <img> yang sama TAK
  // di-reuse antar-layer. Mencegah "ghost" palet layer sebelumnya menembus area
  // transparan layer hujan (bug sisa palet putih->biru saat pindah lalu balik).
  if (speedLayer) { map.removeLayer(speedLayer); speedLayer = null; }
  // Alas satelit ikut dibuang. Kalau dibiarkan, pindah dari AMV ke
  // Brightness Temperature menyisakan satu citra tembus pandang di bawah citra
  // awan yang baru, dan dua duanya kelihatan.
  if (satAtasLayer) { map.removeLayer(satAtasLayer); satAtasLayer = null; }
  buildTicks();
  const slider = $("time-slider");
  if (slider) slider.max = String(frames.length - 1);
  // Index frame tak sebanding antar-layer (harian ~8 frame vs per-jam ~27). Selalu
  // resolve ulang ke frame terdekat "sekarang" agar tak melompat ke awal data.
  current = nearestNowIndex();
  showFrame(current);
  updateHash();
}

/* Memasang atau memperbarui lapisan partikel angin.
   Dipisah dari showFrame supaya bisa dipanggil belakangan, sesudah datanya
   tiba, tanpa menahan peta tampil. Lihat komentar panjang di showFrame. */
function pasangAngin(data) {
  if (!velocityLayer) {
    const isWindLayer = activeLayer === "wind_surface";
    velocityLayer = L.velocityLayer({
      displayValues: false,
      displayOptions: {
        velocityType: "Angin", position: "bottomleft", emptyString: "Tidak ada data",
        angleConvention: "bearingCW", speedUnit: "m/s", directionString: "Arah", speedString: "Kecepatan",
      },
      data,
      minVelocity: 0, maxVelocity: 20, velocityScale: 0.012,
      particleAge: 90, particleMultiplier: 1 / 260,
      lineWidth: isWindLayer ? 1.1 : 1.5,
      colorScale: isWindLayer ? [particleColor()] : WIND_COLOR_SCALE,
      frameRate: 24,
    });
    velocityLayer.addTo(map);
  } else {
    if (!map.hasLayer(velocityLayer)) velocityLayer.addTo(map);
    velocityLayer.setData(data);
  }
}

/* Memasang alas satelit untuk bingkai yang sedang tampil.

   Dicocokkan lewat valid_time, BUKAN lewat nomor bingkai. Dua layer satelit
   sekarang memang selalu punya deret jam yang sama, tapi kalau suatu hari
   AMV bolong satu slot sedangkan citranya ada, mencocokkan nomor akan
   memasang awan jam lain di bawah panah jam ini, dan tidak ada yang akan
   sadar sebab gambarnya tetap masuk akal. */
/* Satu bingkai di depan ditarik diam diam.

   Satu keping citra satelit 1,9 MB, sedangkan putaran berganti tiap 1,1
   detik. Tanpa ancang ancang, tiap langkah berarti menunggu berkas itu
   mendarat dulu, dan yang dilihat orang peta yang diam walau penggesernya
   sudah berpindah. Yang ditarik CUMA satu di depan, bukan seluruh deret,
   sebab dua belas bingkai itu 23 MB dan tidak sopan menyedot sebanyak itu
   dari orang yang mungkin cuma melihat satu jam.

   Gagalnya diabaikan. Ini ancang ancang, bukan pemuatan datanya sendiri. */
let praMuatUrl = null;
/* BERAPA BINGKAI KE DEPAN yang diambil lebih dulu, ikut kecepatan putar.

   Dulu selalu SATU. Pada jeda 1100 ms itu cukup, satu bingkai 700 KB punya
   satu detik penuh untuk mendarat. Pada deret 288 bingkai jedanya 156 ms,
   dan satu bingkai ke depan berarti menuntut 4,5 MB per detik cuma supaya
   tidak tersendat. Tidak akan tercapai, dan animasinya akan tersentak di
   tiap bingkai yang belum sempat turun.

   Angkanya diturunkan dari jeda, jadi MODEL TIDAK BERUBAH SAMA SEKALI:
   jeda 1100 memberi 1, persis seperti sebelumnya. Dibatasi enam supaya
   tidak membuka belasan permintaan sekaligus dan justru memperlambat yang
   sedang ditunggu. */
function praMuatBerapa() {
  return Math.max(1, Math.min(6, Math.round(1100 / jedaPutar())));
}

function muatDuluBingkaiBerikut() {
  if (!frames.length || !DATA_BASE) return;
  const n = praMuatBerapa();
  const kunci = current + "|" + n + "|" + DATA_BASE + "|" + activeLayer;
  if (kunci === praMuatUrl) return;
  praMuatUrl = kunci;
  const dasar = (MODEL && MODEL.satelit) ? ATAS_SATELIT[activeLayer] : null;
  const def = dasar && catalog && catalog.layers[dasar];
  for (let k = 1; k <= n; k++) {
    const b = frames[(current + k) % frames.length];
    if (!b || !b.preview_image) continue;
    const im = new Image(); im.decoding = "async"; im.src = DATA_BASE + b.preview_image;
    // Alasnya ikut, kalau tidak yang mulus cuma panahnya dan awan di
    // belakangnya tetap tersendat.
    const fa = def && def.frames.find((f) => f.valid_time === b.valid_time);
    if (fa) { const ia = new Image(); ia.decoding = "async"; ia.src = DATA_BASE + fa.preview_image; }
  }
}



async function showFrame(i) {
  current = (i + frames.length) % frames.length;
  const frame = frames[current];

  // Heatmap (kedua layer punya preview_image): angin = kecepatan, hujan = laju hujan.
  const url = DATA_BASE + frame.preview_image;
  if (!speedLayer) {
    speedLayer = L.imageOverlay(url, imageBounds, { pane: "speed", opacity: 0.92, interactive: false });
    speedLayer.addTo(map);
  } else {
    speedLayer.setUrl(url);
  }
  const isVector = catalog.layers[activeLayer]?.kind === "vector";
  speedLayer.setOpacity(isVector ? 0.92 : 1); // scalar opaque; angin semi

  // Partikel angin PUTIH — SELALU ada (angin & hujan), dari medan angin waktu sama.
  // Ikut LEVEL: di stratosfer pakai medan angin 70 hPa agar konsisten dengan heatmap.
  const vsrc = (mapLevel === "strato") ? windVelStrato : windVelByTime;
  const vj = vsrc[frame.valid_time];
  /* TIDAK DITUNGGU. Ini yang dulu membuat layar "Memuat data cuaca" bertahan
     lama sekali di Atmosight.

     Berkas medan angin GFS itu 4,58 MB, jauh lebih besar dari gambar layernya
     yang cuma 77 sampai 315 KB. Karena dulu di-await, dan init pun me-await
     showFrame, seluruh layar tertahan sampai berkas 4,58 MB itu selesai
     diunduh DAN di-parse. Padahal petanya sendiri sudah siap digambar jauh
     sebelum itu.

     Sekarang gambarnya tampil dulu, partikel anginnya menyusul begitu datanya
     tiba. Yang dilihat orang jadi peta dalam hitungan detik, bukan layar
     memuat selama belasan detik. Di sambungan lambat bedanya bukan detik lagi.

     Kegagalannya sengaja ditelan. Partikel angin itu hiasan di atas peta,
     bukan datanya sendiri, jadi gagal memuatnya tidak boleh merusak apa pun.
     Sebelumnya galat di sini melempar keluar dari showFrame dan menggagalkan
     seluruh init. */
  const seq = ++velSeq;
  if (vj) {
    loadVelocity(vj).then((data) => {
      if (seq !== velSeq) return;   // sudah pindah frame, buang yang telat
      pasangAngin(data);
    }).catch(() => { /* partikel gagal, peta tetap jalan */ });
  } else if (velocityLayer && map.hasLayer(velocityLayer)) {
    map.removeLayer(velocityLayer);
  }

  const vt = $("valid-time");
  if (vt) vt.textContent = layerHarian(activeLayer) ? fmtDay(frame.valid_time) : fmtValid(frame.valid_time);
  const ts = $("time-slider"); if (ts) ts.value = String(current);
  /* Isian silinder dan letak label waktu. Dua duanya dari satu angka yang
     sama, persen posisi slider, ditaruh di variabel CSS supaya CSS yang
     mengurus gambarnya dan JS cuma mengabari. Jempol slider lebarnya 13 px,
     jadi letaknya dikoreksi sedikit di CSS lewat calc supaya label betul
     betul duduk di atas titiknya, bukan bergeser di dua ujung. */
  const tm = document.querySelector(".tl-main");
  if (tm) tm.style.setProperty("--tl-isi", (frames.length > 1 ? current / (frames.length - 1) * 100 : 0).toFixed(2) + "%");
  muatDuluBingkaiBerikut();   // ancang ancang, biar putaran tidak tersendat
  updateHash();
/* __MH_OVERLAY_DAS_HOOK_FRAME__ */
if (typeof window.__mhDasOnFrame === 'function') { try { window.__mhDasOnFrame(frame && frame.valid_time, current); } catch (_) {} }
/* __MH_OVERLAY_DAS_HOOK_FRAME_END__ */

}

/* MAIN DAN BERHENTI, satu pintu.

   Dulu ini cuma togglePlay yang membalik `playing` lalu, kalau hidupnya
   jadi true, memasang interval baru. Dua hal yang bisa berantakan di situ.

   Pertama, waktu dimatikan ia memanggil clearInterval tapi tidak pernah
   mengosongkan pemegangnya, jadi tidak ada satu pun tempat yang bisa
   memastikan "sekarang benar benar tidak ada timer yang jalan".

   Kedua, dan ini yang membuatnya rapuh, keadaan main itu disimpan DUA KALI,
   di variabel `playing` dan di adanya timer. Kalau dua duanya sempat tidak
   sepakat, misalnya `playing` true sementara timernya sudah hilang, tekanan
   tombol berikutnya justru MEMATIKAN yang memang sudah mati. Dari luar itu
   terlihat persis seperti tombol main yang tidak berfungsi, dan baru jalan
   di tekanan kedua.

   Sekarang keadaannya disetel, bukan dibalik, dan timer lama SELALU dicabut
   lebih dulu, hidup atau mati. Jadi tidak mungkin ada dua timer berjalan
   bersamaan, dan tidak mungkin ada `playing` true tanpa timer. */
/* PEMUTAR MENUNGGU GAMBARNYA MENDARAT, tidak lagi memakai pewaktu tetap.

   Dilaporkan pemilik 22 Oktober 2026: di Himawari, gambar tertinggal jauh
   di belakang slider waktu diputar, padahal kalau bingkainya diklik satu
   per satu citranya ikut dengan benar. Itu memang bukan salah slidernya.

   Sebabnya setInterval tidak peduli pada apa pun. Dia memajukan bingkai
   tiap sekian milidetik entah gambarnya sudah mendarat atau belum. Di GFS
   itu tidak pernah terasa, bingkainya 25 sampai 33 dengan jeda 1100 ms dan
   gambar selalu siap jauh sebelum giliran berikutnya. Di Himawari jedanya
   158 ms sedangkan satu langkah menarik citra 750 KB plus panah 240 KB,
   yang menuntut sekitar 6 MB per detik. Slidernya terus berjalan, gambarnya
   tertinggal, dan yang terlihat di layar jam yang sama sekali lain.

   Sekarang tiap langkah MENUNGGU lapisan gambarnya selesai dimuat lalu
   menghabiskan sisa jedanya. Di jaringan cepat hasilnya persis sama dengan
   sebelumnya, sebab gambar siap sebelum jeda habis dan sisa waktunya tetap
   ditunggu. Di jaringan lambat animasinya melambat sendiri, dan itu jauh
   lebih baik daripada slider yang berbohong.

   GFS, WRF, dan ECMWF tidak berubah sama sekali: jeda mereka 1100 ms dan
   gambarnya selalu mendarat lebih dulu. */
const PUTAR_SABAR_MS = 4000;

function gambarSiap() {
  const im = Array.prototype.slice.call(document.querySelectorAll(".leaflet-image-layer"));
  const belum = im.filter((x) => !x.complete || x.naturalWidth === 0);
  if (!belum.length) return Promise.resolve();
  /* Batas sabar WAJIB ada. Gambar yang 404 atau putus di tengah tidak
     pernah memicu load, dan tanpa batas ini pemutarnya berhenti selamanya
     di satu bingkai tanpa ada yang tahu kenapa. */
  return new Promise((selesai) => {
    let sisa = belum.length, sudah = false;
    const habis = () => { if (!sudah) { sudah = true; selesai(); } };
    const satu = () => { if (--sisa <= 0) habis(); };
    belum.forEach((x) => {
      x.addEventListener("load", satu, { once: true });
      x.addEventListener("error", satu, { once: true });
    });
    setTimeout(habis, PUTAR_SABAR_MS);
  });
}

async function langkahPutar() {
  if (!playing) return;
  const mulai = (performance && performance.now) ? performance.now() : Date.now();
  showFrame(current + 1);
  await gambarSiap();
  if (!playing) return;                       // keburu dijeda orangnya
  const lewat = ((performance && performance.now) ? performance.now() : Date.now()) - mulai;
  playTimer = setTimeout(langkahPutar, Math.max(0, jedaPutar() - lewat));
}

function setPlay(on) {
  playing = !!on;
  const ic = $("play-icon");
  if (ic) ic.textContent = playing ? "pause" : "play_arrow";
  if (playTimer) { clearTimeout(playTimer); playTimer = null; }
  if (playing) langkahPutar();
}

/* LAMA SATU PUTARAN yang dijaga, bukan lama satu bingkai.

   Dulu jedanya dipatok 1100 ms. Itu pas untuk model, yang bingkainya 25
   sampai 33 sehingga satu putaran 28 sampai 36 detik. Begitu Himawari jadi
   tiap sepuluh menit, bingkainya 288 dan satu putaran jadi 5,3 MENIT. Tidak
   ada yang akan menunggu selama itu, jadi fitur putarnya praktis mati
   justru di layer yang paling pantas dianimasikan.

   Jadi yang dipatok sekarang lama putarannya, sekitar 45 detik, lalu
   jedanya dibagi dari situ. Dijepit di 1100 ms supaya MODEL TIDAK BERUBAH
   SAMA SEKALI: 25 bingkai memberi 1800 ms yang langsung kena jepit atas,
   jadi GFS, WRF, dan ECMWF tetap persis seperti sebelumnya. Jepit bawah 120
   ms supaya deret yang sangat panjang tidak berubah jadi kedipan.

   288 bingkai memberi 156 ms, dan itu kira kira kecepatan film awan satelit
   yang biasa dilihat orang. */
const PUTAR_MS = 45000, PUTAR_MIN = 120, PUTAR_MAKS = 1100;
function jedaPutar() {
  const n = (frames && frames.length) || 1;
  return Math.max(PUTAR_MIN, Math.min(PUTAR_MAKS, Math.round(PUTAR_MS / n)));
}
function togglePlay() { setPlay(!playing); }

// ================= POINT DETAIL =================
let pointData = null;      // { meta, vars: {name:{arr,scale,offset}} }
let pointLoading = null;
let pointMarker = null;
let kotaTerpilih = null;   // nama kota yang sedang dipilih, labelnya dibuat berkedip
let sharedPoint = null;    // {lat,lon,name} titik aktif → dipakai untuk link Bagikan
let lastPoint = null;      // untuk export CSV
const MS_TO_KT = 1.943844;
const DIRS = ["U", "TL", "T", "TG", "S", "BD", "B", "BL"]; // 8 arah dari Utara searah jarum jam

/* META DIMUAT SEKALI, DIPAKAI DUA JALUR.

   point_meta.json kecil, 2 sampai 3 KB. Dia yang bilang apakah model ini
   sudah punya point_cells.bin (kunci "cells") atau masih blob lama. `segar`
   memaksa tarik ulang melewati cache browser, dipakai kalau ukuran berkas di
   server tidak cocok lagi dengan metanya, lihat bacaSel. */
/* fetch dengan SATU pengulangan kalau jaringannya yang gagal (TypeError,
   misalnya sambungan direset hostingan atau permintaan dibatalkan browser).
   Dilihat 12 Oktober 2026 di uji produksi: satu dari tiga klik pertama
   point_meta.json-nya gugur begitu, dan tanpa ini panelnya langsung bilang
   gagal. Balasan HTTP apa pun (404, 500) TIDAK diulang, itu bukan soal jaringan. */
async function fetchUlang(url, opt) {
  try { return await fetch(url, opt); }
  catch (e) {
    if (!(e instanceof TypeError)) throw e;
    await new Promise((r) => setTimeout(r, 400));
    return fetch(url, opt);
  }
}

/* CACHE META PER BASE, bukan satu untuk seluruh halaman. Dipisah waktu plot
   banding masuk, sebab plot itu membaca titik yang sama dari BEBERAPA MODEL
   sekaligus. Dengan satu cache bersama, meta model pertama yang mendarat
   akan dipakai membaca berkas model kedua, dan karena `nx`, `stride`, serta
   `cells.bytes` tiap model berbeda, yang terbaca adalah offset yang salah di
   berkas yang benar. Itu tidak melempar galat, cuma memulangkan angka ngawur.

   Kuncinya base path, jadi model aktif tetap memakai satu entri dan tidak
   ada permintaan tambahan untuk jalur yang sudah ada. */
const metaCache = new Map();       // base -> { nilai, janji }


/* JALUR LAMA, blob utuh. Sejak 12 Oktober 2026 hanya dipakai kalau meta
   tidak punya "cells", yaitu data format lama seperti cadangan di GitHub
   Pages. Klik biasa lewat ambilTitik di bawah. */


/* SATU TITIK SAJA, LEWAT HTTP RANGE. 12 Oktober 2026.

   Jalur lama di atas mengunduh SELURUH grid, 22 MB GFS dan 47 MB WRF,
   padahal satu panel cuma butuh empat sel di sekitar titiknya. Diukur hari
   itu hostingan melayani 1 MB/s, jadi klik pertama menunggu 22 sampai 46
   detik di PC, dan di HP lebih lama lagi atau tabnya mati kehabisan memori
   sebab bentuk terbukanya 120 MB.

   Backend sekarang menulis point_cells.bin, susunan [y][x][var][t] tanpa
   kompresi. Semua waktu semua variabel satu sel berderet, dan sel (x,y)
   mulai di byte (y*nx + x)*stride. Jadi empat sel bilinear itu dua baris
   bersebelahan, dua permintaan Range sekitar 1 KB masing masing, dan
   panelnya tampil di bawah sedetik juga di HP.

   Hasilnya dikemas jadi kisi kecil 2 x 2 (atau 1 x 2, 2 x 1, 1 x 1 di tepi
   grid) dengan bounds yang digeser ke sel itu, supaya sampleVar dan
   renderPoint tidak perlu tahu dari mana datanya datang. Posisi pecahan
   titik di dalam selnya tetap sama persis, jadi angkanya identik dengan
   jalur lama. */
const selCache = new Map();        // base|x0,y0 -> Promise pd kisi kecil
/* `base` dipakai plot banding untuk membaca model SELAIN yang sedang dibuka.
   Tanpa argumen dia model aktif, jadi semua pemanggil lama tidak berubah.
   Jalur mundur ke loadPointData() SENGAJA cuma untuk model aktif: berkas
   blob lama itu puluhan megabita dan menariknya untuk model yang cuma jadi
   garis pembanding tidak sepadan. Model tanpa point_cells dilewati saja. */


// Empat sel pengapit titik. Hitungannya persis sampleVar, supaya bilinearnya
// jatuh di sel yang sama.




/* DERET DARI city_data.json, TANPA MENYENTUH JARINGAN.

   city_data.json sudah diunduh sejak peta dibuka, dia yang memberi angka
   di label kota. Isinya bukan cuma angka jam ini, tapi SELURUH deret waktu
   untuk 514 kota dan kabupaten. Jadi kalau orang membuka titik yang memang
   salah satu dari 514 itu, entah dengan mengklik penandanya atau lewat
   pencarian di bilah atas, seluruh isi panelnya sudah ada di tangan dan
   panelnya bisa tampil SEKETIKA tanpa menunggu berkas 47 MB.

   Angkanya BUKAN hampiran. Backend menyampelnya dari kisi yang sama, di
   titik yang sama, jadi untuk kota bernama ini justru angka yang persis
   sama dengan yang nanti keluar dari point_data.

   Dikemas supaya sampleVar bisa membacanya tanpa diubah, yaitu kisi 1 x 1.
   Di kisi sejengkal itu bilinearnya runtuh jadi satu nilai, persis yang
   dimau, dan tidak ada satu baris pun di jalur gambar yang perlu tahu dari
   mana datanya datang.

   Yang TIDAK ada di sini cuma arah angin. city_data menyimpan kecepatan
   saja. Makanya point_data tetap diunduh di latar, dan panelnya digambar
   ulang begitu dia mendarat. */


// Bilinear di titik (lat,lon) untuk semua waktu -> array nilai.




// ============== PROFIL VERTIKAL (Skew-T) — muat malas & sampel ==============
let profileMeta = null, profileMetaJanji = null;



/* SATU SEL PROFIL LEWAT HTTP RANGE.

   DIUKUR 19 Oktober 2026, dan angkanya yang membuat ini ditulis. Berkas
   lama `profile.bin.gz` bersusun [waktu][level][y][x], jadi satu titik
   tersebar di seluruh berkas dan harus diunduh utuh. 19,3 MB, 16 detik,
   untuk memakai 3.850 bita, yaitu 0,02 persennya. Hitungan Skew-T-nya
   sendiri cuma 0,8 milidetik, jadi seluruh rasa lambat itu satu unduhan.

   `profile_cells.bin` bersusun [y][x][var][level][waktu], jadi satu titik
   duduk bersebelahan dan cukup diminta sepotong. Terukur 0,18 detik.

   Polanya SALINAN dari bacaSel untuk point_cells.bin, termasuk cara
   memulangkan jendela kecil yang bentuknya sama dengan kisi penuh, supaya
   sampleProfile di bawah tidak perlu diubah sama sekali. */
const selProfilCache = new Map();



/* SELURUH KISI SEKALIGUS, dan ini MASIH DIPAKAI, bukan sisa yang menunggu
   dibuang.

   Dua pemakainya. Pertama katalog yang belum menulis profile_cells.bin.
   Kedua, dan ini yang menetap, MODE MJO LOKAL. Dia merata ratakan
   kelembapan sepanjang pita lintang untuk SETIAP bujur, jadi dia memang
   butuh seluruh kisi dan tidak bisa ditolong potongan per sel.

   Mode itu cuma hidup selama `mjo.json` belum berisi `amplop`. Diperiksa 19
   Oktober 2026, belum berisi, jadi jalur ini betul betul jalan. Kalau suatu
   saat backend mengirim amplopnya, barulah `profile.bin.gz` boleh dibuang
   dari pipeline. */
let profilBlob = null, profilBlobJanji = null;


// Meta dulu, lalu blobnya. Dipakai mode MJO lokal yang butuh seluruh kisi.


// Profil siap pakai untuk satu titik. Lewat Range kalau katalognya sudah
// punya susunan per sel, kalau belum jatuh ke blob lama.


// Index waktu profil terdekat dengan valid_time frame yang sedang ditampilkan.


// Profil vertikal di (lat,lon) untuk index waktu ti -> {levels,T,RH,u,v} per level.


// Export PLOT Skew-T (tanpa legenda) ke PNG. Rasterize SVG plot ke canvas,
// beri latar + border + bayangan neubrutalist agar rapi saat dibagikan.


// Legenda garis/elemen diagram (di bawah plot, sebelum kartu indeks).


/* Tabel indeks di bawah diagram.

   TIGA PARCEL berdampingan, bukan satu. Parcel permukaan itu yang paling
   gampang dijelaskan, tapi dia juga yang paling gampang menipu, sebab satu
   lapisan tipis yang panas di dekat tanah bisa melambungkan CAPE padahal
   yang benar benar terangkat waktu konveksi itu lapisan campur. Parcel
   paling tak stabil berguna waktu udara labilnya justru duduk di ATAS
   lapisan dingin dekat tanah, keadaan yang biasa terjadi malam hari.

   YANG SENGAJA TIDAK DIPASANG di sini, STP, SCP, SHIP, EHI, dan SRH. Semua
   itu indeks superset badai lintang tengah, disetel untuk tornado di
   dataran Amerika. Di Indonesia angkanya hampir selalu nol, dan yang tidak
   nol pun artinya bukan yang tertulis di namanya. Memasangnya membuat
   tabelnya terlihat mentereng dan isinya derau. */


// Skeleton loading kartu Skew-T (meniru layout: catatan + plot + export + legenda + indeks).


/* ================= MODE SKEW-T =================
   4 Oktober 2026, diminta user. Skew-T dikeluarkan dari panel titik dan jadi
   ALAT di kartu Fitur. Dinyalakan dulu, lalu titiknya ditunjuk di peta, lalu
   hasilnya tampil di kartu tengah layar.

   Modenya MATI SENDIRI sesudah satu titik dipilih. Kalau dibiarkan menyala,
   klik biasa ke peta tidak lagi membuka panel titik dan orang bisa merasa
   petanya rusak tanpa tahu sebabnya. Menyalakannya lagi cuma satu klik. */
let skewtMode = false;
let sktTitik = null;        // titik yang sedang diplot, dipakai saat waktu berubah



/* SEMUA klik di peta jatuh ke sounding selama mode Skew-T menyala, termasuk
   klik di ikon kota dan di ikon siklon.

   Dulu cuma klik peta kosong yang kebagian. Penanda kota memasang
   pendengarnya sendiri lalu memanggil stopPropagation, jadi kliknya tidak
   pernah sampai ke pendengar peta dan yang terbuka justru panel detail.
   Dilaporkan pemilik, dan memang membingungkan, sebab kursornya sudah
   bertuliskan "Generate Skew-T plot here" tapi yang keluar bukan itu.

   Mengembalikan true kalau kliknya sudah ditangani sebagai Skew-T, jadi
   pemanggilnya tahu harus berhenti. */




/* Waktu frame berganti sementara kartunya terbuka, profilnya digambar ulang
   untuk titik yang sama. Tanpa ini kartunya menunjukkan jam lama sedangkan
   peta di belakangnya sudah pindah jam. */




// Judul panel titik: koordinat (klik acak), nama kota (search/ikon), atau
// alamat hasil reverse-geocoding (tombol "lokasi saya"). Token menjaga agar
// hasil geocoding yang datang telat tak menimpa titik lain yang keburu dipilih.
let pointToken = 0;


// Susun alamat awam "Kelurahan, Kecamatan, Kota/Kabupaten" dari address
// Nominatim (tag OSM Indonesia tak konsisten → ambil sebisanya lalu dedup).


// Reverse-geocode via Nominatim (OpenStreetMap) — dipakai HANYA untuk tombol
// "lokasi saya" (jarang & dipicu user, sesuai kebijakan pemakaian wajar).


// Cari alamat lalu perbarui judul; gagal / titik sudah diganti → koordinat.


// Deret-waktu untuk VARIABEL yang sedang dipilih (ikut layer aktif).


/* Warna deret grafik di panel titik, dibaca dari token --aksen di style.css
   supaya tidak ada angka warna yang harus disunting di dua tempat. */




/* =====================================================================
   PLOT BANDING ANTAR MODEL. 21 Oktober 2026, diminta pemilik.

   Satu plot, satu parameter, beberapa model bersebelahan. Dipanggil dari
   tombol di samping CSV di kepala panel titik.

   DIBANGUN DI ATAS chartSeries DAN chartSVG YANG SUDAH ADA, dua duanya
   peninggalan grafik sidebar lama yang sejak panel pindah ke bawah tidak
   dipanggil siapa pun lagi. Yang dipakai ulang chartSeries, sebab dia yang
   tahu variabel mana yang mewakili tiap layer, bagaimana angin dihitung
   dari u dan v, dan bagaimana hujan diakumulasi per hari. Menulis ulang
   switch itu di sini berarti dua tempat yang harus disunting tiap ada layer
   baru, dan yang kedua pasti terlupa.

   Yang TIDAK dipakai ulang chartSVG, dan ini sebabnya. Sumbu X chartSVG
   berbasis INDEKS, titik ke-i diletakkan di i/(n-1). Itu benar selama cuma
   ada satu deret, tapi di sini model panjangnya beda beda. WRF biasanya
   berhenti jauh lebih awal daripada GFS. Dengan sumbu indeks, langkah
   terakhir WRF akan ditarik ke ujung kanan dan sejajar dengan langkah
   terakhir GFS, padahal jam dindingnya berbeda setengah hari. Dua garis
   yang beda panjang akan terbaca seolah olah sama panjang, dan itu
   kesalahan yang tidak kelihatan sebagai kesalahan.

   Jadi sumbu X di sini WAKTU BETULAN, dalam milidetik. Model yang lebih
   pendek garisnya memang berhenti lebih awal di tengah bidang plot, dan
   itu memang yang diminta pemilik.
   ===================================================================== */

/* Model yang boleh ikut. Urutannya ikut urutan di MODELS, jadi warnanya
   konsisten dari satu titik ke titik berikutnya. */


/* GERBANG SANDI TIDAK BERLAKU DI PLOT INI, diputuskan pemilik 21 Oktober
   2026. Model privat ikut jadi garis pembanding tanpa diminta sandi dulu.

   Alasannya yang dibagi di sini cuma SATU DERET ANGKA untuk satu titik
   pada satu parameter, bukan petanya, bukan arsipnya, dan bukan pilihan
   modelnya di dropdown. Gerbang di dropdown tetap utuh, jadi membuka WRF
   sebagai model tetap menuntut sandi seperti biasa.

   Versi pertama memasang gerbangnya di sini juga, dan akibatnya plot yang
   dibuka dari GFS cuma punya dua garis sedangkan yang paling ingin diadu
   justru tiga. */

/* Alamat yang BETUL BETUL berisi data model itu.

   Tidak bisa sekadar MODELS[id].base, dan itu bug yang kena betulan 21
   Oktober 2026. Begitu ECMWF hidup, folder di hostingan masih kosong dan
   datanya ada di cadangan GitAction. Peta tetap jalan sebab ambilKatalog
   sudah memilih sumber lalu menyimpannya di DATA_BASE, tapi plot banding
   membaca base mentah dari tabel, kena 404, dan melaporkan "data belum
   ada" untuk model yang justru sedang ditampilkan di layar.

   Untuk model yang sedang dibuka, jawabannya DATA_BASE, yaitu sumber yang
   sudah menang. Untuk model lain belum ada yang memilihkan, jadi dicoba
   sendiri, yang dekat dulu baru cadangannya. */


/* Titik di luar domain sebuah model DILEWATI, bukan digambar.

   Tanpa penjaga ini garisnya tetap muncul dan kelihatan masuk akal.
   sampleVar menjepit posisi pecahan ke tepi kisi, jadi titik di luar
   domain memulangkan nilai SEL TEPI, bukan null dan bukan galat. Untuk
   model berdomain sempit itu berarti seluruh deretnya diambil dari pojok
   domain yang bisa ribuan kilometer dari titik yang diklik. */




/* SVG beberapa garis pada satu sumbu waktu. */


// Legenda: satu baris per model, plus arti garis solid dan putus putus.






/* =====================================================================
   GELEMBUNG NILAI, LANGKAH PERTAMA SESUDAH KLIK. 13 Oktober 2026.

   Diminta pemilik. Dulu satu klik langsung menaikkan panel bawah setinggi
   separuh layar, dan itu kasar untuk orang yang cuma ingin tahu "di sini
   berapa". Sekarang klik memunculkan gelembung kecil berisi SATU angka,
   yaitu parameter yang sedang dia pilih sendiri di kartu Parameter, lalu
   di dalamnya ada lencana Detail yang baru menaikkan panelnya.

   Angkanya dari sel titik lewat Range, sekitar 2 KB, jadi gelembung ini
   murah. Kalau titiknya salah satu kota di city_data, angkanya malah sudah
   di memori dan gelembungnya tampil tanpa menyentuh jaringan sama sekali.
   ===================================================================== */


let gelembung = null, gelembungTitik = null;



/* SATU PENDENGAR SAJA, DIWAKILKAN DARI DOKUMEN.

   Dulu tombol Detail dirangkai ulang tiap kali isi gelembung digambar,
   sebab setContent Leaflet mengganti seluruh simpulnya. Itu rapuh, dan
   terbukti bocor. Dilaporkan pemilik, sesudah panel disembunyikan lalu
   pindah titik, Detail tidak membuka panelnya lagi.

   Terlacak dengan menandai simpul tombol tiap kali dirangkai lalu mengintip
   penanda itu waktu diketuk. Simpul yang hidup saat diketuk ternyata TANPA
   penanda, padahal perangkainya tercatat jalan empat kali dan semuanya
   berhasil. Artinya ada satu penggambaran terakhir, 240 milidetik sesudah
   perangkaian terakhir, yang mengganti tombolnya tanpa lewat perangkai itu.

   Diwakilkan dari dokumen, soal siapa yang menggambar ulang tidak penting
   lagi. Tombol dicari dari sasaran ketukan, dan titiknya dibaca dari
   keadaan gelembung yang sedang berdiri. */



/* ANCANG ANCANG, TAPI YANG RINGAN.

   Dulu ini mengunduh point_data 47 MB di latar supaya klik pertama tidak
   menunggu. Dengan point_cells.bin yang dibaca per sel itu tidak perlu lagi,
   cukup point_meta.json yang 3 KB supaya klik pertama langsung tahu letak
   selnya. Blob utuh hanya diambil kalau datanya masih format lama.

   DITUNDA dulu, bukan langsung. Bandwidth di detik detik pertama milik
   ubin peta dan bingkai pertama. DIBATALKAN di sambungan hemat atau lambat,
   sebab blob 47 MB untuk panel yang mungkin tidak pernah dibuka itu kasar
   untuk yang memakai kuota. */


// Skeleton panel titik: tulang shimmer per-kontainer (ringkasan, chip, kartu
// 3-hari, grafik, tabel) meniru layout renderPoint — dipakai saat data dimuat.
/* TULANG SHIMMER BERBENTUK, bukan tulisan "memuat data".

   Ukurannya DISAMAKAN dengan tabel sungguhan, kolom label 88 piksel dengan
   padding 10, kolom data 38 piksel, dua baris kepala lalu sembilan baris
   parameter. Versi pertama cuma mirip kira kira dan tata letaknya melompat
   waktu isi aslinya mendarat, dan itu justru yang mau dihindari tulang
   shimmer. Angka angkanya ikut .mb-label dan .mb-tabel di CSS, kalau salah
   satunya diubah ubah juga yang di sini. */


/* Tulang untuk panel kanan, dipasang bersamaan dengan tulang tabel.

   PANEL BERPETA TIDAK BOLEH DITIMPA. Versi pertama menulis innerHTML ke
   kelima panel, dan itu membongkar wadah Leaflet di panel AUSMI dan ITCZ,
   jadi dua panel itu kosong selamanya sesudah tulangnya dilepas. Yang
   diberi tulang di sana cuma baris keterangannya, petanya dibiarkan, dan
   latar abu .mb-mini sudah cukup jadi tulang buat dirinya sendiri. */









/* =====================================================================
   PANEL TITIK PINDAH KE BAWAH, METEOGRAM TABEL. 13 Oktober 2026.

   Diminta pemilik, bentuknya meniru tabel bawah Windy. Panel tepi kanan
   dibuang seluruhnya, jadi peta tidak lagi terpotong 380 px, dan deret
   waktunya dibaca MENDATAR, satu kolom satu langkah waktu.

   Yang pindah ke sini apa adanya, tabel per jam, dan tombol CSV yang
   sekarang cuma ikon di kepala panel.

   Yang DIBUANG beserta alasannya, supaya tidak dikira kelalaian.
   Grafik SVG satu variabel dibuang, sebab seluruh barisnya kini tampil
   sekaligus dan berwarna, jadi grafik satu variabel justru lebih miskin.
   Kartu tiga hari dibuang, sebab angkanya pindah ke kepala tiap hari di
   meteogram, maksimum, minimum, dan hujan sehari.
   Ringkasan dan saran dibuang dari sini, digantikan chip konteks yang
   lebih spesifik ke titiknya.

   Yang BARU, chip konteks. Empat fenomena yang datanya sudah lama ada di
   app tapi belum pernah dikaitkan ke satu titik, ITCZ, MJO, monsun, dan
   siklon terdekat lengkap jarak serta arah mata anginnya.

   Kolom jamnya BISA DIKLIK dan menggeser waktu peta, dan kolom yang
   sedang aktif ditandai mengikuti slider. Lihat tandaiJamAktif().
   ===================================================================== */

/* Skala warna latar sel. Berhenti di angka yang lazim di Indonesia, bukan
   rentang global, kalau tidak seluruh kolom suhu akan sewarna. Warnanya
   muda semua supaya tulisan tinta tetap terbaca di atasnya. */
const SK_SUHU  = [[18, "rgb(200,226,246)"], [24, "rgb(233,245,233)"], [28, "rgb(255,249,196)"],
                  [32, "rgb(255,204,128)"], [36, "rgb(240,138,110)"]];
const SK_HUJAN = [[0, "rgb(255,255,255)"], [0.5, "rgb(222,241,252)"], [2, "rgb(148,203,249)"],
                  [10, "rgb(74,144,226)"], [20, "rgb(150,86,190)"]];
const SK_ANGIN = [[0, "rgb(255,255,255)"], [5, "rgb(205,240,243)"], [10, "rgb(150,216,250)"],
                  [20, "rgb(146,228,170)"], [30, "rgb(255,216,102)"], [40, "rgb(240,138,110)"]];
const SK_RH    = [[30, "rgb(255,255,255)"], [70, "rgb(226,241,236)"], [95, "rgb(150,210,190)"]];
const SK_CAPE  = [[0, "rgb(255,255,255)"], [1000, "rgb(255,249,196)"], [2500, "rgb(255,196,120)"],
                  [4000, "rgb(240,130,100)"]];

function campurWarna(a, b, f) {
  const pa = a.match(/\d+/g).map(Number), pb = b.match(/\d+/g).map(Number);
  return "rgb(" + pa.map((x, i) => Math.round(x + (pb[i] - x) * f)).join(",") + ")";
}
function skalaWarna(v, stops) {
  if (v === null || v === undefined || !isFinite(v)) return "";
  if (v <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i++) {
    const [a, ca] = stops[i - 1], [b, cb] = stops[i];
    if (v <= b) return campurWarna(ca, cb, (v - a) / (b - a));
  }
  return stops[stops.length - 1][1];
}

/* TERASA SEPERTI. Heat Index Rothfusz, rumus yang dipakai NOAA, dihitung
   dari suhu dan kelembapan. Di bawah 27 derajat rumus itu tidak berlaku
   dan suhu aslinya yang dipakai. Ini angka TURUNAN, bukan keluaran model,
   jadi barisnya diberi judul yang menyebutkan itu. */


// Arah angin dalam derajat, arah DATANG, sama patokan dengan windAt().


/* Jarak lingkaran besar dan arah mata angin dari titik ke sasaran.
   Dipakai chip siklon terdekat. */


/* Titik poros ITCZ pada bujur tertentu, [bujur, poros, utara, selatan].
   Dipisah jadi helper sebab dipakai dua tempat, chip jaraknya dan penentu
   zoom peta sisipan. */


/* Berkas fenomena dimuat MALAS dan TIDAK menahan meteogram tampil. Kelimanya
   punya pemuat sendiri yang ber-cache, jadi klik titik kedua tidak mengetuk
   jaringan lagi. Token menjaga agar hasil yang datang telat tidak mendarat
   di titik yang sudah berganti.

   Ikut terhapus waktu baris chip dibuang, dan halamannya langsung berbunyi
   "Gagal memuat data titik" sebab renderPoint memanggilnya di baris terakhir.
   Ketahuan dari console.error yang ditangkap pengintip, bukan dari layar. */


/* LENCANA SUMBER. Dipasang kalau isi panelnya datang dari folder model LAIN,
   yaitu model global, sedangkan peta yang sedang dibuka model lokal. Diminta
   pemilik, "tetap ada AUSMI dan MJO tapi di kontainernya dilabeli GFS Based,
   jadi tetap terisi penuh semua fiturnya".

   Lebih jujur begini daripada dua pilihan yang lain. Mengosongkan panelnya
   membuang data yang memang berlaku, dan memajangnya tanpa keterangan
   membuat orang mengira angka itu keluaran WRF. */


/* PITA MIRING DI KARTU FITUR. Diminta pemilik, supaya orang yang menyalakan
   MJO atau AUSMI dari kartu Fitur juga tahu angkanya dari model mana, bukan
   cuma yang membuka panel titik.

   Dipasang SEKALI waktu init, sebab model tidak berganti tanpa memuat ulang
   halaman, MODEL_ID dibaca dari ?model= di alamat. */
/* Pita "Basis GFS" di pojok tombol MJO dan AUSMI.

   DIPASANG CUMA KALAU INDEKSNYA MEMANG DIPINJAM, dan itu diperbaiki 21
   Oktober 2026 setelah pemilik menanyakannya. Versi lama memasangnya ke
   SETIAP model yang bukan GFS, tanpa memeriksa apa pun. Itu benar selama
   satu satunya model lain adalah WRF, yang memang tidak menghitung MJO dan
   AUSMI sendiri sehingga membacanya dari folder GFS.

   Begitu ECMWF masuk, pitanya jadi keterangan yang SALAH. Pipeline ECMWF
   menghitung MJO dan AUSMI dari analisis ECMWF sendiri, riwayatnya pun
   berkas terpisah, jadi angkanya memang bukan angka GFS. Pita yang
   mengaku sebaliknya lebih buruk daripada tidak ada pita, sebab dia
   membuat orang mengira dua model menampilkan angka yang sama.

   Pemeriksaannya per tombol, sebab sebuah model bisa saja punya salah satu
   tanpa punya yang lain. Pola "mana yang akhirnya dipakai" ini sama dengan
   lencanaSumber() di panel titik, yang sejak awal memang sudah memeriksa
   basenya. */




/* PANEL 1, OKTAGON MJO. Gambarnya TIDAK ditulis ulang di sini.

   Sempat kutulis fungsi kedua bernama sama, dan itu dua kesalahan sekaligus.
   Pekerjaan dobel, dan lebih parah, dua deklarasi function bernama sama di
   lingkup yang sama saling menimpa, jadi yang belakangan menang dan panel
   MJO yang lama ikut rusak. Dipergoki pemilik, "bukannya ada di fitur mjo
   ya". Yang dipakai mjoOktagon() milik panel keterangan MJO.

   DUA JURING diwarnai, dan ini inti panelnya.
   MERAH, wilayah tempat TITIK ini berada, ditentukan bujurnya.
   HIJAU, fase tempat MJO sedang berada sekarang, ditentukan indeks global.
   Kalau dua duanya juring yang sama, pusat konveksi MJO memang sedang di
   atas titik itu. */


/* PANEL 2, INDEKS AUSMI. Di atas cuplikan kotak wilayahnya, di bawah
   angkanya. Cuplikan itu peta DIAM, tanpa parameter dan tanpa partikel,
   gunanya cuma satu, memberi tahu kotak AUSMI itu di sebelah mana. Jadi dia
   dibangun sekali dan tidak pernah disegarkan lagi. */


let petaAusmi = null;


/* PANEL 3, JARAK KE SIKLON. Kalau pada jam aktif ada lebih dari satu sistem,
   kartunya BERGANTIAN tiap empat detik, bukan ditumpuk. Urutannya dari yang
   terdekat. Ikonnya diputar pelan, berlawanan jarum jam di belahan utara dan
   searah di selatan, seperti siklon sungguhan. */
let siklonPutar = null, siklonDaftar = [], siklonKe = 0;


/* "Siklon Tropis \u00b7 Badai Tropis Kuat" dibaca jadi "Siklon Tropis (Kuat)".
   Diminta pemilik, titik tengah di tengah nama terbaca seperti dua sistem
   yang berbeda padahal yang kedua cuma menerangkan yang pertama.

   Yang di belakang titik tengah dipangkas dari kata yang sudah ada di nama
   pokoknya, jadi "Badai Tropis Kuat" di belakang "Siklon Tropis" tinggal
   "Kuat". Kalau sesudah dipangkas tidak ada sisanya, keterangan aslinya yang
   dipakai utuh, jadi label bentuk lain tidak ikut rusak. */
const SIK_KATA_UMUM = ["badai", "siklon", "sistem"];


/* SOROT IKONNYA, LENCANA IKUT KURSOR. DIKETUK, BARU PETANYA MENUJU.

   Versi pertama langsung terbang waktu disorot, dan pemilik membetulkannya.
   Memang benar, penunjuk yang cuma lewat tidak boleh menyeret peta orang.
   Sekarang sorotan cuma memunculkan lencana kecil yang menempel di kursor,
   dan ketukan yang mengerjakannya.

   Diketuk, panel bawah TURUN DULU baru petanya terbang. Dua duanya penting
   urutannya, sebab kotak peta memanjang waktu panel turun dan titik
   tengahnya ikut bergeser. Kalau terbangnya duluan, sistemnya mendarat
   melenceng ke atas.

   ZOOMNYA DIHITUNG, bukan dipatok. Sistem di 29,8 LS itu cuma 3,2 derajat
   dari tepi selatan domain, dan kunci pan di tepi domain menolak
   menengahkannya kalau zoomnya terlalu renggang. Yang dipakai zoom terkecil
   yang masih membuat setengah tinggi layar muat di sisa ruang itu, dijepit
   di 4 sampai 8. */
let lencanaKursor = null;








/* PANEL 4, KONDISI SAAT INI. Isi tabel yang sedang jadi sorotan, satu
   parameter sekali tayang, bergantian tiap tiga detik. Angkanya SELALU jam
   yang sedang ditampilkan peta, jadi menggeser slider mengubah isinya juga.

   Barisnya TIDAK disusun ulang di sini, dia meminjam susunan yang sama
   dengan meteogram lewat barisTitik, supaya nama, ikon, satuan, dan cara
   membulatkannya tidak pernah berbeda antara tabel dan panel ini. */
let kondisiPutar = null, kondisiKe = 0;

/* Langkah ke berapa di deret titik yang sepadan dengan jam peta sekarang.
   Dicocokkan lewat valid_time, bukan nomor urut, sebab bingkai peta bisa
   mulai lebih awal daripada deret titiknya. */



/* PANEL 5, ITCZ. Peta ini SENGAJA polos, tanpa parameter dan tanpa partikel,
   diminta pemilik. Yang hidup cuma pitanya, dan dia ikut jam aktif. Dengan
   latar sepolos itu pita ITCZ jadi satu satunya yang menarik mata, dan itu
   memang maksudnya. */
let petaItcz = null, petaItczGrup = null, petaItczTitik = null;



/* LENCANA "BUKA FITUR". Muncul waktu panel disorot, lalu mengantar ke fitur
   yang sama di peta utama. Panel Kondisi saat ini SENGAJA tidak punya, sebab
   isinya memang tidak punya fitur sendiri di peta. */

/* Satu ketukan, tiga akibat. Panel bawah turun supaya petanya lega, kartu
   Fitur di tepi kanan terbuka supaya orang tahu saklarnya ada di sana, dan
   fiturnya sendiri dinyalakan. Urutannya begitu, bukan sebaliknya, sebab
   fitur yang menyala di balik panel yang masih menutupi peta itu percuma. */



/* Blok fenomena digambar ulang tiap titik berganti dan tiap jam berganti,
   sebab siklon, kondisi, dan pita ITCZ memang ikut waktu. */
let fenTitik = null;
let perluDekati = null;  // titik yang harus didekati sesudah panel selesai digambar
let barisTitik = [];     // baris meteogram berikut ikonnya, dipakai panel Kondisi


/* Kolom mana yang sedang ditampilkan peta. Dipanggil ulang dari showFrame
   supaya penanda di meteogram ikut slider. */


/* TINGGI PANEL BAWAH DIUMUMKAN KE CSS. 13 Oktober 2026.

   #ui memakai justify-content space-between dengan padding 20 px, jadi
   menambah padding bawahnya otomatis mendorong slider dan legenda naik.
   Tanpa ini meteogram menimbun slider, dan slider itu justru yang paling
   sering dipakai bersamaan dengan panel ini. Tingginya tidak tetap, sebab
   jumlah barisnya ikut variabel yang dipunyai model. */
let mbTinggiLama = -1;
/* Penjaga supaya frameRegion tidak ikut jalan waktu yang berubah cuma tinggi
   kotak peta gara gara panel titik. Lihat frameRegion() di init(). */
let abaikanBingkai = false;



/* Panel disembunyikan ke bawah, datanya TIDAK dibuang. Tombol balik cuma
   muncul di keadaan ini, jadi orang yang belum pernah mengklik titik tidak
   melihat tombol yang tidak ada gunanya. Sempat ada laporan panelnya tidak
   bisa dikembalikan, dan memang tombolnya tenggelam di bawah panel yang
   z-index-nya sama. Sekarang dia di atas, berlabel, dan di pojok kanan
   supaya tidak bertabrakan dengan gagang bilah bawah di telepon. */



// ================= FRESHNESS · SHARE · TOAST =================
// Waktu inisiasi model (run_time GFS) dalam WIB — jam & tanggal. Kredibilitas:
// user tahu kapan data terakhir diperbarui.
const MONTHS_ID = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
// Tanda ASAL DATA di badge "Last update". Sejak cadangan GitHub Pages dibuang
// 10 Sep 2026 sumbernya cuma satu, server cirrus ITERA lewat hostingan ini.
/* Chip sumber dan warna titiknya. Kuning berarti situs sedang berdiri di atas
   cadangan, dan itu keadaan yang WAJIB kelihatan. Hijau akan berbohong, sebab
   datanya memang segar tapi bukan dari tempat yang seharusnya. Merah juga
   berbohong ke arah sebaliknya, sebab tidak ada yang rusak di layar. */
function tandaiSumber() {
  /* Lencana sumber. Asalnya cuma SATU, GitHub Actions, jadi labelnya tetap.
     Yang berubah cuma titiknya, terisi kalau katalog mendarat dalam 24 jam
     terakhir dan bolong kalau lebih lama. Tidak ada warna ketiga. */
  const el = $("fresh-src-text"); if (!el) return;
  el.textContent = "GitAction";
  const segar = !!catalog && segar24Jam(catalog);
  const wadah = $("fresh-src");
  if (wadah) {
    wadah.title = segar
      ? "Data diperbarui GitHub Actions dalam 24 jam terakhir"
      : "Belum ada pembaruan dari GitHub Actions dalam 24 jam terakhir";
    wadah.style.cursor = "";
    wadah.onclick = null;
  }
  const badge = $("data-fresh");
  if (badge) badge.dataset.segar = segar ? "ya" : "tidak";
}

// Dot HIJAU kalau data MENDARAT di path kita dalam 24 JAM terakhir, MERAH
// kalau lebih lama. Jendelanya bergulir, jadi tidak ada merah palsu antara
// tengah malam dan jam kiriman datang.
//
// Patokannya header Last-Modified catalog.json, yaitu kapan berkas itu ditaruh
// di folder kita. Ditegaskan user 12 September 2026. Kapan modelnya di-run dan
// kapan dimasak di backend BUKAN urusan titik ini. Yang ditanya cuma satu,
// dalam 24 jam terakhir ada penyegaran di path kita atau tidak.
//
// Dulu patokannya generated_at, dan itu meleset. Backend bisa mengolah ulang
// run lama lalu mengisi generated_at dengan jam hari ini, dan titiknya hijau
// padahal tak ada kiriman baru. Sebaliknya kiriman baru berisi run lama akan
// dihitung merah, padahal foldernya baru saja disegarkan.
//
// Kalau headernya tak terbaca, mundur ke generated_at supaya tidak jadi merah
// palsu. Waktu yang tak terbaca sama sekali dihitung merah.
const SEGAR_MAKS_MS = 24 * 60 * 60 * 1000;
function segar24Jam(cat) {
  const t = katalogMendarat || cat?.generated_at || cat?.run_time;
  if (!t) return false;
  const ms = Date.parse(t);
  return isFinite(ms) && Date.now() - ms <= SEGAR_MAKS_MS;
}

function updateFreshness() {
  const el = $("fresh-text"); if (!el) return;
  /* MODE KOSONG. Belum ada katalog, berarti belum pernah ada pembaruan, jadi
     titiknya bolong dan tulisannya menyebut keadaan itu apa adanya. */
  if (!catalog?.run_time) {
    el.textContent = "Belum ada data";
    const kosong = $("data-fresh");
    if (kosong) kosong.dataset.segar = "tidak";
    tandaiSumber();
    return;
  }
  const w = toWIB(catalog.run_time);
  const hh = String(w.getUTCHours()).padStart(2, "0");
  const mm = String(w.getUTCMinutes()).padStart(2, "0");
  const tgl = `${hh}:${mm} WIB, ${w.getUTCDate()} ${MONTHS_ID[w.getUTCMonth()]} ${w.getUTCFullYear()}`;
  // Model arsip (WRF Citarum) tanggalnya 2018-2019. Kalau ditulis "Last update"
  // begitu saja orang mengira situsnya basi. Ditandai terang terangan.
  el.textContent = catalog.arsip ? `ARSIP : ${tgl}` : `Last update : ${tgl}`;
  const badge = $("data-fresh");
  // Model arsip tanggalnya MEMANG lama. Kalau ditandai merah, orang mengira
  // situsnya rusak padahal itu justru isi yang dijanjikan. Jadi dibiarkan abu.
  if (badge) {
    badge.dataset.segar = catalog.arsip
      ? "arsip"
      : (segar24Jam(catalog) ? "ya" : "tidak");
  }
  tandaiSumber();
}

// Badge AKURASI. Angkanya statis, dihitung sekali di backend lawan pos hujan,
// jadi TIDAK berubah waktu slider digeser. Cuma muncul di model yang memang
// punya verifikasi. Rinciannya ditaruh di title supaya angka telanjang di
// layar tak dibaca sebagai klaim yang lebih kuat dari yang sebenarnya.
// ================= POS HUJAN (khusus WRF) =================
// Titik pengamatan yang dipakai menghitung akurasi. Digambar TETAP, tak ikut
// tombol Kondisi, supaya orang bisa melihat angka akurasi itu diuji di mana.
// Ikonnya divIcon, bukan gambar, biar tetap tajam dan sewarna tema.
let posLayer = null;





/* ================= KARTU AKURASI =================
   4 Oktober 2026, diminta user. Isinya dibangun dari catalog.akurasi, tidak
   satu angka pun dipatok di sini maupun di HTML. Kalau backend mengubah
   angkanya, kartunya ikut sendiri.

   TIDAK ADA GSAP di app ini, cuma di landing. Jadi hitungan naiknya ditulis
   tangan pakai requestAnimationFrame. Tiga puluh baris, dan itu jauh lebih
   murah daripada memuat pustaka animasi cuma untuk satu kartu. */




/* Kartunya BERBAHASA INGGRIS, diminta user. Tapi sebagian isinya datang dari
   backend dalam bahasa Indonesia, nama parameter, nama sumber, nama bulan,
   dan satu paragraf catatan. Jadi yang bisa dipetakan dipetakan, dan yang
   tidak cocok JATUH BALIK ke teks aslinya, bukan dibuang. Kalau backend
   suatu saat mengubah kata-katanya, kartunya tetap tampil, cuma sebagian
   kembali berbahasa Indonesia. Itu lebih baik daripada kosong. */
var AKR_PARAM = {
  "Suhu": "Temperature",
  "Angin": "Wind speed",
  "Arah angin": "Wind direction",
  "Kelembapan": "Humidity",
  "Tekanan": "Pressure",
  "Hujan": "Rainfall",
};
var AKR_BULAN = {
  "Januari": "January", "Februari": "February", "Maret": "March",
  "April": "April", "Mei": "May", "Juni": "June", "Juli": "July",
  "Agustus": "August", "September": "September", "Oktober": "October",
  "November": "November", "Desember": "December",
};

/* "METAR 21 stasiun" -> "21 METAR stations". Pola tunggal dengan jaring
   pengaman, bukan penerjemah serba bisa. */

/* "7 hari terakhir" -> "last 7 days". Periode METAR berupa rentang tanggal
   dan diurus akrBulan, periode sonde berupa jendela bergulir. */

/* Jangkauan prakiraannya cuma ada di dalam kalimat catatan, tidak ada
   medannya sendiri. Jadi angkanya DICOMOT, bukan kalimatnya diterjemahkan. */


/* Kunci katalog mana yang sedang dibuka, "akurasi" atau "akurasi_sonde".
   Disimpan supaya tombol tutup dan Escape tidak perlu tahu apa apa. */
let akrKunci = "akurasi";








let toastTimer = null;
/* aksi opsional, dipasang 13 Oktober 2026 untuk tawaran muat ulang dari
   intaiCirrus(). Toast bertawaran bisa diketuk dan hidup 12 detik, sebab 2,2
   detik tidak cukup untuk disadari lalu diklik. Yang tanpa aksi tidak berubah
   sama sekali, tetap 2,2 detik dan tetap tembus klik, lihat .toast di CSS
   yang memakai pointer-events none. */
function toast(msg, aksi) {
  const el = $("toast"); if (!el) return;
  el.textContent = msg; el.classList.add("show");
  el.classList.toggle("tawar", !!aksi);
  el.onclick = aksi || null;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), aksi ? 12000 : 2200);
}

// Hash saat halaman dibuka (sebelum showFrame/updateHash menimpanya) — sumber
// kebenaran untuk restore link yang dibagikan.
const INITIAL_HASH = location.hash;

// URL-hash state: layer + waktu (valid_time) + titik → link bisa dibagikan &
// kebuka persis. replaceState supaya tak menumpuk riwayat / memicu navigasi.
function updateHash() {
  if (!activeLayer) return;
  const p = new URLSearchParams();
  p.set("l", activeLayer);
  const f = frames && frames[current];
  if (f?.valid_time) p.set("t", f.valid_time);
  if (sharedPoint) {
    p.set("p", sharedPoint.lat.toFixed(4) + "," + sharedPoint.lon.toFixed(4));
    if (sharedPoint.name) p.set("n", sharedPoint.name);
  }
  if (cyclonesOn) p.set("c", "1");
  if (itczOn) p.set("z", "1");
  if (sondeOn) p.set("s", "1");
  if (mjoOn) p.set("j", "1");
  if (ausmiOn) p.set("a", "1");
  if (monsoonOn) p.set("m", "1");
  history.replaceState(null, "", location.pathname + location.search + "#" + p.toString());
}
function restoreFromHash() {
  const h = INITIAL_HASH.replace(/^#/, ""); if (!h || !catalog) return;
  const p = new URLSearchParams(h);
  const l = p.get("l");
  if (l && catalog.layers[l] && l !== activeLayer) {
    /* Tautan lama bisa menunjuk lapisan yang tidak ada lagi. Selama itu
       dimatikan, tautan itu DIABAIKAN, bukan dipaksa tampil, kalau tidak
       petanya menampilkan data 70 hPa sedangkan pemilihnya menulis
       Permukaan. */
    setActiveLayer(l);
  }
  const t = p.get("t");
  if (t && frames) {
    const idx = frames.findIndex((f) => f.valid_time === t);
    if (idx >= 0) { current = idx; showFrame(current); }
  }
}


// Layar penuh: sembunyikan semua panel kecuali brand + fullscreen browser (best-effort).
let immersive = false;
function setFsIcon() {
  const ic = document.querySelector("#fs-btn .material-symbols-outlined");
  if (ic) ic.textContent = immersive ? "fullscreen_exit" : "fullscreen";
  $("fs-btn")?.classList.toggle("active", immersive);
}
function toggleFullscreen() {
  immersive = !immersive;
  $("stage")?.classList.toggle("immersive", immersive);
  setFsIcon();
  try {
    if (immersive) document.documentElement.requestFullscreen?.();
    else if (document.fullscreenElement) document.exitFullscreen?.();
  } catch (_) { /* fullscreen API diblokir → mode sembunyi-panel tetap jalan */ }
  segarkanBingkai();
}

/* Masuk atau keluar layar penuh mengubah TINGGI jendela, jadi bingkai awalnya
   harus dihitung ulang. Kalau tidak, yang tampil masih bingkai ukuran jendela
   yang lama, dan di model berdomain terbatas tepi luar domain jadi kelihatan
   lagi di atas bawah.

   Tidak boleh bergantung pada event resize Leaflet saja. Peralihan layar penuh
   itu beranimasi dan kadang belum selesai waktu event itu datang, jadi ukuran
   yang terbaca masih ukuran lama. invalidateSize() sendiri diam saja kalau
   ukurannya dianggap belum berubah. Maka bingkainya dipanggil LANGSUNG, dua
   kali, sesudah peralihan mulai dan sesudah kira kira selesai. */
function segarkanBingkai() {
  const sekali = () => { try { map.invalidateSize(); bingkaiUlang?.(); } catch (e) { /* peta belum siap */ } };
  setTimeout(sekali, 200);
  setTimeout(sekali, 700);
}

document.addEventListener("fullscreenchange", () => {
  if (!document.fullscreenElement && immersive) {   // keluar via ESC → sinkron
    immersive = false;
    $("stage")?.classList.remove("immersive");
    setFsIcon();
  }
  segarkanBingkai();
});

// Kartu Tentang (modal)



// ================= SEARCH KOTA/KABUPATEN =================
function normCari(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/\bkab\.?\s+/g, "kabupaten ")
    .replace(/\bkep\.?\s+/g, "kepulauan ")
    .replace(/\s+/g, " ")
    .trim();
}
function stripPrefixKota(s) {
  return String(s || "")
    .replace(/^(Kabupaten|Kab\.|Kota)(\s+Administrasi)?\s+/i, "")
    .toLowerCase()
    .trim();
}

let places = null, placesLoading = null;
async function loadPlaces() {
  if (places) return places;
  if (!placesLoading) {
    placesLoading = (async () => {
      // Khusus pencarian wilayah Sumatera Barat saja (ambil dari KAB_KOTA_SUMBAR).
      const arr = typeof KAB_KOTA_SUMBAR !== "undefined"
        ? KAB_KOTA_SUMBAR.map(([n, lat, lon]) => ({
            n: n
              .replace(/^Kab\.\s+/, "Kabupaten ")
              .replace(/\bKep\.\s+/, "Kepulauan "),
            lat,
            lon,
          }))
        : [];
      const punyaCap = typeof PROV_CAPITALS !== "undefined";
      places = arr.map((p) => {
        const tier = punyaCap && PROV_CAPITALS.has(p.n)
          ? 0
          : (p.n.startsWith("Kota") ? 1 : 2);
        const minZoom = tier === 0 ? 0 : (tier === 1 ? 5.5 : 6.5);
        return {
          n: p.n,
          lat: p.lat,
          lon: p.lon,
          tier,
          minZoom,
          b: stripPrefixKota(p.n),
          f: normCari(p.n),
        };
      });
      return places;
    })();
  }
  return placesLoading;
}
function renderSearch(q) {
  const box = $("search-results"), sbox = $("search-box");
  if (!box) return;
  const qn = normCari(q);
  if (!qn || !places || !places.length) {
    box.innerHTML = "";
    sbox?.classList.remove("open");
    return;
  }
  const exact = [], pre = [], sub = [];
  for (const p of places) {
    if (p.f === qn || p.b === qn) exact.push(p);
    else if (p.b.startsWith(qn) || p.f.startsWith(qn)) pre.push(p);
    else if (p.b.includes(qn) || p.f.includes(qn)) sub.push(p);
  }
  const res = exact.concat(pre, sub).slice(0, 12);
  box.innerHTML = res.length
    ? res.map((p) =>
        `<div class="search-item" data-lat="${p.lat}" data-lon="${p.lon}">${escHtml(p.n)}</div>`
      ).join("")
    : '<div class="search-empty">Tak ada hasil</div>';
  sbox?.classList.add("open");
}

function pickPlace(lat, lon, name) {
  const zTarget = Math.min(10, map.getMaxZoom());
  map.flyTo([lat, lon], zTarget, { animate: true, duration: 0.9 });
  const sin = $("search-input"), box = $("search-results");
  if (sin && name) sin.value = name;
  if (box) box.innerHTML = "";
  $("search-box")?.classList.remove("open");
}
// ================= LABEL & IKON KONDISI PER KOTA =================
// Kondisi cuaca titik dari hujan (mm/jam) + tutupan awan (%). sev = prioritas
// declutter (cuaca lebih parah menang saat berdesakan).


// Index waktu point_data terdekat dengan frame yang sedang ditampilkan.
const currentTimeIndex = (pd) => timeIndexOf(pd.meta.times);
function timeIndexOf(times) {
  const vt = frames[current] && frames[current].valid_time;
  if (!vt) return 0;
  const target = new Date(vt).getTime();
  let bi = 0, bd = Infinity;
  for (let i = 0; i < times.length; i++) {
    const d = Math.abs(new Date(times[i]).getTime() - target);
    if (d < bd) { bd = d; bi = i; }
  }
  return bi;
}

/* ================= ALARM HUJAN =================
   4 Oktober 2026, diminta user. Tanda berdenyut di kota yang SEKARANG kering
   tapi akan kena hujan di sisa waktu model.

   TIDAK ADA PERMINTAAN JARINGAN BARU. city_data.json sudah diunduh sejak awal
   untuk label kota, dan di dalamnya hujan 514 tempat untuk SELURUH langkah
   waktu, bukan cuma langkah yang sedang tampil. Jadi alarm ini cuma membaca
   ulang yang sudah ada di memori.

   PATOKANNYA JAM DINDING, bukan posisi slider, diminta user. Itu penting.
   Kalau ikut slider, alarmnya berubah tiap orang menggeser waktu, dan
   sesuatu yang berubah waktu digeser bukan alarm.

   JENDELANYA SELURUH SISA HORIZON MODEL, bukan angka tetap. GFS sampai 72 jam
   dengan langkah 3 jam, WRF sampai 42 jam dengan langkah 1 jam, dan kalau
   backend mengubah jangkauannya alarm ini ikut sendiri. Juga diminta user.

   AMBANGNYA DINAIKKAN JADI 5 mm, 19 Oktober 2026, diminta pemilik.

   Dengan 0,5 mm dan jendela penuh, yang berdenyut 24,5 persen kota di GFS
   dan 35,4 persen di WRF. Itu memang terlalu ramai, dan 0,5 mm itu rintik
   yang tidak membuat siapa pun mengubah rencana. Di 5 mm yang tersisa hujan
   yang betul betul terasa, dan alarmnya kembali berarti.

   SENGAJA TIDAK LAGI SAMA dengan cityCondition. Ikon kondisi kota memang
   harus menyebut rintik sebagai hujan, sebab dia menggambarkan cuaca.
   Alarm tidak, dia menyuruh orang bersiap. */
var ALARM_AMBANG = 5;   // mm, batas hujan yang pantas diberi alarm
/* Bisa dimatikan, pola yang sama dengan Siklon, ITCZ, dan Fenomena.
   Menyala sejak awal, sebab ini alarm, tapi tiap lapisan di app ini punya
   saklarnya sendiri dan yang satu ini tidak boleh jadi kekecualian.
   Dengan seperempat sampai sepertiga kota berdenyut, orang yang sedang
   membaca hal lain harus punya cara mematikannya. */
let alarmOn = true;

/* PATOKANNYA FRAME YANG SEDANG TAMPIL, bukan jam dinding.
   Diputuskan 4 Oktober sore, menggantikan keputusan pagi harinya.

   Alasannya bukan berubah pikiran. Yang diminta sekarang gelembungnya
   BERGANTI KEADAAN waktu slider sampai di jam hujannya, dan itu mustahil
   kalau patokannya jam dinding.

   Syarat "patokan jam dinding" TETAP TERPENUHI, dan ini bukan akal akalan.
   App ini membuka slidernya di nearestNowIndex(), frame terdekat dengan jam
   sekarang. Jadi waktu halaman dibuka, slider dan jam dinding memang sama,
   dan alarmnya bekerja sebagai alarm. Begitu orang menggeser waktu dia
   berubah jadi alat jelajah, dan itu memang yang diminta.
   Ikut slider juga membuatnya sinkron dengan SELURUH isi peta lain. Gelembung
   yang ikut jam dinding sendirian akan jadi satu satunya benda yang bercerita
   soal waktu yang berbeda dari yang sedang digambar. */


/* Garis tengah gelembung, piksel. Luasnya yang sebanding dengan angkanya,
   bukan garis tengahnya, jadi akarnya diambil. Itu aturan baku peta
   gelembung, sebab mata membaca LUAS bukan lebar.

   DOMAINNYA DIPATOK 0,5 sampai 20 mm, TIDAK ikut sebaran data. Diukur,
   puncak GFS cuma sampai 3,4 mm sedangkan WRF sampai 41,9 mm. Kalau
   skalanya ikut data masing masing, gelembung sebesar itu akan berarti
   3 mm di satu model dan 40 mm di model lain, dan itu bohong.
   Angka 0,5, 10, dan 20 itu ambang yang sama dengan cityCondition, jadi
   gelembung sebesar separuh kira kira berarti "hujan lebat". */
/* 16 dan 34, bukan 12 dan 30. Yang terkecil pun harus langsung terlihat,
   dan di 12 px gelembung hujan ringan nyaris hilang di antara ikon kota. */
var ALARM_MIN = 16, ALARM_MAKS = 34, ALARM_PUNCAK = 20;


/* Tandanya. Kelasnya ikut SEBERAPA DEKAT, bukan seberapa deras, sebab yang
   paling berguna dari alarm itu waktunya. Deras sudah diwakili ikon kotanya
   nanti waktu hujannya tiba. */

/* Jam dibulatkan jadi kalimat, bukan angka telanjang. "0 jam lagi" itu
   membingungkan, dan "2,7 jam" bukan cara orang bicara. */

/* Jam saja tanpa tanggal, "16:00 WIB". Kartunya sempit dan tanggalnya sudah
   kelihatan di bilah waktu di bawah peta. */


/* Kartu kecil waktu gelembungnya disorot. SELURUHNYA CSS, tidak ada satu pun
   pendengar kejadian. Kota digambar ulang tiap peta digeser dan tiap waktu
   diganti, jadi pendengar yang dipasang per gelembung harus dilepas lagi tiap
   kali, dan yang lupa dilepas menumpuk diam diam.

   Atribut title SENGAJA TIDAK DIPAKAI. Tooltip bawaan peramban terlambat
   sekitar sedetik, tidak bisa diberi gaya, dan tidak bisa memuat tata letak. */


// Tempatkan ikon kota: filter tier×zoom + dalam layar, urut prioritas, lalu
// GREEDY anti-tabrakan piksel → hanya yang tak overlap yang digambar. Efeknya
// zoom-out = ibukota provinsi saja; makin zoom-in makin banyak kota/kabupaten.
// ---- Sumber nilai label kota ----
// SENGAJA bukan point_data.bin.gz. Diukur 12 Okt 2026, berkas itu 22,5 MB di
// GFS dan 47,2 MB di WRF, seluruh kisi untuk semua jam dan semua variabel,
// padahal label cuma butuh 514 titik. city_data.json sudah disampel di
// backend, dan ber-Brotli dia cuma 118 KB di GFS dan 253 KB di WRF.
//
// Berkas ini SEKARANG PUNYA TUGAS KEDUA. Isinya seluruh deret waktu 514
// kota, bukan cuma angka jam ini, jadi panel titik untuk kota bernama bisa
// digambar seketika dari sini tanpa menyentuh jaringan. Lihat deretKota.
let cityData = null, cityDataLoading = null, cityIndexByName = null;

// Satu nilai, sudah dikembalikan ke satuan aslinya.


// Satuan per parameter untuk label kota. Pakai SIMBOL, bukan kata.
// Derajat & persen menempel ke angka, sisanya diberi spasi (31°C, 88%, 12 kt).
const CITY_UNIT = {
  wind_surface: { u: "m/s", d: 1 },
  rain_surface: { u: "mm", d: 1 },
  rain_accum_surface: { u: "mm", d: 0 },
  temp_surface: { u: "\u00b0C", d: 0 },
};
const CITY_VAR = { wind_surface: "wind", rain_surface: "rain", temp_surface: "temp" };
// Nilai parameter aktif di satu kota. Rumusnya SENGAJA disamakan dengan chartSeries
// supaya angka di label dan angka di grafik panel titik tak pernah berbeda.


// Nama untuk DI PETA saja, biar label pendek. Judul panel titik & tooltip tetap
// memakai nama lengkap.
//
// Awalan "Kabupaten"/"Kota" dibuang, TAPI "Kota" dipertahankan kalau ada kabupaten
// bernama sama. Tanpa ini "Kota Bandung" dan "Kabupaten Bandung" sama sama jadi
// "Bandung", padahal wilayah dan angkanya berbeda. Ada 26 pasangan seperti itu.
let cityDupNames = null;
const cityBaseName = (n) => n.replace(/^(Kabupaten|Kota)(\s+Administrasi)?\s+/, "");


const escHtml = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");



// Legenda kecil kategori ikon (cermin cityCondition) — dibangun sekali.
const COND_LEGEND = [
  { icon: "sunny", cls: "cc-sunny", label: "Cerah" },
  { icon: "partly_cloudy_day", cls: "cc-pcloud", label: "Berawan" },
  { icon: "cloud", cls: "cc-cloud", label: "Mendung" },
  { icon: "rainy", cls: "cc-rain", label: "Hujan" },
  { icon: "rainy_heavy", cls: "cc-heavy", label: "Lebat" },
  { icon: "thunderstorm", cls: "cc-storm", label: "Sangat lebat" },
];


// Tombol "Kondisi" kini HANYA menyalakan ikon cuaca + legendanya. Label nama & nilai
// tak ikut mati, karena itu informasi parameter yang sedang dipilih, bukan kondisi.
// Sembunyikan/tampilkan panel Parameter + Model. Brand sengaja TETAP terlihat,
// jadi identitas dan tombol Tentang tak ikut hilang.
function togglePanels() {
  const col = document.querySelector("#ui .col:not(.items-end)");
  const btn = $("panel-toggle");
  if (!col || !btn) return;
  const tutup = col.classList.toggle("panels-hidden");
  const ic = btn.querySelector(".material-symbols-outlined");
  if (ic) ic.textContent = tutup ? "chevron_right" : "chevron_left";
  const label = tutup ? "Tampilkan panel" : "Sembunyikan panel";
  btn.setAttribute("aria-label", label);
  btn.title = label;
}



// Label kota selalu ada sejak peta dibuka. point_data SEKARANG BETUL BETUL
// dimuat di latar, lihat prefetchTitik. Dulu kalimat ini bohong, pemuatannya
// malas dan baru mulai waktu orang mengklik. Jadi peta
// tetap bisa dipakai selagi berkasnya turun; labelnya menyusul saat sudah siap.


// ================= SIKLON (indikasi model GFS) =================

// Warna ikut TINGKAT: Siklon Lintang Tinggi (UNGU), Siklon Tropis (MERAH),
// Bibit Siklon (ORANYE), Sirkulasi Siklonik (HIJAU TUA). Kunci legenda identifikasi.




// ================= ZONA ITCZ (indikasi model GFS) =================
// Sabuk pertemuan angin pasat dua belahan bumi → banyak awan & hujan. Digambar
// sebagai PITA zona (konvergensi kuat) + GARIS sumbu. Hanya untuk jam prakiraan
// run aktif (0..72 jam); waktu lampau tak punya data (konsisten dgn siklon).
const ITCZ_COLOR = "#ff2ea6";   // magenta terang — kontras di semua warna heatmap



/* Gambar ITCZ DIPISAH dari toggle-nya 13 Oktober 2026, sebab sekarang ada
   dua peta yang menggambarnya, peta utama dan peta sisipan di panel titik.
   pane boleh kosong untuk peta yang tidak punya pane khusus. */



/* ================= STASIUN RADIOSONDE, PENANDA PETA =================
   Pola tombolnya sama persis dengan ITCZ dan Siklon, lihat toggleItcz().
   Bedanya datanya DIPATOK, tidak ada berkas yang diambil, jadi tidak perlu
   masuk FITUR_BERKAS dan tombolnya tidak pernah redup.

   Ikonnya digambar SVG di sini, bukan ligature Material, sebab bentuk balon
   di dalam bola bergaris bujur lintang itu tidak ada di set manapun. */
let sondeOn = false, sondeGroup = null;
const IKON_SONDE = `<svg viewBox="0 0 28 28" width="32" height="32" aria-hidden="true">
  <circle cx="14" cy="14" r="12.4" fill="#1679AB" stroke="#ffffff" stroke-width="1.7"/>
  <g stroke="#ffffff" stroke-opacity=".55" stroke-width=".9" fill="none">
    <path d="M1.9 14h24.2"/><ellipse cx="14" cy="14" rx="5.6" ry="12.4"/>
  </g>
  <path d="M14 5.6c2.3 0 4.1 1.8 4.1 4.1 0 2.1-1.6 3.7-2.7 4.5h-2.8C11.5 13.4 9.9 11.8 9.9 9.7 9.9 7.4 11.7 5.6 14 5.6z"
        fill="#F2F7FB" stroke="#074173" stroke-width="1" stroke-linejoin="round"/>
  <path d="M13.3 14.4 14 17.2M14.7 14.4 14 17.2" stroke="#074173" stroke-width=".9"/>
  <circle cx="14" cy="18.3" r="1.7" fill="#C5FF95" stroke="#074173" stroke-width=".9"/>
</svg>`;


// ================= MJO (Madden-Julian Oscillation) =================
//
// Dua sumber, dan frontend memakai yang terbaik yang tersedia.
//
// 1. `mjo.json` dari backend. Ini yang BENAR. Indeks RMM dihitung mengikuti
//    Wheeler dan Hendon 2004, dan resep itu WAJIB memakai data SELURUH bujur
//    bumi, sebab EOF-nya global. Backend punya GFS global, jadi dia bisa.
//    Kontrak berkasnya ditulis di UNTUK-TEMAN-mjo.md.
//
// 2. Kalau `mjo.json` belum ada, frontend menghitung AMPLOP LEMBAP sendiri
//    dari `profile.bin.gz` yang memang sudah diunduh untuk Skew-T.
//
// SOAL NAMA, ini penting. Yang dihitung sendiri di nomor 2 BUKAN RMM dan tidak
// boleh disebut RMM. Dia cuma letak selubung lembap di dalam kotak data kita,
// 62 sampai 180 BT. Dia tidak bisa membedakan MJO dari El Nino, monsun, atau
// gelombang Kelvin, sebab ketiganya hidup di kotak yang sama dan untuk
// memisahkannya perlu rentang waktu puluhan hari yang tidak kita punya.
// Karena itu banernya berganti kalimat menurut sumbernya, dan mode lokal
// menyebut dirinya "perkiraan", bukan indeks.
//
// KENAPA KELEMBAPAN, BUKAN ANGIN. Diuji 5 Oktober 2026 pada run GFS nyata.
// U200 ternyata timuran di 118 dari 119 bujur pada SEMUA langkah waktu, jadi
// tes baroklinik yang biasa dipakai tidak membedakan apa apa di sini. Pelacak
// puncak baratan U850 lompat 30 derajat dalam 6 jam, setara 120 derajat per
// hari, padahal MJO bergerak sekitar 5. Kelembapan lapis tengah jauh lebih
// tenang, goyangannya 0,74 derajat antar langkah, dan pusat amplop yang
// ditemukannya 85,5 BT cocok dengan keterangan BMKG hari itu bahwa MJO sedang
// melintasi Samudra Hindia sebelah barat Sumatra.
/* HIJAU NEON, diganti dari ungu 6 Oktober atas permintaan pemilik, dan
   angkanya mendukung. Palet kontur anomali membentang dari biru sampai merah
   dan TIDAK PUNYA HIJAU sama sekali, jadi hijau satu satunya hue yang tidak
   bertabrakan dengan datanya sendiri.
   Diukur jarak RGB ke warna palet TERDEKAT, makin jauh makin tidak mungkin
   tertukar. Hijau ini 212, sedangkan ungu lama cuma 92, sebab ungu duduk
   dekat ujung biru paletnya sendiri. Itu sebabnya ungu tenggelam.
   Magenta tidak dipakai, itu milik ITCZ. */
const MJO_COLOR = "#39ff14";
const MJO_LINTANG = 17;         // pita digambar 17 LS sampai 17 LU
const MJO_HALUS = 15;           // penghalusan, derajat bujur
const MJO_K_SD = 0.6;           // ambang = rata rata + k x simpangan baku
const MJO_LEBAR_MIN = 60;       // domain lebih sempit dari ini, mode lokal MATI

let mjoOn = false;
let mjo = null, mjoLoading = null, mjoGroup = null;
let mjoBase = null;   // folder yang akhirnya memuat mjo.json, untuk lencana sumber
let mjoLokal = null;            // hasil hitung sendiri, per model, dihitung sekali
let mjoSibuk = false;

/* FOLDER MODEL GLOBAL, dipakai berkas yang isinya BUKAN keluaran model yang
   sedang dilihat. 13 Oktober 2026.

   MJO dan AUSMI itu indeks global. RMM dihitung dari OLR dan angin analisis,
   AUSMI dari rerata kotak u850 di 110 sampai 130 BT, dan dua duanya tidak
   berubah gara gara peta yang sedang dibuka WRF atau GFS. Backend cuma
   menaruhnya di folder GFS, jadi waktu orang membuka WRF panel MJO dan AUSMI
   berbunyi "belum ada" padahal datanya ada di sebelah.

   Yang TIDAK ikut aturan ini, ITCZ dan siklon. Dua duanya memang dihitung
   dari medan model yang sedang dilihat, jadi versi WRF-nya berbeda dengan
   versi GFS dan memang harus dibaca dari foldernya sendiri. */
function basisGlobal() {
  const m = MODELS[MODEL_GLOBAL];
  return m && m.base ? m.base : DATA_BASE;
}


const mjoPunyaIndeks = () => !!(mjo && !mjo.kosong && mjo.indeks);
const mjoPunyaAmplop = () => !!(mjo && !mjo.kosong && Array.isArray(mjo.amplop) && mjo.amplop.length);

/* Amplop lembap dari satu profil RH per bujur.
   Ambangnya ADAPTIF, rata rata ditambah 0,6 simpangan baku dari bujur yang ada,
   bukan angka tetap. Ambang tetap akan gagal total di dua arah. Tahun El Nino
   kuat seluruh kotak kita bisa kering sehingga tidak ada yang lewat ambang, dan
   di puncak musim hujan semuanya lewat sehingga amplopnya selebar layar.
   Yang ditanya memang pertanyaan relatif, di mana yang paling lembap SEKARANG,
   dan itu tidak butuh iklim acuan yang memang tidak kita punya. */


/* RH lapis tengah 500 sampai 800 hPa, dirata ratakan 10 LS sampai 10 LU,
   satu nilai per bujur, untuk tiap langkah waktu profil. */


/* Mode lokal cuma masuk akal kalau kotak datanya LEBAR. Selubung MJO sendiri
   lebarnya 30 sampai 40 derajat bujur, jadi di domain WRF yang cuma menutupi
   Indonesia, amplopnya pasti menyentuh kedua tepi dan angkanya tidak berarti
   apa apa. Lebih baik fiturnya diam dan bilang belum ada datanya. */


/* Selalu mengembalikan DAFTAR amplop, walau isinya satu. Backend boleh
   mengirim satu objek per waktu atau daftar, dua duanya diterima. */


/* PENGHALUS KOTAK ANOMALI.
   Tiga layer anomali dirender backend dari kisi 1 DERAJAT, sedangkan layer
   lain dari 0,25 derajat. Caranya sama, resolusinya yang 4 kali lebih kasar,
   jadi selnya 4 kali lebih besar di layar dan terbaca sebagai kotak kotak.

   Yang benar benar membereskannya cuma backend, dengan merender anomali di
   kisi yang sama dengan layer lain. Sambil menunggu itu, panenya diberi blur
   seukuran separuh sel, dan hasilnya sudah jauh lebih enak dilihat.

   BLUR DIPASANG DI PANE, bukan di elemen gambarnya. Elemen gambar diganti
   tiap frame berubah, jadi gaya yang ditempel di situ hilang tiap slider
   digeser. Pane-nya tetap. Pane ini isinya cuma heatmap, partikel angin ada
   di lapisan sendiri, jadi tidak ada yang ikut buram.

   Radiusnya IKUT ZOOM. Blur piksel tetap akan terlalu kuat waktu dizoom jauh
   dan tidak terasa waktu dizoom dekat, sebab yang mau dihaluskan itu sel
   data, bukan piksel layar. */
const ANOM_LAYER = ["olr_anom", "u850_anom", "u200_anom"];
const ANOM_SEL_DERAJAT = 1.0;      // kerapatan kisi anomali dari backend


/* ZONA FASE MJO DI PETA.
   Menggantikan pita amplop lembap yang dulu dipakai waktu indeks belum ada.
   Sekarang indeksnya ada, jadi yang digambar bukan tebakan letak selubung
   lagi, melainkan GEOGRAFI FASE yang memang sudah baku.

   Susunannya mengikuti oktagon persis. Empat zona, tiap zona dua fase, jadi
   delapan fase. Nama zonanya sama dengan empat sisi oktagon, supaya orang
   yang melihat kartu lalu melihat peta tidak perlu menerjemahkan apa apa.

   TIDAK SEMUA ZONA BISA TERGAMBAR, dan itu disengaja. Domain kita 62 sampai
   180 BT, sedangkan fase 8 dan 1 ada di belahan barat bumi. Yang di luar
   dilewati, yang terpotong digambar sampai batas domain saja dan ditandai.

   Batas bujurnya patokan lazim di makalah MJO. Angkanya memang tidak tunggal
   di literatur, beda penulis beda sedikit, jadi ini dipatok di sini supaya
   peta dan kartu tidak pernah bercerita beda. */
/* TIAP ZONA WARNA SENDIRI, diminta pemilik. Ini sebenarnya jalan keluar yang
   benar, dan dua percobaan sebelumnya gagal karena salah menargetkan.
   Yang perlu kontras BUKAN zona lawan data di bawahnya, melainkan ZONA LAWAN
   ZONA. Mata membaca batasnya, bukan warna mutlaknya. Jadi satu warna untuk
   semua zona memang mustahil terbaca berapa pun alfanya, sedangkan tiga warna
   berbeda langsung terbaca walau masing masing bercampur dengan datanya.
   Hue-nya dijauhkan satu sama lain, hijau, ungu, oranye, toska. */
const MJO_ZONA = [
  { nama: "Samudra Hindia", warna: "#39ff14", teks: "#15611a",
    fase: [[2, 50, 72.5], [3, 72.5, 95]] },
  { nama: "Benua Maritim",  warna: "#b14cff", teks: "#5a1a94",
    fase: [[4, 95, 120], [5, 120, 145]] },
  { nama: "Pasifik barat",  warna: "#ff9500", teks: "#8a4a00",
    fase: [[6, 145, 167.5], [7, 167.5, 190]] },
  { nama: "Belahan barat",  warna: "#00c8ff", teks: "#00506b",
    fase: [[8, 190, 300], [1, 300, 410]] },
];
const ZONA_LINTANG = 17;

/* BUJUR SEBUAH TITIK MASUK FASE MJO YANG MANA. 13 Oktober 2026.

   Dipakai menandai juring di oktagon panel titik. Patokannya MJO_ZONA di
   atas, daftar yang sama yang mewarnai zona di peta, jadi juring yang
   merah di oktagon dan zona yang menyala di peta TIDAK MUNGKIN berbeda.

   Rentangnya ditulis 50 sampai 410 derajat, jadi bujur negatif atau yang
   sudah lewat 180 digeser dulu ke jendela itu. */


/* Kotak data kita, dipakai memotong zona yang menjulur keluar. Diambil dari
   katalog kalau ada, bukan dipatok, sebab domain backend pernah berubah. */






/* OKTAGON RMM. Sumbu datar RMM1, sumbu tegak RMM2, lingkaran satuan di
   tengah. Titiknya berputar BERLAWANAN arah jarum jam, dan putaran itulah
   yang mewakili perjalanan MJO ke timur.
   Sektor fase p membentang dari sudut ((p+3)*45) derajat selebar 45 derajat,
   jadi fase 5 mulai di 0 derajat. Itu tata letak baku, bukan pilihan kami,
   supaya diagram ini bisa diadu langsung dengan punya BMKG maupun BoM. */
const MJO_WILAYAH = {
  1: "Belahan barat dan Afrika", 2: "Samudra Hindia barat", 3: "Samudra Hindia timur",
  4: "Benua Maritim barat", 5: "Benua Maritim timur", 6: "Pasifik barat",
  7: "Pasifik tengah", 8: "Belahan barat",
};
/* Fase 8 dan 1 ada di belahan barat bumi, DI LUAR domain bujur yang dikirim
   backend. Keduanya bersebelahan dan bersama sama membentuk satu juring 90
   derajat di sisi kiri oktagon, jadi pudarannya satu blok utuh, bukan dua
   tambalan terpisah. Dipudarkan, BUKAN dihapus. Fasenya tetap ada di alam,
   yang tidak ada cuma pantauan kita, dan dua hal itu berbeda. */
const MJO_LUAR_DOMAIN = [8, 1];

/* Tiga layer anomali yang jadi kontur peta. Mereka DISENGAJA tidak masuk
   daftar parameter di sidebar, sebab mereka milik fitur MJO, bukan cuaca
   sehari hari. Daftar parameter ditulis tangan di index.html jadi mereka
   memang tidak akan muncul di sana dengan sendirinya.
   Tombolnya memakai kelas .layer-btn dan atribut data-layer yang sama dengan
   tombol parameter, jadi seluruh mesin yang sudah ada ikut terpakai, mulai
   dari pemasangan pendengar klik, penyelarasan kelas active, sampai legenda.
   Tidak ada jalur kedua yang harus dirawat. */
const MJO_ANOM = [
  { kunci: "olr_anom", nama: "OLR", tip: "Anomali radiasi gelombang panjang ke angkasa. Negatif berarti awan konveksi dalam, itu inti MJO" },
  { kunci: "u850_anom", nama: "U850", tip: "Anomali angin zonal 850 hPa. Positif berarti baratan" },
  { kunci: "u200_anom", nama: "U200", tip: "Anomali angin zonal 200 hPa. Positif berarti baratan" },
];

/* Baris tombol anomali disembunyikan seluruhnya kalau backend belum mengirim
   satu pun layernya. Tombol mati yang tetap terlihat mengundang orang
   mengkliknya lalu kecewa, aturan yang sama dipakai untuk Skew-T. */


// Kalimat sederhana untuk pembaca yang tidak memakai nomor fase.
const MJO_TAHAP = [
  { nama: "Mendekat", fase: [2, 3] },
  { nama: "Di atas kita", fase: [4, 5] },
  { nama: "Menjauh", fase: [6, 7] },
  { nama: "Jauh", fase: [8, 1] },
];

/* Tata letaknya MENIRU diagram resmi BoM, diminta pemilik, supaya orang yang
   sudah biasa membaca punya BoM atau BMKG tidak perlu belajar lagi. Kotak
   bersumbu -4 sampai 4, empat garis putus menyilang di tengah, lingkaran
   satuan, nomor fase besar di pojok tiap juring, dan nama wilayah di empat
   sisi. Yang diganti cuma paletnya, jadi palet kita. */
/* faseTitik DITAMBAHKAN 13 Oktober 2026, dipakai panel titik di bawah.
   Panel keterangan MJO memanggil tanpa argumen ketiga dan gambarnya tidak
   berubah sedikit pun. */




/* Diagramnya 329 px tinggi dan panelnya dipatok 560, jadi berapa pun dia
   ditaruh dia tidak akan muat utuh bersama baris fitur di atasnya. Daripada
   mengecilkan diagramnya sampai labelnya berdesakan, panelnya yang digulir
   sendiri begitu MJO dinyalakan. Digulir langsung tanpa animasi, dan dihitung
   dari selisih rect supaya tidak bergantung offsetParent. */




// ================= HOVMOLLER, SUBFITUR MJO =================
//
// Sumbu datar BUJUR, sumbu tegak WAKTU, waktu mengalir ke BAWAH. Dengan tata
// letak itu, gejala yang merambat ke timur muncul sebagai garis miring dari
// kiri atas ke kanan bawah, dan kemiringannya itulah kecepatan rambatnya.
// MJO mestinya sekitar 5 derajat bujur per hari.
//
// INI SATU SATUNYA TAMPILAN YANG BISA MEMBUKTIKAN PERAMBATAN. Peta cuma
// menunjukkan keadaan satu waktu, dan 72 jam prakiraan itu cuma 4 persen dari
// satu putaran MJO yang 30 sampai 60 hari. Hovmoller butuh PULUHAN HARI KE
// BELAKANG, dan itu cuma bisa datang dari backend. Frontend tidak menghitung
// apa apa di sini, dia cuma menggambar.
let hovParam = "olr_anom";

const hovPunya = () => !!(mjo && !mjo.kosong && mjo.hovmoller
  && Array.isArray(mjo.hovmoller.lon) && Array.isArray(mjo.hovmoller.waktu));

/* Palet dan batasnya diambil dari LEGENDS layer anomali yang sama, BUKAN
   palet sendiri. Kalau Hovmoller punya palet sendiri, satu nilai akan
   berwarna dua macam di dua tempat dan itu menyesatkan. */
/* HOVMOLLER MEMAKAI SKALANYA SENDIRI, dan sengaja TIDAK ikut legenda peta.
   Di peta, angin ditampilkan satu sisi saja, baratan untuk 850 dan timuran
   untuk 200, sebab di sana yang dicari letak pusat konveksinya.
   Di Hovmoller yang dicari RAMBATANNYA, dan rambatan itu terbaca dari pita
   positif dan negatif yang berselang seling miring ke kanan bawah. Satu sisi
   saja akan menghapus separuh polanya, justru di tampilan yang seluruh
   gunanya memperlihatkan pola itu.
   Jadi ketiganya memakai palet dua sisi yang sama dengan OLR. Diminta
   pemilik, dan memang begitu yang benar. */
const HOV_SKALA_DEF = {
};



const HOV_KUNCI = { olr_anom: "olr", u850_anom: "u850", u200_anom: "u200" };

/* GARIS KONTUR, marching squares.
   Tanpa ini plotnya cuma bidang berwarna, dan yang membuat plot GrADS
   terlihat seperti GrADS justru garisnya. Garis juga mengerjakan hal yang
   tidak bisa dikerjakan warna, yaitu memberi tahu pembaca di mana persisnya
   satu nilai berada, bukan cuma pita mana yang dia tempati.

   Ruasnya DISAMBUNG jadi rantai, bukan digambar satu satu. Bukan kemewahan,
   garis negatif digambar putus putus dan pola putusnya mulai ulang di tiap
   subjalur. Ruas pendek yang berdiri sendiri akan jadi deret titik yang
   jaraknya tidak keruan, bukan garis putus putus. */


/* Sambung ruas jadi rantai. Titik yang sama dikenali lewat kunci bulat,
   sebab dua ruas bertetangga menghitung titik temu yang sama dari sel yang
   berbeda dan hasilnya bisa beda di digit terakhir. */












// ================= ISOBAR (garis tekanan) =================
// Otomatis muncul HANYA di layer Tekanan (tanpa tombol): garis kontur PRMSL
// tiap 4 hPa + penanda pusat tekanan Tinggi (H) / Rendah (L). Melengkapi heatmap
// jadi peta tekanan gaya klasik. Hanya jam prakiraan run aktif (0..72 jam).
// Warna isobar MENGIKUTI palet tekanan (dari legenda) pada nilai hPa garis itu,
// lalu digelapkan ("lebih tua") agar kontras; dipadu halo putih supaya terbaca
// di zona terang (~1013) maupun gelap (biru/oranye).
const _PRESS_STOPS = [];
const _hex2rgb = (h) => { h = h.replace("#", ""); return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]; };
const _rgb2hex = (r, g, b) => "#" + [r, g, b].map((x) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, "0")).join("");


// Warna isobar: ambil HUE dari palet tekanan pd nilai hPa garis, tapi paksa
// saturasi cukup & kecerahan medium (0.40) → jelas berwarna spt palet, "lebih
// tua" tanpa jadi hitam; zona pucat (~1013) pun tampil sbg warna, bukan abu.



// Tampilkan/lepas isobar sesuai layer aktif (dipanggil saat ganti layer).


// ================= MONSUN (indikasi model GFS) =================
// Status monsun (badge) + ARUS AMBER beranimasi = angin rata-rata musiman lewat
// leaflet-velocity (warna amber, partikel lebih tebal & jarang → beda dari angin
// putih sesaat). Medan rata-rata bersifat statik (tak ikut slider).

// Warna arus & banner mengikuti MONSUN DOMINAN (dari data): Australia=amber,
// Asia=biru, Peralihan=hijau. Gradasi satu rona → partikel jelas berwarna.
const MON_AMBER = ["#ffe0a3", "#ffc760", "#ffb020", "#f59e0b", "#e07b00"];
const MON_BLUE = ["#a9c6f5", "#6f9ae6", "#3f6fce", "#2650a8", "#173b7d"];
const MON_GREEN = ["#c3e8ae", "#8fd06b", "#5cb63f", "#3f9330", "#2c6f24"];



// Borneo Vortex: swirl partikel TEAL (medan angin kotak Kalimantan → berpilin sendiri)
// + ikon pusaran di pusat. HANYA saat vorteks terdeteksi (musim DJF).


// Panel FENOMENA: daftar semua fenomena + status. Dot HIJAU NEON = sedang terjadi,
// MERAH = belum; baris tak-aktif diredupkan (kelas ph-off).

// Terapkan keadaan tiga fenomena. Dipanggil tombol HP (satu satu) maupun
// tombol desktop #mon-toggle (ketiganya sekaligus). Cold Surge sengaja tak
// punya lapisan peta, karena BMKG-pun tak menggambarnya; yang ada cuma status,
// jadi tombolnya hanya memunculkan barisnya di kotak keterangan.





// ---- Skeleton loading ---------------------------------------------------
function hideSkeleton() {
  const s = $("skeleton");
  if (!s || s.classList.contains("hide")) return;
  s.classList.add("hide");                 // fade-out (transition CSS)
  setTimeout(() => s.remove(), 480);
}
// Tampilkan pesan (error/diagnosa) di kotak #loading & lepas skeleton.
function showLoadMsg(msg, asHtml) {
  const el = $("loading");
  if (el) { el[asHtml ? "innerHTML" : "textContent"] = msg; el.style.display = "block"; }
  hideSkeleton();
}
/* Belum ada data sama sekali. Peta, basemap, dan seluruh kerangka tetap jalan,
   sebab map dibuat di ruang lingkup modul jauh sebelum init(). Yang kosong cuma
   lapisannya. Tombol layer aman ditekan, setLayer() sudah menjaga dengan
   `if (!catalog ...) return`.
   Pesannya sengaja menyebut PERINTAHNYA, bukan cuma bilang data tidak ada.
   Orang yang membuka salinan ini biasanya baru pertama kali melihatnya. */
function modeKosong() {
  /* Bilah bawah dan penyembunyi fitur model dipanggil DI SINI juga.
     Keduanya tidak bisa dipanggil sebelum katalog ditarik, sebab setupHP
     memakai const yang dideklarasikan jauh di bawah. Jadi jalur mode kosong
     harus memanggilnya sendiri, kalau tidak antarmuka HP-nya mati dan orang
     yang masuk ke model tanpa data terjebak tanpa bilah bawah. */
  try { setupHP(); terapkanFiturModel(); } catch (e) { console.warn("setel antarmuka:", e); }

  showLoadMsg(
    "<b>Belum ada data</b><br><br>" +
    "Petanya sudah jalan, tapi folder keluarannya masih kosong. " +
    "Itu memang titik berangkat template ini.<br><br>" +
    "Untuk mengisinya, jalankan dari akar repo:<br>" +
    "<b>python3 -m backend.pipeline.run</b><br><br>" +
    "Hasilnya mendarat di <b>frontend/data/output/</b>, lalu muat ulang halaman ini.",
    true);
  /* Lencana sumber ikut disetel di sini. Tanpa ini dia terpaku pada teks
     bawaan di HTML, sebab updateFreshness() cuma dipanggil di jalur yang
     katalognya berhasil ditarik. */
  try { updateFreshness(); } catch (e) { console.warn("lencana:", e); }

  /* Slider, legenda, dan chip parameter DISEMBUNYIKAN selama belum ada data.
     Tiganya cuma berarti kalau ada yang digambar. Dibiarkan tampil, chip
     menyebut sebuah parameter dan legenda memajang satuan, padahal petanya
     kosong, dan itu menjanjikan sesuatu yang belum ada. */
  var bawah = document.querySelector(".ui-bottom");
  if (bawah) bawah.style.display = "none";
  /* display, BUKAN atribut hidden. Chip ini bergaya display flex di CSS, dan
     flex mengalahkan hidden, jadi atributnya tidak berpengaruh apa apa. */
  var chip = $("par-badge");
  if (chip) chip.style.display = "none";
}

// Tunggu frame heatmap PERTAMA benar-benar tergambar sebelum skeleton dilepas,
// biar reveal-nya mulus (bukan peta kosong sekejap). Ada fallback timeout.
function whenHeatmapReady() {
  return new Promise((resolve) => {
    const img = speedLayer && speedLayer.getElement();
    if (!img || img.complete) return resolve();
    let done = false;
    const fin = () => { if (!done) { done = true; resolve(); } };
    img.addEventListener("load", fin, { once: true });
    img.addEventListener("error", fin, { once: true });
    setTimeout(fin, 1600);
  });
}

// ---- Init --------------------------------------------------------------
async function init() {
  // Diagnosa dini penyebab umum gagal-muat
  if (location.protocol === "file:") {
    showLoadMsg(
      "⚠️ Halaman dibuka via <b>file://</b> — browser memblokir pemuatan data.<br><br>" +
      "Buka lewat alamat server:<br><b>http://127.0.0.1:8000/frontend/index.html</b>", true);
    return;
  }
  if (typeof L === "undefined" || typeof L.velocityLayer !== "function") {
    showLoadMsg("⚠️ Library peta gagal dimuat (cek koneksi internet ke unpkg.com / CDN diblokir).");
    return;
  }
  /* ---- ANTARMUKA YANG TIDAK BUTUH DATA, disetel DULUAN ----

     Ketiganya dulu dijalankan SESUDAH katalog terbaca, dan itu bug. Jalur
     mode kosong keluar dari init lebih awal lewat `return`, jadi begitu
     sebuah model belum punya data, ketiganya tidak pernah jalan.

     Akibat terparahnya, dropdown MODEL tidak pernah tersambung. Orang yang
     masuk ke model yang datanya belum ada JADI TERJEBAK, tidak bisa memilih
     model lain dan tidak bisa kembali ke GFS. Satu satunya jalan keluar
     mengetik ulang alamatnya, dan tidak ada yang memberi tahu itu.

     Ketiganya memang tidak menyentuh katalog sama sekali, sudah diperiksa.
     setupModelSelect cuma membaca daftar MODELS, setupHP membangun bilah
     bawah dari tombol yang sudah ada di HTML, dan terapkanFiturModel cuma
     melihat model mana yang sedang dibuka. Jadi tidak ada alasan menunggu
     data untuk menjalankannya.

     setupLevelSelect TIDAK ikut dipindah, dia memang perlu katalog untuk
     tahu ada tidaknya data stratosfer. */
  /* CUMA dropdown MODEL yang dipanggil sedini ini, dan itu disengaja.

     setupHP dan terapkanFiturModel SEMPAT ikut dipindah ke sini, dan itu
     MERUSAK Atmosight sama sekali. setupHP memakai LB_SEKSI, sebuah const
     yang dideklarasikan ratusan baris di bawah, jadi memanggilnya sedini ini
     melempar ReferenceError, cannot access before initialization. Init mati
     di situ sebelum sempat menarik katalog, dan yang tampil layar memuat
     selamanya tanpa pesan galat apa pun.

     Jadi dua itu dikembalikan ke tempat semula, dan supaya jalur mode kosong
     tidak lagi menjebak, keduanya dipanggil juga dari modeKosong sebelum dia
     kembali. Lebih bertele tapi benar.

     setupModelSelect aman di sini, dia cuma membaca daftar MODELS yang sudah
     dideklarasikan di kepala berkas. */
  setupModelSelect();      // dropdown MODEL, WAJIB duluan supaya tidak terjebak
  setupArsipSelect();

  try {
    // MODE KOSONG. Salinan untuk ditinjau dan salinan yang baru dipasang di
    // server memang dikirim TANPA data model, sebab keluaran pipeline itu
    // ratusan MB dan tidak pantas masuk repo. Tanpa penjagaan ini yang muncul
    // pesan merah "Gagal memuat data", padahal tidak ada yang gagal, datanya
    // memang belum pernah dimasak. 404 dibedakan dari galat lain dengan
    // sengaja, sebab 500 atau JSON rusak itu memang kerusakan sungguhan.
    // ambilKatalog() memulangkan null cuma kalau SEMUA sumber menjawab 404.
    const catRes = await ambilKatalog();
    if (!catRes) { modeKosong(); return; }
    if (!catRes.ok) throw new Error(`catalog.json HTTP ${catRes.status} (${DATA_BASE}catalog.json)`);
    const cat = await catRes.json();
    catalog = cat;
    samakanResolusi(cat);            // "WRF - 9 km" -> ikut angka di model_label
    const avail = Object.keys(cat.layers || {});
    // Cadence sebenarnya, dari layer non-harian pertama yang punya >= 2 frame.
    for (const k of avail) {
      if (layerHarian(k)) continue;
      const fr = cat.layers[k].frames;
      if (fr && fr.length > 1) { hitungStepJam(fr.map((f) => f.valid_time)); break; }
    }
    if (!avail.length) throw new Error("catalog.json tidak punya layer");
    activeLayer = layerAwal(cat, avail);
    /* activeBase IKUT DISETEL di sini. Dulu tidak, dan nilainya tertinggal di
       bawaan "wind_surface" sampai orang mengklik tombol parameter pertama
       kalinya. Itu tidak kelihatan selama activeBase cuma dipakai menyalakan
       tombol, tapi sejak badge Parameter memakainya juga, badge-nya menulis
       "Angin" di peta yang sedang menampilkan Brightness Temperature. */
    activeBase = BASE_OF[activeLayer] || activeLayer;
    frames = cat.layers[activeLayer].frames;

    // Tiga kotak yang beda peran, jangan tertukar.
    //   bounds        domain data model (pusat sel). Dipakai panel titik.
    //   image_bounds  tepi sel, tempat heatmap ditempel. Kalau tak ada, pakai bounds.
    //   frame_bounds  kotak untuk bingkai, minZoom, dan kunci pan.
    // Backend mengirim frame_bounds CUMA untuk model berdomain terbatas, yaitu
    // WRF se-Indonesia. GFS tidak punya, jadi dia jatuh ke bounds dan bingkainya
    // tetap diturunkan dari VIEW_CORE seperti sebelumnya.
    const [dw, ds, de, dn] = cat.region.bounds;
    const [iw, is_, ie, iN] = cat.region.image_bounds || cat.region.bounds;
    const [fw, fs, fe, fn] = cat.region.frame_bounds || cat.region.bounds;
    dataBounds = L.latLngBounds([ds, dw], [dn, de]);
    imageBounds = L.latLngBounds([is_, iw], [iN, ie]);
    frameBounds = L.latLngBounds([fs, fw], [fn, fe]);
    ikutDomain = !!cat.region.frame_bounds;
    if (cat.region.view_core) {
      const [vw, vs, ve, vn] = cat.region.view_core;
      VIEW_CORE = L.latLngBounds([vs, vw], [vn, ve]);
    }
    // Batas zoom-in ikut kerapatan grid model, bukan angka mati 9.
    map.setMaxZoom(zoomMaksGrid(jarakSelDerajat(cat.region) || MODEL.dx));

    // Wire tombol layer: klik memilih varian sesuai LEVEL aktif (permukaan/strato).
    // Tombol tanpa data (atau diredupkan oleh level) diabaikan saat diklik.
    document.querySelectorAll(".layer-btn[data-layer]").forEach((btn) => {
      const key = btn.dataset.layer;
      if (cat.layers[key]) {
        btn.classList.remove("disabled");
        // Pilih variabel TIDAK menutup dropdown; hanya tombol panah "Parameter" yg menutup.
        btn.addEventListener("click", () => {
          if (btn.classList.contains("disabled")) return;   // diredupkan (mis. di strato)
          setPlay(false);          // ganti parameter selalu menghentikan putaran
          activeBase = key;
          setActiveLayer(resolveLayer(key));
        });
      } else {
        btn.classList.add("disabled");
      }
      btn.classList.toggle("active", key === activeLayer);
    });
    renderLegend(activeLayer);

    // Medan angin per-waktu — partikel dipakai di SEMUA layer (termasuk hujan).
    const windL = cat.layers["wind_surface"];
    if (windL) windL.frames.forEach((f) => { if (f.velocity_json) windVelByTime[f.valid_time] = f.velocity_json; });

    setupHP();               // bilah bawah + chip parameter + kotak keterangan (HP)
    // Dipanggil SESUDAH katalog mendarat dan sesudah bilah HP dibangun.
    // Dia yang menyembunyikan parameter yang tidak dipunyai sumber ini,
    // dan cermin tombol di bilah HP ikut berubah lewat pengamat kelas.
    terapkanFiturModel();    // sembunyikan parameter yang tak punya data

    // Bingkai tampilan = kotak inti (VIEW_CORE) yang diperlebar pada sumbu yang
    // perlu hingga RASIONYA sama dengan jendela desktop. Efeknya: seluruh wilayah
    // inti (India–Pasifik Barat, Cina Selatan–tengah Australia) mengisi layar
    // penuh, tanpa bar kosong dan tanpa terpotong; tepi domain data (yang lebih
    // luas) tak pernah terlihat. Dihitung ulang tiap kali jendela di-resize.
    function frameRegion() {
      /* DILEWATI kalau yang memicu resize itu panel titik buka tutup.

         map.on("resize", frameRegion) memasang ini di SETIAP perubahan
         ukuran, termasuk invalidateSize yang dipanggil ukurPanelBawah waktu
         kotak peta memendek. Akibatnya tiap kali panel naik, frameRegion
         menata ulang seluruh bingkai dan setView ke tengah domain, jadi
         peta yang baru saja terbang ke titiknya langsung ditarik balik.
         Terukur, zoom naik 4 ke 6 lalu balik dan titiknya meleset 733
         piksel. Yang dilaporkan pemilik, "zoom trs balik lagi zoom out".

         Resize dari JENDELA tetap diurus seperti biasa. */
      if (abaikanBingkai) return;
      const crs = map.options.crs;
      // Lepas dulu rem lama. getBoundsZoom() memotong hasilnya ke minZoom yang
      // sedang berlaku, jadi tanpa ini jendela yang DIKECILKAN tak pernah bisa
      // turun zoom lagi dan tepi bingkainya kepotong.
      map.setMinZoom(0);

      /* Model berdomain terbatas (WRF) membawa frame_bounds sendiri. Untuk dia
         bingkainya = SELURUH domain, bukan turunan VIEW_CORE.

         Argumen kedua `true` itu kuncinya. Tanpa dia Leaflet memberi zoom saat
         domain MUAT DI DALAM layar, dan sisa layar jadi pita alas kosong di
         atas-bawah. Dengan `true` yang diberi adalah zoom saat layar muat DI
         DALAM domain, jadi domain MENUTUPI layar dan tepi luarnya tak pernah
         kelihatan. Sumbu yang lebih sempit yang menentukan, di layar mendatar
         itu tingginya, dan bujurnya yang gantian kepotong sedikit.

         Dinding pan dipasang di tepi domain juga, jadi potongan itu bisa
         digeser tapi tak pernah bisa keluar domain. */
      if (ikutDomain) {
        const z = map.getBoundsZoom(frameBounds, true);
        map.setMinZoom(z);
        map.setMaxBounds(frameBounds);
        map.setView(frameBounds.getCenter(), z, { animate: false });
        return;
      }

      const sw = crs.project(VIEW_CORE.getSouthWest());
      const ne = crs.project(VIEW_CORE.getNorthEast());
      const cx = (sw.x + ne.x) / 2, cy = (sw.y + ne.y) / 2; // pusat (proyeksi Mercator)
      let halfW = Math.abs(ne.x - sw.x) / 2;
      let halfH = Math.abs(ne.y - sw.y) / 2;
      const size = map.getSize();
      const screenRatio = size.x / size.y;
      // Setengah-ukuran domain data GRIB. Bingkai tak boleh melewati ini di sumbu
      // mana pun, kalau lewat yang kelihatan cuma latar kosong di tepi.
      const dsw = crs.project(frameBounds.getSouthWest());
      const dne = crs.project(frameBounds.getNorthEast());
      const dataHalfW = Math.abs(dne.x - dsw.x) / 2;
      const dataHalfH = Math.abs(dne.y - dsw.y) / 2;
      if (screenRatio > halfW / halfH) {
        // Layar lebih lebar (mis. jendela browser yang tingginya termakan bilah
        // alamat) → perlebar bujur. TAPI jangan keluar domain data (lon 62-180E),
        // nanti tepi KIRI/KANAN kosong. Bila melebihi, KUNCI bujur ke domain data
        // & POTONG lintang: layar terisi penuh, zoom sedikit lebih dekat.
        halfW = halfH * screenRatio;
        if (halfW > dataHalfW) { halfW = dataHalfW; halfH = halfW / screenRatio; }
      } else {
        // Layar lebih tinggi (mis. HP potret) → kebalikannya. Pertinggi lintang,
        // tapi jangan keluar domain data (lat ±33), nanti tepi ATAS/BAWAH kosong.
        // Bila melebihi, KUNCI lintang & POTONG bujur: tampil strip vertikal.
        halfH = halfW / screenRatio;
        if (halfH > dataHalfH) { halfH = dataHalfH; halfW = halfH * screenRatio; }
      }
      const box = L.latLngBounds(
        crs.unproject(L.point(cx - halfW, cy - halfH)),
        crs.unproject(L.point(cx + halfW, cy + halfH))
      );
      // Kunci HANYA zoom-out pada tampilan awal (bingkai inti mengisi layar);
      // zoom-in dan geser tetap bebas di dalam domain data.
      const z = map.getBoundsZoom(box);      // zoom saat bingkai inti mengisi layar
      map.setMinZoom(z);                     // tak bisa zoom-out lebih jauh dari ini
      map.setMaxBounds(frameBounds);         // pan dibatasi domain data, bukan bingkai
      map.setView(crs.unproject(L.point(cx, cy)), z, { animate: false });
    }
    bingkaiUlang = frameRegion;   // dipanggil juga oleh tombol layar penuh
    frameRegion();
    map.on("resize", frameRegion);
    loadAdmin(); // batas negara + provinsi Indonesia (non-blocking)
    geoGroup = L.layerGroup([], { pane: "labels" }).addTo(map);
    refreshGeoLabels();   // nama negara & laut (pengganti label CARTO)

    // Wiring UI dibuat tahan-null: elemen dekoratif yang hilang (mis. cache
    // index.html lama) tak boleh menggagalkan pemuatan peta & data.
    const slider = $("time-slider");
    if (slider) {
      slider.max = String(frames.length - 1);
      slider.addEventListener("input", (ev) => {
        /* Menyeret selalu menghentikan putaran, bukan membaliknya. Dengan
           toggle lama, satu keadaan yang tidak sepakat membuat seretan
           justru MENYALAKAN putaran lalu tombol main mematikannya lagi,
           dan orang melihat slider yang tidak mau jalan. */
        setPlay(false);
        showFrame(parseInt(ev.target.value, 10));
      });
    }
    $("panel-toggle")?.addEventListener("click", togglePanels);
    $("play-btn")?.addEventListener("click", togglePlay);
    buildTicks(); // label tanggal/jam WIB di bawah slider

    // Tombol zoom neubrutalist → kontrol peta
    $("zoom-in")?.addEventListener("click", () => map.zoomIn());
    $("zoom-out")?.addEventListener("click", () => map.zoomOut());

    // HP: dropdown "Parameter" (variabel) & dropdown kontrol kanan (buka/tutup)
    $("param-toggle")?.addEventListener("click", () =>
      document.querySelector(".layer-bar")?.classList.toggle("param-open"));
    $("ctrl-toggle")?.addEventListener("click", () =>
      document.querySelector(".col.items-end")?.classList.toggle("ctrl-open"));

    map.on("zoomend", applyLabelTiles);   // ambang label CARTO vs label kota sendiri

    // "Cuaca lokasi saya" — geolokasi browser → buka detail di titik pengguna
    $("geo-btn")?.addEventListener("click", () => {
      const btn = $("geo-btn");
      if (!navigator.geolocation) { alert("Browser tidak mendukung geolokasi."); return; }
      btn.classList.add("active");
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          btn.classList.remove("active");
          const { latitude, longitude } = pos.coords;
          if (dataBounds && !dataBounds.contains([latitude, longitude])) {
            alert("Lokasi kamu di luar cakupan peta (Asia–Pasifik).");
            return;
          }
          map.setView([latitude, longitude], 8, { animate: true });
        },
        () => { btn.classList.remove("active"); alert("Tidak bisa mengakses lokasi. Izinkan akses lokasi di browser."); },
        { enableHighAccuracy: true, timeout: 8000 }
      );
    });

    // Point detail: klik peta → panel titik
    /* Klik peta BERCABANG. Dalam mode Skew-T dia memilih titik plot, di luar
       itu dia membuka panel titik seperti biasa. */
    /* ---- petunjuk kursor ----
       Label "Click Here" yang mengikuti kursor selama dia di atas peta.
       Petanya tidak punya satu pun tanda bahwa dia bisa diklik, jadi panel
       titik itu praktis tersembunyi sampai ada yang tidak sengaja mengklik.
       Gayanya di style.css, cari PETUNJUK KURSOR.

       Pendengarnya ditempel di #map, BUKAN di window. Panel dan kartu tepi
       itu saudara #map, bukan anaknya, jadi begitu kursor naik ke panel
       #map menerima mouseleave dan labelnya hilang sendiri. Tidak perlu
       satu pun daftar pengecualian.

       Labelnya juga disembunyikan selama peta DIGESER atau di-zoom. Kalau
       tidak, dia menulis "Click Here" tepat waktu orang sedang menyeret
       peta, dan itu menyesatkan. */
    (() => {
      const tanda = $("klik-petunjuk"), wadah = map.getContainer();
      if (!tanda || !wadah || !window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
      let diDalam = false, geser = false, mx = 0, my = 0;
      const JARAK = 18;                      // jarak dari ujung kursor
      const taruh = () => {
        /* Dibalik ke kiri kursor kalau sudah dekat tepi kanan, kalau tidak
           labelnya terpotong jendela. Lebarnya diukur, tidak ditebak. */
        const w = tanda.offsetWidth, h = tanda.offsetHeight;
        let x = mx + JARAK, y = my + JARAK;
        if (x + w > window.innerWidth - 8) x = mx - JARAK - w;
        if (y + h > window.innerHeight - 8) y = my - JARAK - h;
        tanda.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      };
      const nyala = () => tanda.classList.toggle("tampil", diDalam && !geser);
      wadah.addEventListener("mousemove", (e) => {
        mx = e.clientX; my = e.clientY; diDalam = true; taruh(); nyala();
      });
      wadah.addEventListener("mouseleave", () => { diDalam = false; nyala(); });
      map.on("movestart zoomstart", () => { geser = true; nyala(); });
      map.on("moveend zoomend", () => { geser = false; nyala(); });
    })();
    $("fs-btn")?.addEventListener("click", toggleFullscreen);
    // Badge "Last update" (HP): tap ikon "!" → buka teks; tap lagi/panah → tutup.
    $("data-fresh")?.addEventListener("click", () => $("data-fresh").classList.toggle("open"));
    // Tempatkan badge: desktop → kontainer slider (atas-kanan); HP → dalam legend-col
    // (di atas legenda; otomatis naik di atas tabel kondisi saat ikon kota aktif).
    const freshBadge = $("data-fresh");
    const placeFreshBadge = () => {
      if (!freshBadge) return;
      const hp = window.matchMedia("(max-width: 640px)").matches;
      /* Desktop: ke blok status di kiri atas, di bawah identitas. Dulu ke
         ".timeline" di bilah bawah, dipindah 9 Sep 2026 atas permintaan user. */
      const host = document.querySelector(hp ? ".legend-col" : ".status");
      if (host && freshBadge.parentElement !== host) host.insertBefore(freshBadge, host.firstChild);
    };
    placeFreshBadge();
    window.addEventListener("resize", placeFreshBadge);
    /* Kredit sumber data. Diisi sekali saja sebab ganti model memuat ulang
       halaman, lihat pendengar change pada #model-select. */
    const kd = $("kredit-data"); if (kd) kd.textContent = MODEL.kredit || "";
    const ka = $("kredit-alas"); if (ka) ka.textContent = KREDIT_ALAS;
    // Dropdown legenda+threshold di banner indikasi siklon.
    $("cyc-note-toggle")?.addEventListener("click", () => $("cyc-note").classList.toggle("open"));
    $("itcz-note-toggle")?.addEventListener("click", () => $("itcz-note").classList.toggle("open"));
    $("mjo-note-toggle")?.addEventListener("click", () => $("mjo-note").classList.toggle("open"));

    // Pencarian kota/kabupaten
    // Pencarian kota/kabupaten
    const sbox = $("search-box"), sin = $("search-input");
    const swrap = sbox?.closest(".search-wrap");
    loadPlaces(); // langsung muat daftar kota sejak halaman dibuka

    $("search-btn")?.addEventListener("click", () => {
      if (sbox?.classList.toggle("open")) { loadPlaces(); sin?.focus(); }
    });
    sin?.addEventListener("focus", async () => {
      await loadPlaces();
      if (sin.value.trim()) renderSearch(sin.value);
    });
    sin?.addEventListener("input", async (e) => {
      await loadPlaces();
      renderSearch(e.target.value);
    });
    sin?.addEventListener("keydown", async (e) => {
      if (e.key === "Escape") {
        const box = $("search-results");
        if (box) box.innerHTML = "";
        sbox?.classList.remove("open");
      }
      if (e.key === "Enter") {
        e.preventDefault();
        await loadPlaces();
        if (!$("search-results")?.querySelector(".search-item")) {
          renderSearch(sin.value);
        }
        const f = $("search-results")?.querySelector(".search-item");
        if (f) pickPlace(parseFloat(f.dataset.lat), parseFloat(f.dataset.lon), f.textContent);
      }
    });
    $("search-results")?.addEventListener("click", (e) => {
      const it = e.target.closest(".search-item");
      if (it) pickPlace(parseFloat(it.dataset.lat), parseFloat(it.dataset.lon), it.textContent);
    });
    document.addEventListener("click", (e) => {
      if (swrap && !swrap.contains(e.target)) {
        const box = $("search-results");
        if (box) box.innerHTML = "";
        sbox?.classList.remove("open");
      }
    });

    current = nearestNowIndex();       // mulai di frame terdekat "sekarang"
    await showFrame(current);
    restoreFromHash();                 // pulihkan layer/waktu/titik dari link dibagikan
    updateFreshness();
    await whenHeatmapReady();          // reveal setelah frame pertama tergambar
    hideSkeleton();
  } catch (err) {
    showLoadMsg("Gagal memuat data: " + err.message);
    console.error(err);
  }
}

init();

// PWA: daftarkan service worker (cache shell berversi; data cuaca tetap online).

/* ==================================================================
   TATA LETAK HP: bilah bawah, chip parameter, tumpukan keterangan.

   Prinsip yang dipegang: bilah bawah TIDAK punya tombol sendiri. Isinya
   dibangun dari tombol yang sudah ada di DOM, dan kliknya diteruskan ke
   tombol aslinya. Jadi tak ada dua tempat yang harus disamakan tiap kali
   ada parameter baru, dan status aktif/redup selalu ikut yang asli.
   Penyelarasan statusnya pakai MutationObserver, bukan memanggil ulang
   dari belasan tempat, supaya tak ada jalur yang kelewat.
   ================================================================== */
const HP = () => window.matchMedia("(max-width: 640px)").matches;

// Seksi bilah bawah. `sel` = pemilih tombol ASLI yang diwakili.
const LB_SEKSI = [
  { judul: "Model", jenis: "model" },
  { judul: "Parameter", sel: ".layer-btn[data-layer]" },
  // Nama seksi ini dipilih sendiri: isinya penanda yang digambar DI ATAS peta
  // (ikon kondisi kota, ikon siklon, garis ITCZ), bukan parameter dan bukan
  // fenomena. "Penanda" paling pas dan tetap awam.
  { judul: "Penanda", sel: "#city-toggle, #cyclone-toggle, #itcz-toggle, #mjo-toggle, #sonde-toggle" },
  { judul: "Fenomena", jenis: "fenomena" },
];

// Tiga fenomena jadi tombol TERPISAH di HP. Di desktop satu tombol
// #mon-toggle tetap menyalakan ketiganya sekaligus (perilaku lama).
const FEN = [
  { k: "monsun", label: "Monsun", ikon: "air" },
  { k: "bv", label: "Borneo Vortex", ikon: "cyclone" },
  { k: "surge", label: "Cold Surge", ikon: "ac_unit" },
];
let fenOn = { monsun: false, bv: false, surge: false };






// Redupkan tombol fenomena yang kejadiannya sedang TIDAK berlangsung.




/* Badge parameter aktif, di bawah badge Last update.
   Dulu chip mengambang yang CUMA ada di HP. Dipindah dan dihidupkan di
   semua ukuran layar 19 Oktober 2026 atas permintaan pemilik, sekalian
   supaya nama parameter punya satu rumah, bukan dua tempat berbeda
   tergantung lebar layar. */
function isiParBadge(src) {
  const ik = $("par-badge-ico"), tx = $("par-badge-text");
  const ikon = src.querySelector(".material-symbols-outlined");
  if (ik) ik.textContent = ikon ? ikon.textContent.trim() : "tune";
  const lbl = src.querySelector(".lb-txt");
  if (tx) {
    // innerHTML untuk yang punya .lb-txt, sebab nama polutan membawa tulisan
    // bawah seperti SO<sub>2</sub> yang akan jadi "SO2" kalau dipaksa teks.
    if (lbl) tx.innerHTML = "Parameter : " + lbl.innerHTML.trim();
    else tx.textContent = "Parameter : " + src.textContent.trim();
  }
}

function updateParChip() {
  const el = $("par-badge");
  if (!el) return;
  const src = document.querySelector(`.layer-btn[data-layer="${activeBase}"]`);
  if (!src) { el.hidden = true; return; }
  el.hidden = false;
  isiParBadge(src);
}

/* NAMA DI BADGE IKUT KURSOR selagi orang memilih di panel parameter, lalu
   kembali ke yang sedang tampil begitu kursornya keluar. Diminta pemilik 19
   Okt sore. Gunanya, nama parameter sering lebih panjang daripada yang muat
   di tombolnya, jadi menyorotnya sudah cukup untuk tahu itu apa tanpa harus
   mengkliknya dulu.

   PENGUNCIANNYA TIDAK PERLU KODE TAMBAHAN. Begitu orang benar benar memilih,
   setActiveLayer memanggil updateParChip dan badge-nya terisi dari layer
   yang aktif, jadi sorotan berikutnya cuma menimpa sementara lalu kembali ke
   pilihan itu.

   Dipasang di document dengan penyaringan, bukan di tiap tombol, sebab
   tombolnya tersebar di lebih dari satu wadah. Pemulihannya menunggu kursor
   betul betul keluar dari semua tombol, kalau tidak badge-nya berkedip tiap
   kali kursor melintas dari satu tombol ke tetangganya.

   HANYA DI ALAT BERTETIKUS. Di layar sentuh mouseover ikut terpicu oleh
   ketukan, dan itu membuat badge-nya berganti sekejap sebelum pilihannya
   diterapkan. */
if (window.matchMedia("(hover: hover)").matches) {
  const sorot = (e) => {
    const b = e.target.closest && e.target.closest(".layer-btn[data-layer]");
    if (!b || b.classList.contains("disabled") || b.classList.contains("sembunyi")) return b;
    const el = $("par-badge");
    if (el && !el.hidden) isiParBadge(b);
    return b;
  };
  document.addEventListener("mouseover", sorot);
  document.addEventListener("mouseout", (e) => {
    if (!e.target.closest || !e.target.closest(".layer-btn[data-layer]")) return;
    const ke = e.relatedTarget && e.relatedTarget.closest
      && e.relatedTarget.closest(".layer-btn[data-layer]");
    if (!ke) updateParChip();
  });
}

// Keterangan (Kondisi, Siklon, ITCZ, Fenomena) dikumpulkan ke kiri bawah.
// Elemen ASLINYA yang dipindah, bukan disalin, supaya isinya tetap ikut
// diperbarui oleh kode yang sudah ada.
const KET_SUMBER = [
  ["cond-legend", "Kondisi"], ["cyc-note", "Siklon"],
  ["itcz-note", "ITCZ"], ["phenom-panel", "Fenomena"],
];
const ketAsal = new Map();


function setupHP() {
  /* Dulu berkas ini membangun bilah bawah untuk layar kecil. Bilah itu sudah
     tidak ada di template, jadi yang tersisa cuma chip parameter, yang ikut
     berubah waktu lebar jendela berubah. */
  updateParChip();
  window.addEventListener("resize", updateParChip);
}

/* =====================================================================
   AUSMI, INDEKS MONSUN AUSTRALIA, 7 Oktober 2026
   Diminta pemilik lewat Alvin, saudara MJO.

   AUSMI itu u850 dirata ratakan di kotak 5 sampai 15 LS, 110 sampai 130 BT.
   Kajikawa, Wang, Yang 2010. Baratan berarti monsun aktif, timuran berarti
   lemah. Semuanya dihitung backend, berkasnya ausmi.json, frontend di sini
   cuma menayangkan.

   JEBAKAN ISTILAH, dan ini sudah ditulis juga di layar. Banner Monsun di
   sebelah memakai istilah Indonesia, tempat "Monsun Australia" berarti angin
   timuran alias musim KEMARAU. AUSMI memakai istilah internasional, dan
   AUSMI aktif berarti baratan alias musim HUJAN. Dua banner bertetangga yang
   artinya hampir berlawanan, jadi keduanya WAJIB tetap berketerangan.

   Tombolnya menggambar KOTAKNYA di peta. Angka indeks tanpa tempat itu cuma
   angka, dan kotaknya kecil serta tetap, jadi menggambarnya murah dan
   langsung menjawab "ini dihitung dari mana".
   ===================================================================== */
/* Warnanya DIAMBIL DARI MON_AMBER, skala yang sudah dipakai partikel
   velocity waktu monsun Australia sedang dominan, dan nilai tengahnya
   #ffb020 itu juga yang jadi titik penanda AUS. Diminta pemilik.

   Sengaja menunjuk konstanta itu, bukan menyalin hex-nya ke sini. Kotak
   AUSMI dan partikel monsun menggambarkan gejala yang SAMA, jadi kalau
   suatu hari paletnya digeser, menyalin berarti meninggalkan satu kotak
   berwarna lama yang tidak ada yang ingat harus ikut diubah. */
const AUSMI_WARNA = MON_AMBER[2];
let ausmiData = null, ausmiMuat = null, ausmiOn = false, ausmiGroup = null;
let ausmiBase = null, ausmiCari = null;



/* MUNDUR KE CADANGAN PER BERKAS, dan ini perlu alasan sebab dia menyimpang
   dari aturan sumber yang berlaku di app ini.

   Aturan biasa memilih sumber SEKALI untuk SELURUH folder model, patokannya
   umur catalog.json. Selama kiriman cirrus sehat dan belum 24 jam, cadangan
   tidak pernah ditanya sama sekali. Benar untuk medan peta, sebab mencampur
   bingkai dari dua masakan berbeda di satu slider itu menyesatkan.

   Tapi untuk berkas yang BELUM PERNAH ADA di cirrus, aturan itu membuat
   fiturnya gelap selamanya. Dilaporkan pemilik, AUSMI tidak muncul padahal
   sudah dipasang, sebab catalog.json cirrus masih segar sehingga cadangan
   yang sudah memuat ausmi.json tidak pernah dilirik.

   Jadi khusus berkas ini, kalau yang dekat menjawab 404, cadangan ditanya.
   Aman sebab AUSMI itu indeks yang berdiri sendiri, bukan bingkai yang harus
   sejalan dengan bingkai lain, dan dua duanya dihitung dari analisis GFS yang
   sama. Yang TIDAK dilakukan, memakai cadangan waktu yang dekat ADA, sekalipun
   cadangannya lebih segar. Yang dekat tetap menang kalau dia ada.

   Asalnya disebutkan di baner, supaya tidak ada angka yang sumbernya diam
   diam berbeda dari chip di bilah bawah. */












/* ---- Grafik musiman. SVG ditulis tangan, bukan lewat chartSVG.
   chartSVG dibuat untuk deret tunggal di panel titik, sedangkan di sini ada
   TIGA deret sekaligus, mentah, halus, dan klimatologi, plus garis nol yang
   harus tepat sebab tanda indeks inilah yang punya arti. Memaksanya masuk ke
   sana berarti menambah cabang di fungsi yang dipakai belasan grafik lain. */
