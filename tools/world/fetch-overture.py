#!/usr/bin/env python3
"""fetch-overture: a location's map, from Overture Maps.

Overture publishes OpenStreetMap (with other open building outlines where it
has gaps) as Parquet on S3, so one city can be read out of the world's map in
a minute with no shared query service and no gigabyte extract:

    pip install pyarrow shapely
    python3 tools/world/fetch-overture.py <id>

It writes the same cache/<id>/osm/<row>_<col>.json tiles fetch-world.mjs and
extract-osm.mjs do, in OpenStreetMap's own shape and tags, so build-world.mjs
can't tell where they came from. It gives three things those two don't:
the sea (from the coastline, as natural=water), building parts, and piers.

(c) OpenStreetMap contributors, Overture Maps Foundation; ODbL."""

import html
import json
import math
import os
import re
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pyarrow.compute as pc
import pyarrow.dataset as ds
import pyarrow.fs as fs
import pyarrow.parquet as pq
import shapely
from shapely.geometry import box
from shapely.ops import substring

HERE = Path(__file__).resolve().parent
RELEASE = "2026-12-16.0"
TABLES = {
    "building": "theme=buildings/type=building",
    "building_part": "theme=buildings/type=building_part",
    "segment": "theme=transportation/type=segment",
    "land": "theme=base/type=land",
    "land_use": "theme=base/type=land_use",
    "water": "theme=base/type=water",
    "infrastructure": "theme=base/type=infrastructure",
    "place": "theme=places/type=place",
}
# what a street front is, from what trades there (never whose it is): a shop's glass at the pavement, an office, a hotel
SHOPFRONT = {"restaurant", "casual_eatery", "bar", "food_and_beverage_store", "fashion_and_apparel_store", "coffee_shop", "cafe", "hardware_home_and_garden_store", "flowers_and_gifts_store", "bank_or_credit_union", "laundry_service", "electronics_store", "specialty_store", "convenience_store", "second_hand_store", "books_music_and_video_store", "sporting_goods_store", "arts_crafts_and_hobby_store", "fast_food_restaurant", "pharmacy_and_drug_store", "personal_care_and_beauty_store", "smoothie_juice_bar", "lounge", "animal_and_pet_store", "shopping", "non_alcoholic_beverage_venue", "art_gallery", "dance_club"}
OFFICES = {"corporate_or_business_office", "financial_service", "professional_service", "legal_service", "attorney_or_law_firm", "technical_service", "b2b_service", "media_service", "b2b_office_and_professional_service"}
PAD = 0.004

# The shops themselves: what's written over each one's door, by what it is. A business open to the public,
# at a street address, that somebody has been to (a company register's entries are often someone's home).
KINDS = ["cafe", "food", "bar", "market", "bakery", "books", "laundry", "flower", "wear", "hardware", "gallery", "salon", "bank", "drug", "home", "gift", "gym", "hotel", "stage", "pet", "tech", "sport", "post", "craft", "liquor", "shop"]
TRADES = {
    "restaurant": "food", "casual_eatery": "food", "fast_food_restaurant": "food", "food_and_drink": "food", "coffee_shop": "cafe", "cafe": "cafe", "smoothie_juice_bar": "cafe", "non_alcoholic_beverage_venue": "cafe",
    "bar": "bar", "lounge": "bar", "brewery": "bar", "alcoholic_beverage_venue": "bar", "dance_club": "bar", "nightlife_venue": "bar", "food_and_beverage_store": "market", "convenience_store": "market", "market": "market",
    "books_music_and_video_store": "books", "laundry_service": "laundry", "flowers_and_gifts_store": "gift", "fashion_and_apparel_store": "wear", "second_hand_store": "wear", "hardware_home_and_garden_store": "home",
    "art_gallery": "gallery", "personal_care_and_beauty_store": "salon", "personal_or_beauty_service": "salon", "bank_or_credit_union": "bank", "pharmacy_and_drug_store": "drug", "electronics_store": "tech", "office_supply_store": "tech",
    "sporting_goods_store": "sport", "arts_crafts_and_hobby_store": "craft", "toys_and_games_store": "craft", "musical_instrument_and_pro_audio_store": "craft", "animal_and_pet_store": "pet", "gym": "gym", "fitness_studio": "gym",
    "hotel": "hotel", "movie_theater": "stage", "theatre_venue": "stage", "music_venue": "stage", "comedy_club": "stage", "performing_arts_venue": "stage", "specialty_store": "shop", "shopping": "shop", "discount_store": "shop",
    "department_store": "shop", "shipping_or_delivery_service": "post",
}
# (these have to say what they are, or they may be somebody working at home)
MUST_SAY = {
    "salon": r"salon|barber|nail|spa\b|hair|beauty|lash|brow|wax|tattoo|cuts|skin|sephora|ulta",
    "gallery": r"galler|galerie|\bart\b|arts\b|museum",
    "gym": r"gym|fitness|yoga|pilates|crossfit|boxing|cycle|climb|barre|train|\bymca\b|equinox|orange ?theory|martial|jitsu|karate|studio",
    "post": r"\bups\b|fedex|post office|postal|\bmail|usps",
    "stage": r"theat|cinema|hall|club|stage|playhouse|ballroom|opera|movie|comedy|lounge|room|auditorium|center|music|fillmore|warfield|masonic",
}


