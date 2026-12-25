import L from "leaflet";
import "leaflet/dist/leaflet.css";
import "./style.css";

const CURATED = [
  {
    key: "1202-1206",
    title: "Top VIP Pair",
    note: "#1202 & #1206 · shared wall, 505 m to Aqua Mundo, €7,172.24 for both families",
  },
  {
    key: "550-553",
    title: "VIP Pair #550 & #553",
    note: "#550 & #553 · shared wall, 563 m to Aqua Mundo, €7,172.24 for both families",
  },
  {
    key: "528-531",
    title: "Best Premium Pair (Zero Road)",
    note: "#528 & #531 · shared lawn, 22.7 m apart, 621 m to Aqua Mundo",
  },
  {
    key: "474-475",
    title: "Closest Premium Pair (Road Between)",
    note: "#474 & #475 · 401 m to Aqua Mundo",
  },
  {
    key: "346-347",
    title: "Best Comfort Pair (Shared Wall, saves ~€620)",
    note: "#346 & #347 · shared wall, 600 m to Aqua Mundo",
  },
  {
    key: "405-406",
    title: "Best Mixed Pair (Shared Wall & Closest Zero-Road)",
    note: "#405 & #406 · shared wall, 496 m to Aqua Mundo",
  },
];

const ROUTE_CHIPS = [
  { id: "aqua_mundo", label: "Aqua Mundo" },
  { id: "market_dome", label: "Market Dome / BALUBA" },
  { id: "kinderbauernhof", label: "Kinderbauernhof" },
  { id: "deep_nature_spa", label: "Deep Nature Spa" },
  { id: "main_parking", label: "Main Parking" },
  { id: "nearest_playground", label: "Nearest Playground" },
];

const FEATURED_ATTRACTIONS = new Set([
  "aqua_mundo",
  "market_dome",
  "baluba",
  "kinderbauernhof",
  "deep_nature_spa",
  "lake",
  "zip_wire",
  "kletterwald",
  "main_parking",
  "action_factory",
  "minigolf",
]);

const TIER_COLORS = {
  vip: "#c4922a",
  premium: "#2b6cb0",
  comfort: "#0f766e",
};

const state = {
  data: null,
  cottagesByNumber: new Map(),
  pairsByKey: new Map(),
  type: "all",
  yard: "all",
  maxWalk: 1040,
  search: "",
  sort: "score",
  view: "pairs",
  selectedPair: null,
  selectedCottage: null,
  routeDest: "aqua_mundo",
  showBackground: true,
  showPlaygrounds: true,
  showPairs: true,
  linen: true,
};

const els = {
  map: document.getElementById("map"),
  picks: document.getElementById("picks"),
  pairList: document.getElementById("pair-list"),
  unitList: document.getElementById("unit-list"),
  resultCount: document.getElementById("result-count"),
  search: document.getElementById("search"),
  walkSlider: document.getElementById("walk-slider"),
  walkLabel: document.getElementById("walk-label"),
  sort: document.getElementById("sort"),
  detail: document.getElementById("detail-card"),
  tripMeta: document.getElementById("trip-meta"),
  sidebar: document.getElementById("sidebar"),
  sheetToggle: document.getElementById("sheet-toggle"),
  sheetTitle: document.getElementById("sheet-title"),
  compareModal: document.getElementById("compare-modal"),
  compareLead: document.getElementById("compare-lead"),
  compareGrid: document.getElementById("compare-grid"),
  priceBar: document.getElementById("price-bar"),
  mobilePriceBar: document.getElementById("mobile-price-bar"),
};

let map;
let layers = {};
let basemaps = {};
let currentBasemap = "light";

function euro(value) {
  return new Intl.NumberFormat("de-DE", {
    style: "currency",
    currency: "EUR",
  }).format(value);
}

function pairKey(pair) {
  const [a, b] = [...pair.cottages].sort((x, y) => x - y);
  return `${a}-${b}`;
}

function cottageColor(category) {
  return TIER_COLORS[category] || TIER_COLORS.comfort;
}

function cottagePrice(cottage) {
  if (cottage.category === "comfort" && !state.linen) {
    return state.data.pricing.comfort.total_per_cottage_no_linen_eur;
  }
  return cottage.price_eur;
}

function pairPrice(pair) {
  if (state.linen) return pair.both_families_price_eur;
  return pair.cottages.reduce((sum, number) => sum + cottagePrice(state.cottagesByNumber.get(number)), 0);
}

