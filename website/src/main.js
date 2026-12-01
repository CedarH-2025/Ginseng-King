import './style.css';
import { loadDatasets } from './data.js';
import {
  EVENT_DEFINITIONS,
  METRICS,
  filterSummary,
  lastObservedSpringFreeze,
  mean,
  metricUnknown,
  metricValue,
  recomputeSensitivity,
  rowsToCsv,
  summarizeBaseline,
  summarizeSensitivity,
} from './analysis.js';
import {
  CHART_GRID,
  CHART_MUTED,
  STATION_COLORS,
  baseChartOption,
  exportChart,
  registerMap,
  renderChart,
  renderEmptyChart,
  resizeCharts,
} from './charts.js';

const app = document.querySelector('#app');

const ROUTES = {
  overview: { label: 'Overview', eyebrow: 'Project snapshot', number: '01' },
  explore: { label: 'Explore data', eyebrow: 'Station × year evidence', number: '02' },
  daymet: { label: 'Daymet', eyebrow: 'County sampling points', number: '03' },
  daily: { label: 'Daily detail', eyebrow: 'Sensitivity workspace', number: '04' },
  results: { label: 'Results', eyebrow: 'NOAA–Daymet comparison', number: '05' },
  poster: { label: 'Poster', eyebrow: 'Project presentation poster', number: '06' },
  methods: { label: 'Quality & methods', eyebrow: 'Provenance and limits', number: '07' },
  about: { label: 'About us', eyebrow: 'Team and responsibilities', number: '08' },
};

const EXPLORATORY_TMAX_SHIFT_MAE = {
  USC00475120: 0.54,
  USC00475364: 0.52,
  USC00478171: 0.6,
};

const STATION_ROLES = {
  USW00014897: 'Central and local reference',
  USC00475364: 'Northern reference',
  USC00475120: 'Southwestern reference',
  USC00478171: 'Southern reference',
  USW00094985: 'Additional southwestern reference',
};

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const STATUS_LABELS = {
  missing_value: 'Missing source value',
  quality_flag_excluded: 'Quality-flag excluded',
  accumulated_or_presumed_zero: 'Accumulated / presumed zero excluded',
};

const DAYMET_POINT_LABELS = {
  marathon_center: 'Central',
  marathon_north: 'Northern',
  marathon_south: 'Southern',
  marathon_west: 'Western',
  marathon_east: 'Eastern',
};

const DAYMET_POINT_ORDER = [
  'marathon_center',
  'marathon_north',
  'marathon_south',
  'marathon_west',
  'marathon_east',
];

const DAYMET_METRICS = {
  freezing: {
    label: 'Freezing days',
    field: 'is_freezing_day_true',
    unknownField: 'is_freezing_day_unknown',
    meanField: 'is_freezing_day_mean_days',
    unit: 'days',
    color: '#3977a8',
    subtitle: 'Daily minimum temperature < 0°C',
  },
  hot: {
    label: 'Hot days',
    field: 'is_hot_day_true',
    unknownField: 'is_hot_day_unknown',
    meanField: 'is_hot_day_mean_days',
    unit: 'days',
    color: '#d95f59',
    subtitle: 'Daily maximum temperature ≥ 30°C',
  },
  wetRun: {
    label: 'Longest wet spell',
    field: 'longest_observed_wet_run_days',
    unknownField: 'is_wet_day_unknown',
    meanField: null,
    unit: 'days',
    color: '#148a85',
    subtitle: 'Wet day: daily precipitation ≥ 1 mm',
  },
  wet: {
    label: 'Wet days',
    field: 'is_wet_day_true',
    unknownField: 'is_wet_day_unknown',
    meanField: 'is_wet_day_mean_days',
    unit: 'days',
    color: '#148a85',
    subtitle: 'Daily precipitation ≥ 1 mm',
  },
  heavy: {
    label: 'Heavy precipitation days',
    field: 'is_heavy_precip_day_true',
    unknownField: 'is_heavy_precip_day_unknown',
    meanField: 'is_heavy_precip_day_mean_days',
    unit: 'days',
    color: '#6a63a8',
    subtitle: 'Daily precipitation ≥ 20 mm',
  },
  prolonged: {
    label: 'Prolonged-wet days',
    field: 'is_prolonged_wet_day_true',
    unknownField: 'is_prolonged_wet_day_unknown',
    meanField: 'is_prolonged_wet_day_mean_days',
    unit: 'days',
    color: '#2f6d58',
    subtitle: 'Days in confirmed runs of at least three wet days',
  },
};

const TEAM_MEMBERS = [
  {
    name: 'Heming Bai',
    initials: 'HB',
    email: 'hemingb2@illinois.edu',
    focus: 'Coordination, pipeline & integration',
    responsibilities: [
      'Project coordination and Daymet data acquisition',
      'Data-processing pipeline and exposure-indicator implementation',
      'Final report and presentation integration',
      'Visualization or dashboard development',
    ],
  },
  {
    name: 'Cedar Huang',
    initials: 'CH',
    email: 'mengyun4@illinois.edu',
    focus: 'NOAA data quality & validation',
    responsibilities: [
      'NOAA station identification and data-quality analysis',
      'NOAA–Daymet comparison',
      'Validation documentation',
      'Analysis-workflow testing',
    ],
  },
  {
    name: 'Haiyue Liu',
    initials: 'HL',
    email: 'haiyuel3@illinois.edu',
    focus: 'Literature, assumptions & interpretation',
    responsibilities: [
      'Literature review',
      'Agricultural assumptions and analytical-threshold definitions',
      'Interpretation of results and limitations',
      'Presentation-material preparation',
    ],
  },
];

const VERTICAL_AXIS_NAME = {
  nameLocation: 'middle',
  nameGap: 47,
  nameTextStyle: { color: CHART_MUTED, fontSize: 11 },
};

let datasets;
let state;
let activeDailyRows = [];
let activeExploreRows = [];
let activeDaymetRows = [];
let activeComparisonRows = [];

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function formatNumber(value, maximumFractionDigits = 1) {
  if (!Number.isFinite(value)) return '—';
  return new Intl.NumberFormat('en-US', { maximumFractionDigits }).format(value);
}

function formatSigned(value, digits = 2) {
  if (!Number.isFinite(value)) return '—';
  const sign = value > 0 ? '+' : value < 0 ? '−' : '';
  return `${sign}${Math.abs(value).toFixed(digits)}`;
}

