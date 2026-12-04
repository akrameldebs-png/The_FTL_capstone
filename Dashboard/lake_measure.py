#!/usr/bin/env python3
"""Estimate Euphrates Lake open-water area directly from Sentinel-2 L2A pixels.

This produces an image-derived estimate, not an official or exact measurement.
The OSM reservoir outline is used only as an analysis domain; water pixels are
classified from B03/B11 reflectance (MNDWI) after masking SCL clouds/shadows.
"""
from __future__ import annotations

import base64
import datetime as dt
import io
import json
import math
import sys
import warnings
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Any

import numpy as np
import rasterio
import requests
from PIL import Image
from rasterio.enums import Resampling
from rasterio.features import bounds as geometry_bounds
from rasterio.features import geometry_mask
from rasterio.transform import from_origin
from rasterio.warp import reproject, transform_geom
from rasterio.windows import from_bounds

STAC_SEARCH = "https://earth-search.aws.element84.com/v1/search"
TARGET_CRS = "EPSG:32637"
PIXEL_M = 20
MNDWI_THRESHOLD = 0.0
MAX_HISTORY_DAYS = 8

ROOT = Path(__file__).resolve().parent
MASK_PATH = ROOT / "site" / "data" / "lake_assad_analysis_mask.geojson"


def emit_error(code: str, message: str) -> None:
    print(json.dumps({"error": code, "message": message}, ensure_ascii=False))


def get_mask_geometries() -> tuple[dict[str, Any], dict[str, Any]]:
    with MASK_PATH.open(encoding="utf-8") as f:
        collection = json.load(f)
    features = collection.get("features", [])
    by_role = {item.get("properties", {}).get("role"): item["geometry"] for item in features}
    outline = by_role.get("reference_outline")
    analysis = by_role.get("analysis_buffer")
    if not outline or not analysis:
        raise RuntimeError("تحقق من ملف حدّ التحليل المكاني لبحيرة الفرات")
    return outline, analysis


def bbox_wgs84(geometry: dict[str, Any]) -> list[float]:
    return list(geometry_bounds(geometry))


def stac_search(start: dt.date, end: dt.date, bbox: list[float]) -> list[dict[str, Any]]:
    payload = {
        "collections": ["sentinel-2-c1-l2a"],
        "bbox": bbox,
        "datetime": f"{start.isoformat()}T00:00:00Z/{end.isoformat()}T23:59:59Z",
        "limit": 250,
    }
    response = requests.post(STAC_SEARCH, json=payload, timeout=40)
    response.raise_for_status()
    return response.json().get("features", [])


def group_scenes(features: list[dict[str, Any]], bbox: list[float]) -> list[dict[str, Any]]:
    groups: dict[str, list[dict[str, Any]]] = {}
    for feature in features:
        props = feature.get("properties", {})
        tile = props.get("s2:mgrs_tile") or f"{props.get('mgrs:utm_zone', '')}{props.get('mgrs:latitude_band', '')}{props.get('mgrs:grid_square', '')}"
        if tile not in {"37SDV", "37SDA"}:
            continue
        item_bbox = feature.get("bbox")
        if not item_bbox:
            continue
        if item_bbox[0] > bbox[2] or item_bbox[2] < bbox[0] or item_bbox[1] > bbox[3] or item_bbox[3] < bbox[1]:
            continue
        group_id = props.get("s2:datatake_id") or feature.get("id", "").split("_T37")[0]
        groups.setdefault(group_id, []).append(feature)

    scenes = []
    for group_id, items in groups.items():
        props = items[0].get("properties", {})
        timestamp = props.get("datetime")
        if not timestamp:
            continue
        acquired = dt.datetime.fromisoformat(timestamp.replace("Z", "+00:00")).date()
        by_tile = {}
        for item in items:
            p = item.get("properties", {})
            tile = p.get("s2:mgrs_tile") or f"{p.get('mgrs:utm_zone', '')}{p.get('mgrs:latitude_band', '')}{p.get('mgrs:grid_square', '')}"
            by_tile[tile] = item
        tile_ids = set(by_tile)
        # Euphrates Lake crosses the 37SDV/37SDA tile edge; require both tiles so
        # the image-derived estimate covers the full analysis outline.
        if not {"37SDV", "37SDA"}.issubset(tile_ids):
            continue
        clouds = [float(item.get("properties", {}).get("eo:cloud_cover", 100.0)) for item in items]
        scenes.append({
            "group": group_id,
            "date": acquired,
            "items": by_tile,
            "cloud_cover": sum(clouds) / len(clouds),
            "platform": props.get("platform", "Sentinel-2"),
            "scene_id": ", ".join(item.get("id", "") for item in items),
        })
    return scenes


