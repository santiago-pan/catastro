import express from 'express';
import { parseStringPromise, processors } from 'xml2js';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const WFS_URL = 'https://ovc.catastro.meh.es/INSPIRE/wfsCP.aspx';
const PORT = process.env.PORT || 3000;

// --- Reference normalization ---

function refcat14(raw) {
  return raw.replace(/\s+/g, '').toUpperCase().slice(0, 14);
}

// --- WFS fetching ---

function buildWfsUrl(ref14) {
  return (
    `${WFS_URL}?service=wfs&version=2.0.0&request=GetFeature` +
    `&STOREDQUERIE_ID=GetParcel&refcat=${ref14}&srsname=EPSG::4326`
  );
}

async function fetchParcelGml(ref14) {
  const res = await fetch(buildWfsUrl(ref14), { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

// --- GML parsing ---

function parsePosListToRing(posListNode) {
  // xml2js returns a plain string when no attributes, or { _: "...", $: {...} } with attributes
  const str = typeof posListNode === 'string' ? posListNode : posListNode._;
  const nums = str.trim().split(/\s+/).map(Number);
  const ring = [];
  for (let i = 0; i + 1 < nums.length; i += 2) {
    // GML EPSG:4326 order is lat/lon — swap to lon/lat for KML
    ring.push({ lon: nums[i + 1], lat: nums[i] });
  }
  return ring;
}

function extractPolygonFromPatch(pp) {
  const exteriorNode = pp['exterior']?.[0]?.['LinearRing']?.[0]?.['posList']?.[0];
  if (!exteriorNode) return null;

  const exterior = parsePosListToRing(exteriorNode);

  const interiorNodes = pp['interior'] || [];
  const interiors = interiorNodes
    .map(i => i['LinearRing']?.[0]?.['posList']?.[0])
    .filter(Boolean)
    .map(parsePosListToRing);

  return { exterior, interiors };
}

async function parseGml(xmlString, ref14) {
  const result = await parseStringPromise(xmlString, {
    explicitArray: true,
    tagNameProcessors: [processors.stripPrefix],
    ignoreAttrs: false,
  });

  const fc = result['FeatureCollection'];

  if (fc?.['$']?.['numberReturned'] === '0') {
    return { ref14, polygons: [] };
  }

  const members = fc['member'] || [];
  const polygons = [];
  let area = null;
  let label = null;
  let referencePoint = null;
  let beginLifespan = null;

  for (const member of members) {
    const parcel = member['CadastralParcel']?.[0];
    if (!parcel) continue;

    // Extra metadata fields
    const areaNode = parcel['areaValue']?.[0];
    if (areaNode != null) {
      const raw = typeof areaNode === 'object' ? areaNode._ : areaNode;
      area = raw != null ? Number(raw) : null;
    }

    const labelNode = parcel['label']?.[0];
    if (labelNode != null) label = String(typeof labelNode === 'object' ? labelNode._ : labelNode);

    const lifeNode = parcel['beginLifespanVersion']?.[0];
    if (lifeNode != null) {
      const raw = typeof lifeNode === 'object' ? lifeNode._ : lifeNode;
      beginLifespan = raw ? String(raw).slice(0, 10) : null; // keep YYYY-MM-DD only
    }

    const posNode = parcel['referencePoint']?.[0]?.['Point']?.[0]?.['pos']?.[0];
    if (posNode != null) {
      const raw = typeof posNode === 'object' ? posNode._ : posNode;
      const nums = String(raw).trim().split(/\s+/).map(Number);
      if (nums.length >= 2) referencePoint = { lon: nums[1], lat: nums[0] };
    }

    const geomWrapper = parcel['geometry']?.[0];
    if (!geomWrapper) continue;

    // Primary path: MultiSurface → surfaceMember → Surface → patches → PolygonPatch
    if (geomWrapper['MultiSurface']) {
      const ms = geomWrapper['MultiSurface'][0];
      const surfaceMembers = ms['surfaceMember'] || [];

      for (const sm of surfaceMembers) {
        const surface = sm['Surface']?.[0];
        if (!surface) continue;

        const patches = surface['patches']?.[0];
        if (!patches) continue;

        const ppList = patches['PolygonPatch'] || [];
        for (const pp of ppList) {
          const polygon = extractPolygonFromPatch(pp);
          if (polygon) polygons.push(polygon);
        }
      }
    }

    // Fallback path: direct Polygon
    if (geomWrapper['Polygon']) {
      const poly = geomWrapper['Polygon'][0];
      const polygon = extractPolygonFromPatch(poly);
      if (polygon) polygons.push(polygon);
    }
  }

  return { ref14, polygons, area, label, referencePoint, beginLifespan };
}

// --- KML generation ---

function hexToKmlColor(hex, alpha = '7f') {
  // Converts "#RRGGBB" to KML's "AABBGGRR" format
  const r = hex.slice(1, 3);
  const g = hex.slice(3, 5);
  const b = hex.slice(5, 7);
  return `${alpha}${b}${g}${r}`;
}

function escapeXml(str) {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function ringToKmlCoords(ring) {
  return ring.map(({ lon, lat }) => `${lon},${lat},0`).join(' ');
}

function buildParcelDescription(ref14, area, beginLifespan) {
  const lines = [];
  if (area != null) lines.push(`Superficie: ${area.toLocaleString('es-ES')} m²`);
  if (beginLifespan) lines.push(`Alta: ${beginLifespan}`);
  lines.push(`Referencia: ${ref14}`);
  return escapeXml(lines.join('\n'));
}

function buildExtendedData(area, label, beginLifespan) {
  const entries = [];
  if (area != null) entries.push(`    <Data name="area"><value>${area}</value></Data>`);
  if (label)        entries.push(`    <Data name="label"><value>${escapeXml(label)}</value></Data>`);
  if (beginLifespan) entries.push(`    <Data name="beginLifespan"><value>${escapeXml(beginLifespan)}</value></Data>`);
  if (entries.length === 0) return '';
  return `\n    <ExtendedData>\n${entries.join('\n')}\n    </ExtendedData>`;
}

function buildKml(parcels, fillColor, outlineColor) {
  const placemarks = [];

  for (const { ref14, polygons, area, label, beginLifespan } of parcels) {
    const description = buildParcelDescription(ref14, area, beginLifespan);
    const extendedData = buildExtendedData(area, label, beginLifespan);

    for (const { exterior, interiors } of polygons) {
      const innerBoundaries = interiors
        .map(
          ring => `
        <innerBoundaryIs>
          <LinearRing>
            <coordinates>${ringToKmlCoords(ring)}</coordinates>
          </LinearRing>
        </innerBoundaryIs>`
        )
        .join('');

      placemarks.push(`
    <Placemark>
      <styleUrl>#parcel</styleUrl>
      <name>${escapeXml(ref14)}</name>
      <description>${description}</description>${extendedData}
      <Polygon>
        <outerBoundaryIs>
          <LinearRing>
            <coordinates>${ringToKmlCoords(exterior)}</coordinates>
          </LinearRing>
        </outerBoundaryIs>${innerBoundaries}
      </Polygon>
    </Placemark>`);
    }
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <Style id="parcel">
      <LineStyle>
        <color>${outlineColor}</color>
        <width>2</width>
      </LineStyle>
      <PolyStyle>
        <color>${fillColor}</color>
      </PolyStyle>
    </Style>${placemarks.join('')}
  </Document>
</kml>`;
}

// --- SSE helper ---

function sendSseEvent(res, data) {
  res.write(`data: ${JSON.stringify(data)}\n\n`);
}

// --- Express app ---

const app = express();
app.use(express.static(join(__dirname, 'public')));

app.get('/api/parcels/stream', async (req, res) => {
  const refsParam = req.query.refs || '';
  const rawRefs = refsParam.split(',').map(r => r.trim()).filter(Boolean);
  const refs = [...new Set(rawRefs.map(refcat14).filter(r => r.length === 14))];

  const rawColor = req.query.color || '#ff6600';
  const color = /^#[0-9a-fA-F]{6}$/.test(rawColor) ? rawColor : '#ff6600';
  const fillColor    = hexToKmlColor(color, '7f');
  const outlineColor = hexToKmlColor(color, 'ff');

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();

  if (refs.length === 0) {
    sendSseEvent(res, { type: 'error', message: 'No se encontraron referencias válidas (mínimo 14 caracteres)' });
    res.end();
    return;
  }

  let aborted = false;
  req.on('close', () => { aborted = true; });

  sendSseEvent(res, { type: 'start', total: refs.length });

  const results = [];

  for (let i = 0; i < refs.length; i++) {
    if (aborted) break;

    const ref14 = refs[i];
    sendSseEvent(res, { type: 'progress', index: i + 1, total: refs.length, ref: ref14, status: 'fetching' });

    try {
      const xml = await fetchParcelGml(ref14);
      const parcel = await parseGml(xml, ref14);

      if (parcel.polygons.length === 0) {
        sendSseEvent(res, { type: 'progress', index: i + 1, total: refs.length, ref: ref14, status: 'error', message: 'Parcela no encontrada' });
      } else {
        results.push(parcel);
        sendSseEvent(res, { type: 'progress', index: i + 1, total: refs.length, ref: ref14, status: 'done', area: parcel.area });
      }
    } catch (err) {
      sendSseEvent(res, { type: 'progress', index: i + 1, total: refs.length, ref: ref14, status: 'error', message: err.message });
    }

    if (i < refs.length - 1) {
      await new Promise(r => setTimeout(r, 300));
    }
  }

  if (!aborted) {
    const kml = buildKml(results, fillColor, outlineColor);
    sendSseEvent(res, { type: 'complete', kml, filename: 'parcelas.kml' });
  }

  res.end();
});

app.listen(PORT, () => {
  console.log(`Catastro web app running at http://localhost:${PORT}`);
});