function formatDate(date) {
  if (!date) return 'Unknown';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${date}T00:00:00Z`));
}

function stationName(id) {
  return datasets.metadata.stations[id] ?? id;
}

function stationColor(id) {
  const index = datasets.stations.findIndex((station) => station.id === id);
  return STATION_COLORS[Math.max(0, index) % STATION_COLORS.length];
}

function downloadText(filename, text, mime = 'text/csv;charset=utf-8') {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function monthOptions(selected) {
  return MONTHS.map(
    (month, index) =>
      `<option value="${index + 1}" ${index + 1 === selected ? 'selected' : ''}>${month}</option>`,
  ).join('');
}

function yearOptions(selected) {
  return Array.from({ length: 22 }, (_, index) => 2004 + index)
    .map((year) => `<option value="${year}" ${year === selected ? 'selected' : ''}>${year}</option>`)
    .join('');
}

function stationOptions(selected) {
  return datasets.stations
    .map(
      (station) =>
        `<option value="${station.id}" ${station.id === selected ? 'selected' : ''}>` +
        `${escapeHtml(station.name)} · ${station.id}</option>`,
    )
    .join('');
}

function metricOptions(selected) {
  return Object.entries(METRICS)
    .map(
      ([key, metric]) =>
        `<option value="${key}" ${key === selected ? 'selected' : ''}>${metric.label}</option>`,
    )
    .join('');
}

function daymetMetricOptions(selected) {
  return Object.entries(DAYMET_METRICS)
    .map(
      ([key, metric]) =>
        `<option value="${key}" ${key === selected ? 'selected' : ''}>${metric.label}</option>`,
    )
    .join('');
}

function daymetPointCheckboxes() {
  return DAYMET_POINT_ORDER.map(
    (id, index) => `
      <label class="check-row">
        <input type="checkbox" name="daymet-point" value="${id}"
          ${state.daymet.points.includes(id) ? 'checked' : ''}>
        <span class="station-swatch" style="--swatch:${STATION_COLORS[index]}"></span>
        <span><strong>${DAYMET_POINT_LABELS[id]}</strong><small>${id}</small></span>
      </label>`,
  ).join('');
}

function navMarkup() {
  return Object.entries(ROUTES)
    .map(
      ([route, details]) => `
        <a class="nav-link" href="#${route}" data-route="${route}">
          <span class="nav-number">${details.number}</span>
          <span>${details.label}</span>
        </a>`,
    )
    .join('');
}

function stationCheckboxes() {
  return datasets.stations
    .map(
      (station, index) => `
        <label class="check-row">
          <input type="checkbox" name="explore-station" value="${station.id}"
            ${state.explore.stations.includes(station.id) ? 'checked' : ''}>
          <span class="station-swatch" style="--swatch:${STATION_COLORS[index]}"></span>
          <span><strong>${escapeHtml(station.name)}</strong><small>${station.id}</small></span>
        </label>`,
    )
    .join('');
}

function stationTableRows() {
  return datasets.stations
    .map(
      (station) => `
        <tr>
          <td><strong>${escapeHtml(station.name)}</strong><span class="cell-sub">${station.id}</span></td>
          <td>${station.latitude.toFixed(4)}</td>
          <td>${station.longitude.toFixed(4)}</td>
          <td>${STATION_ROLES[station.id]}</td>
        </tr>`,
    )
    .join('');
}

function buildLayout() {
  const thresholds = datasets.metadata.thresholds;
  const manifest = datasets.websiteManifest;
  const posterPdfUrl = `${import.meta.env.BASE_URL}data/Ginseng_King_Poster.pdf`;
  const posterPptxUrl = `${import.meta.env.BASE_URL}data/Ginseng_King_Poster.pptx`;
  const posterPngUrl = `${import.meta.env.BASE_URL}poster/Ginseng_King_Poster.png`;

  app.innerHTML = `
    <div class="app-shell">
      <aside class="sidebar" aria-label="Dashboard navigation">
        <a class="brand" href="#overview" aria-label="Ginseng King overview">
          <span class="brand-mark" aria-hidden="true"><span></span></span>
          <span><strong>Ginseng King</strong><small>Weather evidence lab</small></span>
        </a>
        <nav class="side-nav">${navMarkup()}</nav>
        <div class="sidebar-source">
          <span class="status-dot"></span>
          <p><strong>Static data ready</strong><br>NOAA GHCN-Daily + Daymet V4 R1<br>2004–2025</p>
        </div>
      </aside>

      <main id="main-content" class="main-content">
        <header class="mobile-header">
          <a class="mobile-brand" href="#overview">Ginseng King</a>
          <nav aria-label="Mobile dashboard navigation">${navMarkup()}</nav>
        </header>

        <section class="page" id="page-overview" data-page="overview">
          <div class="hero">
            <div class="hero-heading">
              <p class="eyebrow">CS 598 · Digital Agriculture</p>
              <h1>Historical Weather Analysis for Wisconsin American Ginseng</h1>
            </div>
            <div class="hero-copy">
              <p class="hero-lede">
                An interactive view of station-level heat, freezing, and precipitation observations—built
                to support a midterm report without turning weather associations into crop-health claims.
              </p>
              <div class="hero-tags">
                <span>NOAA GHCN-Daily</span><span>Five stations</span><span>22 calendar years</span>
              </div>
            </div>
            <aside class="interpretation-note">
              <span class="note-kicker">Interpretation boundary</span>
              <p>These are outdoor station measurements. They describe weather exposure, not disease,
                yield, root quality, or conditions beneath ginseng shade structures.</p>
            </aside>
          </div>

          <div class="metric-grid" aria-label="Dataset summary">
            <article class="metric-card"><span>Study window</span><strong>2004–2025</strong><small>22 complete calendar years</small></article>
            <article class="metric-card"><span>Weather stations</span><strong>${datasets.stations.length}</strong><small>Central Wisconsin references</small></article>
            <article class="metric-card"><span>Daily records</span><strong>${datasets.daily.length.toLocaleString()}</strong><small>Station-day rows retained</small></article>
            <article class="metric-card"><span>Summary records</span><strong>${datasets.summary.length.toLocaleString()}</strong><small>Station × year × period</small></article>
          </div>

          <section class="content-section">
            <div class="section-heading">
              <div><p class="eyebrow">Preliminary results</p><h2>Three views into weather variability</h2></div>
              <p>Baseline labels use the repository’s documented thresholds. Hover for station-year detail
                or use Explore Data to change the evidence slice.</p>
            </div>
            <div class="overview-chart-grid">
              <article class="chart-card chart-card-wide">
                <div id="overview-hot-chart" class="chart chart-medium" role="img" aria-label="Growing-season hot days by year"></div>
                <p id="overview-hot-finding" class="finding"></p>
              </article>
              <article class="chart-card">
                <div id="overview-wet-chart" class="chart chart-medium" role="img" aria-label="Mean growing-season wet days by station"></div>
                <p id="overview-wet-finding" class="finding"></p>
              </article>
              <article class="chart-card">
                <div id="overview-coverage-chart" class="chart chart-medium" role="img" aria-label="Minimum growing-season coverage by year"></div>
                <p id="overview-coverage-finding" class="finding"></p>
              </article>
            </div>
          </section>

          <section class="content-section station-section">
            <div class="section-heading">
              <div><p class="eyebrow">Observation network</p><h2>Five retained NOAA stations</h2></div>
              <p>Hover a station for its name, coordinates, and geographic role. Scroll to zoom and drag
                to pan within the four-county Central Wisconsin region.</p>
            </div>
            <article class="chart-card station-map-card">
              <div id="station-map-chart" class="chart station-map" role="img"
                aria-label="Interactive regional map of five retained NOAA stations"></div>
              <div class="map-caption">
                <p><strong>Regional context only.</strong> County boundaries: U.S. Census Bureau via
                  us-atlas. The two Marshfield stations are about 4.3 km apart and are not independent
                  spatial samples.</p>
                <span>Lincoln · Marathon · Wood · Portage counties</span>
              </div>
            </article>
            <details class="station-table-details">
              <summary>View accessible station table</summary>
              <div class="table-shell">
                <table>
                  <thead><tr><th>Station</th><th>Latitude</th><th>Longitude</th><th>Geographic role</th></tr></thead>
                  <tbody>${stationTableRows()}</tbody>
                </table>
              </div>
            </details>
          </section>
        </section>

        <section class="page" id="page-explore" data-page="explore" hidden>
          <div class="page-heading">
            <div><p class="eyebrow">Station × year evidence</p><h1>Explore Baseline Summaries</h1></div>
            <p>Compare observed event counts and usable-data coverage. Empty labels remain unknown and are
              reported separately—not silently counted as no-event days.</p>
          </div>

          <div class="explorer-layout">
            <aside class="filter-card" aria-label="Explore data filters">
              <div class="filter-title"><span>Filters</span><button id="explore-reset" class="text-button" type="button">Reset</button></div>
              <fieldset>
                <legend>Station</legend>
                <div class="inline-actions">
                  <button id="select-all-stations" class="mini-button" type="button">Select all</button>
                  <button id="clear-stations" class="mini-button" type="button">Clear</button>
                </div>
                <div class="station-checks">${stationCheckboxes()}</div>
              </fieldset>
              <fieldset>
                <legend>Year range</legend>
                <div class="paired-inputs">
                  <label>From<select id="explore-start-year">${yearOptions(state.explore.startYear)}</select></label>
                  <label>To<select id="explore-end-year">${yearOptions(state.explore.endYear)}</select></label>
                </div>
              </fieldset>
              <label class="field-label">Period
                <select id="explore-period">
                  <option value="Annual">Annual</option>
                  <option value="Apr-Oct" selected>April–October</option>
                </select>
              </label>
              <label class="field-label">Metric
                <select id="explore-metric">${metricOptions(state.explore.metric)}</select>
              </label>
              <div id="metric-definition" class="definition-box"></div>
            </aside>

            <div class="explorer-results">
              <div class="result-toolbar">
                <p id="explore-result-count" aria-live="polite"></p>
                <div>
                  <button class="button button-secondary" type="button" data-chart-export="explore-trend-chart">Trend PNG</button>
                  <button class="button button-secondary" type="button" data-chart-export="explore-heatmap-chart">Heatmap PNG</button>
                  <button id="export-explore-csv" class="button" type="button">Filtered CSV</button>
                </div>
              </div>
              <article class="chart-card">
                <div id="explore-trend-chart" class="chart chart-large" role="img" aria-label="Selected metric trend by station and year"></div>
              </article>
              <article class="chart-card">
                <div id="explore-heatmap-chart" class="chart chart-large" role="img" aria-label="Selected metric station by year heatmap"></div>
              </article>
              <article class="table-card">
                <div class="card-heading"><div><p class="eyebrow">Current selection</p><h2>Station summary</h2></div>
                  <p id="explore-table-note"></p></div>
                <div class="table-shell"><table>
                  <thead><tr><th>Station</th><th>Years</th><th>Mean</th><th>Minimum</th><th>Maximum</th><th>Unknown</th></tr></thead>
                  <tbody id="explore-summary-body"></tbody>
                </table></div>
              </article>
            </div>
          </div>
        </section>

        <section class="page" id="page-daymet" data-page="daymet" hidden>
          <div class="page-heading">
            <div><p class="eyebrow">Daymet V4 R1 · Marathon County</p><h1>Daymet Sampling-Point Explorer</h1></div>
            <p>Interactive views of gridded Daymet estimates at five geographic sampling points.
              These are not verified farms and should not be interpreted as crop outcomes.</p>
          </div>

          <div class="metric-grid daymet-metrics" id="daymet-metric-cards"></div>

          <div class="explorer-layout daymet-layout">
            <aside class="filter-card" aria-label="Daymet filters">
              <div class="filter-title"><span>Daymet filters</span><button id="daymet-reset" class="text-button" type="button">Reset</button></div>
              <fieldset>
                <legend>County sampling point</legend>
                <div class="inline-actions">
                  <button id="select-all-daymet-points" class="mini-button" type="button">Select all</button>
                  <button id="clear-daymet-points" class="mini-button" type="button">Clear</button>
                </div>
                <div class="station-checks">${daymetPointCheckboxes()}</div>
              </fieldset>
              <fieldset>
                <legend>Year range</legend>
                <div class="paired-inputs">
                  <label>From<select id="daymet-start-year">${yearOptions(state.daymet.startYear)}</select></label>
                  <label>To<select id="daymet-end-year">${yearOptions(state.daymet.endYear)}</select></label>
                </div>
              </fieldset>
              <label class="field-label">Period
                <select id="daymet-period">
                  <option value="annual">Annual</option>
                  <option value="growing_season" selected>April–October</option>
                </select>
              </label>
              <label class="field-label">Metric
                <select id="daymet-metric">${daymetMetricOptions(state.daymet.metric)}</select>
              </label>
              <div id="daymet-definition" class="definition-box"></div>
            </aside>

            <div class="explorer-results">
              <div class="result-toolbar">
                <p id="daymet-result-count" aria-live="polite"></p>
                <div>
                  <button class="button button-secondary" type="button" data-chart-export="daymet-line-chart">Line PNG</button>
                  <button class="button button-secondary" type="button" data-chart-export="daymet-heatmap-chart">Heatmap PNG</button>
                  <button id="export-daymet-csv" class="button" type="button">Filtered CSV</button>
                </div>
              </div>
              <article class="chart-card">
                <div id="daymet-line-chart" class="chart chart-large" role="img" aria-label="Daymet county sampling point line chart"></div>
              </article>
              <div class="overview-chart-grid">
                <article class="chart-card">
                  <div id="daymet-mean-chart" class="chart chart-medium" role="img" aria-label="Daymet yearly five-point mean chart"></div>
                  <p id="daymet-mean-finding" class="finding"></p>
                </article>
                <article class="chart-card">
                  <div id="daymet-heatmap-chart" class="chart chart-medium" role="img" aria-label="Daymet sampling point heatmap"></div>
                  <p id="daymet-heatmap-finding" class="finding"></p>
                </article>
              </div>
              <article class="chart-card">
                <div id="daymet-reference-chart" class="chart chart-medium" role="img" aria-label="NOAA baseline versus Daymet reference coordinates"></div>
              </article>
              <article class="table-card">
                <div class="card-heading">
                  <div><p class="eyebrow">Current Daymet selection</p><h2>Sampling-point summary</h2></div>
                  <p id="daymet-table-note"></p>
                </div>
                <div class="table-shell"><table>
                  <thead><tr><th>Point</th><th>Years</th><th>Mean</th><th>Minimum</th><th>Maximum</th><th>Unknown</th></tr></thead>
                  <tbody id="daymet-summary-body"></tbody>
                </table></div>
              </article>
            </div>
          </div>

          <section class="limitations daymet-note">
            <div><p class="eyebrow">Daymet interpretation</p><h2>Gridded Estimates</h2></div>
            <ul>
              <li>Daymet values are gridded weather estimates at geographic sampling points, not measurements from verified farms.</li>
              <li>Precipitation is water-equivalent precipitation, and run duration is calculated within the selected period.</li>
              <li>Daymet calendar omissions are retained as unknown; missing values are not converted to dry or no-event days.</li>
            </ul>
          </section>
        </section>

        <section class="page" id="page-daily" data-page="daily" hidden>
          <div class="page-heading">
            <div><p class="eyebrow">Exploratory sensitivity analysis</p><h1>Daily Detail & Sensitivity</h1></div>
            <p>Controls below recalculate labels in this browser only. They do not alter or masquerade as
              the repository’s official baseline outputs.</p>
          </div>

          <section class="sensitivity-panel">
            <div class="control-row primary-controls">
              <label>Station<select id="daily-station">${stationOptions(state.daily.station)}</select></label>
              <label>Year<select id="daily-year">${yearOptions(state.daily.year)}</select></label>
              <button id="reset-thresholds" class="button button-secondary" type="button">Restore baseline</button>
            </div>
            <div class="threshold-grid">
              <label>Hot threshold <span>°C, at or above</span>
                <input id="threshold-hot" type="number" min="-20" max="50" step="0.5" value="${thresholds.hot_tmax_at_least_c}">
              </label>
              <label>Wet-day threshold <span>mm, at or above</span>
                <input id="threshold-wet" type="number" min="0.1" max="100" step="0.1" value="${thresholds.wet_prcp_at_least_mm}">
              </label>
              <label>Heavy precipitation <span>mm, at or above</span>
                <input id="threshold-heavy" type="number" min="0.1" max="200" step="0.5" value="${thresholds.heavy_prcp_at_least_mm}">
              </label>
              <label>Prolonged wet duration <span>consecutive days</span>
                <input id="threshold-duration" type="number" min="2" max="30" step="1" value="${thresholds.prolonged_wet_minimum_days}">
              </label>
              <label>Season starts
                <select id="threshold-start-month">${monthOptions(4)}</select>
              </label>
              <label>Season ends
                <select id="threshold-end-month">${monthOptions(10)}</select>
              </label>
            </div>
            <div class="panel-foot">
              <p id="sensitivity-definition">Freeze remains fixed at TMIN &lt; 0°C. Wet runs are computed on the
                station’s continuous 2004–2025 calendar before filtering the selected year and season.</p>
              <p id="threshold-error" class="form-error" role="alert"></p>
            </div>
          </section>

          <div id="daily-summary-cards" class="metric-grid daily-metrics"></div>
          <div id="daily-gap-warning" class="data-warning" hidden></div>

          <div class="daily-chart-grid">
            <article class="chart-card chart-card-wide">
              <div id="daily-temperature-chart" class="chart chart-large" role="img" aria-label="Daily maximum and minimum temperature"></div>
            </article>
            <article class="chart-card chart-card-wide">
              <div id="daily-precipitation-chart" class="chart chart-large" role="img" aria-label="Daily precipitation and missing observations"></div>
            </article>
          </div>

          <section class="table-card comparison-card">
            <div class="card-heading">
              <div><p class="eyebrow">Do not overwrite the baseline</p><h2>Baseline vs current controls</h2></div>
              <p id="comparison-note"></p>
            </div>
            <div class="table-shell"><table>
              <thead><tr><th>Event</th><th>Official baseline true</th><th>Official unknown</th><th>Exploratory true</th><th>Exploratory unknown</th></tr></thead>
              <tbody id="baseline-comparison-body"></tbody>
            </table></div>
          </section>

          <section class="table-card">
            <div class="card-heading">
              <div><p class="eyebrow">Observed dates</p><h2>Event and gap log</h2></div>
              <p id="event-log-note"></p>
            </div>
            <div class="table-shell table-scroll"><table>
              <thead><tr><th>Date</th><th>TMAX</th><th>TMIN</th><th>PRCP</th><th>Labels / data gaps</th></tr></thead>
              <tbody id="daily-event-body"></tbody>
            </table></div>
          </section>
        </section>

        <section class="page" id="page-results" data-page="results" hidden>
          <div class="page-heading">
            <div><p class="eyebrow">NOAA–Daymet cross-check · April–October, 2004–2025</p><h1>NOAA–Daymet Comparison Results</h1></div>
            <p>Paired station-level comparison between five central Wisconsin NOAA GHCN-Daily stations and
              Daymet V4 R1 estimates at matching station coordinates across 23,540 station-date keys.</p>
          </div>

          <div class="metric-grid" id="results-metric-cards" aria-label="NOAA–Daymet comparison summary"></div>

          <section class="content-section results-section">
            <div class="section-heading">
              <div><p class="eyebrow">Daily temperature agreement</p><h2>Same-date Tmax and Tmin differences</h2></div>
              <div class="section-actions">
                <button class="button button-secondary" type="button" data-chart-export="results-temp-mae-chart">MAE PNG</button>
                <button class="button button-secondary" type="button" data-chart-export="results-temp-bias-chart">Bias PNG</button>
              </div>
            </div>
            <div class="overview-chart-grid">
              <article class="chart-card">
                <div id="results-temp-mae-chart" class="chart chart-medium" role="img" aria-label="Daily temperature mean absolute error by station"></div>
                <p id="results-temp-mae-finding" class="finding"></p>
              </article>
              <article class="chart-card">
                <div id="results-temp-bias-chart" class="chart chart-medium" role="img" aria-label="Daily temperature mean bias Daymet minus NOAA by station"></div>
                <p id="results-temp-bias-finding" class="finding"></p>
              </article>
            </div>

            <article class="shift-callout" aria-label="Exploratory Tmax date-shift check">
              <div class="shift-callout-head">
                <div>
                  <p class="eyebrow">Exploratory diagnostic · observation-day convention</p>
                  <h3>Why same-date Tmax MAE jumps to ~3°C at three stations</h3>
                </div>
                <span class="shift-pill">CSVs retain same-date matching</span>
              </div>
              <p class="shift-callout-copy">
                Comparing NOAA Tmax on calendar date <em>D</em> with Daymet Tmax on <em>D−1</em> reduced
                MAE sharply at all three non-airport stations, while same-date matching stayed lowest at both
                airport stations (Wausau ASOS and Marshfield Municipal Airport). This pattern is consistent
                with a difference in observation-day assignment; confirming it requires checking station
                reporting practices and history.
              </p>
              <div class="shift-grid" id="results-shift-grid"></div>
            </article>
          </section>

          <section class="content-section results-section">
            <div class="section-heading">
              <div><p class="eyebrow">Precipitation frequency</p><h2>Seasonal wet-day agreement (PRCP ≥ 1 mm)</h2></div>
              <p>Both counts use only dates with usable precipitation in both NOAA and Daymet (197–214 paired days per season).</p>
            </div>

            <section class="quality-controls results-controls" aria-label="Seasonal wet-day comparison filters">
              <label>Station
                <select id="results-station">
                  <option value="all">All five stations</option>
                  ${stationOptions('')}
                </select>
              </label>
              <label>From year
                <select id="results-start-year">${yearOptions(state.results.startYear)}</select>
              </label>
              <label>To year
                <select id="results-end-year">${yearOptions(state.results.endYear)}</select>
              </label>
              <div class="results-control-actions">
                <button id="results-reset" class="button button-secondary" type="button">Reset</button>
                <button class="button button-secondary" type="button" data-chart-export="results-wet-summary-chart">Summary PNG</button>
                <button class="button button-secondary" type="button" data-chart-export="results-wet-heatmap-chart">Heatmap PNG</button>
                <button class="button button-secondary" type="button" data-chart-export="results-wet-trend-chart">Trend PNG</button>
                <button id="export-results-csv" class="button" type="button">Seasonal CSV</button>
              </div>
            </section>

            <div class="overview-chart-grid">
              <article class="chart-card">
                <div id="results-wet-summary-chart" class="chart chart-medium" role="img" aria-label="Mean seasonal wet days comparing NOAA and Daymet by station"></div>
                <p id="results-wet-summary-finding" class="finding"></p>
              </article>
              <article class="chart-card">
                <div id="results-wet-heatmap-chart" class="chart chart-medium" role="img" aria-label="Seasonal wet-day difference Daymet minus NOAA heatmap"></div>
                <p id="results-wet-heatmap-finding" class="finding"></p>
              </article>
              <article class="chart-card chart-card-wide">
                <div id="results-wet-trend-chart" class="chart chart-large" role="img" aria-label="Seasonal wet-day difference across years"></div>
                <p id="results-wet-trend-finding" class="finding"></p>
              </article>
            </div>
          </section>

          <section class="table-card results-table-card">
            <div class="card-heading">
              <div><p class="eyebrow">Station-level summary</p><h2>Temperature & wet-day agreement</h2></div>
              <p>Same-date daily temperature metrics (4,684–4,707 paired days) and 22-season mean wet-day counts.</p>
            </div>
            <div class="table-shell"><table>
              <thead>
                <tr>
                  <th>NOAA station</th>
                  <th>Tmax bias / MAE (°C)</th>
                  <th>Tmin bias / MAE (°C)</th>
                  <th>NOAA wet days</th>
                  <th>Daymet wet days</th>
                  <th>Mean extra Daymet wet days</th>
                  <th>Mean abs. diff (days)</th>
                </tr>
              </thead>
              <tbody id="results-station-summary-body"></tbody>
            </table></div>
          </section>

          <section class="table-card results-table-card">
            <div class="card-heading">
              <div><p class="eyebrow">Station × season records</p><h2>Seasonal wet-day breakdown</h2></div>
              <p id="results-seasonal-note"></p>
            </div>
            <div class="table-shell table-scroll"><table>
              <thead>
                <tr>
                  <th>Station</th>
                  <th>Year</th>
                  <th>Paired / expected days</th>
                  <th>NOAA wet days</th>
                  <th>Daymet wet days</th>
                  <th>Difference (Daymet − NOAA)</th>
                </tr>
              </thead>
              <tbody id="results-seasonal-body"></tbody>
            </table></div>
          </section>

          <section class="limitations">
            <div><p class="eyebrow">Comparison boundaries</p><h2>Interpretation Limits</h2></div>
            <ul>
              <li>Seasonal wet-day counts quantify frequency on dates shared by both datasets; they leave daily event timing and precipitation amount agreement unanswered.</li>
              <li>Daymet estimates apply to gridded cells, while NOAA measurements apply to station points.</li>
              <li>Daymet uses station observations as inputs, which limits the independence of this cross-check.</li>
              <li>All results describe outdoor weather exposure and cannot establish conditions under ginseng shade structures.</li>
            </ul>
          </section>
        </section>

        <section class="page page-poster" id="page-poster" data-page="poster" hidden>
          <div class="poster-header">
            <div>
              <p class="eyebrow">CS 598 · Digital Agriculture</p>
              <h1>Project Poster</h1>
            </div>
            <div class="poster-actions">
              <a class="button" href="${posterPdfUrl}" target="_blank" rel="noopener noreferrer">Open full PDF</a>
              <a class="button button-secondary" href="${posterPdfUrl}" download="Ginseng_King_Poster.pdf">Download PDF</a>
              <a class="button button-secondary" href="${posterPptxUrl}" download="Ginseng_King_Poster.pptx">Download PPTX</a>
            </div>
          </div>

          <div class="poster-stage">
            <a
              class="poster-link"
              href="${posterPdfUrl}"
              target="_blank"
              rel="noopener noreferrer"
              title="Open full-resolution PDF poster in a new tab"
            >
              <img
                class="poster-image"
                src="${posterPngUrl}"
                alt="Historical Growing-Season Weather Exposure in Wisconsin's American Ginseng Region — project poster"
                width="2880"
                height="1620"
              />
            </a>
          </div>
        </section>

        <section class="page" id="page-methods" data-page="methods" hidden>
          <div class="page-heading">
            <div><p class="eyebrow">Data quality, methods & limitations</p><h1>Data Quality, Methods & Limitations</h1></div>
            <p>Coverage, thresholds, provenance, and analytical limits are part of the result—not footnotes
              to be hidden after a chart is exported.</p>
          </div>

          <section class="quality-controls">
            <label>Coverage variable
              <select id="quality-variable">
                <option value="prcp">PRCP</option>
                <option value="tmax">TMAX</option>
                <option value="tmin">TMIN</option>
              </select>
            </label>
            <label>Period
              <select id="quality-period">
                <option value="Apr-Oct">April–October</option>
                <option value="Annual">Annual</option>
              </select>
            </label>
            <button class="button button-secondary" type="button" data-chart-export="quality-heatmap-chart">Coverage PNG</button>
          </section>

          <article class="chart-card">
            <div id="quality-heatmap-chart" class="chart chart-large" role="img" aria-label="Station year coverage heatmap"></div>
          </article>

          <section class="table-card">
            <div class="card-heading">
              <div><p class="eyebrow">Every station-year</p><h2>Usable and unknown days</h2></div>
              <p id="quality-table-note"></p>
            </div>
            <div class="table-shell table-scroll"><table>
              <thead><tr><th>Station</th><th>Year</th><th>Expected days</th><th>Usable days</th><th>Unknown days</th><th>Coverage</th></tr></thead>
              <tbody id="quality-table-body"></tbody>
            </table></div>
          </section>

          <div class="methods-grid">
            <article class="method-card">
              <p class="eyebrow">Baseline definitions</p><h2>Screening thresholds</h2>
              <dl class="threshold-list">
                <div><dt>Freezing day</dt><dd>TMIN &lt; ${thresholds.freezing_tmin_below_c}°C</dd></div>
                <div><dt>Hot day</dt><dd>TMAX ≥ ${thresholds.hot_tmax_at_least_c}°C</dd></div>
                <div><dt>Wet day</dt><dd>PRCP ≥ ${thresholds.wet_prcp_at_least_mm} mm</dd></div>
                <div><dt>Heavy precipitation</dt><dd>PRCP ≥ ${thresholds.heavy_prcp_at_least_mm} mm</dd></div>
                <div><dt>Prolonged wet day</dt><dd>In a run ≥ ${thresholds.prolonged_wet_minimum_days} wet days</dd></div>
              </dl>
              <p class="method-note">The 30°C and three-day choices are adjustable project screening
                definitions, not validated American-ginseng damage thresholds.</p>
            </article>

            <article class="method-card">
              <p class="eyebrow">Processing record</p><h2>Static, traceable inputs</h2>
              <dl class="metadata-list">
                <div><dt>Study period</dt><dd>${datasets.metadata.period}</dd></div>
                <div><dt>Cleaning note date</dt><dd>${escapeHtml(manifest.cleaning_documentation_date ?? 'Not recorded')}</dd></div>
                <div><dt>Raw download date</dt><dd>${escapeHtml(manifest.raw_download_date ?? 'Not recorded')}</dd></div>
                <div><dt>Website copy prepared</dt><dd>${formatDate(manifest.prepared_at.slice(0, 10))}</dd></div>
                <div><dt>Boolean encoding</dt><dd>true / false / empty = unknown</dd></div>
              </dl>
              <p class="method-note">The source processing metadata does not record a separate execution
                timestamp. The documentation date is shown without relabeling it as one.</p>
            </article>
            <article class="method-card method-card-wide">
              <p class="eyebrow">Metadata status counts</p><h2>Cleaning outcome ledger</h2>
              <p class="ledger-intro">Counts cover all ${datasets.metadata.rows.toLocaleString()} station-day rows.
                Exclusion applies per variable, so one excluded value does not discard the other variables on that date.</p>
              <div class="status-ledger">
                ${Object.entries(datasets.metadata.status_counts)
                  .map(
                    ([variable, counts]) => `<div class="status-block">
                      <span>${variable}</span><strong>${counts.usable.toLocaleString()}</strong><small>usable values</small>
                      <dl>${Object.entries(counts)
                        .filter(([status]) => status !== 'usable')
                        .map(
                          ([status, count]) =>
                            `<div><dt>${STATUS_LABELS[status] ?? status.replaceAll('_', ' ')}</dt><dd>${count.toLocaleString()}</dd></div>`,
                        )
                        .join('')}</dl>
                    </div>`,
                  )
                  .join('')}
              </div>
            </article>
          </div>

          <section class="content-section">
            <div class="section-heading">
              <div><p class="eyebrow">Analysis coverage</p><h2>Why screening and final coverage differ</h2></div>
            </div>
            <div class="explanation-grid">
              <article><span>01</span><h3>Station screening</h3><p>The selection stage used a project
                criterion of at least 95% usable April–October observations in 2025 and then audited
                2004–2025. This is not a NOAA quality standard.</p></article>
              <article><span>02</span><h3>Final cleaning</h3><p>Analysis coverage additionally excludes
                quality-flagged values, negative precipitation, accumulated or presumed-zero
                precipitation, and inconsistent TMAX/TMIN pairs.</p></article>
              <article><span>03</span><h3>Unknown stays unknown</h3><p>No interpolation or imputation is
                used. Missing precipitation is never converted to a dry day and always breaks an
                observed wet run.</p></article>
            </div>
          </section>

          <section class="limitations">
            <div><p class="eyebrow">Required interpretation limits</p><h2>Interpretation Limits</h2></div>
            <ul>
              <li>Stations measure outdoor air temperature and precipitation—not temperature under shade
                structures, soil moisture, leaf wetness, root-zone conditions, or plant health.</li>
              <li>These data cannot establish causality for disease, yield, or root quality.</li>
              <li>The two Marshfield stations are approximately 4.3 km apart and cannot be treated as
                independent spatial samples.</li>
              <li>PRCP is liquid-equivalent precipitation; it is not a direct measurement of liquid rain
                or field water availability.</li>
              <li>A short wet run next to a missing day can remain unknown. Confirmed runs are never
                bridged across a missing observation.</li>
            </ul>
          </section>

          <section class="content-section">
            <div class="section-heading">
              <div><p class="eyebrow">Provenance</p><h2>Canonical cleaned & comparison files</h2></div>
              <p>Build-time copies retain the source bytes and SHA-256 checksums.</p>
            </div>
            <div class="file-grid">
              ${[...manifest.files, ...(manifest.comparison?.files ?? [])]
                .map(
                  (file) => `<article class="file-card"><span>${file.name.endsWith('.csv') ? 'CSV' : 'JSON'}</span>
                    <h3>${file.name}</h3><p>${file.rows ? `${file.rows.toLocaleString()} data rows` : 'Thresholds, stations, and checksums'}</p>
                    <code title="${file.sha256}">${file.sha256.slice(0, 16)}…</code></article>`,
                )
                .join('')}
            </div>
          </section>

          <section class="coming-next">
            <div><span class="status-pill">Now included</span><h2>Results & Project Poster</h2>
              <p>The dashboard now includes paired NOAA–Daymet temperature and wet-day comparison results
                under <strong>Results</strong> as well as the presentation poster under <strong>Poster</strong>.</p></div>
            <span class="coming-mark" aria-hidden="true">R</span>
          </section>
        </section>

        <section class="page" id="page-about" data-page="about" hidden>
          <div class="page-heading">
            <div><p class="eyebrow">Team and responsibilities</p><h1>Meet the Ginseng King Team</h1></div>
            <p>Responsibilities below are transcribed from the submitted CS 598 project proposal.
              Every member owns a primary area and also reviews the final results.</p>
          </div>

          <div class="team-grid">
            ${TEAM_MEMBERS.map(
              (member) => `<article class="team-card">
                <div class="member-heading">
                  <span class="member-initials" aria-hidden="true">${member.initials}</span>
                  <div><p class="eyebrow">${member.focus}</p><h2>${member.name}</h2></div>
                </div>
                <h3>Primary responsibilities</h3>
                <ul>${member.responsibilities.map((item) => `<li>${item}</li>`).join('')}</ul>
                <div class="contact-row">
                  <span>Contact</span>
                  <a href="mailto:${member.email}">${member.email}</a>
                </div>
              </article>`,
            ).join('')}
          </div>

          <section class="collaboration-card">
            <div>
              <p class="eyebrow">Remote collaboration plan</p>
              <h2>Shared work, weekly coordination</h2>
            </div>
            <div class="collaboration-points">
              <article><span>01</span><h3>Shared repository</h3><p>Code and documents are maintained in a shared Git repository.</p></article>
              <article><span>02</span><h3>Weekly meeting</h3><p>The team plans one online meeting each week and tracks work, deadlines, and progress.</p></article>
              <article><span>03</span><h3>Meaningful remote work</h3><p>Remote members contribute to collection, cleaning, analysis, visualization, and writing.</p></article>
            </div>
          </section>

          <p class="proposal-source">Source: <strong>Ginseng King Project Proposal — Historical Weather
            Analysis for Wisconsin American Ginseng</strong>, “Team Responsibilities” and “Remote
            Collaboration.”</p>
        </section>

        <footer class="site-footer">
          <span>Ginseng King · CS 598 Digital Agriculture</span>
          <span>Static NOAA evidence dashboard · No backend</span>
        </footer>
      </main>
    </div>`;
}

function initializeState() {
  const thresholds = datasets.metadata.thresholds;
  state = {
    route: 'overview',
    explore: {
      stations: datasets.stations.slice(0, 3).map((station) => station.id),
      startYear: 2004,
      endYear: 2025,
      period: 'Apr-Oct',
      metric: 'hot',
    },
    daymet: {
      points: [...DAYMET_POINT_ORDER],
      startYear: 2004,
      endYear: 2025,
      period: 'growing_season',
      metric: 'freezing',
    },
    daily: {
      station: datasets.stations[0].id,
      year: 2025,
      thresholds: {
        hotC: thresholds.hot_tmax_at_least_c,
        wetMm: thresholds.wet_prcp_at_least_mm,
        heavyMm: thresholds.heavy_prcp_at_least_mm,
        prolongedDays: thresholds.prolonged_wet_minimum_days,
        startMonth: 4,
        endMonth: 10,
      },
    },
    quality: {
      variable: 'prcp',
      period: 'Apr-Oct',
    },
    results: {
      station: 'all',
      startYear: 2004,
      endYear: 2025,
    },
  };
}

function renderStationMap() {
  const mapName = 'central-wisconsin-station-region';
  registerMap(mapName, datasets.stationRegion);

  const pointLayout = {
    USC00475364: { label: 'top', offset: [0, -2] },
    USW00014897: { label: 'right', offset: [0, 0] },
    USC00475120: { label: 'left', offset: [-8, -7] },
    USW00094985: { label: 'right', offset: [8, 7] },
    USC00478171: { label: 'right', offset: [0, 0] },
  };

  renderChart('station-map-chart', {
    ...baseChartOption({
      title: 'Central Wisconsin station network',
      subtitle: 'Four-county extent centered on the retained NOAA stations · hover points for details',
      filename: 'ginseng-king-station-map',
    }),
    tooltip: {
      trigger: 'item',
      confine: true,
      formatter: (params) => {
        const station = params.data;
        if (!station?.stationId) return `<strong>${params.name} County</strong>`;
        return `<strong>${station.name}</strong><br>${station.stationId}<br>` +
          `Latitude: ${station.latitude.toFixed(4)}<br>Longitude: ${station.longitude.toFixed(4)}<br>` +
          `Geographic role: ${station.role}`;
      },
    },
    geo: {
      map: mapName,
      roam: true,
      scaleLimit: { min: 0.9, max: 8 },
      layoutCenter: ['50%', '57%'],
      layoutSize: '88%',
      itemStyle: {
        areaColor: '#e6eee6',
        borderColor: '#9aafa4',
        borderWidth: 1.2,
      },
      emphasis: {
        itemStyle: { areaColor: '#d5e4d6' },
        label: { color: '#173f35', fontWeight: 700 },
      },
      select: { disabled: true },
      label: {
        show: true,
        color: '#70827b',
        fontSize: 10,
        formatter: ({ name }) => `${name} Co.`,
      },
    },
    graphic: [
      {
        type: 'text',
        right: 24,
        bottom: 19,
        style: {
          text: 'N ↑',
          fill: '#506a62',
          font: '700 12px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
        },
      },
    ],
    series: datasets.stations.map((station) => ({
      name: station.name,
      type: 'scatter',
      coordinateSystem: 'geo',
      symbol: 'circle',
      symbolSize: 15,
      symbolOffset: pointLayout[station.id].offset,
      data: [
        {
          name: station.name,
          value: [station.longitude, station.latitude],
          stationId: station.id,
          latitude: station.latitude,
          longitude: station.longitude,
          role: STATION_ROLES[station.id],
        },
      ],
      label: {
        show: true,
        position: pointLayout[station.id].label,
        distance: 7,
        formatter: station.name,
        color: '#203630',
        fontSize: 9,
        fontWeight: 650,
        textBorderColor: '#ffffff',
        textBorderWidth: 3,
      },
      itemStyle: {
        color: stationColor(station.id),
        borderColor: '#ffffff',
        borderWidth: 2,
        shadowBlur: 5,
        shadowColor: 'rgba(23,63,53,.25)',
      },
      emphasis: {
        scale: 1.45,
        label: { fontSize: 11, fontWeight: 750 },
      },
      z: 5,
    })),
  });
}

function renderOverview() {
  renderStationMap();
  const growing = datasets.summary.filter((row) => row.period === 'Apr-Oct');
  const years = Array.from({ length: 22 }, (_, index) => 2004 + index);

  const hotByYear = years.map((year) => {
    const values = growing
      .filter((row) => row.year === year)
      .map((row) => row.is_hot_day_true_days);
    return {
      year,
      average: mean(values),
      minimum: Math.min(...values),
      maximum: Math.max(...values),
    };
  });

  renderChart('overview-hot-chart', {
    ...baseChartOption({
      title: 'Growing-season hot days',
      subtitle: 'Five-station mean and observed station range · baseline TMAX ≥ 30°C',
      filename: 'ginseng-king-overview-hot-days',
      grid: { top: 96 },
    }),
    tooltip: {
      trigger: 'axis',
      formatter: (items) => {
        const entry = hotByYear[items[0]?.dataIndex];
        return `<strong>${entry.year}</strong><br>Five-station mean: ${formatNumber(entry.average)} days<br>` +
          `Observed station range: ${entry.minimum}–${entry.maximum} days`;
      },
    },
    legend: { top: 64, left: 12, data: ['Five-station mean', 'Station range'] },
    xAxis: {
      type: 'category',
      data: years,
      boundaryGap: false,
      axisLabel: { interval: 2, color: CHART_MUTED },
      axisLine: { lineStyle: { color: CHART_GRID } },
    },
    yAxis: {
      type: 'value',
      name: 'days',
      ...VERTICAL_AXIS_NAME,
      minInterval: 1,
      axisLabel: { color: CHART_MUTED },
      splitLine: { lineStyle: { color: CHART_GRID } },
    },
    series: [
      {
        name: 'Range floor',
        type: 'line',
        stack: 'range',
        data: hotByYear.map((entry) => entry.minimum),
        symbol: 'none',
        lineStyle: { opacity: 0 },
        areaStyle: { opacity: 0 },
        tooltip: { show: false },
      },
      {
        name: 'Station range',
        type: 'line',
        stack: 'range',
        data: hotByYear.map((entry) => entry.maximum - entry.minimum),
        symbol: 'none',
        lineStyle: { opacity: 0 },
        areaStyle: { color: '#d95f59', opacity: 0.16 },
      },
      {
        name: 'Five-station mean',
        type: 'line',
        data: hotByYear.map((entry) => Number(entry.average.toFixed(1))),
        smooth: 0.18,
        symbolSize: 5,
        lineStyle: { width: 3, color: '#b64e4a' },
        itemStyle: { color: '#b64e4a' },
      },
    ],
  });

  const wetByStation = datasets.stations.map((station) => {
    const rows = growing.filter((row) => row.station_id === station.id);
    return {
      station,
      value: mean(rows.map((row) => row.is_wet_day_true_days)),
    };
  });

  renderChart('overview-wet-chart', {
    ...baseChartOption({
      title: 'Typical wet-day count differs by station',
      subtitle: 'Mean April–October count, 2004–2025 · baseline PRCP ≥ 1 mm',
      filename: 'ginseng-king-overview-wet-days',
      grid: { left: 132, bottom: 34 },
    }),
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      formatter: (items) => `${items[0].name}<br><strong>${formatNumber(items[0].value)} days/year</strong>`,
    },
    xAxis: {
      type: 'value',
      name: 'mean days',
      axisLabel: { color: CHART_MUTED },
      splitLine: { lineStyle: { color: CHART_GRID } },
    },
    yAxis: {
      type: 'category',
      inverse: true,
      data: wetByStation.map(({ station }) => station.name),
      axisLabel: {
        color: CHART_MUTED,
        width: 116,
        overflow: 'truncate',
      },
      axisLine: { show: false },
      axisTick: { show: false },
    },
    series: [
      {
        type: 'bar',
        data: wetByStation.map(({ value }, index) => ({
          value: Number(value.toFixed(1)),
          itemStyle: { color: STATION_COLORS[index], borderRadius: [0, 4, 4, 0] },
        })),
        barMaxWidth: 24,
        label: { show: true, position: 'right', formatter: ({ value }) => formatNumber(value) },
      },
    ],
  });

  const coverageFields = [
    ['TMAX', 'tmax_coverage_pct', '#d95f59'],
    ['TMIN', 'tmin_coverage_pct', '#3977a8'],
    ['PRCP', 'prcp_coverage_pct', '#148a85'],
  ];
  renderChart('overview-coverage-chart', {
    ...baseChartOption({
      title: 'Coverage is high, but not always complete',
      subtitle: 'Lowest station coverage in each April–October season',
      filename: 'ginseng-king-overview-coverage',
      grid: { top: 96 },
    }),
    tooltip: {
      trigger: 'axis',
      valueFormatter: (value) => `${formatNumber(value, 2)}%`,
    },
    legend: { top: 64, left: 12 },
    xAxis: {
      type: 'category',
      data: years,
      boundaryGap: false,
      axisLabel: { interval: 2, color: CHART_MUTED },
      axisLine: { lineStyle: { color: CHART_GRID } },
    },
    yAxis: {
      type: 'value',
      name: '% usable',
      ...VERTICAL_AXIS_NAME,
      min: 94,
      max: 100,
      axisLabel: { formatter: '{value}%', color: CHART_MUTED },
      splitLine: { lineStyle: { color: CHART_GRID } },
    },
    series: coverageFields.map(([name, field, color]) => ({
      name,
      type: 'line',
      data: years.map((year) =>
        Math.min(...growing.filter((row) => row.year === year).map((row) => row[field])),
      ),
      symbolSize: 5,
      lineStyle: { width: 2.5, color },
      itemStyle: { color },
    })),
  });

  const highestHot = growing.reduce((best, row) =>
    row.is_hot_day_true_days > best.is_hot_day_true_days ? row : best,
  );
  document.querySelector('#overview-hot-finding').innerHTML =
    `<strong>Observed peak:</strong> ${stationName(highestHot.station_id)} recorded ` +
    `${highestHot.is_hot_day_true_days} baseline hot days in ${highestHot.year}; this is weather ` +
    `exposure, not evidence of crop damage.`;

  const wetValues = wetByStation.map((entry) => entry.value);
  document.querySelector('#overview-wet-finding').innerHTML =
    `<strong>Across-year station means span ${formatNumber(Math.min(...wetValues))}–${formatNumber(Math.max(...wetValues))} days.</strong> ` +
    `Use the explorer to see whether that difference is persistent or year-specific.`;

  const minCoverage = Math.min(
    ...growing.flatMap((row) => [
      row.tmax_coverage_pct,
      row.tmin_coverage_pct,
      row.prcp_coverage_pct,
    ]),
  );
  document.querySelector('#overview-coverage-finding').innerHTML =
    `<strong>Lowest final April–October variable coverage: ${formatNumber(minCoverage, 2)}%.</strong> ` +
    `Passing the 95% screen still leaves individual unknown days that matter for event counts and wet runs.`;
}

function explorerSelection() {
  return {
    stations: state.explore.stations,
    startYear: state.explore.startYear,
    endYear: state.explore.endYear,
    period: state.explore.period,
  };
}

function renderExplore() {
  const metric = METRICS[state.explore.metric];
  activeExploreRows = filterSummary(datasets.summary, explorerSelection());
  const years = Array.from(
    { length: state.explore.endYear - state.explore.startYear + 1 },
    (_, index) => state.explore.startYear + index,
  );

  document.querySelector('#metric-definition').innerHTML =
    `<strong>${metric.label}</strong><p>${metric.description}</p>` +
    (state.explore.metric === 'coverage'
      ? '<small>Unknown is reported as missing variable-days across TMAX, TMIN, and PRCP.</small>'
      : '<small>Counts include observed true labels only; unknown is kept separate.</small>');
  document.querySelector('#explore-result-count').textContent =
    `${activeExploreRows.length} station-year rows · ${state.explore.period === 'Annual' ? 'Annual' : 'April–October'} · ${metric.label}`;

  if (!activeExploreRows.length) {
    renderEmptyChart('explore-trend-chart', 'Station trends', 'Select at least one station to draw this chart.');
    renderEmptyChart('explore-heatmap-chart', 'Station × year heatmap', 'Select at least one station to draw this chart.');
    document.querySelector('#explore-summary-body').innerHTML =
      '<tr><td colspan="6" class="empty-cell">No stations selected.</td></tr>';
    return;
  }

  const series = state.explore.stations.map((id) => ({
    name: stationName(id),
    type: 'line',
    data: years.map((year) => {
      const row = activeExploreRows.find((entry) => entry.station_id === id && entry.year === year);
      const value = row ? metricValue(row, state.explore.metric) : null;
      return Number.isFinite(value) ? Number(value.toFixed(2)) : null;
    }),
    connectNulls: false,
    showSymbol: years.length <= 12,
    symbolSize: 6,
    lineStyle: { width: 2.5, color: stationColor(id) },
    itemStyle: { color: stationColor(id) },
    emphasis: { focus: 'series', lineStyle: { width: 4 } },
  }));

  renderChart('explore-trend-chart', {
    ...baseChartOption({
      title: `${metric.label} by station and year`,
      subtitle: `${state.explore.period === 'Annual' ? 'Annual' : 'April–October'} baseline summary · hover or highlight a station`,
      filename: `ginseng-king-${state.explore.metric}-trend`,
      grid: { top: 100, bottom: 74 },
    }),
    tooltip: {
      trigger: 'axis',
      valueFormatter: (value) => `${formatNumber(value, 2)} ${metric.unit}`,
    },
    legend: {
      type: 'scroll',
      top: 64,
      left: 12,
      right: 55,
      data: state.explore.stations.map(stationName),
    },
    dataZoom: [
      { type: 'inside', start: 0, end: 100 },
      { type: 'slider', height: 18, bottom: 12, borderColor: 'transparent', backgroundColor: '#eef3ef' },
    ],
    xAxis: {
      type: 'category',
      data: years,
      boundaryGap: false,
      name: 'year',
      axisLabel: { color: CHART_MUTED },
      axisLine: { lineStyle: { color: CHART_GRID } },
    },
    yAxis: {
      type: 'value',
      name: metric.unit,
      ...VERTICAL_AXIS_NAME,
      min: state.explore.metric === 'coverage' ? 90 : 0,
      max: state.explore.metric === 'coverage' ? 100 : undefined,
      minInterval: state.explore.metric === 'coverage' ? undefined : 1,
      axisLabel: {
        color: CHART_MUTED,
        formatter: state.explore.metric === 'coverage' ? '{value}%' : '{value}',
      },
      splitLine: { lineStyle: { color: CHART_GRID } },
    },
    series,
  });

  const heatmapData = [];
  const heatValues = [];
  state.explore.stations.forEach((id, stationIndex) => {
    years.forEach((year, yearIndex) => {
      const row = activeExploreRows.find((entry) => entry.station_id === id && entry.year === year);
      if (!row) return;
      const value = Number(metricValue(row, state.explore.metric).toFixed(2));
      heatmapData.push([yearIndex, stationIndex, value, metricUnknown(row, state.explore.metric)]);
      heatValues.push(value);
    });
  });

  const visualMinimum =
    state.explore.metric === 'coverage' ? Math.max(90, Math.floor(Math.min(...heatValues))) : 0;
  const visualMaximum =
    state.explore.metric === 'coverage' ? 100 : Math.max(1, Math.ceil(Math.max(...heatValues)));

  renderChart('explore-heatmap-chart', {
    ...baseChartOption({
      title: `${metric.label}: station × year`,
      subtitle: 'Cell color shows the baseline value; tooltip reports unknown days or variable-days',
      filename: `ginseng-king-${state.explore.metric}-heatmap`,
      grid: { left: 142, right: 82, bottom: 76 },
    }),
    tooltip: {
      position: 'top',
      formatter: ({ value }) => {
        const year = years[value[0]];
        const id = state.explore.stations[value[1]];
        const unknownUnit = state.explore.metric === 'coverage' ? 'unknown variable-days' : 'unknown days';
        return `<strong>${stationName(id)} · ${year}</strong><br>${metric.label}: ${formatNumber(value[2], 2)} ${metric.unit}<br>${value[3]} ${unknownUnit}`;
      },
    },
    dataZoom: [{ type: 'slider', xAxisIndex: 0, height: 18, bottom: 12 }],
    xAxis: {
      type: 'category',
      data: years,
      splitArea: { show: true },
      axisLabel: { color: CHART_MUTED },
      axisLine: { lineStyle: { color: CHART_GRID } },
    },
    yAxis: {
      type: 'category',
      data: state.explore.stations.map(stationName),
      splitArea: { show: true },
      axisLabel: { color: CHART_MUTED, width: 125, overflow: 'truncate' },
      axisLine: { show: false },
      axisTick: { show: false },
    },
    visualMap: {
      min: visualMinimum,
      max: visualMaximum,
      dimension: 2,
      calculable: true,
      orient: 'vertical',
      right: 4,
      top: 100,
      inRange: { color: ['#f6e7be', '#79b7a5', '#135f63'] },
      textStyle: { color: CHART_MUTED },
    },
    series: [
      {
        name: metric.label,
        type: 'heatmap',
        data: heatmapData,
        label: {
          show: years.length <= 10,
          formatter: ({ value }) => formatNumber(value[2], state.explore.metric === 'coverage' ? 1 : 0),
          color: '#173f35',
        },
        itemStyle: { borderColor: '#ffffff', borderWidth: 2 },
        emphasis: { itemStyle: { shadowBlur: 8, shadowColor: 'rgba(23,63,53,.28)' } },
      },
    ],
  });

  const summaryRows = state.explore.stations.map((id) => {
    const rows = activeExploreRows.filter((row) => row.station_id === id);
    const values = rows.map((row) => metricValue(row, state.explore.metric));
    return {
      id,
      count: rows.length,
      average: mean(values),
      minimum: Math.min(...values),
      maximum: Math.max(...values),
      unknown: rows.reduce((total, row) => total + metricUnknown(row, state.explore.metric), 0),
    };
  });

  document.querySelector('#explore-summary-body').innerHTML = summaryRows
    .map(
      (row) => `<tr><td><strong>${stationName(row.id)}</strong><span class="cell-sub">${row.id}</span></td>
        <td>${row.count}</td><td>${formatNumber(row.average, 2)} ${metric.unit}</td>
        <td>${formatNumber(row.minimum, 2)}</td><td>${formatNumber(row.maximum, 2)}</td>
        <td>${row.unknown.toLocaleString()}${state.explore.metric === 'coverage' ? ' variable-days' : ' days'}</td></tr>`,
    )
    .join('');
  document.querySelector('#explore-table-note').textContent =
    `Mean, minimum, and maximum cover ${state.explore.startYear}–${state.explore.endYear}; unknown is summed.`;
}

function daymetValue(row, metricKey) {
  return row?.[DAYMET_METRICS[metricKey].field] ?? null;
}

function daymetUnknown(row, metricKey) {
  return row?.[DAYMET_METRICS[metricKey].unknownField] ?? 0;
}

function daymetFilteredRows() {
  const selected = new Set(state.daymet.points);
  return datasets.daymet.countySummary.filter(
    (row) =>
      selected.has(row.location_id) &&
      row.year >= state.daymet.startYear &&
      row.year <= state.daymet.endYear &&
      row.period === state.daymet.period,
  );
}

function daymetPeriodLabel() {
  return state.daymet.period === 'annual' ? 'Annual' : 'April–October';
}

function renderDaymet() {
  const metric = DAYMET_METRICS[state.daymet.metric];
  activeDaymetRows = daymetFilteredRows();
  const years = Array.from(
    { length: state.daymet.endYear - state.daymet.startYear + 1 },
    (_, index) => state.daymet.startYear + index,
  );

  document.querySelector('#daymet-definition').innerHTML =
    `<strong>${metric.label}</strong><p>${metric.subtitle}</p>` +
    '<small>Source: Daymet V4 R1. Points are geographic samples, not verified farms.</small>';
  document.querySelector('#daymet-result-count').textContent =
    `${activeDaymetRows.length} point-year rows · ${daymetPeriodLabel()} · ${metric.label}`;

  renderDaymetCards();
  renderDaymetLineChart(years, metric);
  renderDaymetMeanChart(years, metric);
  renderDaymetHeatmap(years, metric);
  renderDaymetReferenceChart(metric);
  renderDaymetTable(metric);
}

function renderDaymetCards() {
  const audit = datasets.daymet.audit.county;
  const meanRows = datasets.daymet.countyMeans.filter(
    (row) => row.year >= state.daymet.startYear && row.year <= state.daymet.endYear,
  );
  const metric = DAYMET_METRICS[state.daymet.metric];
  const meanValues = meanRows
    .map((row) => (metric.meanField ? row[metric.meanField] : null))
    .filter(Number.isFinite);
  const peak = meanValues.length
    ? meanRows.reduce((best, row) =>
        row[metric.meanField] > best[metric.meanField] ? row : best,
      )
    : null;
  const unknown = activeDaymetRows.reduce((total, row) => total + daymetUnknown(row, state.daymet.metric), 0);
  const observed = activeDaymetRows.reduce((total, row) => total + (row.tmax_c_observed_days ?? 0), 0);

  document.querySelector('#daymet-metric-cards').innerHTML = [
    {
      label: 'County sampling points',
      value: datasets.daymet.countyLocations.length,
      detail: 'Central, northern, southern, western, and eastern Marathon County points',
    },
    {
      label: 'Daily Daymet rows',
      value: audit.daily_rows.toLocaleString(),
      detail: `${audit.calendar_omissions} calendar omissions retained as unknown`,
    },
    {
      label: `Peak five-point mean · ${metric.label}`,
      value: peak ? `${peak.year}` : 'N/A',
      detail: peak ? `${formatNumber(peak[metric.meanField], 1)} ${metric.unit} in ${daymetPeriodLabel()}` : 'Mean file covers growing-season count metrics only',
    },
    {
      label: 'Unknown labels in selection',
      value: unknown.toLocaleString(),
      detail: `${observed.toLocaleString()} observed variable-days across selected point-years`,
    },
  ]
    .map(
      (card) => `<article class="metric-card"><span>${card.label}</span><strong>${card.value}</strong><small>${card.detail}</small></article>`,
    )
    .join('');
}

function renderDaymetLineChart(years, metric) {
  if (!activeDaymetRows.length) {
    renderEmptyChart('daymet-line-chart', 'Daymet sampling-point trends', 'Select at least one sampling point.');
    return;
  }

  renderChart('daymet-line-chart', {
    ...baseChartOption({
      title: `${metric.label} at five Marathon County sampling points`,
      subtitle: `${daymetPeriodLabel()}, ${state.daymet.startYear}–${state.daymet.endYear} · ${metric.subtitle}`,
      filename: `ginseng-king-daymet-${state.daymet.metric}-line`,
      grid: { top: 100, bottom: 74 },
    }),
    tooltip: {
      trigger: 'axis',
      valueFormatter: (value) => `${formatNumber(value, 1)} ${metric.unit}`,
    },
    legend: {
      type: 'scroll',
      top: 64,
      left: 12,
      right: 55,
      data: state.daymet.points.map((id) => DAYMET_POINT_LABELS[id]),
    },
    dataZoom: [
      { type: 'inside', start: 0, end: 100 },
      { type: 'slider', height: 18, bottom: 12, borderColor: 'transparent', backgroundColor: '#eef3ef' },
    ],
    xAxis: {
      type: 'category',
      data: years,
      boundaryGap: false,
      name: 'year',
      axisLabel: { color: CHART_MUTED },
      axisLine: { lineStyle: { color: CHART_GRID } },
    },
    yAxis: {
      type: 'value',
      name: metric.unit,
      ...VERTICAL_AXIS_NAME,
      min: 0,
      minInterval: 1,
      axisLabel: { color: CHART_MUTED },
      splitLine: { lineStyle: { color: CHART_GRID } },
    },
    series: state.daymet.points.map((id, index) => ({
      name: DAYMET_POINT_LABELS[id],
      type: 'line',
      data: years.map((year) => {
        const row = activeDaymetRows.find((entry) => entry.location_id === id && entry.year === year);
        const value = daymetValue(row, state.daymet.metric);
        return Number.isFinite(value) ? value : null;
      }),
      connectNulls: false,
      showSymbol: years.length <= 24,
      symbolSize: 6,
      lineStyle: { width: 2.6, color: STATION_COLORS[index] },
      itemStyle: { color: STATION_COLORS[index] },
      emphasis: { focus: 'series', lineStyle: { width: 4 } },
    })),
  });
}

function renderDaymetMeanChart(years, metric) {
  const values = years.map((year) => {
    if (state.daymet.period === 'growing_season' && metric.meanField) {
      const row = datasets.daymet.countyMeans.find((entry) => entry.year === year);
      return row?.[metric.meanField] ?? null;
    }
    const rows = activeDaymetRows.filter((row) => row.year === year);
    return mean(rows.map((row) => daymetValue(row, state.daymet.metric)));
  });
  const indexed = years.map((year, index) => ({ year, value: values[index] })).filter((entry) => Number.isFinite(entry.value));
  const top = [...indexed].sort((a, b) => b.value - a.value).slice(0, 5);

  renderChart('daymet-mean-chart', {
    ...baseChartOption({
      title: `Five-point mean ${metric.label.toLowerCase()}`,
      subtitle: `${daymetPeriodLabel()} · simple mean, not area-weighted`,
      filename: `ginseng-king-daymet-${state.daymet.metric}-mean`,
      grid: { top: 92, bottom: 48 },
    }),
    tooltip: {
      trigger: 'axis',
      valueFormatter: (value) => `${formatNumber(value, 1)} ${metric.unit}`,
    },
    xAxis: {
      type: 'category',
      data: top.map((entry) => entry.year),
      axisLabel: { color: CHART_MUTED },
      axisLine: { lineStyle: { color: CHART_GRID } },
    },
    yAxis: {
      type: 'value',
      name: metric.unit,
      ...VERTICAL_AXIS_NAME,
      min: 0,
      axisLabel: { color: CHART_MUTED },
      splitLine: { lineStyle: { color: CHART_GRID } },
    },
    series: [
      {
        type: 'bar',
        data: top.map((entry) => ({
          value: Number(entry.value.toFixed(1)),
          itemStyle: { color: metric.color, borderRadius: [4, 4, 0, 0] },
        })),
        label: { show: true, position: 'top', formatter: ({ value }) => formatNumber(value, 1) },
        barMaxWidth: 42,
      },
    ],
  });

  document.querySelector('#daymet-mean-finding').innerHTML = top.length
    ? `<strong>Highest selected-year mean:</strong> ${top[0].year} with ${formatNumber(top[0].value, 1)} ${metric.unit}. ` +
      'This is a simple five-point average, not a county-wide area-weighted estimate.'
    : '<strong>No complete mean available.</strong> Adjust the metric or selected points.';
}

function renderDaymetHeatmap(years, metric) {
  const data = [];
  const values = [];
  state.daymet.points.forEach((id, pointIndex) => {
    years.forEach((year, yearIndex) => {
      const row = activeDaymetRows.find((entry) => entry.location_id === id && entry.year === year);
      if (!row) return;
      const value = daymetValue(row, state.daymet.metric);
      data.push([yearIndex, pointIndex, value, daymetUnknown(row, state.daymet.metric)]);
      values.push(value);
    });
  });

  renderChart('daymet-heatmap-chart', {
    ...baseChartOption({
      title: `${metric.label}: point × year`,
      subtitle: 'Cell color shows the selected Daymet metric',
      filename: `ginseng-king-daymet-${state.daymet.metric}-heatmap`,
      grid: { left: 82, right: 76, bottom: 58 },
    }),
    tooltip: {
      position: 'top',
      formatter: ({ value }) => {
        const point = state.daymet.points[value[1]];
        return `<strong>${DAYMET_POINT_LABELS[point]} · ${years[value[0]]}</strong><br>${metric.label}: ${formatNumber(value[2], 1)} ${metric.unit}<br>${value[3]} unknown labels`;
      },
    },
    xAxis: {
      type: 'category',
      data: years,
      axisLabel: { color: CHART_MUTED, interval: years.length > 14 ? 1 : 0 },
      splitArea: { show: true },
      axisLine: { lineStyle: { color: CHART_GRID } },
    },
    yAxis: {
      type: 'category',
      data: state.daymet.points.map((id) => DAYMET_POINT_LABELS[id]),
      axisLabel: { color: CHART_MUTED },
      splitArea: { show: true },
      axisLine: { show: false },
      axisTick: { show: false },
    },
    visualMap: {
      min: 0,
      max: Math.max(1, Math.ceil(Math.max(...values))),
      dimension: 2,
      calculable: true,
      orient: 'vertical',
      right: 4,
      top: 92,
      inRange: { color: ['#f6e7be', '#79b7a5', '#135f63'] },
      textStyle: { color: CHART_MUTED },
    },
    series: [
      {
        type: 'heatmap',
        data,
        itemStyle: { borderColor: '#fff', borderWidth: 2 },
        emphasis: { itemStyle: { shadowBlur: 8, shadowColor: 'rgba(23,63,53,.28)' } },
      },
    ],
  });

  const max = data.reduce((best, item) => (item[2] > best[2] ? item : best), data[0] ?? [0, 0, 0, 0]);
  document.querySelector('#daymet-heatmap-finding').innerHTML = data.length
    ? `<strong>Highest selected cell:</strong> ${DAYMET_POINT_LABELS[state.daymet.points[max[1]]]} in ${years[max[0]]} (${formatNumber(max[2], 1)} ${metric.unit}).`
    : '<strong>No cells to show.</strong> Select at least one sampling point.';
}

function renderDaymetReferenceChart(metric) {
  const noaaField = {
    freezing: 'is_freezing_day_true_days',
    hot: 'is_hot_day_true_days',
    wet: 'is_wet_day_true_days',
    heavy: 'is_heavy_precip_day_true_days',
    prolonged: 'is_prolonged_wet_day_true_days',
  }[state.daymet.metric];

  if (!noaaField) {
    renderEmptyChart(
      'daymet-reference-chart',
      'NOAA station vs Daymet reference coordinates',
      'NOAA seasonal summaries do not include longest observed wet-run length.',
    );
    return;
  }

  const noaaPeriod = state.daymet.period === 'annual' ? 'Annual' : 'Apr-Oct';
  const daymetRows = datasets.daymet.referenceSummary.filter(
    (row) =>
      row.year >= state.daymet.startYear &&
      row.year <= state.daymet.endYear &&
      row.period === state.daymet.period,
  );
  const categories = datasets.stations.map((station) => station.name);
  const noaaValues = datasets.stations.map((station) => {
    const rows = datasets.summary.filter(
      (row) =>
        row.station_id === station.id &&
        row.year >= state.daymet.startYear &&
        row.year <= state.daymet.endYear &&
        row.period === noaaPeriod,
    );
    return mean(rows.map((row) => row[noaaField]));
  });
  const daymetValues = datasets.stations.map((station) => {
    const rows = daymetRows.filter((row) => row.reference_noaa_station_id === station.id);
    return mean(rows.map((row) => daymetValue(row, state.daymet.metric)));
  });

  renderChart('daymet-reference-chart', {
    ...baseChartOption({
      title: `NOAA baseline vs Daymet at station coordinates`,
      subtitle: `${metric.label} mean, ${daymetPeriodLabel()} ${state.daymet.startYear}–${state.daymet.endYear}`,
      filename: `ginseng-king-daymet-noaa-reference-${state.daymet.metric}`,
      grid: { left: 140, top: 96, bottom: 44 },
    }),
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      valueFormatter: (value) => `${formatNumber(value, 1)} ${metric.unit}`,
    },
    legend: { top: 64, left: 12, data: ['NOAA station observation', 'Daymet reference coordinate'] },
    xAxis: {
      type: 'value',
      name: metric.unit,
      axisLabel: { color: CHART_MUTED },
      splitLine: { lineStyle: { color: CHART_GRID } },
    },
    yAxis: {
      type: 'category',
      data: categories,
      axisLabel: { color: CHART_MUTED, width: 125, overflow: 'truncate' },
      axisLine: { show: false },
      axisTick: { show: false },
    },
    series: [
      {
        name: 'NOAA station observation',
        type: 'bar',
        data: noaaValues.map((value) => Number(value.toFixed(1))),
        itemStyle: { color: '#3977a8' },
        barMaxWidth: 18,
      },
      {
        name: 'Daymet reference coordinate',
        type: 'bar',
        data: daymetValues.map((value) => Number(value.toFixed(1))),
        itemStyle: { color: '#d47b45' },
        barMaxWidth: 18,
      },
    ],
  });
}

function renderDaymetTable(metric) {
  const rows = state.daymet.points.map((id) => {
    const pointRows = activeDaymetRows.filter((row) => row.location_id === id);
    const values = pointRows.map((row) => daymetValue(row, state.daymet.metric)).filter(Number.isFinite);
    return {
      id,
      count: pointRows.length,
      average: mean(values),
      minimum: values.length ? Math.min(...values) : null,
      maximum: values.length ? Math.max(...values) : null,
      unknown: pointRows.reduce((total, row) => total + daymetUnknown(row, state.daymet.metric), 0),
    };
  });

  document.querySelector('#daymet-summary-body').innerHTML = rows.length
    ? rows
        .map(
          (row) => `<tr><td><strong>${DAYMET_POINT_LABELS[row.id]}</strong><span class="cell-sub">${row.id}</span></td>
            <td>${row.count}</td><td>${formatNumber(row.average, 2)} ${metric.unit}</td>
            <td>${formatNumber(row.minimum, 2)}</td><td>${formatNumber(row.maximum, 2)}</td>
            <td>${row.unknown.toLocaleString()} labels</td></tr>`,
        )
        .join('')
    : '<tr><td colspan="6" class="empty-cell">No Daymet points selected.</td></tr>';
  document.querySelector('#daymet-table-note').textContent =
    `Mean, minimum, and maximum cover ${state.daymet.startYear}–${state.daymet.endYear}; unknown is summed.`;
}

function getThresholdInputs() {
  return {
    hotC: Number(document.querySelector('#threshold-hot').value),
    wetMm: Number(document.querySelector('#threshold-wet').value),
    heavyMm: Number(document.querySelector('#threshold-heavy').value),
    prolongedDays: Number(document.querySelector('#threshold-duration').value),
    startMonth: Number(document.querySelector('#threshold-start-month').value),
    endMonth: Number(document.querySelector('#threshold-end-month').value),
  };
}

function seasonLabel(thresholds) {
  if (thresholds.startMonth === 4 && thresholds.endMonth === 10) return 'April–October';
  return `${MONTHS[thresholds.startMonth - 1]}–${MONTHS[thresholds.endMonth - 1]}`;
}

function renderDaily() {
  const error = document.querySelector('#threshold-error');
  const candidate = getThresholdInputs();
  if (!Number.isInteger(candidate.prolongedDays) || candidate.prolongedDays < 2) {
    error.textContent = 'Prolonged wet duration must be a whole number of at least two days.';
    return;
  }
  if (candidate.wetMm <= 0 || candidate.heavyMm < candidate.wetMm) {
    error.textContent = 'Wet threshold must be above zero; heavy precipitation must be at least the wet threshold.';
    return;
  }
  if (candidate.startMonth > candidate.endMonth) {
    error.textContent = 'For this within-year view, the season start must not come after the season end.';
    return;
  }
  if (![candidate.hotC, candidate.wetMm, candidate.heavyMm].every(Number.isFinite)) {
    error.textContent = 'Enter finite numbers for all thresholds.';
    return;
  }
  error.textContent = '';
  state.daily.thresholds = candidate;

  const stationRows = datasets.dailyByStation.get(state.daily.station) ?? [];
  const recomputed = recomputeSensitivity(stationRows, candidate);
  const yearRows = recomputed.filter((row) => Number(row.date.slice(0, 4)) === state.daily.year);
  activeDailyRows = yearRows.filter((row) => row.inSensitivitySeason);
  const summary = summarizeSensitivity(activeDailyRows);
  const baseline = summarizeBaseline(activeDailyRows);
  const springFreeze = lastObservedSpringFreeze(yearRows);
  const season = seasonLabel(candidate);

  const longest = summary.longestWet;
  const longestValue = longest.days
    ? `${longest.exact ? '' : '≥ '}${longest.days} day${longest.days === 1 ? '' : 's'}`
    : longest.exact
      ? '0 days'
      : 'Unknown';
  const longestDetail = longest.days
    ? `${formatDate(longest.start)} to ${formatDate(longest.end)}${longest.exact ? '' : ' · observed lower bound'}`
    : longest.exact
      ? 'No wet day observed in this season'
      : 'Precipitation gaps prevent a reliable zero';
  const freezeValue = springFreeze.date ? formatDate(springFreeze.date) : springFreeze.exact ? 'None observed' : 'Unknown';
  const freezeDetail = springFreeze.exact
    ? 'Last observed TMIN < 0°C, January–June'
    : `${springFreeze.unknownAfter} later spring TMIN gap${springFreeze.unknownAfter === 1 ? '' : 's'}; date may not be final`;

  const summaryCards = [
    {
      label: `Hot days · ≥ ${formatNumber(candidate.hotC)}°C`,
      value: summary.events.hot.true,
      detail: `${summary.events.hot.unknown} unknown TMAX day${summary.events.hot.unknown === 1 ? '' : 's'}`,
    },
    {
      label: `Wet days · ≥ ${formatNumber(candidate.wetMm)} mm`,
      value: summary.events.wet.true,
      detail: `${summary.events.wet.unknown} unknown PRCP day${summary.events.wet.unknown === 1 ? '' : 's'}`,
    },
    {
      label: `Heavy precipitation · ≥ ${formatNumber(candidate.heavyMm)} mm`,
      value: summary.events.heavy.true,
      detail: `${summary.events.heavy.unknown} unknown PRCP day${summary.events.heavy.unknown === 1 ? '' : 's'}`,
    },
    { label: 'Longest observed wet run', value: longestValue, detail: longestDetail },
    { label: 'Last observed spring freeze', value: freezeValue, detail: freezeDetail },
  ];

  document.querySelector('#daily-summary-cards').innerHTML = summaryCards
    .map(
      (card) => `<article class="metric-card"><span>${card.label}</span><strong>${card.value}</strong><small>${card.detail}</small></article>`,
    )
    .join('');

  const warning = document.querySelector('#daily-gap-warning');
  const totalMissing = summary.tmaxMissing + summary.tminMissing + summary.prcpMissing;
  if (totalMissing) {
    warning.hidden = false;
    warning.innerHTML =
      `<strong>Data-gap warning for ${season} ${state.daily.year}:</strong> ` +
      `${summary.tmaxMissing} TMAX, ${summary.tminMissing} TMIN, and ${summary.prcpMissing} PRCP ` +
      `values are unknown or excluded. They remain gaps; no interpolation or dry-day substitution is used.` +
      (!longest.exact
        ? ' The longest wet run shown above is an observed lower bound, not a reliably known maximum.'
        : '');
  } else {
    warning.hidden = true;
    warning.textContent = '';
  }

  renderDailyTemperatureChart(yearRows, candidate);
  renderDailyPrecipitationChart(yearRows, candidate);

  document.querySelector('#comparison-note').textContent =
    `${stationName(state.daily.station)} · ${season} ${state.daily.year} · counts only, with unknown shown separately.`;
  document.querySelector('#baseline-comparison-body').innerHTML = EVENT_DEFINITIONS.map(
    (event) => `<tr><td><span class="event-key" style="--event:${event.color}"></span>${event.label}</td>
      <td>${baseline[event.key].true}</td><td>${baseline[event.key].unknown}</td>
      <td>${summary.events[event.key].true}</td><td>${summary.events[event.key].unknown}</td></tr>`,
  ).join('');

  const eventRows = activeDailyRows.filter(
    (row) =>
      EVENT_DEFINITIONS.some((event) => row.sensitivity[event.key] === true) ||
      row.tmax_c === null ||
      row.tmin_c === null ||
      row.prcp_mm === null,
  );

  document.querySelector('#event-log-note').textContent =
    `${eventRows.length} ${eventRows.length === 1 ? 'date' : 'dates'} with an observed event or missing variable in ${season}.`;
  document.querySelector('#daily-event-body').innerHTML = eventRows.length
    ? eventRows
        .map((row) => {
          const labels = EVENT_DEFINITIONS.filter((event) => row.sensitivity[event.key] === true)
            .map(
              (event) =>
                `<span class="event-badge" style="--event:${event.color}">${event.label}</span>`,
            );
          if (row.tmax_c === null) labels.push('<span class="event-badge gap">TMAX unknown</span>');
          if (row.tmin_c === null) labels.push('<span class="event-badge gap">TMIN unknown</span>');
          if (row.prcp_mm === null) labels.push('<span class="event-badge gap">PRCP unknown</span>');
          return `<tr><td><strong>${formatDate(row.date)}</strong><span class="cell-sub">${row.date}</span></td>
            <td>${row.tmax_c === null ? 'Unknown' : `${formatNumber(row.tmax_c)}°C`}</td>
            <td>${row.tmin_c === null ? 'Unknown' : `${formatNumber(row.tmin_c)}°C`}</td>
            <td>${row.prcp_mm === null ? 'Unknown' : `${formatNumber(row.prcp_mm)} mm`}</td>
            <td><div class="event-list">${labels.join('')}</div></td></tr>`;
        })
        .join('')
    : '<tr><td colspan="5" class="empty-cell">No events or data gaps under the current controls.</td></tr>';
}

function seasonMarkArea(year, thresholds) {
  const lastDay = new Date(Date.UTC(year, thresholds.endMonth, 0)).getUTCDate();
  const start = `${year}-${String(thresholds.startMonth).padStart(2, '0')}-01`;
  const end = `${year}-${String(thresholds.endMonth).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  return {
    silent: true,
    itemStyle: { color: 'rgba(209, 226, 209, .24)' },
    label: { show: true, color: '#61756e', fontSize: 11, formatter: 'Selected season' },
    data: [[{ xAxis: start }, { xAxis: end }]],
  };
}

function renderDailyTemperatureChart(rows, thresholds) {
  const dates = rows.map((row) => row.date);
  const commonXAxis = {
    type: 'category',
    data: dates,
    boundaryGap: false,
    axisLabel: {
      color: CHART_MUTED,
      formatter: (value) => value.slice(5),
      hideOverlap: true,
    },
    axisLine: { lineStyle: { color: CHART_GRID } },
  };

  renderChart('daily-temperature-chart', {
    ...baseChartOption({
      title: `Daily temperature · ${stationName(state.daily.station)} · ${state.daily.year}`,
      subtitle: `Observed TMAX and TMIN in °C · gaps are not connected · hot threshold ${formatNumber(thresholds.hotC)}°C`,
      filename: `ginseng-king-${state.daily.station}-${state.daily.year}-temperature`,
      grid: { top: 100, bottom: 82 },
    }),
    tooltip: {
      trigger: 'axis',
      formatter: (items) => {
        const row = rows[items[0]?.dataIndex];
        if (!row) return '';
        const eventLabels = EVENT_DEFINITIONS.filter(
          (event) => row.sensitivity[event.key] === true && ['hot', 'freeze'].includes(event.key),
        )
          .map((event) => event.label)
          .join(', ');
        return `<strong>${formatDate(row.date)}</strong><br>TMAX: ${row.tmax_c === null ? `Unknown (${row.tmax_status})` : `${formatNumber(row.tmax_c)}°C`}<br>` +
          `TMIN: ${row.tmin_c === null ? `Unknown (${row.tmin_status})` : `${formatNumber(row.tmin_c)}°C`}` +
          (eventLabels ? `<br>Events: ${eventLabels}` : '');
      },
    },
    legend: { top: 64, left: 12, data: ['TMAX', 'TMIN', 'Hot event', 'Freeze event'] },
    dataZoom: [
      { type: 'inside', start: 0, end: 100 },
      { type: 'slider', height: 18, bottom: 14, borderColor: 'transparent', backgroundColor: '#eef3ef' },
    ],
    xAxis: commonXAxis,
    yAxis: {
      type: 'value',
      name: '°C',
      ...VERTICAL_AXIS_NAME,
      axisLabel: { color: CHART_MUTED, formatter: '{value}°' },
      splitLine: { lineStyle: { color: CHART_GRID } },
    },
    series: [
      {
        name: 'TMAX',
        type: 'line',
        data: rows.map((row) => row.tmax_c),
        connectNulls: false,
        showSymbol: false,
        lineStyle: { color: '#d95f59', width: 2 },
        itemStyle: { color: '#d95f59' },
        markLine: {
          silent: true,
          symbol: 'none',
          label: { formatter: `Hot ${formatNumber(thresholds.hotC)}°C`, color: '#9c413f' },
          lineStyle: { color: '#d95f59', type: 'dashed' },
          data: [{ yAxis: thresholds.hotC }],
        },
        markArea: seasonMarkArea(state.daily.year, thresholds),
      },
      {
        name: 'TMIN',
        type: 'line',
        data: rows.map((row) => row.tmin_c),
        connectNulls: false,
        showSymbol: false,
        lineStyle: { color: '#3977a8', width: 2 },
        itemStyle: { color: '#3977a8' },
        markLine: {
          silent: true,
          symbol: 'none',
          label: { formatter: 'Freeze 0°C', color: '#2d618b' },
          lineStyle: { color: '#3977a8', type: 'dashed' },
          data: [{ yAxis: 0 }],
        },
      },
      {
        name: 'Hot event',
        type: 'scatter',
        data: rows.map((row) => (row.sensitivity.hot === true ? row.tmax_c : null)),
        symbolSize: 7,
        itemStyle: { color: '#a9363c' },
        z: 5,
      },
      {
        name: 'Freeze event',
        type: 'scatter',
        data: rows.map((row) => (row.sensitivity.freeze === true ? row.tmin_c : null)),
        symbolSize: 7,
        itemStyle: { color: '#225f91' },
        z: 5,
      },
    ],
  });
}

function renderDailyPrecipitationChart(rows, thresholds) {
  renderChart('daily-precipitation-chart', {
    ...baseChartOption({
      title: `Daily precipitation · ${stationName(state.daily.station)} · ${state.daily.year}`,
      subtitle: `Observed PRCP in mm · wet ≥ ${formatNumber(thresholds.wetMm)} · heavy ≥ ${formatNumber(thresholds.heavyMm)} · × marks unknown`,
      filename: `ginseng-king-${state.daily.station}-${state.daily.year}-precipitation`,
      grid: { top: 100, bottom: 82 },
    }),
    tooltip: {
      trigger: 'axis',
      formatter: (items) => {
        const row = rows[items[0]?.dataIndex];
        if (!row) return '';
        const labels = EVENT_DEFINITIONS.filter(
          (event) => row.sensitivity[event.key] === true && ['wet', 'heavy', 'prolonged'].includes(event.key),
        )
          .map((event) => event.label)
          .join(', ');
        return `<strong>${formatDate(row.date)}</strong><br>PRCP: ${
          row.prcp_mm === null ? `Unknown (${row.prcp_status})` : `${formatNumber(row.prcp_mm)} mm`
        }${labels ? `<br>Events: ${labels}` : ''}`;
      },
    },
    legend: { top: 64, left: 12, data: ['Observed PRCP', 'Missing PRCP'] },
    dataZoom: [
      { type: 'inside', start: 0, end: 100 },
      { type: 'slider', height: 18, bottom: 14, borderColor: 'transparent', backgroundColor: '#eef3ef' },
    ],
    xAxis: {
      type: 'category',
      data: rows.map((row) => row.date),
      axisLabel: { color: CHART_MUTED, formatter: (value) => value.slice(5), hideOverlap: true },
      axisLine: { lineStyle: { color: CHART_GRID } },
    },
    yAxis: {
      type: 'value',
      name: 'mm',
      ...VERTICAL_AXIS_NAME,
      min: 0,
      axisLabel: { color: CHART_MUTED },
      splitLine: { lineStyle: { color: CHART_GRID } },
    },
    series: [
      {
        name: 'Observed PRCP',
        type: 'bar',
        data: rows.map((row) => {
          if (row.prcp_mm === null) return null;
          let color = '#b7c8bf';
          if (row.sensitivity.wet === true) color = '#2b9890';
          if (row.sensitivity.heavy === true) color = '#625fa6';
          return { value: row.prcp_mm, itemStyle: { color } };
        }),
        barMaxWidth: 8,
        markLine: {
          silent: true,
          symbol: 'none',
          data: [
            {
              yAxis: thresholds.wetMm,
              label: { formatter: 'Wet', color: '#16756f' },
              lineStyle: { color: '#2b9890', type: 'dashed' },
            },
            {
              yAxis: thresholds.heavyMm,
              label: { formatter: 'Heavy', color: '#56528f' },
              lineStyle: { color: '#625fa6', type: 'dashed' },
            },
          ],
        },
        markArea: seasonMarkArea(state.daily.year, thresholds),
      },
      {
        name: 'Missing PRCP',
        type: 'scatter',
        data: rows.map((row) => (row.prcp_mm === null ? 0 : null)),
        symbol: 'path://M-6,-6 L6,6 M6,-6 L-6,6',
        symbolSize: 11,
        itemStyle: { color: '#a94b45' },
        z: 6,
      },
    ],
  });
}

function qualityRows() {
  return datasets.summary.filter((row) => row.period === state.quality.period);
}

function renderQuality() {
  const rows = qualityRows();
  const variable = state.quality.variable;
  const label = variable.toUpperCase();
  const coverageField = `${variable}_coverage_pct`;
  const usableField = `${variable}_usable_days`;
  const years = Array.from({ length: 22 }, (_, index) => 2004 + index);
  const values = rows.map((row) => row[coverageField]);
  const heatmap = [];

  datasets.stations.forEach((station, stationIndex) => {
    years.forEach((year, yearIndex) => {
      const row = rows.find((entry) => entry.station_id === station.id && entry.year === year);
      heatmap.push([
        yearIndex,
        stationIndex,
        row[coverageField],
        row[usableField],
        row.expected_days - row[usableField],
      ]);
    });
  });

  renderChart('quality-heatmap-chart', {
    ...baseChartOption({
      title: `${label} usable-data coverage`,
      subtitle: `${state.quality.period === 'Annual' ? 'Annual' : 'April–October'} station-year coverage after final cleaning`,
      filename: `ginseng-king-${variable}-coverage`,
      grid: { left: 142, right: 84, bottom: 76 },
    }),
    tooltip: {
      formatter: ({ value }) => {
        const id = datasets.stations[value[1]].id;
        return `<strong>${stationName(id)} · ${years[value[0]]}</strong><br>${label}: ${formatNumber(value[2], 3)}%<br>` +
          `${value[3]} usable · ${value[4]} unknown`;
      },
    },
    dataZoom: [{ type: 'slider', xAxisIndex: 0, height: 18, bottom: 12 }],
    xAxis: {
      type: 'category',
      data: years,
      axisLabel: { color: CHART_MUTED },
      splitArea: { show: true },
      axisLine: { lineStyle: { color: CHART_GRID } },
    },
    yAxis: {
      type: 'category',
      data: datasets.stations.map((station) => station.name),
      axisLabel: { color: CHART_MUTED, width: 125, overflow: 'truncate' },
      splitArea: { show: true },
      axisLine: { show: false },
      axisTick: { show: false },
    },
    visualMap: {
      min: Math.max(90, Math.floor(Math.min(...values))),
      max: 100,
      dimension: 2,
      calculable: true,
      orient: 'vertical',
      right: 4,
      top: 100,
      inRange: { color: ['#d98963', '#f4e7bd', '#76b3a1', '#135f63'] },
      textStyle: { color: CHART_MUTED },
    },
    series: [
      {
        type: 'heatmap',
        data: heatmap,
        itemStyle: { borderColor: '#fff', borderWidth: 2 },
        emphasis: { itemStyle: { shadowBlur: 8, shadowColor: 'rgba(23,63,53,.28)' } },
      },
    ],
  });

  document.querySelector('#quality-table-note').textContent =
    `${rows.length} rows · sorted by station then year · unknown = expected minus usable ${label} days.`;
  document.querySelector('#quality-table-body').innerHTML = rows
    .map(
      (row) => `<tr><td><strong>${stationName(row.station_id)}</strong><span class="cell-sub">${row.station_id}</span></td>
        <td>${row.year}</td><td>${row.expected_days}</td><td>${row[usableField]}</td>
        <td>${row.expected_days - row[usableField]}</td>
        <td><span class="coverage-value ${row[coverageField] < 95 ? 'coverage-low' : ''}">${formatNumber(row[coverageField], 3)}%</span></td></tr>`,
    )
    .join('');
}

function exportExploreCsv() {
  if (!activeExploreRows.length) return;
  const metric = METRICS[state.explore.metric];
  const csv = rowsToCsv(activeExploreRows, [
    { label: 'station_id', value: (row) => row.station_id },
    { label: 'station_name', value: (row) => stationName(row.station_id) },
    { label: 'year', value: (row) => row.year },
    { label: 'period', value: (row) => row.period },
    { label: 'metric', value: () => state.explore.metric },
    { label: 'metric_label', value: () => metric.label },
    { label: `value_${metric.unit === '%' ? 'pct' : metric.unit}`, value: (row) => metricValue(row, state.explore.metric) },
    {
      label: state.explore.metric === 'coverage' ? 'unknown_variable_days' : 'unknown_days',
      value: (row) => metricUnknown(row, state.explore.metric),
    },
    { label: 'expected_days', value: (row) => row.expected_days },
  ]);
  downloadText(
    `ginseng-king-${state.explore.metric}-${state.explore.period}-${state.explore.startYear}-${state.explore.endYear}.csv`,
    csv,
  );
}

function exportDaymetCsv() {
  if (!activeDaymetRows.length) return;
  const metric = DAYMET_METRICS[state.daymet.metric];
  const csv = rowsToCsv(activeDaymetRows, [
    { label: 'source', value: () => 'Daymet V4 R1' },
    { label: 'location_id', value: (row) => row.location_id },
    { label: 'point_label', value: (row) => DAYMET_POINT_LABELS[row.location_id] },
    { label: 'year', value: (row) => row.year },
    { label: 'period', value: (row) => row.period },
    { label: 'metric', value: () => state.daymet.metric },
    { label: 'metric_label', value: () => metric.label },
    { label: `value_${metric.unit}`, value: (row) => daymetValue(row, state.daymet.metric) },
    { label: 'unknown_labels', value: (row) => daymetUnknown(row, state.daymet.metric) },
    { label: 'calendar_days', value: (row) => row.calendar_days },
  ]);
  downloadText(
    `ginseng-king-daymet-${state.daymet.metric}-${state.daymet.period}-${state.daymet.startYear}-${state.daymet.endYear}.csv`,
    csv,
  );
}

function comparisonStationOrder() {
  return datasets.comparison.wetDayAgreement.map((row) => ({
    id: row.station_id,
    name: stationName(row.station_id),
  }));
}

function renderResults() {
  const { temperatureAgreement, wetDayAgreement, seasonalWetDays } = datasets.comparison;
  const stationOrder = comparisonStationOrder();
  const years = Array.from(
    { length: state.results.endYear - state.results.startYear + 1 },
    (_, index) => state.results.startYear + index,
  );
  const selectedStations =
    state.results.station === 'all'
      ? stationOrder
      : stationOrder.filter((station) => station.id === state.results.station);

  activeComparisonRows = seasonalWetDays.filter(
    (row) =>
      row.year >= state.results.startYear &&
      row.year <= state.results.endYear &&
      (state.results.station === 'all' || row.station_id === state.results.station),
  );

  renderResultsCards(temperatureAgreement, wetDayAgreement, seasonalWetDays);
  renderResultsTempMaeChart(stationOrder, temperatureAgreement);
  renderResultsTempBiasChart(stationOrder, temperatureAgreement);
  renderResultsShiftCallout(temperatureAgreement);
  renderResultsWetSummaryChart(stationOrder, seasonalWetDays);
  renderResultsWetHeatmapChart(selectedStations, years);
  renderResultsWetTrendChart(selectedStations, years);
  renderResultsTables(stationOrder, temperatureAgreement, wetDayAgreement);
}

function renderResultsCards(temperatureAgreement, wetDayAgreement, seasonalWetDays) {
  const totalKeys = seasonalWetDays.reduce((total, row) => total + row.expected_days, 0);
  const tmaxRows = temperatureAgreement.filter((row) => row.variable === 'tmax_c');
  const tminRows = temperatureAgreement.filter((row) => row.variable === 'tmin_c');
  const tmaxMaes = tmaxRows.map((row) => row.mae_c);
  const tminMaes = tminRows.map((row) => row.mae_c);
  const tminBiases = tminRows.map((row) => row.mean_bias_daymet_minus_noaa_c);
  const wetDiffs = wetDayAgreement.map((row) => row.mean_wet_day_difference_daymet_minus_noaa);

  const cards = [
    {
      label: 'Paired station-dates',
      value: totalKeys.toLocaleString(),
      detail: '5 stations × 22 Apr–Oct growing seasons (2004–2025)',
    },
    {
      label: 'Same-date Tmax MAE',
      value: `${Math.min(...tmaxMaes).toFixed(2)}–${Math.max(...tmaxMaes).toFixed(2)}°C`,
      detail: '0.41–0.51°C at airports · 3.02–3.14°C at 3 non-airport stations',
    },
    {
      label: 'Same-date Tmin MAE',
      value: `${Math.min(...tminMaes).toFixed(2)}–${Math.max(...tminMaes).toFixed(2)}°C`,
      detail: `Mean bias ${formatSigned(Math.min(...tminBiases))} to ${formatSigned(Math.max(...tminBiases))}°C`,
    },
    {
      label: 'Extra Daymet wet days',
      value: `+${Math.min(...wetDiffs).toFixed(2)}–${Math.max(...wetDiffs).toFixed(2)}`,
      detail: 'Mean seasonal Daymet − NOAA difference (days, PRCP ≥ 1 mm)',
    },
  ];

  document.querySelector('#results-metric-cards').innerHTML = cards
    .map(
      (card) => `<article class="metric-card"><span>${card.label}</span><strong>${card.value}</strong><small>${card.detail}</small></article>`,
    )
    .join('');
}

function renderResultsTempMaeChart(stationOrder, temperatureAgreement) {
  const lookup = new Map(temperatureAgreement.map((row) => [`${row.station_id}:${row.variable}`, row]));

  renderChart('results-temp-mae-chart', {
    ...baseChartOption({
      title: 'Daily temperature MAE by station',
      subtitle: 'Same-date mean absolute error |Daymet − NOAA| (°C), Apr–Oct 2004–2025',
      filename: 'ginseng-king-results-temp-mae',
      grid: { left: 148, right: 44, top: 96, bottom: 52 },
    }),
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      formatter: (items) => {
        const index = items[0]?.dataIndex;
        const station = stationOrder[index];
        if (!station) return '';
        const tmax = lookup.get(`${station.id}:tmax_c`);
        const tmin = lookup.get(`${station.id}:tmin_c`);
        return (
          `<strong>${escapeHtml(station.name)}</strong><br>` +
          `Tmax MAE: ${tmax.mae_c.toFixed(2)}°C (bias ${formatSigned(tmax.mean_bias_daymet_minus_noaa_c)}°C · ${tmax.paired_days.toLocaleString()} days)<br>` +
          `Tmin MAE: ${tmin.mae_c.toFixed(2)}°C (bias ${formatSigned(tmin.mean_bias_daymet_minus_noaa_c)}°C · ${tmin.paired_days.toLocaleString()} days)`
        );
      },
    },
    legend: { top: 64, left: 12, data: ['Tmax MAE', 'Tmin MAE'] },
    xAxis: {
      type: 'value',
      name: 'MAE (°C)',
      nameLocation: 'middle',
      nameGap: 28,
      nameTextStyle: { color: CHART_MUTED, fontSize: 11 },
      min: 0,
      max: 4,
      interval: 1,
      axisLabel: { color: CHART_MUTED, formatter: '{value}°' },
      splitLine: { lineStyle: { color: CHART_GRID } },
    },
    yAxis: {
      type: 'category',
      inverse: true,
      data: stationOrder.map((station) => station.name),
      axisLabel: { color: CHART_MUTED, width: 132, overflow: 'truncate' },
      axisLine: { show: false },
      axisTick: { show: false },
    },
    series: [
      {
        name: 'Tmax MAE',
        type: 'bar',
        data: stationOrder.map((station) => Number(lookup.get(`${station.id}:tmax_c`).mae_c.toFixed(2))),
        itemStyle: { color: '#d95f59', borderRadius: [0, 4, 4, 0] },
        barMaxWidth: 16,
        label: { show: true, position: 'right', formatter: ({ value }) => `${value.toFixed(2)}°`, fontSize: 10, color: CHART_MUTED },
      },
      {
        name: 'Tmin MAE',
        type: 'bar',
        data: stationOrder.map((station) => Number(lookup.get(`${station.id}:tmin_c`).mae_c.toFixed(2))),
        itemStyle: { color: '#3977a8', borderRadius: [0, 4, 4, 0] },
        barMaxWidth: 16,
        label: { show: true, position: 'right', formatter: ({ value }) => `${value.toFixed(2)}°`, fontSize: 10, color: CHART_MUTED },
      },
    ],
  });

  document.querySelector('#results-temp-mae-finding').innerHTML =
    '<strong>Sharp split in same-date Tmax MAE:</strong> the two airport stations stay within 0.41–0.51°C, ' +
    'while Marshfield Exp Farm, Merrill, and Stevens Point exceed 3.0°C—even though Tmin MAE stays 0.82–1.14°C everywhere.';
}

