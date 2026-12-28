-- Run only against the separately authorized PathOS search database.
-- Never run against an Aftercare or Carey database.
CREATE TABLE IF NOT EXISTS search_moments (
  journey_id uuid PRIMARY KEY,
  snapshot bytea,
  report jsonb NOT NULL DEFAULT '{"events":[]}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS search_moments_updated ON search_moments(updated_at DESC);
