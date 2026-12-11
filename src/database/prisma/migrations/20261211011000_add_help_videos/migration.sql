-- CreateTable
CREATE TABLE IF NOT EXISTS "help_videos" (
    "moduleId" TEXT NOT NULL,
    "frPath" TEXT,
    "woPath" TEXT,
    "duration" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "help_videos_pkey" PRIMARY KEY ("moduleId")
);