function yardBadge(pair) {
  if (pair.shared_wall) return { text: "Shared Wall — No Road", safe: true };
  if (pair.yard_access === "shared_lawn") return { text: "Shared Lawn — No Road", safe: true };
  if (pair.road_between) return { text: "Road Between", safe: false };
  if (pair.path_between) return { text: "Path Between", safe: false };
  if (pair.yard_access === "same_row_separated") {
    return { text: "Same Row — Cottage Between", safe: false };
  }
  return { text: "Nearby cottages", safe: !pair.road_between };
}

function typeLabel(pair) {
  return pair.tier_combo || pair.pair_type;
}

function categoryLabel(category) {
  if (category === "vip") return "VIP 6P";
  if (category === "premium") return "Premium 6P";
  return "Comfort 6P";
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function tierPricing(category) {
  return state.data.pricing[category];
}

function cottageTooltip(cottage) {
  return `#${cottage.number} · ${categoryLabel(cottage.category)} · ${cottage.size_m2} m² · ${cottage.price_label} (${euro(
    cottage.price_eur
  )})`;
}

function cottagePopup(cottage) {
  const pricing = tierPricing(cottage.category);
  return `
    <strong>#${cottage.number} · ${escapeHtml(categoryLabel(cottage.category))}</strong><br>
    ${cottage.size_m2} m² · ${escapeHtml(cottage.price_label)} all-in<br>
    Exact price ${euro(cottage.price_eur)} · without cottage pick ${euro(cottage.price_without_pick_eur)}<br>
    ${escapeHtml(cottage.price_basis)}<br>
    ${escapeHtml((pricing.included || []).slice(0, 4).join(" · "))}
  `;
}

function filteredPairs() {
  const q = state.search.trim();
  let pairs = state.data.pairs.filter((pair) => {
    if (state.type !== "all" && pair.pair_type !== state.type) return false;
    if (state.yard === "zero" && pair.road_between) return false;
    if (state.yard === "wall" && !pair.shared_wall) return false;
    if (pair.walk_to_aqua_mundo_m > state.maxWalk) return false;
    if (q && !pair.cottages.some((n) => String(n).includes(q))) return false;
    return true;
  });

  pairs = [...pairs].sort((a, b) => {
    if (state.sort === "aqua") return a.walk_to_aqua_mundo_m - b.walk_to_aqua_mundo_m;
    if (state.sort === "together") return a.distance_between_m - b.distance_between_m;
    if (state.sort === "price") return pairPrice(a) - pairPrice(b) || a.rank - b.rank;
    return b.score - a.score || a.rank - b.rank;
  });
  return pairs;
}

function filteredCottages() {
  const q = state.search.trim();
  let cottages = state.data.cottages.filter((cottage) => {
    if (cottage.walk_to_aqua_mundo_m > state.maxWalk) return false;
    if (q && !String(cottage.number).includes(q)) return false;
    if (state.type === "vip-vip" && cottage.category !== "vip") return false;
    if (state.type === "premium-premium" && cottage.category !== "premium") return false;
    if (state.type === "comfort-comfort" && cottage.category !== "comfort") return false;
    return true;
  });

  cottages = [...cottages].sort((a, b) => {
    if (state.sort === "aqua") return a.walk_to_aqua_mundo_m - b.walk_to_aqua_mundo_m;
    if (state.sort === "price") return cottagePrice(a) - cottagePrice(b) || a.number - b.number;
    return a.number - b.number;
  });
  return cottages;
}

function initMap() {
  map = L.map(els.map, {
    zoomControl: true,
    attributionControl: true,
  });

  basemaps.light = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: "&copy; OpenStreetMap contributors",
    maxZoom: 19,
    className: "basemap-light-tiles",
  });
  basemaps.streets = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: "&copy; OpenStreetMap contributors",
    maxZoom: 19,
  });
  basemaps.satellite = L.tileLayer(
    "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    {
      attribution: "Tiles &copy; Esri",
      maxZoom: 19,
    }
  );
  basemaps.light.addTo(map);
  els.map.classList.add("is-light-basemap");

  layers.boundary = L.layerGroup().addTo(map);
  layers.zones = L.layerGroup().addTo(map);
  layers.background = L.layerGroup().addTo(map);
  layers.pairs = L.layerGroup().addTo(map);
  layers.cottages = L.layerGroup().addTo(map);
  layers.labels = L.layerGroup().addTo(map);
  layers.attractions = L.layerGroup().addTo(map);
  layers.playgrounds = L.layerGroup().addTo(map);
  layers.routes = L.layerGroup().addTo(map);

  const bounds = L.latLngBounds(state.data.park_boundary.map(([lat, lon]) => [lat, lon]));
  map.fitBounds(bounds.pad(0.04));
  map.on("zoomend", () => {
    updateLabels();
    drawAttractions();
  });
}

