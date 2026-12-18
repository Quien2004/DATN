"""AQI breakpoint tables and category definitions.

Separated into a configuration module so additional standards (e.g., VN_AQI)
can be added without changing calculation logic in src/aqi.py.

Default standard: US EPA AQI with the May 2024 PM2.5 breakpoint update.
"""

from __future__ import annotations

from typing import Any

DEFAULT_STANDARD = "US_EPA_2024"

# Each breakpoint entry: (C_low, C_high, I_low, I_high)
# Each category entry: (I_low, I_high, category_name)
AQI_STANDARDS: dict[str, dict[str, Any]] = {
    "US_EPA_2024": {
        "name": "US EPA AQI (May 2024 PM2.5 update)",
        "pollutants": {
            "pm25": {
                "unit": "ug/m3",
                "truncate_decimals": 1,
                "max_aqi": 500,
                "breakpoints": [
                    (0.0, 9.0, 0, 50),
                    (9.1, 35.4, 51, 100),
                    (35.5, 55.4, 101, 150),
                    (55.5, 125.4, 151, 200),
                    (125.5, 225.4, 201, 300),
                    (225.5, 325.4, 301, 500),
                ],
            },
            "pm10": {
                "unit": "ug/m3",
                "truncate_decimals": 0,
                "max_aqi": 500,
                "breakpoints": [
                    (0, 54, 0, 50),
                    (55, 154, 51, 100),
                    (155, 254, 101, 150),
                    (255, 354, 151, 200),
                    (355, 424, 201, 300),
                    (425, 504, 301, 400),
                    (505, 604, 401, 500),
                ],
            },
        },
        "categories": [
            (0, 50, "Good"),
            (51, 100, "Moderate"),
            (101, 150, "Unhealthy for Sensitive Groups"),
            (151, 200, "Unhealthy"),
            (201, 300, "Very Unhealthy"),
            (301, 500, "Hazardous"),
        ],
    },
}