function renderResultsTempBiasChart(stationOrder, temperatureAgreement) {
  const lookup = new Map(temperatureAgreement.map((row) => [`${row.station_id}:${row.variable}`, row]));

  renderChart('results-temp-bias-chart', {
    ...baseChartOption({
      title: 'Daily temperature mean bias (Daymet − NOAA)',
      subtitle: 'Positive = Daymet warmer on average · negative = Daymet cooler (°C)',
      filename: 'ginseng-king-results-temp-bias',
      grid: { left: 148, right: 44, top: 96, bottom: 52 },
    }),
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      formatter: (items) => {
        const index = items[0]?.dataIndex;
        const station = stationOrder[index];
        if (!station) return '';
        const tmax = lookup.get(`${station.id}:tmax_c`);
        const tmin = lookup.get(`${station.id}:tmin_c`);
        return (
          `<strong>${escapeHtml(station.name)}</strong><br>` +
          `Tmax bias: ${formatSigned(tmax.mean_bias_daymet_minus_noaa_c, 3)}°C<br>` +
          `Tmin bias: ${formatSigned(tmin.mean_bias_daymet_minus_noaa_c, 3)}°C`
        );
      },
    },
    legend: { top: 64, left: 12, data: ['Tmax bias', 'Tmin bias'] },
    xAxis: {
      type: 'value',
      name: 'Mean bias (°C)',
      nameLocation: 'middle',
      nameGap: 28,
      nameTextStyle: { color: CHART_MUTED, fontSize: 11 },
      min: -0.9,
      max: 0.9,
      interval: 0.3,
      axisLabel: { color: CHART_MUTED, formatter: (val) => `${val > 0 ? '+' : ''}${Number(val.toFixed(1))}°` },
      splitLine: { lineStyle: { color: CHART_GRID } },
    },
    yAxis: {
      type: 'category',
      inverse: true,
      data: stationOrder.map((station) => station.name),
      axisLabel: { color: CHART_MUTED, width: 132, overflow: 'truncate' },
      axisLine: { show: false },
      axisTick: { show: false },
    },
    series: [
      {
        name: 'Tmax bias',
        type: 'bar',
        itemStyle: { color: '#d47b45' },
        data: stationOrder.map((station) => {
          const val = Number(lookup.get(`${station.id}:tmax_c`).mean_bias_daymet_minus_noaa_c.toFixed(2));
          return {
            value: val,
            itemStyle: { color: '#d47b45', borderRadius: val >= 0 ? [0, 4, 4, 0] : [4, 0, 0, 4] },
            label: { show: true, position: val >= 0 ? 'right' : 'left', formatter: () => `${formatSigned(val)}°`, fontSize: 10, color: CHART_MUTED },
          };
        }),
        barMaxWidth: 16,
        markLine: {
          silent: true,
          symbol: 'none',
          lineStyle: { color: '#506a62', width: 1.5 },
          data: [{ xAxis: 0 }],
          label: { show: false },
        },
      },
      {
        name: 'Tmin bias',
        type: 'bar',
        itemStyle: { color: '#4f74a6' },
        data: stationOrder.map((station) => {
          const val = Number(lookup.get(`${station.id}:tmin_c`).mean_bias_daymet_minus_noaa_c.toFixed(2));
          return {
            value: val,
            itemStyle: { color: '#4f74a6', borderRadius: val >= 0 ? [0, 4, 4, 0] : [4, 0, 0, 4] },
            label: { show: true, position: val >= 0 ? 'right' : 'left', formatter: () => `${formatSigned(val)}°`, fontSize: 10, color: CHART_MUTED },
          };
        }),
        barMaxWidth: 16,
      },
    ],
  });

  document.querySelector('#results-temp-bias-finding').innerHTML =
    '<strong>Small mean biases coexist with large daily Tmax MAE:</strong> seasonal averages cancel opposing ' +
    'day-to-day differences, keeping mean bias within −0.74°C to +0.43°C across all five stations.';
}

