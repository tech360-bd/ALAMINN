-- Preserve links returned by actual read-only Agent research tools on their response.
-- No source is written unless the Agent execution produced a validated HTTPS URL.
ALTER TABLE `AiChatMessage` ADD COLUMN `toolSources` JSON NULL;
