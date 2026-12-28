UPDATE "diagnostics"."runs"
SET "meta" = jsonb_set(
	"meta",
	'{summary}',
	jsonb_build_object('workMs', NULL, 'viewerMs', NULL, 'arFrames', NULL) || ("meta" -> 'summary')
)
WHERE ("meta" -> 'summary' -> 'arFrames') IS NULL;
