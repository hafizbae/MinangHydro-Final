"""
Zona 2, mengubah GRIB menjadi gambar.

Satu berkas GRIB berisi angka, satu angka per titik kisi. Yang dibaca peta
bukan angka itu melainkan gambar berwarna, jadi berkas ini yang
menerjemahkannya, lalu menulis satu berkas keterangan kecil untuk tiap gambar.

Ada dua jalur. Parameter SKALAR, misalnya suhu dan hujan, menghasilkan satu
gambar berwarna. Parameter VEKTOR, yaitu angin, menghasilkan tiga berkas,
gambar kecepatan untuk mata, PNG data yang menyimpan nilai u dan v di kanal
merah dan hijau, dan berkas JSON yang dipakai animasi partikel di peta.

ATURAN YANG TIDAK BOLEH DILANGGAR, sebab kalau dilanggar petanya diam saja
tanpa pesan galat:

1. Baris paling atas gambar harus lintang paling UTARA, dan kolom paling kiri
   harus bujur paling BARAT. Kalau terbalik, petanya tercermin dan tidak ada
   yang memberi tahu.
2. Batas gambar yang ditulis ke keterangan harus batas yang dibaca dari GRIB,
   bukan angka dari config. Dua duanya biasanya sama, tapi NOMADS kadang
   membulatkan tepi potongan.
3. Warna palet di sini harus sama dengan legenda di frontend. Kalau beda,
   legendanya berbohong soal petanya.
"""
from __future__ import annotations

import datetime as dt
import json
from pathlib import Path

import numpy as np
import xarray as xr
from PIL import Image

from .config import DEMNAS_FILE, LAYERS, OUTPUT_DIR

MS_KE_KNOT = 1.943844

# ===========================================================================
#  PALET
#
#  Tiap baris satu titik henti, bentuknya (nilai, (merah, hijau, biru, alfa)).
#  Warna di antara dua titik henti dihitung lurus. Urutan nilainya WAJIB
#  menaik, sebab interpolasinya menganggap begitu.
#
#  Alfa nol berarti tembus pandang. Dipakai untuk keadaan tidak ada apa apa,
#  misalnya langit tanpa awan dan daerah tanpa hujan, supaya peta di bawahnya
#  tetap kelihatan.
# ===========================================================================

# Kecepatan angin, knot. Dipakai gambar kecepatan, bukan animasinya. Tanpa alfa
# sebab lapisan ini memang menutup penuh.
PALET_BANJIR = [
    (0.0,   (0x35, 0xC8, 0x4A, 0)),
    (15.0,  (0x35, 0xC8, 0x4A, 0)),
    (25.0,  (0x8E, 0xD8, 0x2A, 185)),
    (40.0,  (0xEA, 0xD8, 0x21, 225)),
    (55.0,  (0xF5, 0xA9, 0x1E, 238)),
    (70.0,  (0xF2, 0x70, 0x1C, 245)),
    (85.0,  (0xE4, 0x23, 0x20, 250)),
    (100.0, (0x8A, 0x29, 0xC8, 255)),
]
PALET_TOPOGRAFI = [
    (0.0,   (0x2B, 0x5C, 0x8F, 0)),
    (20.0,  (0x2B, 0x5C, 0x8F, 210)),
    (40.0,  (0x38, 0xA3, 0xA5, 220)),
    (60.0,  (0x80, 0xED, 0x99, 225)),
    (80.0,  (0xF9, 0xC7, 0x4F, 235)),
    (100.0, (0xE6, 0x39, 0x46, 245)),
]
# Kecepatan angin, m/s (0-20 m/s agar variasi angin tropis/Sumbar kontras,
# selaras 1:1 dengan LEGENDS.wind_surface & WIND_COLOR_SCALE di frontend/app.js).
PALET_ANGIN = [
    (0,  (0x2B, 0x83, 0xBA)),
    (2,  (0x4D, 0xA6, 0xFF)),
    (4,  (0x4E, 0xCD, 0xC4)),
    (6,  (0x66, 0xBD, 0x63)),
    (8,  (0xA6, 0xD9, 0x6A)),
    (10, (0xD9, 0xEF, 0x8B)),
    (12, (0xFE, 0xE0, 0x8B)),
    (14, (0xFD, 0xAE, 0x61)),
    (16, (0xF4, 0x6D, 0x43)),
    (18, (0xD7, 0x30, 0x27)),
    (20, (0xA5, 0x00, 0x26)),
    (26, (0x7A, 0x00, 0x77)),
]
# Hujan per jam, mm/jam. Kering dibuat tembus pandang.
PALET_HUJAN = [
    (0.0,  (0x14, 0x37, 0x8F,   0)),
    (1.0,  (0x14, 0x37, 0x8F, 140)),
    (2.0,  (0x14, 0x37, 0x8F, 225)),
    (4.0,  (0x23, 0x60, 0xC8, 235)),
    (8.0,  (0x22, 0xA5, 0xE0, 240)),
    (10.0, (0x23, 0xD3, 0xC0, 240)),
    (15.0, (0x35, 0xC8, 0x4A, 245)),
    (20.0, (0x8E, 0xD8, 0x2A, 245)),
    (25.0, (0xEA, 0xD8, 0x21, 248)),
    (30.0, (0xF5, 0xA9, 0x1E, 248)),
    (35.0, (0xF2, 0x70, 0x1C, 250)),
    (40.0, (0xE4, 0x23, 0x20, 250)),
    (50.0, (0xE3, 0x3B, 0xBF, 252)),
    (60.0, (0x8A, 0x29, 0xC8, 255)),
]

