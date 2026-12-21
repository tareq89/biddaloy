## CI timing trend

Over the trailing 49 run(s) (of 60 fetched, cancelled excluded from the failure rate below).

**Failure rate:** 61% (30/49)

### Wall time

| n | Median | p90 | Pass rate |
|---:|---:|---:|---:|
| 49 | 1209.0s | 2863.0s | 39% |

### Per-job

| Job | n | Median | p90 |
|---|---:|---:|---:|
| E2E cockpit | 49 | 1115.0s | 1167.0s |
| E2E smoke (chromium 4/4) | 41 | 790.0s | 867.0s |
| E2E smoke (chromium 2/4) | 41 | 773.0s | 840.0s |
| E2E smoke (chromium 3/4) | 41 | 687.0s | 767.0s |
| Server e2e (1/2) | 40 | 653.0s | 736.0s |
| Server e2e (2/2) | 40 | 596.0s | 732.0s |
| Integration tests (1/3) | 40 | 573.0s | 615.0s |
| E2E smoke (chromium 1/4) | 41 | 504.0s | 605.0s |
| Demo-seed specs | 49 | 396.0s | 587.0s |
| Integration tests (2/3) | 40 | 428.0s | 560.0s |
| Integration tests (3/3) | 40 | 443.0s | 542.0s |
| Frontend tests (5/6) | 41 | 418.0s | 510.0s |
| Frontend tests (1/6) | 41 | 403.0s | 508.0s |
| Frontend tests (4/6) | 41 | 385.0s | 483.0s |
| Frontend tests (3/6) | 41 | 382.0s | 480.0s |
| Build, lint, unit tests | 49 | 399.0s | 467.0s |
| Frontend tests (2/6) | 41 | 389.0s | 462.0s |
| Frontend tests (6/6) | 41 | 369.0s | 456.0s |
| E2E PWA | 49 | 354.0s | 398.0s |
| Dependency vulnerability scan | 49 | 238.0s | 292.0s |
| Infra config tests | 49 | 222.0s | 290.0s |
| Landing build | 49 | 59.0s | 135.0s |
| User guide checks | 49 | 72.0s | 134.0s |
| Storybook build | 49 | 91.0s | 114.0s |
| Site build and test | 49 | 42.0s | 110.0s |
| Frontend coverage merge | 49 | 75.0s | 99.0s |
| Bundle size delta | 49 | 0.0s | 83.0s |
| Test timings & budgets | 49 | 22.0s | 31.0s |
| Detect changed areas | 49 | 13.0s | 18.0s |
| Nightly quality (merge queue) | 49 | 0.0s | 0.0s |
| Route sweeps (chromium-sweeps) | 49 | 0.0s | 0.0s |
| Frontend tests (${{ matrix.shard }}/6) | 8 | 0.0s | 0.0s |
| E2E smoke (${{ matrix.browser }} ${{ matrix.shard }}/4) | 8 | -1.0s | 0.0s |
| Integration tests (${{ matrix.shard }}/3) | 9 | -1.0s | 0.0s |
| Server e2e (${{ matrix.shard }}/2) | 9 | -1.0s | 0.0s |
