-- DropForeignKey
ALTER TABLE "sessions" DROP CONSTRAINT "sessions_family_id_fkey";

-- CreateIndex
CREATE UNIQUE INDEX "session_families_id_user_id_key" ON "session_families"("id", "user_id");

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_family_id_user_id_fkey" FOREIGN KEY ("family_id", "user_id") REFERENCES "session_families"("id", "user_id") ON DELETE CASCADE ON UPDATE CASCADE;