function setBasemap(name) {
  if (!basemaps[name] || name === currentBasemap) return;
  map.removeLayer(basemaps[currentBasemap]);
  basemaps[name].addTo(map);
  currentBasemap = name;
  els.map.classList.toggle("is-light-basemap", name === "light");
  els.map.classList.toggle("is-satellite-basemap", name === "satellite");
  document.querySelectorAll("[data-basemap]").forEach((btn) => {
    btn.classList.toggle("is-active", btn.dataset.basemap === name);
  });
}

function drawStaticLayers() {
  const { park_boundary, zones, all_park_cottages, cottages } = state.data;

  L.polygon(
    park_boundary.map(([lat, lon]) => [lat, lon]),
    {
      color: "#1f4d3a",
      weight: 2,
      fillColor: "#1f4d3a",
      fillOpacity: 0.04,
    }
  ).addTo(layers.boundary);

  zones.forEach((zone) => {
    L.polygon(
      zone.polygon.map(([lat, lon]) => [lat, lon]),
      {
        color: "#8aa394",
        weight: 1,
        fillOpacity: 0,
        dashArray: "3 4",
      }
    ).addTo(layers.zones);
  });

  all_park_cottages.forEach((cottage) => {
    L.circleMarker([cottage.lat, cottage.lon], {
      radius: 3,
      color: "#8b8174",
      weight: 1,
      fillColor: "#cfc6b8",
      fillOpacity: 0.7,
    })
      .bindTooltip(`Cottage ${cottage.number}`, { direction: "top" })
      .addTo(layers.background);
  });

  cottages.forEach((cottage) => {
    const color = cottageColor(cottage.category);
    const polygon = L.polygon(
      cottage.polygon.map(([lat, lon]) => [lat, lon]),
      {
        color: "#ffffff",
        weight: 1.5,
        fillColor: color,
        fillOpacity: 0.88,
      }
    );
    polygon.bindTooltip(cottageTooltip(cottage), { direction: "top" });
    polygon.bindPopup(cottagePopup(cottage));
    polygon.on("click", () => selectCottage(cottage.number));
    polygon.addTo(layers.cottages);

    const marker = L.circleMarker([cottage.lat, cottage.lon], {
      radius: cottage.category === "vip" ? 7 : 6,
      color: "#ffffff",
      weight: 1.5,
      fillColor: color,
      fillOpacity: 0.95,
    });
    marker.bindTooltip(cottageTooltip(cottage), { direction: "top" });
    marker.bindPopup(cottagePopup(cottage));
    marker.on("click", () => selectCottage(cottage.number));
    marker.addTo(layers.cottages);
  });

  drawAttractions();
  updateLabels();
}

function drawAttractions() {
  layers.attractions.clearLayers();
  layers.playgrounds.clearLayers();
  const showLabels = map.getZoom() >= 16;
  state.data.attractions.forEach((attraction) => {
    const isPlayground = attraction.category === "playground";
    if (!isPlayground && !FEATURED_ATTRACTIONS.has(attraction.id)) return;
    const icon = showLabels
      ? L.divIcon({
          className: "",
          html: `<div class="attraction-pin${isPlayground ? " playground" : ""}">${escapeHtml(
            shortAttractionName(attraction)
          )}</div>`,
          iconSize: [12, 12],
          iconAnchor: [6, 6],
        })
      : L.divIcon({
          className: "",
          html: `<div class="attraction-dot${isPlayground ? " playground" : ""}" title="${escapeHtml(
            attraction.name
          )}"></div>`,
          iconSize: [14, 14],
          iconAnchor: [7, 7],
        });
    const marker = L.marker([attraction.lat, attraction.lon], { icon, riseOnHover: true });
    marker.bindPopup(
      `<strong>${escapeHtml(attraction.name)}</strong><br>${escapeHtml(attraction.description || "")}`
    );
    marker.addTo(isPlayground ? layers.playgrounds : layers.attractions);
  });
  if (!state.showPlaygrounds) map.removeLayer(layers.playgrounds);
}

function shortAttractionName(attraction) {
  const names = {
    aqua_mundo: "Aqua Mundo",
    market_dome: "Market Dome",
    baluba: "BALUBA",
    kinderbauernhof: "Kids Farm",
    deep_nature_spa: "Spa",
    lake: "Lake",
    zip_wire: "Zip-Wire",
    kletterwald: "Kletterwald",
    main_parking: "Parking",
    action_factory: "Action Factory",
    minigolf: "Minigolf",
  };
  return names[attraction.id] || attraction.name.replace("Spielplatz ", "");
}

