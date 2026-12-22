"""
Pra-pemrosesan HydroBASINS (au), HydroRIVERS (au), & AWS Terrarium DEM
untuk wilayah Sumatera Barat.
Menghasilkan:
  - frontend/data/sumbar_das.geojson
  - frontend/data/sumbar_hidro_segmen.geojson
  - backend/data/das_meta_sumbar.json
"""
import io
import json
import math
from pathlib import Path

import numpy as np
import requests
import shapefile
import shapely
from PIL import Image
from shapely.geometry import LineString, MultiLineString, box, mapping, shape

# Domain Sumatera Barat (lon_min, lat_min, lon_max, lat_max)
BBOX = (98.45, -3.55, 101.95, 1.00)
BBOX_POLY = box(*BBOX)

AKAR = Path(__file__).resolve().parents[2]
HIDRO_RAW = Path("/home/hafiz/hidro_raw/extracted_au")
HYBAS_SHP = HIDRO_RAW / "hybas_au_lev08_v1c.shp"
HYRIV_SHP = HIDRO_RAW / "HydroRIVERS_v10_au_shp" / "HydroRIVERS_v10_au.shp"

OUT_DAS = AKAR / "frontend" / "data" / "sumbar_das.geojson"
OUT_SUNGAI = AKAR / "frontend" / "data" / "sumbar_hidro_segmen.geojson"
OUT_META = AKAR / "backend" / "data" / "das_meta_sumbar.json"

# Zoom 9 (~300 m/piksel) untuk perhitungan head sungai lebih tajam (~42 tile)
ZOOM = 9


def lonlat_to_tile(lon, lat, z):
    n = 2 ** z
    xtile = int((lon + 180.0) / 360.0 * n)
    lat_rad = math.radians(lat)
    ytile = int((1.0 - math.asinh(math.tan(lat_rad)) / math.pi) / 2.0 * n)
    return xtile, ytile


def tile_to_lonlat(x, y, z):
    n = 2 ** z
    lon = x / n * 360.0 - 180.0
    lat = math.degrees(math.atan(math.sinh(math.pi * (1.0 - 2.0 * y / n))))
    return lon, lat


def unduh_dem_terrarium():
    x0, y0 = lonlat_to_tile(BBOX[0], BBOX[3], ZOOM)
    x1, y1 = lonlat_to_tile(BBOX[2], BBOX[1], ZOOM)
    cols = x1 - x0 + 1
    rows = y1 - y0 + 1
    print(f"[1/4] Mengunduh AWS Terrarium DEM z={ZOOM} ({cols}x{rows} = {cols*rows} tile)...")

    mosaic = np.zeros((rows * 256, cols * 256), dtype=np.float32)
    ses = requests.Session()
    for r, y in enumerate(range(y0, y1 + 1)):
        for c, x in enumerate(range(x0, x1 + 1)):
            url = f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{ZOOM}/{x}/{y}.png"
            resp = ses.get(url, timeout=30)
            resp.raise_for_status()
            img = np.asarray(Image.open(io.BytesIO(resp.content)).convert("RGB"), dtype=np.float32)
            elev = (img[..., 0] * 256.0 + img[..., 1] + img[..., 2] / 256.0) - 32768.0
            mosaic[r * 256 : (r + 1) * 256, c * 256 : (c + 1) * 256] = elev

    lon_min, lat_max = tile_to_lonlat(x0, y0, ZOOM)
    lon_max, lat_min = tile_to_lonlat(x1 + 1, y1 + 1, ZOOM)

    h, w = mosaic.shape
    lons = np.linspace(lon_min, lon_max, w, endpoint=False) + (lon_max - lon_min) / (2 * w)
    lats = np.linspace(lat_max, lat_min, h, endpoint=False) - (lat_max - lat_min) / (2 * h)

    dy_m = abs((lat_max - lat_min) / h) * 111320.0
    dx_m = abs((lon_max - lon_min) / w) * 111320.0 * math.cos(math.radians(-0.9))
    gy, gx = np.gradient(mosaic, dy_m, dx_m)
    slope_deg = np.degrees(np.arctan(np.hypot(gx, gy))).astype(np.float32)

    print(f"      DEM siap: shape={mosaic.shape}, elev={mosaic.min():.1f}..{mosaic.max():.1f} m")
    return mosaic, slope_deg, lons, lats


def sample_elev(mosaic, lons, lats, lon, lat):
    h, w = mosaic.shape
    ix = int(np.clip(np.searchsorted(lons, lon), 0, w - 1))
    lat_max, lat_min = lats[0], lats[-1]
    iy = int(np.clip(round((lat_max - lat) / (lat_max - lat_min) * (h - 1)), 0, h - 1))
    return float(max(0.0, mosaic[iy, ix]))


def klasifikasi_sni(kw):
    if kw <= 5.0:
        return "Piko Hidro"
    if kw <= 1000.0:
        return "Mikro Hidro (PLTMH)"
    if kw <= 10000.0:
        return "Mini Hidro (PLTM)"
    if kw < 50000.0:
        return "PLTA Menengah"
    return "PLTA Besar"


