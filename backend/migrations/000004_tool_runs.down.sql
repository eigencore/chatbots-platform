DROP TABLE IF EXISTS tool_runs;

DELETE FROM tool_versions WHERE invocation_type = 'expression';
ALTER TABLE tool_versions DROP CONSTRAINT tool_versions_invocation_type_check;
ALTER TABLE tool_versions ADD CONSTRAINT tool_versions_invocation_type_check
    CHECK (invocation_type IN ('http', 'internal', 'mcp', 'cloud_task', 'pubsub', 'mock'));
