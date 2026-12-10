-- How far and how long each page view was read. One row per page load: id is random, made by
-- hit.js when the page loads and kept only in that page's memory, so it links nothing across
-- loads, days or visitors. hit.js reports each time the tab is hidden, and every report
-- keeps the larger of the stored and new numbers, so the row ends at the load's totals.
-- day, path and referrer are the first report's.
--   seconds  engaged time: the tab visible and some scroll, key, click or touch in the
--            last 2 minutes (hit.js IDLE_MS)
--   depth    0-100, how much of the text the reader's screen has reached; 100 is the end
--            of the text (the like row on a post, the bottom of the page elsewhere)
CREATE TABLE reads (
  id       TEXT PRIMARY KEY,
  day      TEXT NOT NULL,
  path     TEXT NOT NULL,
  referrer TEXT NOT NULL,
  seconds  INTEGER NOT NULL,
  depth    INTEGER NOT NULL
) WITHOUT ROWID;

CREATE INDEX reads_day ON reads (day, path);
