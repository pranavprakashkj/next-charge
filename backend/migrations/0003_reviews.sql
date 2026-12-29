-- People who signed in with Google. google is Google's number for the account. We don't keep the email address.
CREATE TABLE users (
  id      TEXT PRIMARY KEY,
  google  TEXT NOT NULL UNIQUE,
  name    TEXT NOT NULL,
  admin   INTEGER NOT NULL DEFAULT 0, -- 1 can hide reviews. Set by hand, see README.
  blocked INTEGER NOT NULL DEFAULT 0, -- 1 can no longer post or flag
  created INTEGER NOT NULL
);
-- token is a hash, so a copy of this table can't be used to sign in as anyone.
CREATE TABLE sessions (
  token   TEXT PRIMARY KEY,
  user    TEXT NOT NULL,
  expires INTEGER NOT NULL
);
CREATE INDEX sessions_user ON sessions (user);
CREATE TABLE reviews (
  id      TEXT PRIMARY KEY,
  charger TEXT NOT NULL,
  user    TEXT NOT NULL,
  stars   INTEGER NOT NULL CHECK (stars BETWEEN 1 AND 5),
  text    TEXT NOT NULL,
  car     TEXT NOT NULL,
  checked INTEGER NOT NULL CHECK (checked IN (0, 1)), -- their phone placed them at the station
  state   TEXT NOT NULL DEFAULT 'shown' CHECK (state IN ('shown', 'hidden', 'cleared')), -- cleared: looked at and fine, so flags no longer hide it
  at      INTEGER NOT NULL,
  edited  INTEGER NOT NULL,
  UNIQUE (charger, user)
);
CREATE INDEX reviews_user ON reviews (user, edited);
CREATE TABLE review_flags (
  review TEXT NOT NULL,
  user   TEXT NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN ('spam', 'abuse', 'false', 'private')),
  at     INTEGER NOT NULL,
  PRIMARY KEY (review, user)
);
CREATE INDEX review_flags_user ON review_flags (user, at);
