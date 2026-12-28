-- One row per device per charger: a new report replaces that device's earlier one.
CREATE TABLE reports (
  charger TEXT NOT NULL,
  device  TEXT NOT NULL,
  status  TEXT NOT NULL CHECK (status IN ('worked', 'down')),
  at      INTEGER NOT NULL,
  PRIMARY KEY (charger, device)
);
CREATE INDEX reports_at ON reports (at);
CREATE INDEX reports_device ON reports (device, at);
