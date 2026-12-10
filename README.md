# Syria Drought & Grain



Syria Drought & Grain is a bilingual dashboard that helps agricultural planners and government teams monitor wheat and barley in Syria. It brings together historical crop-production data, weather and seasonal indicators, Euphrates Lake area monitoring, and a Telegram bot for voluntary harvest reports.

## Links

- Website: https://syria-drought-grain-akrameldebs-dev.apps.rm3.7wse.p1.openshiftapps.com/
- Telegram bot: https://t.me/SyriaDroughtBot (@SyriaDroughtBot)
- Video walkthrough: https://youtu.be/a2ZhFH4eQ30

Website availability: This preview link may stop working after a few days because the hosting service is available for a limited time. When you open the website, make sure the connection-status dot is green; the website’s full features work when it is green.

## Platform sections

### Wheat and barley analysis

The dashboard presents historical crop-production data and model results. The wheat model uses two linked Ridge models: one estimates yield, and the other estimates harvested area. Their estimates are combined to calculate production. Inputs include seasonal rainfall, temperature, soil moisture, and vegetation-health indicators, as well as information from previous years. In a chronological back-test from 2017 to 2024, 7 of 8 yearly estimates were within ±20% of reported production, and WAPE was 11.60%.

The barley ASI + Ridge model was back-tested on historical data from 2002 to 2024. 11 of 23 yearly estimates were within ±20% of reported production, and WAPE was 38.90%. These are historical test results, not proof of future accuracy. WAPE is the sum of absolute prediction errors divided by the total reported production, expressed as a percentage.

### Additional approaches to the barley-model challenge

The barley model performed below expectations because actual production is affected by more than weather. In recent years, some farmers harvested only part of their crop because barley prices were low or fuel was unavailable. We adopted two complementary approaches:

1. Low-production classification: A season is classified as low when estimated production is below 90% of the median production in the previous 10 years. We tested this classification retrospectively for February, March, and April across 23 seasons (2002–2024).

- February: 13 of 23 classifications were correct; 5 of 10 low-production seasons were detected, with 5 false alarms.
- March: 17 of 23 were correct; 5 of 10 low-production seasons were detected, with 1 false alarm.
- April: 18 of 23 were correct; 7 of 10 low-production seasons were detected, with 2 false alarms.

2. Telegram harvest-reporting bot: Farmers can voluntarily report the crop, season, governorate and area, planted area, expected harvest percentage, and challenges. They can later add the area actually harvested or view their reports. These reports provide information from the field, but they are not national statistics.

### Seasonal monitoring

The seasonal timeline follows four approximate stages: establishment, vegetative growth and tillering, stem extension and flowering, and grain filling and ripening. It compares rainfall, temperature, and vegetation-stress indicators with historical averages and presents five similar Syrian seasons. These stages and comparisons are exploratory tools for studying how the season develops; they are not independent production forecasts.

### Weather

The website displays weather forecasts for Syrian governorates, along with forecast-based signals that may deserve attention. These are informational signals, not official warnings. Forecasts are kept separate from historical records.

### Euphrates Lake monitoring

This section tracks changes in the lake’s surface area using satellite data and presents an exploratory comparison with rainfall anomalies. The data showed an inverse pattern, but the number of seasons is small. This does not establish a causal relationship between rainfall and lake area, or measure the volume of water stored in the lake.

## Data sources and limitations

Data sources include NASA POWER for historical weather, FAO GIEWS/ASIS for vegetation-stress indicators, FAOSTAT for crop-production records, and Open-Meteo for short-range weather forecasts. Coverage and geographic definitions vary between sources, and some seasonal stages are approximate.

## Run the website locally

To run the website locally, open the folder containing server.mjs in VS Code. Open Terminal → New Terminal, run node server.mjs, and leave the terminal running. When it says the website is listening on port 8080, open http://localhost:8080 in your browser.

