export type PrintAgent = { endpoint: string; token: string };
export function pulseDrawer(agent: PrintAgent | null | undefined, receipt: string): Promise<boolean>;
export function printReceipt(agent: PrintAgent | null | undefined, receipt: string, root: Element | null): Promise<boolean>;