# Akumulasi hujan 24 jam, mm/hari. Warnanya sama, ambangnya jauh lebih tinggi.
PALET_HUJAN_HARIAN = [
    (0.0,   (0x14, 0x37, 0x8F,   0)),
    (2.0,   (0x14, 0x37, 0x8F, 120)),
    (5.0,   (0x14, 0x37, 0x8F, 235)),
    (10.0,  (0x23, 0x60, 0xC8, 240)),
    (20.0,  (0x22, 0xA5, 0xE0, 240)),
    (40.0,  (0x23, 0xD3, 0xC0, 242)),
    (60.0,  (0x35, 0xC8, 0x4A, 245)),
    (90.0,  (0x8E, 0xD8, 0x2A, 245)),
    (120.0, (0xEA, 0xD8, 0x21, 248)),
    (150.0, (0xF5, 0xA9, 0x1E, 248)),
    (200.0, (0xF2, 0x70, 0x1C, 250)),
    (300.0, (0xE4, 0x23, 0x20, 252)),
    (400.0, (0xE3, 0x3B, 0xBF, 253)),
    (500.0, (0x8A, 0x29, 0xC8, 255)),
]

# Suhu, derajat Celsius. Tanpa hijau sama sekali supaya bacanya lurus, makin
# merah makin panas.
PALET_SUHU = [
    (-10, (0x16, 0x20, 0x5E, 255)),
    (0,   (0x24, 0x50, 0xB4, 255)),
    (8,   (0x4A, 0x97, 0xDC, 255)),
    (16,  (0xCF, 0xE4, 0xF2, 255)),
    (22,  (0xFF, 0xE0, 0x8A, 255)),
    (28,  (0xFB, 0xAA, 0x4A, 255)),
    (32,  (0xEE, 0x72, 0x33, 255)),
    (36,  (0xD4, 0x33, 0x25, 255)),
    (42,  (0x7D, 0x0D, 0x1A, 255)),
]


# Daftar palet per parameter. Parameter baru wajib didaftarkan di sini, kalau
# tidak olah_lapisan() berhenti dengan pesan yang menyebut nama parameternya.
PALET = {
    "potensi_banjir": PALET_BANJIR,
    "kerentanan_medan": PALET_TOPOGRAFI,
    "rain_surface": PALET_HUJAN,
    "rain_accum_surface": PALET_HUJAN_HARIAN,
    "temp_surface": PALET_SUHU,
}


# ===========================================================================
#  MEMBACA GRIB
# ===========================================================================

def _arahkan(da, ds):
    """Balik sumbu kalau perlu, supaya baris 0 utara dan kolom 0 barat."""
    if float(ds.longitude[0]) > float(ds.longitude[-1]):
        da = da.isel(longitude=slice(None, None, -1))
    if float(ds.latitude[0]) < float(ds.latitude[-1]):
        da = da.isel(latitude=slice(None, None, -1))
    return da


