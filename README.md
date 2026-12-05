<div align="center">

# 📍 Visor Catastral

**View Spanish cadastral parcels on a map and export them to KML, right from your browser.**

Paste one or more *referencias catastrales*, and the app fetches each parcel's official boundary from the
Spanish Cadastre (Catastro INSPIRE WFS), draws it on a satellite map, and lets you download everything as a
single KML file for Google Earth, QGIS, or any GIS tool.

![HTML](https://img.shields.io/badge/HTML-single%20file-e34f26?logo=html5&logoColor=white)
![Leaflet](https://img.shields.io/badge/Leaflet-1.9.4-199900?logo=leaflet&logoColor=white)
![No build step](https://img.shields.io/badge/build-none-lightgrey)
![No backend](https://img.shields.io/badge/backend-not%20required-blue)

<br>

<img src="docs/screenshot.jpg" alt="Visor Catastral showing four public parcels in central Madrid on a satellite map" width="100%">

<sub>Public landmarks along Madrid's Paseo del Prado: Museo del Prado, Real Jardín Botánico, Parque del Retiro and Museo Reina Sofía.</sub>

</div>

---

## ✨ Features

- **Batch lookup**: paste many references at once, one per line. Accepts 14- or 20-character references and removes duplicates.
- **Interactive map** with three base layers: satellite (default), street map, and topographic.
- **Parcel popups** showing the reference, area (m²), and registration date.
- **KML export**: one file with every parcel, holes (inner rings) included, plus metadata in `ExtendedData`.
- **Custom colour** for parcel fill and outline, used on the map and in the exported KML.
- **Shareable links**: the references and colour are saved in the URL (`?refs=…&color=…`), so a link reopens the same view.
- **Progress bar** while parcels load, with polite request pacing to avoid overloading the Catastro service.
- **Mobile-friendly** layout: on small screens the map sits on top and the controls below.
- **100% client-side**: no server, no API keys, no tracking. It's a single static HTML file.

## 🚀 Quick start

The app is one self-contained file: [`public/client.html`](public/client.html).

```bash
git clone https://github.com/santiago-pan/catastro.git
cd catastro
```

Serve the `public/` folder with any static file server:

```bash
npx serve public
```

Then open `http://localhost:3000/client.html`.

> Opening the file directly with `file://` may also work, but serving it over HTTP avoids browser restrictions on cross-origin requests.

## 🧭 How to use

1. Paste your cadastral references into the text box, one per line, e.g. `1234567AB1234A0001XY`.
2. Optionally pick a parcel colour.
3. Click **Ver en mapa** to draw the parcels on the map, or **Descargar KML** to download `parcelas.kml`.
4. Copy the page URL to share exactly what you're seeing.

Want to try it right away? These references are public landmarks in Madrid (the ones in the screenshot above):

```
1341701VK4714A   Museo del Prado
1538201VK4713H   Real Jardín Botánico
2043581VK4724C   Parque del Retiro
1134901VK4713C   Museo Reina Sofía
```

Paste just the reference codes, one per line.

> **Tip:** Only the first 14 characters of a reference identify the parcel. The last 6 characters of a 20-character reference identify a property unit within it, so both formats work.

## ⚙️ How it works

```
references ──► normalise to 14 chars ──► Catastro INSPIRE WFS (GetParcel, EPSG:4326)
                                                   │
                                                   ▼
                       GML ──► DOMParser ──► polygons + area + metadata
                                                   │
                         ┌─────────────────────────┴─────────────────────────┐
                         ▼                                                   ▼
                    KML builder                                      Leaflet map layer
                  (download file)                               (via toGeoJSON, popups)
```

- Parcels are requested **one at a time** from
  `https://ovc.catastro.meh.es/INSPIRE/wfsCP.aspx` using the `GetParcel` stored query, with a short delay between requests.
- The GML response uses `gml:Surface › gml:patches › gml:PolygonPatch` geometry. Coordinates come in
  **lat/lon** order and are swapped to **lon/lat** for KML.
- KML colours are written in KML's `aabbggrr` format: 50% opacity fill, solid outline.

## 📁 Project structure

| Path | Description |
|---|---|
| `public/client.html` | **The app.** Fully client-side, no dependencies to install. |
| `public/favicon.svg` | App icon. |
| `public/index.html` | Legacy front end for the Node server (kept for reference). |
| `server.js` | Legacy Express back end that streamed progress over Server-Sent Events (kept for reference). |
| `catastro.py` | The original Python prototype that inspired the app (GeoPandas + simplekml). |

### Legacy server version (optional)

The earlier version used a small Node.js back end. It still works if you want it:

```bash
npm install
npm start
```

Then open `http://localhost:3000`. Requires Node.js 18 or later.

## ☁️ Deployment

Because the app is a single static file, you can host it anywhere: GitHub Pages, Netlify, Cloudflare Pages,
an S3 bucket behind a CDN, and so on. Upload `public/client.html` and `public/favicon.svg` and you're done.

The `deploy` script in `package.json` is set up for the author's own S3 + CloudFront hosting. Change the
bucket and distribution to your own before using it.

## 🧰 Built with

- [Leaflet](https://leafletjs.com/): interactive maps
- [@mapbox/togeojson](https://github.com/mapbox/togeojson): KML → GeoJSON for map rendering
- [OpenStreetMap](https://www.openstreetmap.org/) and [Esri](https://www.esri.com/) map tiles
- [Catastro INSPIRE services](https://www.catastro.hacienda.gob.es/webinspire/index.html): parcel data

## 📜 Data & attribution

Cadastral data © **Dirección General del Catastro**, Spain, served through its public INSPIRE WFS.
Check the Catastro's terms of use before using the data commercially. Map tiles are © OpenStreetMap
contributors and © Esri, under their respective terms.

This is an independent project and isn't affiliated with or endorsed by the Dirección General del Catastro.
