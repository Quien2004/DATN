import sys
from pathlib import Path
import unittest
import pandas as pd

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"src"))
from node_inputs import inputs, validate

class NodeInputs(unittest.TestCase):
    def test_contract(self):
        raw=pd.DataFrame({"ts_minute":pd.date_range("2026-01-01",periods=1600,freq="min",tz="UTC"),
                          "pm25":range(1600),"pm10":20,"temp":25,"hum":70,"wind":100})
        x,_=inputs(raw)
        self.assertEqual(len(x.columns),20)
        self.assertNotIn("wind",x)
        self.assertEqual(x.iloc[1499].pm25_lag24h,29.5)
        self.assertEqual(x.iloc[1499].pm25,1469.5)
        self.assertTrue(pd.isna(inputs(raw.iloc[60:])[0].loc[raw.ts_minute[1499],"pm25_lag24h"]))
        with self.assertRaises(ValueError):
            validate({"feature_names":["wind"]})

if __name__=="__main__":
    unittest.main()