def _kisi(ds, da) -> dict:
    return {
        "west": float(min(ds.longitude.values)),
        "east": float(max(ds.longitude.values)),
        "south": float(min(ds.latitude.values)),
        "north": float(max(ds.latitude.values)),
        "width": int(da.sizes["longitude"]),
        "height": int(da.sizes["latitude"]),
    }


def baca_skalar(berkas: Path, filter_keys: dict | None = None) -> tuple[np.ndarray, dict]:
    """Baca satu variabel skalar dari GRIB beserta batas kisinya."""
    backend_kwargs = {"indexpath": ""}
    if filter_keys:
        backend_kwargs["filter_by_keys"] = filter_keys
    ds = xr.open_dataset(berkas, engine="cfgrib", backend_kwargs=backend_kwargs)
    nama = list(ds.data_vars)[0]          # potongan kita cuma berisi satu variabel
    da = _arahkan(ds[nama], ds)
    return da.values.astype("float32"), _kisi(ds, da)


def baca_angin(berkas: Path) -> tuple[np.ndarray, np.ndarray, dict]:
    """Baca komponen u dan v dari GRIB angin."""
    ds = xr.open_dataset(berkas, engine="cfgrib", backend_kwargs={"indexpath": ""})
    # Di 10 meter cfgrib menamainya u10 dan v10, di level tekanan jadi u dan v.
    nu = "u10" if "u10" in ds else ("u" if "u" in ds else None)
    nv = "v10" if "v10" in ds else ("v" if "v" in ds else None)
    if nu is None or nv is None:
        raise RuntimeError(f"Komponen angin tidak ada di {berkas.name}, isinya {list(ds.data_vars)}")
    u = _arahkan(ds[nu], ds)
    v = _arahkan(ds[nv], ds)
    return u.values.astype("float32"), v.values.astype("float32"), _kisi(ds, u)


# ===========================================================================
#  MENGGAMBAR
# ===========================================================================

def ke_warna(nilai: np.ndarray, palet: list) -> np.ndarray:
    """Terjemahkan angka menjadi warna dengan interpolasi lurus antar titik henti.

    Jumlah kanalnya ikut paletnya, tiga untuk RGB dan empat untuk RGBA.
    """
    henti = np.array([p[0] for p in palet], dtype="float32")
    warna = np.array([p[1] for p in palet], dtype="float32")
    kanal = warna.shape[1]
    v = np.nan_to_num(nilai)
    keluar = np.empty(v.shape + (kanal,), dtype="float32")
    for c in range(kanal):
        keluar[..., c] = np.interp(v, henti, warna[:, c])
    return keluar.round().astype("uint8")


def simpan_gambar(rgba: np.ndarray, tujuan: Path, perbesar: int = 4) -> None:
    """Tulis satu gambar WebP.

    Diperbesar empat kali supaya tepi antar warna tidak terlihat kotak kotak
    waktu peta di-zoom. Yang diperbesar gambarnya, bukan datanya, jadi tidak
    ada nilai baru yang dikarang.
    """
    mode = "RGBA" if rgba.shape[2] == 4 else "RGB"
    img = Image.fromarray(rgba, mode=mode)
    if perbesar > 1:
        img = img.resize((img.width * perbesar, img.height * perbesar), Image.BILINEAR)
    img.save(tujuan, "WEBP", quality=90, method=4, alpha_quality=100)


def kemas_vektor_png(u: np.ndarray, v: np.ndarray, unscale: list[float], tujuan: Path) -> None:
    """Simpan nilai u dan v di dalam gambar PNG.

    Merah menyimpan u, hijau menyimpan v, dan alfa menandai titik yang datanya
    sah. PNG dipilih sebab tanpa kehilangan, berbeda dengan WebP yang dipakai
    gambar untuk mata. Gambar ini tidak untuk dilihat, melainkan dibaca ulang
    oleh peta.
    """
    lo, hi = unscale
    rentang = hi - lo
    sah = np.isfinite(u) & np.isfinite(v)

    def kemas(a):
        n = np.clip((a - lo) / rentang, 0.0, 1.0)
        return (n * 255.0).round().astype("uint8")

    r = kemas(np.nan_to_num(u))
    g = kemas(np.nan_to_num(v))
    b = np.zeros_like(r)
    alfa = np.where(sah, 255, 0).astype("uint8")
    Image.fromarray(np.dstack([r, g, b, alfa]), mode="RGBA").save(tujuan)