function renderResultsShiftCallout(temperatureAgreement) {
  const tmaxLookup = new Map(
    temperatureAgreement.filter((row) => row.variable === 'tmax_c').map((row) => [row.station_id, row]),
  );

  document.querySelector('#results-shift-grid').innerHTML = Object.entries(EXPLORATORY_TMAX_SHIFT_MAE)
    .map(([stationId, shiftedMae]) => {
      const sameDate = tmaxLookup.get(stationId);
      return `<div class="shift-item">
        <span>${escapeHtml(stationName(stationId))}</span>
        <div class="shift-values">
          <strong class="shift-before">${sameDate.mae_c.toFixed(2)}°C</strong>
          <span class="shift-arrow" aria-hidden="true">→</span>
          <strong class="shift-after">${shiftedMae.toFixed(2)}°C</strong>
        </div>
        <small>Same-date MAE → D−1 Daymet MAE</small>
      </div>`;
    })
    .join('');
}

function renderResultsWetSummaryChart(stationOrder, seasonalWetDays) {
  const windowed = seasonalWetDays.filter(
    (row) => row.year >= state.results.startYear && row.year <= state.results.endYear,
  );
  const summary = stationOrder.map((station) => {
    const rows = windowed.filter((row) => row.station_id === station.id);
    const noaaMean = mean(rows.map((row) => row.noaa_wet_days));
    const daymetMean = mean(rows.map((row) => row.daymet_wet_days));
    const diffMean = mean(rows.map((row) => row.wet_day_difference_daymet_minus_noaa));
    const pairedMean = mean(rows.map((row) => row.paired_days));
    return { station, noaaMean, daymetMean, diffMean, pairedMean };
  });

  renderChart('results-wet-summary-chart', {
    ...baseChartOption({
      title: 'Mean seasonal wet days: NOAA vs Daymet',
      subtitle: `April–October, ${state.results.startYear}–${state.results.endYear} · shared usable precipitation dates (≥ 1 mm)`,
      filename: `ginseng-king-results-wet-summary-${state.results.startYear}-${state.results.endYear}`,
      grid: { left: 148, right: 48, top: 96, bottom: 52 },
    }),
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      formatter: (items) => {
        const entry = summary[items[0]?.dataIndex];
        if (!entry) return '';
        return (
          `<strong>${escapeHtml(entry.station.name)}</strong><br>` +
          `NOAA mean: ${entry.noaaMean.toFixed(2)} days/season<br>` +
          `Daymet mean: ${entry.daymetMean.toFixed(2)} days/season<br>` +
          `Mean difference (Daymet − NOAA): ${formatSigned(entry.diffMean)} days<br>` +
          `Mean paired days: ${entry.pairedMean.toFixed(1)} / 214`
        );
      },
    },
    legend: { top: 64, left: 12, data: ['NOAA wet days', 'Daymet wet days'] },
    xAxis: {
      type: 'value',
      name: 'Mean wet days / season',
      nameLocation: 'middle',
      nameGap: 28,
      nameTextStyle: { color: CHART_MUTED, fontSize: 11 },
      min: 0,
      axisLabel: { color: CHART_MUTED },
      splitLine: { lineStyle: { color: CHART_GRID } },
    },
    yAxis: {
      type: 'category',
      inverse: true,
      data: summary.map((entry) => entry.station.name),
      axisLabel: { color: CHART_MUTED, width: 132, overflow: 'truncate' },
      axisLine: { show: false },
      axisTick: { show: false },
    },
    series: [
      {
        name: 'NOAA wet days',
        type: 'bar',
        itemStyle: { color: '#3977a8' },
        data: summary.map((entry) => ({
          value: Number(entry.noaaMean.toFixed(2)),
          itemStyle: {
            color: '#3977a8',
            opacity: state.results.station === 'all' || state.results.station === entry.station.id ? 1 : 0.3,
            borderRadius: [0, 4, 4, 0],
          },
        })),
        barMaxWidth: 16,
      },
      {
        name: 'Daymet wet days',
        type: 'bar',
        itemStyle: { color: '#148a85' },
        data: summary.map((entry) => ({
          value: Number(entry.daymetMean.toFixed(2)),
          itemStyle: {
            color: '#148a85',
            opacity: state.results.station === 'all' || state.results.station === entry.station.id ? 1 : 0.3,
            borderRadius: [0, 4, 4, 0],
          },
        })),
        barMaxWidth: 16,
        label: {
          show: true,
          position: 'right',
          formatter: ({ dataIndex }) => `${formatSigned(summary[dataIndex].diffMean, 1)}`,
          fontSize: 10,
          fontWeight: 650,
          color: '#203630',
        },
      },
    ],
  });

  const largest = summary.reduce((best, entry) => (entry.diffMean > best.diffMean ? entry : best), summary[0]);
  document.querySelector('#results-wet-summary-finding').innerHTML =
    `<strong>Daymet counted more wet days at every station:</strong> ${escapeHtml(largest.station.name)} showed ` +
    `the largest gap (${largest.daymetMean.toFixed(2)} Daymet vs ${largest.noaaMean.toFixed(2)} NOAA; ` +
    `${formatSigned(largest.diffMean)} days/season in ${state.results.startYear}–${state.results.endYear}).`;
}

