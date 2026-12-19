"""
Konfigurasi pipeline peta cuaca GFS.

Semua yang bisa disetel ada di berkas ini. Berkas lain tidak menyimpan angka
atau alamat folder sendiri, jadi tidak ada path yang perlu disunting di tempat
lain waktu repo ini dipindah atau diganti nama.
"""
from pathlib import Path

# ---------------------------------------------------------------------------
# PATH. Dihitung dari letak berkas ini, bukan ditulis tangan.
#
#   config.py ada di  <akar>/backend/pipeline/config.py
#   parents[0] = pipeline, parents[1] = backend, parents[2] = akar repo
#
# Keluaran mendarat di dalam frontend, sebab yang diterbitkan GitHub Pages
# memang folder frontend. Kalau keluaran ditaruh di luar sana, petanya tidak
# akan pernah menemukannya.
# ---------------------------------------------------------------------------
AKAR = Path(__file__).resolve().parents[2]
RAW_DIR = AKAR / "backend" / "data" / "raw"          # GRIB mentah, sementara
OUTPUT_DIR = AKAR / "frontend" / "data" / "output" / "gfs"   # PNG + catalog.json
# Tambahkan tepat di bawah OUTPUT_DIR = ...
ARSIP_DIR = AKAR / "frontend" / "data" / "output" / "gfs_arsip"
HIST_DIR = AKAR / "frontend" / "data" / "output" / "gfs_hist"
for _d in (RAW_DIR, OUTPUT_DIR, ARSIP_DIR, HIST_DIR):
    _d.mkdir(parents=True, exist_ok=True)

# Ubah rentang prakiraan menjadi 5 hari penuh (0–120 jam, 41 langkah per 3 jam)
FORECAST_STEPS = list(range(0, 121, 3))

# Aturan retensi (dalam hari kalender WIB)
ARSIP_FORECAST_KEEP_DAYS = 3   # 6 Des menyimpan 6, 5, 4, 3 Des (2 Des dihapus)
HIST_KEEP_DAYS = 30            # 2 Des menyimpan 2 Nov–2 Des (1 Nov dihapus)
HIST_INCLUDE_WIND = False      # Ubah True jika mau partikel angin di historis (+~19 MB)
DEMNAS_FILE = AKAR / "backend" / "data" / "demnas_sumbar.npz"

for _d in (RAW_DIR, OUTPUT_DIR):
    _d.mkdir(parents=True, exist_ok=True)

# ---------------------------------------------------------------------------
# Domain data. Sengaja LEBIH LUAS dari daerah yang terlihat di peta, supaya
# waktu peta digeser tepi datanya tidak pernah kelihatan.
#
# Angka ini dipakai dua kali, waktu meminta potongan ke NOMADS dan waktu
# menulis batas gambar ke catalog.json. Dua duanya membaca dari sini, jadi
# tidak mungkin berbeda.
# ---------------------------------------------------------------------------
REGION = {
    "left_lon": 94.0,     # 94 BT, Samudra Hindia barat Sumatera
    "right_lon": 107.0,   # 107 BT, Laut Natuna / Selat Karimata
    "top_lat": 6.5,       # 6.5 LU, ujung utara Sumatera
    "bottom_lat": -6.5,   # 6.5 LS, Selat Sunda
}

VIEW_CORE = [98.4, -3.6, 102.0, 1.0]

# ---------------------------------------------------------------------------
# Model GFS milik NOAA/NCEP, kisi 0,25 derajat.
#
# Run terbit empat kali sehari pada 00, 06, 12, dan 18 UTC, dan berkasnya baru
# lengkap sekitar 3,5 sampai 5 jam sesudah jam run itu. JEDA_JAM memakai angka
# aman 5. Kalau diperkecil, permintaan ke NOMADS akan dijawab 404 sebab
# berkasnya memang belum terbit, bukan karena kodenya salah.
# ---------------------------------------------------------------------------
GFS = {
    "resolution": "0p25",
    "run_hours": [0, 6, 12, 18],
    "availability_lag_hours": 5,
    "filter_url": "https://nomads.ncep.noaa.gov/cgi-bin/filter_gfs_0p25.pl",
}

# Langkah prakiraan yang diambil, dalam jam. 0 sampai 24 tiap 3 jam, sembilan
# bingkai. Dilebarkan dengan mengubah angka ketiga, misalnya range(0, 73, 3)
# untuk tiga hari penuh.
FORECAST_STEPS = list(range(0, 97, 3))

# ---------------------------------------------------------------------------
# Daftar parameter yang dimasak pipeline ini.
#
# Sembilan parameter GFS. Menambah parameter baru berarti menambah satu entri
# di sini, satu palet di render.py, dan satu legenda di frontend. Ketiganya
# dijelaskan di CLAUDE.md.
#
# Arti kuncinya:
#   var          nama variabel di GRIB NOMADS, huruf besar
#   grib_level   nama level seperti yang dipakai NOMADS
#   offset       ditambahkan ke nilai mentah, dipakai mengubah Kelvin ke Celsius
#   to_unit      pengali nilai mentah, dipakai mengubah satuan
#   filter_keys  penyaring tambahan kalau satu variabel punya beberapa versi
# ---------------------------------------------------------------------------
LAYERS = {
    "potensi_banjir": {
        "kind": "scalar",
        "var": "PRATE",
        "grib_level": "surface",
        "level_label": "surface",
        "units": "%",
        "filter_keys": {"stepType": "instant"},
    },
    "kerentanan_medan": {
        "kind": "scalar",
        "var": "DEMNAS",
        "grib_level": "surface",
        "level_label": "surface",
        "units": "%",
    },
    "wind_surface": {
        "kind": "vector",                 # butuh dua komponen, timur barat dan utara selatan
        "u_var": "UGRD",
        "v_var": "VGRD",
        "grib_level": "10_m_above_ground",
        "level_label": "surface",
        # Rentang pengemasan nilai ke 0 sampai 255 di PNG data, satuan m/s.
        "unscale": [-40.0, 40.0],
    },
    "rain_surface": {
        "kind": "scalar",
        "var": "PRATE",                   # laju hujan permukaan, kg m-2 s-1
        "grib_level": "surface",
        "level_label": "surface",
        "to_unit": 3600.0,                # kg m-2 s-1 ke mm per jam
        "units": "mm/jam",
        # PRATE punya dua versi sejak f003, sesaat dan rata rata. Ambil yang sesaat.
        "filter_keys": {"stepType": "instant"},
    },
    "rain_accum_surface": {
        "kind": "scalar",                 # akumulasi 24 jam, satu bingkai per tanggal
        "var": "PRATE",
        "grib_level": "surface",
        "level_label": "surface",
        "units": "mm/hari",
        "filter_keys": {"stepType": "instant"},
    },
    "temp_surface": {
        "kind": "scalar",
        "var": "TMP",
        "grib_level": "2_m_above_ground",
        "level_label": "surface",
        "offset": -273.15,                # Kelvin ke Celsius
        "units": "\u00b0C",
    },
}
