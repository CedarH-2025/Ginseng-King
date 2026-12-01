import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { feature } from 'topojson-client';

const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const websiteDirectory = resolve(scriptDirectory, '..');
const repositoryDirectory = resolve(websiteDirectory, '..');
const sourceDirectory = join(repositoryDirectory, 'data', 'NOAA', 'cleaned');
const daymetDirectory = join(repositoryDirectory, 'data', 'Daymet');
const daymetCleanedDirectory = join(daymetDirectory, 'cleaned');
const comparisonDirectory = join(repositoryDirectory, 'data', 'NOAA&Daymet');
const outputDirectory = join(websiteDirectory, 'public', 'data');
const require = createRequire(import.meta.url);
const REGION_COUNTIES = new Set(['55069', '55073', '55097', '55141']);

const expectedFiles = [
  { name: 'daily_weather.csv', expectedRows: 40_180 },
  { name: 'seasonal_summary.csv', expectedRows: 220 },
  { name: 'processing_metadata.json' },
];

const daymetFiles = [
  { name: 'daymet_county_summary.csv', expectedRows: 220, sourceDirectory: daymetCleanedDirectory },
  { name: 'daymet_county_daily.csv', expectedRows: 40_180, sourceDirectory: daymetCleanedDirectory },
  { name: 'daymet_reference_summary.csv', expectedRows: 220, sourceDirectory: daymetCleanedDirectory },
  { name: 'county_year_means.csv', expectedRows: 22, sourceDirectory: daymetCleanedDirectory },
  { name: 'daymet_results_audit.json', sourceDirectory: daymetCleanedDirectory },
  { name: 'county_locations.csv', expectedRows: 5, sourceDirectory: daymetDirectory },
  { name: 'reference_locations.csv', expectedRows: 5, sourceDirectory: daymetDirectory },
];

const comparisonFiles = [
  { name: 'temperature_agreement.csv', expectedRows: 10 },
  { name: 'wet_day_agreement.csv', expectedRows: 5 },
  { name: 'seasonal_wet_days.csv', expectedRows: 110 },
];

const posterFiles = [
  { name: 'Ginseng_King_Poster.pdf' },
  { name: 'Ginseng_King_Poster.pptx' },
];

function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

function countCsvRows(buffer) {
  const text = buffer.toString('utf8').trimEnd();
  return Math.max(0, text.split(/\r?\n/).length - 1);
}

async function documentedDate() {
  const notePath = join(repositoryDirectory, 'progress-note', 'NOAA_Cleaning.md');
  const note = await readFile(notePath, 'utf8');
  return note.match(/^Date:\s*([^.]+)\./m)?.[1] ?? null;
}

