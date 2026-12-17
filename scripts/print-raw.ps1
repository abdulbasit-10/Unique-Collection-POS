$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;

public static class PosRawSpool {
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private class Document { public string name; public string output; public string type; }
    [DllImport("winspool.drv", EntryPoint = "OpenPrinterW", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern bool Open(string printer, out IntPtr handle, IntPtr defaults);
    [DllImport("winspool.drv", EntryPoint = "StartDocPrinterW", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern int StartDoc(IntPtr handle, int level, [In] Document document);
    [DllImport("winspool.drv", SetLastError = true)] private static extern bool StartPagePrinter(IntPtr handle);
    [DllImport("winspool.drv", SetLastError = true)] private static extern bool WritePrinter(IntPtr handle, byte[] buffer, int length, out int written);
    [DllImport("winspool.drv", SetLastError = true)] private static extern bool EndPagePrinter(IntPtr handle);
    [DllImport("winspool.drv", SetLastError = true)] private static extern bool EndDocPrinter(IntPtr handle);
    [DllImport("winspool.drv", SetLastError = true)] private static extern bool AbortPrinter(IntPtr handle);
    [DllImport("winspool.drv", SetLastError = true)] private static extern bool ClosePrinter(IntPtr handle);

    public static void Send(string printer, byte[] bytes) {
        IntPtr handle;
        if (!Open(printer, out handle, IntPtr.Zero)) throw new Win32Exception();
        try {
            if (StartDoc(handle, 1, new Document { name = "Unique Collection POS", type = "RAW" }) == 0) throw new Win32Exception();
            try {
                int written;
                if (!StartPagePrinter(handle) || !WritePrinter(handle, bytes, bytes.Length, out written) || written != bytes.Length ||
                    !EndPagePrinter(handle) || !EndDocPrinter(handle)) throw new Win32Exception();
            } catch { AbortPrinter(handle); throw; }
        } finally { ClosePrinter(handle); }
    }
}
'@
if ([string]::IsNullOrWhiteSpace($env:POS_SPOOL_TARGET)) { throw 'A printer queue name is required.' }
[PosRawSpool]::Send($env:POS_SPOOL_TARGET, [Convert]::FromBase64String([Console]::In.ReadToEnd()))
