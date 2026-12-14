// Keys: press a key on your keyboard, anywhere on your PC (even with the game in front), and it plays a
// sound or does something in the game, like a gift does.
//
// A key is written like the browser names it, with Ctrl / Shift / Alt in front: "F6", "Numpad3",
// "Ctrl+Shift+KeyS". One hidden PowerShell process watches only the keys that are set (it asks Windows
// whether each one is down, 100 times a second) and prints "vk:mods" when one goes down. It doesn't
// stop the key reaching the game, and it closes by itself when Unbound does.
import { spawn } from 'node:child_process';

// the keys that can be used, and their Windows key codes
export const KEY_CODES = {
    Space: 32, PageUp: 33, PageDown: 34, End: 35, Home: 36, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40,
    Insert: 45, Delete: 46, Pause: 19, ScrollLock: 145, Enter: 13, Tab: 9, Backspace: 8,
    NumpadMultiply: 106, NumpadAdd: 107, NumpadSubtract: 109, NumpadDecimal: 110, NumpadDivide: 111,
    Semicolon: 186, Equal: 187, Comma: 188, Minus: 189, Period: 190, Slash: 191, Backquote: 192,
    BracketLeft: 219, Backslash: 220, BracketRight: 221, Quote: 222,
};
for (let i = 0; i < 26; i++) KEY_CODES['Key' + String.fromCharCode(65 + i)] = 65 + i;
for (let i = 0; i < 10; i++) { KEY_CODES['Digit' + i] = 48 + i; KEY_CODES['Numpad' + i] = 96 + i; }
for (let i = 1; i <= 24; i++) KEY_CODES['F' + i] = 111 + i;
const CODE_OF = Object.fromEntries(Object.entries(KEY_CODES).map(([c, v]) => [v, c]));
const MODS = [['Ctrl', 1], ['Shift', 2], ['Alt', 4]];

// "shift+ctrl+f6" -> "Ctrl+Shift+F6" (or '' if it isn't a key that can be used)
export function normKey(spec) {
    const parts = String(spec || '').split('+').map(s => s.trim()).filter(Boolean);
    if (!parts.length) return '';
    const code = Object.keys(KEY_CODES).find(c => c.toLowerCase() === parts[parts.length - 1].toLowerCase());
    if (!code) return '';
    const mods = new Set(parts.slice(0, -1).map(s => s.toLowerCase()));
    return [...MODS.filter(([m]) => mods.has(m.toLowerCase())).map(([m]) => m), code].join('+');
}
// "Ctrl+Shift+KeyS" -> "Ctrl + Shift + S", "Numpad3" -> "Num 3"
export function keyName(spec) {
    return String(spec || '').split('+').map(p => p.replace(/^Key/, '').replace(/^Digit/, '').replace(/^Numpad(\d)$/, 'Num $1')
        .replace(/^Numpad/, 'Num ').replace(/^Arrow/, '').replace('Multiply', '*').replace('Add', '+').replace('Subtract', '-')
        .replace('Decimal', '.').replace('Divide', '/')).join(' + ');
}
const toWatch = spec => {
    const parts = spec.split('+'), vk = KEY_CODES[parts.pop()];
    return `${vk}:${MODS.filter(([m]) => parts.includes(m)).reduce((a, [, b]) => a | b, 0)}`;
};
const fromWatch = line => {
    const [vk, mods] = line.split(':').map(Number);
    const code = CODE_OF[vk];
    return code ? [...MODS.filter(([, b]) => mods & b).map(([m]) => m), code].join('+') : null;
};

// The watcher. A key with Ctrl / Shift / Alt needs those held; a key without them goes off whatever else
// is held (so Shift for sprinting doesn't stop it), unless a key with those held is set too: then that one.
const WATCHER = String.raw`
Add-Type -TypeDefinition @'
using System; using System.Threading; using System.Collections.Generic;
using System.Runtime.InteropServices;
public static class UnboundKeys {
  [DllImport("user32.dll")] static extern short GetAsyncKeyState(int k);
  static volatile int[] vks = new int[0], mods = new int[0];
  static bool Down(int k) { return (GetAsyncKeyState(k) & 0x8000) != 0; }
  static void Read() {
    string line;
    while ((line = Console.In.ReadLine()) != null) {
      var v = new List<int>(); var m = new List<int>();
      foreach (var p in line.Split(new[] { ',' }, StringSplitOptions.RemoveEmptyEntries)) {
        var x = p.Split(':'); int a, b;
        if (x.Length == 2 && int.TryParse(x[0], out a) && int.TryParse(x[1], out b)) { v.Add(a); m.Add(b); }
      }
      mods = m.ToArray(); vks = v.ToArray();
    }
    Environment.Exit(0);
  }
  static int Bits(int x) { int n = 0; while (x != 0) { n += x & 1; x >>= 1; } return n; }
  public static void Run() {
    var t = new Thread(Read); t.IsBackground = true; t.Start();
    var held = new HashSet<int>();
    Console.Out.WriteLine("ready"); Console.Out.Flush();
    while (true) {
      int[] v = vks, m = mods;
      int now = (Down(0x11) ? 1 : 0) | (Down(0x10) ? 2 : 0) | (Down(0x12) ? 4 : 0);
      var seen = new HashSet<int>();
      for (int i = 0; i < v.Length && i < m.Length; i++) {
        int vk = v[i];
        if (!seen.Add(vk)) continue;
        if (!Down(vk)) { held.Remove(vk); continue; }
        if (!held.Add(vk)) continue;
        int best = -1;
        for (int j = 0; j < v.Length && j < m.Length; j++)
          if (v[j] == vk && (m[j] & now) == m[j] && (best < 0 || Bits(m[j]) > Bits(best))) best = m[j];
        if (best >= 0) { Console.Out.WriteLine(vk + ":" + best); Console.Out.Flush(); }
      }
      Thread.Sleep(10);
    }
  }
}
'@
[UnboundKeys]::Run()
`;

export function makeHotkeys({ onKey, log }) {
    let proc = null, want = '', failures = 0, retry = null;
    const start = () => {
        if (process.platform !== 'win32' || proc) return;
        const p = proc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(WATCHER, 'utf16le').toString('base64')],
            { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
        let buf = '', err = '';
        p.stdout.on('data', d => {
            buf += d;
            let i;
            while ((i = buf.indexOf('\n')) >= 0) {
                const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
                if (line === 'ready') { failures = 0; continue; }
                const spec = fromWatch(line);
                if (spec) onKey(spec);
            }
        });
        p.stderr.on('data', d => { err = (err + d).slice(-400); });
        p.stdin.on('error', () => { });
        p.on('error', e => log(`Keys don't work here: ${e.message}`));
        p.on('exit', () => {
            if (proc !== p) return;
            proc = null;
            if (!want) return;
            // it stopped while keys are set: start it again (and give up after a few goes in a row)
            if (++failures > 3) return log(`Keys stopped working${err ? `: ${err.trim().split('\n')[0]}` : ''}`);
            clearTimeout(retry); retry = setTimeout(() => { start(); send(); }, 2000 * failures);
        });
    };
    const send = () => { if (proc && proc.exitCode === null) proc.stdin.write(want + '\n'); };
    return {
        // the keys to watch (normalised specs); none: the watcher has nothing to do (and isn't started)
        set(specs) {
            want = [...new Set(specs.filter(Boolean))].map(toWatch).join(',');
            if (want) start();
            send();
        },
        stop() { want = ''; if (proc) { proc.stdin.end(); proc = null; } },
    };
}
