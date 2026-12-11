CREATE FUNCTION "bump_row_version"() RETURNS trigger AS $$
BEGIN
  IF current_setting('arrivo.keep_version', true) = 'on'
     OR (to_jsonb(NEW) - 'position' - 'version' - 'updated_at') = (to_jsonb(OLD) - 'position' - 'version' - 'updated_at') THEN
    NEW.version = OLD.version;
  ELSE
    NEW.version = OLD.version + 1;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE TRIGGER "trips_bump_version" BEFORE UPDATE ON "trips" FOR EACH ROW EXECUTE FUNCTION "bump_row_version"();--> statement-breakpoint
CREATE TRIGGER "days_bump_version" BEFORE UPDATE ON "days" FOR EACH ROW EXECUTE FUNCTION "bump_row_version"();--> statement-breakpoint
CREATE TRIGGER "events_bump_version" BEFORE UPDATE ON "events" FOR EACH ROW EXECUTE FUNCTION "bump_row_version"();--> statement-breakpoint
CREATE TRIGGER "reservations_bump_version" BEFORE UPDATE ON "reservations" FOR EACH ROW EXECUTE FUNCTION "bump_row_version"();--> statement-breakpoint
CREATE TRIGGER "expenses_bump_version" BEFORE UPDATE ON "expenses" FOR EACH ROW EXECUTE FUNCTION "bump_row_version"();--> statement-breakpoint
CREATE TRIGGER "documents_bump_version" BEFORE UPDATE ON "documents" FOR EACH ROW EXECUTE FUNCTION "bump_row_version"();--> statement-breakpoint
CREATE TRIGGER "trip_packing_lists_bump_version" BEFORE UPDATE ON "trip_packing_lists" FOR EACH ROW EXECUTE FUNCTION "bump_row_version"();--> statement-breakpoint
CREATE TRIGGER "packing_items_bump_version" BEFORE UPDATE ON "packing_items" FOR EACH ROW EXECUTE FUNCTION "bump_row_version"();--> statement-breakpoint
CREATE TRIGGER "itinerary_checklists_bump_version" BEFORE UPDATE ON "itinerary_checklists" FOR EACH ROW EXECUTE FUNCTION "bump_row_version"();--> statement-breakpoint
CREATE TRIGGER "checklist_items_bump_version" BEFORE UPDATE ON "checklist_items" FOR EACH ROW EXECUTE FUNCTION "bump_row_version"();--> statement-breakpoint
CREATE TRIGGER "itinerary_notes_bump_version" BEFORE UPDATE ON "itinerary_notes" FOR EACH ROW EXECUTE FUNCTION "bump_row_version"();--> statement-breakpoint
CREATE TRIGGER "notes_bump_version" BEFORE UPDATE ON "notes" FOR EACH ROW EXECUTE FUNCTION "bump_row_version"();
