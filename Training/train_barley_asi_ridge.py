#!/usr/bin/env python3
"""Reproducible Syrian barley walk-forward evaluation for the selected ASI + Ridge model.

This version isolates the ASI April 1–10 + April 11–20 log-Ridge model from
barley_method_v2. It uses only the supplied national FAOSTAT outcome series
and Syrian GIEWS ASI predictors. It never uses target-year harvested area,
future outcomes, imputation, target deletion, or clipping.
"""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "data"
RESULTS = ROOT / "results"
OUTCOME_FILE = DATA / "faostat_barley_production.csv"
ASI_FILE = DATA / "giews_asi_syria_1984_2024.csv"
FIRST_YEAR, LAST_YEAR = 1982, 2024
FEATURE_FIRST_YEAR = 1984
PREDICTION_FIRST_YEAR = 1990
ALPHA = 0.1
FEATURES = ["asi_apr1_mean14", "asi_apr2_mean14"]
MODEL_ID = "asi_apr1_apr2_log_ridge"


def require(condition: bool, message: str) -> None:
    if not condition:
        raise ValueError(message)


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def load_frame() -> tuple[pd.DataFrame, dict]:
    """Read and validate FAOSTAT outcomes and April ASI governorate inputs."""
    y = pd.read_csv(OUTCOME_FILE)
    require(set(y.columns) == {"harvest_year", "production_t"},
            "Outcome file must contain only harvest_year and production_t.")
    y = y.sort_values("harvest_year").set_index("harvest_year")
    expected_years = list(range(FIRST_YEAR, LAST_YEAR + 1))
    require(y.index.astype(int).tolist() == expected_years,
            "FAOSTAT barley years must be exactly 1982–2024, without duplicates or gaps.")
    require(y["production_t"].notna().all(),
            "Missing target value; refusing imputation or deletion.")
    target = y["production_t"].to_numpy(float)
    require(np.isfinite(target).all(), "Non-finite target value.")
    require((target > 0).all(), "Non-positive target; no repair or clipping is allowed.")

    raw = pd.read_csv(ASI_FILE)
    required_columns = {"Year", "Month", "Dekad", "Land_Type", "ADM1_CODE", "Date", "Data"}
    require(required_columns.issubset(raw.columns),
            f"ASI file is missing required columns: {sorted(required_columns - set(raw.columns))}")
    a = raw[(raw["Year"].between(FEATURE_FIRST_YEAR, LAST_YEAR)) &
            (raw["Land_Type"] == "Crop Area") & (raw["Month"] == 4) &
            (raw["Dekad"].isin([1, 2]))].copy()
    require(not a.duplicated().any(), "Unexpected duplicate ASI records in April dekads.")

    feature_rows = []
    for year in range(FEATURE_FIRST_YEAR, LAST_YEAR + 1):
        group = a[a["Year"] == year]
        means: dict[int, float] = {}
        for dekad in (1, 2):
            q = group[group["Dekad"] == dekad]
            require(len(q) == 14 and q["ADM1_CODE"].nunique() == 14,
                    f"ASI {year}, April dekad {dekad}: expected exactly 14 distinct governorates.")
            require(q["Date"].nunique() == 1,
                    f"ASI {year}, April dekad {dekad}: inconsistent dates.")
            values = q["Data"].to_numpy(float)
            require(np.isfinite(values).all(),
                    f"ASI {year}, April dekad {dekad}: non-finite indicator.")
            # Simple average across 14 administrative units; not barley-area weighted.
            means[dekad] = float(values.mean())
        feature_rows.append({"harvest_year": year,
                             "asi_apr1_mean14": means[1],
                             "asi_apr2_mean14": means[2]})

    features = pd.DataFrame(feature_rows).set_index("harvest_year")
    frame = y.join(features, how="left").sort_index()
    require(frame.loc[FEATURE_FIRST_YEAR:LAST_YEAR, FEATURES].notna().all().all(),
            "Missing ASI feature; refusing imputation or silent deletion.")
    meta = {
        "model_id": MODEL_ID,
        "model_label": "ASI April 1–10 and April 11–20 (log-target Ridge)",
        "alpha": ALPHA,
        "outcome_source": "Supplied Syrian national FAOSTAT barley production series only",
        "outcome_years": f"{FIRST_YEAR}-{LAST_YEAR}",
        "features": FEATURES,
        "feature_years": f"{FEATURE_FIRST_YEAR}-{LAST_YEAR}",
        "asi_definition": "GIEWS Crop Area ASI; simple mean across 14 ADM1 units for each April dekad",
        "asi_barley_specific": False,
        "asi_area_weighted_by_barley_area": False,
        "target_year_harvested_area_used": False,
        "future_indicator_years_excluded": True,
        "no_imputation_or_target_repair": True,
        "files_sha256": {
            OUTCOME_FILE.name: sha256(OUTCOME_FILE),
            ASI_FILE.name: sha256(ASI_FILE),
        },
    }
    return frame, meta


