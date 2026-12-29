import sys
import unittest
from pathlib import Path
from unittest.mock import patch

import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "dashboard"))
import app


class ForecastRefresh(unittest.TestCase):
    def test_refresh_only_on_new_complete_issue(self):
        origin = pd.Timestamp("2026-12-28 00:01", tz="Asia/Ho_Chi_Minh")
        issued = origin + pd.Timedelta(minutes=4)
        current = (issued, origin)
        newer = tuple(t + pd.Timedelta(hours=1) for t in current)
        with patch.object(app, "_run_select_df") as read, patch.object(app.st, "rerun") as rerun:
            for version in [current, newer]:
                read.return_value = (pd.DataFrame([version], columns=["issued_at", "origin_utc"]), None)
                app.watch_forecast.__wrapped__("node01", current)
                self.assertEqual(rerun.call_count, int(version == newer))
