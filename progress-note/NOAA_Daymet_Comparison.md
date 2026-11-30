# NOAA–Daymet Weather Comparison

## Scope and reproduction

The comparison covers five NOAA GHCN-Daily stations in central Wisconsin and Daymet V4 R1 estimates extracted at the corresponding station coordinates. It uses April 1 through October 31 of each year from 2004 to 2025.

Run this command from the repository root. The script uses the Python standard library.

```powershell
python "scripts/data/NOAA&Daymet/compare_noaa_daymet.py"
```

Inputs are [NOAA daily weather](../data/NOAA/cleaned/daily_weather.csv) and [Daymet reference daily weather](../data/Daymet/cleaned/daymet_reference_daily.csv). The script checks station coordinates, duplicate keys, and complete calendar coverage. It joins by station ID and calendar date, yielding 23,540 station-date keys across the five stations. Each variable uses only the dates with usable values in both datasets.

## Methods and outputs

- [Daily temperature agreement](../data/NOAA%26Daymet/temperature_agreement.csv) contains 10 rows, one per station and temperature variable. Bias is the mean of Daymet minus NOAA. Mean absolute error (MAE) is the mean absolute value of those daily differences. Both metrics use degrees Celsius.
- [Seasonal wet-day counts](../data/NOAA%26Daymet/seasonal_wet_days.csv) contains 110 rows, one per station and season. A wet day has at least 1 mm of water-equivalent precipitation. Both counts use the same dates with usable precipitation in both sources. Paired coverage ranges from 197 to 214 days per season. The lowest coverage is Merrill in 2010.
- [Wet-day agreement by station](../data/NOAA%26Daymet/wet_day_agreement.csv) contains five rows. Each season contributes equally to the station means. The table includes the signed and absolute differences in seasonal wet-day counts.

## Results

Temperature statistics use 4,684–4,707 paired days per station and variable. The table shows same-date comparisons. Positive wet-day differences indicate that Daymet counted more wet days.

| NOAA station | Tmax bias / MAE (°C) | Tmin bias / MAE (°C) | Mean extra Daymet wet days per season |
|---|---:|---:|---:|
| Marshfield Experimental Farm | +0.26 / 3.11 | −0.39 / 0.82 | +6.82 |
| Merrill | −0.29 / 3.02 | +0.29 / 0.83 | +5.64 |
| Stevens Point | +0.43 / 3.14 | −0.32 / 0.92 | +7.77 |
| Wausau ASOS | −0.27 / 0.51 | −0.74 / 1.14 | +10.00 |
| Marshfield Municipal Airport | −0.11 / 0.41 | −0.45 / 1.03 | +18.59 |

Daily minimum temperatures differ by 0.82–1.14 °C on average in absolute terms. Daily maximum temperature MAE is 0.41–0.51 °C at the two airport stations and 3.02–3.14 °C at the other three stations, despite small mean biases across all five.

A separate exploratory check compared NOAA Tmax on date D with Daymet Tmax on D−1, D, and D+1. It used the same NOAA dates for all three comparisons and allowed the adjacent Daymet dates to fall just outside the season. Comparing with D−1 reduced MAE at Marshfield Experimental Farm, Merrill, and Stevens Point to 0.54, 0.52, and 0.60 °C, respectively. Same-date MAE remained lowest at both airport stations. This pattern is consistent with a difference in observation-day assignment. Confirming that explanation would require checking station reporting practices and their history. The CSVs retain same-date matching.

Daymet counted more wet days on average at every station. The largest gap was at Marshfield Municipal Airport, which averaged 71.32 Daymet wet days and 52.73 NOAA wet days per season. Its 2011 and 2014 seasons each differed by 24 wet days, with all 214 dates paired in both years.

## Interpretation limits

Seasonal wet-day counts quantify frequency on dates shared by both datasets. They leave daily event timing and precipitation amount agreement unanswered. Daymet estimates apply to grid cells, while NOAA measurements apply to station points. Daymet uses station observations as inputs, which limits the independence of this comparison. The results describe outdoor weather and cannot establish conditions under ginseng shade structures.