function updateLabels() {
  layers.labels.clearLayers();
  if (!map || map.getZoom() < 17) return;
  state.data.cottages.forEach((cottage) => {
    const icon = L.divIcon({
      className: "cottage-price-label",
      html: `#${cottage.number}<br>${escapeHtml(cottage.price_label)}`,
      iconSize: [52, 26],
      iconAnchor: [26, 13],
    });
    L.marker([cottage.lat, cottage.lon], { icon, interactive: false }).addTo(layers.labels);
  });
}

function drawPairs(pairs) {
  layers.pairs.clearLayers();
  if (!state.showPairs) return;
  pairs.forEach((pair) => {
    const a = state.cottagesByNumber.get(pair.cottages[0]);
    const b = state.cottagesByNumber.get(pair.cottages[1]);
    if (!a || !b) return;
    const selected = state.selectedPair && pairKey(state.selectedPair) === pairKey(pair);
    const line = L.polyline(
      [
        [a.lat, a.lon],
        [b.lat, b.lon],
      ],
      {
        color: pair.road_between ? "#c4841d" : "#059669",
        weight: selected ? 5 : 2.5,
        opacity: selected ? 1 : 0.75,
        dashArray: pair.road_between ? "7 6" : null,
      }
    );
    line.on("click", () => selectPair(pairKey(pair)));
    line.addTo(layers.pairs);
  });
}

function routeForSelection(dest) {
  layers.routes.clearLayers();
  const cottages = [];
  if (state.selectedPair) {
    cottages.push(
      state.cottagesByNumber.get(state.selectedPair.cottages[0]),
      state.cottagesByNumber.get(state.selectedPair.cottages[1])
    );
  } else if (state.selectedCottage) {
    cottages.push(state.cottagesByNumber.get(state.selectedCottage));
  }
  cottages.filter(Boolean).forEach((cottage, index) => {
    const walk = cottage.walks[dest];
    if (!walk?.route) return;
    L.polyline(
      walk.route.map(([lat, lon]) => [lat, lon]),
      {
        color: index === 0 ? "#1d4ed8" : "#7c3aed",
        weight: 4,
        opacity: 0.9,
      }
    ).addTo(layers.routes);
  });
}

function walkBlock(cottage, dest) {
  const walk = cottage.walks[dest];
  if (!walk) return "";
  const destName =
    dest === "nearest_playground" ? walk.name : ROUTE_CHIPS.find((chip) => chip.id === dest)?.label;
  return `
    <div class="stat">
      <span>#${cottage.number} → ${escapeHtml(destName || dest)}</span>
      <b>${walk.distance_m} m</b>
      <span>Adult ${walk.adult_min} min · Kids/stroller ${walk.kids_stroller_min} min</span>
    </div>
  `;
}

function cottagePriceBlock(cottage) {
  const pricing = tierPricing(cottage.category);
  const shown = cottagePrice(cottage);
  return `
    <div class="price-box">
      <div><strong>#${cottage.number} · ${escapeHtml(categoryLabel(cottage.category))}</strong></div>
      <div>${cottage.size_m2} m² · ${escapeHtml(cottage.price_label)} · exact ${euro(shown)}</div>
      <div class="meta">Without cottage-number selection: ${euro(cottage.price_without_pick_eur)}</div>
      <div class="meta">${escapeHtml(cottage.price_basis)}</div>
      <div class="meta"><strong>Included:</strong> ${escapeHtml((pricing.included || []).join(" · "))}</div>
      ${
        cottage.category === "comfort"
          ? `<label class="meta"><input type="checkbox" class="linen-toggle" ${
              state.linen ? "checked" : ""
            } /> Include optional Comfort bed linen (€72.50)</label>`
          : ""
      }
    </div>
  `;
}

function pairPriceHtml(pair) {
  const cottages = pair.cottages.map((number) => state.cottagesByNumber.get(number));
  const rows = cottages.map((cottage, index) => {
    return `<div>Cottage ${index + 1} · #${cottage.number} · ${categoryLabel(cottage.category)}: <strong>${euro(
      cottagePrice(cottage)
    )}</strong></div>`;
  });
  return `
    <div class="price-box">
      ${rows.join("")}
      <div>Both families: <strong>${euro(pairPrice(pair))}</strong></div>
      <div class="meta">Includes Kurtaxe ${euro(state.data.pricing.premium.kurtaxe_eur)} and €65 cottage-number selection per cottage.</div>
      ${
        cottages.some((cottage) => cottage.category === "comfort")
          ? `<label class="meta"><input type="checkbox" class="linen-toggle" ${
              state.linen ? "checked" : ""
            } /> Include optional Comfort bed linen (€72.50)</label>`
          : ""
      }
    </div>
  `;
}

