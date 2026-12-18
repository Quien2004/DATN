"""Train and evaluate multi-horizon (3h, 6h, 24h) PM2.5 forecasting models.

Pipeline:
1. Load data via features.load_data(source=...) and build leakage-free features
   parameterized by step_hours (default 3 for external CAMS native timestamps).
2. Run empirical assertions verifying zero future leakage and zero use of
   interpolated PM2.5/PM10 values.
3. Chronological split (70% train / 15% validation / 15% test) with anti-overlap
   gaps of max_horizon_steps between train/val and val/test.
4. Tune RandomForestRegressor and XGBRegressor on train using TimeSeriesSplit
   with gap; validate on validation (fixing XGBoost n_estimators via validation
   early stopping, NEVER touching test); refit on train + validation (keeping
   gap before test); evaluate once on test.
5. Evaluate overall test metrics (MAE, RMSE, R2, skill vs persistence),
   high-PM2.5 subset (y >= 35 ug/m3 with episode count and n < 30 reliability
   warning), alert classification (precision, recall, F1 for PM2.5 >= 35),
   and reference train-only test metrics.
6. Save reports/metrics.csv, 3 diagnostic plots in reports/, and refitted model
   bundles (with feature_names) via joblib in models/.
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import joblib
import matplotlib
import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestRegressor
from sklearn.metrics import (
    f1_score,
    mean_absolute_error,
    precision_score,
    r2_score,
    recall_score,
    root_mean_squared_error,
)
from sklearn.model_selection import GridSearchCV, TimeSeriesSplit
from xgboost import XGBRegressor

matplotlib.use("Agg")
import matplotlib.dates as mdates  # noqa: E402
import matplotlib.pyplot as plt  # noqa: E402

# Allow running both `python src/train.py` and `python -m src.train`
SRC_DIR = Path(__file__).resolve().parent
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

from features import (  # noqa: E402
    DEFAULT_HORIZONS_HOURS,
    LOCAL_TIMEZONE,
    PROJECT_ROOT,
    assert_interpolated_pm_unused,
    assert_no_future_leakage_by_perturbation,
    build_features,
    load_data,
)

REPORTS_DIR = PROJECT_ROOT / "reports"
MODELS_DIR = PROJECT_ROOT / "models"

METRICS_CSV_PATH = REPORTS_DIR / "metrics.csv"
PRED_PLOT_PATH = REPORTS_DIR / "pred_vs_actual_test.png"
IMPORTANCE_PLOT_PATH = REPORTS_DIR / "xgb_feature_importance.png"
MAE_PLOT_PATH = REPORTS_DIR / "model_mae_comparison.png"

RANDOM_STATE = 42
PM25_HIGH_THRESHOLD = 35.0
MIN_RELIABLE_HIGH_SAMPLES = 30
CV_SPLITS = 5

RF_PARAM_GRID = {
    "n_estimators": [200],
    "max_depth": [10, 20],
    "min_samples_leaf": [2, 5, 10],
    "max_features": ["sqrt", 0.7],
}

XGB_PARAM_GRID = {
    "n_estimators": [200, 400],
    "max_depth": [3, 5, 7],
    "learning_rate": [0.03, 0.08],
    "subsample": [0.8],
    "colsample_bytree": [0.8],
}


def split_time_series_with_gaps(
    df: pd.DataFrame,
    step_hours: int,
    max_horizon_hours: int,
    train_ratio: float = 0.70,
    val_ratio: float = 0.15,
) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    """Split chronologically (70/15/15) with anti-overlap gaps of max_horizon_steps."""
    gap_steps = max_horizon_hours // step_hours
    n = len(df)
    usable = n - 2 * gap_steps
    if usable <= 100:
        raise ValueError(f"Dataset too small ({n} rows) for split with gap={gap_steps}.")

    n_train = int(round(usable * train_ratio))
    n_val = int(round(usable * val_ratio))

    train_df = df.iloc[:n_train].reset_index(drop=True)
    val_start = n_train + gap_steps
    val_df = df.iloc[val_start : val_start + n_val].reset_index(drop=True)
    test_start = val_start + n_val + gap_steps
    test_df = df.iloc[test_start:].reset_index(drop=True)

    # Hard assertions verifying labels never overlap across splits
    max_delta = pd.Timedelta(hours=max_horizon_hours)
    assert train_df["ts_utc"].max() + max_delta < val_df["ts_utc"].min(), (
        "Train target timestamps overlap with validation split!"
    )
    assert val_df["ts_utc"].max() + max_delta < test_df["ts_utc"].min(), (
        "Validation target timestamps overlap with test split!"
    )
    assert len(train_df) > 0 and len(val_df) > 0 and len(test_df) > 0
    return train_df, val_df, test_df


def count_episodes(
    timestamps: pd.Series,
    positive_mask: np.ndarray,
    step_hours: int,
) -> int:
    """Count distinct high-PM2.5 episodes (consecutive step_hours positives merged)."""
    pos_ts = timestamps.loc[positive_mask].sort_values().reset_index(drop=True)
    if len(pos_ts) == 0:
        return 0
    diffs = pos_ts.diff().dropna()
    step_delta = pd.Timedelta(hours=step_hours)
    return int(1 + (diffs > step_delta).sum())


def compute_regression_metrics(
    y_true: np.ndarray,
    y_pred: np.ndarray,
) -> dict[str, float]:
    mae = float(mean_absolute_error(y_true, y_pred))
    rmse = float(root_mean_squared_error(y_true, y_pred))
    r2 = float(r2_score(y_true, y_pred)) if len(y_true) >= 2 else float("nan")
    return {"mae": mae, "rmse": rmse, "r2": r2}


def evaluate_predictions(
    y_true: np.ndarray,
    y_pred: np.ndarray,
    timestamps: pd.Series,
    step_hours: int,
    persistence_mae: float,
    threshold: float = PM25_HIGH_THRESHOLD,
) -> dict[str, Any]:
    """Compute overall, high-PM2.5 subset, and alert classification metrics."""
    overall = compute_regression_metrics(y_true, y_pred)
    skill = (
        1.0 - (overall["mae"] / persistence_mae)
        if persistence_mae > 0
        else float("nan")
    )

    high_mask = y_true >= threshold
    high_n = int(high_mask.sum())
    high_episodes = count_episodes(timestamps, high_mask, step_hours=step_hours)
    high_reliable = high_n >= MIN_RELIABLE_HIGH_SAMPLES

    if high_n > 0:
        high_reg = compute_regression_metrics(y_true[high_mask], y_pred[high_mask])
    else:
        high_reg = {"mae": float("nan"), "rmse": float("nan"), "r2": float("nan")}

    y_true_alert = (y_true >= threshold).astype(int)
    y_pred_alert = (y_pred >= threshold).astype(int)
    alert_precision = float(precision_score(y_true_alert, y_pred_alert, zero_division=0))
    alert_recall = float(recall_score(y_true_alert, y_pred_alert, zero_division=0))
    alert_f1 = float(f1_score(y_true_alert, y_pred_alert, zero_division=0))

    return {
        "mae": overall["mae"],
        "rmse": overall["rmse"],
        "r2": overall["r2"],
        "skill": skill,
        "high_pm25_n": high_n,
        "high_pm25_episodes": high_episodes,
        "high_pm25_reliable": high_reliable,
        "high_mae": high_reg["mae"],
        "high_rmse": high_reg["rmse"],
        "high_r2": high_reg["r2"],
        "alert_precision": alert_precision,
        "alert_recall": alert_recall,
        "alert_f1": alert_f1,
    }


def fit_predict_hourly_mean(
    fit_df: pd.DataFrame,
    pred_df: pd.DataFrame,
    target_col: str,
    hour_col: str,
) -> np.ndarray:
    """Baseline 3: mean target PM2.5 grouped by target local hour (Asia/Ho_Chi_Minh)."""
    hour_means = fit_df.groupby(hour_col)[target_col].mean()
    global_mean = float(fit_df[target_col].mean())
    preds = pred_df[hour_col].map(hour_means).fillna(global_mean)
    return preds.to_numpy(dtype=float)


def tune_and_train_rf(
    X_train: pd.DataFrame,
    y_train: np.ndarray,
    X_val: pd.DataFrame,
    y_val: np.ndarray,
    X_train_val: pd.DataFrame,
    y_train_val: np.ndarray,
    X_test: pd.DataFrame,
    gap_steps: int,
) -> dict[str, Any]:
    """Tune RF via TimeSeriesSplit on train, check val, refit on train+val."""
    tscv = TimeSeriesSplit(n_splits=CV_SPLITS, gap=gap_steps)
    base_rf = RandomForestRegressor(random_state=RANDOM_STATE, n_jobs=-1)
    gs = GridSearchCV(
        estimator=base_rf,
        param_grid=RF_PARAM_GRID,
        scoring="neg_mean_absolute_error",
        cv=tscv,
        n_jobs=1,  # RF already uses n_jobs=-1 internally
        refit=True,
    )
    gs.fit(X_train, y_train)
    best_params = dict(gs.best_params_)
    train_only_model = gs.best_estimator_

    val_pred = train_only_model.predict(X_val)
    val_metrics = compute_regression_metrics(y_val, val_pred)
    train_only_test_pred = train_only_model.predict(X_test)

    # Refit on train + validation with selected hyperparameters
    refit_model = RandomForestRegressor(
        random_state=RANDOM_STATE,
        n_jobs=-1,
        **best_params,
    )
    refit_model.fit(X_train_val, y_train_val)
    test_pred = refit_model.predict(X_test)

    return {
        "model": refit_model,
        "best_params": best_params,
        "cv_mae": float(-gs.best_score_),
        "val_metrics": val_metrics,
        "train_only_test_pred": train_only_test_pred,
        "test_pred": test_pred,
    }


def tune_and_train_xgb(
    X_train: pd.DataFrame,
    y_train: np.ndarray,
    X_val: pd.DataFrame,
    y_val: np.ndarray,
    X_train_val: pd.DataFrame,
    y_train_val: np.ndarray,
    X_test: pd.DataFrame,
    gap_steps: int,
) -> dict[str, Any]:
    """Tune XGB via TimeSeriesSplit on train, fix n_estimators on val, refit on train+val."""
    tscv = TimeSeriesSplit(n_splits=CV_SPLITS, gap=gap_steps)
    base_xgb = XGBRegressor(
        random_state=RANDOM_STATE,
        objective="reg:squarederror",
        tree_method="hist",
        n_jobs=-1,
        verbosity=0,
    )
    gs = GridSearchCV(
        estimator=base_xgb,
        param_grid=XGB_PARAM_GRID,
        scoring="neg_mean_absolute_error",
        cv=tscv,
        n_jobs=1,  # XGB uses n_jobs=-1 internally
        refit=False,
    )
    gs.fit(X_train, y_train)
    best_cv_params = dict(gs.best_params_)

    # Fit on train with validation early stopping to fix final tree count (NEVER use test)
    val_params = {k: v for k, v in best_cv_params.items() if k != "n_estimators"}
    max_trees = max(1000, int(best_cv_params["n_estimators"]) * 2)
    train_only_model = XGBRegressor(
        random_state=RANDOM_STATE,
        objective="reg:squarederror",
        tree_method="hist",
        n_jobs=-1,
        verbosity=0,
        n_estimators=max_trees,
        early_stopping_rounds=30,
        eval_metric="mae",
        **val_params,
    )
    train_only_model.fit(
        X_train,
        y_train,
        eval_set=[(X_val, y_val)],
        verbose=False,
    )
    fixed_n_estimators = int(train_only_model.best_iteration) + 1

    val_pred = train_only_model.predict(X_val)
    val_metrics = compute_regression_metrics(y_val, val_pred)
    train_only_test_pred = train_only_model.predict(X_test)

    final_params = {**val_params, "n_estimators": fixed_n_estimators}
    # Refit on train + validation with fixed tree count (no early stopping on test)
    refit_model = XGBRegressor(
        random_state=RANDOM_STATE,
        objective="reg:squarederror",
        tree_method="hist",
        n_jobs=-1,
        verbosity=0,
        **final_params,
    )
    refit_model.fit(X_train_val, y_train_val, verbose=False)
    test_pred = refit_model.predict(X_test)

    return {
        "model": refit_model,
        "best_params": final_params,
        "cv_mae": float(-gs.best_score_),
        "val_metrics": val_metrics,
        "train_only_test_pred": train_only_test_pred,
        "test_pred": test_pred,
    }


def plot_pred_vs_actual(
    test_df: pd.DataFrame,
    predictions_by_horizon: dict[int, dict[str, np.ndarray]],
    horizons: tuple[int, ...],
    output_path: Path,
) -> None:
    """Plot actual vs predicted PM2.5 on a readable test window containing a >= 35 peak."""
    output_path.parent.mkdir(parents=True, exist_ok=True)

    # Pick a ~21-day window centered around the highest PM2.5 peak in test (for 3h target)
    ref_target = test_df[f"target_pm25_{horizons[0]}h"].to_numpy(dtype=float)
    peak_idx = int(np.argmax(ref_target))
    peak_ts = test_df["ts_utc"].iloc[peak_idx]
    win_start = peak_ts - pd.Timedelta(days=10)
    win_end = peak_ts + pd.Timedelta(days=11)
    win_mask = (test_df["ts_utc"] >= win_start) & (test_df["ts_utc"] <= win_end)
    win_indices = np.where(win_mask.to_numpy())[0]

    fig, axes = plt.subplots(len(horizons), 1, figsize=(13, 3.6 * len(horizons)), sharex=True)
    if len(horizons) == 1:
        axes = [axes]

    for ax, h in zip(axes, horizons):
        # Plot against target timestamp (t + h) in Asia/Ho_Chi_Minh for intuitive reading
        target_ts_vn = (
            test_df["ts_utc"].iloc[win_indices] + pd.Timedelta(hours=h)
        ).dt.tz_convert(LOCAL_TIMEZONE)
        y_true = test_df[f"target_pm25_{h}h"].iloc[win_indices].to_numpy(dtype=float)
        preds = predictions_by_horizon[h]

        ax.plot(target_ts_vn, y_true, color="#111111", linewidth=1.8, label="Thực tế (CAMS gốc 3h)")
        ax.plot(
            target_ts_vn,
            preds["persistence"][win_indices],
            color="#999999",
            linestyle=":",
            linewidth=1.1,
            label="Persistence",
        )
        ax.plot(
            target_ts_vn,
            preds["random_forest"][win_indices],
            color="#2E86AB",
            linewidth=1.3,
            alpha=0.9,
            label="Random Forest",
        )
        ax.plot(
            target_ts_vn,
            preds["xgboost"][win_indices],
            color="#E45756",
            linewidth=1.3,
            alpha=0.9,
            label="XGBoost",
        )
        ax.axhline(
            PM25_HIGH_THRESHOLD,
            color="#D95F02",
            linestyle="--",
            linewidth=1.0,
            alpha=0.75,
            label="Ngưỡng 35 µg/m³",
        )
        ax.set_title(f"Mốc dự báo +{h} giờ (một đoạn tập test có đợt PM2.5 ≥ 35 µg/m³)", fontsize=10.5)
        ax.set_ylabel("PM2.5 (µg/m³)")
        ax.grid(True, linestyle="--", alpha=0.3)
        ax.legend(loc="upper right", ncol=5, fontsize=8.5, frameon=True)

    axes[-1].set_xlabel(f"Thời gian mục tiêu ({LOCAL_TIMEZONE})")
    axes[-1].xaxis.set_major_locator(mdates.AutoDateLocator(minticks=6, maxticks=10))
    axes[-1].xaxis.set_major_formatter(mdates.DateFormatter("%Y-%m-%d"))
    fig.autofmt_xdate()
    fig.suptitle("So sánh PM2.5 thực tế và dự báo trên tập Test", fontsize=13, fontweight="bold")
    fig.tight_layout(rect=(0, 0, 1, 0.97))
    fig.savefig(output_path, dpi=150)
    plt.close(fig)


def plot_xgb_feature_importance(
    xgb_models_by_horizon: dict[int, XGBRegressor],
    feature_names: list[str],
    horizons: tuple[int, ...],
    output_path: Path,
    top_k: int = 15,
) -> None:
    """Plot top-k XGBoost gain feature importances for each horizon."""
    output_path.parent.mkdir(parents=True, exist_ok=True)
    fig, axes = plt.subplots(1, len(horizons), figsize=(5.5 * len(horizons), 6.2))
    if len(horizons) == 1:
        axes = [axes]

    for ax, h in zip(axes, horizons):
        model = xgb_models_by_horizon[h]
        importances = pd.Series(model.feature_importances_, index=feature_names)
        top = importances.sort_values(ascending=True).tail(top_k)

        ax.barh(top.index, top.values, color="#4C78A8", alpha=0.9)
        ax.set_title(f"XGBoost — Mốc +{h} giờ (Top {top_k})", fontsize=11, fontweight="bold")
        ax.set_xlabel("Độ quan trọng đặc trưng (Gain)")
        ax.grid(True, axis="x", linestyle="--", alpha=0.35)

    fig.suptitle("Tầm quan trọng đặc trưng của mô hình XGBoost", fontsize=13, fontweight="bold")
    fig.tight_layout(rect=(0, 0, 1, 0.96))
    fig.savefig(output_path, dpi=150)
    plt.close(fig)


def plot_mae_comparison(
    metrics_df: pd.DataFrame,
    horizons: tuple[int, ...],
    output_path: Path,
) -> None:
    """Plot grouped bar chart comparing Test MAE across all 5 models and 3 horizons."""
    output_path.parent.mkdir(parents=True, exist_ok=True)
    model_order = [
        ("persistence", "Persistence", "#888888"),
        ("seasonal_naive", "Seasonal Naive", "#B07AA1"),
        ("hourly_mean", "Hourly Mean", "#F28E2B"),
        ("random_forest", "Random Forest", "#4E79A7"),
        ("xgboost", "XGBoost", "#E15759"),
    ]

    x = np.arange(len(horizons))
    width = 0.15

    fig, ax = plt.subplots(figsize=(10.5, 5.2))
    for i, (m_key, m_label, color) in enumerate(model_order):
        vals = []
        for h in horizons:
            sub = metrics_df[(metrics_df["horizon_hours"] == h) & (metrics_df["model"] == m_key)]
            vals.append(float(sub["mae"].iloc[0]) if len(sub) > 0 else np.nan)
        offset = (i - (len(model_order) - 1) / 2.0) * width
        bars = ax.bar(x + offset, vals, width=width, label=m_label, color=color, alpha=0.92)
        for bar, v in zip(bars, vals):
            if np.isfinite(v):
                ax.text(
                    bar.get_x() + bar.get_width() / 2.0,
                    bar.get_height() + 0.08,
                    f"{v:.2f}",
                    ha="center",
                    va="bottom",
                    fontsize=8,
                )

    ax.set_xticks(x)
    ax.set_xticklabels([f"+{h} giờ" for h in horizons], fontsize=10.5)
    ax.set_ylabel("MAE trên tập Test (µg/m³)")
    ax.set_title("So sánh MAE giữa các mô hình trên tập Test theo mốc dự báo", fontsize=12, fontweight="bold")
    max_val = float(metrics_df["mae"].max()) if len(metrics_df) > 0 else 10.0
    ax.set_ylim(0, max_val * 1.18)
    ax.grid(True, axis="y", linestyle="--", alpha=0.35)
    ax.legend(loc="upper center", ncol=5, fontsize=9, frameon=True)
    fig.tight_layout()
    fig.savefig(output_path, dpi=150)
    plt.close(fig)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Train and evaluate multi-horizon PM2.5 forecasting models."
    )
    parser.add_argument(
        "--source",
        choices=["external", "node"],
        default="external",
        help="Data source: 'external' (Open-Meteo CSV) or 'node' (PostgreSQL).",
    )
    parser.add_argument(
        "--step-hours",
        type=int,
        default=3,
        help="Main series step size in hours (default: 3 for external, 1 for node).",
    )
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    source: str = args.source
    step_hours: int = args.step_hours
    horizons = DEFAULT_HORIZONS_HOURS
    max_horizon_hours = max(horizons)
    gap_steps = max_horizon_hours // step_hours

    print("=" * 80)
    print(f"HUẤN LUYỆN DỰ BÁO PM2.5 | source={source} | step_hours={step_hours}h | horizons={horizons}h")
    print("=" * 80)

    df_hourly = load_data(source=source)
    print(f"Đã tải dữ liệu theo giờ: {len(df_hourly):,} dòng.")

    # Empirical anti-leakage and native-PM-only verification
    assert_no_future_leakage_by_perturbation(
        df_hourly, source=source, step_hours=step_hours, horizons_hours=horizons
    )
    assert_interpolated_pm_unused(
        df_hourly, source=source, step_hours=step_hours, horizons_hours=horizons
    )
    print("[ASSERT OK] Đã kiểm chứng: không rò rỉ tương lai & không dùng giá trị PM nội suy.")

    dataset, feature_names = build_features(
        df_hourly, source=source, step_hours=step_hours, horizons_hours=horizons
    )
    print(
        f"Tập dữ liệu gốc (pm_is_native=True) sau khi tạo đặc trưng: "
        f"{len(dataset):,} dòng, {len(feature_names)} đặc trưng."
    )

    train_df, val_df, test_df = split_time_series_with_gaps(
        dataset, step_hours=step_hours, max_horizon_hours=max_horizon_hours
    )
    train_val_df = pd.concat([train_df, val_df], ignore_index=True)
    assert train_val_df["ts_utc"].max() + pd.Timedelta(hours=max_horizon_hours) < test_df["ts_utc"].min()

    print("\nPhân chia tập dữ liệu theo thời gian (gap = "
          f"{gap_steps} bước = {max_horizon_hours} giờ giữa train/val và val/test):")
    for name, part in (("Train", train_df), ("Validation", val_df), ("Test", test_df)):
        t0 = part["ts_utc"].min().strftime("%Y-%m-%dT%H:%M:%S+00:00")
        t1 = part["ts_utc"].max().strftime("%Y-%m-%dT%H:%M:%S+00:00")
        print(f"  - {name:<10}: {len(part):5,} mẫu | {t0} -> {t1}")

    REPORTS_DIR.mkdir(parents=True, exist_ok=True)
    MODELS_DIR.mkdir(parents=True, exist_ok=True)

    X_train = train_df[feature_names]
    X_val = val_df[feature_names]
    X_train_val = train_val_df[feature_names]
    X_test = test_df[feature_names]

    trained_at_utc = datetime.now(timezone.utc).replace(microsecond=0).isoformat()
    metrics_rows: list[dict[str, Any]] = []
    predictions_by_horizon: dict[int, dict[str, np.ndarray]] = {}
    xgb_models_by_horizon: dict[int, XGBRegressor] = {}

    for h in horizons:
        target_col = f"target_pm25_{h}h"
        snaive_col = f"seasonal_naive_{h}h"
        hour_col = f"target_local_hour_{h}h"

        y_train = train_df[target_col].to_numpy(dtype=float)
        y_val = val_df[target_col].to_numpy(dtype=float)
        y_train_val = train_val_df[target_col].to_numpy(dtype=float)
        y_test = test_df[target_col].to_numpy(dtype=float)

        tr_high = int((y_train >= PM25_HIGH_THRESHOLD).sum())
        va_high = int((y_val >= PM25_HIGH_THRESHOLD).sum())
        te_high = int((y_test >= PM25_HIGH_THRESHOLD).sum())
        te_episodes = count_episodes(test_df["ts_utc"], y_test >= PM25_HIGH_THRESHOLD, step_hours)

        print("\n" + "-" * 80)
        print(f"MỐC DỰ BÁO +{h} GIỜ ({h // step_hours} bước)")
        print(
            f"Số mẫu mục tiêu >= {PM25_HIGH_THRESHOLD:.0f} µg/m³: "
            f"train={tr_high}, validation={va_high}, test={te_high} "
            f"({te_episodes} đợt/episode riêng biệt trong test)"
        )
        if te_high < MIN_RELIABLE_HIGH_SAMPLES:
            print(
                f"[CẢNH BÁO] Tập test chỉ có {te_high} mẫu >= {PM25_HIGH_THRESHOLD:.0f} µg/m³ "
                f"(< {MIN_RELIABLE_HIGH_SAMPLES}); kết quả trên tập con PM2.5 cao không đáng tin cậy!"
            )

        # Baseline 1: Persistence
        pers_val_pred = val_df["pm2_5"].to_numpy(dtype=float)
        pers_test_pred = test_df["pm2_5"].to_numpy(dtype=float)
        pers_val_reg = compute_regression_metrics(y_val, pers_val_pred)
        pers_test_mae = float(mean_absolute_error(y_test, pers_test_pred))
        pers_eval = evaluate_predictions(
            y_test, pers_test_pred, test_df["ts_utc"], step_hours, persistence_mae=pers_test_mae
        )
        metrics_rows.append(
            {
                "horizon_hours": h,
                "model": "persistence",
                "val_mae": pers_val_reg["mae"],
                "val_rmse": pers_val_reg["rmse"],
                **pers_eval,
                "train_only_test_mae": pers_eval["mae"],
                "train_only_test_rmse": pers_eval["rmse"],
                "train_only_test_r2": pers_eval["r2"],
                "best_params": "",
                "note": "y_hat(t+h) = pm2_5(t)",
            }
        )

        # Baseline 2: Seasonal Naive (pm2_5 at t + h - 24h)
        sn_val_pred = val_df[snaive_col].to_numpy(dtype=float)
        sn_test_pred = test_df[snaive_col].to_numpy(dtype=float)
        sn_val_reg = compute_regression_metrics(y_val, sn_val_pred)
        sn_eval = evaluate_predictions(
            y_test, sn_test_pred, test_df["ts_utc"], step_hours, persistence_mae=pers_test_mae
        )
        sn_note = (
            "y_hat(t+24h) = pm2_5(t); coincides with persistence at 24h horizon"
            if h == 24
            else f"y_hat(t+{h}h) = pm2_5(t-{24 - h}h)"
        )
        if h == 24:
            print(f"[GHI CHÚ] Seasonal naive ở mốc +24h trùng với persistence ({sn_note}).")
        metrics_rows.append(
            {
                "horizon_hours": h,
                "model": "seasonal_naive",
                "val_mae": sn_val_reg["mae"],
                "val_rmse": sn_val_reg["rmse"],
                **sn_eval,
                "train_only_test_mae": sn_eval["mae"],
                "train_only_test_rmse": sn_eval["rmse"],
                "train_only_test_r2": sn_eval["r2"],
                "best_params": "",
                "note": sn_note,
            }
        )

        # Baseline 3: Hourly Mean (Asia/Ho_Chi_Minh), fitted on train (for val/ref) and train+val (final)
        hm_val_pred = fit_predict_hourly_mean(train_df, val_df, target_col, hour_col)
        hm_val_reg = compute_regression_metrics(y_val, hm_val_pred)
        hm_train_only_test_pred = fit_predict_hourly_mean(train_df, test_df, target_col, hour_col)
        hm_train_only_reg = compute_regression_metrics(y_test, hm_train_only_test_pred)

        hm_test_pred = fit_predict_hourly_mean(train_val_df, test_df, target_col, hour_col)
        hm_eval = evaluate_predictions(
            y_test, hm_test_pred, test_df["ts_utc"], step_hours, persistence_mae=pers_test_mae
        )
        metrics_rows.append(
            {
                "horizon_hours": h,
                "model": "hourly_mean",
                "val_mae": hm_val_reg["mae"],
                "val_rmse": hm_val_reg["rmse"],
                **hm_eval,
                "train_only_test_mae": hm_train_only_reg["mae"],
                "train_only_test_rmse": hm_train_only_reg["rmse"],
                "train_only_test_r2": hm_train_only_reg["r2"],
                "best_params": "",
                "note": "fitted on train+val (Asia/Ho_Chi_Minh target hour)",
            }
        )

        # Model 4: RandomForestRegressor
        print(f"[RF +{h}h] Đang tinh chỉnh TimeSeriesSplit trên train và huấn luyện lại trên train+val...")
        rf_res = tune_and_train_rf(
            X_train, y_train, X_val, y_val, X_train_val, y_train_val, X_test, gap_steps
        )
        rf_train_only_reg = compute_regression_metrics(y_test, rf_res["train_only_test_pred"])
        rf_eval = evaluate_predictions(
            y_test, rf_res["test_pred"], test_df["ts_utc"], step_hours, persistence_mae=pers_test_mae
        )
        metrics_rows.append(
            {
                "horizon_hours": h,
                "model": "random_forest",
                "val_mae": rf_res["val_metrics"]["mae"],
                "val_rmse": rf_res["val_metrics"]["rmse"],
                **rf_eval,
                "train_only_test_mae": rf_train_only_reg["mae"],
                "train_only_test_rmse": rf_train_only_reg["rmse"],
                "train_only_test_r2": rf_train_only_reg["r2"],
                "best_params": json.dumps(rf_res["best_params"], sort_keys=True),
                "note": f"cv_mae={rf_res['cv_mae']:.3f}; refit on train+val",
            }
        )
        rf_path = MODELS_DIR / f"rf_h{h}h.joblib"
        joblib.dump(
            {
                "model": rf_res["model"],
                "feature_names": feature_names,
                "horizon_hours": h,
                "step_hours": step_hours,
                "source": source,
                "best_params": rf_res["best_params"],
                "val_mae": rf_res["val_metrics"]["mae"],
                "threshold_pm25": PM25_HIGH_THRESHOLD,
                "trained_at_utc": trained_at_utc,
            },
            rf_path,
        )

        # Model 5: XGBRegressor
        print(f"[XGB +{h}h] Đang tinh chỉnh TimeSeriesSplit trên train, cố định số cây từ val, huấn luyện lại trên train+val...")
        xgb_res = tune_and_train_xgb(
            X_train, y_train, X_val, y_val, X_train_val, y_train_val, X_test, gap_steps
        )
        xgb_train_only_reg = compute_regression_metrics(y_test, xgb_res["train_only_test_pred"])
        xgb_eval = evaluate_predictions(
            y_test, xgb_res["test_pred"], test_df["ts_utc"], step_hours, persistence_mae=pers_test_mae
        )
        metrics_rows.append(
            {
                "horizon_hours": h,
                "model": "xgboost",
                "val_mae": xgb_res["val_metrics"]["mae"],
                "val_rmse": xgb_res["val_metrics"]["rmse"],
                **xgb_eval,
                "train_only_test_mae": xgb_train_only_reg["mae"],
                "train_only_test_rmse": xgb_train_only_reg["rmse"],
                "train_only_test_r2": xgb_train_only_reg["r2"],
                "best_params": json.dumps(xgb_res["best_params"], sort_keys=True),
                "note": (
                    f"cv_mae={xgb_res['cv_mae']:.3f}; "
                    f"n_estimators={xgb_res['best_params']['n_estimators']} fixed from val; "
                    "refit on train+val"
                ),
            }
        )
        xgb_path = MODELS_DIR / f"xgb_h{h}h.joblib"
        joblib.dump(
            {
                "model": xgb_res["model"],
                "feature_names": feature_names,
                "horizon_hours": h,
                "step_hours": step_hours,
                "source": source,
                "best_params": xgb_res["best_params"],
                "val_mae": xgb_res["val_metrics"]["mae"],
                "threshold_pm25": PM25_HIGH_THRESHOLD,
                "trained_at_utc": trained_at_utc,
            },
            xgb_path,
        )

        predictions_by_horizon[h] = {
            "persistence": pers_test_pred,
            "seasonal_naive": sn_test_pred,
            "hourly_mean": hm_test_pred,
            "random_forest": rf_res["test_pred"],
            "xgboost": xgb_res["test_pred"],
        }
        xgb_models_by_horizon[h] = xgb_res["model"]

        # Concise per-horizon summary table in console
        h_df = pd.DataFrame([r for r in metrics_rows if r["horizon_hours"] == h])
        display_cols = [
            "model",
            "mae",
            "rmse",
            "r2",
            "skill",
            "high_mae",
            "alert_precision",
            "alert_recall",
            "alert_f1",
            "train_only_test_mae",
        ]
        print(h_df[display_cols].to_string(index=False, float_format=lambda v: f"{v:.3f}"))

    metrics_df = pd.DataFrame(metrics_rows)
    metrics_df.to_csv(METRICS_CSV_PATH, index=False, encoding="utf-8")

    plot_pred_vs_actual(test_df, predictions_by_horizon, horizons, PRED_PLOT_PATH)
    plot_xgb_feature_importance(xgb_models_by_horizon, feature_names, horizons, IMPORTANCE_PLOT_PATH)
    plot_mae_comparison(metrics_df, horizons, MAE_PLOT_PATH)

    print("\n" + "=" * 80)
    print("HOÀN TẤT HUẤN LUYỆN & ĐÁNH GIÁ")
    print(f"  - Bảng chỉ số : {METRICS_CSV_PATH.relative_to(PROJECT_ROOT).as_posix()}")
    print(f"  - Biểu đồ 1   : {PRED_PLOT_PATH.relative_to(PROJECT_ROOT).as_posix()}")
    print(f"  - Biểu đồ 2   : {IMPORTANCE_PLOT_PATH.relative_to(PROJECT_ROOT).as_posix()}")
    print(f"  - Biểu đồ 3   : {MAE_PLOT_PATH.relative_to(PROJECT_ROOT).as_posix()}")
    print(f"  - Mô hình     : {MODELS_DIR.relative_to(PROJECT_ROOT).as_posix()}/{{rf,xgb}}_h{{3,6,24}}h.joblib")
    print("=" * 80)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
