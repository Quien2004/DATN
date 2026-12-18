"""Bảng số liệu đo trung bình theo giờ (giờ Việt Nam), có bộ lọc."""

from __future__ import annotations

from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import streamlit as st

LOCAL_TZ = ZoneInfo("Asia/Ho_Chi_Minh")

SQL = """
    SELECT date_trunc('hour', ts_minute AT TIME ZONE 'Asia/Ho_Chi_Minh') AS gio,
           AVG(pm25)::float AS pm25,
           AVG(pm10)::float AS pm10,
           AVG(temp)::float AS temp,
           AVG(hum)::float  AS hum,
           COUNT(*)         AS so_phut
    FROM agg_1min
    WHERE device_id = %s
      AND (ts_minute AT TIME ZONE 'Asia/Ho_Chi_Minh')::date BETWEEN %s AND %s
    GROUP BY 1
    ORDER BY 1 DESC;
"""


@st.fragment
def show_hourly_table(run_query, device_id: str) -> None:
    """run_query là hàm _run_select_df của app.py."""
    st.markdown(
        "<div class='aw-section-header'>SỐ LIỆU ĐO TRUNG BÌNH THEO GIỜ (UTC+7)</div>",
        unsafe_allow_html=True,
    )
    today = datetime.now(LOCAL_TZ).date()

    c1, c2, c3, c4 = st.columns([1, 1, 1.6, 1])
    with c1:
        start = st.date_input("Từ ngày", today - timedelta(days=6),
                              format="DD/MM/YYYY", key="ht_start")
    with c2:
        end = st.date_input("Đến ngày", today, format="DD/MM/YYYY", key="ht_end")
    with c3:
        h_from, h_to = st.slider("Khung giờ", 0, 23, (0, 23), key="ht_hours")
    with c4:
        only_full = st.checkbox("Chỉ giờ đủ ≥ 45 phút", key="ht_full")

    if start > end:
        st.warning("Ngày bắt đầu phải trước ngày kết thúc.")
        return

    df, err = run_query(SQL, (device_id, start, end))
    if err:
        st.error(err)
        return

    if not df.empty:
        df = df[df["gio"].dt.hour.between(h_from, h_to)]
        if only_full:
            df = df[df["so_phut"] >= 45]
    if df.empty:
        st.info("Không có dữ liệu phù hợp với bộ lọc.")
        return

    table = df.assign(
        ngay=df["gio"].dt.strftime("%d/%m/%Y"),
        khung=df["gio"].dt.strftime("%H:00"),
    )[["ngay", "khung", "pm25", "pm10", "temp", "hum", "so_phut"]].round(1)
    table.columns = ["Ngày", "Giờ", "PM2.5 (µg/m³)", "PM10 (µg/m³)",
                     "Nhiệt độ (°C)", "Độ ẩm (%)", "Số phút có dữ liệu"]

    st.dataframe(
        table,
        hide_index=True,
        width="stretch",
        height=400,
        column_config={
            name: st.column_config.NumberColumn(format="%.1f")
            for name in table.columns[2:6]
        },
    )
    st.download_button(
        "Tải bảng CSV",
        table.to_csv(index=False).encode("utf-8-sig"),
        file_name=f"trung_binh_gio_{start}_{end}.csv",
        mime="text/csv",
    )