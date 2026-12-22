-- Enforce provider quota bounds at the database level.
ALTER TABLE "Provider"
ADD CONSTRAINT "provider_quota_check"
CHECK ("usedInPeriod" >= 0 AND "usedInPeriod" <= "monthlyQuota");