function renderResultsWetHeatmapChart(selectedStations, years) {
  const heatmapData = [];
  const diffValues = [];
  selectedStations.forEach((station, stationIndex) => {
    years.forEach((year, yearIndex) => {
      const row = activeComparisonRows.find(
        (entry) => entry.station_id === station.id && entry.year === year,
      );
      if (!row) return;
      heatmapData.push([
        yearIndex,
        stationIndex,
        row.wet_day_difference_daymet_minus_noaa,
        row.noaa_wet_days,
        row.daymet_wet_days,
        row.paired_days,
        row.expected_days,
      ]);
      diffValues.push(row.wet_day_difference_daymet_minus_noaa);
    });
  });

  renderChart('results-wet-heatmap-chart', {
    ...baseChartOption({
      title: 'Seasonal wet-day gap (Daymet − NOAA)',
      subtitle: 'Station × year difference in paired wet-day counts (days)',
      filename: `ginseng-king-results-wet-heatmap-${state.results.startYear}-${state.results.endYear}`,
      grid: { left: 146, right: 78, top: 84, bottom: 56 },
    }),
    tooltip: {
      position: 'top',
      formatter: ({ value }) => {
        const station = selectedStations[value[1]];
        const year = years[value[0]];
        return (
          `<strong>${escapeHtml(station.name)} · ${year}</strong><br>` +
          `Difference (Daymet − NOAA): <strong>${formatSigned(value[2], 0)} days</strong><br>` +
          `Daymet: ${value[4]} wet days · NOAA: ${value[3]} wet days<br>` +
          `Paired coverage: ${value[5]} / ${value[6]} days`
        );
      },
    },
    xAxis: {
      type: 'category',
      data: years,
      axisLabel: { color: CHART_MUTED, interval: years.length > 14 ? 3 : years.length > 8 ? 1 : 0, hideOverlap: true },
      splitArea: { show: true },
      axisLine: { lineStyle: { color: CHART_GRID } },
    },
    yAxis: {
      type: 'category',
      inverse: true,
      data: selectedStations.map((station) => station.name),
      axisLabel: { color: CHART_MUTED, width: 132, overflow: 'truncate' },
      splitArea: { show: true },
      axisLine: { show: false },
      axisTick: { show: false },
    },
    visualMap: {
      min: Math.min(0, ...diffValues),
      max: Math.max(1, ...diffValues),
      dimension: 2,
      calculable: true,
      orient: 'vertical',
      right: 4,
      top: 90,
      inRange: { color: ['#e8f0ed', '#f4e6be', '#e0a563', '#b84c45'] },
      textStyle: { color: CHART_MUTED },
    },
    series: [
      {
        name: 'Wet-day difference',
        type: 'heatmap',
        data: heatmapData,
        label: {
          show: years.length <= 12 || selectedStations.length === 1,
          formatter: ({ value }) => (value[2] > 0 ? `+${value[2]}` : `${value[2]}`),
          color: '#173f35',
          fontSize: 10,
        },
        itemStyle: { borderColor: '#ffffff', borderWidth: 2 },
        emphasis: { itemStyle: { shadowBlur: 8, shadowColor: 'rgba(23,63,53,.28)' } },
      },
    ],
  });

  const maxRow = activeComparisonRows.reduce(
    (best, row) =>
      row.wet_day_difference_daymet_minus_noaa > best.wet_day_difference_daymet_minus_noaa ? row : best,
    activeComparisonRows[0],
  );
  const minPaired = activeComparisonRows.reduce(
    (best, row) => (row.paired_days < best.paired_days ? row : best),
    activeComparisonRows[0],
  );
  document.querySelector('#results-wet-heatmap-finding').innerHTML = maxRow
    ? `<strong>Largest seasonal gap in view:</strong> ${formatSigned(maxRow.wet_day_difference_daymet_minus_noaa, 0)} days ` +
      `at ${escapeHtml(stationName(maxRow.station_id))} (${maxRow.year}, ${maxRow.paired_days}/${maxRow.expected_days} paired days). ` +
      `Lowest paired coverage: ${escapeHtml(stationName(minPaired.station_id))} ${minPaired.year} (${minPaired.paired_days}/${minPaired.expected_days} days).`
    : '<strong>No seasonal rows in selection.</strong>';
}