function relatedPairsHtml(number) {
  const pairs = state.data.pairs.filter((pair) => pair.cottages.includes(number));
  if (!pairs.length) return `<p class="meta">No adjacent available pair for this cottage.</p>`;
  return `
    <div class="pair-list">
      ${pairs
        .map(
          (pair) =>
            `<button type="button" class="pair-item" data-pair="${pairKey(pair)}">
              <strong>#${pair.cottages[0]} & #${pair.cottages[1]} · ${escapeHtml(typeLabel(pair))}</strong>
              <span>${escapeHtml(yardBadge(pair).text)} · ${euro(pair.both_families_price_eur)}</span>
            </button>`
        )
        .join("")}
    </div>
  `;
}

function renderDetail() {
  const card = els.detail;
  if (!state.selectedPair && !state.selectedCottage) {
    card.classList.add("hidden");
    card.innerHTML = "";
    return;
  }

  const booking = state.data.pricing.booking_url;
  const pdf = state.data.pricing.park_plan_pdf;
  let html = `<button type="button" class="icon-btn" id="close-detail" aria-label="Close details">×</button>`;

  if (state.selectedPair) {
    const pair = state.selectedPair;
    const badge = yardBadge(pair);
    const cottages = pair.cottages.map((n) => state.cottagesByNumber.get(n));
    html += `
      <p class="eyebrow">${escapeHtml(typeLabel(pair))} · Zone ${pair.zones.join(" / ")}</p>
      <h2>#${pair.cottages[0]} & #${pair.cottages[1]}</h2>
      <div class="badge tier">${escapeHtml(typeLabel(pair))}</div>
      <div class="badge ${badge.safe ? "safe" : "road"}">${escapeHtml(badge.text)}</div>
      <p class="meta">${pair.distance_between_m} m apart · pair walk to Aqua Mundo ${pair.walk_to_aqua_mundo_m} m · score ${pair.score}</p>
      <div class="route-chips">
        ${ROUTE_CHIPS.map(
          (chip) =>
            `<button type="button" class="route-chip${
              state.routeDest === chip.id ? " is-active" : ""
            }" data-route="${chip.id}">${chip.label}</button>`
        ).join("")}
      </div>
      <div class="stats">
        ${cottages.map((cottage) => walkBlock(cottage, state.routeDest)).join("")}
      </div>
      <div class="stats">
        <div class="stat"><span>Market Dome</span><b>${pair.walk_to_market_dome_m} m</b></div>
        <div class="stat"><span>BALUBA</span><b>${pair.walk_to_baluba_m} m</b></div>
        <div class="stat"><span>Kinderbauernhof</span><b>${pair.walk_to_kids_farm_m} m</b></div>
        <div class="stat"><span>Deep Nature Spa</span><b>${pair.walk_to_spa_m} m</b></div>
        <div class="stat"><span>Main Parking</span><b>${pair.walk_to_parking_m} m</b></div>
        <div class="stat"><span>Nearest playground</span><b>${pair.walk_to_nearest_playground_m} m</b></div>
      </div>
      ${pairPriceHtml(pair)}
    `;
  } else {
    const cottage = state.cottagesByNumber.get(state.selectedCottage);
    html += `
      <p class="eyebrow">${categoryLabel(cottage.category)} · Zone ${cottage.zone}</p>
      <h2>Cottage #${cottage.number}</h2>
      <div class="badge tier">${escapeHtml(categoryLabel(cottage.category))} · ${cottage.size_m2} m² · ${escapeHtml(
        cottage.price_label
      )}</div>
      <div class="route-chips">
        ${ROUTE_CHIPS.map(
          (chip) =>
            `<button type="button" class="route-chip${
              state.routeDest === chip.id ? " is-active" : ""
            }" data-route="${chip.id}">${chip.label}</button>`
        ).join("")}
      </div>
      <div class="stats">
        ${walkBlock(cottage, state.routeDest)}
        <div class="stat"><span>Aqua Mundo</span><b>${cottage.walk_to_aqua_mundo_m} m</b></div>
        <div class="stat"><span>Market Dome</span><b>${cottage.walk_to_market_dome_m} m</b></div>
        <div class="stat"><span>Kinderbauernhof</span><b>${cottage.walk_to_kinderbauernhof_m} m</b></div>
        <div class="stat"><span>Deep Nature Spa</span><b>${cottage.walk_to_deep_nature_spa_m} m</b></div>
        <div class="stat"><span>Main Parking</span><b>${cottage.walk_to_main_parking_m} m</b></div>
      </div>
      ${cottagePriceBlock(cottage)}
      <p class="meta">Adjacent pairs</p>
      ${relatedPairsHtml(cottage.number)}
    `;
  }

  html += `
    <div class="actions">
      <a class="primary-btn" href="${booking}" target="_blank" rel="noopener noreferrer">Book on Center Parcs</a>
      <a class="secondary-btn" href="${pdf}" target="_blank" rel="noopener noreferrer">Official Park Plan PDF</a>
      <button type="button" class="secondary-btn" id="share-link">Copy share link</button>
    </div>
  `;

  card.innerHTML = html;
  card.classList.remove("hidden");

  card.querySelector("#close-detail")?.addEventListener("click", clearSelection);
  card.querySelectorAll("[data-route]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.routeDest = btn.dataset.route;
      routeForSelection(state.routeDest);
      renderDetail();
    });
  });
  card.querySelectorAll("[data-pair]").forEach((btn) => {
    btn.addEventListener("click", () => selectPair(btn.dataset.pair));
  });
  card.querySelectorAll(".linen-toggle").forEach((input) => {
    input.addEventListener("change", (event) => {
      state.linen = event.target.checked;
      renderDetail();
      renderLists();
    });
  });
  card.querySelector("#share-link")?.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
    } catch {
      window.prompt("Copy this link", window.location.href);
    }
  });
}

function selectPair(key, { fly = true } = {}) {
  const pair = state.pairsByKey.get(key);
  if (!pair) return;
  state.selectedPair = pair;
  state.selectedCottage = null;
  state.routeDest = "aqua_mundo";
  history.replaceState(null, "", `#pair=${key}`);
  const cottages = pair.cottages.map((n) => state.cottagesByNumber.get(n));
  if (fly) {
    const bounds = L.latLngBounds(cottages.map((c) => [c.lat, c.lon]));
    map.flyToBounds(bounds.pad(1.4), { duration: 0.7, maxZoom: 18 });
  }
  routeForSelection(state.routeDest);
  renderDetail();
  renderLists();
  els.sheetTitle.textContent = `#${pair.cottages[0]} & #${pair.cottages[1]}`;
  collapseSheetOnMobile();
}

