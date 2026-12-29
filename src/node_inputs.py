"""Single feature contract for training and serving. Times only index measurements."""
import pandas as pd

SOURCE = "node-only-24-v2"
HORIZONS = tuple(range(1, 25))
SENSORS = ["pm25", "pm10", "temp", "hum"]
LAGS = (0, 3, 6, 12, 24)
NAMES = [col + (f"_lag{lag}h" if lag else "") for lag in LAGS for col in SENSORS]


def inputs(frame):
    df = frame.copy()
    df["ts_minute"] = pd.to_datetime(df.ts_minute, utc=True)
    data = df.set_index("ts_minute").sort_index()[SENSORS].astype(float)
    means = data.rolling("60min", min_periods=30).mean()
    # Shift timestamps, not row indices: never bridge outages with distant values.
    blocks = [means.shift(freq=pd.Timedelta(hours=h)).reindex(data.index) for h in LAGS]
    x = pd.concat(blocks, axis=1)
    x.columns = NAMES
    return x, data.pm25


# Prefixes are complete groups of four sensors, ordered from newest to oldest.
WIDTHS = (20, 12, 8, 4)


def model_file(name, h, width):
    if width not in WIDTHS:
        raise ValueError(f"Unsupported feature count: {width}")
    prefix = "" if width == 20 else f"fallback{width}_"
    return f"{prefix}{name}_h{h}h.joblib"


def validate(bundle, horizon=None, width=20):
    if horizon is not None and bundle.get("horizon") != horizon:
        raise ValueError("Bundle has wrong prediction horizon")
    if width not in WIDTHS or bundle.get("source") != SOURCE or list(bundle["feature_names"]) != NAMES[:width]:
        raise ValueError("Expected models trained with src/train_node.py")
    return bundle