# (a trade that goes out to its customers has no shop, and its address is often where somebody lives)
AT_HOME = r"construct|contract|\bservices?\b|photograph|repair|upholster|cleaning|consult|\bdesigns?\b|interiors?\b|electric\b|plumbing|roofing|carpet|flooring|painting|landscap|garden(?:er|ing)|remodel|handyman|moving|movers|hauling|install|solutions|systems|enterprise|associates|partners|management|productions?|media|studio of|notary|tutor|lessons|therapy|therapist|coach|personal train|massage|events?\b|\bdj\b|limo|delivery"


def shop_name(raw):
    """What would be on the sign: no company's suffix, no branch, nothing too long to letter"""
    n = html.unescape(raw).replace("\u200b", "").strip()
    n = re.sub(r"[\U0001F000-\U0001FFFF\u2600-\u27BF\uFE0F]", "", n)
    n = re.split(r"\s+(?:[-–—|:•]|d\.?b\.?a\.?)\s+|\s*[(\[/]|\s+@\s*|,\s", n)[0]
    n = re.sub(r"[\s,]+(?:l\.?l\.?c|inc|corp|co|ltd|incorporated|corporation|company)\.?$", "", n, flags=re.I)
    n = re.sub(r"\s+(?:in |of )?(?:san francisco|sf|s\.f\.)(?:,? ca)?$", "", n, flags=re.I) if len(n) > 14 else n
    n = re.split(r"\s+at\s+(?:the\s+)?[A-Z]", n)[0] if len(n) > 18 else n
    n = re.sub(r"\s+", " ", n).strip(" .,-–&")
    if not 2 <= len(n) <= 30 or re.search(r"www\.|\.com|\.net|http|\bapt\b|\d{5}|closed|\btest\b|unknown|vacant|for lease|\?\?|\batm\b|donation|stylist|hair by|\bby [A-Z]|\bpop.?up\b|catering|wholesale", n, re.I):
        return None
    if n.isupper() and len(n) > 5:
        n = " ".join(w if len(w) <= 2 or not re.search(r"[AEIOUY]", w) else w.capitalize() for w in n.split(" "))
    return n[0].upper() + n[1:]