function renderResultsWetTrendChart(selectedStations, years) {
  if (selectedStations.length === 1) {
    const station = selectedStations[0];
    const byYear = new Map(activeComparisonRows.map((row) => [row.year, row]));
    const noaaSeries = years.map((year) => byYear.get(year)?.noaa_wet_days ?? null);
    const daymetSeries = years.map((year) => byYear.get(year)?.daymet_wet_days ?? null);
    const diffSeries = years.map((year) => byYear.get(year)?.wet_day_difference_daymet_minus_noaa ?? null);

    renderChart('results-wet-trend-chart', {
      ...baseChartOption({
        title: `Seasonal wet days & gap · ${station.name}`,
        subtitle: `NOAA vs Daymet paired wet-day counts and signed difference (${state.results.startYear}–${state.results.endYear})`,
        filename: `ginseng-king-results-wet-trend-${station.id}`,
        grid: { top: 100, bottom: 76 },
      }),
      tooltip: {
        trigger: 'axis',
        formatter: (items) => {
          const year = years[items[0]?.dataIndex];
          const row = byYear.get(year);
          if (!row) return '';
          return (
            `<strong>${escapeHtml(station.name)} · ${year}</strong><br>` +
            `Daymet wet days: ${row.daymet_wet_days}<br>` +
            `NOAA wet days: ${row.noaa_wet_days}<br>` +
            `Difference (Daymet − NOAA): ${formatSigned(row.wet_day_difference_daymet_minus_noaa, 0)} days<br>` +
            `Paired days: ${row.paired_days} / ${row.expected_days}`
          );
        },
      },
      legend: { top: 64, left: 12, data: ['Daymet wet days', 'NOAA wet days', 'Difference (Daymet − NOAA)'] },
      dataZoom: [
        { type: 'inside', start: 0, end: 100 },
        { type: 'slider', height: 18, bottom: 12, borderColor: 'transparent', backgroundColor: '#eef3ef' },
      ],
      xAxis: {
        type: 'category',
        data: years,
        axisLabel: { color: CHART_MUTED },
        axisLine: { lineStyle: { color: CHART_GRID } },
      },
      yAxis: {
        type: 'value',
        name: 'days',
        ...VERTICAL_AXIS_NAME,
        axisLabel: { color: CHART_MUTED },
        splitLine: { lineStyle: { color: CHART_GRID } },
      },
      series: [
        {
          name: 'Difference (Daymet − NOAA)',
          type: 'bar',
          data: diffSeries,
          barMaxWidth: 20,
          itemStyle: { color: 'rgba(212, 123, 69, 0.35)', borderColor: '#d47b45', borderWidth: 1, borderRadius: [3, 3, 0, 0] },
        },
        {
          name: 'Daymet wet days',
          type: 'line',
          data: daymetSeries,
          symbolSize: 6,
          lineStyle: { width: 2.6, color: '#148a85' },
          itemStyle: { color: '#148a85' },
        },
        {
          name: 'NOAA wet days',
          type: 'line',
          data: noaaSeries,
          symbolSize: 6,
          lineStyle: { width: 2.6, color: '#3977a8' },
          itemStyle: { color: '#3977a8' },
        },
      ],
    });

    const meanDiff = mean(activeComparisonRows.map((row) => row.wet_day_difference_daymet_minus_noaa));
    const maxDiff = Math.max(...activeComparisonRows.map((row) => row.wet_day_difference_daymet_minus_noaa));
    const minDiff = Math.min(...activeComparisonRows.map((row) => row.wet_day_difference_daymet_minus_noaa));
    document.querySelector('#results-wet-trend-finding').innerHTML =
      `<strong>${escapeHtml(station.name)} (${state.results.startYear}–${state.results.endYear}):</strong> ` +
      `mean difference is ${formatSigned(meanDiff)} days/season (range ${formatSigned(minDiff, 0)} to ${formatSigned(maxDiff, 0)} days).`;
    return;
  }

  renderChart('results-wet-trend-chart', {
    ...baseChartOption({
      title: 'Seasonal wet-day difference over time (Daymet − NOAA)',
      subtitle: `April–October, ${state.results.startYear}–${state.results.endYear} · values above 0 indicate more Daymet wet days`,
      filename: `ginseng-king-results-wet-trend-${state.results.startYear}-${state.results.endYear}`,
      grid: { top: 100, bottom: 76 },
    }),
    tooltip: {
      trigger: 'axis',
      valueFormatter: (value) => `${formatSigned(value, 0)} days`,
    },
    legend: {
      type: 'scroll',
      top: 64,
      left: 12,
      right: 55,
      data: selectedStations.map((station) => station.name),
    },
    dataZoom: [
      { type: 'inside', start: 0, end: 100 },
      { type: 'slider', height: 18, bottom: 12, borderColor: 'transparent', backgroundColor: '#eef3ef' },
    ],
    xAxis: {
      type: 'category',
      data: years,
      boundaryGap: false,
      name: 'year',
      axisLabel: { color: CHART_MUTED },
      axisLine: { lineStyle: { color: CHART_GRID } },
    },
    yAxis: {
      type: 'value',
      name: 'extra Daymet days',
      ...VERTICAL_AXIS_NAME,
      minInterval: 2,
      axisLabel: { color: CHART_MUTED, formatter: (val) => `${val > 0 ? '+' : ''}${val}` },
      splitLine: { lineStyle: { color: CHART_GRID } },
    },
    series: selectedStations.map((station, index) => ({
      name: station.name,
      type: 'line',
      data: years.map((year) => {
        const row = activeComparisonRows.find(
          (entry) => entry.station_id === station.id && entry.year === year,
        );
        return row ? row.wet_day_difference_daymet_minus_noaa : null;
      }),
      symbolSize: 6,
      lineStyle: { width: 2.5, color: stationColor(station.id) },
      itemStyle: { color: stationColor(station.id) },
      emphasis: { focus: 'series', lineStyle: { width: 4 } },
      ...(index === 0
        ? {
            markLine: {
              silent: true,
              symbol: 'none',
              lineStyle: { color: '#506a62', type: 'dashed' },
              label: { position: 'insideEndTop', formatter: 'Equal (0)', color: CHART_MUTED },
              data: [{ yAxis: 0 }],
            },
          }
        : {}),
    })),
  });

  const positiveSeasons = activeComparisonRows.filter(
    (row) => row.wet_day_difference_daymet_minus_noaa > 0,
  ).length;
  document.querySelector('#results-wet-trend-finding').innerHTML =
    `<strong>Persistent positive offset:</strong> Daymet counted more wet days than NOAA in ` +
    `${positiveSeasons} of ${activeComparisonRows.length} station-seasons in view; select a single station above to compare paired NOAA and Daymet counts directly.`;
}