def tulis_velocity_json(u: np.ndarray, v: np.ndarray, kisi: dict,
                        run: dt.datetime, fstep: int, tujuan: Path) -> None:
    """Tulis berkas yang dipakai animasi partikel angin di peta.

    Bentuknya mengikuti format velocity yang sudah baku, satu blok untuk u dan
    satu untuk v. Urutan datanya per baris, dari utara ke selatan dan dari
    barat ke timur, sama dengan urutan baris gambar.
    """
    nx, ny = kisi["width"], kisi["height"]
    kepala = {
        "lo1": kisi["west"], "la1": kisi["north"],
        "lo2": kisi["east"], "la2": kisi["south"],
        "nx": nx, "ny": ny,
        "dx": round((kisi["east"] - kisi["west"]) / (nx - 1), 4),
        "dy": round((kisi["north"] - kisi["south"]) / (ny - 1), 4),
        "parameterCategory": 2, "parameterUnit": "m.s-1",
        "refTime": run.strftime("%Y-%m-%dT%H:00:00Z"),
        "forecastTime": fstep,
    }
    isi = [
        {"header": {**kepala, "parameterNumber": 2,
                    "parameterNumberName": "U-component_of_wind"},
         "data": np.nan_to_num(u).astype("float32").ravel().round(2).tolist()},
        {"header": {**kepala, "parameterNumber": 3,
                    "parameterNumberName": "V-component_of_wind"},
         "data": np.nan_to_num(v).astype("float32").ravel().round(2).tolist()},
    ]
    tujuan.write_text(json.dumps(isi, separators=(",", ":")))


# ===========================================================================
#  SATU BINGKAI, DARI GRIB SAMPAI KETERANGAN
# ===========================================================================

def _keterangan_dasar(kunci: str, run: dt.datetime, fstep: int, kisi: dict) -> dict:
    lapisan = LAYERS[kunci]
    valid = run + dt.timedelta(hours=fstep)
    return {
        "layer": kunci,
        "kind": lapisan["kind"],
        "model": "GFS",
        "level": lapisan["level_label"],
        "run_time": run.strftime("%Y-%m-%dT%H:00:00Z"),
        "forecast_step_hours": fstep,
        "valid_time": valid.strftime("%Y-%m-%dT%H:00:00Z"),
        "bounds": [kisi["west"], kisi["south"], kisi["east"], kisi["north"]],
        "width": kisi["width"],
        "height": kisi["height"],
    }


def olah_angin(berkas_grib: Path, kunci: str, run: dt.datetime, fstep: int,
               folder: Path = OUTPUT_DIR) -> dict:
    """Olah satu GRIB angin menjadi gambar kecepatan, PNG data, dan velocity JSON."""
    lapisan = LAYERS[kunci]
    u, v, kisi = baca_angin(berkas_grib)
    nama = f"{kunci}_{run:%Y%m%d_%H}_f{fstep:03d}"

    png_data = folder / f"{nama}.png"
    gambar = folder / f"{nama}_preview.webp"
    velocity = folder / f"{nama}_velocity.json"

    kemas_vektor_png(u, v, lapisan["unscale"], png_data)
    kecepatan_ms = np.sqrt(u ** 2 + v ** 2)
    simpan_gambar(ke_warna(np.nan_to_num(kecepatan_ms), PALET_ANGIN), gambar)
    tulis_velocity_json(u, v, kisi, run, fstep, velocity)

    maks_ms = float(np.nanmax(kecepatan_ms))
    keterangan = _keterangan_dasar(kunci, run, fstep, kisi)
    keterangan.update({
        "unscale": lapisan["unscale"],
        "units": "m/s",
        "data_image": png_data.name,
        "preview_image": gambar.name,
        "velocity_json": velocity.name,
        "speed_ms_max": round(maks_ms, 1),
        "speed_knots_max": round(maks_ms * MS_KE_KNOT, 1),
    })
    (folder / f"{nama}.json").write_text(json.dumps(keterangan, indent=2))
    return keterangan