def shop_of(x):
    """[kind, name, how sure] for a shop that would have its name over the door, or None"""
    kind = TRADES.get(x["basic_category"])
    raw = NAME(x)
    if not kind or not raw or x.get("operating_status") in ("permanently_closed", "temporarily_closed") or (x["confidence"] or 0) < 0.75:
        return None
    if not any(s["dataset"] in ("meta", "Foursquare", "Microsoft", "AllThePlaces", "Uberall", "PinMeTo") for s in x["sources"]):
        return None
    street = ((x["addresses"] or [{}])[0] or {}).get("freeform") or ""
    if not re.match(r"\d", street) or re.search(r"\b(?:apt|unit|rm|room|fl|floor)\b|#", street, re.I):
        return None
    name = shop_name(raw)
    if not name:
        return None
    if re.search(AT_HOME, f"{name} {raw}", re.I) and not x.get("brand"):
        return None
    tax = (x.get("taxonomy") or {}).get("primary") or ""
    said = f"{name} {raw} {tax}".lower()
    if kind in MUST_SAY and not re.search(MUST_SAY[kind], said if kind != "salon" else f"{name} {raw}".lower()):
        return None
    for want, instead in ((r"bakery|bakeshop|patisserie|pastr|donut|doughnut|bagel", "bakery"), (r"florist|flower|floral", "flower"), (r"liquor|wine|spirits", "liquor"), (r"hardware|paint|lumber|plumb|\bace\b", "hardware")):
        if kind in ("market", "gift", "home", "cafe", "food", "shop") and re.search(want, said) and not (kind == "food" and instead == "liquor"):
            kind = instead
    sure = x["confidence"] + (0.3 if x.get("brand") else 0) + (0.1 if x.get("operating_status") == "open" else 0) + (0.05 if x.get("websites") else 0)
    return [KINDS.index(kind), name, round(sure, 2)]



def fetch(loc, raw):
    """Each table's rows round the region, kept as Parquet"""
    b = loc["bbox"]
    s3 = fs.S3FileSystem(anonymous=True, region="us-west-2", proxy_options=os.environ.get("HTTPS_PROXY"))
    f = pc.field
    where = (f("bbox", "xmin") < b["east"] + PAD) & (f("bbox", "xmax") > b["west"] - PAD) & (f("bbox", "ymin") < b["north"] + PAD) & (f("bbox", "ymax") > b["south"] - PAD)

    def one(name):
        out = raw / f"{name}.parquet"
        if out.exists():
            return
        t = ds.dataset(f"overturemaps-us-west-2/release/{RELEASE}/{TABLES[name]}", filesystem=s3, format="parquet").to_table(filter=where)
        pq.write_table(t, out)
        print(f"  {name}: {t.num_rows}", flush=True)

    with ThreadPoolExecutor(4) as ex:
        list(ex.map(one, TABLES))


def osm_tiles(loc):
    """The same tiles as geo.mjs's osmTiles"""
    d_lat = loc.get("osmTile", 0.04)
    d_lon = d_lat * 1.25
    b = loc["bbox"]
    s, w, n, e = b["south"], b["west"], b["north"], b["east"]
    rows = max(1, math.ceil((n - s) / d_lat - 1e-9))
    cols = max(1, math.ceil((e - w) / d_lon - 1e-9))
    return [(f"{r}_{c}", box(w + (e - w) * c / cols, s + (n - s) * r / rows, w + (e - w) * (c + 1) / cols, s + (n - s) * (r + 1) / rows)) for r in range(rows) for c in range(cols)]


NAME = lambda x: (x["names"] or {}).get("primary") if x.get("names") else None
num = lambda v: None if v is None else f"{v:.2f}".rstrip("0").rstrip(".")


def building_tags(x):
    cls, sub = x.get("class"), x.get("subtype")
    t = {"building": cls or {"residential": "residential", "commercial": "commercial", "industrial": "industrial", "education": "school", "religious": "church", "civic": "civic", "medical": "hospital", "entertainment": "civic", "service": "service", "transportation": "public", "outbuilding": "shed", "agricultural": "shed"}.get(sub, "yes")}
    if cls in ("parking",):
        t["amenity"] = "parking"
    return t


def shape_tags(x, t):
    for k, v in (("height", num(x.get("height"))), ("min_height", num(x.get("min_height"))), ("building:levels", num(x.get("num_floors"))), ("building:min_level", num(x.get("min_floor"))), ("roof:shape", x.get("roof_shape")), ("roof:height", num(x.get("roof_height"))), ("building:colour", x.get("facade_color")), ("roof:colour", x.get("roof_color")), ("building:material", x.get("facade_material")), ("name", NAME(x))):
        if v:
            t[k] = v
    return t


