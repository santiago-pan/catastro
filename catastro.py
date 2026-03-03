import re
import time
import requests
import geopandas as gpd
import simplekml
import pandas as pd
from math import ceil

WFS_CP = "https://ovc.catastro.meh.es/INSPIRE/wfsCP.aspx"

REFERENCIAS_20 = [
    "15043A007000390000XU",
    "15043A007000430000XH",
    "15043A007000510000XG",
    "15043A007000680000XE",
    "15043A007000780000XB",
    "15043A008000280000XL",
    "15043A008000860000XA",
    "15043A008001320000XO",
    "15043A008001820000XW",
    "15043A008001890000XL",
    "15043A008002020000XI",
    "15043A008002170000XQ",
    "15043A008002330000XX",
    "15043A008002600000XM",
    "15043A008002670000XJ",
    "15043A008002780000XB",
    "15043A009002120000XJ",
    "15043A009002260000XQ",
    "15043A009002330000XP",
    "15043A021001940000XR",
    "15043A021002190000XQ",
    "15043A021002980000XZ",
    "15043A022001230000XY",
    "15043A023000510000XR",
    "15043C504052030000OT",
    "15043C504052130000OX",
    "15043C504054140000OH",
    "15043C504054290000OO",
    "002200200NH14B0001UM", 
    "15043C504002070000OH",
    "15043C504002330000OI",
    "15043C504002530000OL"
]

def refcat14(rc):
    return re.sub(r"\s+", "", rc.strip().upper())[:14]

def getparcel_url(ref14):
    return (
        f"{WFS_CP}?service=wfs&version=2.0.0&request=GetFeature"
        f"&STOREDQUERIE_ID=GetParcel&refcat={ref14}&srsname=EPSG::4326"
    )

def fetch_gdf(url):
    r = requests.get(url, timeout=30)
    r.raise_for_status()
    tmp = "_tmp.gml"
    with open(tmp, "wb") as f:
        f.write(r.content)
    return gpd.read_file(tmp)

def add_geom_to_kml(kml, geom, name):
    if geom.geom_type == "Polygon":
        poly = kml.newpolygon(name=name)
        poly.outerboundaryis = list(geom.exterior.coords)
    elif geom.geom_type == "MultiPolygon":
        for p in geom.geoms:
            poly = kml.newpolygon(name=name)
            poly.outerboundaryis = list(p.exterior.coords)

def main():
    refs14 = list(dict.fromkeys(refcat14(r) for r in REFERENCIAS_20))

    gdfs = []
    for i, r14 in enumerate(refs14, 1):
        print(f"[{i}/{len(refs14)}] Descargando {r14}")
        try:
            gdf = fetch_gdf(getparcel_url(r14))
            gdf["refcat"] = r14
            gdfs.append(gdf)
        except Exception as e:
            print(f"Error con {r14}: {e}")
        time.sleep(0.5)

    if not gdfs:
        print("No se descargó ninguna parcela")
        return

    full = gpd.GeoDataFrame(pd.concat(gdfs, ignore_index=True), crs=gdfs[0].crs)

    group_size = 10
    total_groups = ceil(len(full) / group_size)

    for i in range(total_groups):
        subset = full.iloc[i*group_size:(i+1)*group_size]
        kml = simplekml.Kml()

        for _, row in subset.iterrows():
            add_geom_to_kml(kml, row.geometry, row.refcat)

        filename = f"parcelas_{i+1}.kml"
        kml.save(filename)
        print(f"Generado: {filename}")

if __name__ == "__main__":
    main()