-- TCF Canada moved to its own app/database (tcf.sumrendra.com).
-- Data was copied to the "tcf" database and verified before this migration was written.
-- DESTRUCTIVE: apply only after confirming the new site is live (rollback: ~/Documents/Claude/Projects/AILearn-backups/ailearn-20261212.sql).
DROP TABLE IF EXISTS "TcfAttempt";
DROP TABLE IF EXISTS "TcfGrammarMastery";
DROP TABLE IF EXISTS "TcfUnitProgress";
DROP TABLE IF EXISTS "TcfProfile";
DROP TABLE IF EXISTS "AudioAsset";
-- TCF vocabulary flashcard reviews (all card keys start with "tcf-")
DELETE FROM "FlashcardReview" WHERE "cardKey" LIKE 'tcf-%';
-- TCF curriculum progress (none existed at the time of the split)
DELETE FROM "LessonProgress" WHERE "lessonSlug" LIKE 'tcf-%';
