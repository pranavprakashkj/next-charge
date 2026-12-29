-- Replaces the reports table. checked = 1 means the driver's phone placed them at the station.
-- "Busy" is kept apart, because a queue doesn't tell us whether the charger works.
CREATE TABLE station_reports (
  charger TEXT NOT NULL,
  device  TEXT NOT NULL,
  kind    TEXT NOT NULL CHECK (kind IN ('state', 'busy')),
  status  TEXT NOT NULL CHECK (status IN ('worked', 'down', 'busy')),
  reason  TEXT CHECK (reason IN ('broken', 'missing', 'busy', 'blocked')),
  checked INTEGER NOT NULL CHECK (checked IN (0, 1)),
  at      INTEGER NOT NULL, -- when they were there
  sent    INTEGER NOT NULL, -- when we received it
  PRIMARY KEY (charger, device, kind)
);
CREATE INDEX station_reports_at ON station_reports (at);
CREATE INDEX station_reports_device ON station_reports (device, sent);
INSERT INTO station_reports SELECT charger, device, 'state', status, CASE status WHEN 'down' THEN 'broken' END, 0, at, at FROM reports;