def arah_kompas(dx, dy):
    if abs(dx) < 1e-9 and abs(dy) < 1e-9:
        return "-"
    deg = (math.degrees(math.atan2(dx, dy)) + 360.0) % 360.0
    labels = ["Utara", "Timur Laut", "Timur", "Tenggara", "Selatan", "Barat Daya", "Barat", "Barat Laut"]
    return labels[int((deg + 22.5) // 45) % 8]


def round_coords(obj, prec=4):
    if isinstance(obj, float):
        return round(obj, prec)
    if isinstance(obj, list):
        return [round_coords(x, prec) for x in obj]
    return obj


def main():
    mosaic, slope_deg, lons, lats = unduh_dem_terrarium()
    h, w = mosaic.shape
    lat_max, lat_min = lats[0], lats[-1]

    print("[2/4] Membaca & memotong HydroBASINS lev08 (au)...")
    sf_bas = shapefile.Reader(str(HYBAS_SHP))
    bas_features = []
    bas_geoms = []
    bas_stats = {}

    for sr in sf_bas.iterShapeRecords():
        # Cek cepat pakai bbox record sebelum membangun poligon
        sb = sr.shape.bbox
        if sb[2] < BBOX[0] or sb[0] > BBOX[2] or sb[3] < BBOX[1] or sb[1] > BBOX[3]:
            continue
        g = shape(sr.shape.__geo_interface__)
        if not g.intersects(BBOX_POLY):
            continue
        rec = sr.record.as_dict()
        hid = int(rec["HYBAS_ID"])
        g_simp = g.simplify(0.004, preserve_topology=True)
        b = g.bounds

        ix0 = max(0, int(np.searchsorted(lons, b[0])))
        ix1 = min(w, int(np.searchsorted(lons, b[2])) + 1)
        iy0 = max(0, int((lat_max - b[3]) / (lat_max - lat_min) * (h - 1)))
        iy1 = min(h, int((lat_max - b[1]) / (lat_max - lat_min) * (h - 1)) + 1)
        sub_e = mosaic[iy0:iy1, ix0:ix1]
        sub_s = slope_deg[iy0:iy1, ix0:ix1]
        if sub_e.size == 0:
            continue

        xx, yy = np.meshgrid(lons[ix0:ix1], lats[iy0:iy1])
        inside = shapely.contains_xy(g, xx, yy)
        if not np.any(inside):
            inside = np.ones_like(sub_e, dtype=bool)
        land = inside & (sub_e > 0.0)
        vals_e = sub_e[land] if np.any(land) else np.clip(sub_e[inside], 0.0, None)
        vals_s = sub_s[land] if np.any(land) else sub_s[inside]

        bas_stats[hid] = {
            "hybas_id": hid,
            "pfaf_id": int(rec["PFAF_ID"]),
            "sub_area_km2": round(float(rec["SUB_AREA"]), 1),
            "up_area_km2": round(float(rec["UP_AREA"]), 1),
            "elev_min_m": round(float(np.min(vals_e)), 1),
            "elev_max_m": round(float(np.max(vals_e)), 1),
            "elev_mean_m": round(float(np.mean(vals_e)), 1),
            "slope_mean_deg": round(float(np.mean(vals_s)), 1),
            "river_len_km": 0.0,
            "river_count": 0,
            "arah_dominan": "-",
            "q_base_max_m3s": 0.0,
            "q_base_mean_m3s": 0.0,
            "potensi_total_kw": 0.0,
            "potensi_max_kw": 0.0,
            "kelas_sni": "Piko Hidro",
            "_q_list": [],
            "_dx": 0.0,
            "_dy": 0.0,
        }
        bas_geoms.append((hid, g, g_simp))

    print(f"      Ditemukan {len(bas_geoms)} sub-DAS HydroBASINS lev08 di Sumatera Barat.")

    print("[3/4] Membaca & menghitung potensi energi segmen HydroRIVERS (au)...")
    sf_riv = shapefile.Reader(str(HYRIV_SHP))
    sungai_features = []

    for sr in sf_riv.iterShapeRecords():
        sb = sr.shape.bbox
        if sb[2] < BBOX[0] or sb[0] > BBOX[2] or sb[3] < BBOX[1] or sb[1] > BBOX[3]:
            continue
        rec = sr.record.as_dict()
        ord_stra = int(rec["ORD_STRA"])
        if ord_stra < 2:
            continue
        g = shape(sr.shape.__geo_interface__)
        if not g.intersects(BBOX_POLY):
            continue
        if isinstance(g, MultiLineString):
            line = max(g.geoms, key=lambda ls: ls.length)
        elif isinstance(g, LineString):
            line = g
        else:
            continue
        coords = list(line.coords)
        if len(coords) < 2:
            continue

        z_start = sample_elev(mosaic, lons, lats, coords[0][0], coords[0][1])
        z_end = sample_elev(mosaic, lons, lats, coords[-1][0], coords[-1][1])
        h_gross = round(abs(z_start - z_end), 2)
        q_base = float(rec["DIS_AV_CMS"])
        length_km = float(rec["LENGTH_KM"])

        # Daya screening default: eta=0.60, k_head=0.85
        p_kw = round(9.81 * q_base * (h_gross * 0.85) * 0.60, 2)
        kelas = klasifikasi_sni(p_kw)

        mid = line.interpolate(0.5, normalized=True)
        das_id = None
        for hid, g_bas, _ in bas_geoms:
            b = g_bas.bounds
            if b[0] <= mid.x <= b[2] and b[1] <= mid.y <= b[3]:
                if g_bas.contains(mid):
                    das_id = hid
                    break

        if das_id is not None and das_id in bas_stats:
            st = bas_stats[das_id]
            st["river_len_km"] += length_km
            st["river_count"] += 1
            st["q_base_max_m3s"] = max(st["q_base_max_m3s"], q_base)
            st["potensi_total_kw"] += p_kw
            if p_kw > st["potensi_max_kw"]:
                st["potensi_max_kw"] = p_kw
            st["_q_list"].append(q_base)
            # Arah aliran dari titik lebih tinggi ke lebih rendah
            if z_start >= z_end:
                dx = (coords[-1][0] - coords[0][0]) * math.cos(math.radians(mid.y))
                dy = coords[-1][1] - coords[0][1]
            else:
                dx = (coords[0][0] - coords[-1][0]) * math.cos(math.radians(mid.y))
                dy = coords[0][1] - coords[-1][1]
            st["_dx"] += dx * length_km
            st["_dy"] += dy * length_km

        g_s = line.simplify(0.002, preserve_topology=False)
        geom_s = mapping(g_s)
        geom_s["coordinates"] = round_coords(geom_s["coordinates"], 4)
        sungai_features.append({
            "type": "Feature",
            "properties": {
                "hyriv_id": int(rec["HYRIV_ID"]),
                "hybas_id": das_id,
                "ord_stra": ord_stra,
                "length_km": round(length_km, 2),
                "q_base_m3s": round(q_base, 3),
                "h_gross_m": h_gross,
                "p_screen_kw": p_kw,
                "kelas_sni": kelas,
                "mid_lat": round(mid.y, 4),
                "mid_lon": round(mid.x, 4),
            },
            "geometry": geom_s,
        })

    centroids = []
    for hid, _, g_simp in bas_geoms:
        st = bas_stats[hid]
        ql = st.pop("_q_list")
        dx = st.pop("_dx")
        dy = st.pop("_dy")
        st["river_len_km"] = round(st["river_len_km"], 1)
        st["arah_dominan"] = arah_kompas(dx, dy)
        st["q_base_max_m3s"] = round(st["q_base_max_m3s"], 2)
        st["q_base_mean_m3s"] = round(float(np.mean(ql)), 2) if ql else 0.0
        st["potensi_total_kw"] = round(st["potensi_total_kw"], 1)
        st["potensi_max_kw"] = round(st["potensi_max_kw"], 1)
        st["kelas_sni"] = klasifikasi_sni(st["potensi_max_kw"])

        geom_b = mapping(g_simp)
        geom_b["coordinates"] = round_coords(geom_b["coordinates"], 4)
        bas_features.append({
            "type": "Feature",
            "properties": st,
            "geometry": geom_b,
        })

        c = g_simp.centroid
        centroids.append({
            "hybas_id": hid,
            "lat": round(c.y, 4),
            "lon": round(c.x, 4),
            "area_km2": st["sub_area_km2"],
            "elev_mean_m": st["elev_mean_m"],
            "slope_mean_deg": st["slope_mean_deg"],
            "q_base_mean_m3s": st["q_base_mean_m3s"],
            "q_base_max_m3s": st["q_base_max_m3s"],
        })

    OUT_DAS.write_text(json.dumps({"type": "FeatureCollection", "features": bas_features}, separators=(",", ":")))
    OUT_SUNGAI.write_text(json.dumps({"type": "FeatureCollection", "features": sungai_features}, separators=(",", ":")))
    OUT_META.write_text(json.dumps(centroids, indent=2))

    print(f"[4/4] Tersimpan:")
    print(f"      - {OUT_DAS} ({OUT_DAS.stat().st_size/1024:.1f} KB, {len(bas_features)} DAS)")
    print(f"      - {OUT_SUNGAI} ({OUT_SUNGAI.stat().st_size/1024:.1f} KB, {len(sungai_features)} segmen)")
    print(f"      - {OUT_META} ({OUT_META.stat().st_size/1024:.1f} KB)")
    if sungai_features:
        top = sorted(sungai_features, key=lambda x: x["properties"]["p_screen_kw"], reverse=True)[:3]
        print("      Top 3 segmen screening (eta=0.60, k_head=0.85):")
        for t in top:
            p = t["properties"]
            print(f"        HYRIV {p['hyriv_id']} | DAS {p['hybas_id']} | Q={p['q_base_m3s']} m3/s | H={p['h_gross_m']} m | P={p['p_screen_kw']} kW ({p['kelas_sni']})")


if __name__ == "__main__":
    main()
