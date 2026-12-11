ALTER TABLE airlines
  ADD COLUMN IF NOT EXISTS name text;

UPDATE airlines
SET name = CASE code
  WHEN '6E' THEN 'IndiGo'
  WHEN 'AI' THEN 'Air India'
  ELSE code
END
WHERE name IS NULL OR btrim(name) = '';

ALTER TABLE airlines
  ALTER COLUMN name SET NOT NULL;