def choose_scene(date_arg: str, outline_wgs84: dict[str, Any]) -> tuple[list[dict[str, Any]] | None, str | None, int | None]:
    bbox = bbox_wgs84(outline_wgs84)
    today = dt.datetime.now(dt.timezone.utc).date()
    if date_arg == "latest":
        start, end, target = today - dt.timedelta(days=90), today, None
    else:
        try:
            target = dt.date.fromisoformat(date_arg)
        except ValueError:
            return None, "bad_date", None
        if target < dt.date(2015, 7, 1) or target > today:
            return None, "date_out_of_range", None
        start = target - dt.timedelta(days=MAX_HISTORY_DAYS)
        end = target + dt.timedelta(days=MAX_HISTORY_DAYS)
        if end > today:
            end = today

    features = stac_search(start, end, bbox)
    scenes = group_scenes(features, bbox)
    if not scenes:
        return None, "no_scene", None

    if target is None:
        # Tile-wide cloudiness is not a reliable proxy for the lake itself.
        # Inspect local clear coverage in strict newest-first order instead.
        scenes.sort(key=lambda scene: (scene["date"], -scene["cloud_cover"]), reverse=True)
        return scenes, None, None

    scenes = [scene for scene in scenes if abs((scene["date"] - target).days) <= MAX_HISTORY_DAYS]
    if not scenes:
        return None, "no_scene", None
    scenes.sort(key=lambda scene: (abs((scene["date"] - target).days), scene["cloud_cover"], -scene["date"].toordinal()))
    return scenes, None, (scenes[0]["date"] - target).days


def reflectance_offsets(item: dict[str, Any]) -> dict[str, float]:
    """Read each granule's actual BOA offsets; older baselines have none."""
    href = item.get("assets", {}).get("product_metadata", {}).get("href")
    if not href:
        raise RuntimeError("لا تتوفر بيانات الإزاحة الإشعاعية للمشهد")
    response = requests.get(href, timeout=30)
    response.raise_for_status()
    root = ET.fromstring(response.content)
    offsets = {}
    for element in root.iter():
        if element.tag.split("}")[-1] == "BOA_ADD_OFFSET":
            offsets[element.attrib.get("band_id")] = float(element.text or "0")
    baseline = float(item.get("properties", {}).get("s2:processing_baseline", "0"))
    if baseline >= 4.0 and not {"1", "2", "3", "11"}.issubset(offsets):
        raise RuntimeError("بيانات إزاحة Sentinel-2 غير مكتملة؛ لا يمكن المقارنة بأمان")
    return {
        "blue": offsets.get("1", 0.0),
        "green": offsets.get("2", 0.0),
        "red": offsets.get("3", 0.0),
        "swir": offsets.get("11", 0.0),
    }


