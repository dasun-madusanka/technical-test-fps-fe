-- Device guests + richer match history. Purely additive: safe to deploy while
-- the previous app version is still running.

-- AlterTable
ALTER TABLE "User" ADD COLUMN "isGuest" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "User" ADD COLUMN "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- Existing auto-created guests used this e-mail domain
UPDATE "User" SET "isGuest" = true WHERE "email" LIKE '%@xarena.guest';

-- AlterTable
ALTER TABLE "MatchResult" ADD COLUMN "mode" TEXT NOT NULL DEFAULT 'arena';
ALTER TABLE "MatchResult" ADD COLUMN "headshots" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "MatchResult" ADD COLUMN "bestStreak" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "MatchResult" ADD COLUMN "damage" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "MatchResult" ADD COLUMN "placement" INTEGER;
ALTER TABLE "MatchResult" ADD COLUMN "xpGained" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "MatchResult" ADD COLUMN "ratingDelta" INTEGER NOT NULL DEFAULT 0;

-- CreateIndex
CREATE INDEX "User_isGuest_kills_idx" ON "User"("isGuest", "kills");