def olah_skalar(berkas_grib: Path, kunci: str, run: dt.datetime, fstep: int,
                folder: Path = OUTPUT_DIR) -> dict:
    """Olah satu GRIB skalar menjadi satu gambar dan satu berkas keterangan."""
    lapisan = LAYERS[kunci]
    nilai, kisi = baca_skalar(berkas_grib, lapisan.get("filter_keys"))
    # Ke satuan tampilan. Kali dulu baru tambah, jadi Kelvin ke Celsius memakai
    # offset dan Pascal ke hektopascal memakai to_unit.
    nilai = nilai * float(lapisan.get("to_unit", 1.0)) + float(lapisan.get("offset", 0.0))
    return tulis_bingkai_skalar(nilai, kisi, kunci, run,
                                run + dt.timedelta(hours=fstep), f"f{fstep:03d}", folder)


def tulis_bingkai_skalar(nilai: np.ndarray, kisi: dict, kunci: str, run: dt.datetime,
                         valid: dt.datetime, akhiran: str,
                         folder: Path = OUTPUT_DIR, tambahan: dict | None = None,
                         perbesar: int = 4) -> dict:
    """Gambar dan tulis keterangan untuk array skalar yang nilainya sudah siap.

    Dipakai dua jalur, bingkai biasa dari satu GRIB, dan akumulasi hujan harian
    yang nilainya hasil penjumlahan beberapa GRIB.
    """
    palet = PALET.get(kunci)
    if palet is None:
        raise KeyError(f"Palet untuk '{kunci}' belum ada. Tambahkan di PALET pada render.py.")

    nama = f"{kunci}_{run:%Y%m%d_%H}_{akhiran}"
    gambar = folder / f"{nama}_preview.webp"
    simpan_gambar(ke_warna(nilai, palet), gambar, perbesar=perbesar)

    fstep = int((valid - run).total_seconds() // 3600)
    keterangan = _keterangan_dasar(kunci, run, fstep, kisi)
    keterangan.update({
        "valid_time": valid.strftime("%Y-%m-%dT%H:00:00Z"),
        "units": LAYERS[kunci]["units"],
        "preview_image": gambar.name,
        "value_max": round(float(np.nanmax(nilai)), 2),
    })
    if tambahan:
        keterangan.update(tambahan)
    (folder / f"{nama}.json").write_text(json.dumps(keterangan, indent=2))
    return keterangan

_DEMNAS_CACHE = None


def muat_demnas_sumbar():
    global _DEMNAS_CACHE
    if _DEMNAS_CACHE is None:
        if not DEMNAS_FILE.exists():
            raise FileNotFoundError(f"Berkas DEMNAS tidak ditemukan: {DEMNAS_FILE}")
        npz = np.load(DEMNAS_FILE)
        kerentanan = npz["kerentanan"].astype("float32")
        lats = npz["lats"].astype("float64")
        lons = npz["lons"].astype("float64")
        if lats[0] < lats[-1]:
            lats = lats[::-1]
            kerentanan = kerentanan[::-1, :]
        if lons[0] > lons[-1]:
            lons = lons[::-1]
            kerentanan = kerentanan[:, ::-1]
        _DEMNAS_CACHE = (kerentanan, lats, lons)
    return _DEMNAS_CACHE


def _interpolasi_bilinear(nilai_gfs: np.ndarray, kisi: dict,
                          target_lats: np.ndarray, target_lons: np.ndarray) -> np.ndarray:
    ny, nx = nilai_gfs.shape
    dx = (kisi["east"] - kisi["west"]) / max(1, nx - 1)
    dy = (kisi["north"] - kisi["south"]) / max(1, ny - 1)
    fx = np.clip((target_lons - kisi["west"]) / dx, 0.0, nx - 1.0001)
    fy = np.clip((kisi["north"] - target_lats) / dy, 0.0, ny - 1.0001)
    x0, y0 = np.floor(fx).astype(np.int32), np.floor(fy).astype(np.int32)
    x1, y1 = np.minimum(x0 + 1, nx - 1), np.minimum(y0 + 1, ny - 1)
    wx, wy = (fx - x0)[None, :], (fy - y0)[:, None]
    return (
        nilai_gfs[np.ix_(y0, x0)] * (1.0 - wx) * (1.0 - wy)
        + nilai_gfs[np.ix_(y0, x1)] * wx * (1.0 - wy)
        + nilai_gfs[np.ix_(y1, x0)] * (1.0 - wx) * wy
        + nilai_gfs[np.ix_(y1, x1)] * wx * wy
    ).astype("float32")


def hitung_potensi_banjir_sumbar(hujan_24j: np.ndarray, kisi: dict) -> tuple[np.ndarray, dict]:
    kerentanan, dem_lats, dem_lons = muat_demnas_sumbar()
    hujan_sumbar = _interpolasi_bilinear(hujan_24j, kisi, dem_lats, dem_lons)
    faktor_hujan = np.interp(
        hujan_sumbar,
        [0.0, 20.0, 50.0, 100.0, 150.0],
        [0.0, 0.0,  0.30, 0.75,  1.0],
    ).astype("float32")
    indeks_sumbar = 100.0 * faktor_hujan * np.power(np.clip(kerentanan, 0.0, 1.0), 0.85)

    res_kanvas = 0.02
    nx_k = int(round((kisi["east"] - kisi["west"]) / res_kanvas)) + 1
    ny_k = int(round((kisi["north"] - kisi["south"]) / res_kanvas)) + 1
    kanvas = np.full((ny_k, nx_k), np.nan, dtype="float32")
    kanvas_lons = np.linspace(kisi["west"], kisi["east"], nx_k)
    kanvas_lats = np.linspace(kisi["north"], kisi["south"], ny_k)

    ix_mask = np.where((kanvas_lons >= dem_lons[0]) & (kanvas_lons <= dem_lons[-1]))[0]
    iy_mask = np.where((kanvas_lats <= dem_lats[0]) & (kanvas_lats >= dem_lats[-1]))[0]
    dx_dem = (dem_lons[-1] - dem_lons[0]) / max(1, len(dem_lons) - 1)
    dy_dem = (dem_lats[0] - dem_lats[-1]) / max(1, len(dem_lats) - 1)
    src_x = np.clip(np.round((kanvas_lons[ix_mask] - dem_lons[0]) / dx_dem).astype(int), 0, len(dem_lons) - 1)
    src_y = np.clip(np.round((dem_lats[0] - kanvas_lats[iy_mask]) / dy_dem).astype(int), 0, len(dem_lats) - 1)
    kanvas[np.ix_(iy_mask, ix_mask)] = indeks_sumbar[np.ix_(src_y, src_x)]

    kisi_halus = {
        "west": kisi["west"], "east": kisi["east"],
        "south": kisi["south"], "north": kisi["north"],
        "width": nx_k, "height": ny_k,
    }
    return kanvas, kisi_halus


def hitung_kerentanan_medan_sumbar(kisi: dict) -> tuple[np.ndarray, dict]:
    kerentanan, dem_lats, dem_lons = muat_demnas_sumbar()
    skor_persen = np.clip(kerentanan, 0.0, 1.0) * 100.0

    res_kanvas = 0.02
    nx_k = int(round((kisi["east"] - kisi["west"]) / res_kanvas)) + 1
    ny_k = int(round((kisi["north"] - kisi["south"]) / res_kanvas)) + 1
    kanvas = np.full((ny_k, nx_k), np.nan, dtype="float32")
    kanvas_lons = np.linspace(kisi["west"], kisi["east"], nx_k)
    kanvas_lats = np.linspace(kisi["north"], kisi["south"], ny_k)

    ix_mask = np.where((kanvas_lons >= dem_lons[0]) & (kanvas_lons <= dem_lons[-1]))[0]
    iy_mask = np.where((kanvas_lats <= dem_lats[0]) & (kanvas_lats >= dem_lats[-1]))[0]
    dx_dem = (dem_lons[-1] - dem_lons[0]) / max(1, len(dem_lons) - 1)
    dy_dem = (dem_lats[0] - dem_lats[-1]) / max(1, len(dem_lats) - 1)
    src_x = np.clip(np.round((kanvas_lons[ix_mask] - dem_lons[0]) / dx_dem).astype(int), 0, len(dem_lons) - 1)
    src_y = np.clip(np.round((dem_lats[0] - kanvas_lats[iy_mask]) / dy_dem).astype(int), 0, len(dem_lats) - 1)
    kanvas[np.ix_(iy_mask, ix_mask)] = skor_persen[np.ix_(src_y, src_x)]

    kisi_halus = {
        "west": kisi["west"], "east": kisi["east"],
        "south": kisi["south"], "north": kisi["north"],
        "width": nx_k, "height": ny_k,
    }
    return kanvas, kisi_halus
