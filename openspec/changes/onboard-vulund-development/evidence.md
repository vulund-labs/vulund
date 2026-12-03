# Completion evidence

The Vulund working tree was based on `1028480d804b5a594b28a3e19d35aebb6d8bbb0b` and included the local source library and OpenSpec setup. Before implementation, strict OpenSpec validation passed for the source library and onboarding changes.

For clean-clone checks, committed a copy of the candidate files in a disposable local verification repository and cloned it with `git clone --no-local`. The candidate commit was `182ddf5424a80ac906426839e60990cd2e016c5b`. The clone started with a clean working tree. Gelso, archive seeding, and cache overrides were disabled for the verification process.

| Check | Observation |
|---|---|
| Basic clean-clone setup | `./dev setup` acquired the pinned OpenSpec command, validated the workflow schema and both changes, and exited successfully. The reference cache remained absent. |
| Entry-point diagnostics | A missing Git executable returned status 1 with the retry command. An unsupported option returned status 2 with usage. A simulated schema failure preserved the OpenSpec diagnostic and exit status 17 and printed the retry command. |
| Existing source library | `./dev setup --with-refs` verified the existing library in the primary checkout and printed its index. |
| Clean-clone acquisition and retry | With one simulated pyclipper upstream outage, setup returned status 1, named the failed pin, and printed the retry command. The other 32 Git-backed items remained verified. A normal retry fetched pyclipper alone and completed. |
| Public identities | All 32 source commits and one documentation commit matched the checked-in catalog and actual Git checkouts. The FreeCAD release matched its enrolled SHA-256. The public receipts and index were byte-identical to those in the primary checkout. The disposable clone’s Git working tree stayed clean. |
| Repeat setup | The next run verified every item without fetching any source payload again. The fresh clone’s reference cache used 8.4 GiB. |
| Regression checks | Shell syntax passed with `sh -n dev`. All eight source-library integration tests passed. Missing Python was reported before OpenSpec or reference downloads started. The fresh npm cache contained OpenSpec 2.1.1. |

The tested `dev` script has SHA-256 `3473fcd710c27f1baad0fd92dd70848ad8a1c61fa601646704662359a07556a1`.

Review status is pending. The change remains open for review.
