"""
Perhitungan respons hidrologi 4 hari (0-96 jam) per sub-DAS Sumatera Barat
dari prakiraan hujan 3 jam GFS (PRATE).

Metode (skrining hidrometeorologi terapan):
  1. Interpolasi bilinear hujan 3 jam GFS (mm) ke centroid tiap sub-DAS.
  2. Koefisien limpasan berbasis lereng rata-rata DAS:
       C = clip(0.30 + 0.012 * slope_deg, 0.30, 0.70)
  3. Inflow limpasan efektif (m3/s) per selang dt = 3 jam (10.800 s):
       I_t = (C * P_3h * A_km2 * 1000) / 10800
  4. Routing reservoir linier tunggal (recession berbasis luas sub-DAS):
       k = clip(3 + 0.45 * sqrt(A_km2), 4, 24) jam
       alpha = exp(-3 / k)
       dQ_t = alpha * dQ_{t-1} + (1 - alpha) * I_t
       Q_t = Q_base + dQ_t
  5. Integrasi volume 4 hari (96 jam tepat) memakai bobot trapesium.

Bisa dijalankan langsung untuk pengujian cepat (hanya unduh PRATE):
  python3 -m backend.pipeline.hidrologi
"""
from __future__ import annotations

import datetime as dt
import json
import math
from pathlib import Path

import numpy as np

from .config import AKAR, FORECAST_STEPS, LAYERS, OUTPUT_DIR

META_DAS = AKAR / "backend" / "data" / "das_meta_sumbar.json"
OUT_JSON = OUTPUT_DIR / "das_hidrologi.json"


def _sample_bilinear(arr: np.ndarray, kisi: dict, lat: float, lon: float) -> float:
    """Ambil nilai raster GFS (baris 0 = utara, kolom 0 = barat) secara bilinear."""
    h, w = arr.shape
    west, east = kisi["west"], kisi["east"]
    south, north = kisi["south"], kisi["north"]

    if abs(east - west) < 1e-9 or abs(north - south) < 1e-9:
        v = arr[0, 0]
        return float(0.0 if np.isnan(v) else max(0.0, v))

    fx = float(np.clip((lon - west) / (east - west) * (w - 1), 0.0, w - 1))
    fy = float(np.clip((north - lat) / (north - south) * (h - 1), 0.0, h - 1))

    x0, y0 = int(math.floor(fx)), int(math.floor(fy))
    x1, y1 = min(x0 + 1, w - 1), min(y0 + 1, h - 1)
    dx, dy = fx - x0, fy - y0

    q00 = float(arr[y0, x0])
    q10 = float(arr[y0, x1])
    q01 = float(arr[y1, x0])
    q11 = float(arr[y1, x1])
    val = (
        q00 * (1.0 - dx) * (1.0 - dy)
        + q10 * dx * (1.0 - dy)
        + q01 * (1.0 - dx) * dy
        + q11 * dx * dy
    )
    if not math.isfinite(val):
        return 0.0
    return max(0.0, val)


def _status_aliran(rasio_peak: float) -> str:
    if rasio_peak >= 1.80:
        return "Puncak Tinggi"
    if rasio_peak >= 1.25:
        return "Meningkat"
    return "Normal"


