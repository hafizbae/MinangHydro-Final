/* =====================================================================
 * Intro animasi pembuka MINANGHYDRO
 * 1. Perakitan Rumah Gadang (SVG vektor, warna asli logo)
 * 2. Banjir kiri-kanan + buih putih tipis, naik menutup setengah rumah
 * 3. Banjir surut -> membentuk ombak, pin, titik oranye -> logo asli
 * 4. Kabut peta memudar, logo terbang tepat ke posisi .logo-tengah
 * Klik / ketuk layar atau tekan Esc untuk langsung lewati.
 * ===================================================================== */
(function () {
  "use strict";

  const CFG = {
    // Warna persis dari hasil ekstraksi logominanghydro.png
    COLOR_PIN: "#1576A6",
    COLOR_BLUE: "#25A1D8",
    COLOR_TEAL: "#21CFC0",
    COLOR_DOT: "#F3A317",
    COLOR_FOAM: "#FFFFFF",

    // Durasi tiap fase (milidetik)
    HOUSE_MS: 1100,        // Fase 1: perakitan Rumah Gadang (0,5 - 1 dtk)
    FLOOD_SURGE_MS: 1000,  // Fase 2a: banjir kiri-kanan masuk & naik
    FLOOD_HOLD_MS: 350,   // Jeda singkat saat rumah setengah terendam
    FLOOD_EBB_MS: 950,    // Fase 2b: banjir surut + ombak/pin/titik terbentuk
    LOGO_HOLD_MS: 600,    // Jeda logo utuh di tengah sebelum terbang
    FLY_MS: 1000,          // Fase 3: terbang ke posisi asli tengah-atas

    // Efek buram gelap kebiruan pada peta
    BLUR_PX: 10,

    // Penyetelan halus vektor terhadap PNG asli (ubah bila perlu)
    VEC_OFFSET_X: 0,      // persen, misal -1.5 atau 2
    VEC_OFFSET_Y: 0,      // persen
    VEC_SCALE: 1,

    // Cadangan alamat gambar jika .logo-tengah belum terbaca
    FALLBACK_LOGO: "img/logo-minanghydro.png",
    TARGET_SELECTOR: ".logo-tengah",
  };

  // Langsung sembunyikan logo asli sejak frame pertama supaya tidak berkedip
  const style = document.createElement("style");
  style.id = "mh-intro-style";
  style.textContent = `
    html.mh-intro-active ${CFG.TARGET_SELECTOR} {
      visibility: hidden !important;
      opacity: 0 !important;
      transition: none !important;
    }
    ${CFG.TARGET_SELECTOR} {
      will-change: opacity;
    }

    #mh-intro {
      position: fixed;
      inset: 0;
      z-index: 99999;
      overflow: hidden;
      cursor: pointer;
      user-select: none;
      -webkit-tap-highlight-color: transparent;
      transition: opacity 220ms ease;
    }

    #mh-intro-bg {
      position: absolute;
      inset: 0;
      background:
        radial-gradient(circle at 50% 44%,
          rgba(21, 118, 166, 0.24) 0%,
          rgba(8, 22, 38, 0.72) 55%,
          rgba(4, 12, 24, 0.88) 100%);
      -webkit-backdrop-filter: blur(${CFG.BLUR_PX}px);
      backdrop-filter: blur(${CFG.BLUR_PX}px);
      opacity: 1;
      transition:
        opacity ${CFG.FLY_MS}ms cubic-bezier(0.22, 1, 0.36, 1),
        -webkit-backdrop-filter ${CFG.FLY_MS}ms ease,
        backdrop-filter ${CFG.FLY_MS}ms ease;
    }

    #mh-intro.mh-phase-fly #mh-intro-bg {
      opacity: 0;
      -webkit-backdrop-filter: blur(0px);
      backdrop-filter: blur(0px);
    }

    /* ---- Lapisan banjir kiri-kanan ---- */
    #mh-flood {
      position: absolute;
      left: 0;
      right: 0;
      bottom: 0;
      pointer-events: none;
      overflow: hidden;
      z-index: 15;
    }

    .mh-wave-bank {
      position: absolute;
      left: 0;
      right: 0;
      bottom: 0;
      width: 100%;
    }

    .mh-wave-arm {
      position: absolute;
      bottom: 0;
      width: 58vw;
      height: 100%;
      will-change: transform, opacity;
      opacity: 0;
    }

    .mh-wave-arm--l {
      left: -4vw;
      transform: translate3d(-102%, 38%, 0);
    }

    .mh-wave-arm--r {
      right: -4vw;
      transform: translate3d(102%, 38%, 0);
    }

    .mh-wave-arm svg {
      display: block;
      width: 100%;
      height: 100%;
    }

    /* Saat banjir masuk dari kiri & kanan */
    #mh-intro.mh-phase-flood .mh-wave-arm {
      opacity: 1;
      transform: translate3d(0%, 0%, 0);
      transition:
        transform ${CFG.FLOOD_SURGE_MS}ms cubic-bezier(0.22, 0.9, 0.32, 1),
        opacity 180ms ease;
    }

    #mh-intro.mh-phase-flood .mh-wave-bank--mid .mh-wave-arm {
      transition-delay: 60ms;
    }

    #mh-intro.mh-phase-flood .mh-wave-bank--front .mh-wave-arm {
      transition-delay: 120ms;
    }

    /* Saat air tenang sesaat (aliran halus ke samping) */
    #mh-intro.mh-phase-flood .mh-wave-arm svg {
      animation: mhWaveDrift 2.2s ease-in-out infinite alternate;
    }
    #mh-intro.mh-phase-flood .mh-wave-arm--r svg {
      animation-direction: alternate-reverse;
    }

    @keyframes mhWaveDrift {
      from { transform: translateX(-1.5%) translateY(0); }
      to   { transform: translateX(1.5%) translateY(-4px); }
    }

    /* Saat banjir surut turun */
    #mh-intro.mh-phase-ebb .mh-wave-arm {
      opacity: 0;
      transform: translate3d(0%, 108%, 0);
      transition:
        transform ${CFG.FLOOD_EBB_MS}ms cubic-bezier(0.55, 0, 0.8, 0.45),
        opacity ${CFG.FLOOD_EBB_MS}ms ease;
    }

    /* Pengisi tengah tipis agar tidak pernah ada celah sambungan */
    #mh-flood-fill {
      position: absolute;
      left: 0;
      right: 0;
      bottom: 0;
      height: 76%;
      background: linear-gradient(
        180deg,
        rgba(37, 161, 216, 0.0) 0%,
        rgba(21, 118, 166, 0.55) 42%,
        rgba(12, 65, 102, 0.82) 100%
      );
      opacity: 0;
      transform: translateY(45%);
      transition:
        opacity ${CFG.FLOOD_SURGE_MS * 0.7}ms ease,
        transform ${CFG.FLOOD_SURGE_MS}ms cubic-bezier(0.22, 0.9, 0.32, 1);
    }

    #mh-intro.mh-phase-flood #mh-flood-fill {
      opacity: 1;
      transform: translateY(0%);
    }

    #mh-intro.mh-phase-ebb #mh-flood-fill {
      opacity: 0;
      transform: translateY(105%);
      transition:
        opacity ${CFG.FLOOD_EBB_MS * 0.85}ms ease,
        transform ${CFG.FLOOD_EBB_MS}ms cubic-bezier(0.55, 0, 0.8, 0.45);
    }

    /* ---- Panggung Logo Tengah (SVG vektor -> PNG asli) ---- */
    #mh-logo-stage {
      position: fixed;
      z-index: 20;
      transform-origin: 0 0;
      will-change: transform;
      pointer-events: none;
    }

    #mh-intro.mh-phase-fly #mh-logo-stage {
      transition: transform ${CFG.FLY_MS}ms cubic-bezier(0.22, 1, 0.36, 1);
    }

    .mh-vec-wrap {
      position: absolute;
      inset: 0;
      transform: translate(${CFG.VEC_OFFSET_X}%, ${CFG.VEC_OFFSET_Y}%) scale(${CFG.VEC_SCALE});
      transform-origin: center center;
      filter: drop-shadow(0 8px 24px rgba(0, 0, 0, 0.42));
      transition: opacity 320ms ease, filter ${CFG.FLY_MS}ms cubic-bezier(0.22, 1, 0.36, 1);
    }

    #mh-intro.mh-phase-real .mh-vec-wrap,
    #mh-intro.mh-phase-fly .mh-vec-wrap {
      opacity: 0;
    }

    .mh-vec-layer {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      overflow: visible;
    }

    /* Fase 1: Perakitan Rumah Gadang */
    .mh-pillar {
      transform: scaleY(0);
      opacity: 0;
      transition: transform 340ms cubic-bezier(0.22, 1, 0.36, 1), opacity 160ms ease;
    }
    .mh-pillar--l { transform-origin: 840px 998px; }
    .mh-pillar--r { transform-origin: 1208px 1058px; }

    #mh-intro.mh-phase-house .mh-pillar {
      transform: scaleY(1);
      opacity: 1;
    }

    .mh-vec-wings {
      opacity: 0;
      clip-path: inset(60% 50% 40% 50%);
      transition:
        clip-path 480ms cubic-bezier(0.22, 1, 0.36, 1) 180ms,
        opacity 200ms ease 160ms;
    }

    #mh-intro.mh-phase-house .mh-vec-wings {
      opacity: 1;
      clip-path: inset(0% 0% 0% 0%);
    }

    .mh-vec-center {
      opacity: 0;
      clip-path: inset(100% 0% 0% 0%);
      transition:
        clip-path 460ms cubic-bezier(0.18, 0.95, 0.3, 1) 360ms,
        opacity 180ms ease 340ms;
    }

    #mh-intro.mh-phase-house .mh-vec-center {
      opacity: 1;
      clip-path: inset(0% 0% 0% 0%);
    }

    /* Fase 2b: Ombak logo, pin, dan titik oranye terbentuk */
    .mh-logo-wave {
      stroke-dasharray: 1;
      stroke-dashoffset: 1;
      transition: stroke-dashoffset 480ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    .mh-logo-wave--bot {
      transition-delay: 80ms;
    }

    #mh-intro.mh-phase-ebb .mh-logo-wave {
      stroke-dashoffset: 0;
    }

    .mh-pin-stroke {
      stroke-dasharray: 1;
      stroke-dashoffset: 1;
      transition: stroke-dashoffset 600ms cubic-bezier(0.4, 0, 0.2, 1) 60ms;
    }

    #mh-intro.mh-phase-ebb .mh-pin-stroke {
      stroke-dashoffset: 0;
    }

    .mh-dot {
      transform-origin: 1327px 525px;
      transform: scale(0);
      opacity: 0;
      transition:
        transform 340ms cubic-bezier(0.34, 1.56, 0.64, 1) 360ms,
        opacity 140ms ease 340ms;
    }

    #mh-intro.mh-phase-ebb .mh-dot {
      transform: scale(1);
      opacity: 1;
    }

    /* Teks SVG MinangHydro di dalam intro */
    .mh-logo-text {
      opacity: 0;
      transform: translateY(18px);
      transition: opacity 420ms ease 260ms, transform 420ms cubic-bezier(0.22, 1, 0.36, 1) 260ms;
    }
    #mh-intro.mh-phase-ebb .mh-logo-text,
    #mh-intro.mh-phase-real .mh-logo-text,
    #mh-intro.mh-phase-fly .mh-logo-text {
      opacity: 1;
      transform: translateY(0);
    }
    #mh-intro.mh-phase-real .mh-vec-wrap,
    #mh-intro.mh-phase-fly .mh-vec-wrap {
      opacity: 1 !important;
    }

    /* Logo PNG lama tidak dipakai agar 100% identik dengan SVG */
    #mh-real-logo {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: contain;
      opacity: 0;
      filter: drop-shadow(0 8px 24px rgba(0, 0, 0, 0.38));
      transition: opacity 320ms ease, filter ${CFG.FLY_MS}ms ease;
    }

    #mh-intro.mh-phase-real #mh-real-logo,
    #mh-intro.mh-phase-fly #mh-real-logo {
      opacity: 0 !important;
    }

    #mh-intro.mh-phase-fly #mh-real-logo {
      filter: drop-shadow(0 2px 6px rgba(0, 0, 0, 0.7));
    }

    /* Petunjuk kecil lewati di pojok bawah */
    #mh-intro-skip {
      position: absolute;
      bottom: 18px;
      left: 50%;
      transform: translateX(-50%);
      z-index: 30;
      font: 500 11px/1 system-ui, -apple-system, "Segoe UI", sans-serif;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: rgba(255, 255, 255, 0.45);
      pointer-events: none;
      transition: opacity 250ms ease;
    }

    #mh-intro.mh-phase-fly #mh-intro-skip {
      opacity: 0;
    }
  `;

  (document.head || document.documentElement).appendChild(style);
  document.documentElement.classList.add("mh-intro-active");

  function buatWaveSVG(fill, dFill, dFoam, foamWidth, opacity) {
    return `
      <svg viewBox="0 0 1000 500" preserveAspectRatio="none" aria-hidden="true">
        <path d="${dFill}" fill="${fill}" fill-opacity="${opacity}"></path>
        <path d="${dFoam}" fill="none" stroke="${CFG.COLOR_FOAM}" stroke-opacity="0.82"
              stroke-width="${foamWidth}" stroke-linecap="round"
              vector-effect="non-scaling-stroke"></path>
      </svg>`;
  }

  function mulaiIntro() {
    const target = document.querySelector(CFG.TARGET_SELECTOR);
    const logoSrc = (target && target.getAttribute("src")) || CFG.FALLBACK_LOGO;

    // Preload PNG asli agar siap tanpa jeda saat cross-fade
    const preload = new Image();
    preload.src = logoSrc;

    // Jika pengguna mengaktifkan mode kurangi animasi, tampilkan fade singkat
    const reduced =
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const root = document.createElement("div");
    root.id = "mh-intro";
    root.setAttribute("aria-hidden", "true");

    // Susun lapisan gelombang kiri-kanan dengan buih putih tipis di puncaknya
    const waveBackL = buatWaveSVG(
      CFG.COLOR_PIN,
      "M 0 100 Q 170 42 350 108 T 700 84 T 1000 120 L 1000 500 L 0 500 Z",
      "M 0 100 Q 170 42 350 108 T 700 84 T 1000 120",
      3, 0.72
    );
    const waveBackR = buatWaveSVG(
      CFG.COLOR_PIN,
      "M 0 120 Q 160 66 330 112 T 680 86 T 1000 96 L 1000 500 L 0 500 Z",
      "M 0 120 Q 160 66 330 112 T 680 86 T 1000 96",
      3, 0.72
    );
    const waveMidL = buatWaveSVG(
      CFG.COLOR_BLUE,
      "M 0 142 Q 180 88 370 146 T 730 118 T 1000 148 L 1000 500 L 0 500 Z",
      "M 0 142 Q 180 88 370 146 T 730 118 T 1000 148",
      2.6, 0.64
    );
    const waveMidR = buatWaveSVG(
      CFG.COLOR_BLUE,
      "M 0 148 Q 190 96 380 142 T 720 112 T 1000 134 L 1000 500 L 0 500 Z",
      "M 0 148 Q 190 96 380 142 T 720 112 T 1000 134",
      2.6, 0.64
    );
    const waveFrontL = buatWaveSVG(
      CFG.COLOR_TEAL,
      "M 0 196 Q 170 156 360 202 T 740 176 T 1000 198 L 1000 500 L 0 500 Z",
      "M 0 196 Q 170 156 360 202 T 740 176 T 1000 198",
      2, 0.34
    );
    const waveFrontR = buatWaveSVG(
      CFG.COLOR_TEAL,
      "M 0 198 Q 175 152 365 204 T 735 170 T 1000 190 L 1000 500 L 0 500 Z",
      "M 0 198 Q 175 152 365 204 T 735 170 T 1000 190",
      2, 0.34
    );

    const vb = "292.2 273.4 1463.6 1500";

    root.innerHTML = `
      <div id="mh-intro-bg"></div>

      <div id="mh-logo-stage">
        <div class="mh-vec-wrap">
          <!-- Tiang vertikal Rumah Gadang -->
          <svg class="mh-vec-layer" viewBox="${vb}" aria-hidden="true">
            <rect class="mh-pillar mh-pillar--l" x="824" y="876" width="32" height="122" fill="${CFG.COLOR_BLUE}" />
            <rect class="mh-pillar mh-pillar--r" x="1192" y="876" width="32" height="182" fill="${CFG.COLOR_BLUE}" />
          </svg>

          <!-- Gonjong samping kiri & kanan (biru cerah) -->
          <svg class="mh-vec-layer mh-vec-wings" viewBox="${vb}" aria-hidden="true">
            <path fill="${CFG.COLOR_BLUE}" d="M 730 882 Q 785 785 776 592 Q 852 722 976 742 L 970 766 Q 866 738 800 650 Q 804 776 778 854 L 892 854 L 892 882 Z" />
            <path fill="${CFG.COLOR_BLUE}" d="M 1318 882 Q 1263 785 1272 592 Q 1196 722 1072 742 L 1078 766 Q 1182 738 1248 650 Q 1244 776 1270 854 L 1156 854 L 1156 882 Z" />
          </svg>

          <!-- Gonjong tengah (hijau toska) -->
          <svg class="mh-vec-layer mh-vec-center" viewBox="${vb}" aria-hidden="true">
            <path fill="${CFG.COLOR_TEAL}" d="M 882 882 Q 992 742 1024 520 Q 1056 742 1166 882 L 1132 882 Q 1042 758 1024 612 Q 1006 758 916 882 Z" />
          </svg>

          <!-- Dua gelombang logo (dipotong rapi di dalam pin) + outline pin + titik oranye -->
          <svg class="mh-vec-layer" viewBox="${vb}" aria-hidden="true">
            <defs>
              <clipPath id="mh-pin-in">
                <path d="M 1327.1 1015.3 L 1024 1390 L 720.9 1015.3 A 390 390 0 1 1 1327.1 1015.3 Z" />
              </clipPath>
            </defs>
            <g clip-path="url(#mh-pin-in)">
              <path class="mh-logo-wave" pathLength="1"
                    d="M 620 1042 C 760 946, 910 950, 1024 1014 C 1138 1078, 1288 1068, 1428 960"
                    fill="none" stroke="${CFG.COLOR_BLUE}" stroke-width="44" stroke-linecap="round" />
              <path class="mh-logo-wave mh-logo-wave--bot" pathLength="1"
                    d="M 620 1146 C 760 1050, 910 1054, 1024 1118 C 1138 1182, 1288 1172, 1428 1064"
                    fill="none" stroke="${CFG.COLOR_BLUE}" stroke-width="44" stroke-linecap="round" />
            </g>
            <path class="mh-pin-stroke" pathLength="1"
                  d="M 1383 617.6 A 390 390 0 0 1 1327.1 1015.3 L 1024 1390 L 720.9 1015.3 A 390 390 0 0 1 1247.7 450.5"
                  fill="none" stroke="${CFG.COLOR_PIN}" stroke-width="56"
                  stroke-linecap="butt" stroke-linejoin="miter" />
            <circle class="mh-dot" cx="1327" cy="525" r="76" fill="${CFG.COLOR_DOT}" />
            <text class="mh-logo-text" x="1024" y="1552" text-anchor="middle"
                  font-family="system-ui, -apple-system, 'Segoe UI', sans-serif"
                  font-size="140" font-weight="800" letter-spacing="-2">
              <tspan fill="#FFFFFF">Minang</tspan><tspan fill="${CFG.COLOR_BLUE}">Hydro</tspan>
            </text>
          </svg>
        </div>

        <img id="mh-real-logo" src="${logoSrc}" alt="" />
      </div>

      <div id="mh-flood">
        <div id="mh-flood-fill"></div>
        <div class="mh-wave-bank mh-wave-bank--back" style="height: 100%;">
          <div class="mh-wave-arm mh-wave-arm--l">${waveBackL}</div>
          <div class="mh-wave-arm mh-wave-arm--r">${waveBackR}</div>
        </div>
        <div class="mh-wave-bank mh-wave-bank--mid" style="height: 92%;">
          <div class="mh-wave-arm mh-wave-arm--l">${waveMidL}</div>
          <div class="mh-wave-arm mh-wave-arm--r">${waveMidR}</div>
        </div>
        <div class="mh-wave-bank mh-wave-bank--front" style="height: 82%;">
          <div class="mh-wave-arm mh-wave-arm--l">${waveFrontL}</div>
          <div class="mh-wave-arm mh-wave-arm--r">${waveFrontR}</div>
        </div>
      </div>

      <div id="mh-intro-skip">Ketuk untuk lewati</div>
    `;

    document.body.appendChild(root);

    // Hitung ukuran & posisi agar titik tengah Rumah Gadang tepat di 50vh
    // dan puncak banjir naik tepat membelah tengah Rumah Gadang
    const stage = root.querySelector("#mh-logo-stage");
    const flood = root.querySelector("#mh-flood");

    function aturPosisiAwal() {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const ratio = 1463.6 / 1500;

      const midHouseInBox = (780 - 273.4) / 1500; // tengah tinggi Rumah Gadang (y 520..1040)
      const stageH = Math.min(vw * 0.68, vh * 0.64, 480);
      const stageW = stageH * ratio;

      const idealTop = vh * 0.5 - stageH * midHouseInBox;
      const maxTop = vh - stageH * 0.94;
      const stageTop = Math.max(12, Math.min(idealTop, maxTop));
      const stageLeft = (vw - stageW) / 2;

      stage.style.left = stageLeft + "px";
      stage.style.top = stageTop + "px";
      stage.style.width = stageW + "px";
      stage.style.height = stageH + "px";

      // Atur tinggi banjir agar puncak gelombang tepat membelah setengah rumah
      const houseMidY = stageTop + stageH * midHouseInBox;
      const floodH = Math.max(vh * 0.48, vh - houseMidY + 86);
      flood.style.height = floodH + "px";

      return { stageLeft, stageTop, stageW, stageH };
    }

    let awal = aturPosisiAwal();

    // Manajemen jadwal & skip
    const timers = [];
    let selesai = false;
    const jadwalkan = (ms, fn) => timers.push(setTimeout(fn, ms));

    function bersihkan(cepat) {
      if (selesai) return;
      selesai = true;
      timers.forEach(clearTimeout);
      window.removeEventListener("keydown", onKey);
      document.documentElement.classList.remove("mh-intro-active");
      if (cepat) {
        root.style.opacity = "0";
        setTimeout(() => root.remove(), 240);
      } else {
        // Tanpa fade overlay agar tidak double-transparency / kedip
        root.remove();
      }
    }

    function onKey(e) {
      if (e.key === "Escape") bersihkan(true);
    }

    root.addEventListener("click", () => bersihkan(true));
    window.addEventListener("keydown", onKey);

    if (reduced) {
      root.classList.add("mh-phase-real");
      jadwalkan(650, () => bersihkan(true));
      return;
    }

    // Fase 1: rakit Rumah Gadang segera di frame berikutnya
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (selesai) return;
        root.classList.add("mh-phase-house");
      });
    });

    // Fase 2a: banjir kiri & kanan masuk + naik menutup setengah Rumah Gadang
    const tFlood = CFG.HOUSE_MS;
    jadwalkan(tFlood, () => {
      if (selesai) return;
      root.classList.add("mh-phase-flood");
    });

    // Fase 2b: banjir surut -> ombak, pin biru tua & titik oranye terbentuk
    const tEbb = tFlood + CFG.FLOOD_SURGE_MS + CFG.FLOOD_HOLD_MS;
    jadwalkan(tEbb, () => {
      if (selesai) return;
      root.classList.add("mh-phase-ebb");
    });

    // Cross-fade mulus dari SVG vektor ke PNG asli (dengan teks MinangHydro)
    const tReal = tEbb + CFG.FLOOD_EBB_MS - 120;
    jadwalkan(tReal, () => {
      if (selesai) return;
      root.classList.add("mh-phase-real");
    });

    // Fase 3: kabut peta memudar, logo asli terbang ke posisi .logo-tengah
    const tFly = tReal + 320 + CFG.LOGO_HOLD_MS;
    jadwalkan(tFly, () => {
      if (selesai) return;
      awal = aturPosisiAwal();
      const tr = target && target.getBoundingClientRect();
      root.classList.add("mh-phase-fly");

      if (tr && tr.width > 10 && tr.height > 10) {
        const scaleX = tr.width / awal.stageW;
        const scaleY = tr.height / awal.stageH;
        const dx = tr.left - awal.stageLeft;
        const dy = tr.top - awal.stageTop;
        // Kompensasi skala pada drop-shadow agar saat mendarat persis 0 2px 6px rgba(0,0,0,0.7)
        const vecWrap = root.querySelector(".mh-vec-wrap");
        if (vecWrap) {
          const inv = 1 / scaleY;
          vecWrap.style.filter = `drop-shadow(0 ${(2 * inv).toFixed(2)}px ${(6 * inv).toFixed(2)}px rgba(0, 0, 0, 0.7))`;
        }
        void stage.offsetWidth;
        stage.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(${scaleX}, ${scaleY})`;
      } else {
        stage.style.opacity = "0";
      }

      // Swap atomik dalam 1 frame tepat saat transisi selesai (tidak dobel bayangan / tidak berkedip)
      let sudahSwap = false;
      const swapAtomik = () => {
        if (sudahSwap || selesai) return;
        sudahSwap = true;
        stage.removeEventListener("transitionend", onEnd);
        requestAnimationFrame(() => {
          if (selesai) return;
          selesai = true;
          timers.forEach(clearTimeout);
          window.removeEventListener("keydown", onKey);
          document.documentElement.classList.remove("mh-intro-active");
          root.remove();
        });
      };
      const onEnd = (e) => {
        if (e.target === stage && e.propertyName === "transform") swapAtomik();
      };
      stage.addEventListener("transitionend", onEnd);
      jadwalkan(CFG.FLY_MS + 120, swapAtomik);
    });


  }

  if (document.body) {
    mulaiIntro();
  } else {
    document.addEventListener("DOMContentLoaded", mulaiIntro, { once: true });
  }
})();