def reproject_asset(item: dict[str, Any], asset_key: str, shape: tuple[int, int], transform, dtype, resampling) -> np.ndarray:
    asset = item.get("assets", {}).get(asset_key)
    if not asset or not asset.get("href"):
        raise RuntimeError(f"الحزمة لا تحتوي على النطاق {asset_key}")
    href = asset["href"]
    destination = np.zeros(shape, dtype=dtype)
    with rasterio.Env(GDAL_HTTP_MAX_RETRY="2", GDAL_HTTP_RETRY_DELAY="1", GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", VSI_CACHE="TRUE"):
        with rasterio.open(href) as source:
            if source.crs and source.crs.to_string() == TARGET_CRS:
                # Sentinel-2 tiles and this 20 m grid share UTM zone 37N.
                # Read only their intersection with the lake, not the full tile.
                left, top = transform.c, transform.f
                x0 = max(0, int(math.ceil((source.bounds.left - left) / PIXEL_M)))
                x1 = min(shape[1], int(math.floor((source.bounds.right - left) / PIXEL_M)))
                y0 = max(0, int(math.ceil((top - source.bounds.top) / PIXEL_M)))
                y1 = min(shape[0], int(math.floor((top - source.bounds.bottom) / PIXEL_M)))
                if x1 > x0 and y1 > y0:
                    window = from_bounds(left + x0 * PIXEL_M, top - y1 * PIXEL_M,
                                         left + x1 * PIXEL_M, top - y0 * PIXEL_M, source.transform)
                    destination[y0:y1, x0:x1] = source.read(1, window=window, out_shape=(y1-y0, x1-x0), resampling=resampling)
                return destination
            reproject(
                source=rasterio.band(source, 1),
                destination=destination,
                src_transform=source.transform,
                src_crs=source.crs,
                src_nodata=source.nodata if source.nodata is not None else 0,
                dst_transform=transform,
                dst_crs=TARGET_CRS,
                dst_nodata=0,
                resampling=resampling,
                num_threads=2,
            )
    return destination


def read_scene(scene: dict[str, Any], outline: dict[str, Any], analysis: dict[str, Any]) -> dict[str, Any]:
    outline = transform_geom("EPSG:4326", TARGET_CRS, outline)
    analysis = transform_geom("EPSG:4326", TARGET_CRS, analysis)
    left, bottom, right, top = geometry_bounds(analysis)
    left = math.floor(left / PIXEL_M) * PIXEL_M
    top = math.ceil(top / PIXEL_M) * PIXEL_M
    width = int(math.ceil((right - left) / PIXEL_M))
    height = int(math.ceil((top - bottom) / PIXEL_M))
    transform = from_origin(left, top, PIXEL_M, PIXEL_M)
    shape = (height, width)

    analysis_mask = geometry_mask([analysis], out_shape=shape, transform=transform, invert=True)
    lake_outline_mask = geometry_mask([outline], out_shape=shape, transform=transform, invert=True)

    # The band values are mosaicked into one local UTM grid. The two Sentinel-2
    # granules overlap near their edge; a valid pixel is used only once.
    bands = {
        "red": np.zeros(shape, dtype=np.uint16),
        "green": np.zeros(shape, dtype=np.uint16),
        "blue": np.zeros(shape, dtype=np.uint16),
        "swir": np.zeros(shape, dtype=np.uint16),
        "scl": np.zeros(shape, dtype=np.uint8),
    }
    asset_keys = {"red": "red", "green": "green", "blue": "blue", "swir": "swir16", "scl": "scl"}
    resamplers = {"red": Resampling.average, "green": Resampling.average, "blue": Resampling.average,
                  "swir": Resampling.average, "scl": Resampling.nearest}
    offset_arrays = {name: np.zeros(shape, dtype=np.float32) for name in ("red", "green", "blue", "swir")}

    for tile in ("37SDV", "37SDA"):
        item = scene["items"].get(tile)
        if item is None:
            raise RuntimeError(f"مشهد Sentinel-2 لا يغطي البلاطة {tile}")
        offsets = reflectance_offsets(item)
        for name, asset_key in asset_keys.items():
            source = reproject_asset(item, asset_key, shape, transform, bands[name].dtype, resamplers[name])
            fill = (bands[name] == 0) & (source != 0)
            bands[name][fill] = source[fill]
            if name in offset_arrays:
                offset_arrays[name][fill] = offsets[name]

    green = bands["green"].astype(np.float32) + offset_arrays["green"]
    swir = bands["swir"].astype(np.float32) + offset_arrays["swir"]
    denominator = green + swir
    mndwi = np.divide(green - swir, denominator, out=np.full(shape, np.nan, dtype=np.float32), where=denominator > 10)
    scl = bands["scl"]
    # SCL 7 is unclassified; do not assume those pixels are clear.
    clear_scl = np.isin(scl, [4, 5, 6])
    valid = (bands["green"] > 0) & (bands["swir"] > 0) & (denominator > 10)
    clear = analysis_mask & clear_scl & valid
    cloudy = analysis_mask & np.isin(scl, [3, 8, 9, 10, 11])
    clear_pct = (100.0 * np.count_nonzero(lake_outline_mask & clear_scl & valid) / max(1, np.count_nonzero(lake_outline_mask)))
    cloud_pct = (100.0 * np.count_nonzero(lake_outline_mask & cloudy) / max(1, np.count_nonzero(lake_outline_mask)))

    # Count only water pixels inside the lake outline; the outer buffer is
    # retained solely to provide visual context in the satellite preview.
    lake_clear = clear & lake_outline_mask
    water = lake_clear & (mndwi > MNDWI_THRESHOLD)
    water_low = lake_clear & (mndwi > 0.05)
    water_high = lake_clear & (mndwi > -0.05)
    pixel_area_km2 = (PIXEL_M * PIXEL_M) / 1_000_000
    area = float(np.count_nonzero(water) * pixel_area_km2)
    lower = float(np.count_nonzero(water_low) * pixel_area_km2)
    upper = float(np.count_nonzero(water_high) * pixel_area_km2)
    uncertainty_pct = (100.0 * (upper - lower) / max(area, pixel_area_km2))

    # A numeric value is withheld when cloud/shadow/no-data masks leave too
    # little of the reference reservoir outline observable.
    reportable = clear_pct >= 90.0 and np.count_nonzero(lake_clear) > 0
    if not reportable:
        area_value = None
        lower_value = None
        upper_value = None
    else:
        area_value = round(area, 2)
        lower_value = round(lower, 2)
        upper_value = round(upper, 2)

    if clear_pct >= 90 and uncertainty_pct <= 25:
        quality = "جيدة نسبياً"
    elif clear_pct >= 75 and uncertainty_pct <= 60:
        quality = "متوسطة"
    else:
        quality = "منخفضة؛ راجع السحب وقناع الماء"

    # Display an actual natural-colour Sentinel-2 composite (B04/B03/B02),
    # rather than a grayscale single-band rendering. Cyan marks pixels counted
    # as water; the full rectangular scene crop remains visible for context.
    rgb_channels = []
    preview_valid = analysis_mask & clear_scl & valid
    for name in ("red", "green", "blue"):
        channel = bands[name].astype(np.float32) + offset_arrays[name]
        sample = channel[preview_valid]
        sample = sample[:: max(1, len(sample) // 100_000)] if len(sample) else channel[channel > 0]
        if len(sample):
            lo, hi = np.percentile(sample, [2, 98])
        else:
            lo, hi = 0, 8000
        hi = max(float(hi), float(lo) + 1)
        intensity = np.clip((channel - lo) / (hi - lo), 0, 1) ** 0.9
        rgb_channels.append((intensity * 255).astype(np.uint8))
    rgb = np.stack(rgb_channels, axis=2)
    no_visible_data = (bands["red"] == 0) | (bands["green"] == 0) | (bands["blue"] == 0)
    rgb[no_visible_data] = np.array([24, 38, 41], dtype=np.uint8)
    if np.any(water):
        rgb[water] = ((rgb[water].astype(np.uint16) * 3 + np.array([42, 205, 194], dtype=np.uint16)) // 4).astype(np.uint8)

    image = Image.fromarray(rgb, mode="RGB")
    image.thumbnail((900, 760), Image.Resampling.LANCZOS)
    buffer = io.BytesIO()
    image.save(buffer, format="PNG", optimize=True)
    preview = "data:image/png;base64," + base64.b64encode(buffer.getvalue()).decode("ascii")

    return {
        "areaKm2": area_value,
        "thresholdSensitivityRangeKm2": [lower_value, upper_value] if reportable else None,
        "thresholdSensitivityPct": round(uncertainty_pct, 1),
        "clearPct": round(clear_pct, 1),
        "cloudPct": round(cloud_pct, 1),
        "quality": quality,
        "threshold": MNDWI_THRESHOLD,
        "pixelResolutionM": PIXEL_M,
        "clearPixelCount": int(np.count_nonzero(clear)),
        "waterPixelCount": int(np.count_nonzero(water)),
        "preview": preview,
    }


def main() -> None:
    date_arg = sys.argv[1] if len(sys.argv) > 1 else "latest"
    try:
        outline, analysis = get_mask_geometries()
        scenes, error, offset = choose_scene(date_arg, outline)
        if error:
            messages = {
                "no_scene": ("لا توجد صورة Sentinel-2 تغطي المنطقة في آخر 90 يوماً." if date_arg == "latest" else "لا توجد صورة Sentinel-2 تغطي المنطقة في التاريخ المحدد أو ضمن ±8 أيام؛ جرّب تاريخاً آخر."),
                "bad_date": "التاريخ غير صالح.",
                "date_out_of_range": "اختر تاريخاً بين يوليو 2015 واليوم؛ توفر صور L2A للبحيرة يختلف حسب التغطية الفعلية.",
            }
            emit_error(error, messages.get(error, "تعذر العثور على مشهد فضائي."))
            return
        # Always render the newest actual acquisition, even when clouds make
        # its water-area estimate unreportable. Separately find the newest
        # scene with enough clear pixels to support an area estimate.
        latest_image = None
        scene = scenes[0]
        result = read_scene(scene, outline, analysis)
        if date_arg == "latest":
            latest_scene, latest_result = scene, result
            if result["areaKm2"] is None:
                for candidate in scenes[1:]:
                    candidate_result = read_scene(candidate, outline, analysis)
                    if candidate_result["areaKm2"] is not None:
                        scene, result = candidate, candidate_result
                        break
            latest_image = {
                "sceneDate": latest_scene["date"].isoformat(),
                "sceneId": latest_scene["scene_id"],
                "platform": latest_scene["platform"],
                "sceneCloudCoverPct": round(latest_scene["cloud_cover"], 1),
                "clearPct": latest_result["clearPct"],
                "cloudPct": latest_result["cloudPct"],
                "quality": latest_result["quality"],
            }
            if latest_scene["date"] != scene["date"]:
                latest_image["preview"] = latest_result["preview"]
        elif result["areaKm2"] is None and len(scenes) > 1:
            # A user-selected date is a search target, not a demand to measure
            # a cloudy acquisition. Try nearby scenes in closest-date order;
            # if none is measurable, keep the nearest image and withhold area.
            target_date = dt.date.fromisoformat(date_arg)
            for candidate in scenes[1:]:
                candidate_result = read_scene(candidate, outline, analysis)
                if candidate_result["areaKm2"] is not None:
                    scene, result = candidate, candidate_result
                    break
            offset = (scene["date"] - target_date).days
        date_used = scene["date"].isoformat()
        result.update({
            "requestedDate": None if date_arg == "latest" else date_arg,
            "sceneDate": date_used,
            "dateOffsetDays": offset,
            "sceneId": scene["scene_id"],
            "platform": scene["platform"],
            "sceneCloudCoverPct": round(scene["cloud_cover"], 1),
            "sensor": "Sentinel-2 MSI · Level-2A",
            "method": "MNDWI = (B03 − B11) / (B03 + B11) بعد تصحيح إزاحات الانعكاس؛ بكسلات 20 م؛ قناع SCL؛ العتبة 0.00",
            "previewDescription": "مركّب ألوان طبيعية Sentinel-2 B04/B03/B02 من المشهد نفسه؛ اللون الفيروزي يحدد بكسلات الماء المصنفة داخل مضلع البحيرة.",
            "sourceUrl": "https://registry.opendata.aws/sentinel-2-l2a-cogs/",
            "isEstimate": True,
        })
        if latest_image is not None:
            result["latestImage"] = latest_image
        print(json.dumps(result, ensure_ascii=False, separators=(",", ":")))
    except Exception as exc:  # return a clear failure, never a substituted GWM value
        emit_error("analysis_error", f"تعذر تحليل صورة Sentinel-2: {str(exc)[:300]}")


if __name__ == "__main__":
    warnings.filterwarnings("ignore", category=RuntimeWarning)
    main()