function selectCottage(number, { fly = true } = {}) {
  const cottage = state.cottagesByNumber.get(number);
  if (!cottage) return;
  state.selectedCottage = number;
  state.selectedPair = null;
  state.routeDest = "aqua_mundo";
  history.replaceState(null, "", `#cottage=${number}`);
  if (fly) map.flyTo([cottage.lat, cottage.lon], 18, { duration: 0.7 });
  routeForSelection(state.routeDest);
  renderDetail();
  renderLists();
  els.sheetTitle.textContent = `Cottage #${number}`;
  collapseSheetOnMobile();
}

function collapseSheetOnMobile() {
  if (window.matchMedia("(max-width: 900px)").matches) {
    els.sidebar.classList.remove("is-open");
    els.sheetToggle.setAttribute("aria-expanded", "false");
  }
}

function clearSelection() {
  state.selectedPair = null;
  state.selectedCottage = null;
  history.replaceState(null, "", window.location.pathname + window.location.search);
  layers.routes.clearLayers();
  renderDetail();
  renderLists();
  els.sheetTitle.textContent = state.view === "units" ? "All units" : "Cottage pairs";
}

function renderPicks() {
  els.picks.innerHTML = CURATED.map((pick) => {
    const active = state.selectedPair && pairKey(state.selectedPair) === pick.key;
    return `<button type="button" class="pick${active ? " is-active" : ""}" data-pick="${pick.key}">
      <strong>${escapeHtml(pick.title)}</strong>
      <span>${escapeHtml(pick.note)}</span>
    </button>`;
  }).join("");
  els.picks.querySelectorAll("[data-pick]").forEach((btn) => {
    btn.addEventListener("click", () => selectPair(btn.dataset.pick));
  });
}

function renderLists() {
  const pairs = filteredPairs();
  const cottages = filteredCottages();
  if (state.view === "units") {
    els.resultCount.textContent = `${cottages.length} unit${cottages.length === 1 ? "" : "s"}`;
    els.pairList.classList.add("hidden");
    els.unitList.classList.remove("hidden");
    els.unitList.innerHTML = cottages
      .map((cottage) => {
        const active = state.selectedCottage === cottage.number;
        return `<button type="button" class="pair-item unit-item${active ? " is-active" : ""}" data-cottage="${cottage.number}">
          <strong>#${cottage.number} · ${escapeHtml(categoryLabel(cottage.category))} · ${escapeHtml(cottage.price_label)}</strong>
          <span>${cottage.size_m2} m² · exact ${euro(cottage.price_eur)} · ${cottage.walk_to_aqua_mundo_m} m to Aqua Mundo</span>
        </button>`;
      })
      .join("");
    els.unitList.querySelectorAll("[data-cottage]").forEach((btn) => {
      btn.addEventListener("click", () => selectCottage(Number(btn.dataset.cottage)));
    });
  } else {
    els.resultCount.textContent = `${pairs.length} pair${pairs.length === 1 ? "" : "s"}`;
    els.unitList.classList.add("hidden");
    els.pairList.classList.remove("hidden");
    els.pairList.innerHTML = pairs
      .map((pair) => {
        const badge = yardBadge(pair);
        const active = state.selectedPair && pairKey(state.selectedPair) === pairKey(pair);
        return `<button type="button" class="pair-item${active ? " is-active" : ""}" data-pair="${pairKey(pair)}">
          <strong>#${pair.cottages[0]} & #${pair.cottages[1]} · ${escapeHtml(typeLabel(pair))}</strong>
          <span>${escapeHtml(badge.text)} · ${pair.distance_between_m} m apart · ${pair.walk_to_aqua_mundo_m} m to Aqua Mundo · ${euro(
            pairPrice(pair)
          )}</span>
        </button>`;
      })
      .join("");
    els.pairList.querySelectorAll("[data-pair]").forEach((btn) => {
      btn.addEventListener("click", () => selectPair(btn.dataset.pair));
    });
  }
  renderPicks();
  drawPairs(pairs);
}

