package my.sinimart.pos;

import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothSocket;
import android.content.Context;
import android.content.SharedPreferences;

import java.io.IOException;
import java.io.OutputStream;
import java.util.UUID;

/**
 * Sends ESC/POS bytes to the receipt printer over Bluetooth (SPP).
 * Built-in printers appear as paired Bluetooth devices:
 *  - Sunmi (V3 Plus, D3 mini, ...): "InnerPrinter"
 *  - iMin (Swan 2 Pro, ...): "BluetoothPrinter"
 * Any other paired Bluetooth receipt printer works too.
 */
class Printer {
    static final UUID SPP = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB");
    final Context ctx;
    final SharedPreferences prefs;
    BluetoothSocket socket;
    String connectedName = null;

    Printer(Context ctx, SharedPreferences prefs) { this.ctx = ctx; this.prefs = prefs; }

    synchronized boolean print(byte[] data) {
        for (int attempt = 0; attempt < 2; attempt++) {
            try {
                connect();
                OutputStream out = socket.getOutputStream();
                for (int i = 0; i < data.length; i += 4096) out.write(data, i, Math.min(4096, data.length - i));
                out.flush();
                return true;
            } catch (Exception e) {
                close();
            }
        }
        return false;
    }

    private void connect() throws IOException {
        if (socket != null && socket.isConnected()) return;
        BluetoothAdapter a = BluetoothAdapter.getDefaultAdapter();
        if (a == null) throw new IOException("No Bluetooth");
        BluetoothDevice dev = pick(a);
        if (dev == null) throw new IOException("No printer");
        try { a.cancelDiscovery(); } catch (SecurityException ignored) { }
        socket = dev.createRfcommSocketToServiceRecord(SPP);
        socket.connect();
        connectedName = dev.getName();
    }

    private BluetoothDevice pick(BluetoothAdapter a) {
        String saved = prefs.getString("printer", null);
        BluetoothDevice best = null;
        int bestScore = 0;
        for (BluetoothDevice d : a.getBondedDevices()) {
            if (saved != null && saved.equals(d.getAddress())) return d;
            String n = d.getName() == null ? "" : d.getName().toLowerCase();
            int score = n.equals("innerprinter") ? 10 : n.equals("bluetoothprinter") ? 9 : n.contains("printer") ? 5 : n.contains("pos") || n.contains("rpp") || n.contains("mtp") ? 2 : 0;
            if (score > bestScore) { bestScore = score; best = d; }
        }
        return best;
    }

    String name() {
        if (connectedName != null) return connectedName;
        try {
            BluetoothAdapter a = BluetoothAdapter.getDefaultAdapter();
            if (a == null) return "none";
            BluetoothDevice d = pick(a);
            return d == null ? "not found" : d.getName();
        } catch (SecurityException e) { return "needs Bluetooth permission"; }
    }

    synchronized void close() {
        try { if (socket != null) socket.close(); } catch (IOException ignored) { }
        socket = null;
        connectedName = null;
    }

    // ESC p (standard drawer pulse) + Sunmi drawer command
    static byte[] drawer() { return new byte[]{0x1b, 0x70, 0x00, 0x19, (byte) 0xfa, 0x10, 0x14, 0x00, 0x00, 0x00}; }

    static byte[] testPage() {
        String t = "\n      SINI MART\n   Printer test OK\n\n\n\n";
        byte[] body = t.getBytes();
        byte[] out = new byte[body.length + 5];
        out[0] = 0x1b; out[1] = 0x40; // init
        System.arraycopy(body, 0, out, 2, body.length);
        out[out.length - 3] = 0x1d; out[out.length - 2] = 0x56; out[out.length - 1] = 0x00; // cut
        return out;
    }
}
