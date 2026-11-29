ALTER TABLE harvest_reports
ADD COLUMN season_label TEXT
CHECK (
  season_label IS NULL OR (
    season_label GLOB '[0-9][0-9][0-9][0-9]/[0-9][0-9]'
    AND CAST(substr(season_label, 1, 4) AS INTEGER) = season_year
    AND CAST(substr(season_label, 6, 2) AS INTEGER) = ((season_year + 1) % 100)
  )
);
