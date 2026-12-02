// Asking for input in a terminal, reliably on Windows PowerShell as well as macOS and Linux. Keys are read one at
// a time in raw mode from the one stdin stream (never opened and closed per question, which on Windows ended the
// stream and left the next question waiting forever). A hidden answer is never echoed, logged or stored.
//   Enter: done · Backspace: delete · Ctrl+C: cancel (exits) · Ctrl+D / Ctrl+Z / end of input: stops with a message
export class PromptError extends Error {}

export function ask(question, { hidden = false, input = process.stdin, output = process.stdout } = {}) {
  if (!input.isTTY || typeof input.setRawMode !== 'function') {
    return Promise.reject(new PromptError('This needs to be typed in a terminal (PowerShell, Terminal), not piped in.'));
  }
  output.write(question);
  return new Promise((resolve, reject) => {
    let answer = '';
    let escape = false;
    const finish = (err) => {
      input.removeListener('data', onData);
      input.removeListener('end', onEnd);
      input.setRawMode(false);
      input.pause();
      output.write('\n');
      if (err) reject(err); else resolve(answer.trim());
    };
    const onEnd = () => finish(new PromptError('Input ended before an answer was typed.'));
    const onData = (chunk) => {
      for (const ch of String(chunk)) {
        if (ch === '\r' || ch === '\n') return finish();
        if (ch === '\u0003') return finish(new PromptError('Cancelled.'));
        if (ch === '\u0004' || ch === '\u001a') return finish(new PromptError('Input ended before an answer was typed.'));
        if (ch === '\u007f' || ch === '\b') { if (answer) { answer = answer.slice(0, -1); if (!hidden) output.write('\b \b'); } continue; }
        if (ch === '\u001b') { escape = true; continue; } // arrows, Home, Delete... send an escape sequence: ignored
        if (escape) { if (/[A-Za-z~]/.test(ch)) escape = false; continue; }
        if (ch < ' ') continue; // other control keys
        answer += ch;
        if (!hidden) output.write(ch);
      }
    };
    input.setRawMode(true);
    input.setEncoding('utf8');
    input.on('data', onData);
    input.on('end', onEnd);
    input.resume();
  });
}