function priceSummaryText() {
  const vip = state.data.cottages.find((cottage) => cottage.category === "vip");
  const premium = state.data.cottages.find((cottage) => cottage.category === "premium");
  const comfort = state.data.cottages.find((cottage) => cottage.category === "comfort");
  return `VIP ${vip.price_label} · Premium ${premium.price_label} · Comfort ${comfort.price_label} per cottage`;
}

function renderCompare() {
  const { vip, premium, comfort, dates, group } = state.data.pricing;
  els.compareLead.textContent = `${dates} · ${group}. All three types include unlimited Aqua Mundo and a free change up to 21 days out.`;
  const col = (item, extraRows) => `
    <div class="compare-col">
      <h3>${escapeHtml(item.label)}</h3>
      <table>
        <tr><td>Size</td><td>${item.size_m2} m² · ${item.bedrooms} bedrooms · ${item.bathrooms} bathrooms${
          item.separate_wc ? " + WC" : ""
        }</td></tr>
        ${item.code ? `<tr><td>Code</td><td>${escapeHtml(item.code)}</td></tr>` : ""}
        <tr><td>List price</td><td>${euro(item.list_eur)}</td></tr>
        <tr><td>Discount</td><td>${euro(item.discount_eur)}</td></tr>
        <tr><td>Rent</td><td>${euro(item.rent_eur)}</td></tr>
        <tr><td>Kurtaxe</td><td>${euro(item.kurtaxe_eur)}</td></tr>
        <tr><td>Cottage-number selection</td><td>${euro(item.cottage_pick_eur)}</td></tr>
        ${extraRows}
      </table>
      <p><strong>Included:</strong> ${item.included.map(escapeHtml).join(" · ")}</p>
      <p><strong>Optional extras:</strong> ${
        item.extras.length ? item.extras.map(escapeHtml).join(" · ") : "None listed"
      }</p>
    </div>
  `;
  els.compareGrid.innerHTML =
    col(
      vip,
      `<tr><td>Without cottage pick</td><td>${euro(vip.total_per_cottage_no_pick_eur)}</td></tr>
       <tr><td>All-in per cottage</td><td>${euro(vip.total_per_cottage_eur)}</td></tr>
       <tr><td>Two families</td><td>${euro(vip.total_two_families_eur)}</td></tr>`
    ) +
    col(
      premium,
      `<tr><td>Bed linen</td><td>Included</td></tr>
       <tr><td>All-in per cottage</td><td>${euro(premium.total_per_cottage_eur)}</td></tr>
       <tr><td>Two families</td><td>${euro(premium.total_two_families_eur)}</td></tr>`
    ) +
    col(
      comfort,
      `<tr><td>Bed linen (optional, 5 guests)</td><td>${euro(comfort.linen_5p_eur)}</td></tr>
       <tr><td>All-in without linen</td><td>${euro(comfort.total_per_cottage_no_linen_eur)}</td></tr>
       <tr><td>All-in with linen</td><td>${euro(comfort.total_per_cottage_with_linen_eur)}</td></tr>
       <tr><td>Two families with linen</td><td>${euro(comfort.total_two_families_with_linen_eur)}</td></tr>`
    );
}

