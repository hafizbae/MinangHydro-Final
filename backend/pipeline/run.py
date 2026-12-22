"""
Penjalan pipeline, dari mengunduh sampai menulis catalog.json.

Jalankan dari akar repo:

    python3 -m backend.pipeline.run

Tidak ada path yang perlu disunting. Letak folder dihitung sendiri dari posisi
berkas ini, lihat config.py.
"""
from __future__ import annotations

import datetime as dt
import json

import numpy as np

from .config import FORECAST_STEPS, LAYERS, OUTPUT_DIR, RAW_DIR, VIEW_CORE
from .render import (
    hitung_kerentanan_medan_sumbar,
    baca_skalar,
    hitung_potensi_banjir_sumbar,
    olah_angin,
    olah_skalar,
    tulis_bingkai_skalar,
)
from .unduh import run_terbaru, unduh_grib
from .hidrologi import proses_hidrologi_das


def nama_variabel(lapisan: dict) -> list[str]:
    """Variabel GRIB yang perlu diminta untuk satu lapisan."""
    if lapisan["kind"] == "vector":
        return [lapisan["u_var"], lapisan["v_var"]]
    return [lapisan["var"]]


def bersihkan(kunci: str) -> None:
    """Hapus keluaran lama milik satu lapisan.

    Tanpa ini, bingkai dari run kemarin ikut terbawa ke catalog.json dan
    slidernya berisi campuran dua run.
    """
    for p in OUTPUT_DIR.glob(f"{kunci}_*"):
        p.unlink()


def olah_lapisan_biasa(kunci: str, run: dt.datetime, langkah: list[int]) -> list[dict]:
    """Unduh dan olah seluruh langkah prakiraan untuk satu lapisan."""
    lapisan = LAYERS[kunci]
    hasil: list[dict] = []
    for fstep in langkah:
        try:
            grib = unduh_grib(run, fstep, lapisan["grib_level"], nama_variabel(lapisan))
            if lapisan["kind"] == "vector":
                ket = olah_angin(grib, kunci, run, fstep)
                angka = f"maksimum {ket['speed_ms_max']} m/s"
            else:
                ket = olah_skalar(grib, kunci, run, fstep)
                angka = f"maksimum {ket['value_max']} {ket['units']}"
            grib.unlink(missing_ok=True)
        except Exception as e:
            # Satu langkah yang gagal tidak boleh menjatuhkan seluruh lapisan.
            # Yang paling sering terjadi, satu langkah belum terbit di NOMADS.
            print(f"  ! lewati f{fstep:03d}: {e}")
            continue
        hasil.append(ket)
        print(f"  f{fstep:03d}  {ket['valid_time']}  {angka}")
    return hasil


def olah_hujan_harian(kunci: str, run: dt.datetime, langkah: list[int]) -> list[dict]:
    """Akumulasi hujan 24 jam, satu bingkai per tanggal.

    Laju hujan tiap langkah dikalikan 3 jam lalu dijumlahkan per tanggal.
    Tanggal yang langkahnya belum genap delapan dilewati, sebab menyebutnya
    akumulasi harian padahal baru setengah hari itu menyesatkan.
    """
    lapisan = LAYERS[kunci]
    jumlah: dict[str, np.ndarray] = {}
    cacah: dict[str, int] = {}
    kisi = None
    for fstep in langkah:
        try:
            grib = unduh_grib(run, fstep, lapisan["grib_level"], [lapisan["var"]])
            nilai, kisi = baca_skalar(grib, lapisan.get("filter_keys"))
            nilai = nilai * 3600.0                 # kg m-2 s-1 ke mm per jam
            grib.unlink(missing_ok=True)
        except Exception as e:
            print(f"  ! lewati f{fstep:03d}: {e}")
            continue
        tanggal = (run + dt.timedelta(hours=fstep)).strftime("%Y-%m-%d")
        sumbangan = nilai * 3.0                    # mm selama selang 3 jam
        if tanggal in jumlah:
            jumlah[tanggal] += sumbangan
            cacah[tanggal] += 1
        else:
            jumlah[tanggal] = sumbangan
            cacah[tanggal] = 1

    hasil: list[dict] = []
    for tanggal in sorted(jumlah):
        if cacah[tanggal] < 8:
            print(f"  . {tanggal} belum genap 24 jam, dilewati")
            continue
        valid = dt.datetime.strptime(tanggal, "%Y-%m-%d").replace(tzinfo=dt.timezone.utc)
        ket = tulis_bingkai_skalar(jumlah[tanggal], kisi, kunci, run, valid,
                                   tanggal.replace("-", ""),
                                   tambahan={"period_hours": 24})
        hasil.append(ket)
        print(f"  {tanggal}  maksimum {ket['value_max']} mm")
    return hasil


