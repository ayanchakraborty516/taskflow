-- CreateTable
CREATE TABLE "session_families" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "revoked_at" TIMESTAMP(3),

    CONSTRAINT "session_families_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "session_families_user_id_expires_at_revoked_at_idx" ON "session_families"("user_id", "expires_at", "revoked_at");

-- Populate session_families from existing sessions using earliest reliable records
INSERT INTO "session_families" ("id", "user_id", "created_at", "expires_at", "revoked_at")
SELECT 
    s."family_id" AS "id",
    s."user_id",
    MIN(s."created_at") AS "created_at",
    MIN(s."created_at") + INTERVAL '30 days' AS "expires_at",
    CASE 
        WHEN COUNT(*) FILTER (WHERE s."revoked_at" IS NULL) = 0 THEN MAX(s."revoked_at")
        ELSE NULL
    END AS "revoked_at"
FROM "sessions" s
GROUP BY s."family_id", s."user_id"
ON CONFLICT ("id") DO NOTHING;

-- AddForeignKey
ALTER TABLE "session_families" ADD CONSTRAINT "session_families_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_family_id_fkey" FOREIGN KEY ("family_id") REFERENCES "session_families"("id") ON DELETE CASCADE ON UPDATE CASCADE;
