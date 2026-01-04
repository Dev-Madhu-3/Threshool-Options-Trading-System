-- CreateTable
CREATE TABLE "MarketSnapshot" (
    "id" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "expiry" TIMESTAMP(3) NOT NULL,
    "timestamp" TIMESTAMP(3) NOT NULL,
    "underlyingPrice" DOUBLE PRECISION NOT NULL,
    "regime" TEXT,
    "regimeConfidence" DOUBLE PRECISION,

    CONSTRAINT "MarketSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OptionData" (
    "id" TEXT NOT NULL,
    "snapshotId" TEXT NOT NULL,
    "strike" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "ltp" DOUBLE PRECISION NOT NULL,
    "bid" DOUBLE PRECISION NOT NULL,
    "ask" DOUBLE PRECISION NOT NULL,
    "spread" DOUBLE PRECISION NOT NULL,
    "volume" INTEGER NOT NULL,
    "volumeChange" INTEGER NOT NULL,
    "openInterest" INTEGER NOT NULL,
    "oiChange" INTEGER NOT NULL,
    "impliedVol" DOUBLE PRECISION NOT NULL,
    "delta" DOUBLE PRECISION NOT NULL,
    "gamma" DOUBLE PRECISION NOT NULL,
    "theta" DOUBLE PRECISION NOT NULL,
    "vega" DOUBLE PRECISION NOT NULL,
    "liquidityScore" DOUBLE PRECISION NOT NULL,
    "isATM" BOOLEAN NOT NULL,
    "distanceFromATM" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "OptionData_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TheoryScore" (
    "id" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "timestamp" TIMESTAMP(3) NOT NULL,
    "theoryType" TEXT NOT NULL,
    "score" DOUBLE PRECISION NOT NULL,
    "isValid" BOOLEAN NOT NULL,
    "explanation" JSONB NOT NULL,
    "snapshotId" TEXT NOT NULL,

    CONSTRAINT "TheoryScore_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Confluence" (
    "id" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "timestamp" TIMESTAMP(3) NOT NULL,
    "score" DOUBLE PRECISION NOT NULL,
    "theories" JSONB NOT NULL,
    "isValid" BOOLEAN NOT NULL,
    "explanation" JSONB NOT NULL,
    "snapshotId" TEXT NOT NULL,

    CONSTRAINT "Confluence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Trade" (
    "id" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "timestamp" TIMESTAMP(3) NOT NULL,
    "entryTime" TIMESTAMP(3) NOT NULL,
    "exitTime" TIMESTAMP(3),
    "status" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "strikes" JSONB NOT NULL,
    "expiry" TIMESTAMP(3) NOT NULL,
    "entryPrice" DOUBLE PRECISION NOT NULL,
    "exitPrice" DOUBLE PRECISION,
    "quantity" INTEGER NOT NULL,
    "confluenceScore" DOUBLE PRECISION NOT NULL,
    "regimeAtEntry" TEXT NOT NULL,
    "theoriesAtEntry" JSONB NOT NULL,
    "expectedRisk" DOUBLE PRECISION NOT NULL,
    "expectedReward" DOUBLE PRECISION NOT NULL,
    "actualRisk" DOUBLE PRECISION,
    "actualReward" DOUBLE PRECISION,
    "riskRewardRatio" DOUBLE PRECISION NOT NULL,
    "entryReason" JSONB NOT NULL,
    "exitReason" JSONB,
    "brokerOrderId" TEXT,
    "brokerExitOrderId" TEXT,
    "snapshotIdEntry" TEXT,
    "snapshotIdExit" TEXT,

    CONSTRAINT "Trade_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SystemAnalytics" (
    "id" TEXT NOT NULL,
    "timestamp" TIMESTAMP(3) NOT NULL,
    "metric" TEXT NOT NULL,
    "data" JSONB NOT NULL,

    CONSTRAINT "SystemAnalytics_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExpiryList" (
    "id" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "segment" TEXT NOT NULL,
    "expiries" JSONB NOT NULL,
    "lastUpdated" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExpiryList_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MarketSnapshot_symbol_timestamp_idx" ON "MarketSnapshot"("symbol", "timestamp");

-- CreateIndex
CREATE INDEX "MarketSnapshot_expiry_idx" ON "MarketSnapshot"("expiry");

-- CreateIndex
CREATE INDEX "MarketSnapshot_regime_idx" ON "MarketSnapshot"("regime");

-- CreateIndex
CREATE INDEX "OptionData_snapshotId_strike_idx" ON "OptionData"("snapshotId", "strike");

-- CreateIndex
CREATE INDEX "OptionData_impliedVol_idx" ON "OptionData"("impliedVol");

-- CreateIndex
CREATE INDEX "OptionData_openInterest_idx" ON "OptionData"("openInterest");

-- CreateIndex
CREATE INDEX "TheoryScore_symbol_timestamp_theoryType_idx" ON "TheoryScore"("symbol", "timestamp", "theoryType");

-- CreateIndex
CREATE INDEX "TheoryScore_isValid_idx" ON "TheoryScore"("isValid");

-- CreateIndex
CREATE UNIQUE INDEX "Confluence_snapshotId_key" ON "Confluence"("snapshotId");

-- CreateIndex
CREATE INDEX "Confluence_symbol_timestamp_idx" ON "Confluence"("symbol", "timestamp");

-- CreateIndex
CREATE INDEX "Confluence_isValid_idx" ON "Confluence"("isValid");

-- CreateIndex
CREATE INDEX "Trade_symbol_timestamp_idx" ON "Trade"("symbol", "timestamp");

-- CreateIndex
CREATE INDEX "Trade_status_idx" ON "Trade"("status");

-- CreateIndex
CREATE INDEX "Trade_expiry_idx" ON "Trade"("expiry");

-- CreateIndex
CREATE INDEX "SystemAnalytics_timestamp_metric_idx" ON "SystemAnalytics"("timestamp", "metric");

-- CreateIndex
CREATE INDEX "ExpiryList_symbol_idx" ON "ExpiryList"("symbol");

-- CreateIndex
CREATE UNIQUE INDEX "ExpiryList_symbol_segment_key" ON "ExpiryList"("symbol", "segment");

-- AddForeignKey
ALTER TABLE "OptionData" ADD CONSTRAINT "OptionData_snapshotId_fkey" FOREIGN KEY ("snapshotId") REFERENCES "MarketSnapshot"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TheoryScore" ADD CONSTRAINT "TheoryScore_snapshotId_fkey" FOREIGN KEY ("snapshotId") REFERENCES "MarketSnapshot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Confluence" ADD CONSTRAINT "Confluence_snapshotId_fkey" FOREIGN KEY ("snapshotId") REFERENCES "MarketSnapshot"("id") ON DELETE CASCADE ON UPDATE CASCADE;