function bindUi() {
  document.querySelectorAll("[data-basemap]").forEach((btn) => {
    btn.addEventListener("click", () => setBasemap(btn.dataset.basemap));
  });
  document.querySelectorAll("#type-filters [data-type]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.type = btn.dataset.type;
      document.querySelectorAll("#type-filters [data-type]").forEach((el) => {
        el.classList.toggle("is-active", el === btn);
      });
      renderLists();
    });
  });
  document.querySelectorAll("#yard-filters [data-yard]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.yard = btn.dataset.yard;
      document.querySelectorAll("#yard-filters [data-yard]").forEach((el) => {
        el.classList.toggle("is-active", el === btn);
      });
      renderLists();
    });
  });
  document.querySelectorAll("#view-tabs [data-view]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.view = btn.dataset.view;
      document.querySelectorAll("#view-tabs [data-view]").forEach((el) => {
        el.classList.toggle("is-active", el === btn);
      });
      renderLists();
    });
  });
  els.search.addEventListener("input", () => {
    state.search = els.search.value;
    renderLists();
    const exact = Number(state.search.trim());
    if (state.cottagesByNumber.has(exact) && String(exact) === state.search.trim()) {
      selectCottage(exact);
    }
  });
  els.walkSlider.addEventListener("input", () => {
    state.maxWalk = Number(els.walkSlider.value);
    els.walkLabel.textContent = `${state.maxWalk} m`;
    renderLists();
  });
  els.sort.addEventListener("change", () => {
    state.sort = els.sort.value;
    renderLists();
  });
  document.getElementById("toggle-background").addEventListener("change", (event) => {
    state.showBackground = event.target.checked;
    if (state.showBackground) layers.background.addTo(map);
    else map.removeLayer(layers.background);
  });
  document.getElementById("toggle-playgrounds").addEventListener("change", (event) => {
    state.showPlaygrounds = event.target.checked;
    if (state.showPlaygrounds) layers.playgrounds.addTo(map);
    else map.removeLayer(layers.playgrounds);
  });
  document.getElementById("toggle-pairs").addEventListener("change", (event) => {
    state.showPairs = event.target.checked;
    renderLists();
  });
  document.getElementById("open-compare").addEventListener("click", () => {
    els.compareModal.classList.remove("hidden");
  });
  document.getElementById("close-compare").addEventListener("click", () => {
    els.compareModal.classList.add("hidden");
  });
  els.compareModal.addEventListener("click", (event) => {
    if (event.target === els.compareModal) els.compareModal.classList.add("hidden");
  });
  els.sheetToggle.addEventListener("click", () => {
    const open = els.sidebar.classList.toggle("is-open");
    els.sheetToggle.setAttribute("aria-expanded", String(open));
  });
  window.addEventListener("hashchange", applyHash);
}

function applyHash() {
  const hash = window.location.hash.replace(/^#/, "");
  const pairMatch = hash.match(/^pair=(\d+)-(\d+)$/);
  const cottageMatch = hash.match(/^cottage=(\d+)$/);
  if (pairMatch) {
    const key = `${Math.min(pairMatch[1], pairMatch[2])}-${Math.max(pairMatch[1], pairMatch[2])}`;
    const alt = `${pairMatch[1]}-${pairMatch[2]}`;
    if (state.pairsByKey.has(alt)) selectPair(alt, { fly: true });
    else if (state.pairsByKey.has(key)) selectPair(key, { fly: true });
  } else if (cottageMatch) {
    selectCottage(Number(cottageMatch[1]));
  }
}

async function boot() {
  const response = await fetch("/data/park_data.json");
  if (!response.ok) throw new Error("Could not load park data");
  state.data = await response.json();
  state.data.cottages.forEach((cottage) => state.cottagesByNumber.set(cottage.number, cottage));
  state.data.pairs.forEach((pair) => state.pairsByKey.set(pairKey(pair), pair));

  const aquaValues = [
    ...state.data.pairs.map((pair) => pair.walk_to_aqua_mundo_m),
    ...state.data.cottages.map((cottage) => cottage.walk_to_aqua_mundo_m),
  ];
  const minWalk = Math.min(...aquaValues);
  const maxWalk = Math.max(...aquaValues);
  els.walkSlider.min = String(minWalk);
  els.walkSlider.max = String(maxWalk);
  els.walkSlider.value = String(maxWalk);
  state.maxWalk = maxWalk;
  els.walkLabel.textContent = `${maxWalk} m`;

  const { vip_count, premium_count, comfort_count, total_count } = state.data.availability;
  els.tripMeta.textContent = `${state.data.pricing.dates} · ${state.data.pricing.group} · ${total_count} available 6P cottages (${vip_count} VIP, ${premium_count} Premium, ${comfort_count} Comfort)`;
  const summary = priceSummaryText();
  els.priceBar.textContent = summary;
  els.mobilePriceBar.textContent = summary;

  initMap();
  drawStaticLayers();
  renderCompare();
  bindUi();
  renderLists();
  applyHash();
}

boot().catch((error) => {
  els.tripMeta.textContent = error.message;
  console.error(error);
});
