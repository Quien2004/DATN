"""Compute local TreeSHAP explanations for the specific forecast issue sent to Metro."""
import json
import math
import os
import sys
from pathlib import Path

import joblib
import xgboost as xgb

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
from node_inputs import HORIZONS, WIDTHS, model_file, validate


def explain(row):
    h, width = row["horizon"], row["features"]
    if h not in HORIZONS or width not in WIDTHS:
        return None
    path = ROOT / "models" / "node24" / model_file("xgb", h, width)
    bundle = validate(joblib.load(path), h, width)
    names = bundle["feature_names"]
    values = [float(row["input_features"][name]) for name in names]
    booster = bundle["model"].get_booster()
    booster.set_param({"nthread": 1})
    x = xgb.DMatrix([values], feature_names=names, nthread=1)
    parts = booster.predict(x, pred_contribs=True)[0].tolist()
    # A local model may have been retrained since the VPS issued this forecast.
    if not math.isclose(sum(parts), row["pm"], abs_tol=0.0001, rel_tol=1e-5):
        return None
    return {"base": parts[-1], "effects": dict(zip(names, parts[:-1]))}


if __name__ == "__main__":
    cache = Path(os.environ.get("NHIPTHO_STATE", ROOT / "deploy/private")) / "mobile-shap.json"
    request = cache.with_suffix(".request")
    rows = json.loads(request.read_text())
    items = {}
    for row in rows:
        try:
            result = explain(row)
            if result:
                items[row["horizon"]] = result
        except (OSError, ValueError, TypeError, KeyError, xgb.core.XGBoostError):
            continue
    tmp = cache.with_suffix(".tmp")
    tmp.write_text(json.dumps({"issued": rows[0]["issued"], "items": items}, allow_nan=False))
    tmp.replace(cache)
    request.unlink(missing_ok=True)
