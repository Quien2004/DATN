import unittest
from datetime import datetime, timedelta, timezone
from src.dust_alert import detect_dust
from src.live_sample import latest_reading
from src.aqi import calc_pm25_aqi


def samples(fine=12, coarse=22):
    now = datetime.now(timezone.utc)
    return [dict(ts=now - timedelta(seconds=i), age=i,
                 pm25=fine if i < 6 else 12, pm10=coarse if i < 6 else 22)
            for i in range(0, 120, 2)]


class DustAlertTests(unittest.TestCase):
    def test_latest_sample_not_alert_median_or_hourly_average(self):
        rows = samples()
        rows[0].update(pm25=55.28, pm10=151.7, temp=24.5, hum=59)
        latest = latest_reading(rows)
        self.assertEqual(latest["time"], rows[0]["ts"].isoformat())
        self.assertEqual(calc_pm25_aqi(latest["pm25"]), 150)
        self.assertEqual((latest["temp"], latest["hum"]), (24.5, 59))
        self.assertEqual(detect_dust(rows)["pm25"], 12)

    def test_missing_or_invalid_values_are_not_backfilled(self):
        self.assertIsNone(latest_reading([]))
        rows = samples()
        rows[0].update(temp=0, hum=0, pm25=50, pm10=12)
        latest = latest_reading(rows)
        self.assertIsNone(latest["pm25"])
        self.assertEqual((latest["temp"], latest["hum"]), (0, 0))
        rows[0].update(temp=99, hum=101, pm25=7)
        latest = latest_reading(rows)
        self.assertEqual((latest["temp"], latest["hum"]), (None, None))
        self.assertEqual(latest["pm25"], 7)
        rows[0]["age"] = 121
        self.assertIsNone(latest_reading(rows))

    def test_smoke_like_rise(self):
        result = detect_dust(samples(300, 500))
        self.assertEqual(result["status"], "alert")
        self.assertTrue(result["high"] and result["spike"])
        self.assertEqual(result["baseline"], 12)

    def test_independent_triggers(self):
        self.assertTrue(detect_dust(samples(30, 40))["spike"])
        self.assertTrue(detect_dust(samples(35, 45)[:3])["high"])
        self.assertTrue(detect_dust(samples(20, 150)[:3])["high"])
        self.assertEqual(detect_dust(samples(34, 149)[:3])["status"], "normal")

    def test_missing_and_impossible(self):
        for data in ([], samples()[9:], samples(500, 10)[:3], samples(1000, 1000)[:3]):
            self.assertEqual(detect_dust(data)["status"], "unavailable")

    def test_one_outlier_and_recovery(self):
        data = samples()
        data[0].update(pm25=300, pm10=500)
        self.assertEqual(detect_dust(data)["status"], "normal")
        data[1].update(pm25=300, pm10=500)
        self.assertEqual(detect_dust(data)["status"], "alert")
        for row in data:
            row["age"] += 32
        self.assertEqual(detect_dust(samples()[:16] + data)["status"], "normal")