def proses_hidrologi_das(
    run: dt.datetime,
    riwayat_hujan: list[tuple[int, np.ndarray, dict]],
    out_path: Path | None = None,
) -> Path | None:
    """Hitung dan simpan das_hidrologi.json dari riwayat hujan 3 jam GFS."""
    if not META_DAS.exists():
        print(f" ! {META_DAS} tidak ditemukan, melewati hidrologi DAS.")
        return None
    if not riwayat_hujan:
        print(" ! riwayat hujan kosong, melewati hidrologi DAS.")
        return None

    meta_list = json.loads(META_DAS.read_text())
    riwayat_urut = sorted(riwayat_hujan, key=lambda x: x[0])

    # Bersihkan NaN sekali saja agar cepat
    bersih = [
        (fstep, np.nan_to_num(arr, nan=0.0, posinf=0.0, neginf=0.0), kisi)
        for fstep, arr, kisi in riwayat_urut
    ]

    n = len(bersih)
    fsteps = [item[0] for item in bersih]
    times = [(run + dt.timedelta(hours=fs)).strftime("%Y-%m-%dT%H:00:00Z") for fs in fsteps]

    # Bobot trapesium agar integral 33 titik (0..96 jam) = tepat 96 jam (32 * 3 jam)
    if n >= 2:
        w_step = np.ones(n, dtype=np.float64)
        w_step[0] = 0.5
        w_step[-1] = 0.5
    else:
        w_step = np.ones(n, dtype=np.float64)

    dt_s = 3.0 * 3600.0
    das_out: dict[str, dict] = {}

    for m in meta_list:
        hid = str(m["hybas_id"])
        lat = float(m["lat"])
        lon = float(m["lon"])
        area_km2 = max(1.0, float(m.get("area_km2", 10.0)))
        slope_deg = float(m.get("slope_mean_deg", 5.0))
        q_base = max(0.0, float(m.get("q_base_mean_m3s", 0.0)))

        c_runoff = float(np.clip(0.30 + 0.012 * slope_deg, 0.30, 0.70))
        k_hours = float(np.clip(3.0 + 0.45 * math.sqrt(area_km2), 4.0, 24.0))
        alpha = math.exp(-3.0 / k_hours)

        rain_series: list[float] = []
        q_series: list[float] = []
        dq_series: list[float] = []

        dq = 0.0
        for _, arr, kisi in bersih:
            p_3h = _sample_bilinear(arr, kisi, lat, lon)
            v_eff = c_runoff * p_3h * area_km2 * 1000.0  # m3
            inflow = v_eff / dt_s                        # m3/s
            dq = alpha * dq + (1.0 - alpha) * inflow
            rain_series.append(round(p_3h, 2))
            dq_series.append(dq)
            q_series.append(round(q_base + dq, 2))

        rain_arr = np.array(rain_series, dtype=np.float64)
        dq_arr = np.array(dq_series, dtype=np.float64)
        q_arr = np.array(q_series, dtype=np.float64)

        hujan_4h_mm = float(np.sum(rain_arr * w_step))
        vol_hujan_m3 = hujan_4h_mm * area_km2 * 1000.0
        vol_limpasan_m3 = float(np.sum(dq_arr * w_step * dt_s))
        vol_total_m3 = float(np.sum(q_arr * w_step * dt_s))

        q_min = float(np.min(q_arr))
        q_mean = float(np.mean(q_arr))
        q_max = float(np.max(q_arr))
        idx_peak = int(np.argmax(q_arr))

        # Rasio kenaikan debit relatif terhadap baseline (dibatasi agar segmen kecil tak meledak)
        if q_base >= 0.25:
            rasio_mean = round(q_mean / q_base, 2)
            rasio_peak = round(q_max / q_base, 2)
        else:
            rasio_mean = 1.0
            rasio_peak = 1.0

        das_out[hid] = {
            "c_runoff": round(c_runoff, 2),
            "k_hours": round(k_hours, 1),
            "hujan_4h_mm": round(hujan_4h_mm, 1),
            "vol_hujan_4h_m3": round(vol_hujan_m3, 0),
            "vol_limpasan_4h_m3": round(vol_limpasan_m3, 0),
            "vol_total_4h_m3": round(vol_total_m3, 0),
            "q_base_m3s": round(q_base, 2),
            "q_min_m3s": round(q_min, 2),
            "q_mean_m3s": round(q_mean, 2),
            "q_max_m3s": round(q_max, 2),
            "rasio_mean": rasio_mean,
            "rasio_peak": rasio_peak,
            "peak_time": times[idx_peak],
            "status": _status_aliran(rasio_peak),
            "rain_3h": rain_series,
            "q_series": q_series,
        }

    payload = {
        "generated_at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "model": "GFS",
        "run_time": run.strftime("%Y-%m-%dT%H:00:00Z"),
        "horizon_hours": int(fsteps[-1] - fsteps[0]) if n >= 2 else 0,
        "method": "Koefisien limpasan berbasis lereng (C=0.30-0.70) + routing reservoir linier tunggal",
        "times": times,
        "fsteps": fsteps,
        "das": das_out,
    }

    target = out_path or OUT_JSON
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(payload, separators=(",", ":")))
    print(f"      [hidrologi] {target.name} ditulis ({target.stat().st_size/1024:.1f} KB, {len(das_out)} DAS, {n} langkah)")
    return target


def main() -> None:
    """Mode mandiri: unduh hanya PRATE GFS lalu tulis das_hidrologi.json."""
    from .render import baca_skalar
    from .unduh import run_terbaru, unduh_grib

    lapisan = LAYERS.get("potensi_banjir") or LAYERS["rain_surface"]
    run = run_terbaru()
    print(f"== Hidrologi DAS 4 Hari (Mandiri) | Run GFS: {run:%Y-%m-%d %HZ} ==")

    riwayat: list[tuple[int, np.ndarray, dict]] = []
    for fstep in FORECAST_STEPS:
        try:
            grib = unduh_grib(run, fstep, lapisan["grib_level"], [lapisan["var"]])
            nilai, kisi = baca_skalar(grib, lapisan.get("filter_keys"))
            hujan_3jam = np.maximum(0.0, nilai * 3600.0 * 3.0)
            grib.unlink(missing_ok=True)
            riwayat.append((fstep, hujan_3jam, kisi))
            print(f"  f{fstep:03d}  maks={float(np.nanmax(hujan_3jam)):.1f} mm/3j")
        except Exception as e:
            print(f"  ! lewati f{fstep:03d}: {e}")

    proses_hidrologi_das(run, riwayat)


if __name__ == "__main__":
    main()
