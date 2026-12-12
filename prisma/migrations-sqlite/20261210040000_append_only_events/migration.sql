-- The writing log is append-only. These triggers make the database itself
-- refuse to change or remove a logged event, whatever code is running.
CREATE TRIGGER "Event_no_update"
BEFORE UPDATE ON "Event"
BEGIN
  SELECT RAISE(ABORT, 'The event log is append-only: events cannot be changed');
END;

CREATE TRIGGER "Event_no_delete"
BEFORE DELETE ON "Event"
BEGIN
  SELECT RAISE(ABORT, 'The event log is append-only: events cannot be deleted');
END;