# Overture's classes for land and its use, back in OpenStreetMap's tags
LAND = {
    "grass": ("landuse", "grass"), "wood": ("natural", "wood"), "forest": ("landuse", "forest"), "scrub": ("natural", "scrub"), "shrubbery": ("natural", "scrub"), "heath": ("natural", "heath"),
    "grassland": ("natural", "grassland"), "beach": ("natural", "beach"), "sand": ("natural", "sand"), "wetland": ("natural", "wetland"), "bare_rock": ("natural", "bare_rock"), "shingle": ("natural", "shingle"),
    "rock": ("natural", "bare_rock"), "scree": ("natural", "bare_rock"), "tree_row": ("natural", "tree_row"), "tree": ("natural", "tree"),
}
USE = {
    "garden": ("leisure", "garden"), "pitch": ("leisure", "pitch"), "grass": ("landuse", "grass"), "bunker": ("golf", "bunker"), "tee": ("golf", "tee"), "green": ("golf", "green"), "fairway": ("golf", "fairway"), "rough": ("golf", "rough"),
    "residential": ("landuse", "residential"), "park": ("leisure", "park"), "playground": ("leisure", "playground"), "retail": ("landuse", "retail"), "school": ("amenity", "school"), "industrial": ("landuse", "industrial"),
    "commercial": ("landuse", "commercial"), "track": ("leisure", "track"), "dog_park": ("leisure", "dog_park"), "recreation_ground": ("landuse", "recreation_ground"), "university": ("amenity", "university"), "college": ("amenity", "college"),
    "kindergarten": ("amenity", "kindergarten"), "meadow": ("landuse", "meadow"), "allotments": ("landuse", "allotments"), "railway": ("landuse", "railway"), "stadium": ("leisure", "stadium"), "golf_course": ("leisure", "golf_course"),
    "driving_range": ("leisure", "golf_course"), "cemetery": ("landuse", "cemetery"), "grave_yard": ("landuse", "cemetery"), "village_green": ("landuse", "village_green"), "nature_reserve": ("leisure", "nature_reserve"),
    "flowerbed": ("leisure", "garden"), "plaza": ("place", "square"), "pedestrian": ("highway_area", "pedestrian"), "brownfield": ("landuse", "brownfield"), "construction": ("landuse", "construction"),
}