async function rawDownloadDate() {
  const manifestPath = join(repositoryDirectory, 'data', 'NOAA', 'raw', 'download_manifest.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  const dates = [...new Set(manifest.map((item) => item.download_date).filter(Boolean))];
  return dates.length === 1 ? dates[0] : null;
}

await mkdir(outputDirectory, { recursive: true });

const files = [];
for (const file of expectedFiles) {
  const sourcePath = join(sourceDirectory, file.name);
  const outputPath = join(outputDirectory, file.name);
  const contents = await readFile(sourcePath);
  const rows = file.name.endsWith('.csv') ? countCsvRows(contents) : undefined;

  if (file.expectedRows !== undefined && rows !== file.expectedRows) {
    throw new Error(
      `${file.name} has ${rows.toLocaleString()} rows; expected ${file.expectedRows.toLocaleString()}.`,
    );
  }

  await copyFile(sourcePath, outputPath);
  files.push({
    name: file.name,
    source: relative(websiteDirectory, sourcePath),
    bytes: contents.byteLength,
    sha256: sha256(contents),
    ...(rows === undefined ? {} : { rows }),
  });
}

const daymetOutputs = [];
for (const file of daymetFiles) {
  const sourcePath = join(file.sourceDirectory, file.name);
  const outputPath = join(outputDirectory, file.name);
  const contents = await readFile(sourcePath);
  const rows = file.name.endsWith('.csv') ? countCsvRows(contents) : undefined;

  if (file.expectedRows !== undefined && rows !== file.expectedRows) {
    throw new Error(
      `${file.name} has ${rows.toLocaleString()} rows; expected ${file.expectedRows.toLocaleString()}.`,
    );
  }

  await copyFile(sourcePath, outputPath);
  daymetOutputs.push({
    name: file.name,
    source: relative(websiteDirectory, sourcePath),
    bytes: contents.byteLength,
    sha256: sha256(contents),
    ...(rows === undefined ? {} : { rows }),
  });
}

const comparisonOutputs = [];
for (const file of comparisonFiles) {
  const sourcePath = join(comparisonDirectory, file.name);
  const outputPath = join(outputDirectory, file.name);
  const contents = await readFile(sourcePath);
  const rows = countCsvRows(contents);

  if (file.expectedRows !== undefined && rows !== file.expectedRows) {
    throw new Error(
      `${file.name} has ${rows.toLocaleString()} rows; expected ${file.expectedRows.toLocaleString()}.`,
    );
  }

  await copyFile(sourcePath, outputPath);
  comparisonOutputs.push({
    name: file.name,
    source: relative(websiteDirectory, sourcePath),
    bytes: contents.byteLength,
    sha256: sha256(contents),
    rows,
  });
}

const posterOutputs = [];
for (const file of posterFiles) {
  const sourcePath = join(repositoryDirectory, file.name);
  const outputPath = join(outputDirectory, file.name);
  const contents = await readFile(sourcePath);

  await copyFile(sourcePath, outputPath);
  posterOutputs.push({
    name: file.name,
    source: relative(websiteDirectory, sourcePath),
    bytes: contents.byteLength,
    sha256: sha256(contents),
  });
}

const metadata = JSON.parse(await readFile(join(sourceDirectory, 'processing_metadata.json'), 'utf8'));
if (metadata.rows !== 40_180 || Object.keys(metadata.stations ?? {}).length !== 5) {
  throw new Error('processing_metadata.json does not describe the expected five-station dataset.');
}

const countyTopology = JSON.parse(
  await readFile(require.resolve('us-atlas/counties-10m.json'), 'utf8'),
);
const regionalFeatures = feature(countyTopology, countyTopology.objects.counties).features.filter(
  (county) => REGION_COUNTIES.has(String(county.id)),
);
if (regionalFeatures.length !== REGION_COUNTIES.size) {
  throw new Error('Could not prepare the four-county Central Wisconsin station map.');
}
const stationRegion = {
  type: 'FeatureCollection',
  name: 'Central Wisconsin NOAA station region',
  features: regionalFeatures,
};
const stationRegionText = `${JSON.stringify(stationRegion)}\n`;
await writeFile(join(outputDirectory, 'station_region.geojson'), stationRegionText, 'utf8');

const websiteManifest = {
  prepared_at: new Date().toISOString(),
  preparation: 'Exact static copies made from repository-cleaned data; no analytical values changed.',
  source_directory: relative(websiteDirectory, sourceDirectory),
  cleaning_documentation_date: await documentedDate(),
  raw_download_date: await rawDownloadDate(),
  daymet: {
    source_directory: relative(websiteDirectory, daymetCleanedDirectory),
    preparation_note: '../progress-note/Daymet_Progress.md',
    files: daymetOutputs,
  },
  comparison: {
    source_directory: relative(websiteDirectory, comparisonDirectory),
    preparation_note: '../progress-note/NOAA_Daymet_Comparison.md',
    files: comparisonOutputs,
  },
  poster: {
    files: posterOutputs,
  },
  map_boundary: {
    name: 'station_region.geojson',
    source: 'U.S. Census Bureau cartographic boundaries via us-atlas 3.0.1',
    county_fips: [...REGION_COUNTIES],
    sha256: sha256(Buffer.from(stationRegionText)),
  },
  files,
};

await writeFile(
  join(outputDirectory, 'website_data_manifest.json'),
  `${JSON.stringify(websiteManifest, null, 2)}\n`,
  'utf8',
);

console.log(
  `Prepared ${files.length} source files in ${relative(repositoryDirectory, outputDirectory)} ` +
    `(${files.filter((file) => file.rows).map((file) => `${file.name}: ${file.rows.toLocaleString()} rows`).join(', ')}).`,
);