def ridge_predict(train: pd.DataFrame, test_features: pd.Series,
                  alpha: float = ALPHA) -> float:
    """Fit standardized Ridge on log production using the supplied training fold."""
    x = train[FEATURES].to_numpy(float)
    xt = test_features[FEATURES].to_numpy(float).reshape(1, -1)
    y = np.log(train["production_t"].to_numpy(float))
    require(len(train) > 0, "Empty Ridge training fold.")
    require(np.isfinite(x).all() and np.isfinite(xt).all(), "Non-finite ASI feature.")
    require(np.isfinite(y).all(), "Non-finite log-production target.")
    xm = x.mean(axis=0)
    xs = x.std(axis=0)
    xs[xs == 0] = 1.0
    z = (x - xm) / xs
    zt = (xt - xm) / xs
    ym = float(y.mean())
    coef = np.linalg.solve(z.T @ z + alpha * np.eye(len(FEATURES)), z.T @ (y - ym))
    prediction = float(np.exp(ym + (zt @ coef).ravel()[0]))
    require(np.isfinite(prediction) and prediction > 0,
            "Model produced a non-positive/non-finite forecast; no clipping is allowed.")
    return prediction


def build_walk_forward(frame: pd.DataFrame) -> pd.DataFrame:
    """Create expanding-history predictions for 1990–2024, one year at a time."""
    rows = []
    for year in range(PREDICTION_FIRST_YEAR, LAST_YEAR + 1):
        train = frame.loc[(frame.index >= FEATURE_FIRST_YEAR) & (frame.index < year)]
        expected_train_years = list(range(FEATURE_FIRST_YEAR, year))
        require(train.index.astype(int).tolist() == expected_train_years,
                f"Training fold for {year} is not complete and chronological.")
        require(train[FEATURES + ["production_t"]].notna().all().all(),
                f"Missing historical model input before {year}.")
        test = frame.loc[year]
        require(test[FEATURES].notna().all(), f"Missing ASI input for target year {year}.")
        forecast = ridge_predict(train, test)
        actual = float(test["production_t"])
        signed_error = (forecast - actual) / actual * 100.0
        rows.append({
            "year": year,
            "actual_t": actual,
            "forecast_t": forecast,
            "signed_pct_error": signed_error,
            "absolute_pct_error": abs(signed_error),
            "within_20pct": bool(abs(signed_error) <= 20.0),
        })
    return pd.DataFrame(rows)


def score(part: pd.DataFrame) -> dict:
    actual = part["actual_t"].to_numpy(float)
    forecast = part["forecast_t"].to_numpy(float)
    require(len(actual) > 0 and len(actual) == len(forecast), "Empty or mismatched score arrays.")
    require(np.isfinite(actual).all() and np.isfinite(forecast).all(), "Non-finite score values.")
    require((actual > 0).all() and (forecast > 0).all(), "Non-positive score values.")
    ape = np.abs(forecast - actual) / actual
    return {
        "n": int(len(actual)),
        "within_20_count": int(np.sum(ape <= 0.20)),
        "within_20_rate_pct": float(100 * np.mean(ape <= 0.20)),
        "WAPE_pct": float(100 * np.sum(np.abs(forecast - actual)) / np.sum(actual)),
        "MAPE_pct": float(100 * np.mean(ape)),
        "signed_bias_pct": float(100 * np.sum(forecast - actual) / np.sum(actual)),
    }


