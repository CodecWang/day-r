BEGIN;
ALTER TABLE "Album" ADD COLUMN "featuredAt" TIMESTAMPTZ(3);

CREATE FUNCTION track_album_feature() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' OR NEW.featured IS DISTINCT FROM OLD.featured THEN
        NEW."featuredAt" := CASE WHEN NEW.featured THEN clock_timestamp() END;
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER track_album_feature BEFORE INSERT OR UPDATE OF featured ON "Album"
    FOR EACH ROW EXECUTE FUNCTION track_album_feature();
COMMIT;
