# Verification plan

Record the current checkout state and verify the existing OpenSpec workspace before editing. Test the candidate files through the actual entry point in a disposable Git clone, with fresh local storage and private source roots disabled.

| Scenario | Baseline | Expected result and source | Check or review | Plausible error |
|---|---|---|---|---|
| Basic setup | Clean clone with required tools | Pinned OpenSpec schema and strict validation pass. The public cache is still absent. | Follow the root README and check exit status and cache paths. | Basic setup downloads the library or uses a different workspace. |
| Public setup | Same checkout, empty reference cache, private roots disabled | Every enrolled source and docs commit matches the catalog. Release assets match their SHA-256. The reported local index resolves. | Run setup with refs and compare its receipts and local Git objects against the catalog. | Setup depends on the original machine’s archive or reports a partial library as success. |
| Repeat setup | Verified public cache | No source payload is fetched again. | Repeat setup and check the log and receipts. | Setup recreates the cache or downloads verified material. |
| Failure and retry | Disposable checkout with an unavailable required reference | Setup returns a nonzero exit status, identifies the item, and prints the same setup command for retry. | Force one acquisition to fail, restore access, and rerun. | Setup hides the sync failure or requires clearing all verified material. |
| Missing tool and invalid arguments | Controlled PATH or unsupported option | Setup explains the failed prerequisite or supported syntax and exits unsuccessfully. | Run the checked-in command and assert its diagnostics and exit status. | Setup attempts downloads before checking its prerequisites. |
