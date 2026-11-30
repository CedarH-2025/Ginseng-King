"""Compare NOAA observations and Daymet estimates at shared station coordinates."""

import csv
from collections import defaultdict
from datetime import date, timedelta
from pathlib import Path
from statistics import mean

ROOT = Path(__file__).resolve().parents[3]
OUTPUT = ROOT / "data" / "NOAA&Daymet"
FIRST_YEAR = 2004
LAST_YEAR = 2025


def read_daily(path, station_field):
    rows = {}
    with path.open(newline="", encoding="utf-8") as file:
        for row in csv.DictReader(file):
            day = date.fromisoformat(row["date"])
            if not FIRST_YEAR <= day.year <= LAST_YEAR or not 4 <= day.month <= 10:
                continue
            key = (row[station_field], day)
            if key in rows:
                raise ValueError(f"Duplicate station and date in {path}: {key}")
            rows[key] = row
    return rows


def write_csv(name, rows):
    with (OUTPUT / name).open("w", newline="", encoding="utf-8") as file:
        writer = csv.DictWriter(file, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)


def compare():
    noaa = read_daily(ROOT / "data/NOAA/cleaned/daily_weather.csv", "station_id")
    daymet = read_daily(
        ROOT / "data/Daymet/cleaned/daymet_reference_daily.csv",
        "reference_noaa_station_id",
    )
    stations = sorted({station for station, _ in noaa})
    season_days = (date(FIRST_YEAR, 11, 1) - date(FIRST_YEAR, 4, 1)).days
    expected = {
        (station, date(year, 4, 1) + timedelta(days=offset))
        for station in stations
        for year in range(FIRST_YEAR, LAST_YEAR + 1)
        for offset in range(season_days)
    }
    if len(stations) != 5 or noaa.keys() != expected or daymet.keys() != expected:
        raise ValueError("Expected identical April–October calendar keys at five stations")

    names = {}
    temperature = defaultdict(list)
    wet = defaultdict(list)
    for station, day in sorted(expected):
        observed = noaa[station, day]
        estimated = daymet[station, day]
        names[station] = observed["station_name"]
        for coordinate in ("latitude", "longitude"):
            if abs(float(observed[coordinate]) - float(estimated[coordinate])) > 0.0001:
                raise ValueError(f"Station coordinate mismatch: {station}")

        for variable in ("tmax_c", "tmin_c"):
            if observed[variable] != "" and estimated[variable] != "":
                temperature[station, variable].append(
                    float(estimated[variable]) - float(observed[variable])
                )

        if observed["prcp_mm"] != "" and estimated["prcp_mm"] != "":
            wet[station, day.year].append(
                (float(observed["prcp_mm"]) >= 1, float(estimated["prcp_mm"]) >= 1)
            )

    temperature_rows = [
        {
            "station_id": station,
            "station_name": names[station],
            "variable": variable,
            "expected_days": season_days * (LAST_YEAR - FIRST_YEAR + 1),
            "paired_days": len(differences),
            "mean_bias_daymet_minus_noaa_c": round(mean(differences), 3),
            "mae_c": round(mean(map(abs, differences)), 3),
        }
        for (station, variable), differences in sorted(temperature.items())
    ]
    wet_rows = []
    for station in stations:
        for year in range(FIRST_YEAR, LAST_YEAR + 1):
            flags = wet[station, year]
            noaa_count = sum(observed for observed, _ in flags)
            daymet_count = sum(estimated for _, estimated in flags)
            wet_rows.append({
                "station_id": station,
                "station_name": names[station],
                "year": year,
                "expected_days": season_days,
                "paired_days": len(flags),
                "noaa_wet_days": noaa_count,
                "daymet_wet_days": daymet_count,
                "wet_day_difference_daymet_minus_noaa": daymet_count - noaa_count,
            })

    wet_summary = []
    for station in stations:
        seasons = [row for row in wet_rows if row["station_id"] == station]
        differences = [row["wet_day_difference_daymet_minus_noaa"] for row in seasons]
        wet_summary.append({
            "station_id": station,
            "station_name": names[station],
            "seasons": len(seasons),
            "mean_paired_days_per_season": round(mean(row["paired_days"] for row in seasons), 2),
            "mean_noaa_wet_days_per_season": round(mean(row["noaa_wet_days"] for row in seasons), 2),
            "mean_daymet_wet_days_per_season": round(mean(row["daymet_wet_days"] for row in seasons), 2),
            "mean_wet_day_difference_daymet_minus_noaa": round(mean(differences), 2),
            "mean_absolute_seasonal_difference_days": round(mean(map(abs, differences)), 2),
        })

    OUTPUT.mkdir(exist_ok=True)
    write_csv("temperature_agreement.csv", temperature_rows)
    write_csv("seasonal_wet_days.csv", wet_rows)
    write_csv("wet_day_agreement.csv", wet_summary)


if __name__ == "__main__":
    compare()
