CREATE TABLE shift_presets (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name varchar(30) NOT NULL CHECK (length(trim(name)) > 0),
    day_mask smallint CHECK (day_mask BETWEEN 1 AND 127),
    start_time time,
    end_time time,
    break_minutes integer,
    CHECK (
      (day_mask IS NOT NULL AND start_time IS NULL AND end_time IS NULL AND break_minutes IS NULL)
      OR (day_mask IS NULL AND start_time IS NOT NULL AND end_time IS NOT NULL AND break_minutes IS NOT NULL
          AND break_minutes >= 0 AND break_minutes <
          extract(epoch FROM end_time - start_time) / 60 + CASE WHEN end_time <= start_time THEN 1440 ELSE 0 END)
    )
);
CREATE UNIQUE INDEX shift_preset_names ON shift_presets ((day_mask IS NULL), lower(trim(name)));

-- Sunday is bit 0. These are editable suggestions, never scheduled shifts.
INSERT INTO shift_presets(name, day_mask) VALUES ('주 3일', 42), ('주 5일', 62), ('주말', 65);
INSERT INTO shift_presets(name, start_time, end_time, break_minutes)
VALUES ('주간', '10:00', '15:00', 30), ('야간', '17:00', '23:00', 0);
