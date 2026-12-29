import pandas as pd
import pytest
from services.pipeline.run import predict
from src.node_inputs import SOURCE, NAMES


class Model:
    def predict(self, values):
        return [values.iloc[0, 0]]


def bundle(h, width):
    return dict(horizon=h, feature_names=NAMES[:width], source=SOURCE, model=Model())


def samples(n):
    return pd.DataFrame(dict(ts_minute=pd.date_range("2026-01-01", periods=n, freq="min",tz="UTC"),
                             pm25=12, pm10=19, temp=26, hum=65))


def test_exact_batch():
    df = samples(60)
    origin = df.ts_minute.iloc[-1]
    rows = predict(df,origin + pd.Timedelta(minutes=2),bundle)
    assert [r[2] for r in rows] == list(range(1,25))
    assert all(r[5] == origin + pd.Timedelta(hours=r[2]) and r[6]==12 and r[9]==1
               and r[10]==SOURCE and r[11]=="cli" for r in rows)


def test_refuse_partial_or_old():
    df = samples(29)
    with pytest.raises(ValueError,match="insufficient"):
        predict(df,df.ts_minute.iloc[-1],bundle)
    with pytest.raises(ValueError,match="stale"):
        predict(df,df.ts_minute.iloc[-1]+pd.Timedelta(minutes=16),bundle)


def test_missing_model_aborts_batch():
    df = samples(60)
    def incomplete(h, width):
        if h == 24:
            raise FileNotFoundError()
        return bundle(h,width)
    with pytest.raises(FileNotFoundError):
        predict(df,df.ts_minute.iloc[-1],incomplete)
