-- Original MCP input when the runnable snapshot differs.
ALTER TABLE works ADD COLUMN source TEXT;
ALTER TABLE drafts ADD COLUMN source TEXT;
