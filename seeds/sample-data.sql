-- Sample data for a live serve. database, with no users (CU-86bd4ax0b).
--
-- Loads the same ministries, roles, event templates and schedule as seed.js,
-- but no users, no qualifications and no filled slots, so there are no
-- logins with a known password. Every slot on every event starts open.
--
-- How to run: paste this whole file into the Neon SQL Editor and run it,
-- or run  psql "$DATABASE_URL" -f seeds/sample-data.sql
--
-- It runs as one statement, so it loads everything or nothing. It refuses to
-- run if any ministries, roles, templates or events already exist, so it can
-- never duplicate or overwrite data. Users are not touched.
--
-- Times are set in America/New_York, from last week to five weeks out.
-- Keep the lists below in step with seed.js.

DO $$
DECLARE
  tz    CONSTANT text := 'America/New_York';
  today CONSTANT date := (now() AT TIME ZONE tz)::date;
  d     date;
  s     timestamptz;
BEGIN
  IF EXISTS (SELECT 1 FROM ministries)
     OR EXISTS (SELECT 1 FROM roles)
     OR EXISTS (SELECT 1 FROM event_templates)
     OR EXISTS (SELECT 1 FROM scheduled_events) THEN
    RAISE EXCEPTION 'serve. already has ministries, roles, templates or events, so the sample data was not loaded. Nothing was changed.';
  END IF;

  INSERT INTO ministries (m_name)
  VALUES ('Worship'), ('Production'), ('Kids'), ('Guest Services'), ('Students');

  INSERT INTO roles (r_title, m_id)
  SELECT v.title, m.m_id
  FROM (VALUES
    (1,  'Worship',        'Vocals'),
    (2,  'Worship',        'Acoustic Guitar'),
    (3,  'Worship',        'Electric Guitar'),
    (4,  'Worship',        'Bass'),
    (5,  'Worship',        'Drums'),
    (6,  'Worship',        'Keys'),
    (7,  'Production',     'Sound'),
    (8,  'Production',     'Lyrics/Slides'),
    (9,  'Production',     'Lighting'),
    (10, 'Production',     'Livestream Camera'),
    (11, 'Kids',           'Nursery Lead'),
    (12, 'Kids',           'Nursery Helper'),
    (13, 'Kids',           'Elementary Teacher'),
    (14, 'Kids',           'Check-in'),
    (15, 'Guest Services', 'Greeter'),
    (16, 'Guest Services', 'Usher'),
    (17, 'Guest Services', 'Parking'),
    (18, 'Guest Services', 'Coffee Bar'),
    (19, 'Students',       'Small Group Leader'),
    (20, 'Students',       'Event Setup')
  ) AS v(ord, ministry, title)
  JOIN ministries m ON m.m_name = v.ministry
  ORDER BY v.ord;

  INSERT INTO event_templates (et_name, et_descr, m_id)
  SELECT v.name, v.descr, m.m_id
  FROM (VALUES
    (1, 'Sunday Morning Service',   'Main 10:30am worship gathering.',      'Worship'),
    (2, 'Wednesday Night Students', 'Midweek youth gathering, 6:30–8pm.',   'Students'),
    (3, 'Worship Night',            'Monthly evening of extended worship.', 'Worship')
  ) AS v(ord, name, descr, ministry)
  JOIN ministries m ON m.m_name = v.ministry
  ORDER BY v.ord;

  -- The roles each template needs, one slot per row.
  INSERT INTO event_template_required_roles (r_id, et_id)
  SELECT r.r_id, t.et_id
  FROM (
    SELECT 'Sunday Morning Service' AS template, role, ord
    FROM unnest(ARRAY[
      'Vocals', 'Acoustic Guitar', 'Bass', 'Drums', 'Keys',
      'Sound', 'Lyrics/Slides', 'Livestream Camera',
      'Greeter', 'Usher', 'Parking', 'Coffee Bar',
      'Nursery Lead', 'Nursery Helper', 'Elementary Teacher', 'Check-in'
    ]) WITH ORDINALITY AS a(role, ord)
    UNION ALL
    SELECT 'Wednesday Night Students', role, 100 + ord
    FROM unnest(ARRAY['Small Group Leader', 'Event Setup', 'Sound', 'Vocals'])
      WITH ORDINALITY AS a(role, ord)
    UNION ALL
    SELECT 'Worship Night', role, 200 + ord
    FROM unnest(ARRAY[
      'Vocals', 'Electric Guitar', 'Bass', 'Drums', 'Keys', 'Sound', 'Lighting', 'Lyrics/Slides'
    ]) WITH ORDINALITY AS a(role, ord)
  ) AS v
  JOIN roles r ON r.r_title = v.role
  JOIN event_templates t ON t.et_name = v.template
  ORDER BY v.ord;

  -- Last week plus the next five weeks of Sundays and Wednesdays.
  FOR w IN -1..5 LOOP
    d := today + ((7 - extract(dow FROM today)::int) % 7) + 7 * w;          -- Sunday
    s := (d + time '10:30') AT TIME ZONE tz;
    INSERT INTO scheduled_events (et_id, location, start_time, end_time)
    SELECT et_id, 'Main Auditorium', s, s + interval '90 minutes'
    FROM event_templates WHERE et_name = 'Sunday Morning Service';

    d := today + ((3 - extract(dow FROM today)::int + 7) % 7) + 7 * w;      -- Wednesday
    s := (d + time '18:30') AT TIME ZONE tz;
    INSERT INTO scheduled_events (et_id, location, start_time, end_time)
    SELECT et_id, 'Student Center', s, s + interval '90 minutes'
    FROM event_templates WHERE et_name = 'Wednesday Night Students';
  END LOOP;

  -- One Worship Night, on the Friday two weeks out.
  d := today + ((5 - extract(dow FROM today)::int + 7) % 7) + 14;
  s := (d + time '19:00') AT TIME ZONE tz;
  INSERT INTO scheduled_events (et_id, location, start_time, end_time)
  SELECT et_id, 'Main Auditorium', s, s + interval '120 minutes'
  FROM event_templates WHERE et_name = 'Worship Night';

  RAISE NOTICE 'Loaded 5 ministries, 20 roles, 3 templates and 15 events. No users were added.';
END $$;
