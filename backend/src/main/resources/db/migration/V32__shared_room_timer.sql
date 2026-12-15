-- Paket D: ortak oda sayacı (W11) ve sunucu sayacında kronometre kipi (W12).
--
-- rooms.shared_timer: odanın sayacı kişisel (false, varsayılan: mevcut odalar değişmez) ya da ortak (true). Ortak
--   odada sayacı yalnız sahip yönetir, içerideki herkes aynı sayacı görür.
-- timer_states: kişinin kendi sayacı artık kronometre de olabilir (mode). Kronometre çalışırken started_at, o koşudan
--   önce sayılan saniyeler elapsed_seconds'ta durur; pomodoro eskisi gibi ends_at kullanır.
-- room_timers: odanın ortak sayacı; timer_states ile aynı kolonlar, anahtar oda.
-- timer_commands: aynı komut kimliği hafızası ortak sayaç için de kullanılır (room_id dolu, user_id komutu gönderen
--   sahip); kronometre kolonları da saklanır ki tekrarlanan komut aynı cevabı alsın.

ALTER TABLE rooms ADD COLUMN shared_timer boolean NOT NULL DEFAULT false;

ALTER TABLE timer_states
    ADD COLUMN mode            varchar(10) NOT NULL DEFAULT 'POMODORO',
    ADD COLUMN started_at      timestamptz,
    ADD COLUMN elapsed_seconds integer     NOT NULL DEFAULT 0;

ALTER TABLE timer_states DROP CONSTRAINT timer_states_ends_at_only_running;

ALTER TABLE timer_states
    ADD CONSTRAINT timer_states_mode_valid CHECK (mode IN ('POMODORO', 'STOPWATCH')),
    ADD CONSTRAINT timer_states_elapsed_not_negative CHECK (elapsed_seconds >= 0),
    ADD CONSTRAINT timer_states_running_clock CHECK (
        (mode = 'POMODORO' AND started_at IS NULL AND (status = 'RUNNING') = (ends_at IS NOT NULL))
        OR (mode = 'STOPWATCH' AND ends_at IS NULL AND (status = 'RUNNING') = (started_at IS NOT NULL)));

CREATE TABLE room_timers (
    room_id                uuid PRIMARY KEY REFERENCES rooms (id) ON DELETE CASCADE,
    mode                   varchar(10) NOT NULL DEFAULT 'POMODORO',
    preset                 varchar(10) NOT NULL DEFAULT '25-5',
    phase                  varchar(10) NOT NULL DEFAULT 'FOCUS',
    status                 varchar(10) NOT NULL DEFAULT 'IDLE',
    ends_at                timestamptz,
    remaining_seconds      integer     NOT NULL,
    started_at             timestamptz,
    elapsed_seconds        integer     NOT NULL DEFAULT 0,
    version                bigint      NOT NULL DEFAULT 0,
    completed_focus_blocks integer     NOT NULL DEFAULT 0,
    created_at             timestamptz NOT NULL DEFAULT now(),
    updated_at             timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT room_timers_mode_valid CHECK (mode IN ('POMODORO', 'STOPWATCH')),
    CONSTRAINT room_timers_preset_valid CHECK (preset IN ('25-5', '50-10', '90-15')),
    CONSTRAINT room_timers_phase_valid CHECK (phase IN ('FOCUS', 'BREAK')),
    CONSTRAINT room_timers_status_valid CHECK (status IN ('IDLE', 'RUNNING', 'PAUSED')),
    CONSTRAINT room_timers_running_clock CHECK (
        (mode = 'POMODORO' AND started_at IS NULL AND (status = 'RUNNING') = (ends_at IS NOT NULL))
        OR (mode = 'STOPWATCH' AND ends_at IS NULL AND (status = 'RUNNING') = (started_at IS NOT NULL))),
    CONSTRAINT room_timers_idle_is_focus CHECK (status <> 'IDLE' OR phase = 'FOCUS'),
    CONSTRAINT room_timers_remaining_positive CHECK (remaining_seconds > 0),
    CONSTRAINT room_timers_elapsed_not_negative CHECK (elapsed_seconds >= 0),
    CONSTRAINT room_timers_version_not_negative CHECK (version >= 0),
    CONSTRAINT room_timers_blocks_not_negative CHECK (completed_focus_blocks >= 0)
);

CREATE TRIGGER room_timers_set_updated_at BEFORE UPDATE ON room_timers
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE timer_commands
    ADD COLUMN room_id         uuid REFERENCES rooms (id) ON DELETE CASCADE,
    ADD COLUMN mode            varchar(10) NOT NULL DEFAULT 'POMODORO',
    ADD COLUMN started_at      timestamptz,
    ADD COLUMN elapsed_seconds integer     NOT NULL DEFAULT 0;

ALTER TABLE timer_commands DROP CONSTRAINT timer_commands_type_valid;
ALTER TABLE timer_commands ADD CONSTRAINT timer_commands_type_valid
    CHECK (type IN ('START', 'PAUSE', 'RESUME', 'SKIP', 'RESET', 'SET_PRESET', 'SET_MODE'));

-- Kişinin kendi komutları kişi başına, ortak sayaç komutları oda başına tekildir.
DROP INDEX timer_commands_user_command_key;
CREATE UNIQUE INDEX timer_commands_user_command_key ON timer_commands (user_id, command_id) WHERE room_id IS NULL;
CREATE UNIQUE INDEX timer_commands_room_command_key ON timer_commands (room_id, command_id) WHERE room_id IS NOT NULL;