def main():
    ident = sys.argv[1]
    loc = json.loads((HERE / "locations" / f"{ident}.json").read_text())
    raw = HERE / "cache" / ident / "overture"
    raw.mkdir(parents=True, exist_ok=True)
    t0 = time.time()
    fetch(loc, raw)
    b = loc["bbox"]
    region = box(b["west"] - PAD, b["south"] - PAD, b["east"] + PAD, b["north"] + PAD)

    ids = {}  # a point's place (1e-7 of a degree) to its node id: two ways that meet share the node
    nodes = []

    def node(lon, lat):
        k = (round(lat * 1e7), round(lon * 1e7))
        i = ids.get(k)
        if i is None:
            ids[k] = i = len(nodes) + 1
            nodes.append((k[0] / 1e7, k[1] / 1e7))
        return i

    ways, rels, trees = [], [], []  # (bounds, element)

    def way(coords, tags, bounds):
        el = {"type": "way", "id": len(ways) + 1, "nodes": [node(x, y) for x, y, *_ in coords]}
        if tags:
            el["tags"] = tags
        ways.append((bounds, el))
        return el["id"]

    def area(g, tags):
        if g.is_empty:
            return
        for p in g.geoms if hasattr(g, "geoms") else [g]:
            if p.geom_type != "Polygon":
                continue
            if not p.interiors:
                way(p.exterior.coords, tags, p.bounds)
                continue
            members = [{"type": "way", "ref": way(p.exterior.coords, None, p.bounds), "role": "outer"}]
            members += [{"type": "way", "ref": way(r.coords, None, p.bounds), "role": "inner"} for r in p.interiors]
            rels.append((p.bounds, {"type": "relation", "id": len(rels) + 1, "tags": {"type": "multipolygon", **tags}, "members": members}))

    rows = lambda n: pq.read_table(raw / f"{n}.parquet").to_pylist()
    geom = lambda x: shapely.from_wkb(x["geometry"])

    trade = []
    for x in rows("place"):
        kind = 1 if x["basic_category"] in SHOPFRONT else 2 if x["basic_category"] in OFFICES else 3 if x["basic_category"] in ("hotel", "lodging") else 0
        if kind and x["confidence"] >= 0.65 and x.get("operating_status") != "permanently_closed":
            g = geom(x)
            trade.append([round(g.x, 6), round(g.y, 6), kind])
    (HERE / "cache" / ident / "trade.json").write_text(json.dumps(trade, separators=(",", ":")))
    # the shops by name: [lon, lat, kind, name, how sure], surest first
    shops = []
    for x in rows("place"):
        s = shop_of(x)
        if s:
            g = geom(x)
            shops.append([round(g.x, 6), round(g.y, 6), *s])
    shops.sort(key=lambda s: (-s[4], s[3], s[0]))
    (HERE / "cache" / ident / "shops.json").write_text(json.dumps(shops, separators=(",", ":"), ensure_ascii=False))
    print(f"  {len(shops)} shops with a name over the door", flush=True)

    for x in rows("building"):
        if x.get("is_underground"):
            continue
        t = shape_tags(x, building_tags(x))
        if x.get("has_parts"):
            t["has_parts"] = "yes"
        t["oid"] = x["id"]
        area(geom(x), t)
    for x in rows("building_part"):
        if x.get("is_underground"):
            continue
        area(geom(x), shape_tags(x, {"building:part": "yes", "of": x["building_id"]}))

    for x in rows("segment"):
        if x["subtype"] not in ("road", "rail"):
            continue
        g = geom(x)
        cls, sub = x["class"], x["subclass"]
        if x["subtype"] == "rail":
            t = {"railway": cls or "rail"}
        else:
            if cls in (None, "unknown"):
                continue
            t = {"highway": cls + ("_link" if sub == "link" else "")}
            if sub in ("sidewalk", "crosswalk", "cycle_crossing"):
                t["footway"] = "sidewalk" if sub == "sidewalk" else "crossing"
            elif sub in ("driveway", "parking_aisle", "alley"):
                t["service"] = sub
        if NAME(x):
            t["name"] = NAME(x)
        for a in x.get("access_restrictions") or []:
            w = a.get("when") or {}
            if a["access_type"] == "denied" and w.get("heading") == "backward" and not w.get("mode"):
                t["oneway"] = "yes"
        # a segment can be a bridge or in a tunnel for part of its length: it's cut there, as OpenStreetMap's ways are
        cuts = {0.0, 1.0}
        spans = []
        for f in x.get("road_flags") or []:
            for v in f["values"] or []:
                if v in ("is_bridge", "is_tunnel", "is_covered"):
                    s = f["between"] or [0.0, 1.0]
                    spans.append((v, *s))
                    cuts.update(s)
        for f in x.get("rail_flags") or []:
            for v in f["values"] or []:
                if v in ("is_bridge", "is_tunnel"):
                    s = f["between"] or [0.0, 1.0]
                    spans.append((v, *s))
                    cuts.update(s)
        levels = [(r["value"], *(r["between"] or [0.0, 1.0])) for r in x.get("level_rules") or []]
        cuts = sorted(cuts)
        for c0, c1 in zip(cuts, cuts[1:]):
            if c1 - c0 < 1e-7:
                continue
            mid = (c0 + c1) / 2
            part = g if c0 == 0 and c1 == 1 else substring(g, c0, c1, normalized=True)
            if part.geom_type != "LineString":
                continue
            u = dict(t)
            for v, s0, s1 in spans:
                if s0 <= mid <= s1:
                    u["bridge" if v == "is_bridge" else "tunnel"] = "yes"
            for v, s0, s1 in levels:
                if s0 <= mid <= s1 and v:
                    u["layer"] = str(v)
            way(part.coords, u, part.bounds)

    for table, names in (("land", LAND), ("land_use", USE)):
        for x in rows(table):
            t = names.get(x["class"])
            g = geom(x)
            if not t:
                continue
            tags = {**dict(x.get("source_tags") or []), t[0]: t[1]}
            tags = {k: v for k, v in tags.items() if k in ("sport", "leaf_type", "golf", "leaf_cycle", "species", "height", "genus") or k == t[0]}
            if NAME(x):
                tags["name"] = NAME(x)
            if g.geom_type == "Point":
                if x["class"] == "tree":
                    trees.append((g.x, g.y, tags))
            elif g.geom_type.endswith("LineString"):
                for l in getattr(g, "geoms", [g]):
                    if x["class"] in ("tree_row", "track"):
                        way(l.coords, tags, l.bounds)
            else:
                area(g, tags)

    # the sea and the bay come as shapes hundreds of kilometres round: only what lies here
    for x in rows("water"):
        g = geom(x)
        if "Polygon" not in g.geom_type:
            continue
        g = shapely.make_valid(g).intersection(region)
        cls = x["class"]
        if cls == "swimming_pool":
            tags = {"leisure": "swimming_pool"}
        elif cls == "wastewater":
            continue
        else:
            tags = {"natural": "water", "water": cls if x["subtype"] != "ocean" else "ocean"}
            if cls == "bay":
                tags["water"] = "bay"
        if NAME(x):
            tags["name"] = NAME(x)
        area(g, tags)

    for x in rows("infrastructure"):
        g = geom(x)
        cls = x["class"]
        if cls == "pier":
            tags = {"man_made": "pier"}
        elif cls == "breakwater":
            tags = {"man_made": "breakwater"}
        elif cls == "parking":
            tags = {"amenity": "parking"}
        else:
            continue
        st = dict(x.get("source_tags") or [])
        if cls == "parking" and st.get("parking") in ("underground", "multi-storey", "rooftop", "street_side", "lane"):
            continue
        if NAME(x):
            tags["name"] = NAME(x)
        if "Polygon" in g.geom_type:
            area(g, tags)
        elif g.geom_type == "LineString" and cls == "pier":
            way(g.coords, {**tags, "width": st.get("width", "")}, g.bounds)

    out = HERE / "cache" / ident / "osm"
    out.mkdir(parents=True, exist_ok=True)
    tiles = osm_tiles(loc)
    by_id = {el["id"]: el for _, el in ways}
    total = 0
    for key, tb in tiles:
        x0, y0, x1, y1 = tb.bounds
        hit = lambda b: b[0] <= x1 and b[2] >= x0 and b[1] <= y1 and b[3] >= y0
        want = {el["id"] for bd, el in ways if el.get("tags") and hit(bd)}
        r = [el for bd, el in rels if hit(bd)]
        for el in r:
            want.update(m["ref"] for m in el["members"])
        els = [by_id[i] for i in sorted(want)]
        used = sorted({n for el in els for n in el["nodes"]})
        els += [{"type": "node", "id": n, "lat": nodes[n - 1][0], "lon": nodes[n - 1][1]} for n in used]
        els += [{"type": "node", "id": 10**9 + i, "lat": y, "lon": x, "tags": t} for i, (x, y, t) in enumerate(trees) if x0 <= x < x1 and y0 <= y < y1]
        text = json.dumps({"elements": els + r}, separators=(",", ":"))
        (out / f"{key}.json").write_text(text)
        total += len(text)
    print(f"{ident}: {len(tiles)} tiles, {len(ways)} ways, {len(rels)} relations, {len(trees)} trees, {total / 1e6:.0f} MB, in {time.time() - t0:.0f}s")


if __name__ == "__main__":
    main()
