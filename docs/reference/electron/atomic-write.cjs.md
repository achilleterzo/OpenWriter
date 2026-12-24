# electron/atomic-write.cjs

Source: [`electron/atomic-write.cjs`](../../../electron/atomic-write.cjs)

`writeFileAtomic(file, content, { mode })`: the content goes first to a unique temporary file, is flushed to the storage device, and then replaces the file, so a crash halfway does not leave a truncated file. It is the write used by the stores in `.ow` and for the user's text files.

The temporary file is created next to the destination as `.openwriter-<pid>-<random>.tmp`: it never reuses an existing file, and its length does not depend on the destination name. The directory itself is not flushed, so just after a blackout the file may still hold the previous version, never a partial one.

If writing, flushing or renaming fails, the temporary file is removed. The one exception is a destination that stays blocked (below).

On Windows renaming over an existing file can fail (`EPERM`, `EBUSY`, `EACCES`) while another process holds it open — antivirus, the search indexer, a cloud sync client, a development server watching the files. Those errors are retried with growing pauses (20, 40, 80, 160, 320 ms, through `Atomics.wait`, which blocks synchronously); if the rename is still blocked, the destination is left untouched and the flushed temporary file is kept for recovery and the error message carries its path. A destination that is blocked for good (for example a read-only file on Windows) therefore leaves one such file at every attempt. Writing in place is deliberately not used because it could truncate the destination during a blackout.