function renderResultsTables(stationOrder, temperatureAgreement, wetDayAgreement) {
  const tempLookup = new Map(temperatureAgreement.map((row) => [`${row.station_id}:${row.variable}`, row]));
  const wetLookup = new Map(wetDayAgreement.map((row) => [row.station_id, row]));

  document.querySelector('#results-station-summary-body').innerHTML = stationOrder
    .map((station) => {
      const tmax = tempLookup.get(`${station.id}:tmax_c`);
      const tmin = tempLookup.get(`${station.id}:tmin_c`);
      const wet = wetLookup.get(station.id);
      return `<tr>
        <td><strong>${escapeHtml(station.name)}</strong><span class="cell-sub">${station.id}</span></td>
        <td>${formatSigned(tmax.mean_bias_daymet_minus_noaa_c)} / <strong>${tmax.mae_c.toFixed(2)}</strong><span class="cell-sub">${tmax.paired_days.toLocaleString()} paired days</span></td>
        <td>${formatSigned(tmin.mean_bias_daymet_minus_noaa_c)} / <strong>${tmin.mae_c.toFixed(2)}</strong><span class="cell-sub">${tmin.paired_days.toLocaleString()} paired days</span></td>
        <td>${wet.mean_noaa_wet_days_per_season.toFixed(2)}</td>
        <td>${wet.mean_daymet_wet_days_per_season.toFixed(2)}</td>
        <td><span class="diff-badge">${formatSigned(wet.mean_wet_day_difference_daymet_minus_noaa)} days</span></td>
        <td>${wet.mean_absolute_seasonal_difference_days.toFixed(2)}</td>
      </tr>`;
    })
    .join('');

  const minPaired = Math.min(...activeComparisonRows.map((row) => row.paired_days));
  const maxPaired = Math.max(...activeComparisonRows.map((row) => row.paired_days));
  document.querySelector('#results-seasonal-note').textContent =
    `${activeComparisonRows.length} station-seasons · ${state.results.startYear}–${state.results.endYear} · paired coverage ${minPaired}–${maxPaired} days/season.`;

  document.querySelector('#results-seasonal-body').innerHTML = activeComparisonRows
    .map((row) => {
      const diff = row.wet_day_difference_daymet_minus_noaa;
      const diffClass = diff >= 15 ? 'diff-badge diff-high' : diff <= 0 ? 'diff-badge diff-neutral' : 'diff-badge';
      return `<tr>
        <td><strong>${escapeHtml(stationName(row.station_id))}</strong><span class="cell-sub">${row.station_id}</span></td>
        <td>${row.year}</td>
        <td>${row.paired_days} / ${row.expected_days}</td>
        <td>${row.noaa_wet_days}</td>
        <td>${row.daymet_wet_days}</td>
        <td><span class="${diffClass}">${formatSigned(diff, 0)} days</span></td>
      </tr>`;
    })
    .join('');
}

