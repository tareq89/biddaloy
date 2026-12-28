## CI timing trend

Over the trailing 52 run(s) (of 60 fetched, cancelled excluded from the failure rate below).

**Failure rate:** 81% (42/52)

### Wall time

| n | Median | p90 | Pass rate |
|---:|---:|---:|---:|
| 52 | 1185.0s | 1886.0s | 19% |

### Per-job

| Job | n | Median | p90 |
|---|---:|---:|---:|
| E2E cockpit | 52 | 1113.0s | 1155.0s |
| E2E smoke (chromium 4/4) | 43 | 746.0s | 851.0s |
| E2E smoke (chromium 2/4) | 43 | 774.0s | 841.0s |
| E2E smoke (chromium 3/4) | 43 | 650.0s | 788.0s |
| Server e2e (1/2) | 38 | 601.0s | 746.0s |
| Server e2e (2/2) | 38 | 624.0s | 727.0s |
| Integration tests (1/3) | 38 | 463.0s | 612.0s |
| E2E smoke (chromium 1/4) | 43 | 506.0s | 604.0s |
| Demo-seed specs | 52 | 0.0s | 583.0s |
| Integration tests (2/3) | 38 | 428.0s | 552.0s |
| Integration tests (3/3) | 38 | 448.0s | 547.0s |
| Frontend tests (1/6) | 43 | 425.0s | 515.0s |
| Frontend tests (5/6) | 43 | 409.0s | 511.0s |
| Frontend tests (3/6) | 43 | 395.0s | 496.0s |
| Frontend tests (4/6) | 43 | 386.0s | 485.0s |
| Build, lint, unit tests | 52 | 404.0s | 473.0s |
| Frontend tests (6/6) | 43 | 375.0s | 462.0s |
| Frontend tests (2/6) | 43 | 385.0s | 458.0s |
| E2E PWA | 52 | 352.0s | 397.0s |
| Infra config tests | 52 | 0.0s | 289.0s |
| Dependency vulnerability scan | 52 | 81.0s | 287.0s |
| Landing build | 52 | 59.0s | 131.0s |
| User guide checks | 52 | 67.0s | 118.0s |
| Storybook build | 52 | 86.0s | 106.0s |
| Frontend coverage merge | 52 | 74.0s | 99.0s |
| Site build and test | 52 | 64.0s | 90.0s |
| Bundle size delta | 52 | 0.0s | 74.0s |
| Test timings & budgets | 52 | 20.0s | 28.0s |
| Detect changed areas | 52 | 12.0s | 16.0s |
| Route sweeps (chromium-sweeps) | 52 | 0.0s | 0.0s |
| Nightly quality (merge queue) | 52 | 0.0s | 0.0s |
| Integration tests (${{ matrix.shard }}/3) | 14 | 0.0s | 0.0s |
| Server e2e (${{ matrix.shard }}/2) | 14 | -1.0s | 0.0s |
| E2E smoke (${{ matrix.browser }} ${{ matrix.shard }}/4) | 9 | 0.0s | 0.0s |
| Frontend tests (${{ matrix.shard }}/6) | 9 | 0.0s | 0.0s |
