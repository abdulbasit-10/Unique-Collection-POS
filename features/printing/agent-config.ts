export function printAgentConfig() {
  const token = process.env.POS_PRINT_AGENT_TOKEN;
  const port = Number(process.env.POS_PRINT_AGENT_PORT ?? 4178);
  if (!token || !/^[a-f0-9]{64}$/i.test(token) || !Number.isInteger(port) || port < 1024 || port > 65535) return null;
  return { token, endpoint: `http://127.0.0.1:${port}/job` };
}
