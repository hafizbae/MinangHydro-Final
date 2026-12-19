"""Pengelola arsip bergulir GFS:
1. Snapshot prakiraan GFS (simpan hari ini + 3 hari lewat, hapus hari ke-4).
2. Arsip historis GFS 30 hari dari AWS S3 noaa-gfs-bdp-pds (byte-range .idx).

Jalankan dari akar repo (setelah run.py):
  python3 -m backend.pipeline.arsip
  python3 -m backend.pipeline.arsip --skip-hist
  python3 -m backend.pipeline.arsip --skip-arsip --backfill-days 1
  python3 -m backend.pipeline.arsip --skip-arsip --backfill-days 30
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import re
import shutil
import time
from pathlib import Path

import numpy as np
import requests
import xarray as xr

from .config import (
    ARSIP_DIR,
    ARSIP_FORECAST_KEEP_DAYS,
    HIST_DIR,
    HIST_INCLUDE_WIND,
    HIST_KEEP_DAYS,
    LAYERS,
    OUTPUT_DIR,
    RAW_DIR,
    REGION,
    VIEW_CORE,
)
from .render import (
    MS_KE_KNOT,
    PALET_ANGIN,
    _arahkan,
    _kisi,
    hitung_potensi_banjir_sumbar,
    ke_warna,
    kemas_vektor_png,
    simpan_gambar,
    tulis_bingkai_skalar,
    tulis_velocity_json,
)

WIB = dt.timezone(dt.timedelta(hours=7))
UTC = dt.timezone.utc
S3_BASE = "https://noaa-gfs-bdp-pds.s3.amazonaws.com"
RAIN_BUF_FILE = HIST_DIR / "rain_buf.npz"
GFS_LAG_JAM = 5  # sama dengan availability_lag_hours di config.py
TANGGAL_FILE_RE = re.compile(r"_(20\d{6})(?:_|\.)")


def _pastikan_folder() -> None:
    for d in (ARSIP_DIR, HIST_DIR, RAW_DIR):
        d.mkdir(parents=True, exist_ok=True)


# ===========================================================================
# 1. ARSIP SNAPSHOT PRAKIRAAN (Simpan hari ini + 3 hari lewat, zona WIB)
# ===========================================================================
def arsipkan_prakiraan(hari_ini: dt.date) -> None:
    _pastikan_folder()
    src_cat = OUTPUT_DIR / "catalog.json"
    if not src_cat.exists():
        print("! gfs/catalog.json belum ada. Jalankan run.py dulu, lewati arsip prakiraan.")
        return

    tgl_str = hari_ini.strftime("%Y-%m-%d")
    tujuan = ARSIP_DIR / tgl_str
    if tujuan.exists():
        shutil.rmtree(tujuan)
    shutil.copytree(OUTPUT_DIR, tujuan)

    cat = json.loads((tujuan / "catalog.json").read_text(encoding="utf-8"))
    cat["arsip"] = True
    cat["arsip_date_wib"] = tgl_str
    (tujuan / "catalog.json").write_text(json.dumps(cat, indent=2), encoding="utf-8")
    print(f"[Arsip Forecast] Snapshot {tgl_str} disimpan ke {tujuan}")

    daftar_tgl: list[str] = []
    for sub in sorted(ARSIP_DIR.iterdir(), reverse=True):
        if not sub.is_dir() or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", sub.name):
            continue
        tgl_sub = dt.date.fromisoformat(sub.name)
        selisih = (hari_ini - tgl_sub).days
        if selisih > ARSIP_FORECAST_KEEP_DAYS:
            shutil.rmtree(sub)
            print(f"[Arsip Forecast] Hapus {sub.name} (berumur {selisih} hari).")
        else:
            daftar_tgl.append(sub.name)

    (ARSIP_DIR / "index.json").write_text(
        json.dumps({"updated_wib": tgl_str, "dates": daftar_tgl}, indent=2),
        encoding="utf-8",
    )
    print(f"[Arsip Forecast] Tanggal aktif ({len(daftar_tgl)}): {daftar_tgl}")


# ===========================================================================
# 2. UNDUH BYTE-RANGE DARI AWS S3 (noaa-gfs-bdp-pds)
# ===========================================================================
def _get_dengan_retry(
    url: str,
    headers: dict | None = None,
    timeout: int = 45,
    retries: int = 3,
) -> requests.Response:
    err_terakhir: Exception | None = None
    for percobaan in range(1, retries + 1):
        try:
            r = requests.get(url, headers=headers, timeout=timeout)
            if r.status_code in (200, 206):
                return r
            if r.status_code == 404:
                r.raise_for_status()
            if r.status_code >= 500 or r.status_code == 429:
                raise requests.HTTPError(f"HTTP {r.status_code} untuk {url}", response=r)
            r.raise_for_status()
        except requests.HTTPError as e:
            if e.response is not None and e.response.status_code == 404:
                raise
            err_terakhir = e
        except Exception as e:
            err_terakhir = e
        if percobaan < retries:
            time.sleep(2 * percobaan)
    raise RuntimeError(f"Gagal mengunduh {url} setelah {retries}x coba: {err_terakhir}")


def _parse_idx(teks: str) -> list[tuple[int, str, str, str]]:
    hasil: list[tuple[int, str, str, str]] = []
    for baris in teks.splitlines():
        bagian = baris.split(":")
        if len(bagian) < 6:
            continue
        try:
            offset = int(bagian[1])
        except ValueError:
            continue
        hasil.append((offset, bagian[3].strip(), bagian[4].strip(), bagian[5].strip()))
    hasil.sort(key=lambda x: x[0])
    return hasil


def _unduh_satu_pesan(
    url_grib: str,
    entri: list[tuple[int, str, str, str]],
    var: str,
    level: str,
    pola_fcst: str,
    tujuan: Path,
) -> str:
    """Unduh tepat 1 pesan GRIB2 via byte-range ke file terpisah agar cfgrib bebas bentrok."""
    for i, (start, evar, elevel, efcst) in enumerate(entri):
        if evar == var and elevel == level and re.search(pola_fcst, efcst):
            end = entri[i + 1][0] - 1 if i + 1 < len(entri) else ""
            hdr = {"Range": f"bytes={start}-{end}"}
            rg = _get_dengan_retry(url_grib, headers=hdr, timeout=60)
            tujuan.write_bytes(rg.content)
            return f"{var}:{efcst}"
    raise RuntimeError(f"Pesan {var}/{level}/{pola_fcst} tidak ditemukan di .idx")


def _baca_dan_potong(berkas_grib: Path) -> tuple[np.ndarray, dict]:
    """Baca 1 file GRIB2 satu-variabel lalu potong sesuai kotak REGION di config.py."""
    with xr.open_dataset(berkas_grib, engine="cfgrib", backend_kwargs={"indexpath": ""}) as ds:
        nama_var = list(ds.data_vars)[0]
        da = _arahkan(ds[nama_var], ds)
        lats = da.latitude.values
        lons = da.longitude.values
        iy = np.where((lats <= REGION["top_lat"]) & (lats >= REGION["bottom_lat"]))[0]
        ix = np.where((lons >= REGION["left_lon"]) & (lons <= REGION["right_lon"]))[0]
        if len(iy) == 0 or len(ix) == 0:
            raise RuntimeError("Hasil potongan REGION kosong; periksa rentang bujur/lintang GRIB.")
        sub = da.isel(latitude=iy, longitude=ix)
        arr = sub.values.astype("float32")
        kisi = _kisi(sub, sub)
    return arr, kisi


def _unduh_variabel_step(
    run: dt.datetime,
    fstep: int,
    url_grib: str,
    entri: list[tuple[int, str, str, str]],
) -> dict[str, tuple[np.ndarray, dict]]:
    """Unduh PRATE (rata-rata 0-3/0-6 jam), TMP (2m), dan opsional UGRD/VGRD (10m)."""
    pola_prate = rf"^0-{fstep} hour ave"
    pola_inst = rf"^{fstep} hour fcst$"
    prefix = RAW_DIR / f"hist_{run:%Y%m%d%H}_f{fstep:03d}"

    daftar = [
        ("prate", "PRATE", "surface", pola_prate),
        ("tmp", "TMP", "2 m above ground", pola_inst),
    ]
    if HIST_INCLUDE_WIND:
        daftar.extend([
            ("u", "UGRD", "10 m above ground", pola_inst),
            ("v", "VGRD", "10 m above ground", pola_inst),
        ])

    hasil: dict[str, tuple[np.ndarray, dict]] = {}
    for kunci, var, level, pola in daftar:
        tmp_file = Path(f"{prefix}_{kunci}.grib2")
        try:
            _unduh_satu_pesan(url_grib, entri, var, level, pola, tmp_file)
            hasil[kunci] = _baca_dan_potong(tmp_file)
        finally:
            tmp_file.unlink(missing_ok=True)
    return hasil


# ===========================================================================
# 3. BUFFER HUJAN 3-JAMAN, RENDER HISTORIS, PEMBERSIH, & KATALOG
# ===========================================================================
def _muat_rain_buf() -> tuple[dict[str, np.ndarray], dict | None]:
    if not RAIN_BUF_FILE.exists():
        return {}, None
    data = np.load(RAIN_BUF_FILE, allow_pickle=False)
    kisi_raw = json.loads(str(data["kisi_json"]))
    times = [str(t) for t in data["times"]]
    rain = data["rain"].astype("float32")
    return {t: rain[i] for i, t in enumerate(times)}, kisi_raw


def _simpan_rain_buf(peta: dict[str, np.ndarray], kisi: dict, hari_ini: dt.date) -> None:
    batas_simpan = HIST_KEEP_DAYS + 2  # +2 hari penyangga utk akumulasi 24j hari tertua
    times_aktif = []
    for k in sorted(peta):
        tgl = dt.datetime.strptime(k, "%Y%m%d%H").date()
        if (hari_ini - tgl).days <= batas_simpan:
            times_aktif.append(k)
    if not times_aktif:
        return
    stack = np.stack([peta[k] for k in times_aktif], axis=0).astype("float32")
    np.savez_compressed(
        RAIN_BUF_FILE,
        kisi_json=json.dumps(kisi),
        times=np.array(times_aktif),
        rain=stack,
    )


def _simpan_angin_hist(
    u: np.ndarray,
    v: np.ndarray,
    kisi: dict,
    valid: dt.datetime,
) -> dict:
    kunci = "wind_surface"
    lapisan = LAYERS[kunci]
    nama = f"{kunci}_{valid:%Y%m%d_%H}_hist"
    png_data = HIST_DIR / f"{nama}.png"
    gambar = HIST_DIR / f"{nama}_preview.webp"
    velocity = HIST_DIR / f"{nama}_velocity.json"

    kemas_vektor_png(u, v, lapisan["unscale"], png_data)
    knot = np.sqrt(u ** 2 + v ** 2) * MS_KE_KNOT
    simpan_gambar(ke_warna(np.nan_to_num(knot), PALET_ANGIN), gambar)
    tulis_velocity_json(u, v, kisi, valid, 0, velocity)

    ket = {
        "layer": kunci,
        "kind": lapisan["kind"],
        "model": "GFS",
        "level": lapisan["level_label"],
        "run_time": valid.strftime("%Y-%m-%dT%H:00:00Z"),
        "forecast_step_hours": 0,
        "valid_time": valid.strftime("%Y-%m-%dT%H:00:00Z"),
        "bounds": [kisi["west"], kisi["south"], kisi["east"], kisi["north"]],
        "width": kisi["width"],
        "height": kisi["height"],
        "unscale": lapisan["unscale"],
        "units": "m/s",
        "data_image": png_data.name,
        "preview_image": gambar.name,
        "velocity_json": velocity.name,
        "speed_knots_max": round(float(np.nanmax(knot)), 1),
    }
    (HIST_DIR / f"{nama}.json").write_text(json.dumps(ket, indent=2), encoding="utf-8")
    return ket


def _bingkai_sudah_ada(valid: dt.datetime) -> bool:
    cap = valid.strftime("%Y%m%d_%H")
    wajib = [
        HIST_DIR / f"rain_surface_{cap}_hist.json",
        HIST_DIR / f"temp_surface_{cap}_hist.json",
    ]
    if HIST_INCLUDE_WIND:
        wajib.append(HIST_DIR / f"wind_surface_{cap}_hist.json")
    return all(p.exists() for p in wajib)


def render_turunan_hujan(
    peta_hujan: dict[str, np.ndarray],
    kisi: dict,
    hari_ini: dt.date,
    force: bool = False,
) -> None:
    """Hitung & render potensi_banjir (bergulir 24 jam) dan rain_accum_surface (harian)."""
    if "potensi_banjir" in LAYERS:
        for slot_key in sorted(peta_hujan):
            valid = dt.datetime.strptime(slot_key, "%Y%m%d%H").replace(tzinfo=UTC)
            if (hari_ini - valid.date()).days > HIST_KEEP_DAYS:
                continue
            target_json = HIST_DIR / f"potensi_banjir_{valid:%Y%m%d_%H}_hist.json"
            if target_json.exists() and not force:
                continue
            jendela = [
                (valid - dt.timedelta(hours=3 * k)).strftime("%Y%m%d%H")
                for k in range(8)
            ]
            ada = [peta_hujan[k] for k in jendela if k in peta_hujan]
            if len(ada) < 8:
                continue  # tunggu 8 slot (24 jam penuh) tersedia
            hujan_24j = np.sum(ada, axis=0)
            indeks, kisi_halus = hitung_potensi_banjir_sumbar(hujan_24j, kisi)
            tulis_bingkai_skalar(
                indeks,
                kisi_halus,
                "potensi_banjir",
                valid,
                valid,
                "hist",
                folder=HIST_DIR,
                tambahan={"rain_24h_max": round(float(np.nanmax(hujan_24j)), 1)},
                perbesar=1,
            )

    if "rain_accum_surface" in LAYERS:
        per_tgl: dict[str, list[np.ndarray]] = {}
        for slot_key, arr in sorted(peta_hujan.items()):
            per_tgl.setdefault(slot_key[:8], []).append(arr)
        for tgl_str, daftar_arr in sorted(per_tgl.items()):
            if len(daftar_arr) < 8:
                continue
            tgl_obj = dt.date(int(tgl_str[:4]), int(tgl_str[4:6]), int(tgl_str[6:8]))
            if (hari_ini - tgl_obj).days > HIST_KEEP_DAYS:
                continue
            target_json = HIST_DIR / f"rain_accum_surface_{tgl_str}_00_d.json"
            if target_json.exists() and not force:
                continue
            valid = dt.datetime(tgl_obj.year, tgl_obj.month, tgl_obj.day, tzinfo=UTC)
            tulis_bingkai_skalar(
                np.sum(daftar_arr, axis=0),
                kisi,
                "rain_accum_surface",
                valid,
                valid,
                "d",
                folder=HIST_DIR,
                tambahan={"period_hours": 24},
            )


def bersihkan_hist(hari_ini: dt.date) -> int:
    """Hapus berkas gfs_hist/ yang tanggal di namanya lebih tua dari HIST_KEEP_DAYS."""
    terhapus = 0
    for p in HIST_DIR.iterdir():
        if not p.is_file() or p.name in ("catalog.json", RAIN_BUF_FILE.name):
            continue
        m = TANGGAL_FILE_RE.search(p.name)
        if not m:
            continue
        s = m.group(1)
        tgl_file = dt.date(int(s[:4]), int(s[4:6]), int(s[6:8]))
        if (hari_ini - tgl_file).days > HIST_KEEP_DAYS:
            p.unlink(missing_ok=True)
            terhapus += 1
    return terhapus


def susun_katalog_hist() -> dict:
    """Bangun ulang gfs_hist/catalog.json dari seluruh .json bingkai aktif."""
    per_lapisan: dict[str, list[dict]] = {}
    for p in sorted(HIST_DIR.glob("*.json")):
        if p.name == "catalog.json":
            continue
        try:
            ket = json.loads(p.read_text(encoding="utf-8"))
        except Exception:
            continue
        kunci = ket.get("layer")
        if not kunci or kunci not in LAYERS:
            continue
        per_lapisan.setdefault(kunci, []).append(ket)

    katalog: dict = {
        "generated_at": dt.datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "model": "GFS",
        "arsip": True,
        "hist": True,
        "window_days": HIST_KEEP_DAYS,
        "run_time": None,
        "region": None,
        "layers": {},
    }

    waktu_terbaru: str | None = None
    for kunci, bingkai in per_lapisan.items():
        bingkai.sort(key=lambda m: m["valid_time"])
        if katalog["region"] is None:
            katalog["region"] = {
                "bounds": bingkai[0]["bounds"],
                "view_core": VIEW_CORE,
            }
        terakhir = bingkai[-1]["valid_time"]
        if waktu_terbaru is None or terakhir > waktu_terbaru:
            waktu_terbaru = terakhir

        entri: dict = {
            "kind": bingkai[0]["kind"],
            "level": bingkai[0]["level"],
            "units": bingkai[0]["units"],
            "frames": [],
        }
        if bingkai[0].get("unscale") is not None:
            entri["unscale"] = bingkai[0]["unscale"]
        for m in bingkai:
            b = {
                "valid_time": m["valid_time"],
                "forecast_step_hours": m["forecast_step_hours"],
                "preview_image": m["preview_image"],
            }
            for tambahan in ("data_image", "velocity_json", "speed_knots_max", "value_max"):
                if m.get(tambahan) is not None:
                    b[tambahan] = m[tambahan]
            entri["frames"].append(b)
        katalog["layers"][kunci] = entri

    katalog["run_time"] = waktu_terbaru or dt.datetime.now(UTC).strftime("%Y-%m-%dT%H:00:00Z")
    (HIST_DIR / "catalog.json").write_text(json.dumps(katalog, indent=2), encoding="utf-8")
    return katalog


# ===========================================================================
# 4. ORKESTRASI UTAMA & CLI
# ===========================================================================
def perbarui_historis(hari_ini: dt.date, jumlah_hari: int, force: bool = False) -> None:
    _pastikan_folder()
    now_utc = dt.datetime.now(UTC)
    batas_run_utc = now_utc - dt.timedelta(hours=GFS_LAG_JAM)

    peta_hujan, kisi = _muat_rain_buf()

    # Tambah +1 hari penyangga ke belakang agar hari tertua punya 24 jam ke belakang
    tgl_mulai = hari_ini - dt.timedelta(days=jumlah_hari + 1)
    daftar_run: list[dt.datetime] = []
    cur = tgl_mulai
    while cur <= hari_ini:
        for jam in (0, 6, 12, 18):
            r = dt.datetime(cur.year, cur.month, cur.day, jam, tzinfo=UTC)
            if r <= batas_run_utc:
                daftar_run.append(r)
        cur += dt.timedelta(days=1)

    print(f"[Hist] Memeriksa {len(daftar_run)} siklus run ({tgl_mulai} s.d. {hari_ini})...")
    slot_baru = 0
    for run in daftar_run:
        v3 = run + dt.timedelta(hours=3)
        v6 = run + dt.timedelta(hours=6)
        k3, k6 = v3.strftime("%Y%m%d%H"), v6.strftime("%Y%m%d%H")

        perlu_f3 = force or (k3 not in peta_hujan) or (
            (hari_ini - v3.date()).days <= HIST_KEEP_DAYS and not _bingkai_sudah_ada(v3)
        )
        perlu_f6 = force or (k6 not in peta_hujan) or (
            (hari_ini - v6.date()).days <= HIST_KEEP_DAYS and not _bingkai_sudah_ada(v6)
        )
        if not perlu_f3 and not perlu_f6:
            continue

        # Pakai nilai f003 dari buffer jika sudah ada; kalau belum ada, ikut unduh
        rain_0_3: np.ndarray | None = peta_hujan.get(k3)
        if perlu_f6 and rain_0_3 is None:
            perlu_f3 = True

        for fstep, valid, slot_key, perlu in ((3, v3, k3, perlu_f3), (6, v6, k6, perlu_f6)):
            if not perlu:
                continue
            folder = f"gfs.{run:%Y%m%d}/{run:%H}/atmos"
            nama = f"gfs.t{run:%H}z.pgrb2.0p25.f{fstep:03d}"
            url_grib = f"{S3_BASE}/{folder}/{nama}"
            try:
                r_idx = _get_dengan_retry(url_grib + ".idx", timeout=30)
                entri = _parse_idx(r_idx.text)
                paket = _unduh_variabel_step(run, fstep, url_grib, entri)
            except Exception as e:
                print(f"  ! lewati {run:%Y-%m-%d %HZ} f{fstep:03d}: {e}")
                continue

            prate, kisi_step = paket["prate"]
            tmp_k, _ = paket["tmp"]
            kisi = kisi_step

            if fstep == 3:
                rain_0_3 = np.maximum(0.0, prate * 3600.0 * 3.0)
                rain_3jam = rain_0_3
            else:
                if rain_0_3 is None:
                    print(f"  ! lewati hujan {run:%Y-%m-%d %HZ} f006 (f003 belum ada)")
                    continue
                rain_0_6 = np.maximum(0.0, prate * 3600.0 * 6.0)
                rain_3jam = np.maximum(0.0, rain_0_6 - rain_0_3)

            peta_hujan[slot_key] = rain_3jam.astype("float32")
            slot_baru += 1

            if (hari_ini - valid.date()).days <= HIST_KEEP_DAYS:
                if "rain_surface" in LAYERS:
                    tulis_bingkai_skalar(
                        rain_3jam / 3.0, kisi, "rain_surface", valid, valid, "hist", folder=HIST_DIR
                    )
                if "temp_surface" in LAYERS:
                    tulis_bingkai_skalar(
                        tmp_k - 273.15, kisi, "temp_surface", valid, valid, "hist", folder=HIST_DIR
                    )
                if HIST_INCLUDE_WIND and "wind_surface" in LAYERS and "u" in paket and "v" in paket:
                    _simpan_angin_hist(paket["u"][0], paket["v"][0], kisi, valid)
            print(f"  OK {run:%Y-%m-%d %HZ} f{fstep:03d} -> valid {valid:%Y-%m-%d %HZ} (maks {float(np.nanmax(rain_3jam)):.1f} mm/3j)")

        if kisi is not None and slot_baru > 0 and slot_baru % 8 == 0:
            _simpan_rain_buf(peta_hujan, kisi, hari_ini)

    if kisi is not None:
        _simpan_rain_buf(peta_hujan, kisi, hari_ini)
        render_turunan_hujan(peta_hujan, kisi, hari_ini, force=force)

    terhapus = bersihkan_hist(hari_ini)
    kat = susun_katalog_hist()
    total_bingkai = sum(len(v["frames"]) for v in kat["layers"].values())
    print(f"[Hist] Selesai! Slot baru: {slot_baru}, file kedaluwarsa dihapus: {terhapus}.")
    print(f"[Hist] catalog.json: {len(kat['layers'])} lapisan, {total_bingkai} bingkai.")


def main() -> None:
    parser = argparse.ArgumentParser(description="Arsip bergulir & historis GFS")
    parser.add_argument("--skip-arsip", action="store_true", help="Lewati snapshot gfs_arsip/")
    parser.add_argument("--skip-hist", action="store_true", help="Lewati unduhan AWS S3 gfs_hist/")
    parser.add_argument("--days", type=int, default=2, help="Jumlah hari terbaru dicek harian (bawaan: 2)")
    parser.add_argument("--backfill-days", type=int, default=None, help="Isi awal N hari ke belakang (mis. 30)")
    parser.add_argument("--force", action="store_true", help="Timpa ulang bingkai yang sudah ada")
    args = parser.parse_args()

    hari_ini = dt.datetime.now(WIB).date()
    print(f"== Arsip Bergulir GFS (tanggal WIB: {hari_ini}) ==")
    if not args.skip_arsip:
        arsipkan_prakiraan(hari_ini)
    if not args.skip_hist:
        n_hari = args.backfill_days if args.backfill_days is not None else args.days
        perbarui_historis(hari_ini, n_hari, force=args.force)


if __name__ == "__main__":
    main()
