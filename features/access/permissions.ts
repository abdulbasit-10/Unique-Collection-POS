export type Capability = "inventory" | "reports" | "returnOverrides" | "discountApproval" | "printTemplates";

const defaults = "inventory,reports,returnOverrides,discountApproval,printTemplates";

/** Owner retains administration. Manager access can be narrowed by the installation. */
export function may(role: string, capability: Capability) {
  const managerCapabilities = (process.env.POS_MANAGER_PERMISSIONS ?? defaults).split(",").map((value) => value.trim());
  return role === "OWNER" || (role === "MANAGER" && managerCapabilities.includes(capability));
}
