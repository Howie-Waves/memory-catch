/**
 * First line of the system prompt of each non-chat task. Lets the rule-based
 * fake model (tests / demo mode) recognise what it is being asked to do.
 */
export const TASK_MARKERS = {
  enrich: '[任务: enrich]',
  sessionName: '[任务: session_name]',
  topicName: '[任务: topic_name]',
  connectionTest: '[任务: connection_test]',
} as const;
