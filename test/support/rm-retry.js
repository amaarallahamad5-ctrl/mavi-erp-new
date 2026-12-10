'use strict';
/* Windows file-lock grace period for the disposable SQLite files that test
   suites delete in their `finally` blocks.

   Every backend suite does the same thing: spawn `src/server.js`, run the
   assertions, then `server.kill()` and `fs.rmSync(db + suffix, { force: true })`.
   On Windows `ChildProcess.kill()` only *requests* termination, and the OS
   releases the database handle a few milliseconds later. The unlink therefore
   races the server and throws EBUSY — after every assertion has already passed,
   so a green suite exits 1 and the runner reports FAIL.

   This shim (loaded only by scripts/run-tests.js, only on win32) retries the
   transient lock errors for up to two seconds. It never swallows a real error:
   anything other than EBUSY/EPERM/ENOTEMPTY is rethrown immediately.
   ------------------------------------------------------------------------- */
const fs = require('fs');

if (process.platform === 'win32' && !fs.__maviRmRetry) {
  const RETRYABLE = new Set(['EBUSY', 'EPERM', 'ENOTEMPTY']);
  const DEADLINE_MS = 2000;
  const STEP_MS = 50;

  const sleep = (ms) => {
    const cell = new Int32Array(new SharedArrayBuffer(4));
    Atomics.wait(cell, 0, 0, ms);
  };

  const withRetry = (original) => function retrying(...args) {
    const startedAt = Date.now();
    for (;;) {
      try {
        return original.apply(this, args);
      } catch (err) {
        if (!err || !RETRYABLE.has(err.code) || Date.now() - startedAt >= DEADLINE_MS) throw err;
        sleep(STEP_MS);
      }
    }
  };

  fs.rmSync = withRetry(fs.rmSync);
  fs.unlinkSync = withRetry(fs.unlinkSync);
  Object.defineProperty(fs, '__maviRmRetry', { value: true, enumerable: false });
}
