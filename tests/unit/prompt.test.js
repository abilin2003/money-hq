// The terminal prompts used by npm run reconcile and npm run backup:check (scripts/lib/prompt.mjs), against a
// simulated terminal: visible and hidden answers, two questions in a row on the same input (what failed on
// Windows), backspace, cancelling, end of input and non-terminal input. Synthetic values only.
import { describe, it, expect } from 'vitest';
import { PassThrough } from 'node:stream';
import { ask, PromptError } from '../../scripts/lib/prompt.mjs';

function terminal() {
  const input = new PassThrough();
  input.isTTY = true;
  input.raw = false;
  input.setRawMode = (on) => { input.raw = on; return input; };
  let shown = '';
  const output = { write: (s) => { shown += s; return true; } };
  return { input, output, shown: () => shown, type: (s) => input.write(s) };
}

describe('terminal prompts', () => {
  it('asks two questions in a row on the same input, hiding the second answer completely', async () => {
    const t = terminal();
    const first = ask('Email: ', t);
    t.type('test-user@example.test\r');
    expect(await first).toBe('test-user@example.test');
    const second = ask('Password: ', { ...t, hidden: true });
    t.type('synthetic-pass-123\r');
    expect(await second).toBe('synthetic-pass-123');
    expect(t.shown()).toContain('Email: test-user@example.test');
    expect(t.shown()).toContain('Password: ');
    expect(t.shown()).not.toContain('synthetic-pass'); // nothing of the password is shown, not even stars
    expect(t.input.raw).toBe(false); // the terminal is put back to normal
  });
  it('handles backspace, ignores arrow keys, and takes pasted text in one go', async () => {
    const t = terminal();
    const a = ask('Name: ', t);
    t.type('abd\x7fc\x1b[D\n');
    expect(await a).toBe('abc');
    const b = ask('Paste: ', { ...t, hidden: true });
    t.type('pasted-in-one-chunk\r\n');
    expect(await b).toBe('pasted-in-one-chunk');
  });
  it('Ctrl+C cancels, Ctrl+Z / Ctrl+D or the end of input stop with a message, never hanging', async () => {
    const t = terminal();
    const a = ask('Email: ', t);
    t.type('half\u0003');
    await expect(a).rejects.toThrow('Cancelled.');
    for (const key of ['\u001a', '\u0004']) {
      const b = ask('Email: ', t);
      t.type(key);
      await expect(b).rejects.toBeInstanceOf(PromptError);
    }
    const c = ask('Email: ', t);
    t.input.end();
    await expect(c).rejects.toThrow(/Input ended/);
  });
  it('refuses input that isn’t a terminal instead of waiting forever', async () => {
    const piped = new PassThrough();
    await expect(ask('Email: ', { input: piped, output: { write: () => true } })).rejects.toThrow(/terminal/);
  });
});
