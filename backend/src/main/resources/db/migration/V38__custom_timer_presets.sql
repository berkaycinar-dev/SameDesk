-- Custom pomodoro lengths: a preset is any "focus-break" id with focus 5-180 and break 1-60 minutes, not only the
-- three ready-made ones (TimerPreset.PATTERN). Existing rows already match. V37 belongs to another change.
ALTER TABLE timer_states
    DROP CONSTRAINT timer_states_preset_valid,
    ADD CONSTRAINT timer_states_preset_valid
        CHECK (preset ~ '^([5-9]|[1-9][0-9]|1[0-7][0-9]|180)-([1-9]|[1-5][0-9]|60)$');

ALTER TABLE room_timers
    DROP CONSTRAINT room_timers_preset_valid,
    ADD CONSTRAINT room_timers_preset_valid
        CHECK (preset ~ '^([5-9]|[1-9][0-9]|1[0-7][0-9]|180)-([1-9]|[1-5][0-9]|60)$');

ALTER TABLE point_events
    DROP CONSTRAINT point_events_preset_valid,
    ADD CONSTRAINT point_events_preset_valid
        CHECK (preset ~ '^([5-9]|[1-9][0-9]|1[0-7][0-9]|180)-([1-9]|[1-5][0-9]|60)$');