def build_metrics(predictions: pd.DataFrame) -> pd.DataFrame:
    periods = (("walk_forward_1990_2001", 1990, 2001),
               ("walk_forward_2002_2024", 2002, 2024),
               ("recent_2017_2024", 2017, 2024))
    rows = []
    for name, low, high in periods:
        part = predictions[predictions["year"].between(low, high)]
        rows.append({"model": MODEL_ID, "period": name, **score(part)})
    return pd.DataFrame(rows)


def forecast_next_year(frame: pd.DataFrame, input_path: Path) -> pd.DataFrame:
    """Forecast the next unobserved production year from two supplied ASI means."""
    inputs = pd.read_csv(input_path)
    expected_columns = ["target_year", "asi_apr1_mean14", "asi_apr2_mean14"]
    require(inputs.columns.tolist() == expected_columns,
            f"Forecast input must have exactly these columns, in order: {expected_columns}")
    require(len(inputs) == 1, "Forecast input must contain exactly one row.")
    require(inputs.notna().all().all(), "Forecast input has missing values; no imputation is allowed.")
    year_value = float(inputs.loc[0, "target_year"])
    require(year_value.is_integer(), "target_year must be a whole year.")
    target_year = int(year_value)
    last_outcome_year = int(frame.index.max())
    require(target_year == last_outcome_year + 1,
            f"Only the next year ({last_outcome_year + 1}) can be forecast from the bundled outcome history.")
    x = inputs.loc[0, FEATURES].astype(float)
    require(np.isfinite(x.to_numpy(float)).all(), "Forecast ASI values must be finite.")
    train = frame.loc[(frame.index >= FEATURE_FIRST_YEAR) & (frame.index < target_year)]
    require(train.index.astype(int).tolist() == list(range(FEATURE_FIRST_YEAR, target_year)),
            "Forecast training history is incomplete; refusing silent deletion.")
    forecast = ridge_predict(train, x)
    return pd.DataFrame([{
        "target_year": target_year,
        "forecast_t": forecast,
        "asi_apr1_mean14": float(x["asi_apr1_mean14"]),
        "asi_apr2_mean14": float(x["asi_apr2_mean14"]),
        "training_outcome_years": f"{FEATURE_FIRST_YEAR}-{last_outcome_year}",
        "model": MODEL_ID,
    }])


def main() -> None:
    parser = argparse.ArgumentParser(description="Reproduce the Syrian barley ASI + Ridge model.")
    parser.add_argument("--forecast-input", type=Path,
                        help="Optional one-row CSV with next-year target_year and two ASI means.")
    args = parser.parse_args()

    frame, meta = load_frame()
    predictions = build_walk_forward(frame)
    metrics = build_metrics(predictions)
    RESULTS.mkdir(parents=True, exist_ok=True)
    predictions.to_csv(RESULTS / "walk_forward_predictions.csv", index=False)
    metrics.to_csv(RESULTS / "metrics.csv", index=False)
    (RESULTS / "run_manifest.json").write_text(
        json.dumps(meta, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    print("Selected model: ASI April 1–10 + April 11–20, log-Ridge (alpha=0.1)")
    print(metrics.to_string(index=False, float_format=lambda value: f"{value:.2f}"))
    if args.forecast_input:
        future = forecast_next_year(frame, args.forecast_input)
        destination = RESULTS / "future_forecast.csv"
        future.to_csv(destination, index=False)
        print(f"\nSaved next-year forecast to {destination}")
        print(future.to_string(index=False))
    print(f"\nSaved walk-forward outputs to {RESULTS}")


if __name__ == "__main__":
    main()