def olah_potensi_banjir(kunci: str, run: dt.datetime, langkah: list[int]) -> list[dict]:
    """Hitung potensi banjir Sumatera Barat per langkah 3 jam dari akumulasi hujan
    bergulir 24 jam + indeks kerentanan topografi DEMNAS."""
    lapisan = LAYERS[kunci]
    riwayat_hujan: list[tuple[int, np.ndarray, dict]] = []
    for fstep in langkah:
        try:
            grib = unduh_grib(run, fstep, lapisan["grib_level"], [lapisan["var"]])
            nilai, kisi = baca_skalar(grib, lapisan.get("filter_keys"))
            hujan_3jam = np.maximum(0.0, nilai * 3600.0 * 3.0)
            grib.unlink(missing_ok=True)
            riwayat_hujan.append((fstep, hujan_3jam, kisi))
        except Exception as e:
            print(f"  ! lewati f{fstep:03d}: {e}")
            continue

    hasil: list[dict] = []
    for idx, (fstep, _, kisi) in enumerate(riwayat_hujan):
        mulai = max(0, idx - 7)
        hujan_24j = sum(item[1] for item in riwayat_hujan[mulai : idx + 1])
        indeks_banjir, kisi_halus = hitung_potensi_banjir_sumbar(hujan_24j, kisi)
        valid = run + dt.timedelta(hours=fstep)
        ket = tulis_bingkai_skalar(
            indeks_banjir,
            kisi_halus,
            kunci,
            run,
            valid,
            f"f{fstep:03d}",
            tambahan={"rain_24h_max": round(float(np.nanmax(hujan_24j)), 1)},
        )
        hasil.append(ket)
        print(f"  f{fstep:03d}  {ket['valid_time']}  potensi maksimum {ket['value_max']}%")
    try:
        proses_hidrologi_das(run, riwayat_hujan)
    except Exception as e:
        print(f" ! lewati hidrologi DAS: {e}")
    return hasil

def olah_kerentanan_medan(kunci: str, run: dt.datetime, langkah: list[int]) -> list[dict]:
    from .config import REGION
    kisi = {
        "west": REGION["left_lon"], "east": REGION["right_lon"],
        "south": REGION["bottom_lat"], "north": REGION["top_lat"],
    }
    skor, kisi_halus = hitung_kerentanan_medan_sumbar(kisi)
    ket_awal = tulis_bingkai_skalar(skor, kisi_halus, kunci, run, run, "static")
    hasil: list[dict] = []
    for fstep in langkah:
        valid = run + dt.timedelta(hours=fstep)
        salinan = dict(ket_awal)
        salinan["forecast_step_hours"] = fstep
        salinan["valid_time"] = valid.strftime("%Y-%m-%dT%H:00:00Z")
        hasil.append(salinan)
    print(f"  static  topografi DEMNAS Sumbar dirender (maksimum {ket_awal['value_max']}%)")
    return hasil

def susun_katalog(run: dt.datetime, per_lapisan: dict[str, list[dict]]) -> dict:
    """Susun catalog.json dari keterangan tiap bingkai.

    Bentuk berkas ini dibaca langsung oleh frontend. Nama kuncinya tidak boleh
    diganti, lihat CLAUDE.md.
    """
    katalog = {
        "generated_at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "model": "GFS",
        "run_time": run.strftime("%Y-%m-%dT%H:00:00Z"),
        "region": None,
        "layers": {},
    }
    for kunci, bingkai in per_lapisan.items():
        if not bingkai:
            continue
        bingkai.sort(key=lambda m: m["valid_time"])
        if katalog["region"] is None:
            # Batas dibaca dari GRIB, bukan dari config, supaya gambarnya duduk
            # tepat di tempatnya walau NOMADS membulatkan tepi potongan.
            katalog["region"] = {
                "bounds": bingkai[0]["bounds"],
                "view_core": VIEW_CORE,
            }
        entri = {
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
    return katalog


def main() -> None:
    run = run_terbaru()
    print("== Pipeline peta cuaca, model GFS ==")
    print(f"Run       : {run:%Y-%m-%d %HZ}")
    print(f"Langkah   : {FORECAST_STEPS[0]} sampai {FORECAST_STEPS[-1]} jam, "
          f"{len(FORECAST_STEPS)} langkah")
    print(f"Keluaran  : {OUTPUT_DIR}")

    per_lapisan: dict[str, list[dict]] = {}
    for kunci in LAYERS:
        print(f"\nLapisan {kunci}")
        bersihkan(kunci)
        if kunci == "potensi_banjir":
            per_lapisan[kunci] = olah_potensi_banjir(kunci, run, FORECAST_STEPS)
        elif kunci == "kerentanan_medan":
            per_lapisan[kunci] = olah_kerentanan_medan(kunci, run, FORECAST_STEPS)
        elif kunci == "rain_accum_surface":
            per_lapisan[kunci] = olah_hujan_harian(kunci, run, FORECAST_STEPS)
        else:
            per_lapisan[kunci] = olah_lapisan_biasa(kunci, run, FORECAST_STEPS)

    katalog = susun_katalog(run, per_lapisan)
    (OUTPUT_DIR / "catalog.json").write_text(json.dumps(katalog, indent=2))

    jumlah = sum(len(v) for v in per_lapisan.values())
    print(f"\ncatalog.json ditulis, {len(katalog['layers'])} lapisan, {jumlah} bingkai.")
    print("Muat ulang halaman petanya.")

    # Folder GRIB mentah dikosongkan supaya tidak menumpuk antar run.
    for p in RAW_DIR.glob("*.grib2*"):
        p.unlink()


if __name__ == "__main__":
    main()
