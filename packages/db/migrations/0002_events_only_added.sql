-- Events are the record of what the reader did. They're never changed or deleted.
CREATE FUNCTION events_only_added() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'events can only be added, not changed or deleted';
END
$$;
--> statement-breakpoint
CREATE TRIGGER events_only_added BEFORE UPDATE OR DELETE OR TRUNCATE ON events
  FOR EACH STATEMENT EXECUTE FUNCTION events_only_added();