function exportResultsCsv() {
  if (!activeComparisonRows.length) return;
  const csv = rowsToCsv(activeComparisonRows, [
    { label: 'station_id', value: (row) => row.station_id },
    { label: 'station_name', value: (row) => stationName(row.station_id) },
    { label: 'year', value: (row) => row.year },
    { label: 'expected_days', value: (row) => row.expected_days },
    { label: 'paired_days', value: (row) => row.paired_days },
    { label: 'noaa_wet_days', value: (row) => row.noaa_wet_days },
    { label: 'daymet_wet_days', value: (row) => row.daymet_wet_days },
    { label: 'wet_day_difference_daymet_minus_noaa', value: (row) => row.wet_day_difference_daymet_minus_noaa },
  ]);
  downloadText(
    `ginseng-king-noaa-daymet-seasonal-wet-days-${state.results.station}-${state.results.startYear}-${state.results.endYear}.csv`,
    csv,
  );
}

function bindEvents() {
  window.addEventListener('hashchange', showRoute);

  document.querySelector('#explore-reset').addEventListener('click', () => {
    state.explore = {
      stations: datasets.stations.slice(0, 3).map((station) => station.id),
      startYear: 2004,
      endYear: 2025,
      period: 'Apr-Oct',
      metric: 'hot',
    };
    document.querySelectorAll('[name="explore-station"]').forEach((input) => {
      input.checked = state.explore.stations.includes(input.value);
    });
    document.querySelector('#explore-start-year').value = '2004';
    document.querySelector('#explore-end-year').value = '2025';
    document.querySelector('#explore-period').value = 'Apr-Oct';
    document.querySelector('#explore-metric').value = 'hot';
    renderExplore();
  });

  document.querySelector('#select-all-stations').addEventListener('click', () => {
    document.querySelectorAll('[name="explore-station"]').forEach((input) => {
      input.checked = true;
    });
    state.explore.stations = datasets.stations.map((station) => station.id);
    renderExplore();
  });
  document.querySelector('#clear-stations').addEventListener('click', () => {
    document.querySelectorAll('[name="explore-station"]').forEach((input) => {
      input.checked = false;
    });
    state.explore.stations = [];
    renderExplore();
  });
  document.querySelectorAll('[name="explore-station"]').forEach((input) => {
    input.addEventListener('change', () => {
      state.explore.stations = Array.from(
        document.querySelectorAll('[name="explore-station"]:checked'),
        (element) => element.value,
      );
      renderExplore();
    });
  });

  document.querySelector('#explore-start-year').addEventListener('change', (event) => {
    state.explore.startYear = Number(event.target.value);
    if (state.explore.startYear > state.explore.endYear) {
      state.explore.endYear = state.explore.startYear;
      document.querySelector('#explore-end-year').value = String(state.explore.endYear);
    }
    renderExplore();
  });
  document.querySelector('#explore-end-year').addEventListener('change', (event) => {
    state.explore.endYear = Number(event.target.value);
    if (state.explore.endYear < state.explore.startYear) {
      state.explore.startYear = state.explore.endYear;
      document.querySelector('#explore-start-year').value = String(state.explore.startYear);
    }
    renderExplore();
  });
  document.querySelector('#explore-period').addEventListener('change', (event) => {
    state.explore.period = event.target.value;
    renderExplore();
  });
  document.querySelector('#explore-metric').addEventListener('change', (event) => {
    state.explore.metric = event.target.value;
    renderExplore();
  });
  document.querySelector('#export-explore-csv').addEventListener('click', exportExploreCsv);

  document.querySelector('#daymet-reset').addEventListener('click', () => {
    state.daymet = {
      points: [...DAYMET_POINT_ORDER],
      startYear: 2004,
      endYear: 2025,
      period: 'growing_season',
      metric: 'freezing',
    };
    document.querySelectorAll('[name="daymet-point"]').forEach((input) => {
      input.checked = true;
    });
    document.querySelector('#daymet-start-year').value = '2004';
    document.querySelector('#daymet-end-year').value = '2025';
    document.querySelector('#daymet-period').value = 'growing_season';
    document.querySelector('#daymet-metric').value = 'freezing';
    renderDaymet();
  });
  document.querySelector('#select-all-daymet-points').addEventListener('click', () => {
    document.querySelectorAll('[name="daymet-point"]').forEach((input) => {
      input.checked = true;
    });
    state.daymet.points = [...DAYMET_POINT_ORDER];
    renderDaymet();
  });
  document.querySelector('#clear-daymet-points').addEventListener('click', () => {
    document.querySelectorAll('[name="daymet-point"]').forEach((input) => {
      input.checked = false;
    });
    state.daymet.points = [];
    renderDaymet();
  });
  document.querySelectorAll('[name="daymet-point"]').forEach((input) => {
    input.addEventListener('change', () => {
      state.daymet.points = Array.from(
        document.querySelectorAll('[name="daymet-point"]:checked'),
        (element) => element.value,
      );
      renderDaymet();
    });
  });
  document.querySelector('#daymet-start-year').addEventListener('change', (event) => {
    state.daymet.startYear = Number(event.target.value);
    if (state.daymet.startYear > state.daymet.endYear) {
      state.daymet.endYear = state.daymet.startYear;
      document.querySelector('#daymet-end-year').value = String(state.daymet.endYear);
    }
    renderDaymet();
  });
  document.querySelector('#daymet-end-year').addEventListener('change', (event) => {
    state.daymet.endYear = Number(event.target.value);
    if (state.daymet.endYear < state.daymet.startYear) {
      state.daymet.startYear = state.daymet.endYear;
      document.querySelector('#daymet-start-year').value = String(state.daymet.startYear);
    }
    renderDaymet();
  });
  document.querySelector('#daymet-period').addEventListener('change', (event) => {
    state.daymet.period = event.target.value;
    renderDaymet();
  });
  document.querySelector('#daymet-metric').addEventListener('change', (event) => {
    state.daymet.metric = event.target.value;
    renderDaymet();
  });
  document.querySelector('#export-daymet-csv').addEventListener('click', exportDaymetCsv);

  document.querySelectorAll('[data-chart-export]').forEach((button) => {
    button.addEventListener('click', () => {
      const chartId = button.dataset.chartExport;
      exportChart(chartId, `ginseng-king-${chartId.replace('-chart', '')}`);
    });
  });

  document.querySelector('#daily-station').addEventListener('change', (event) => {
    state.daily.station = event.target.value;
    renderDaily();
  });
  document.querySelector('#daily-year').addEventListener('change', (event) => {
    state.daily.year = Number(event.target.value);
    renderDaily();
  });
  document
    .querySelectorAll(
      '#threshold-hot, #threshold-wet, #threshold-heavy, #threshold-duration, #threshold-start-month, #threshold-end-month',
    )
    .forEach((control) => control.addEventListener('change', renderDaily));

  document.querySelector('#reset-thresholds').addEventListener('click', () => {
    const thresholds = datasets.metadata.thresholds;
    document.querySelector('#threshold-hot').value = thresholds.hot_tmax_at_least_c;
    document.querySelector('#threshold-wet').value = thresholds.wet_prcp_at_least_mm;
    document.querySelector('#threshold-heavy').value = thresholds.heavy_prcp_at_least_mm;
    document.querySelector('#threshold-duration').value = thresholds.prolonged_wet_minimum_days;
    document.querySelector('#threshold-start-month').value = '4';
    document.querySelector('#threshold-end-month').value = '10';
    renderDaily();
  });

  document.querySelector('#quality-variable').addEventListener('change', (event) => {
    state.quality.variable = event.target.value;
    renderQuality();
  });
  document.querySelector('#quality-period').addEventListener('change', (event) => {
    state.quality.period = event.target.value;
    renderQuality();
  });

  document.querySelector('#results-station').addEventListener('change', (event) => {
    state.results.station = event.target.value;
    renderResults();
  });
  document.querySelector('#results-start-year').addEventListener('change', (event) => {
    state.results.startYear = Number(event.target.value);
    if (state.results.startYear > state.results.endYear) {
      state.results.endYear = state.results.startYear;
      document.querySelector('#results-end-year').value = String(state.results.endYear);
    }
    renderResults();
  });
  document.querySelector('#results-end-year').addEventListener('change', (event) => {
    state.results.endYear = Number(event.target.value);
    if (state.results.endYear < state.results.startYear) {
      state.results.startYear = state.results.endYear;
      document.querySelector('#results-start-year').value = String(state.results.startYear);
    }
    renderResults();
  });
  document.querySelector('#results-reset').addEventListener('click', () => {
    state.results = {
      station: 'all',
      startYear: 2004,
      endYear: 2025,
    };
    document.querySelector('#results-station').value = 'all';
    document.querySelector('#results-start-year').value = '2004';
    document.querySelector('#results-end-year').value = '2025';
    renderResults();
  });
  document.querySelector('#export-results-csv').addEventListener('click', exportResultsCsv);
}

function showRoute() {
  const requested = window.location.hash.replace('#', '');
  const route = ROUTES[requested] ? requested : 'overview';
  state.route = route;

  document.querySelectorAll('[data-page]').forEach((page) => {
    page.hidden = page.dataset.page !== route;
  });
  document.querySelectorAll('[data-route]').forEach((link) => {
    const active = link.dataset.route === route;
    link.classList.toggle('active', active);
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });

  if (route === 'overview') renderOverview();
  if (route === 'explore') renderExplore();
  if (route === 'daymet') renderDaymet();
  if (route === 'daily') renderDaily();
  if (route === 'results') renderResults();
  if (route === 'methods') renderQuality();
  document.title = `${ROUTES[route].label} · Ginseng King`;
  window.scrollTo({ top: 0, behavior: 'instant' });
  requestAnimationFrame(resizeCharts);
}

function renderError(error) {
  console.error(error);
  app.innerHTML = `
    <main class="error-state">
      <div class="error-icon" aria-hidden="true">!</div>
      <p class="eyebrow">Data could not be loaded</p>
      <h1>The weather dashboard is unavailable.</h1>
      <p>${escapeHtml(error.message)}</p>
      <p class="error-help">Run <code>npm run prepare:data</code> from <code>website/</code>, then refresh.
        All three cleaned source files must be present in <code>data/NOAA/cleaned/</code>.</p>
      <button id="retry-load" class="button" type="button">Try again</button>
    </main>`;
  document.querySelector('#retry-load').addEventListener('click', initialize);
}

async function initialize() {
  app.innerHTML = `
    <main class="boot-state" aria-live="polite">
      <div class="loading-mark" aria-hidden="true"><span></span><span></span><span></span></div>
      <p>Loading 40,180 station-day observations…</p>
      <small>Missing values will remain unknown.</small>
    </main>`;
  try {
    datasets = await loadDatasets();
    initializeState();
    buildLayout();
    bindEvents();
    showRoute();
  } catch (error) {
    renderError(error);
  }
}

initialize();
