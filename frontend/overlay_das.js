/* MinangHydro — Overlay Interaktif 148 Sub-DAS & Jaringan Sungai (Per 3 Jam)
 * Modul mandiri: tidak menimpa variabel internal app.js.
 * Sinkron otomatis dengan slider waktu (#time-slider / showFrame) di index.html.
 */
(function () {
  "use strict";

  const SNI_DEF = [{"name": "Piko Hidro", "color": "#7e8fa6"}, {"name": "Mikro Hidro (PLTMH)", "color": "#21cfc0"}, {"name": "Mini Hidro (PLTM)", "color": "#25a1d8"}, {"name": "PLTA Menengah", "color": "#f3a317"}, {"name": "PLTA Besar", "color": "#f45b69"}];
  const SNI_COLOR = Object.fromEntries(SNI_DEF.map((s) => [s.name, s.color]));

  const URL_DAS = "data/sumbar_das.geojson";
  const URL_RIV = "data/sumbar_hidro_segmen.geojson";
  const URL_HIDRO = "data/output/gfs/das_hidrologi.json";

  const COLOR_MODES = {
    rain_3h: {
      label: "Hujan 3 Jam GFS (mm/3 jam)",
      short: "Hujan 3 Jam",
      unit: "mm / 3 jam (dinamis)",
      dynamic: true,
      needsRiv: false,
      stops: [[15, 32, 54], [37, 161, 216], [33, 207, 192], [243, 163, 23], [244, 91, 105]],
      ticks: ["0", "7,5", "15", "22,5", "≥30 mm"],
    },
    daya_3h: {
      label: "Potensi Daya Maks (Per 3 Jam)",
      short: "Daya Maks 3J",
      unit: "log₁₀ (kW), η=0,60",
      dynamic: true,
      needsRiv: true,
      stops: [[16, 32, 54], [37, 161, 216], [33, 207, 192], [243, 163, 23], [244, 91, 105]],
      ticks: ["1 kW", "10 kW", "100 kW", "1 MW", "≥100 MW"],
    },
    daya: {
      label: "Potensi Daya Maks (Baseline)",
      short: "Daya Baseline",
      unit: "log₁₀ (kW), statis",
      dynamic: false,
      needsRiv: true,
      stops: [[16, 32, 54], [37, 161, 216], [33, 207, 192], [243, 163, 23], [244, 91, 105]],
      ticks: ["1 kW", "10 kW", "100 kW", "1 MW", "≥100 MW"],
    },
    elev: {
      label: "Elevasi Rerata Sub-DAS (m)",
      short: "Elevasi Rerata",
      unit: "m mdpl (statis)",
      dynamic: false,
      needsRiv: false,
      stops: [[19, 49, 79], [33, 150, 175], [128, 237, 153], [243, 163, 23]],
      ticks: ["0", "600", "1.200", "≥1.800 m"],
    },
    slope: {
      label: "Lereng Rerata Sub-DAS (°)",
      short: "Lereng Rerata",
      unit: "derajat (°) (statis)",
      dynamic: false,
      needsRiv: false,
      stops: [[18, 45, 70], [45, 148, 180], [243, 163, 23], [244, 91, 105]],
      ticks: ["0°", "8°", "17°", "≥25°"],
    },
    rain_4d: {
      label: "Hujan Total 4 Hari GFS (mm)",
      short: "Hujan 4 Hari",
      unit: "mm / 96 jam",
      dynamic: false,
      needsRiv: false,
      stops: [[15, 32, 54], [37, 161, 216], [33, 207, 192], [243, 163, 23]],
      ticks: ["0", "40", "80", "≥120 mm"],
    }
  };

  const state = {
    open: false,
    showDas: false,
    showRiv: false,
    colorBy: "rain_3h",
    opacity: 0.28,
    borders: true,
    validTime: null,
    timeIdx: -1,
    timeExact: false,
    selectedDas: null,
  };

  let mapRef = null;
  let dasPaneReady = false;
  let dasCanvas = null;
  let rivCanvas = null;

  let dasGeo = null;
  let rivGeo = null;
  let hidroData = null;
  let hidroLoadError = null;
  let dasLoading = null;
  let rivLoading = null;
  let hidroLoading = null;

  let dasLayer = null;
  let rivLayer = null;
  let dasStatsById = {};
  let rivById = {};
  let activePopup = null;
  let openPopupTarget = null; // { kind: "das"|"riv", id, latlng, props }

  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    }[c]));
  }

  function fmtNum(v, dec = 2) {
    if (!Number.isFinite(v)) return "—";
    return v.toLocaleString("id-ID", { minimumFractionDigits: dec, maximumFractionDigits: dec });
  }

  function fmtPower(kw) {
    if (!Number.isFinite(kw) || kw <= 0) return "—";
    if (kw >= 1000) return `${fmtNum(kw / 1000, 2)} MW`;
    return `${fmtNum(kw, 1)} kW`;
  }

  function fmtWib(iso) {
    if (!iso) return "—";
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return "—";
    const w = new Date(ms + 7 * 3600 * 1000);
    return w.toLocaleString("id-ID", {
      weekday: "short", day: "2-digit", month: "short",
      hour: "2-digit", minute: "2-digit", timeZone: "UTC",
    }).replace(/\./g, ":") + " WIB";
  }

  function fmtShortWib(iso) {
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return "";
    const w = new Date(ms + 7 * 3600 * 1000);
    const dd = String(w.getUTCDate()).padStart(2, "0");
    const hh = String(w.getUTCHours()).padStart(2, "0");
    return `${dd}/${hh}`;
  }

  function classifySni(kw) {
    if (kw <= 5) return "Piko Hidro";
    if (kw <= 1000) return "PLTMH";
    if (kw <= 10000) return "PLTM";
    if (kw < 50000) return "PLTA Menengah";
    return "PLTA Besar";
  }

  function rampColor(t, stops) {
    t = Math.max(0, Math.min(1, Number.isFinite(t) ? t : 0));
    const i = Math.min(stops.length - 2, Math.floor(t * (stops.length - 1)));
    const lt = t * (stops.length - 1) - i;
    const a = stops[i], b = stops[i + 1];
    const r = Math.round(a[0] + (b[0] - a[0]) * lt);
    const g = Math.round(a[1] + (b[1] - a[1]) * lt);
    const bl = Math.round(a[2] + (b[2] - a[2]) * lt);
    return `rgb(${r},${g},${bl})`;
  }

  function gradCss(stops) {
    return "linear-gradient(90deg," + stops.map((c) => `rgb(${c[0]},${c[1]},${c[2]})`).join(",") + ")";
  }

  function statusDariRasio(rasio) {
    if (!Number.isFinite(rasio)) return { teks: "—", cls: "mh-st-na" };
    if (rasio >= 1.8) return { teks: "Puncak Tinggi", cls: "mh-st-hi" };
    if (rasio >= 1.25) return { teks: "Meningkat", cls: "mh-st-md" };
    return { teks: "Normal", cls: "mh-st-lo" };
  }

  function getDasId(p) {
    return String(p.hybas_id ?? p.HYBAS_ID ?? "");
  }

  function getRivProps(p) {
    const pKw = Number(p.p_screen_kw ?? p.p_kw ?? p.potensi_kw ?? 0);
    const kelas = p.kelas || p.kelas_sni || classifySni(pKw);
    return {
      hyriv_id: String(p.hyriv_id ?? p.HYRIV_ID ?? ""),
      hybas_id: String(p.hybas_id ?? p.HYBAS_L12 ?? p.HYBAS_ID ?? ""),
      q_base: Number(p.q_base_m3s ?? p.dis_av_cms ?? p.DIS_AV_CMS ?? 0),
      h_gross: Number(p.h_gross_m ?? p.head_m ?? 0),
      p_kw: pKw,
      ord: Number(p.ord_stra ?? p.ORD_STRA ?? 2),
      len_km: Number(p.length_km ?? p.LENGTH_KM ?? 0),
      kelas,
    };
  }

  function computeRivStats() {
    if (!rivGeo) return;
    dasStatsById = {};
    rivById = {};
    for (const f of rivGeo.features || []) {
      const rp = getRivProps(f.properties || {});
      rivById[rp.hyriv_id] = rp;
      if (!rp.hybas_id) continue;
      if (!dasStatsById[rp.hybas_id]) {
        dasStatsById[rp.hybas_id] = { pMax: 0, count: 0, lenKm: 0, bestRiv: null };
      }
      const st = dasStatsById[rp.hybas_id];
      st.count += 1;
      st.lenKm += rp.len_km;
      if (rp.p_kw > st.pMax) {
        st.pMax = rp.p_kw;
        st.bestRiv = rp;
      }
    }
  }

  function syncTimeIndex(iso) {
    if (iso) state.validTime = iso;
    if (!state.validTime) {
      if (typeof window.__MH_GET_TIME === "function") {
        state.validTime = window.__MH_GET_TIME();
      } else {
        const m = location.hash.match(/[?#&]t=([^&]+)/);
        if (m) state.validTime = decodeURIComponent(m[1]);
      }
    }
    if (!hidroData || !Array.isArray(hidroData.times) || !hidroData.times.length || !state.validTime) {
      state.timeIdx = -1;
      state.timeExact = false;
      return;
    }
    const target = Date.parse(state.validTime);
    if (!Number.isFinite(target)) {
      state.timeIdx = -1;
      state.timeExact = false;
      return;
    }
    let bi = -1, bd = Infinity;
    for (let i = 0; i < hidroData.times.length; i++) {
      const ms = Date.parse(hidroData.times[i]);
      if (!Number.isFinite(ms)) continue;
      const d = Math.abs(ms - target);
      if (d < bd) { bd = d; bi = i; }
    }
    if (bi >= 0 && bd <= 90 * 60 * 1000) {
      state.timeIdx = bi;
      state.timeExact = true;
    } else {
      state.timeIdx = -1;
      state.timeExact = false;
    }
  }

  function getDasStep(h) {
    if (!h || state.timeIdx < 0) return null;
    const i = state.timeIdx;
    const rainArr = Array.isArray(h.rain_3h) ? h.rain_3h : [];
    const qArr = Array.isArray(h.q_series) ? h.q_series : [];
    if (i >= qArr.length) return null;
    const rain = Number(rainArr[i] ?? 0);
    const q = Number(qArr[i] ?? 0);
    const qBase = Number(h.q_base_m3s ?? 0);
    const ratio = qBase >= 0.25 ? (q / qBase) : 1.0;
    const vol3hJt = (q * 10800) / 1e6;
    return { i, rain, q, qBase, ratio, vol3hJt };
  }

  function warnaDas(p) {
    const mode = COLOR_MODES[state.colorBy] ? state.colorBy : "rain_3h";
    const def = COLOR_MODES[mode] || COLOR_MODES.rain_3h;
    const hid = getDasId(p);
    const h = hidroData && hidroData.das ? hidroData.das[hid] : null;
    const st = dasStatsById[hid];
    const pMaxBase = st ? st.pMax : Number(p.p_max_kw ?? 0);

    if (mode === "elev") {
      return rampColor(Number(p.elev_mean_m ?? p.elev_m ?? 0) / 1800, def.stops);
    }
    if (mode === "slope") {
      return rampColor(Number(p.slope_mean_deg ?? p.slope_deg ?? 0) / 25, def.stops);
    }
    if (mode === "daya") {
      if (!pMaxBase) return "#334155";
      return rampColor(Math.log10(Math.max(1, pMaxBase)) / 5, def.stops);
    }
    if (mode === "rain_4d") {
      if (!h) return "#334155";
      return rampColor(Number(h.hujan_4h_mm ?? 0) / 120, def.stops);
    }
    if (mode === "ratio_4d") {
      if (!h) return "#334155";
      return rampColor((Number(h.rasio_peak ?? 1) - 1) / 1.5, def.stops);
    }

    // Mode dinamis per 3 jam
    const step = getDasStep(h);
    if (!step) return "#3b4758";
    if (mode === "rain_3h") {
      return rampColor(step.rain / 30, def.stops);
    }
    if (mode === "daya_3h") {
      if (!pMaxBase) return "#334155";
      const pNow = pMaxBase * Math.min(10, Math.max(0, step.ratio));
      return rampColor(Math.log10(Math.max(1, pNow)) / 5, def.stops);
    }
    // Default: ratio_3h
    return rampColor((step.ratio - 1) / 1.5, def.stops);
  }

  function ensurePanes() {
    if (!mapRef || dasPaneReady) return;
    if (!mapRef.getPane("dasPoly")) {
      const p = mapRef.createPane("dasPoly");
      p.style.zIndex = 452; // di atas heatmap (350) & batas admin (450), di bawah label (650)
    }
    if (!mapRef.getPane("dasRiver")) {
      const p = mapRef.createPane("dasRiver");
      p.style.zIndex = 456; // di atas poligon DAS & partikel angin, di bawah label kota (650)
    }
    dasCanvas = L.canvas({ pane: "dasPoly", padding: 0.4, tolerance: 4 });
    rivCanvas = L.canvas({ pane: "dasRiver", padding: 0.4, tolerance: 7 });
    dasPaneReady = true;
  }

  async function ensureDasLoaded() {
    if (dasGeo) return dasGeo;
    if (!dasLoading) {
      setStatus("Memuat 148 sub-DAS...");
      dasLoading = fetch(URL_DAS)
        .then((r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.json();
        })
        .then((j) => { dasGeo = j; setStatus(""); return j; })
        .catch((e) => { dasLoading = null; setStatus("Gagal muat DAS: " + e.message, true); throw e; });
    }
    return dasLoading;
  }

  async function ensureHidroLoaded() {
    if (hidroData) return hidroData;
    if (!hidroLoading) {
      hidroLoading = fetch(URL_HIDRO, { cache: "no-store" })
        .then((r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.json();
        })
        .then((j) => {
          hidroData = j;
          hidroLoadError = null;
          syncTimeIndex();
          return j;
        })
        .catch((e) => {
          hidroLoadError = e.message;
          hidroLoading = null;
          return null;
        });
    }
    return hidroLoading;
  }

  async function ensureRivLoaded() {
    if (rivGeo) return rivGeo;
    if (!rivLoading) {
      setStatus("Memuat jaringan sungai (~2,6 MB)...");
      rivLoading = fetch(URL_RIV)
        .then((r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.json();
        })
        .then((j) => {
          rivGeo = j;
          computeRivStats();
          setStatus("");
          return j;
        })
        .catch((e) => { rivLoading = null; setStatus("Gagal muat sungai: " + e.message, true); throw e; });
    }
    return rivLoading;
  }

  function buildDasLayer() {
    if (!mapRef || !dasGeo || dasLayer) return;
    ensurePanes();
    dasLayer = L.geoJSON(dasGeo, {
      pane: "dasPoly",
      renderer: dasCanvas,
      style: (f) => dasStyle(f),
      onEachFeature: (f, layer) => {
        layer.on("click", (e) => {
          L.DomEvent.stopPropagation(e);
          const hid = getDasId(f.properties || {});
          state.selectedDas = hid;
          refreshStyles();
          showDasPopup(hid, f.properties || {}, e.latlng);
        });
      },
    });
  }

  function buildRivLayer() {
    if (!mapRef || !rivGeo || rivLayer) return;
    ensurePanes();
    rivLayer = L.geoJSON(rivGeo, {
      pane: "dasRiver",
      renderer: rivCanvas,
      style: (f) => rivStyle(f),
      onEachFeature: (f, layer) => {
        layer.on("click", (e) => {
          L.DomEvent.stopPropagation(e);
          const rp = getRivProps(f.properties || {});
          showRivPopup(rp, e.latlng);
        });
      },
    });
  }

  function dasStyle(f) {
    const p = f.properties || {};
    const sel = String(state.selectedDas) === getDasId(p);
    return {
      color: sel ? "#21cfc0" : (state.borders ? "rgba(255,255,255,0.62)" : "rgba(255,255,255,0)"),
      weight: sel ? 2.4 : (state.borders ? 0.95 : 0),
      fillColor: warnaDas(p),
      fillOpacity: sel ? Math.min(0.75, Math.max(0.28, state.opacity + 0.18)) : state.opacity,
    };
  }

  function rivStyle(f) {
    const rp = getRivProps(f.properties || {});
    const col = SNI_COLOR[rp.kelas] || "#25a1d8";
    const highlight = state.selectedDas && rp.hybas_id === String(state.selectedDas);
    return {
      color: col,
      weight: Math.min(3.8, (highlight ? 1.1 : 0.65) + (rp.ord - 1) * 0.55),
      opacity: highlight ? 1.0 : (state.selectedDas ? 0.45 : 0.88),
    };
  }

  function refreshStyles() {
    if (dasLayer) dasLayer.setStyle((f) => dasStyle(f));
    if (rivLayer) rivLayer.setStyle((f) => rivStyle(f));
  }

  function buildSparkline(h, activeIdx) {
    if (!h || !Array.isArray(h.q_series) || h.q_series.length < 2) return "";
    const qs = h.q_series.map(Number);
    const rs = Array.isArray(h.rain_3h) ? h.rain_3h.map(Number) : [];
    const n = qs.length;
    const W = 266, H = 68, pl = 4, pr = 4, pt = 6, pb = 14;
    const iw = W - pl - pr, ih = H - pt - pb;
    const qMax = Math.max(1e-3, ...qs, Number(h.q_base_m3s || 0) * 1.1);
    const rMax = Math.max(5, ...rs, 1);

    const bars = rs.map((r, i) => {
      const x = pl + (i / (n - 1)) * iw - 1.5;
      const bh = Math.max(0, (r / rMax) * (ih * 0.45));
      return `<rect x="${x.toFixed(1)}" y="${(pt + ih - bh).toFixed(1)}" width="3" height="${bh.toFixed(1)}" fill="rgba(56,189,248,0.42)"/>`;
    }).join("");

    const pts = qs.map((q, i) => {
      const x = pl + (i / (n - 1)) * iw;
      const y = pt + ih - (q / qMax) * ih;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    }).join(" ");

    const qBase = Number(h.q_base_m3s || 0);
    const by = pt + ih - (qBase / qMax) * ih;
    const baseLine = `<line x1="${pl}" y1="${by.toFixed(1)}" x2="${W - pr}" y2="${by.toFixed(1)}" stroke="rgba(255,255,255,0.32)" stroke-dasharray="3,2" stroke-width="1"/>`;

    let marker = "";
    if (activeIdx >= 0 && activeIdx < n) {
      const mx = pl + (activeIdx / (n - 1)) * iw;
      const my = pt + ih - (qs[activeIdx] / qMax) * ih;
      marker = `<line x1="${mx.toFixed(1)}" y1="${pt}" x2="${mx.toFixed(1)}" y2="${pt + ih}" stroke="#f3a317" stroke-width="1.4"/>`
        + `<circle cx="${mx.toFixed(1)}" cy="${my.toFixed(1)}" r="3.2" fill="#f3a317" stroke="#09131f" stroke-width="1"/>`;
    }

    const t0 = hidroData && hidroData.times ? fmtShortWib(hidroData.times[0]) : "0j";
    const tEnd = hidroData && hidroData.times ? fmtShortWib(hidroData.times[n - 1]) : "96j";
    return `<svg viewBox="0 0 ${W} ${H}" class="mh-spark" aria-label="Hidrograf Debit 0-96 jam">
      ${bars}${baseLine}
      <polyline points="${pts}" fill="none" stroke="#21cfc0" stroke-width="1.6"/>
      ${marker}
      <text x="${pl}" y="${H - 2}" font-size="8.5" fill="#94a3b8">${esc(t0)}</text>
      <text x="${W / 2}" y="${H - 2}" text-anchor="middle" font-size="8.5" fill="#94a3b8">Debit Q (garis) · Hujan 3j (batang)</text>
      <text x="${W - pr}" y="${H - 2}" text-anchor="end" font-size="8.5" fill="#94a3b8">${esc(tEnd)}</text>
    </svg>`;
  }

  function dasPopupHtml(hid, p) {
    const h = hidroData && hidroData.das ? hidroData.das[hid] : null;
    const step = getDasStep(h);
    const st = dasStatsById[hid];
    const pMaxBase = st ? st.pMax : Number(p.p_max_kw ?? 0);
    const area = Number(p.area_km2 ?? p.sub_area ?? p.SUB_AREA ?? 0);
    const elev = Number(p.elev_mean_m ?? p.elev_m ?? 0);
    const slope = Number(p.slope_mean_deg ?? p.slope_deg ?? 0);

    let dynBlock = "";
    if (h && step) {
      const stat = statusDariRasio(step.ratio);
      const pNow = pMaxBase > 0 ? pMaxBase * Math.min(10, Math.max(0, step.ratio)) : 0;
      dynBlock = `
        <div class="mh-pop-now">
          <div class="mh-pop-now-head">
            <span>🕒 ${esc(fmtWib(hidroData.times[step.i]))}</span>
            <span class="mh-st ${stat.cls}">${esc(stat.teks)}</span>
          </div>
          <div class="mh-pop-grid">
            <div><span>Hujan 3 Jam</span><strong>${fmtNum(step.rain, 2)} mm</strong></div>
            <div><span>Debit Q(t)</span><strong>${fmtNum(step.q, 2)} m³/s</strong></div>
            <div><span>Rasio Q/Qbase</span><strong>${fmtNum(step.ratio, 2)}×</strong></div>
            <div><span>Vol. Aliran 3j</span><strong>${fmtNum(step.vol3hJt, 2)} jt m³</strong></div>
            ${pMaxBase > 0 ? `<div><span>Daya Maks (t)</span><strong>${fmtPower(pNow)}</strong></div><div><span>Kelas Sesaat</span><strong>${esc(classifySni(pNow))}</strong></div>` : ""}
          </div>
        </div>
        ${buildSparkline(h, step.i)}`;
    } else if (h) {
      dynBlock = `<div class="mh-pop-warn">Waktu slider saat ini berada di luar rentang <code>das_hidrologi.json</code> (${esc(fmtShortWib(hidroData.times[0]))}–${esc(fmtShortWib(hidroData.times[hidroData.times.length - 1]))}).</div>`;
    } else {
      dynBlock = `<div class="mh-pop-warn">Data respons GFS (<code>das_hidrologi.json</code>) belum dimuat.</div>`;
    }

    const sum4d = h ? `
      <div class="mh-pop-4d">
        <b>Ringkasan 4 Hari:</b> Hujan ${fmtNum(Number(h.hujan_4h_mm), 1)} mm ·
        Limpasan ${fmtNum(Number(h.vol_limpasan_4h_m3) / 1e6, 2)} jt m³ ·
        Puncak ${fmtNum(Number(h.q_max_m3s), 2)} m³/s (${fmtNum(Number(h.rasio_peak), 2)}×)
      </div>` : "";

    return `
      <div class="mh-pop">
        <div class="mh-pop-title">Sub-DAS ${esc(hid)}</div>
        <div class="mh-pop-meta">
          Luas ${fmtNum(area, 1)} km² · Elev ${fmtNum(elev, 0)} m · Lereng ${fmtNum(slope, 1)}°${h ? ` · C=${fmtNum(Number(h.c_runoff), 2)}` : ""}
        </div>
        ${dynBlock}
        ${sum4d}
        <div class="mh-pop-foot">
          <span class="mh-muted">${pMaxBase > 0 ? `Baseline maks: ${fmtPower(pMaxBase)}` : "Aktifkan Sungai untuk estimasi daya"}</span>
          <a href="hidro.html" class="mh-pop-link">Simulator Turbin →</a>
        </div>
      </div>`;
  }

  function rivPopupHtml(rp) {
    const h = hidroData && hidroData.das ? hidroData.das[rp.hybas_id] : null;
    const step = getDasStep(h);
    const col = SNI_COLOR[rp.kelas] || "#21cfc0";
    const pNow = (step && rp.p_kw > 0) ? rp.p_kw * Math.min(10, Math.max(0, step.ratio)) : null;

    return `
      <div class="mh-pop">
        <div class="mh-pop-title">Segmen Sungai ${esc(rp.hyriv_id)}</div>
        <div class="mh-pop-meta">
          Sub-DAS ${esc(rp.hybas_id || "—")} · Orde Strahler ${esc(rp.ord)} · Panjang ${fmtNum(rp.len_km, 2)} km
        </div>
        <div class="mh-pop-grid">
          <div><span>Head Kotor (H)</span><strong>${fmtNum(rp.h_gross, 1)} m</strong></div>
          <div><span>Debit Base</span><strong>${fmtNum(rp.q_base, 2)} m³/s</strong></div>
          <div><span>Daya Base</span><strong>${fmtPower(rp.p_kw)}</strong></div>
          <div><span>Kelas SNI</span><strong><span class="mh-sni-dot" style="background:${col}"></span>${esc(rp.kelas)}</strong></div>
          ${pNow !== null ? `<div><span>Daya @ ${esc(fmtShortWib(hidroData.times[step.i]))}</span><strong>${fmtPower(pNow)}</strong></div><div><span>Rasio Q(t)</span><strong>${fmtNum(step.ratio, 2)}×</strong></div>` : ""}
        </div>
        <div class="mh-pop-foot">
          <span class="mh-muted">Screening η=0,60 · k_head=0,85</span>
          <a href="hidro.html" class="mh-pop-link">Simulator Turbin →</a>
        </div>
      </div>`;
  }

  function showDasPopup(hid, props, latlng) {
    openPopupTarget = { kind: "das", id: hid, props, latlng };
    if (activePopup) mapRef.closePopup(activePopup);
    activePopup = L.popup({ maxWidth: 300, minWidth: 265, className: "mh-das-popup" })
      .setLatLng(latlng)
      .setContent(dasPopupHtml(hid, props))
      .openOn(mapRef);
  }

  function showRivPopup(rp, latlng) {
    openPopupTarget = { kind: "riv", id: rp.hyriv_id, props: rp, latlng };
    if (activePopup) mapRef.closePopup(activePopup);
    activePopup = L.popup({ maxWidth: 290, minWidth: 245, className: "mh-das-popup" })
      .setLatLng(latlng)
      .setContent(rivPopupHtml(rp))
      .openOn(mapRef);
  }

  function refreshPopup() {
    if (!activePopup || !openPopupTarget || !mapRef || !mapRef.hasLayer(activePopup)) return;
    if (openPopupTarget.kind === "das") {
      activePopup.setContent(dasPopupHtml(openPopupTarget.id, openPopupTarget.props));
    } else if (openPopupTarget.kind === "riv") {
      activePopup.setContent(rivPopupHtml(openPopupTarget.props));
    }
  }

  function setStatus(msg, isErr = false) {
    const el = document.getElementById("mh-das-status");
    if (!el) return;
    el.textContent = msg || "";
    el.style.display = msg ? "block" : "none";
    el.classList.toggle("err", !!isErr);
  }

  function updateLegend() {
    const box = document.getElementById("mh-das-legend");
    if (!box) return;
    const def = COLOR_MODES[state.colorBy] || COLOR_MODES.rain_3h;
    let html = "";
    if (state.showDas) {
      html += `<div class="mh-leg-head"><span>${esc(def.short)}</span><span class="mh-leg-unit">${esc(def.unit)}</span></div>`;
      html += `<div class="mh-leg-bar" style="background:${gradCss(def.stops)}"></div>`;
      html += `<div class="mh-leg-ticks">${def.ticks.map((t) => `<span>${esc(t)}</span>`).join("")}</div>`;
    }
    if (state.showRiv) {
      html += `<div class="mh-leg-sni-title">Jaringan Sungai (SNI 8396:2019)</div>`;
      html += `<div class="mh-leg-sni">${SNI_DEF.map((s) =>
        `<span><i style="background:${s.color}"></i>${esc(s.name)}</span>`
      ).join("")}</div>`;
    }
    box.innerHTML = html;
    box.style.display = html ? "block" : "none";
  }

  function updateTimeBadge() {
    const el = document.getElementById("mh-das-time");
    if (!el) return;
    const def = COLOR_MODES[state.colorBy] || COLOR_MODES.rain_3h;
    if (!hidroData) {
      el.innerHTML = hidroLoadError
        ? `<span class="mh-t-warn">Data GFS hidro belum tersedia (${esc(hidroLoadError)})</span>`
        : `<span class="mh-t-muted">Data hidro dimuat saat layer diaktifkan</span>`;
      return;
    }
    if (state.timeIdx >= 0) {
      const fs = hidroData.fsteps ? `f+${String(hidroData.fsteps[state.timeIdx]).padStart(3, "0")}` : `t=${state.timeIdx}`;
      el.innerHTML = `<span><b>Jam DAS:</b> ${esc(fmtWib(hidroData.times[state.timeIdx]))}</span><span class="mh-t-pill">${esc(fs)}</span>`;
    } else if (def && def.dynamic) {
      const t0 = fmtShortWib(hidroData.times[0]);
      const t1 = fmtShortWib(hidroData.times[hidroData.times.length - 1]);
      el.innerHTML = `<span class="mh-t-warn">Di luar rentang hidro (${esc(t0)}–${esc(t1)})</span>`;
    } else {
      el.innerHTML = `<span class="mh-t-muted">Mode statis / ringkasan 4 hari</span>`;
    }
  }

  function updateToggleDot() {
    const btn = document.getElementById("mh-das-toggle");
    if (!btn) return;
    btn.classList.toggle("active", state.showDas || state.showRiv);
  }

  async function applyVisibility() {
    if (!mapRef) return;
    try {
      const def = COLOR_MODES[state.colorBy] || COLOR_MODES.rain_3h;
      if (state.showDas || state.showRiv) {
        await ensureHidroLoaded();
        syncTimeIndex();
      }
      if (state.showDas) {
        await ensureDasLoaded();
        if (def && def.needsRiv && !rivGeo) await ensureRivLoaded();
        buildDasLayer();
        if (dasLayer && !mapRef.hasLayer(dasLayer)) dasLayer.addTo(mapRef);
      } else if (dasLayer && mapRef.hasLayer(dasLayer)) {
        mapRef.removeLayer(dasLayer);
      }

      if (state.showRiv) {
        await ensureRivLoaded();
        buildRivLayer();
        if (rivLayer && !mapRef.hasLayer(rivLayer)) rivLayer.addTo(mapRef);
      } else if (rivLayer && mapRef.hasLayer(rivLayer)) {
        mapRef.removeLayer(rivLayer);
      }

      refreshStyles();
      updateLegend();
      updateTimeBadge();
      updateToggleDot();
      refreshPopup();
    } catch (_) {
      updateToggleDot();
    }
  }

  function injectStyles() {
    if (document.getElementById("mh-das-style")) return;
    const st = document.createElement("style");
    st.id = "mh-das-style";
    st.textContent = `
      #mh-das-dock {
        position: fixed;
        top: 158px;
        right: 14px;
        z-index: 819;
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        gap: 6px;
        font-family: 'Geologica', system-ui, -apple-system, sans-serif;
        color: #e9f5ff;
      }
      #mh-das-toggle {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 7px 12px;
        border-radius: 999px;
        background: rgba(11, 22, 36, 0.88);
        backdrop-filter: blur(8px);
        border: 1px solid rgba(56, 189, 248, 0.45);
        color: #e9f5ff;
        font: 700 11.5px/1 'Geologica', system-ui, sans-serif;
        cursor: pointer;
        box-shadow: 0 4px 14px rgba(0, 0, 0, 0.45);
        transition: background .15s, border-color .15s;
        white-space: nowrap;
      }
      #mh-das-toggle:hover { background: rgba(20, 44, 70, 0.95); border-color: #21cfc0; }
      #mh-das-toggle.active { border-color: #21cfc0; background: rgba(14, 48, 62, 0.94); }
      #mh-das-toggle .mh-dot {
        width: 7px; height: 7px; border-radius: 50%; background: #64748b;
      }
      #mh-das-toggle.active .mh-dot { background: #21cfc0; box-shadow: 0 0 6px #21cfc0; }
      #mh-das-panel {
        width: 266px;
        max-height: calc(100vh - 280px);
        overflow-y: auto;
        padding: 11px 12px;
        border-radius: 12px;
        background: rgba(10, 20, 33, 0.92);
        backdrop-filter: blur(10px);
        border: 1px solid rgba(33, 207, 192, 0.35);
        box-shadow: 0 10px 26px rgba(0, 0, 0, 0.52);
        font-size: 11.5px;
        line-height: 1.4;
      }
      #mh-das-panel[hidden] { display: none !important; }
      .mh-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 7px; }
      .mh-chk { display: flex; align-items: center; gap: 7px; cursor: pointer; font-weight: 600; color: #e2e8f0; }
      .mh-chk input { accent-color: #21cfc0; width: 14px; height: 14px; cursor: pointer; }
      .mh-lbl { display: flex; justify-content: space-between; font-size: 10.5px; color: #94a3b8; margin: 7px 0 3px; font-weight: 600; }
      #mh-das-color, #mh-das-opacity { width: 100%; }
      #mh-das-color {
        background: #0f2134; color: #e9f5ff;
        border: 1px solid rgba(148, 163, 184, 0.35);
        border-radius: 7px; padding: 6px 8px;
        font: 600 11px/1.2 'Geologica', system-ui, sans-serif;
      }
      #mh-das-opacity { accent-color: #21cfc0; cursor: pointer; }
      #mh-das-time {
        margin-top: 8px; padding: 5px 8px; border-radius: 7px;
        background: rgba(15, 33, 52, 0.85);
        border: 1px solid rgba(148, 163, 184, 0.2);
        font-size: 10.5px; display: flex; justify-content: space-between; align-items: center; gap: 6px;
      }
      .mh-t-pill { background: rgba(33, 207, 192, 0.2); color: #21cfc0; padding: 1px 5px; border-radius: 4px; font-weight: 700; font-size: 9.5px; }
      .mh-t-warn { color: #fbbf24; font-weight: 600; }
      .mh-t-muted { color: #94a3b8; }
      #mh-das-status { margin-top: 6px; font-size: 10.5px; color: #38bdf8; }
      #mh-das-status.err { color: #f87171; }
      #mh-das-legend { margin-top: 9px; padding-top: 8px; border-top: 1px solid rgba(148, 163, 184, 0.2); }
      .mh-leg-head { display: flex; justify-content: space-between; font-size: 10.5px; font-weight: 700; color: #e2e8f0; margin-bottom: 4px; }
      .mh-leg-unit { color: #94a3b8; font-weight: 500; font-size: 9.5px; }
      .mh-leg-bar { height: 9px; border-radius: 4px; border: 1px solid rgba(255, 255, 255, 0.2); }
      .mh-leg-ticks { display: flex; justify-content: space-between; font-size: 9.5px; color: #cbd5e1; margin-top: 2px; }
      .mh-leg-sni-title { font-size: 10px; font-weight: 700; color: #cbd5e1; margin: 7px 0 4px; }
      .mh-leg-sni { display: flex; flex-wrap: wrap; gap: 5px 8px; font-size: 9.5px; color: #cbd5e1; }
      .mh-leg-sni i { display: inline-block; width: 11px; height: 3.5px; border-radius: 2px; margin-right: 4px; vertical-align: middle; }
      .mh-panel-foot { display: flex; justify-content: space-between; align-items: center; margin-top: 8px; padding-top: 6px; border-top: 1px solid rgba(148, 163, 184, 0.16); font-size: 10px; color: #94a3b8; }
      .mh-panel-foot a, .mh-pop-link { color: #21cfc0; text-decoration: none; font-weight: 700; }
      .mh-panel-foot a:hover, .mh-pop-link:hover { text-decoration: underline; }
      .mh-btn-xs {
        background: transparent; border: 1px solid rgba(148,163,184,0.35); color: #cbd5e1;
        border-radius: 5px; padding: 2px 6px; font-size: 9.5px; cursor: pointer;
      }
      .mh-btn-xs:hover { border-color: #21cfc0; color: #fff; }
      .mh-das-popup .leaflet-popup-content-wrapper {
        background: rgba(10, 20, 33, 0.96); color: #e9f5ff;
        border: 1px solid rgba(33, 207, 192, 0.48); border-radius: 10px;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.58);
      }
      .mh-das-popup .leaflet-popup-tip { background: rgba(10, 20, 33, 0.96); }
      .mh-das-popup .leaflet-popup-content { margin: 10px 11px; font-family: 'Geologica', system-ui, sans-serif; }
      .mh-pop-title { font-size: 13px; font-weight: 800; color: #38bdf8; }
      .mh-pop-meta { font-size: 10px; color: #94a3b8; margin: 2px 0 7px; }
      .mh-pop-now { background: rgba(19, 39, 60, 0.8); border: 1px solid rgba(33, 207, 192, 0.25); border-radius: 7px; padding: 6px 7px; margin-bottom: 6px; }
      .mh-pop-now-head { display: flex; justify-content: space-between; align-items: center; font-size: 10px; font-weight: 700; margin-bottom: 5px; }
      .mh-st { padding: 1px 6px; border-radius: 999px; font-size: 9px; font-weight: 700; }
      .mh-st-lo { background: rgba(34,197,94,0.2); color: #4ade80; }
      .mh-st-md { background: rgba(245,158,11,0.22); color: #fbbf24; }
      .mh-st-hi { background: rgba(244,91,105,0.25); color: #fb7185; }
      .mh-st-na { background: rgba(148,163,184,0.2); color: #cbd5e1; }
      .mh-pop-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 8px; }
      .mh-pop-grid span { display: block; font-size: 9px; color: #94a3b8; }
      .mh-pop-grid strong { font-size: 11px; color: #f8fafc; }
      .mh-sni-dot { display: inline-block; width: 7px; height: 7px; border-radius: 50%; margin-right: 4px; vertical-align: middle; }
      .mh-spark { width: 100%; height: auto; display: block; background: rgba(7, 15, 25, 0.65); border-radius: 6px; margin: 5px 0; }
      .mh-pop-4d { font-size: 9.5px; color: #cbd5e1; background: rgba(255,255,255,0.04); padding: 4px 6px; border-radius: 5px; }
      .mh-pop-warn { font-size: 10px; color: #fbbf24; margin: 5px 0; }
      .mh-pop-foot { display: flex; justify-content: space-between; align-items: center; margin-top: 7px; font-size: 9.5px; }
      .mh-muted { color: #94a3b8; }
      @media (max-width: 640px) {
        #mh-das-dock { right: 10px; }
        #mh-das-toggle { padding: 6px 10px; font-size: 10.5px; }
        #mh-das-panel { width: 238px; max-height: calc(100vh - 250px); }
      }
    `;
    document.head.appendChild(st);
  }

  function buildUI() {
    if (document.getElementById("mh-das-dock")) return;
    injectStyles();
    const dock = document.createElement("div");
    dock.id = "mh-das-dock";
    const opts = Object.entries(COLOR_MODES).map(([k, v]) =>
      `<option value="${k}"${k === state.colorBy ? " selected" : ""}>${esc(v.label)}</option>`
    ).join("");

    dock.innerHTML = `
      <button type="button" id="mh-das-toggle" aria-expanded="false" aria-controls="mh-das-panel">
        <span class="mh-dot" aria-hidden="true"></span>
        <span>Layer DAS &amp; Sungai</span>
      </button>
      <div id="mh-das-panel" hidden>
        <div class="mh-row">
          <label class="mh-chk"><input type="checkbox" id="mh-chk-das"> Cakupan Sub-DAS (148)</label>
        </div>
        <div class="mh-row">
          <label class="mh-chk"><input type="checkbox" id="mh-chk-riv"> Jaringan Sungai (SNI)</label>
        </div>
        <div class="mh-row">
          <label class="mh-chk"><input type="checkbox" id="mh-chk-borders" checked> Garis Batas Sub-DAS</label>
        </div>
        <div class="mh-lbl"><span>Warna Poligon DAS</span></div>
        <select id="mh-das-color">${opts}</select>
        <div class="mh-lbl"><span>Opasitas DAS</span><span id="mh-das-op-val">${Math.round(state.opacity * 100)}%</span></div>
        <input type="range" id="mh-das-opacity" min="0" max="0.75" step="0.02" value="${state.opacity}">
        <div id="mh-das-time"></div>
        <div id="mh-das-status" style="display:none"></div>
        <div id="mh-das-legend" style="display:none"></div>
        <div class="mh-panel-foot">
          <button type="button" class="mh-btn-xs" id="mh-das-reset">Reset Pilihan</button>
          <a href="hidro.html">Halaman Detail →</a>
        </div>
      </div>
    `;
    document.body.appendChild(dock);

    if (typeof L !== "undefined" && L.DomEvent) {
      L.DomEvent.disableClickPropagation(dock);
      L.DomEvent.disableScrollPropagation(dock);
    }

    const toggle = document.getElementById("mh-das-toggle");
    const panel = document.getElementById("mh-das-panel");
    toggle.addEventListener("click", () => {
      state.open = !state.open;
      panel.hidden = !state.open;
      toggle.setAttribute("aria-expanded", String(state.open));
      if (state.open) {
        ensureHidroLoaded().then(() => { syncTimeIndex(); updateTimeBadge(); });
      }
    });

    document.getElementById("mh-chk-das").addEventListener("change", (e) => {
      state.showDas = e.target.checked;
      applyVisibility();
    });
    document.getElementById("mh-chk-riv").addEventListener("change", (e) => {
      state.showRiv = e.target.checked;
      applyVisibility();
    });
    document.getElementById("mh-chk-borders").addEventListener("change", (e) => {
      state.borders = e.target.checked;
      refreshStyles();
    });
    document.getElementById("mh-das-color").addEventListener("change", async (e) => {
      state.colorBy = e.target.value;
      const def = COLOR_MODES[state.colorBy] || COLOR_MODES.rain_3h;
      if (state.showDas && def && def.needsRiv && !rivGeo) {
        await ensureRivLoaded();
      }
      refreshStyles();
      updateLegend();
      updateTimeBadge();
      refreshPopup();
    });
    document.getElementById("mh-das-opacity").addEventListener("input", (e) => {
      state.opacity = parseFloat(e.target.value);
      document.getElementById("mh-das-op-val").textContent = `${Math.round(state.opacity * 100)}%`;
      refreshStyles();
    });
    document.getElementById("mh-das-reset").addEventListener("click", () => {
      state.selectedDas = null;
      openPopupTarget = null;
      if (activePopup && mapRef) mapRef.closePopup(activePopup);
      refreshStyles();
    });

    posDock();
    updateTimeBadge();
  }

  function posDock() {
    const dock = document.getElementById("mh-das-dock");
    if (!dock) return;
    const navBtn = document.getElementById("nav-hidro-btn");
    const ref = navBtn || document.querySelector(".zoom-baris") || document.querySelector(".alat");
    if (!ref) return;
    const r = ref.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return;
    const gap = window.innerWidth <= 640 ? 6 : 8;
    dock.style.top = Math.round(r.bottom + gap) + "px";
    dock.style.right = Math.max(8, Math.round(window.innerWidth - r.right)) + "px";
  }

  function attachMap(m) {
    if (mapRef || !m) return;
    mapRef = m;
    ensurePanes();
    mapRef.on("popupclose", (e) => {
      if (e.popup === activePopup) {
        activePopup = null;
        openPopupTarget = null;
      }
    });
    posDock();
  }

  window.__mhDasOnFrame = function (validTime) {
    if (!validTime) return;
    state.validTime = validTime;
    syncTimeIndex(validTime);
    if (state.showDas || state.showRiv) {
      refreshStyles();
      refreshPopup();
    }
    updateTimeBadge();
  };

  function boot() {
    buildUI();
    window.addEventListener("resize", posDock);
    document.addEventListener("fullscreenchange", posDock);
    setTimeout(posDock, 350);
    setTimeout(posDock, 1100);
    const navBtn = document.getElementById("nav-hidro-btn");
    if (navBtn && typeof MutationObserver !== "undefined") {
      new MutationObserver(posDock).observe(navBtn, { attributes: true, attributeFilter: ["style", "class"] });
    }
    if (navBtn && typeof ResizeObserver !== "undefined") {
      new ResizeObserver(posDock).observe(navBtn);
    }

    let tries = 0;
    const timer = setInterval(() => {
      tries += 1;
      if (window.__MH_MAP) {
        attachMap(window.__MH_MAP);
        clearInterval(timer);
      } else if (tries > 150) {
        clearInterval(timer);
        setStatus("Peta utama belum terhubung (cek hook app.js).", true);
      }
    }, 100);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
